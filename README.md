# CUE

###Warning：此项目为面向课程的前端设计尝试。

CUE 是面向大学生的自学助手。它能整理课堂资料、构建资料关系图、生成和微调学习计划，也支持对话式引导、摸底、专项练习和学习档案。

前端使用 Next.js，后端使用 Django。本地运行时默认使用 SQLite。联调接口、教学卡片和学习流程见[前端联调说明](前端联调.md)。

## 本地启动

以下命令以 Windows PowerShell 为例。请准备 Python 3.12、Node.js 22.13+ 和 pnpm 11.23.0。克隆仓库后，从仓库根目录分别打开两个终端。

启动后端：

```powershell
cd tutor-backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e .
.\.venv\Scripts\python.exe start_local.py
```

首次启动会初始化数据库。提示输入 DeepSeek API Key 时，可直接回车进入本地模式。配置在线模型后，提问和用于回答的资料片段会发送给相应的模型服务。

启动前端：

```powershell
cd frontend
pnpm install --frozen-lockfile
pnpm dev --hostname 127.0.0.1 --port 3200
```

打开 [http://127.0.0.1:3200/](http://127.0.0.1:3200/)，新建课程，或打开机器学习示例体验。AI 连接可在首页的「AI 设置」中配置。

## 共创者

CUE 由人工智能导论课程小组共同开发。

- [@R-ADD-R](https://github.com/R-ADD-R)
- [@SwordClanXiaoYu](https://github.com/SwordClanXiaoYu)
- [@yyxbhsj](https://github.com/yyxbhsj)
- [@2007xyx](https://github.com/2007xyx)

## 技术来源

后端以[课业智析 KeYeZhiXi](https://github.com/ZSZH12138/KeYeZhiXi) 为基础，前端使用 [BoardUI](https://www.boardui.com/) 组件。
