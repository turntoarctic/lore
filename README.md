# Lore — 考研人的 AI 备考平台

## 这是个什么项目

Lore 是一个面向**考研备考**的 AI 平台(垂直方向已收敛:考研,见 [docs/product.md](docs/product.md)):上传自己的备考材料(教材/讲义/真题/考纲)构建知识库,通过带引用的流式对话、考纲-考点映射与协议式练习备考。按「工作区 + 账户」两级组织,工作区是数据隔离边界——一个备考目标一个区,资料互不污染。

当前是**可运行的平台骨架**(v0.1):后端 FastAPI + 自研轻量 Agent 框架(Anthropic tool-use 循环)+ RAG 管道(分块 → 嵌入 → 向量检索),前端 React 19 + Vite 7。已落地:工作区隔离(内置默认区兜底)、账户登录(注册暂未开放)、流式对话(带引用 + 历史会话恢复)、研究 Agent、知识库(上传/检索/删除)。

**离线即可运行**:不配 `LORE_ANTHROPIC_API_KEY` 时,健康检查、文档管理、RAG 检索全部可用(默认 hashing 嵌入不需要任何外部 API),聊天/研究端点流出 `error` 事件而不崩溃。

功能蓝图与产品决策见 [docs/product.md](docs/product.md),给 AI 编码助手的项目速览见 [AGENTS.md](AGENTS.md)。

## 启动方式

依赖:uv(Python 3.12)、Node ≥ 20.19、pnpm。

```bash
uv run lore init        # 首次准备:生成 .env + 安装 web 依赖(uv sync 由 uv run 隐式完成)
uv run lore start --dev # 一次起前后端(后端 :8173 + 前端 :5173;一边挂另一边自动停,Ctrl+C 全停)
```

Windows 的 cmd / PowerShell / Git Bash 都能跑;macOS / Linux 原生即可。

分开起、测试与构建:

```bash
uv run uvicorn lore.main:app --reload --port 8173  # 只起后端 :8173
cd web && pnpm dev                                 # 只起前端 :5173
uv run pytest -q                                   # 后端测试(全离线,不调真实 API)
cd web && pnpm build                               # 前端类型检查 + 构建
```

Docker:

```bash
docker compose up --build                    # 开发编排(热重载 + 代码挂载)
docker compose -f compose.prod.yml up -d --build  # 生产编排(nginx 唯一入口,SQLite 落命名卷)
```

## 技术栈

| 层 | 技术 |
| --- | --- |
| 后端 | FastAPI + uvicorn[standard],uv 管理(根级 pyproject.toml,hatchling,Python 3.12) |
| Agent | 自研轻量 tool-use 循环(`lore/agents/base_agent.py`),anthropic SDK,SSE 流式 |
| RAG | 自研分块 / hashing 与 openai_compatible 嵌入 / 内存向量库(纯 Python 余弦) |
| 数据库 | SQLite + SQLAlchemy 2 (async),新库启动时 `create_all`,schema 变更走 Alembic(`migrations/`) |
| CLI | `lore/cli.py`:`lore init` / `lore start --dev`(一键起停前后端) |
| 前端 | React 19 + Vite 7 + TypeScript + Tailwind CSS 4 |
| 前端管理 | pnpm;`web/` 是自包含独立包(package.json + pnpm-lock.yaml 都在 web/),根目录无 Node 痕迹 |
| 测试 | pytest + pytest-asyncio(Fake LLM 注入,全离线) |
| 部署 | Docker / docker compose(开发 + 生产双编排;web/Dockerfile 构建上下文 = web/) |
