/**
 * 轻量语法高亮：不引 Prism/Shiki，只做教学里最常见的几种语言。
 *
 * 做法是「主正则 + 关键字表」：正则负责把注释、字符串、数字、标识符、运算符切开，
 * 标识符再按关键字 / 内置函数 / 类型分类。够用、零依赖、大约 1KB。
 */

export type TokenType =
  | "plain"
  | "keyword"
  | "builtin"
  | "type"
  | "string"
  | "comment"
  | "number"
  | "function"
  | "operator"
  | "punct";

export interface Token {
  text: string;
  type: TokenType;
}

type Lang = "python" | "clike" | "json" | "bash" | "plain";

export function detectLanguage(raw?: string): Lang {
  const lang = (raw ?? "").toLowerCase().trim();
  if (["py", "python", "python3"].includes(lang)) return "python";
  if (["c", "h", "cpp", "c++", "cc", "hpp", "java", "js", "jsx", "ts", "tsx", "javascript", "typescript", "csharp", "cs", "go", "rust", "rs"].includes(lang)) return "clike";
  if (["json", "jsonc"].includes(lang)) return "json";
  if (["bash", "sh", "shell", "zsh", "console"].includes(lang)) return "bash";
  return "plain";
}

const KEYWORDS: Record<Lang, Set<string>> = {
  python: new Set(
    "def class return if elif else for while in not and or import from as with try except finally lambda yield pass break continue global nonlocal raise assert async await del is None True False match case".split(" "),
  ),
  clike: new Set(
    "int float double char void bool long short unsigned signed return if else for while do switch case default break continue struct class union enum typedef static const auto sizeof new delete public private protected virtual override template typename namespace using friend inline operator this super extends implements import export package interface throws throw try catch finally instanceof typeof in of async await yield let var function const true false null nullptr nullptr undefined".split(" "),
  ),
  json: new Set(["true", "false", "null"]),
  bash: new Set(["if", "then", "else", "elif", "fi", "for", "in", "do", "done", "while", "case", "esac", "function", "return", "export", "local", "echo", "cd", "source"]),
  plain: new Set(),
};

const BUILTINS: Record<Lang, Set<string>> = {
  python: new Set(
    "print len range int float str list dict set tuple sum min max abs round enumerate zip open input isinstance super format sorted reversed map filter any all type id repr".split(" "),
  ),
  clike: new Set(
    "std cout cin cerr endl printf scanf malloc free strlen strcmp vector string map set unordered_map pair make_pair sort push_back size begin end".split(" "),
  ),
  json: new Set(),
  bash: new Set(["ls", "grep", "sed", "awk", "cat", "mkdir", "rm", "cp", "mv", "curl", "git", "python", "pip", "node", "npm", "pnpm"]),
  plain: new Set(),
};

const TYPES: Record<Lang, Set<string>> = {
  python: new Set(["int", "float", "str", "bool", "list", "dict", "set", "tuple", "None"]),
  clike: new Set(["int", "float", "double", "char", "void", "bool", "long", "short", "unsigned", "string", "vector", "map", "set", "size_t", "uint8_t", "int32_t", "int64_t"]),
  json: new Set(),
  bash: new Set(),
  plain: new Set(),
};

function regexFor(lang: Lang): RegExp {
  const comment =
    lang === "python" || lang === "bash"
      ? "#[^\\n]*"
      : "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/|^[ \\t]*#[A-Za-z_][^\\n]*";
  const string =
    lang === "python"
      ? '"""[\\s\\S]*?"""|\'\'\'[\\s\\S]*?\'\'\'|"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\''
      : '"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`';

  return new RegExp(
    `(${comment})|(${string})|(\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b)|([A-Za-z_][A-Za-z0-9_]*)|([+\\-*/%=<>!&|^~?:]+)|([{}()\\[\\];,.])`,
    "gm",
  );
}

export function highlight(code: string, rawLang?: string): Token[] {
  const lang = detectLanguage(rawLang);
  if (lang === "plain") return [{ text: code, type: "plain" }];

  const tokens: Token[] = [];
  const re = regexFor(lang);
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(code))) {
    if (match.index > last) tokens.push({ text: code.slice(last, match.index), type: "plain" });

    const [full, comment, string, number, ident, operator, punct] = match;
    if (comment) tokens.push({ text: full, type: full.trimStart().startsWith("#") ? "keyword" : "comment" });
    else if (string) tokens.push({ text: full, type: "string" });
    else if (number) tokens.push({ text: full, type: "number" });
    else if (ident) {
      const after = code.slice(match.index + full.length).trimStart();
      let type: TokenType = "plain";
      if (KEYWORDS[lang].has(ident)) type = "keyword";
      else if (TYPES[lang].has(ident)) type = "type";
      else if (BUILTINS[lang].has(ident)) type = "builtin";
      else if (after.startsWith("(")) type = "function";
      tokens.push({ text: full, type });
    } else if (operator) tokens.push({ text: full, type: "operator" });
    else if (punct) tokens.push({ text: full, type: "punct" });
    else tokens.push({ text: full, type: "plain" });

    last = match.index + full.length;
  }

  if (last < code.length) tokens.push({ text: code.slice(last), type: "plain" });
  return tokens;
}

export function languageLabel(raw?: string): string {
  const lang = detectLanguage(raw);
  return (
    { python: "Python", clike: "C / C++ / JS", json: "JSON", bash: "Shell", plain: "Text" }[lang]
  );
}
