"""Structured teaching cards sent through the Django conversation API."""

import json
import re


CARD_TYPES = frozenset(("formula", "choice", "answer", "flow", "viz"))
VIZ_TYPES = frozenset(("function", "wave", "chart", "solid3d", "geometry", "polar", "implicit"))

INSTRUCTIONS = r"""
reply 是给学生看的 Markdown 正文。需要代码时使用带语言名的 Markdown 代码块，只展示代码，不执行。
文字段落直接写在 reply 中。用 **加粗**、列表、表格、行内 `代码` 按需编排。
用 [[重点|短语]]、[[易错|短语]]、[[结论|短语]] 着色，用 ^^短语^^ 标记易错处的波浪线。
行内数学用 $...$。较重要的独立公式用 formula 卡片。
cards 是顶层 JSON 数组，直接放对象，不要转成字符串，也不要把卡片 JSON 放进 reply 或代码围栏。
学生明确需要一种卡片或图表时，提供相应类型；通常用 1 至 3 张，每轮最多 8 张，不需要时用 []。
支持的对象示例：
{"type":"formula","latex":"x_{k+1}=x_k-\\eta f'(x_k)","caption":"梯度下降更新式"}
{"type":"choice","question":"哪项正确？","options":["选项一","选项二"],"answer":1,"explanation":"解析","hint":"提示"}
{"type":"answer","variant":"short","question":"为什么？","answer":"用于作答后对照的参考答案","explanation":"可选解析"}
{"type":"flow","title":"学习流程","nodes":["建档","读资料","练习"],"edges":[[1,2],[2,3]],"caption":"可选图注"}
{"type":"viz","viz":{"type":"function","title":"平方函数","expression":"x^2","domain":{"x":[-3,3]}}}
{"type":"viz","viz":{"type":"wave","title":"正弦波","expression":"a*sin(x)","params":[{"name":"a","label":"振幅","value":1,"min":0.2,"max":3,"step":0.1}],"domain":{"x":[0,12.57]}}}
{"type":"viz","viz":{"type":"chart","chart":"line","title":"示例趋势","xLabels":["第1次","第2次","第3次"],"series":[{"label":"示例数据","values":[5,3,2]}]}}
{"type":"viz","viz":{"type":"solid3d","title":"二次曲面","expression":"x^2+y^2","domain":{"x":[-3,3],"y":[-3,3]}}}
choice 的 answer 与 flow 的节点序号从 1 开始。问答使用 short，填空使用 fill，可选 alternatives。
把答案和解析放在卡片字段里；学生作答前，正文和提示都不要泄露答案。
viz 的表达式写成 x、y、参数名、数值及 sin、cos、sqrt 等数学运算的组合，使用显式乘号，不写 JavaScript。
图表使用用户或资料给出的数据。自拟示例在标题里注明。已提供对应的 viz 或 flow 卡片时，visual 通常填 none。若同时讲解梯度更新且需要 f(x)=x² 的逐步演示，visual 可填 gradient。
"""


def normalize(value):
    """Bound model output before it is saved in conversation history.

    The original frontend schemas validate each shape before rendering.
    """
    if not isinstance(value, list):
        return []
    cards = []
    for card in value[:8]:
        if not isinstance(card, dict) or not isinstance(card.get("type"), str) or card["type"] not in CARD_TYPES:
            continue
        if card["type"] == "viz":
            spec = card.get("viz")
            if not isinstance(spec, dict) or not isinstance(spec.get("type"), str) or spec["type"] not in VIZ_TYPES:
                continue
        try:
            if len(json.dumps(card, ensure_ascii=False, allow_nan=False)) <= 9500:
                cards.append(card)
        except (TypeError, ValueError, RecursionError):
            continue
    return cards


_SEARCH_FLOWS = (
    (r"广度优先|宽度优先|\bBFS\b", "广度优先搜索", (
        "起点标记已访问并入队", "检查队列是否为空", "取出队首并检查目标",
        "匹配时返回路径", "否则把未访问邻居标记并入队", "队列为空时结束",
    ), ((1, 2), (2, 3), (3, 4), (3, 5), (5, 2), (2, 6))),
    (r"深度优先|\bDFS\b", "深度优先搜索", (
        "访问当前节点并作标记", "目标匹配时返回", "沿未访问邻居继续深入",
        "没有未访问邻居时回溯", "回到起点且无分支时结束",
    ), ((1, 2), (1, 3), (3, 1), (3, 4), (4, 3), (4, 5))),
    (r"二分(?:查找|搜索)|binary search", "二分查找", (
        "初始化有序区间", "检查区间是否为空", "取中点并与目标比较", "相等时返回下标",
        "否则舍弃一半区间", "区间为空时返回未找到",
    ), ((1, 2), (2, 3), (3, 4), (3, 5), (5, 2), (2, 6))),
    (r"\bA\s*\*\s*(?:搜索|算法)|A 星(?:搜索)?", "A* 搜索", (
        "起点加入候选集", "检查候选集是否为空", "取 f = g + h 最小的节点", "取出目标时返回路径",
        "否则松弛邻边并更新候选", "候选为空时返回未找到",
    ), ((1, 2), (2, 3), (3, 4), (3, 5), (5, 2), (2, 6))),
)


def local_example(question, *, gradient, practice):
    """Small offline examples for requests covered by the local lesson."""
    cards = []
    text = None
    if re.search(r"公式(?:卡|推导)|更新公式", question):
        latex = r"x_{k+1}=x_k-\eta f'(x_k)" if gradient else "f(x)=x^2"
        cards.append({"type": "formula", "latex": latex, "caption": "梯度下降更新式" if gradient else "公式排版示例"})
    if "选择题" in question or (gradient and practice and not re.search(r"问答|简答|填空", question)):
        cards.append({
            "type": "choice", "question": "梯度下降时，参数通常沿哪个方向更新？",
            "options": ["梯度方向", "梯度的反方向", "固定沿横轴正向"], "answer": 2,
            "explanation": "梯度指向局部上升最快的方向，取反方向有助于降低目标函数。",
            "hint": "先想想梯度指向的是上坡还是下坡。",
        })
    if re.search(r"问答题|简答题|填空题", question):
        fill = "填空题" in question
        cards.append({
            "type": "answer", "variant": "fill" if fill else "short",
            "question": "梯度下降中，控制每步更新幅度的参数是____。" if fill else "为什么学习率过大可能让梯度下降来回振荡？",
            "answer": "学习率" if fill else "单步更新过大可能跨过最小值，下一步反向再次跨越，甚至离最小值越来越远。",
        })
    if re.search(r"函数图|函数曲线", question):
        cards.append({"type": "viz", "viz": {
            "type": "function", "title": "平方函数示例", "expression": "a*x^2", "domain": {"x": [-3, 3]},
            "params": [{"name": "a", "label": "系数 a", "value": 1, "min": -2, "max": 2, "step": 0.1}],
        }})
    if re.search(r"波形图|正弦波|正弦信号", question):
        cards.append({"type": "viz", "viz": {
            "type": "wave", "title": "正弦波示例", "expression": "a*sin(x)", "domain": {"x": [0, 12.57]},
            "params": [{"name": "a", "label": "振幅", "value": 1, "min": 0.2, "max": 3, "step": 0.1}],
        }})
    if re.search(r"折线图|折线卡", question):
        cards.append({"type": "viz", "viz": {
            "type": "chart", "chart": "line", "title": "训练损失趋势（示例数据）",
            "xLabels": ["第1轮", "第2轮", "第3轮", "第4轮"],
            "series": [{"label": "训练损失", "values": [1.0, 0.62, 0.41, 0.35]}],
        }})
    if re.search(r"3[dD]|三维(?:图|曲面)|立体图", question):
        cards.append({"type": "viz", "viz": {
            "type": "solid3d", "title": "二次曲面示例", "expression": "x^2+y^2",
            "domain": {"x": [-3, 3], "y": [-3, 3]},
        }})
    search = next((flow for flow in _SEARCH_FLOWS if re.search(flow[0], question, re.I)), None)
    if search:
        _, name, nodes, edges = search
        cards.append({"type": "flow", "title": name + "流程", "nodes": nodes, "edges": edges,
                      "caption": "播放顺序用于讲解各个分支。算法实际走哪条边取决于当前条件。"})
        text = "可以按步骤播放" + name + "流程，再试着判断每次循环会走哪个分支。"
    elif "流程图" in question:
        name, nodes = (
            ("梯度下降", ["设置初始参数", "计算当前位置的梯度", "沿反方向更新参数", "检查是否停止"])
            if gradient else ("学习步骤示例", ["明确当前问题", "找出需要的定义或条件", "试做一步", "回看结果并修正"])
        )
        cards.append({"type": "flow", "title": name + "流程", "nodes": nodes, "edges": [[1, 2], [2, 3], [3, 4]]})
    if re.search(r"markdown|\bmd\b|文本块|重点文本|波浪线|代码块", question, re.I):
        text = "### 梯度下降示例\n\n- [[重点|比较更新前后的函数值]]。\n- ^^混淆更新的方向和步幅^^ 是常见错法。"
        if "代码块" in question:
            text += "\n\n```python\nx = 2.0\nlearning_rate = 0.1\nx -= learning_rate * (2 * x)\n```"
    if cards and text is None:
        text = "先用下面的卡片练习。" if gradient else "本地教学示例。可先用下面的卡片观察交互和格式。"
    return cards, text
