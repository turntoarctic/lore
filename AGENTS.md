# AGENTS.md — 给 AI 编码助手的项目速览

Lore:面向学习与研究场景的 AI 平台,当前是可运行骨架(v0.1)。后端 FastAPI + 轻量 Agent 框架 + RAG;Python 包 `lore/` 平铺在仓库根(uv,Python 3.12,无 src/ 无 backend/ 中间层),前端 `web/`(pnpm + React 19 + Vite 7 + Tailwind 4)。架构上协议归核(全部扩展点集中在 core/protocols.py)、多 agent 目录、SSE 契约单点(core/stream.py)。

## 常用命令(都在仓库根执行)

```bash
uv run lore start --dev                # 一次起前后端(后端 :8173 + 前端 :5173;一边挂另一边自动停,Ctrl+C 全停;Windows cmd/PowerShell/Git Bash 通用)
uv run lore init                       # 首次准备:生成 .env + 装 web 依赖
uv sync && uv run pytest -q            # 后端测试(离线,10 用例)
uv run uvicorn lore.main:app --reload --port 8173  # 只起后端 :8173
cd web && pnpm dev                     # 只起前端 :5173
cd web && pnpm install && pnpm build   # 前端依赖安装 + 类型检查构建
```

根目录无 Node 痕迹:`web/` 是自包含前端包(package.json + pnpm-lock.yaml + pnpm-workspace.yaml 都在 web/,构建/装依赖在 web/ 里跑;pnpm-workspace.yaml 仅承载 allowBuilds 配置、无 packages 键)。pnpm 12 的 allowBuilds 等设置只认 pnpm-workspace.yaml,不认 package.json 的 pnpm 字段。后端测试 = `uv run pytest -q`。Python 侧类型检查配了 ty(仅 pyproject.toml 的 `[tool.ty.environment]` 配置,ty 本身未入依赖,用 `uvx ty check` 运行;指向项目 `.venv`)。

容器化:根 Dockerfile(后端,容器内 8000)+ web/Dockerfile(构建上下文 = web/,dev=Vite、runtime=nginx 反代 /api)+ compose.yml / compose.prod.yml(`docker compose up` 起全套);vite 代理目标可用环境变量 LORE_API_URL 覆盖(vite.config.ts:7);健康检查打 /api/health(routers/health.py)。

## 结构速查

- `lore/core/protocols.py` — 全部扩展点协议(LLMProvider:stream_completion 产出 text_delta/response 事件;EmbeddingProvider:embed;VectorStore:add/search/remove_document)+ Chunk 数据类
- `lore/core/config.py` — Settings(LORE_ 前缀,`get_settings()` lru_cache);`lore/core/stream.py` — SSE 事件契约(token/tool_call/tool_result/citations/done/error)
- `lore/core/llm.py` — AnthropicProvider(唯一 LLM 实现;无 key 时请求时才报错 → SSE error 事件,启动不失败)
- `lore/db/` — SQLAlchemy async 引擎 + ORM(Document/Conversation/Message,主键全是 UUID 字符串);无迁移,启动 `create_all`
- `lore/agents/` — base_agent.py(流式 tool-use 循环,上限 `max_iterations`;工具异常永不抛出,以 `"Tool error: ..."` 字符串回喂模型)、runner.py(注册表是 if 链,惰性 import,现有 kind:`chat`/`research`)、tools/(一文件一工具,现有 search_documents)、chat/ 与 research/(每种 agent 一个目录,builder 固定签名 `build_xxx(provider, store, embedder, settings) -> Agent`)
- `lore/rag/` — chunking(段落感知,字符单位)/ embeddings(HashingEmbedder 默认 256 维 + OpenAICompatibleEmbedder,**实现住在这里不在 core/**)/ vectorstore(InMemoryVectorStore,纯 Python 余弦线性扫描)/ pipeline(ingest_document / retrieve → Hit,snippet 截 300 字符)
- `lore/chat|knowledge|research/` — 业务域 service:chat(历史持久化 20 条 + 双路 RAG:system 注入 citations 事件 + 工具检索)、knowledge(上传/列表/删除)、research(一次性,无持久化,引用是正文文本级)
- `lore/api/` — routers(HTTP 薄壳)+ contracts(pydantic 模型)
- `web/src/contracts/` — 与后端 contracts + stream.py 镜像的 TS 类型(注意:前端叫 `UploadResult`,后端叫 `UploadResponse`)
- `web/src/features/<域>/` — 每域一个目录(api.ts + 页面);现有 chat/knowledge 两个目录,`researchStream` 已导出但住在 `features/chat/api.ts`(尚无 research/ 目录、无页面),加研究页面时应把它迁到 `features/research/api.ts`

## 约定

- 配置一律走 `LORE_` 前缀环境变量(仓库根 .env;只有 .env.example 入库)
- 换实现走 `core/protocols.py` 的协议接缝,不要在业务层直接 import 第三方 SDK(嵌入的现成实现:`rag/embeddings.py` 的 `get_embedder`;LLM:`core/llm.py` 的 `get_provider`)
- 加 agent:`agents/<名字>/` 目录(`__init__.py` re-export + `agent.py` 写 SYSTEM_PROMPT + builder)→ `runner.py` 加一个 if 分支(惰性 import builder)→ 在业务 service 里 `build_agent("<kind>", ...)` 并消费 `run_stream` 事件;builder 必须接受 provider/store/embedder/settings 全部四个参数
- 加工具:`agents/tools/<名字>.py` 提供 `build_xxx(...) -> Tool` 工厂(handler 必须 async 且返回 str),在目标 agent builder 的 tools 列表加一行;base_agent 不动
- 后端 contracts 或 core/stream.py 改动必须同步 `web/src/contracts/`
- 测试必须可离线跑:Fake provider 从 `app.state.provider` 注入(不是 dependency_overrides),嵌入走默认 hashing,独立 SQLite 在 tmp_path;不要在单测里调真实 API(pytest asyncio_mode=auto,测试无需装饰器)
- 无 DB 迁移:改已有 ORM 列不会自动生效于旧库,需要时再引入 Alembic
- CORS 白名单硬编码 `http://localhost:5173`(main.py);新增前端来源要改这里

## 平台化方向(接下来要做的功能与落点)

产品蓝图按「工作区三模块(对话/学习/资料)+ 账户一个性化」组织,完整产品决策(用户画像/差异化战略/建设顺序/非目标)见 `docs/product.md`,新功能优先落在既有扩展点上:

- **工作区隔离(最高优先前置)**:一切功能以工作区为边界——备考一个区、科研一个区,文档/对话/练习/掌握度互不可见、检索不跨区。落点:所有 ORM 表加 `workspace_id`;**内置默认工作区(不可删除)**:lifespan/建表时保证存在,存量数据与未指定区的数据全部归它——这样现有 lore.db 数据零迁移即可归附;检索按区过滤——注意当前 `InMemoryVectorStore` 是全局单 dict,`core/protocols.py` 的 VectorStore 协议没有 scope 概念,要扩展协议(检索带 workspace 过滤)或按区建索引;趁现在无迁移 + 数据少尽早定死数据模型(`create_all` 不会改已有表,晚改只能删库重建或引入 Alembic)
- 对话域:任务看板、学习笔记本 → 新业务域 `lore/<域>/` + `api/routers/` + `api/contracts/` + `web/src/features/<域>/`;笔记本回链来源复用 citations 契约(core/stream.py)
- 学习域(差异化原则:一切学习功能 = Agent 可见协议 + 证据链,产出回链原文段落、掌握度从证据推导):书籍/阅读集合 → 文档解析器(PDF/Word)进 `lore/rag/`,上传管道接入(当前按 UTF-8 纯文本 decode);**解析器要保留位置信息**(页码/块偏移),阅读工位的分区定位和笔记回链都靠 chunk 索引锚定原文段落;精读(挂书籍)/练习(出题、作答、批改 + 题目/错题/间隔复习数据,独立业务域)/考点地图(考纲解析 agent 是其中一环)→ 新 agent(`agents/<名字>/` + runner 注册)配套工具(`agents/tools/`);阅读工位 → `web/src/features/` 自由拖拽分区工作台(阅读器/笔记/对话面板,布局与编辑器用开源框架,候选:react-resizable-panels 做分区、BlockNote/TipTap 做块级编辑、tldraw/Excalidraw 做白板;白板卡片对象同样携带 chunk 锚点);精通之路掌握度从对话/练习证据推导(依赖练习数据,排后面);协议的流式过程直接复用 SSE 契约(tool_call/tool_result 前端可见)
- 资料域:题库/收藏夹/学习日志/聊天记录归档 → 各自新业务域;知识库已落地,规模需要时换持久化向量库(Qdrant/pgvector 实现 `core/protocols.py` 的 VectorStore,替换内存版——当前靠 lifespan 启动时从 documents 表全量重建;排期见 docs/product.md §7)
- 个性化域(账户级,横跨该账户的所有工作区):角色(预设 system prompt)与技能(工具组合)→ 把 agent builder 参数化(prompt/tools 来自配置而非硬编码);外部智能体/MCP → 在 `core/protocols.py` 协议接缝上接新实现;**前置:账户体系**——当前无鉴权、ORM 无 User 表,账户级功能要先建账户模型(注意无迁移机制,见约定)
- 研究前端页面 → `web/src/features/research/`(后端 `/api/research` 已就绪,前端 `researchStream` 已导出未接线,加页面时把它从 `features/chat/api.ts` 迁过去)
