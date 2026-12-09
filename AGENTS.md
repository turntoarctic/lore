# AGENTS.md — 给 AI 编码助手的项目速览

Lore:面向**考研备考**的 AI 平台(垂直方向已收敛为考研,产品决策见 docs/product.md;v0.1+,工作区隔离与登录已落地,主线 = 考点地图 → 练习 → 精通之路)。后端 FastAPI + 轻量 Agent 框架 + RAG;Python 包 `lore/` 平铺在仓库根(uv,Python 3.12,无 src/ 无 backend/ 中间层),前端 `web/`(pnpm + React 19 + Vite 7 + Tailwind 4)。架构上协议归核(全部扩展点集中在 core/protocols.py)、多 agent 目录、SSE 契约单点(core/stream.py)。

## 常用命令(都在仓库根执行)

```bash
uv run lore start --dev                # 一次起前后端(后端 :8173 + 前端 :5173;一边挂另一边自动停,Ctrl+C 全停;Windows cmd/PowerShell/Git Bash 通用)
uv run lore init                       # 首次准备:生成 .env + 装 web 依赖
uv sync && uv run pytest -q            # 后端测试(离线,37 用例)
uv run uvicorn lore.main:app --reload --port 8173  # 只起后端 :8173
cd web && pnpm dev                     # 只起前端 :5173
cd web && pnpm install && pnpm build   # 前端依赖安装 + 类型检查构建
uv run alembic upgrade head            # 数据库迁移(改 ORM 后;详见下方约定)
```

根目录无 Node 痕迹:`web/` 是自包含前端包(package.json + pnpm-lock.yaml + pnpm-workspace.yaml 都在 web/,构建/装依赖在 web/ 里跑;pnpm-workspace.yaml 仅承载 allowBuilds 配置、无 packages 键)。pnpm 12 的 allowBuilds 等设置只认 pnpm-workspace.yaml,不认 package.json 的 pnpm 字段。后端测试 = `uv run pytest -q`。Python 侧类型检查配了 ty(仅 pyproject.toml 的 `[tool.ty.environment]` 配置,ty 本身未入依赖,用 `uvx ty check` 运行;指向项目 `.venv`)。

容器化:根 Dockerfile(后端,容器内 8000)+ web/Dockerfile(构建上下文 = web/,dev=Vite、runtime=nginx 反代 /api)+ compose.yml / compose.prod.yml(`docker compose up` 起全套);vite 代理目标可用环境变量 LORE_API_URL 覆盖(vite.config.ts:8);健康检查打 /api/health(routers/health.py)。

## 结构速查

- `lore/core/protocols.py` — 全部扩展点协议(LLMProvider:stream_completion 产出 text_delta/response 事件;EmbeddingProvider:embed;VectorStore:add/search/remove_document,search 带 workspace_id 过滤且 filter-before-top-k)+ Chunk 数据类
- `lore/core/config.py` — Settings(LORE_ 前缀,`get_settings()` lru_cache);`lore/core/stream.py` — SSE 事件契约(token/tool_call/tool_result/citations/done/error)
- `lore/core/llm.py` — AnthropicProvider(唯一 LLM 实现;无 key 时请求时才报错 → SSE error 事件,启动不失败)
- `lore/db/` — SQLAlchemy async 引擎 + ORM(Workspace/Document/Conversation/Message/User/AuthSession,主键全是 UUID 字符串;Workspace.user_id NULL = 内置共享默认区);新库建表走 create_all,schema 变更走 Alembic(`migrations/`),历史库补列捷径见 session.py 的 ensure_workspace_columns
- `lore/agents/` — base_agent.py(流式 tool-use 循环,上限 `max_iterations`;工具异常永不抛出,以 `"Tool error: ..."` 字符串回喂模型)、runner.py(注册表是 if 链,惰性 import,现有 kind:`chat`/`research`;builder 签名已带 `workspace_id`)、tools/(一文件一工具,现有 search_documents)、chat/ 与 research/(每种 agent 一个目录,builder 固定签名 `build_xxx(provider, store, embedder, settings, *, workspace_id) -> Agent`)
- `lore/rag/` — chunking(段落感知,字符单位)/ embeddings(HashingEmbedder 默认 256 维 + OpenAICompatibleEmbedder,**实现住这里不在 core/**)/ vectorstore(InMemoryVectorStore,纯 Python 余弦线性扫描,按区过滤再排序)/ pipeline(ingest_document / retrieve → Hit,snippet 截 300 字符)
- `lore/chat|knowledge|research|auth/` — 业务域 service:chat(历史持久化 20 条 + 双路 RAG + 会话列表/消息恢复)、knowledge(上传/列表/删除)、research(一次性,无持久化)、auth(PBKDF2 + token 会话,注册接口 403 关闭)
- `lore/api/` — routers(HTTP 薄壳;业务路由一律经 `get_workspace_or_404`,它链式依赖 `get_current_user`)+ contracts(pydantic 模型)
- `web/src/contracts/` — 与后端 contracts + stream.py 镜像的 TS 类型(注意:前端叫 `UploadResult`,后端叫 `UploadResponse`;会话/消息契约 ConversationInfo/MessageInfo 已加)
- `web/src/pages/<域>/` — 每域一个目录(api.ts + 页面);现有 auth/chat/knowledge 三个目录,`researchStream` 已导出但住在 `lib/sse.ts`(尚无 research/ 目录、无页面),加研究页面时应把它迁到 `pages/research/api.ts`
- **前端布局(布局模式移植自 DeepTutor,组件/函数/类名均为 Lore 命名,`ly-` 前缀,配色沿用 Lore)**:九个顶级视图(`lib/views.ts` 的 `AppView`:chat/calendar/kanban/notebook/learning/resources/knowledge/partners/personalization,`CATEGORY_OF` 映射侧栏分类)。`components/layout/app-shell.tsx`(桌面双栏 / <768px 移动抽屉 + h-dvh)+ `page-chrome.tsx`(PageBar 插槽)+ `feature-page.tsx`(**功能页标准**:FeaturePage 滚动页 + PageContainer 1180px 容器(px-6 md:px-9,py-7/9)+ PageHeader(27px 标题/12.5px 描述,level=1 的 meta/actions 自动 portal 进顶栏,`ly-page-icon` 默认隐藏)+ `pageGridClass(2|3|"board")`(容器查询 520/800/1040px 断点 + 12px 间距,`.ly-page-container` 为 container)+ `pageActionClass(primary|secondary)`)+ `planned-page.tsx`(规划中功能统一占位页,不做假 UI)。`components/sidebar/`——app-sidebar:`ly-category-bar`(role=tablist:主页/学习/资料 shelf tab + 分隔线 + 账户 tab 伙伴/个性化收纳组,roving tabindex ←→/Home/End,rail 态转垂直)、**面板滚动器包住 tabpanel**(滚动器 `min-h-0 flex-1 overflow-y-auto pb-2 px-1.5` → `#category-content` role=tabpanel,概览行/分区/记录列表都在其内正常流式滚动;概览行是纯导航不重置会话)、面板按分类渲染(主页=概览行+工作台分区(日历/看板/笔记本)+对话记录分区;资料=概览+聊天历史/知识中心行;导航行带外层 div + sr-only tooltip)、账户收纳组 `ly-account-tabs.is-tucked`(**只显图标**,hover/聚焦/激活才展开标签,见 index.css)、60px 折叠 rail、右缘拖宽 220-45vw、⌘K 命令面板、工作区字母块菜单;history-list 完整记录解剖(`ly-record-header`:heading 内含 h2+计数 **和** actions(排序单选菜单(持久化)+搜索切换钮);搜索行在表头下方展开 autofocus、Esc/X 关闭清空;`ly-record-group` 今天/一周内/更早;行=role=button + text-foreground + 12px 状态点(流式蓝转/idle 琥珀环)+ 标题外包 `inline-flex min-w-0 flex-1` 带 sr-only「对话: 」tooltip + 无标题斜体 `ly-breathing-text`「新对话」占位 + 时间/⋯ 同槽换位(hover 时间隐、⋯ 显)+ 行内改名/删除)。`ly-*` 结构样式集中在 `index.css` 尾部,shelf 图标(路径取自 DeepTutor 图集)在 `shelf-icons.tsx`。页面:ChatPage(页头就地改名、渐隐蒙版滚动区、活动头计时+工具行折叠、rounded-[26px] composer 单按钮状态机、Enter 发送 IME 防护、自动跟随滚动、**卸载时中止流并复位 runtime**)、KnowledgePage(拖放区 + 选择摘要卡 + 文档卡片网格 + 行内删除确认)、LearningPage(1:1 学习 hub:过滤药丸行 + 右侧搜索 + 参考 LearningCard 解构的 muted/45 卡网格 + 记录虚线空态)、ResourcesPage(1:1 SpaceDashboard:分组 section + DashboardCard 悬浮抬升卡,**活计数**(20px tabular 数字 + 单位,加载中脉动;聊天数/文档数独立取数)+ 规划卡)、TaskBoardPage(1:1 KanbanBoard:页头 meta「N 进行中」徽章 + 卡片式添加表单(focus ring)+ board 网格列(secondary/65 底、彩色圆点 + 13px 标题 + 11px 提示 + tabular 计数)+ **拖拽卡片跨列**(drop 列高亮),localStorage 按工作区持久化 `lore-kanban-<wid>`)、CalendarPage(真实月历:周一起始网格/今日高亮/前后月切换,meta=月份标签、action=前后/今天钮)、NotebookPage/PartnersPage(PlannedPage 占位)、PersonalizationPage(Hub 卡片:语言卡点击即切换(计数槽显当前值)+ 角色/技能规划卡)。两份交互规格在 `docs/dt-spec-chat.md` / `docs/dt-spec-kb.md`,改布局先读规格;会话标题/改名/删除端点在 `PATCH|DELETE /api/workspaces/{wid}/conversations/{cid}`,标题=首条用户消息截 80 字(`lore/chat/service.py` 的 `_title_from`)
- `web/src/lib/` — api-client(BASE + check)/ sse(通用 SSE 分帧 + streamSse + researchStream)/ auth(token 存取 + authHeaders 统一鉴权头)/ workspaces
- `migrations/` — Alembic 环境(env.py 从 LORE_ 配置取 URL,异步引擎版)+ versions/;**alembic.ini 保持纯 ASCII**(alembic 用系统 locale 编码读 ini,中文注释在 Windows GBK 下会炸)

## 约定

- 配置一律走 `LORE_` 前缀环境变量(仓库根 .env;只有 .env.example 入库)
- 换实现走 `core/protocols.py` 的协议接缝,不要在业务层直接 import 第三方 SDK(嵌入的现成实现:`rag/embeddings.py` 的 `get_embedder`;LLM:`core/llm.py` 的 `get_provider`)
- **鉴权**:业务路由必须经 `get_workspace_or_404`(自动 401 未认证 + 404 隐藏他人区,存在性不泄露);新建个人区必挂 `user_id`,内置默认区(user_id=NULL)是全登录用户共享的兜底区;前端业务 API 统一用 `lib/auth.ts` 的 `authHeaders()` 带 Authorization;注册开放前保持 403
- **数据库迁移(Alembic)**:改 ORM → `uv run alembic revision --autogenerate -m "..."` → 检查生成的迁移 → `uv run alembic upgrade head`。新库由 create_all 直接建成 head 形状;**由旧版 create_all 建出、无 alembic_version 表的库,先 `uv run alembic stamp head` 登记一次**(startup 的 ensure_workspace_columns 会先补齐历史缺列)。session.py 的 ensure_workspace_columns 只负责跨过历史 schema(补列+回填),**新的 schema 变更不要往里加**,一律走 Alembic
- 加 agent:`agents/<名字>/` 目录(`__init__.py` re-export + `agent.py` 写 SYSTEM_PROMPT + builder)→ `runner.py` 加一个 if 分支(惰性 import builder)→ 在业务 service 里 `build_agent("<kind>", ...)` 并消费 `run_stream` 事件;builder 必须接受 provider/store/embedder/settings + workspace_id
- 加工具:`agents/tools/<名字>.py` 提供 `build_xxx(...) -> Tool` 工厂(handler 必须 async 且返回 str),在目标 agent builder 的 tools 列表加一行;base_agent 不动
- 后端 contracts 或 core/stream.py 改动必须同步 `web/src/contracts/`
- 测试必须可离线跑:Fake provider 从 `app.state.provider` 注入(不是 dependency_overrides),嵌入走默认 hashing,独立 SQLite 在 tmp_path;不要在单测里调真实 API(pytest asyncio_mode=auto,测试无需装饰器);业务路由用例经 conftest 的 `auth`/`auth_bob` fixtures(直接种子用户 + 走真实 /auth/login 拿 Bearer 头)
- CORS 白名单硬编码 `http://localhost:5173`(main.py);新增前端来源要改这里

## 平台化方向(接下来要做的功能与落点)

产品蓝图按「工作区三模块(对话/学习/资料)+ 账户一个性化」组织,完整产品决策(用户画像/差异化战略/建设顺序/非目标)见 `docs/product.md`,新功能优先落在既有扩展点上:

- **工作区隔离 ✅(2026-12 落地)**:ORM 全表挂 `workspace_id`;内置默认工作区(不可删除,user_id=NULL)启动时保证存在,存量数据与未指定区的数据全部归它;检索 filter-before-top-k 按区过滤;会话续聊与消息恢复均拒绝跨区。剩余:规模需要时换持久化向量库(Qdrant/pgvector 实现 VectorStore 协议,替换内存版)
- **账户体系(登录已通,注册关闭)**:User/AuthSession 表 + PBKDF2 + Bearer token 已落地;个人工作区已挂 user_id 且按 owner 隔离。剩余:注册开放策略、账户级个性化(角色/技能参数化 agent builder)
- **考研主线(2026-12 起第一优先,机制展开见 docs/product.md §6)**:① 文档解析(PDF/Word 解析器进 `lore/rag/`,保留页码/块偏移)→ ② 考点地图 MVP(考纲解析 agent:`agents/syllabus/` 目录 + runner 注册;考点树/考点锚点入库:`lore/syllabus/` 业务域;缺口报告)→ ③ 练习(出题/作答/批改/错题,独立业务域)→ ④ 精通之路(掌握度从证据推导)。架构保持科目无关:换科目只换考纲材料与 prompt 配置(首楔子建议计算机 408)
- 对话域:任务看板、学习笔记本(可并行)→ 新业务域 `lore/<域>/` + `api/routers/` + `api/contracts/` + `web/src/pages/<域>/`;笔记本回链来源复用 citations 契约(core/stream.py);历史会话(列表 + 消息恢复 + 改名/删除)已落地——列表在侧栏 HistoryList(按天分组,行内改名/删除),聊天页页头也可改名/删除;工具步与引用未持久化,恢复后按空展示
- 学习域(差异化原则:一切学习功能 = Agent 可见协议 + 证据链,产出回链原文段落、掌握度从证据推导):书籍/阅读集合 → 文档解析器(PDF/Word)进 `lore/rag/`,上传管道接入(当前按 UTF-8 纯文本 decode);**解析器要保留位置信息**(页码/块偏移),阅读工位的分区定位和笔记回链都靠 chunk 索引锚定原文段落;精读(挂书籍)/练习与考点地图(优先级与展开见上方「考研主线」,考纲解析 agent 是考点地图的一环)→ 新 agent(`agents/<名字>/` + runner 注册)配套工具(`agents/tools/`);阅读工位 → `web/src/pages/` 自由拖拽分区工作台(阅读器/笔记/对话面板,布局与编辑器用开源框架,候选:react-resizable-panels 做分区、BlockNote/TipTap 做块级编辑、tldraw/Excalidraw 做白板;白板卡片对象同样携带 chunk 锚点);精通之路掌握度从对话/练习证据推导(依赖练习数据,排后面);协议的流式过程直接复用 SSE 契约(tool_call/tool_result 前端可见)
- 资料域:题库/收藏夹/学习日志/聊天记录归档 → 各自新业务域;知识库已落地,规模需要时换持久化向量库(排期见 docs/product.md §7)
- 个性化域(账户级,横跨该账户的所有工作区):角色(预设 system prompt)与技能(工具组合)→ 把 agent builder 参数化(prompt/tools 来自配置而非硬编码);外部智能体/MCP → 在 `core/protocols.py` 协议接缝上接新实现
- 研究前端页面(**延后**,垂直收敛:研究 Agent 保留为底层能力,产品入口暂缓)→ `web/src/pages/research/`(后端 `/api/workspaces/{wid}/research` 已就绪,前端 `researchStream` 已导出未接线,加页面时把它从 `lib/sse.ts` 迁过去)
