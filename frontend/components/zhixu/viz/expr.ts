/**
 * 安全的数学表达式解析器。
 *
 * 模型要能驱动可视化，就必须能把「y = a·sin(bx) + c」变成可求值的函数。
 * 但绝不能让模型输出可执行 JS —— 那是安全底线，也是稳定性底线
 * （调研报告 4.3 第 1 条）。所以这里自己写一个递归下降解析器：
 *
 * - 只认白名单里的函数名和运算符，其余一律报错；
 * - 变量只允许 x（自变量）和 params 里声明过的参数名；
 * - 解析结果是一棵 AST，求值是纯数值运算，没有 eval / new Function；
 * - 解析失败返回 null，渲染器据此降级，不让对话卡住。
 *
 * 支持的语法：
 *   数字 12  3.5  1e-3
 *   变量 x 以及参数名（a、b、k…）
 *   运算 + - * / ^（^ 是乘方，右结合）以及一元正负号
 *   隐式乘法 2x、2(x+1)、(x+1)(x-1)、2sin(x)
 *   函数 sin cos tan asin acos atan sinh cosh tanh exp ln log sqrt abs
 *        floor ceil round sign min max pow
 *   常量 pi e
 *   绝对值写法 |x|（成对匹配）
 */

export type ExprNode =
  | { kind: "num"; value: number }
  | { kind: "var"; name: string }
  | { kind: "const"; name: "pi" | "e" }
  | { kind: "unary"; op: "-" | "+"; arg: ExprNode }
  | { kind: "binary"; op: "+" | "-" | "*" | "/" | "^"; left: ExprNode; right: ExprNode }
  | { kind: "call"; name: string; args: ExprNode[] };

/** Lanczos 近似的 Γ 函数，用于 Beta 分布这类「模型爱画但没有初等表达式」的曲线 */
function gammaFn(x: number): number {
  const g = 7;
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gammaFn(1 - x));
  const z = x - 1;
  let a = c[0];
  const t = z + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i] / (z + i);
  return Math.sqrt(2 * Math.PI) * t ** (z + 0.5) * Math.exp(-t) * a;
}

function betaFn(a: number, b: number): number {
  return (gammaFn(a) * gammaFn(b)) / gammaFn(a + b);
}

/** 白名单函数：名字 → 实现。min/max/pow 是变参。 */
const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  ln: Math.log,
  log: (x, base) => (base === undefined ? Math.log10(x) : Math.log(x) / Math.log(base)),
  sqrt: Math.sqrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
  min: (...args) => Math.min(...args),
  max: (...args) => Math.max(...args),
  pow: (x, y) => x ** y,
  gamma: gammaFn,
  lgamma: (x) => Math.log(Math.abs(gammaFn(x))),
  beta: betaFn,
  /** 统计学写法 B(a,b) */
  B: betaFn,
  /** 正态分布密度的一部分 */
  erf: (x) => {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y =
      1 -
      ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
        t *
        Math.exp(-ax * ax);
    return sign * y;
  },
};

/** 参数个数约束。没写的就是 1 个。 */
const ARITY: Record<string, [number, number]> = {
  log: [1, 2],
  pow: [2, 2],
  min: [1, 8],
  max: [1, 8],
  beta: [2, 2],
  B: [2, 2],
  gamma: [1, 1],
  lgamma: [1, 1],
  erf: [1, 1],
};

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

/** 函数名长度降序，保证 "sinh" 不会被 "sin" 抢先匹配。 */
const FUNC_NAMES = Object.keys(FUNCTIONS).sort((a, b) => b.length - a.length);

export class ExprError extends Error {}

/**
 * 把连写的标识符按已知名字切开。
 *
 * 模型写 "ae^x"、"ax^2"、"2sinx" 时不会加空格，词法上会被读成一个叫
 * "ae" 的未知变量。这里按「最长优先」从左到右匹配已知名字，切成多个记号，
 * 隐式乘法会在语法层把它们连起来：
 *
 *   "ae"   + 已知 [a, e]  →  ["a", "e"]   →  语法层补乘号  →  a·e
 *   "sinx" + 已知 [sin]  →  ["sin", "x"] →  wrapBareFunctions 补括号
 *
 * 切不出已知名字的部分整体保留，让解析器报「未知变量」——
 * 比瞎猜一个切法更安全，也不会把 "xsin" 误切成 "x·sin"。
 */
function splitIdentifier(word: string, knownNames: string[]): string[] {
  if (!knownNames.length) return [word];
  const known = new Set(knownNames);
  // 整词就是已知名字 → 不用切（最常见情况）
  if (known.has(word)) return [word];

  const pieces: string[] = [];
  let rest = word;
  while (rest.length) {
    // 最长优先：sinh 要先于 sin 匹配
    const match = knownNames
      .filter((name) => rest.startsWith(name))
      .sort((a, b) => b.length - a.length)[0];
    if (!match) {
      // 剩下这截切不动了，整体留下
      pieces.push(rest);
      break;
    }
    pieces.push(match);
    rest = rest.slice(match.length);
  }
  return pieces.length ? pieces : [word];
}

export type TokenType = "num" | "ident" | "op" | "comma" | "lparen" | "rparen" | "bar" | "end";

export interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

/** 词法分析。隐式乘法不在这里处理，交给语法分析按相邻记号推断。 */
function tokenize(input: string, knownNames: string[] = []): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const src = input.trim();

  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const match = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (!match) throw new ExprError(`无法识别的数字（位置 ${i}）`);
      tokens.push({ type: "num", value: match[0], pos: i });
      i += match[0].length;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      const match = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(src.slice(i))!;
      // 标识符要按已知名字切开：模型写 "ae^x"、"ax^2" 不会加空格，
      // 词法上会被当成一个叫 "ae" 的未知变量。
      // 做法是按最长优先把已知函数名、常量、参数名从左到右切出来，
      // 切成多个记号后，隐式乘法会在语法层把它们连起来。
      for (const piece of splitIdentifier(match[0], knownNames)) {
        tokens.push({ type: "ident", value: piece, pos: i });
      }
      i += match[0].length;
      continue;
    }
    // 逗号是 min/max/pow 的参数分隔符
    if (ch === "," || ch === "，") {
      tokens.push({ type: "comma", value: ",", pos: i });
      i++;
      continue;
    }
    if ("+-*/^".includes(ch)) {
      tokens.push({ type: "op", value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen", value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen", value: ch, pos: i });
      i++;
      continue;
    }
    if (ch === "|") {
      tokens.push({ type: "bar", value: ch, pos: i });
      i++;
      continue;
    }
    // 全角符号和常见替代写法，模型偶尔会吐出来
    if (ch === "−" || ch === "－") {
      tokens.push({ type: "op", value: "-", pos: i });
      i++;
      continue;
    }
    if (ch === "×" || ch === "·" || ch === "⋅") {
      tokens.push({ type: "op", value: "*", pos: i });
      i++;
      continue;
    }
    if (ch === "÷" || ch === "／") {
      tokens.push({ type: "op", value: "/", pos: i });
      i++;
      continue;
    }
    throw new ExprError(`不支持的字符「${ch}」（位置 ${i}）`);
  }

  tokens.push({ type: "end", value: "", pos: src.length });
  return tokens;
}

/**
 * 语法分析。优先级（低 → 高）：
 *   加减 → 乘除（含隐式乘法）→ 一元正负 → 乘方（右结合）→ 原子
 *
 * 隐式乘法夹在乘除这一层：看到「值结束」紧跟「值开始」就补一个乘号。
 */
class Parser {
  private index = 0;
  /** 当前处在几层 |...| 内部。用于区分「配对竖线」和「新绝对值的开头」。 */
  private barDepth = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly variables: Set<string>,
  ) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.index + offset, this.tokens.length - 1)];
  }

  private next(): Token {
    return this.tokens[this.index++];
  }

  private expect(type: TokenType, value?: string) {
    const token = this.next();
    if (token.type !== type || (value !== undefined && token.value !== value)) {
      throw new ExprError(`位置 ${token.pos} 处需要 ${value ?? type}，实际是「${token.value || "结尾"}」`);
    }
    return token;
  }

  parse(): ExprNode {
    const node = this.parseAddSub();
    if (this.peek().type !== "end") {
      throw new ExprError(`位置 ${this.peek().pos} 处有多余内容「${this.peek().value}」`);
    }
    return node;
  }

  private parseAddSub(): ExprNode {
    let left = this.parseMulDiv();
    for (;;) {
      const token = this.peek();
      if (token.type === "op" && (token.value === "+" || token.value === "-")) {
        this.next();
        left = { kind: "binary", op: token.value as "+" | "-", left, right: this.parseMulDiv() };
      } else {
        return left;
      }
    }
  }

  private parseMulDiv(): ExprNode {
    let left = this.parseUnary();
    for (;;) {
      const token = this.peek();
      if (token.type === "op" && (token.value === "*" || token.value === "/")) {
        this.next();
        left = { kind: "binary", op: token.value as "*" | "/", left, right: this.parseUnary() };
        continue;
      }
      // 隐式乘法：值结束 + 值开始
      if (this.startsValue(token)) {
        left = { kind: "binary", op: "*", left, right: this.parseUnary() };
        continue;
      }
      return left;
    }
  }

  /**
   * 绝对值内部：|x-5| 里的结尾竖线是配对符，不能被当成下一个值的开头，
   * 否则 parseMulDiv 会把它吞成隐式乘法，expect("bar") 就找不到配对了。
   */
  private parseBarBody(): ExprNode {
    this.barDepth++;
    try {
      return this.parseAddSub();
    } finally {
      this.barDepth--;
    }
  }

  /** 这个记号能否作为「值」的开头。 */
  private startsValue(token: Token): boolean {
    // 绝对值内部遇到的竖线是配对符，不是新值的开头
    if (token.type === "bar") return this.barDepth === 0;
    if (token.type === "num" || token.type === "lparen") return true;
    if (token.type !== "ident") return false;
    // 函数名后面必须跟括号才算值开始（避免 "x sin" 这种被当成乘法）
    const after = this.peek(1);
    if (FUNCTIONS[token.value]) return after.type === "lparen";
    return this.variables.has(token.value) || token.value in CONSTANTS;
  }

  private parseUnary(): ExprNode {
    const token = this.peek();
    if (token.type === "op" && (token.value === "-" || token.value === "+")) {
      this.next();
      return { kind: "unary", op: token.value as "-" | "+", arg: this.parseUnary() };
    }
    return this.parsePower();
  }

  /** 乘方右结合：2^3^2 = 2^(3^2)。 */
  private parsePower(): ExprNode {
    const base = this.parseAtom();
    const token = this.peek();
    if (token.type === "op" && token.value === "^") {
      this.next();
      // 指数允许带一元负号，2^-1 要能解析
      return { kind: "binary", op: "^", left: base, right: this.parseUnary() };
    }
    return base;
  }

  private parseAtom(): ExprNode {
    const token = this.next();

    if (token.type === "num") {
      const value = Number(token.value);
      if (!Number.isFinite(value)) throw new ExprError(`数字「${token.value}」超出范围`);
      return { kind: "num", value };
    }

    if (token.type === "lparen") {
      const node = this.parseAddSub();
      this.expect("rparen");
      return node;
    }

    // |...| 绝对值：进入后 depth+1，让配对的竖线不被当成隐式乘法的开头
    if (token.type === "bar") {
      const node = this.parseBarBody();
      this.expect("bar");
      return { kind: "call", name: "abs", args: [node] };
    }

    if (token.type === "ident") {
      if (FUNCTIONS[token.value]) {
        const name = token.value;
        this.expect("lparen");
        const args: ExprNode[] = [];
        if (this.peek().type !== "rparen") {
          args.push(this.parseAddSub());
          while (this.peek().type === "comma") {
            this.next();
            args.push(this.parseAddSub());
          }
        }
        this.expect("rparen");
        const [min, max] = ARITY[name] ?? [1, 1];
        if (args.length < min || args.length > max) {
          throw new ExprError(`函数 ${name} 需要 ${min === max ? min : `${min}~${max}`} 个参数，实际 ${args.length} 个`);
        }
        return { kind: "call", name, args };
      }
      // 逗号是 min/max 的分隔符，tokenize 没单独产出，这里补一个判断
      if (token.value in CONSTANTS) {
        return { kind: "const", name: token.value as "pi" | "e" };
      }
      if (this.variables.has(token.value)) {
        return { kind: "var", name: token.value };
      }
      throw new ExprError(`未知的变量或函数「${token.value}」`);
    }

    throw new ExprError(`位置 ${token.pos} 处意外的「${token.value || "结尾"}」`);
  }
}

/** 求值。params 提供参数值，x 是自变量。 */
export function evaluate(node: ExprNode, x: number, params: Record<string, number>): number {
  switch (node.kind) {
    case "num":
      return node.value;
    case "const":
      return CONSTANTS[node.name];
    case "var": {
      const value = node.name === "x" ? x : params[node.name];
      return value === undefined ? NaN : value;
    }
    case "unary": {
      const value = evaluate(node.arg, x, params);
      return node.op === "-" ? -value : value;
    }
    case "binary": {
      const left = evaluate(node.left, x, params);
      const right = evaluate(node.right, x, params);
      switch (node.op) {
        case "+":
          return left + right;
        case "-":
          return left - right;
        case "*":
          return left * right;
        case "/":
          return left / right;
        case "^":
          return left ** right;
      }
    }
    case "call": {
      const fn = FUNCTIONS[node.name];
      const args = node.args.map((arg) => evaluate(arg, x, params));
      return fn(...args);
    }
  }
}

export interface CompiledExpr {  /** 原始表达式文本，解析失败时渲染器直接显示它。 */
  source: string;
  /** 求值函数。返回 NaN 表示该点无定义（奇点、定义域外）。 */
  fn: (x: number, params: Record<string, number>) => number;
  /** AST，用于判断表达式里用到了哪些参数。 */
  ast: ExprNode;
}

/**
 * 编译表达式。失败返回 null 而不是抛错 —— 调用方要能降级，
 * 不能因为模型写错一个括号就整张卡片渲染不出来。
 */
export function compileExpr(source: string, paramNames: string[]): CompiledExpr | null {
  try {
    const text = expandLatex(source)
      .trim()
      // 去掉模型爱加的前缀
      .replace(/^y\s*=\s*/i, "")
      .replace(/^f\(x\)\s*=\s*/i, "")
      // 去掉 LaTeX 里的常见包装
      .replace(/\\left|\\right/g, "")
      .replace(/\\cdot|\\times/g, "*")
      .replace(/\\div/g, "/")
      .replace(/\\\|/g, "|")
      .replace(/\{/g, "(")
      .replace(/\}/g, ")")
      // \sin x / \cos 2x / \ln(x+1)：反斜杠函数名去掉反斜杠，
      // 后面紧跟的若是「值」，由 wrapBareFunctions 补成函数调用。
      // 补一个空格是必须的：否则 "a\sin(bx)" 会粘成 "asin(bx)"（反正弦），
      // 参数 a 就被吃掉了。
      .replace(/\\(sinh|cosh|tanh|asin|acos|atan|sin|cos|tan|exp|ln|log|sqrt|abs)/g, " $1")
      .replace(/\\pi\b/g, " pi")
      // 全角与 LaTeX 运算符
      .replace(/−|－/g, "-")
      .replace(/×|·|⋅/g, "*")
      .replace(/÷|／/g, "/");

    // 空格留给 tokenize 跳过：它区分「x sin(x)」和「xsin(x)」，
    // 提前删掉会把两个标识符粘成一个。
    if (!text.trim()) return null;
    const variables = new Set(["x", ...paramNames]);
    // 已知名字表：函数名 + 常量 + x + 声明的参数。
    // 用于把 "ae^x" 这类连写切开。
    const knownNames = [...FUNC_NAMES, ...Object.keys(CONSTANTS), "x", ...paramNames];
    const ast = new Parser(tokenize(wrapBareFunctions(text), knownNames), variables).parse();
    return {
      source,
      ast,
      fn: (x, params) => evaluate(ast, x, params),
    };
  } catch {
    return null;
  }
}

/**
 * 展开 \frac 与 \sqrt，处理任意深度的嵌套花括号。
 *
 * 正则做不到嵌套（[^{}]* 吃不下 \frac{a}{1+e^{-x}} 的分母），
 * 所以手写配对扫描：从 \frac 后的第一个 { 找到它的配对 }，再找第二个。
 *   \frac{a}{1+e^{-x}}  →  ((a)/(1+e^(-x)))
 * 深度上限 12 层，超了就原样返回让解析器报错。
 */
function expandLatex(input: string): string {
  let text = input;

  for (let guard = 0; guard < 12; guard++) {
    const at = text.search(/\\(?:frac|sqrt)\{/);
    if (at === -1) break;

    const isFrac = text.startsWith("\\frac", at);
    const open = text.indexOf("{", at);
    const first = readBraced(text, open);
    if (!first) break;

    if (!isFrac) {
      text = text.slice(0, at) + "sqrt(" + first.body + ")" + text.slice(first.end + 1);
      continue;
    }

    const secondOpen = text.indexOf("{", first.end + 1);
    const second = secondOpen === -1 ? null : readBraced(text, secondOpen);
    if (!second) break;
    text =
      text.slice(0, at) +
      "((" + first.body + ")/(" + second.body + "))" +
      text.slice(second.end + 1);
  }

  return text;
}

/** 从 open 位置的 { 出发，返回配对 } 的下标和中间内容。 */
function readBraced(text: string, open: number): { body: string; end: number } | null {
  if (text[open] !== "{") return null;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") {
      depth--;
      if (depth === 0) return { body: text.slice(open + 1, i), end: i };
    }
  }
  return null;
}

/**
 * 把「sin x」「sin 2x」「ln(x+1)」这类省略括号的函数调用补成 sin(x)。
 *
 * LaTeX 写法（\sin x、\ln x）默认不带括号，而解析器只认显式调用。
 * 做法是在词法层面扫描：遇到函数名且后面不是左括号时，
 * 吞掉紧随其后的一个「原子」（含可选的一元负号和乘方），包成括号。
 * 只吞一个原子，所以 "sin x + 1" 会正确变成 "sin(x)+1" 而不是 "sin(x+1)"。
 */
function wrapBareFunctions(input: string): string {
  const names = Object.keys(FUNCTIONS).sort((a, b) => b.length - a.length);
  let text = input;

  // LaTeX 的 \sin^2 x / \cos^2(x)：函数名后直接跟幂次。
  // 直接改写成 pow(函数, n)，括号参数和裸参数两种形状都要处理。
  // 只认紧跟的整数幂；\sin^{-1} 这种逆函数写法留给解析器报错。
  for (const name of names) {
    const pattern = new RegExp(
      `(^|[^a-zA-Z0-9_])${name}\\^\\{?(-?\\d+)\\}?(\\([^()]*\\))?`,
      "g",
    );
    text = text.replace(pattern, (_match, lead: string, power: string, call: string | undefined) =>
      // 有括号参数就用它；没有就留空占位，等下面补完参数再套 pow
      call ? `${lead}pow(${name}${call},${power})` : `${lead}${name}#${power}#`,
    );
  }

  // 反复处理，直到没有裸函数名（嵌套的 sin cos x 需要多轮）
  for (let guard = 0; guard < 8; guard++) {
    let changed = false;
    for (const name of names) {
      let from = 0;
      for (;;) {
        const at = text.indexOf(name, from);
        if (at === -1) break;
        const before = text[at - 1];
        const afterIdx = at + name.length;
        const after = text[afterIdx];
        // 名字前面是标识符的一部分 → 不是函数名（例如 "xsin"）
        if (before && /[a-zA-Z0-9_]/.test(before)) {
          from = afterIdx;
          continue;
        }
        // 后面已经是括号 → 交给解析器。
        // 占位符形式 "cos#2#(x)" 的括号是参数，仍要吞进来包一层。
        if (after === "(" && text[afterIdx] !== "#") {
          from = afterIdx;
          continue;
        }
        // 吞掉一个原子：可选前导空格 + 可选负号 + 数字/变量/括号组/绝对值组 + 可选乘方。
        // 前导空格要一起吞掉，否则 "a sin x" 里的 sin 找不到参数。
        const tail = text.slice(afterIdx);
        const atom = /^\s*(?:-\s*)?(?:\([^()]*\)|\|[^|]*\||\d+(?:\.\d+)?|[a-zA-Z_][a-zA-Z0-9_]*)(?:\^(?:\([^()]*\)|\d+(?:\.\d+)?|[a-zA-Z_][a-zA-Z0-9_]*))?/.exec(tail);
        if (!atom || !atom[0].trim()) {
          from = afterIdx;
          continue;
        }
        text = text.slice(0, afterIdx) + "(" + atom[0] + ")" + text.slice(afterIdx + atom[0].length);
        changed = true;
        from = afterIdx + atom[0].length + 2;
      }
    }
    if (!changed) break;
  }

  // 收尾：把 "cos(x)#2#" 还原成 "pow(cos(x),2)"。
  // 占位符里的参数已经补好括号，这里才能安全套 pow。
  text = text.replace(
    /((?:sinh|cosh|tanh|asin|acos|atan|sin|cos|tan|exp|ln|log|sqrt|abs)\([^()]*\))#(-?\d+)#/g,
    (_match, call: string, power: string) => `pow(${call},${power})`,
  );

  return text;
}

/** 表达式里引用到的参数名（用来校验 spec 声明的 params 是否够用）。 */
export function usedParams(node: ExprNode): string[] {
  const found = new Set<string>();
  const walk = (n: ExprNode) => {
    switch (n.kind) {
      case "var":
        if (n.name !== "x") found.add(n.name);
        break;
      case "unary":
        walk(n.arg);
        break;
      case "binary":
        walk(n.left);
        walk(n.right);
        break;
      case "call":
        n.args.forEach(walk);
        break;
    }
  };
  walk(node);
  return [...found];
}
