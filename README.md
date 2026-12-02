# Lore — AI 学习与研究平台

## 项目定位

Lore 是一个面向学习与研究场景的 AI 平台:用户上传文档构建知识库,通过流式对话与深度研究 Agent 获得带引用来源的回答。

当前是**可运行的平台骨架**(v0.1):后端 FastAPI + 自研轻量 Agent 框架(Anthropic Messages API 的 tool-use 循环)+ RAG 管道(分块 → 嵌入 → 向量检索),前端 React 19 + Vite 7 + TypeScript + Tailwind CSS 4。

**离线即可运行**:不配 `LORE_ANTHROPIC_API_KEY` 时,健康检查、文档管理、RAG 检索全部可用(默认 `hashing` 嵌入不需要任何外部 API),聊天/研究端点会流出 `error` 事件而不崩溃。

## 功能蓝图(接下来要做的)

按「工作区 + 账户」两级组织,**工作区是数据隔离边界**:一个目标一个区(如「考研备考」「XX 科研项目」),文档、对话、练习、笔记、掌握度全部按工作区隔离,检索不跨区,防止资料互相污染。✅ = 当前骨架已落地。学习域的差异化原则:**所有功能 = Agent 可见协议 + 证据链**——产出回链原文段落、过程流式可见、掌握度从证据推导,不与市面"AI 总结/打卡"同质化。完整产品决策(用户画像、差异化战略、建设顺序、非目标)见 [docs/product.md](docs/product.md)。

**工作区级(区内的功能,跨区不可见)**

| 模块 | 功能 |
| --- | --- |
| 工作区 | 新建/切换工作区(隔离边界本身;当前骨架为单工作区,多工作区隔离是一切模块的前置);内置一个**默认工作区**,不可删除——新实例自带,也是存量数据/未归类内容的兜底 |
| 对话 | ✅ 流式对话(带引用)、研究 Agent;任务看板;学习笔记本(笔记回链文档与对话来源) |
| 学习 | 书籍(PDF/Word 解析导入,按书组织;可跑 Agent 协议式精读,笔记卡回链原文段落);阅读工位(边看文档边做笔记:工作区分区自由拖拽,阅读器/笔记/对话面板随意组合;笔记支持块级编辑器或白板书写,自动回链正在读的原文段落);精通之路(学习路径 + 掌握度追踪,掌握度从对话/练习证据推导,不做打卡);阅读集合(合集组织,可整体交给 Agent 综述/出题);练习(从知识库出题、作答、批改;每题引用来源段落,错题回链原文,按段落间隔复习);考点地图(考纲/真题 ↔ 材料段落映射,覆盖缺口报告——备考差异化主打) |
| 资料 | ✅ 知识库(上传/检索/删除);聊天记录(归档与检索);收藏夹(片段/引用收藏);题库(练习产出沉淀);学习日志(学习活动自动记录) |

**账户**

| 模块 | 功能 |
| --- | --- |
| 个性化 | 角色(预设人设/语气);技能(可插拔工具组合);外部智能体(接入第三方 agent);MCP(标准工具协议接入) |

三个前置建议先行,且都是数据模型级(宜早不宜迟,越晚改越痛):**工作区隔离**(所有表挂 workspace_id、检索按区过滤)、**账户体系**(个性化做在账户级,一个账户拥有多个工作区;当前无鉴权、无用户模型)、**文档解析**(PDF/Word,是书籍/阅读的基础)。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 后端框架 | FastAPI + uvicorn[standard] |
| Python 管理 | uv(根级 `pyproject.toml` + `uv.lock`,Python 3.12,hatchling) |
| Agent | 自研轻量循环(`lore/agents/base_agent.py`),`anthropic` SDK,tool use + SSE 流式 |
| RAG | 自研分块、hashing / openai_compatible 嵌入、内存向量库(纯 Python 余弦,线性扫描) |
| 数据库 | SQLite + SQLAlchemy 2 (async) + aiosqlite,启动时 `create_all`,无迁移 |
| 前端 | React 19 + Vite 7 + TypeScript 5.6 + Tailwind CSS 4 |
| 前端管理 | pnpm(根级 workspace,仅 `web` 一个包) |
| 测试 | pytest + pytest-asyncio(全离线,Fake provider 注入) |
| 部署 | Docker / docker compose(开发 + 生产双编排,生产 nginx 唯一入口) |

## 工程结构

```
lore/                          # Python 包(顶层平铺,无 src/、无 backend/)
├── main.py                    # app factory + lifespan(建表、从 DB 重建向量索引、装配依赖)
├── core/                      # 横切基础设施
│   ├── config.py              #   Settings(LORE_ 前缀环境变量,lru_cache)
│   ├── protocols.py           #   ★ 全部扩展点协议:LLMProvider / EmbeddingProvider / VectorStore + Chunk
│   ├── llm.py                 #   AnthropicProvider(唯一 LLM 实现)
│   └── stream.py              #   ★ SSE 事件契约(前后端事件类型的单点定义)
├── db/                        # 引擎 / Base / ORM 模型 / session 工厂
├── agents/                    # Agent 能力系统
│   ├── base_agent.py          #   流式 tool-use 循环(通用,工具错误回喂不抛异常)
│   ├── tools/                 #   一工具一文件:tools/rag_search.py(search_documents)…
│   ├── chat/                  #   助手 agent(提示词 + 装配)
│   ├── research/              #   研究型 agent(多角度检索 → 引用报告)
│   └── runner.py              #   注册表:kind -> builder(if 链,惰性 import)
├── rag/                       # RAG 框架:chunking / embeddings / vectorstore / pipeline
├── chat/                      # 业务域:聊天(历史持久化 + RAG 上下文 + agent 流)
├── knowledge/                 # 业务域:知识库/文档(上传入库 / 列表 / 删除)
├── research/                  # 业务域:研究(一次性深检索,无会话持久化)
└── api/                       # 薄壳 HTTP 层:routers/(health chat documents research)+ contracts/
tests/                         # pytest(Fake LLM + hashing 嵌入,全离线,10 用例)
web/                           # 前端(React 19 + Vite 7 + Tailwind 4)
└── src/
    ├── App.tsx                # 品牌壳 + 标签导航(聊天 / 知识库)
    ├── contracts/             # API 类型(镜像后端 contracts + core/stream.py 事件)
    ├── lib/api-client.ts      # fetch 基础设施(BASE="/api" + check)
    └── features/              # 一个业务域一个目录(api.ts + 页面)
        ├── chat/              #   streamSse/chatStream/researchStream + ChatPage
        └── knowledge/         #   上传/列表/删除 + KnowledgePage
pyproject.toml                 # uv 项目(lore 包本体)+ pytest/ty 配置
package.json                   # pnpm 工作区根:build / api / test 快捷方式
Dockerfile                     # 后端镜像(上下文=仓库根,容器内跑 8000)
web/Dockerfile                 # 前端多阶段镜像(deps → build → dev/runtime),上下文必须是仓库根
compose.yml                    # 开发编排(热重载 + 代码挂载)
compose.prod.yml               # 生产编排(nginx 唯一入口,SQLite 落命名卷)
.env.example                   # LORE_ 前缀环境变量样例
AGENTS.md                      # 给 AI 编码助手的项目速览
```

## 快速开始

在仓库根目录:

```bash
uv sync                                        # 安装后端依赖(生成 .venv)
cp .env.example .env                           # 可选;不填 key 也能跑(见上"离线即可运行")
uv run uvicorn lore.main:app --reload --port 8173   # 后端 :8173(快捷方式:pnpm api)

pnpm install                                   # 前端依赖(workspace;运行 dev/build 需 Node >= 20.19,见 web/package.json 的 engines)
pnpm --filter lore-frontend dev                # 前端 :5173(或 cd web && pnpm dev)
pnpm test                                      # 后端测试(uv run pytest -q 的快捷方式)
```

根 `package.json` 提供三个快捷方式:`pnpm api`(起后端)、`pnpm test`(跑 pytest)、`pnpm build`(前端类型检查 + 构建)。

## 环境变量(LORE_ 前缀,.env 放仓库根)

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `LORE_ANTHROPIC_API_KEY` | 空 | Anthropic API Key;留空时 chat/research 流出 error 事件,其余功能离线可用 |
| `LORE_LLM_MODEL` | `claude-opus-5-5` | Anthropic 模型 id |
| `LORE_EMBEDDING_PROVIDER` | `hashing` | `hashing`(确定性离线)或 `openai_compatible` |
| `LORE_EMBEDDING_BASE_URL` / `_MODEL` / `_API_KEY` | 空 | openai_compatible 嵌入端点配置 |
| `LORE_VECTOR_TOP_K` | `4` | 每次检索返回的分块数 |
| `LORE_CHUNK_SIZE` / `_OVERLAP` | `800` / `100` | 分块几何(字符,段落感知) |
| `LORE_DATABASE_URL` | `sqlite+aiosqlite:///./lore.db` | SQLAlchemy async URL |
| `LORE_MAX_AGENT_ITERATIONS` | `8` | 每轮对话最多工具调用次数 |

另有前端专用变量 `LORE_API_URL`(仅 Vite dev 代理用,默认 `http://localhost:8173`;容器 dev 由 compose 设为 `http://backend:8000`),不进后端 Settings。

## API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | `{"status":"ok","version":"0.1.0"}` |
| POST | `/api/chat` | SSE 流式聊天;`ChatRequest{message, conversation_id?, use_rag=false}` |
| POST | `/api/research` | SSE 流式研究;`ResearchRequest{question}`,无会话持久化 |
| POST | `/api/documents` | multipart 上传(字段 `file`,按 UTF-8 文本读取)→ 201 `UploadResponse{id, filename, chunk_count}` |
| GET | `/api/documents` | 文档列表 `DocumentList{items}` |
| DELETE | `/api/documents/{id}` | 删除文档(含向量)→ 204;不存在返回 404 |

SSE 事件(契约定义在 `lore/core/stream.py`,前端类型在 `web/src/contracts/`):

| 事件 | payload |
| --- | --- |
| `token` | `{content}` |
| `tool_call` / `tool_result` | `{name, args}` / `{name, content}` |
| `citations` | `{sources: [{doc_id, filename, score, snippet}]}`(chat 且 `use_rag=true` 时) |
| `done` | `{conversation_id?, message_id}` |
| `error` | `{detail}` |

交互说明:chat 的 RAG 是双路的——`use_rag=true` 时先检索注入 system prompt 并发 `citations` 事件,agent 还可再调 `search_documents` 工具补检;research 靠 agent 多角度改写 query 反复调用工具,引用以正文文本形式给出。带 `conversation_id` 继续对话,服务端保留最近 20 条历史;不传则新建会话。

## 测试

```bash
uv run pytest -q     # 10 个用例:健康/文档/聊天(工具循环)/研究/RAG,全离线
pnpm build           # web: tsc --noEmit + vite build
```

离线机制:LLM 用 `tests/fakes.py` 的 Fake provider(注入点是 `app.state.provider`),嵌入走默认 hashing,每个测试用例独立 SQLite(tmp_path),httpx ASGITransport 直连应用,不占端口、不调真实 API。

## Docker

开发(热重载 + 代码挂载):

```bash
cp .env.example .env   # 可选
docker compose up --build   # 后端宿主机 :8173(容器内是 8000),前端 dev server :5173
```

生产(自包含编排,nginx 为唯一入口):

```bash
docker compose -f compose.prod.yml up -d --build
# 打开 http://localhost —— nginx 静态托管前端 + /api 反代到 backend(SSE 已关缓冲)
```

- 后端镜像:`python:3.12-slim` + 固定版本 uv,非 root(uid 1000)运行,内置 `/api/health` 健康检查
- 前端镜像:多阶段 deps → build → dev/runtime;生产 target 用 nginx(1.27-alpine)托管构建产物;**构建上下文必须是仓库根**(pnpm workspace 锁文件在根)
- SSE 关键配置:`web/nginx.conf` 的 `proxy_buffering off` + `proxy_read_timeout 3600s`,动 SSE 时别动它
- 生产数据:SQLite 落在命名卷 `lore-data`(`/data/lore.db`),容器重建不丢;后端容器不对外暴露端口
