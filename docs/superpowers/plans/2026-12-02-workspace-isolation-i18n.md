# 工作区隔离 + 默认工作区 + 前端 i18n 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 落地 docs/product.md 第一批的①(工作区隔离 + 默认工作区,全栈)并给前端加 zh/en 双语 i18n。

**Architecture:** 工作区是数据隔离边界:新增 `Workspace` ORM 模型,`Document`/`Conversation` 挂 `workspace_id`;`Chunk` 带 `workspace_id`,检索协议加 scope 参数(过滤先于 top-k);所有资源路由嵌套到 `/api/workspaces/{wid}/` 下;前端加工作区切换器。i18n 用 i18next + react-i18next,资源内联,zh-CN 默认、localStorage 持久化。先做 i18n(Task 1,独立),再做工作区(Task 2-8)。

**Tech Stack:** FastAPI + SQLAlchemy 2 async + SQLite(现有);React 19 + Vite 7 + **shadcn/ui**(Tailwind 4,组件源码进仓库,原语按需添加)新增前端依赖:`i18next` + `react-i18next` + shadcn 所需(clsx、tailwind-merge、class-variance-authority、@radix-ui/* 按组件、lucide-react);后端零新依赖。

**Spec:** `docs/product.md`(§4 工作区模型、§5 蓝图、§7 建设顺序)

## Global Constraints

- 仓库不是 git 仓库:计划中的 commit 步骤一律替换为「跑全量后端测试 + pnpm build」检查点(除非用户先 `git init`)
- 测试必须全离线:Fake provider 从 `app.state.provider` 注入,嵌入用默认 hashing,DB 用 tmp_path 下独立 SQLite;禁止真实 API
- 后端零新依赖;前端新增依赖只允许:i18next、react-i18next、shadcn/ui 体系(clsx / tailwind-merge / class-variance-authority / @radix-ui-* / lucide-react)
- **前端组件一律用 shadcn/ui**:组件源码在 `web/src/components/ui/`,按需添加,不引组件库运行时包;现有页面(KnowledgePage/ChatPage)在本计划内统一换成 shadcn 组件
- `lore/core/stream.py` 的 SSE 契约不动;`ChatRequest`/`ResearchRequest` 字段不动
- 后端 contracts 或 stream.py 改动必须同步 `web/src/contracts/`
- UI 默认中文(zh-CN),可切英文;工具异常永不抛出(以 "Tool error: ..." 回喂)
- 旧 lore.db 兼容:启动自动补列 + 回填默认区,不要求用户删库
- pytest `asyncio_mode=auto`,测试无需装饰器

## Review Focus

1. **跨区越权**:拿 A 区的 doc_id/conversation_id 在 B 区操作 → 删除返回 False、聊天静默在 B 区新建会话。测试:Task 4/5。
2. **检索跨区污染**:两区有相似内容时,`retrieve(workspace_id=...)` 的 top-k 必须在过滤之后截取,绝不混入他区 chunk。测试:Task 3。
3. **旧库启动**:存在无 `workspace_id` 列的旧表时启动不崩溃,补列并回填。测试:Task 2。
4. **默认区删除保护**:DELETE 默认区 → 400;非空区删除 → 400。测试:Task 6。
5. **i18n 缺键**:切到 EN 出现裸 key → 资源对象 `as const` + 两语言同形状,tsc 挡住缺键。验证:Task 1 构建步骤。

---

### Task 0: shadcn/ui 初始化 + 现有页面组件替换

**Files:**
- Create: `web/components.json`、`web/src/lib/utils.ts`(cn)、`web/src/components/ui/{button,input,dialog,select,table}.tsx`
- Modify: `web/src/index.css`(shadcn CSS 变量)、`web/src/features/knowledge/KnowledgePage.tsx`、`web/src/features/chat/ChatPage.tsx`、`web/package.json`

**Interfaces:**
- Produces: `@/components/ui/*` 五个原语(Button/Input/Dialog/Select/Table),后续任务只用这些;`cn()` 工具

- [ ] **Step 1:** `pnpm dlx shadcn@latest init`(Tailwind 4 / Vite,默认风格,baseColor neutral)→ `pnpm dlx shadcn@latest add button input dialog select table`
- [ ] **Step 2:** KnowledgePage 的表格/按钮/上传输入、ChatPage 的按钮/输入框换成对应 shadcn 组件(样式类尽量沿用现有暗色基调,不强求像素级一致)
- [ ] **Step 3:** `pnpm build` 通过 → 检查点

### Task 0.5: 前端目录重构(features/ → pages/,用户裁决插入)

**Files:**
- Create: `web/src/pages/chat/`(ChatPage.tsx + api.ts)、`web/src/pages/knowledge/`(KnowledgePage.tsx + api.ts)、`web/src/lib/sse.ts`(streamSse + researchStream,尚无 research 页面,属共享)
- Delete: `web/src/features/`(全部内容迁走)
- Modify: `web/src/App.tsx`、`web/src/main.tsx`(若有引用)

**Interfaces:**
- Produces: 页面私有(api.ts/组件/类型)住 `pages/<页名>/`;跨页共享(sse、contracts、lib、ui)留全局。规则:**只有当前页面用得着的东西才进页面文件夹**;`chatStream` 留 `pages/chat/api.ts`,`streamSse`/`researchStream` 迁 `lib/sse.ts`(research 页面归来时建 `pages/research/` 再收编)

- [ ] **Step 1:** `git mv` 迁移 + import 路径更新 → **Step 2:** `pnpm build` 通过 → **Step 3:** 检查点提交

### Task 1: 前端 i18n(zh/en)

**Files:**
- Modify: `web/package.json`(加依赖)
- Create: `web/src/i18n.ts`
- Modify: `web/src/main.tsx`、`web/src/App.tsx`、`web/src/pages/chat/ChatPage.tsx`、`web/src/pages/knowledge/KnowledgePage.tsx`、`web/src/pages/knowledge/api.ts`(如有用户可见文案)

**Interfaces:**
- Produces: `src/i18n.ts` 导出已初始化的 i18n 实例;两语言资源对象 `as const` 且形状完全一致(缺键 = tsc 报错);命名空间平铺:`app.tabs.chat`、`app.tabs.knowledge`、`chat.*`、`knowledge.*`、`workspace.*`(Task 7 用);localStorage key `lore-lang`,默认 `zh-CN`

- [ ] **Step 1: 安装依赖** `pnpm --filter lore-frontend add i18next react-i18next`
- [ ] **Step 2: 写 `web/src/i18n.ts`**:`i18next.init({ lng: localStorage.getItem("lore-lang") ?? "zh-CN", fallbackLng: "zh-CN", resources: { "zh-CN": { translation: ZH }, en: { translation: EN } } })`;`ZH`/`EN` 为 `as const` 对象,先收录现有全部用户可见文案(聊天/知识库/发送/停止/use_rag 标签/上传/删除/表头/空态等,从现有组件逐一抄录并给英文对译)
- [ ] **Step 3: `main.tsx` 导入 `./i18n`**;`App.tsx` header 加语言切换按钮(「EN / 中文」toggle,点击 `i18n.changeLanguage` 并写 localStorage);三个组件改用 `useTranslation()`,硬编码文案全部换成 `t("key")`;`toLocaleString("zh-CN")` 改为 `toLocaleString(i18n.language)`
- [ ] **Step 4: 验证** `pnpm build` 通过(tsc 挡住两语言形状不一致与缺键)
- [ ] **Step 5: 检查点** 后端不涉及,跳过 pytest

### Task 2: Workspace 模型 + 默认区 + 旧库补列

**Files:**
- Modify: `lore/db/models.py`、`lore/db/session.py`、`lore/main.py`(lifespan)
- Test: `tests/test_workspaces.py`(先建)

**Interfaces:**
- Produces: `Workspace` 模型:`__tablename__="workspaces"`,字段 `id: str(36, pk)`、`name: str(128, nullable=False)`、`is_default: bool(default=False)`、`created_at(DateTime tz, default=utcnow)`;`Document`/`Conversation` 各加 `workspace_id: str(36, FK workspaces.id, index=True, nullable=False)`(Message 不加,经 conversation 隔离);`ensure_workspace_columns(engine: AsyncEngine) -> None`(对 documents/conversations 执行 `ALTER TABLE ... ADD COLUMN workspace_id VARCHAR(36)`,重复列吞 OperationalError);`ensure_default_workspace(session: AsyncSession) -> Workspace`(查 is_default,无则建 name="默认工作区",并把两表 NULL 的 workspace_id 回填为默认区 id,commit);lifespan 顺序:`init_db` → `ensure_workspace_columns` → 开 session 调 `ensure_default_workspace`

- [ ] **Step 1: 写失败测试** `tests/test_workspaces.py`:

```python
async def test_default_workspace_created(app, client):
    resp = await client.get("/api/workspaces")
    assert resp.status_code == 200
    items = resp.json()["items"]
    assert any(w["is_default"] for w in items)

async def test_legacy_db_gets_column_and_backfill(tmp_path):
    # 用裸 SQL 造一张无 workspace_id 的旧 documents 表 + 一行数据,
    # 再跑 ensure_workspace_columns + init_db + ensure_default_workspace,
    # 断言:列存在、旧行 workspace_id == 默认区 id
```

- [ ] **Step 2: 跑测试确认失败**(路由不存在/函数不存在)
- [ ] **Step 3: 实现模型与两个函数**(`ensure_workspace_columns` 里 SQLite `ALTER TABLE` 即可,列先 nullable、回填后由模型约束约束新写入;代码一行注释:`shortcut: SQLite ADD COLUMN 无法补 NOT NULL,靠回填+新写入保证,重建表时收紧`)
- [ ] **Step 4: 跑测试确认通过** `uv run pytest tests/test_workspaces.py -v`(本任务阶段 `/api/workspaces` 路由未建,第一个测试先标 `@pytest.mark.skip("router in task 6")`,第二个纯函数测试必须过)

### Task 2.5: Auth 后端骨架(登录可用,注册留接口未开放;用户裁决插入)

**Files:**
- Modify: `lore/db/models.py`(User、AuthSession)
- Create: `lore/auth/__init__.py`、`lore/auth/service.py`(hash/verify/login/logout)、`lore/api/routers/auth.py`、`lore/api/contracts/auth.py`
- Modify: `lore/api/__init__.py`(注册路由)、`lore/api/contracts/__init__.py`
- Test: `tests/test_auth.py`

**Interfaces:**
- Models: `User`(__tablename__="users":id String36 pk、username String64 unique index、password_hash String256、created_at)、`AuthSession`(__tablename__="auth_sessions":token String64 pk、user_id FK users.id index、created_at)
- `hash_password(raw) -> str` / `verify_password(raw, stored) -> bool`:stdlib `hashlib.pbkdf2_hmac("sha256", 100_000 轮)`,存储格式 `salt$hash`(secrets.token_hex(16) 盐)
- 路由: `POST /api/auth/register {username,password}` → **403** `{"detail":"registration not open yet"}`(入口保留,未开放);`POST /api/auth/login {username,password}` → 200 `LoginResponse{token, user:{id,username}}` / 401 `{"detail":"invalid credentials"}`;`POST /api/auth/logout`(Bearer)→ 204(删 session 行);`GET /api/auth/me`(Bearer)→ `AuthUser` / 401
- Contracts: `LoginRequest{username,password}`、`AuthUser{id,username}`、`LoginResponse{token,user}`;同步 `web/src/contracts/index.ts`
- 零新后端依赖(哈希用 stdlib hashlib/secrets)

- [ ] **Step 1: 写失败测试** `tests/test_auth.py`:register→403;未知用户登录→401;错密码→401;直接在 DB 造用户(用 hash_password)后登录→200 且 token/user 正确;带 token 访问 me→200,无 token→401;logout→204 且再 me→401;hash/verify 往返单测
- [ ] **Step 2: 跑红** → **Step 3: 实现**(login 时序比较用 `hmac.compare_digest`)→ **Step 4: `uv run pytest tests/test_auth.py -v` 绿;全量 `uv run pytest -q` 回归** → **Step 5: 同步 web/src/contracts 三型** → **Step 6: `pnpm build`** → **Step 7: 提交**

### Task 2.6: 默认布局壳(侧边栏 + 工作台 + 登录/注册页;用户裁决插入)

**Files:**
- Create: `web/src/pages/auth/{LoginPage.tsx,RegisterPage.tsx,api.ts}`、`web/src/lib/auth.ts`(getToken/setToken/clearToken,localStorage "lore-token";login/logout/fetchMe)、`web/src/components/Sidebar.tsx`
- Modify: `web/src/App.tsx`(重构为布局壳)、`web/src/i18n.ts`(auth.*、nav.* 键,ZH/EN 同形)
- Test: 无前端测试框架,验收 = `pnpm build` + 手动脚本

**Interfaces:**
- 路由:**状态切换,不引 react-router**(Global Constraints 依赖白名单不含它):App 持 `view: "console" | "login" | "register"`;挂载时有 token 则 GET me 验证(失败清 token 回 login)
- 未登录 → LoginPage;登录成功 → console。console 布局:**左侧 Sidebar(w-56,含品牌名、导航 聊天/知识库、底部 用户名 + 退出登录 + 语言切换——从 header 迁入)**,右侧 `<main>` 渲染当前页(现有 ChatPage/KnowledgePage tab 逻辑移入侧边栏导航)
- RegisterPage:表单齐全但提交按钮 disabled + 提示 `auth.registerDisabled`("注册暂未开放"/"Registration is not open yet")
- `lib/auth.ts`:login(username,password) → {token,user};logout();fetchMe()
- **shadcn blocks 复用(用户裁决):能复用官方 block 就复用**——LoginPage 参考官方 login block(login-01 等),Sidebar 参考官方 sidebar block 结构;块源码从官方 registry 拿(首选 `pnpm dlx shadcn@latest add`,CLI 不行则按官方源码手工拷),适配到现有五原语与暗色基调,不引新依赖、不强求像素还原
- Sidebar props:当前页、导航回调、user、onLogout、语言切换

- [ ] **Step 1: lib/auth.ts + pages/auth/api.ts** → **Step 2: LoginPage + RegisterPage(shadcn 组件)** → **Step 3: Sidebar + App 布局壳重构** → **Step 4: i18n 键 ZH/EN 同形** → **Step 5: `pnpm build` 通过** → **Step 6: 手动验证脚本**:登录 → 工作台;未登录直接访问 → login;注册页按钮 disabled;退出 → login → **Step 7: 提交**

### Task 3: 检索隔离(Chunk/协议/向量库/pipeline/工具)

**Files:**
- Modify: `lore/core/protocols.py`(Chunk、VectorStore)、`lore/rag/vectorstore.py`、`lore/rag/pipeline.py`、`lore/agents/tools/rag_search.py`、`lore/agents/chat/agent.py`、`lore/agents/research/agent.py`、`lore/agents/runner.py`
- Test: `tests/test_rag.py`

**Interfaces:**
- Consumes: Task 2 的 workspace 概念(仅需字符串 id)
- Produces: `Chunk` 加必填字段 `workspace_id: str`(放在 `doc_id` 之后);`VectorStore.search(self, vector, k=4, workspace_id=None)`(None=不过滤,向后兼容);`InMemoryVectorStore.search` 先按 `chunk.workspace_id == workspace_id` 过滤再排序取 top-k;`ingest_document(*, store, embedder, doc_id, workspace_id, filename, content, chunk_size=800, chunk_overlap=100) -> int`(workspace_id 必填关键字参数);`retrieve(store, embedder, query, k=4, workspace_id=None) -> list[Hit]`;`build_rag_search_tool(store, embedder, settings, workspace_id) -> Tool`(handler 调 `retrieve(..., workspace_id=workspace_id)`);builder 签名扩展为 `build_xxx(provider, store, embedder, settings, *, workspace_id: str) -> Agent`;`build_agent(kind, *, provider, store, embedder, settings, workspace_id)` 透传

- [ ] **Step 1: 写失败测试** `tests/test_rag.py` 加:

```python
async def test_retrieve_respects_workspace(store, embedder):
    await ingest_document(store=store, embedder=embedder, doc_id="d1", workspace_id="ws-a", filename="a.txt", content="机器学习基础")
    await ingest_document(store=store, embedder=embedder, doc_id="d2", workspace_id="ws-b", filename="b.txt", content="机器学习基础")
    hits = retrieve(store, embedder, "机器学习", k=4, workspace_id="ws-a")
    assert {h.doc_id for h in hits} == {"d1"}
```

- [ ] **Step 2: 跑测试确认失败**(TypeError: unexpected keyword)
- [ ] **Step 3: 实现上述签名**(filter-before-topk 是硬要求)
- [ ] **Step 4: 跑 `uv run pytest tests/test_rag.py -v` 通过;现有用例若直接构造 `Chunk` 则补 `workspace_id` 参数**
- [ ] **Step 5: 检查点** `uv run pytest -q` 其余套件不因签名变化红(Task 4-6 才改调用方,先让现有调用点编译通过:chat/research builder 调用处暂传 `workspace_id=""`?不行——干脆本任务就给 builder 加参数,service 调用处本任务同步传服务层拿到的值;service 签名在 Task 4/5 改,此处允许最小联动)

### Task 4: knowledge 域隔离

**Files:**
- Modify: `lore/knowledge/service.py`
- Test: `tests/test_workspaces.py`

**Interfaces:**
- Consumes: Task 3 的 `ingest_document(workspace_id=...)`
- Produces: `upload_document(session, *, store, embedder, settings, workspace_id, filename, content) -> Document`(写入 `Document.workspace_id`);`list_documents(session, workspace_id) -> list[Document]`(按区过滤,仍按 created_at 升序);`delete_document(session, *, store, doc_id, workspace_id) -> bool`(先查行:不存在或 `row.workspace_id != workspace_id` 返回 False;存在则删除 DB 行 + commit 后 `store.remove_document`)

- [ ] **Step 1: 写失败测试**:`upload_document` 到 ws-a 后,`list_documents(session, "ws-b")` 为空、ws-a 可见;`delete_document(doc_id, workspace_id="ws-b")` 返回 False 且行还在
- [ ] **Step 2: 确认失败** → **Step 3: 实现** → **Step 4: `uv run pytest tests/test_workspaces.py tests/test_documents.py -v`**(test_documents 旧签名调用会在 Task 6 更新,此处若红属预期,只要求 test_workspaces 绿)
- [ ] **Step 5: 检查点**

### Task 5: chat / research 域隔离

**Files:**
- Modify: `lore/chat/service.py`、`lore/research/service.py`
- Test: `tests/test_chat.py`、`tests/test_research.py`(新增隔离用例;旧用例 Task 6 更新路径)

**Interfaces:**
- Consumes: Task 3 的 `build_agent(..., workspace_id)`、`retrieve(..., workspace_id)`
- Produces: `stream_chat(*, settings, session_factory, provider, store, embedder, workspace_id, message, conversation_id, use_rag)`:新建会话时写 `Conversation.workspace_id`;查 conversation_id 时**校验区**(查不到或不属于当前区 → 一律静默新建当前区会话);历史查询经 conversation 关联天然限区;`retrieve(..., workspace_id=workspace_id)` 双路都带区;`stream_research(*, settings, provider, store, embedder, workspace_id, question)` 传区给 build_agent

- [ ] **Step 1: 写失败测试**:ws-a 存文档 + `FakeToolLLMProvider` 对话时,ws-b 的对话(use_rag=True)citations 的 sources 为空或不含 ws-a 文档;conversation_id 属于 ws-a 时在 ws-b 继续对话 → done 事件返回**新** conversation_id
- [ ] **Step 2: 确认失败** → **Step 3: 实现** → **Step 4: 新用例通过**
- [ ] **Step 5: 检查点**

### Task 6: API 路由改造 + contracts 同步

**Files:**
- Create: `lore/api/routers/workspaces.py`、`lore/api/contracts/workspaces.py`
- Modify: `lore/api/__init__.py`、`lore/api/routers/{chat,documents,research}.py`、`lore/api/contracts/__init__.py`、`tests/test_{documents,chat,research}.py`
- Modify: `web/src/contracts/index.ts`(镜像)

**Interfaces:**
- Consumes: Task 2-5 全部 service 签名
- Produces(路由全表,旧平铺路由删除):
  - `GET /api/workspaces` → `{"items": [WorkspaceInfo]}`
  - `POST /api/workspaces` `{name}` → 201 `WorkspaceInfo`
  - `DELETE /api/workspaces/{wid}` → 204;默认区 → 400 `{"detail":"default workspace cannot be deleted"}`;区内仍有 documents 或 conversations → 400 `{"detail":"workspace not empty"}`
  - `GET|POST /api/workspaces/{wid}/documents`、`DELETE /api/workspaces/{wid}/documents/{doc_id}`(行为/状态码同旧,404 时 `{"detail":"document not found"}`)
  - `POST /api/workspaces/{wid}/chat`、`POST /api/workspaces/{wid}/research`(SSE 不变)
  - wid 不存在 → 404 `{"detail":"workspace not found"}`
- Contracts: `WorkspaceInfo{id: str, name: str, is_default: bool, created_at: datetime}`(TS 侧 created_at: string)、`CreateWorkspaceRequest{name: str}`、`WorkspaceList{items}`;`web/src/contracts/index.ts` 同步三型

- [ ] **Step 1: 更新既有测试到新路径 + 写失败测试**:`POST /api/workspaces` 建 "ws-x" → 201 且 items 含它;`DELETE /api/workspaces/{默认id}` → 400;非空区 DELETE → 400;不存在 wid 的 documents GET → 404
- [ ] **Step 2: 确认失败** → **Step 3: 实现**(`get_workspace_or_404` 依赖放 `routers/workspaces.py` 供三个路由复用;删除区前查两表计数)→ **Step 4: `uv run pytest -q` 全绿(10 旧 + ~8 新)** → **Step 5: 同步 `web/src/contracts/index.ts`** → **Step 6: `pnpm build`**
- [ ] **Step 7: 检查点**(代替 commit)

### Task 7: 前端工作区切换器 + API 改造

**Files:**
- Create: `web/src/lib/workspaces.ts`(listWorkspaces/createWorkspace,跨页共享)、`web/src/components/WorkspaceSwitcher.tsx`
- Modify: `web/src/App.tsx`、`web/src/pages/chat/{api.ts,ChatPage.tsx}`、`web/src/pages/knowledge/{api.ts,KnowledgePage.tsx}`、`web/src/contracts/index.ts`(Task 6 已加类型)

**Interfaces:**
- Consumes: Task 6 的路由;Task 1 的 `workspace.*` i18n 命名空间
- Produces: `listWorkspaces(): Promise<WorkspaceInfo[]>`(解包 items)、`createWorkspace(name)`;api 函数全部加 workspaceId 首参:`uploadDocument(workspaceId, file)`、`listDocuments(workspaceId)`、`deleteDocument(workspaceId, docId)`、`chatStream(workspaceId, body, handlers, signal)`、`researchStream(workspaceId, body, handlers, signal)`;App.tsx 挂载时拉列表、默认选中 `is_default` 区,header 放下拉切换器(建区按钮可后置,先只切);ChatPage/KnowledgePage 接收 `workspaceId` prop 透传给 api

- [ ] **Step 1: 实现 api.ts 与签名改造** → **Step 2: App/页面接线**(挂载拉列表、默认选中 `is_default` 区;header 放下拉切换器 + 「新建工作区」按钮(输入名字 → createWorkspace → 切到新区);切换区后页面重新拉数据;`workspace.*` 文案进 i18n 资源)→ **Step 3: `pnpm build` 通过** → **Step 4: 手动验证**:起后端+前端,建第二个区,上传文档确认两区列表互不可见
- [ ] **Step 5: 检查点** `uv run pytest -q && pnpm build`

### Task 8: 文档同步

**Files:**
- Modify: `README.md`(API 表:新路由全表;环境变量不变;工程结构 tree 不变)
- Modify: `AGENTS.md`(结构速查:workspaces 路由/模型;约定:加「一切资源挂工作区,i18n 键两语言同形状」;平台化方向:① 已落地,更新前置清单)
- Modify: `docs/product.md`(§4 标注多工作区已落地;§5 工作区行加 ✅)

- [ ] **Step 1: 三个文件按上述要点更新**(API 表逐行对照 Task 6 的 Produces)→ **Step 2: `uv run pytest -q && pnpm build` 最终检查点**
