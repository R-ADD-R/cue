> 说明：这份是早期的前端开发记录，目录与导航已经变化。当前架构、部署和环境变量以仓库根目录的 `README.md` 为准，文档索引在 `docs/`。

# CUE · 家教 —— 前端 v1.2（已接 DeepSeek）

个性化可视化 AI 家教智能体。Next.js 16 + React 19 + Tailwind 4，组件基于 **BoardUI**（MIT），对话与建档已接 **DeepSeek** 真接口，接口不可用时自动退回本地示例流。

![浅色](docs/screenshot-light.png)

## 跑起来

```bash
cd Proj/web
pnpm install
cp .env.example .env.local     # 填 DEEPSEEK_API_KEY
pnpm dev --port 3200           # http://localhost:3200
pnpm build                     # 生产构建
```

`.env.local`：

```bash
DEEPSEEK_API_KEY=sk-...
DEEPSEEK_MODEL=deepseek-chat   # 或 deepseek-reasoner
DEEPSEEK_BASE_URL=https://api.deepseek.com
```

> **安全**：key 只读在服务端（route handler），不会进浏览器；`.env.local` 已在 `.gitignore` 里。如果 key 曾经出现在聊天记录、截图或公开仓库里，**去控制台轮换一次**，并给 key 设消费上限。

## 真接口做了什么

| 路由 | 作用 | 说明 |
|---|---|---|
| `POST /api/chat` | 教学对话流式回复 | 把学生档案（USER.md）、当前课程/话题拼进 system prompt，转发 DeepSeek 的 SSE；前端逐字渲染 |
| `POST /api/onboarding` | 首次建档 | `response_format: json_object`，模型返回 `{reply, options, profile, complete}`，前端据此继续提问 |

两个降级：

- 没有 key / 接口报错 → 教学对话退回本地示例流，建档退回本地题目 + 规则解析（`onboarding.ts`），界面右上角会显示「示例模式」。
- 建档里模型返回非法 JSON → 路由返回 502，前端切回本地题目，不会把用户卡住。

## 首次建档（模型驱动）

第一次打开（本地没有 `zhixu:profile`）会进入建档对话：

- 模型一次问一个字段：称呼 → 学历 → 年级 → 专业 → 讲解偏好 → 知识功底；
- 用户乱答也没关系：模型会先回应他说的内容，再回到缺的字段；点「跳过」记为空；说「先做题 / 不建档」直接结束；
- 收齐后模型把档案写进 **USER.md**，在对话里渲染成卡片（可查看 Markdown / 复制 / 编辑），并保存到 localStorage；
- 之后的每次提问都会把这份 USER.md 注入 system prompt。

![建档](docs/screenshot-onboarding.png)

![建档完成](docs/screenshot-onboarding-done.png)

`?demo=1` 可以跳过建档，直接进示例对话（演示用）。

## 界面能力

| 能力 | 实现 |
|---|---|
| **公式** | KaTeX 0.19，行内 `$...$` + 块级公式卡，解析失败降级原文 |
| **流程图** | Mermaid 12 动态加载，主题切换重画，语法错误保留源码 |
| **聊天气泡** | 用户消息深暖灰、AI 全宽无头像无气泡；AI 是否展示思考过程取决于模式（讲解/画图有，出题/批改无） |
| **右侧状态栏** | 学习进度条、教学大纲、上下文占用（36K/128K 分段）、今日 token（7 日柱状）、连续学习热力图 |
| **左侧栏** | 课程可新建；课程内会话自由列表（不按章节）；工具入口；用户卡片进档案 |
| **折叠** | 左右栏独立收起 + 一键「聚焦阅读」，状态存 localStorage |
| **教学卡片** | 步骤卡（内嵌 Δx 滑块）、可视化卡（割线→切线，斜率三角形/渐变/滑动过渡）、随堂练习、作业批改 |
| **窗口** | 设置（通用/讲解/学习/档案）、学习计划抽屉、笔记与错题抽屉 |
| **字体** | 思源宋体（Noto Serif SC）用于品牌、标题、公式读数；离线回退宋体 |

![真实对话](docs/screenshot-live.png)

## 目录

```
app/
  layout.tsx            根布局（主题、KaTeX CSS、思源宋体）
  page.tsx              入口
  zhixu.css             页面级设计变量（--zx-*）、消息排版、减动效
  api/chat/route.ts     DeepSeek 流式代理（注入 USER.md）
  api/onboarding/route.ts  建档抽取（JSON mode）
components/zhixu/
  zhixu-app.tsx         三栏骨架、状态、建档流程、真接口 + 降级
  api.ts                前端 SSE 解析、建档调用
  onboarding.ts         本地建档理解层（无 key 时的降级）
  profile.ts            UserProfile 类型、问题表、buildUserMd、存储
  user-md-card.tsx      USER.md 卡片
  course-sidebar.tsx    课程 / 会话 / 工具 / 用户
  status-rail.tsx       学习状态（进度、大纲、上下文、token、热力图）
  thread.tsx            消息渲染（公式、流程图、出题、批改、选项、档案卡）
  teaching-steps.tsx    教学步骤卡
  viz-card.tsx / plot.tsx  可视化卡与 SVG 函数图
  math.tsx / mermaid.tsx    KaTeX / Mermaid 封装
  settings-modal.tsx    设置（含「档案」页，可直接改 USER.md）
  plan-drawer.tsx / library-drawer.tsx  学习计划、笔记与错题
  composer.tsx          输入区
  types.ts              消息 / 内容块 / 模式 / 示例对话
```

## 交互与可访问性

- 收起的两栏加 `inert`，Tab 不会跳进不可见按钮；
- Enter 发送、Shift+Enter 换行、IME 组字期间不误发；
- 流式时用户上滑即停止跟随；「减动效」会关掉过渡与光标动画；
- 消息列表 `aria-live`，图表有 `aria-label` 文字摘要。

## 已知限制 / 下一步

1. **上下文占用与 token 数是静态演示值**：接 `stream_options.include_usage` 后可以按真实 usage 更新。
2. **划词追问**未做（选中一句 → 浮出「就这段追问」）。
3. **移动端导航**：`lg` 以下侧栏隐藏且没有抽屉入口。
4. **会话未持久化**：刷新后只保留档案，聊天记录会重置。
5. **可视化只有一种渲染器**：下一个建议做知识先修图，验证「spec + 渲染器注册表」结构。
6. 图片/拍照提问还没接多模态（输入框目前只插附件 chip）。

## 环境坑（已解决）

1. pnpm 软链接会让 Turbopack 找不到 `next/package.json` → `.npmrc` 固定 `node-linker=hoisted`，脚本用 `--webpack`。
2. BoardUI 的 docs 组件与 react-aria 锁了不同小版本的 `@internationalized/date` → `pnpm-workspace.yaml` 锁到 3.12.4。
3. Next dev 读取 `.env.local` 后必须重启，改 key 记得重启。
