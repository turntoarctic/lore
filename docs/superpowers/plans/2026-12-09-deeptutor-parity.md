# DeepTutor 对齐批次(看板/日历/笔记本上后端 + 聊天全规格 + 练习 MVP + 资料记录页)实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 lore 前端九视图从"裁剪版/占位"推进到 DeepTutor 同形:看板/日历/笔记本(收藏夹)接 lore 后端真实数据,聊天页补齐 markdown 渲染与消息操作,新增练习 MVP 与聊天记录管理页。

**Architecture:** 后端先落 4 个业务域(`lore/tasks|calendar|notebooks|practice/`,统一走 `get_workspace_or_404` 鉴权链)+ 一支手写迁移(0003)+ 契约;前端逐视图对齐 DeepTutor 布局(参照 `D:\408\DeepTutor\web` 对应组件源码),i18n zh-CN 为 canonical、en 用 `satisfies` 强制同形。

**Tech Stack:** FastAPI + SQLAlchemy async + Alembic;React 19 + Vite + Tailwind 4;i18next;新增前端依赖仅:react-markdown、remark-gfm、remark-math、rehype-katex、katex、react-syntax-highlighter(经 pnpm 加进 web/)。

**Spec:** 用户指令(2026-12-09,选项 1+2+4 同时)+ 两份盘点报告(会话内);布局基准 = DeepTutor 源码 `D:\408\DeepTutor\web\...`(任务内给出对应参照文件);lore 交互规格 `docs/dt-spec-chat.md` / `dt-spec-kb.md`。

## Global Constraints

- 测试全离线:Fake provider 从 `app.state.provider` 注入,独立 SQLite 在 tmp_path,禁止调真实 API
- 所有新业务路由必须挂 `Depends(get_workspace_or_404)`;跨区访问一律 404(不泄露存在性)
- 改 ORM 后 schema 变更走 Alembic(`migrations/`,revision 手写编号续 0003+);`alembic.ini` 保持纯 ASCII
- 后端契约改动必须同步 `web/src/contracts/index.ts`;i18n 改 `zh-CN.ts`(canonical)必须同步 `en.ts`(`satisfies` 会挡)
- 前端组件/函数 Lore 命名、样式类 `ly-` 前缀、配色沿用 Lore;不做假 UI(数据没接的功能不渲染假内容)
- 前端所有业务 API 带 `authHeaders()`;组件引用现成的 `feature-page.tsx` 标准(PageHeader/pageGridClass/pageActionClass)
- 每个任务完成即 commit(仓库为 conventional commits + `Co-Authored-By: Claude Code <noreply@anthropic.com>`)

## Review Focus

1. **跨区隔离**:新表全部带 workspace_id;bob 访问 alice 个人区的任务/事件/笔记本/题目必须 404 — Task 2~6 各自的 isolation 测试钉住
2. **regenerate 不得重复存用户消息**:`regenerate=true` 时 stream_chat 跳过存 user message — Task 5 的消息计数测试钉住
3. **时区/边界**:事件按 UTC 存(DateTime(timezone=True)),`from/to` 范围过滤含边界 — Task 3 的范围测试钉住
4. **归档默认隐藏**:GET tasks 默认不含 archived=true,`?archived=true` 才返回 — Task 2 测试钉住
5. **LLM 生成失败降级**:generate 端点解析不出题目时返回 502 + detail,不 500 崩、不入库半成品 — Task 6 测试钉住

---

### Task 1: 六张新表 + 迁移 0003

**Files:**
- Modify: `lore/db/models.py`(文件尾部追加)
- Create: `migrations/versions/0003_parity_tables.py`

**Interfaces(后续任务依赖的精确形状):**
- `Task(id:str36 pk, workspace_id:FK workspaces.id idx, title:String(256), note:Text nullable, status:String(16) default "todo", due_date:String(10) nullable "YYYY-MM-DD", color:String(16) nullable, archived:bool default False, position:int default 0, created_at)`
- `CalendarEvent(id, workspace_id:FK idx, title:String(256), notes:Text nullable, color:String(16) nullable, all_day:bool default False, start_at:DateTime(timezone=True), end_at:DateTime(timezone=True) nullable, created_at)`
- `Notebook(id, workspace_id:FK idx, name:String(128), color:String(16) nullable, created_at)`
- `NotebookRecord(id, notebook_id:FK notebooks.id idx, workspace_id:FK idx, kind:String(32) default "chat_snippet", content:Text, summary:String(512) nullable, conversation_id:String(36) nullable, message_id:String(36) nullable, created_at)`
- `Question(id, workspace_id:FK idx, doc_id:FK documents.id nullable, question:Text, options:Text nullable(JSON 数组字符串), answer:Text, explanation:Text nullable, kind:String(16) default "qa", interval_days:int default 0, next_due:DateTime nullable, created_at)`
- `Attempt(id, question_id:FK questions.id idx, workspace_id:FK idx, grade:String(16), created_at)`
- 迁移 `revision="0003_parity_tables"`, `down_revision="0002_conversation_title"`(对照 0002 的文件风格手写 create_table/drop_table)

- [ ] Step 1: models.py 追加六类(对照既有 `Document` 写法:全部 `String(36)` 主键 + `utcnow` 默认)
- [ ] Step 2: 手写 `0003_parity_tables.py`(upgrade 建 6 表 / downgrade 全 drop;无数据回填)
- [ ] Step 3: 验证:`uv run alembic upgrade head` 对仓库 lore.db 成功(该库无 alembic_version,先 `uv run alembic stamp head -1`?不 —— 按 AGENTS.md:旧库先 `uv run alembic stamp 0002_conversation_title` 再 upgrade;记录进提交信息);`uv run pytest -q` 全绿(create_all 路径不受影响)
- [ ] Step 4: Commit `feat(db): add task/calendar/notebook/question tables (migration 0003)`

### Task 2: 看板域 lore/tasks/

**Files:**
- Create: `lore/tasks/__init__.py`(re-export)、`lore/tasks/service.py`、`lore/api/routers/tasks.py`、`lore/api/contracts/tasks.py`
- Modify: `lore/api/contracts/__init__.py`、`lore/api/__init__.py`(include_router)
- Test: `tests/test_tasks.py`

**Interfaces:**
- `service.list_tasks(session, workspace_id, archived=False) -> list[Task]`(按 status todo<doing<done、position、created_at 排序)
- `service.create_task(session, workspace_id, data: TaskCreate) -> Task`
- `service.update_task(session, workspace_id, task_id, data: TaskUpdate) -> Task | None`
- `service.delete_task(session, workspace_id, task_id) -> bool`
- 路由:`GET|POST /workspaces/{wid}/tasks`、`PATCH|DELETE /workspaces/{wid}/tasks/{task_id}`;GET 带 `?archived=true` 才含归档
- 契约:`TaskInfo(id,title,note,status,due_date,color,archived,position,created_at)`、`TaskCreate(title, status="todo", note?, due_date?, color?)`、`TaskUpdate(全可选)`、`TaskList`

- [ ] Step 1: 写失败测试 `tests/test_tasks.py`:create→list 可见;PATCH 改 status/due_date/color;PATCH archived=true 后默认 list 不含、`?archived=true` 含;DELETE 204;**isolation**:alice 建个人区任务,bob GET 该区 404(参照 `tests/test_workspaces.py` 建个人区的方式)
- [ ] Step 2: `uv run pytest tests/test_tasks.py -v` → FAIL(模块不存在)
- [ ] Step 3: 实现 service/router/contracts(模式对照 `lore/chat` + `routers/chat.py`);`api/__init__.py` 挂 `tasks.router`
- [ ] Step 4: `uv run pytest tests/test_tasks.py -v` → PASS;全量 `uv run pytest -q` 无回归
- [ ] Step 5: Commit `feat(api): workspace-scoped task board domain`

### Task 3: 日历域 lore/calendar/

**Files:**
- Create: `lore/calendar/__init__.py`、`lore/calendar/service.py`、`lore/api/routers/calendar.py`、`lore/api/contracts/calendar.py`
- Modify: `lore/api/contracts/__init__.py`、`lore/api/__init__.py`
- Test: `tests/test_calendar.py`

**Interfaces:**
- `service.list_events(session, workspace_id, from_at: datetime | None, to_at: datetime | None) -> list[CalendarEvent]`(start_at 升序;from/to 与 `[start_at, end_at or start_at]` 有交集即命中,end_at 为 NULL 时用 start_at)
- `service.create_event / update_event / delete_event`(签名同 Task 2 模式)
- 路由:`GET /workspaces/{wid}/calendar/events?from=&to=`(ISO datetime,可缺省)、`POST|PATCH|DELETE` 同上模式
- 契约:`CalendarEventInfo(id,title,notes,color,all_day,start_at,end_at,created_at)`、`CalendarEventCreate(title, all_day=False, start_at, end_at?, notes?, color?)`、`CalendarEventUpdate(全可选)`、`CalendarEventList`

- [ ] Step 1: 失败测试:create→`?from&to` 命中/不命中边界(事件 start 恰等于 to → 命中;from 晚于事件 end → 不命中);all_day 事件跨日;PATCH 改 time/color;DELETE 204;isolation 404
- [ ] Step 2: 运行确认 FAIL
- [ ] Step 3: 实现
- [ ] Step 4: PASS + 全量绿
- [ ] Step 5: Commit `feat(api): workspace-scoped calendar events domain`

### Task 4: 笔记本(收藏夹)域 lore/notebooks/

**Files:**
- Create: `lore/notebooks/__init__.py`、`lore/notebooks/service.py`、`lore/api/routers/notebooks.py`、`lore/api/contracts/notebooks.py`
- Modify: `lore/api/contracts/__init__.py`、`lore/api/__init__.py`
- Test: `tests/test_notebooks.py`

**Interfaces:**
- `service.list_notebooks / create_notebook / update_notebook(name?, color?) / delete_notebook(级联删 records, 返回 bool)`
- `service.add_record(session, workspace_id, notebook_id, data: RecordCreate) -> NotebookRecord | None(笔记本不存在→None)`
- `service.list_records(session, workspace_id, notebook_id) -> list | None`
- `service.delete_record(session, workspace_id, notebook_id, record_id) -> bool`
- 路由:`GET|POST /workspaces/{wid}/notebooks`、`PATCH|DELETE /notebooks/{nid}`、`GET|POST /notebooks/{nid}/records`、`DELETE /notebooks/{nid}/records/{rid}`
- 契约:`NotebookInfo(id,name,color,created_at)`、`NotebookCreate(name, color?)`、`NotebookUpdate(name?, color?)`、`NotebookList`、`NotebookRecordInfo(id,kind,content,summary,conversation_id,message_id,created_at)`、`RecordCreate(content, summary?, kind="chat_snippet", conversation_id?, message_id?)`、`NotebookRecordList`

- [ ] Step 1: 失败测试:CRUD + 加记录/列记录/删记录;删笔记本后其 records 查无(直接 select NotebookRecord 断言 0);isolation 404
- [ ] Step 2: FAIL 确认
- [ ] Step 3: 实现
- [ ] Step 4: PASS + 全量绿
- [ ] Step 5: Commit `feat(api): workspace-scoped notebook (favorites) domain`

### Task 5: 聊天消息操作 + 建议词(后端)

**Files:**
- Modify: `lore/chat/service.py`(stream_chat 签名 + 3 个新函数)、`lore/api/routers/chat.py`、`lore/api/contracts/chat.py`、`lore/core/config.py`(新增 `chat_starters: str = ""`)
- Test: `tests/test_chat.py`(追加)

**Interfaces:**
- `stream_chat(..., regenerate: bool = False)`:True 时不落用户消息、以既有历史直接生成(message 参数忽略;conversation_id 必填,服务端校验会话属于该区)
- `service.edit_user_message(session, workspace_id, cid, mid, content) -> bool`:仅 user 角色可编辑;更新内容并删除该消息之后的所有消息
- `service.delete_message_from(session, workspace_id, cid, mid) -> bool`:删除该消息及其后所有消息
- 路由:`PATCH /workspaces/{wid}/conversations/{cid}/messages/{mid}`(body `EditMessageRequest{content}`)、`DELETE .../messages/{mid}`(204)、`GET /workspaces/{wid}/chat/suggestions` → `SuggestionList{items: list[str]}`(settings.chat_starters 按 `,` 切分,空→`[]`)
- `ChatRequest` 增字段 `regenerate: bool = False`
- 契约新增:`EditMessageRequest`、`SuggestionList`;TS 侧在 Task 9 镜像

- [ ] Step 1: 失败测试(追加到 test_chat.py,复用既有 fake provider 流式用例的断言方式):①edit:user 消息改内容、其后消息全删、assistant 角色调 PATCH 返回 404;②`regenerate=true` 调 /chat:消息总数 = 旧 assistant 删净 + 新增 1 条 assistant(用户消息不重复);③delete_message_from 删尾;④suggestions:设 `LORE_CHAT_STARTERS="a,b"`(monkeypatch env + get_settings.cache_clear)返回 ["a","b"],默认返回 []
- [ ] Step 2: FAIL 确认
- [ ] Step 3: 实现;stream_chat 的 regenerate 分支注意历史仍截最近 20 条逻辑不变
- [ ] Step 4: PASS + 全量绿
- [ ] Step 5: Commit `feat(api): chat message edit/delete/regenerate + starter suggestions`

### Task 6: 练习域 lore/practice/

**Files:**
- Create: `lore/practice/__init__.py`、`lore/practice/service.py`、`lore/api/routers/practice.py`、`lore/api/contracts/practice.py`
- Modify: `lore/api/contracts/__init__.py`、`lore/api/__init__.py`
- Test: `tests/test_practice.py`

**Interfaces:**
- `service.next_due_for(grade: str, interval_days: int, now: datetime) -> tuple[int, datetime]`(纯函数):again→(0, now);hard→(max(1,interval), now+interval);good→(interval+1, …);easy→(max(2, interval*2), …)
- `service.generate_questions(session, provider, workspace_id, doc_id, count) -> list[Question]`:取文档内容截 6000 字,单轮 provider 调用(prompt 要求输出 JSON 数组,元素含 question/options/answer/explanation),容错解析(剥 ```json 围栏,`json.loads` 失败 → raise `GenerationError`);成功才入库
- `service.list_questions(session, workspace_id, due_only: bool) -> list[Question]`(due_only: next_due <= utcnow or NULL)
- `service.record_attempt(session, workspace_id, question_id, grade) -> Attempt | None`;`service.summary(session, workspace_id) -> dict{total, due, mistakes}`(mistakes = 最新一次 attempt 为 again 的题目数)
- 路由:`POST /workspaces/{wid}/practice/generate`(body `GenerateRequest{doc_id, count=5}`,上限 10;GenerationError→HTTP 502)、`GET .../practice/questions?due=`、`POST .../practice/questions/{qid}/attempt`(body `AttemptCreate{grade}`,grade 白名单外 422)、`DELETE .../questions/{qid}`、`GET .../practice/summary`
- 契约:`QuestionInfo(id,doc_id,question,options(list[str]|None — service 侧 json.loads),answer,explanation,kind,interval_days,next_due,created_at)`、`QuestionList`、`GenerateRequest`、`AttemptCreate`、`AttemptInfo`、`PracticeSummary`

- [ ] Step 1: 失败测试:`next_due_for` 四档纯函数断言(固定 now);attempt 各档落库 + next_due 更新;summary 计数;list due_only 过滤;generate:测试内自定义微型 Fake(`class QFake: async def stream_completion(...)` yield 含 ```json 数组的文本,对照 `tests/fakes.py` 的 provider 接口签名)注入 `app.state.provider` → 题目入库;再注入只回废话的 Fake → 502 且库中无新增
- [ ] Step 2: FAIL 确认
- [ ] Step 3: 实现
- [ ] Step 4: PASS + 全量绿
- [ ] Step 5: Commit `feat(api): practice question bank with SRS-lite review`

### Task 7: 契约 TS 镜像 + 新前端依赖

**Files:**
- Modify: `web/src/contracts/index.ts`(追加 Task/CalendarEvent/Notebook/NotebookRecord/Question/Attempt/EditMessageRequest/SuggestionList 等类型,命名与后端契约一一对应;lore 惯例:后端 `UploadResponse`↔前端 `UploadResult` 这类历史差异不新增)
- Modify: `web/package.json`(pnpm add react-markdown remark-gfm remark-math rehype-katex katex react-syntax-highlighter + `@types/react-syntax-highlighter` -D)
- Modify: `web/src/lib/notebooks.ts`(新建:NotebookConsole 与 ChatPage 共用的客户端函数 list/create/update/delete notebooks + list/add/delete records,模式对照 `pages/chat/api.ts`)

- [ ] Step 1: 契约类型 + lib/notebooks.ts + 依赖安装(`cd web && pnpm install`)
- [ ] Step 2: `cd web && pnpm build` 通过(类型即验证)
- [ ] Step 3: Commit `feat(web): contracts + notebook client + markdown deps for parity batch`

### Task 8: 看板前端上后端(1:1 布局对齐)

**Files:**
- Modify: `web/src/pages/kanban/TaskBoardPage.tsx`、新建 `web/src/pages/kanban/api.ts`
- Modify: `web/src/i18n/locales/zh-CN.ts` + `en.ts`(kanban.* 新键)
- 参照布局源:`D:\408\DeepTutor\web\features\tasks\components\KanbanBoard.tsx`、`web\components\tasks\TaskColorPicker.tsx`(读它对齐列头/卡片/过滤器的结构与类名风格,组件名仍用 Lore 命名)

**Interfaces:** `api.ts` 导出 `listTasks/createTask/updateTask/deleteTask(workspaceId, ...)`,消费 Task 7 契约。

- [ ] Step 1: 数据层切后端(工作区切换重取;乐观更新 PATCH);删 localStorage 持久化(保留一次迁移:首次加载时若 `lore-kanban-<wid>` 有数据且服务端为空,导入后清除该键)
- [ ] Step 2: 补 DeepTutor 有而 lore 缺的交互:点卡片开编辑 popover(标题/备注/到期日/颜色,参照 TaskColorPicker 色板);列头色定制;到期日过滤器(全部/今天/本周);归档开关 + 归档列表区
- [ ] Step 3: i18n 两键文件同步补 `kanban.edit/delete_confirm/filter_all/filter_today/filter_week/archive/archived/…`
- [ ] Step 4: `cd web && pnpm build` 通过;`uv run lore start --dev` 手动:拖拽跨列刷新后仍在、归档过滤、编辑落库
- [ ] Step 5: Commit `feat(web): kanban on backend with edit/due-filter/archive (DT parity)`

### Task 9: 日历前端事件(1:1 布局对齐)

**Files:**
- Modify: `web/src/pages/calendar/CalendarPage.tsx`;新建 `web/src/pages/calendar/api.ts`、`web/src/pages/calendar/EventEditor.tsx`
- Modify: i18n 两文件(calendar.* 新键)
- 参照:`D:\408\DeepTutor\web\features\calendar\components\`(MonthView / AgendaView / EventEditor / MiniMonth)

**Interfaces:** `api.ts` 导出 `listEvents(workspaceId, from?, to?) / createEvent / updateEvent / deleteEvent`。

- [ ] Step 1: 月视图格子渲染事件 chip(all-day 条 + 定时事件含时间前缀),超出格子的折叠 +N;点任意日期空白开 EventEditor 预填该日;点 chip 开编辑;删除带确认
- [ ] Step 2: Agenda 视图(当月事件按日分组列表);视图切换 tabs(月/ agenda;周/日 time-grid 本轮**不做**,在页面留视图占位 tabs 但隐藏,注明后续)
- [ ] Step 3: i18n 同步;`pnpm build` 通过;`lore start --dev` 手动:建事件→月视图可见→agenda 可见→改期→删除
- [ ] Step 4: Commit `feat(web): calendar month+agenda views on backend events (DT parity)`

### Task 10: 笔记本控制台(收藏夹 1:1)

**Files:**
- 改写: `web/src/pages/notebook/NotebookPage.tsx`(去 PlannedPage);新建 `web/src/components/notebook/` 下按需组件(记录行、色板)
- Modify: i18n(notebook.* 新键)
- 参照:`D:\408\DeepTutor\web\components\notebook\NotebookConsole.tsx`

- [ ] Step 1: 笔记本卡片网格(名称/色点/记录数/相对时间)+ 新建(名称+色板)/改名/删确认;选中进记录列表页(页头返回)
- [ ] Step 2: 记录列表:kind 图标 + content 摘要 + summary + 相对时间;定位原文(conversation_id 存在时按钮跳 chat 视图并带 conversationId — 经 `lib/views.ts` 现有导航回调);删除确认;空态
- [ ] Step 3: i18n;`pnpm build`;手动:建本→聊天保存一条(Task 11 后回补验证)→定位跳转
- [ ] Step 4: Commit `feat(web): notebook console on backend (DT favorites parity)`

### Task 11: 聊天页 DeepTutor 对齐(markdown/导航/建议词/保存到笔记本)

**Files:**
- Modify: `web/src/pages/chat/ChatPage.tsx`、新建 `web/src/pages/chat/MessageMarkdown.tsx`、`web/src/pages/chat/SaveToNotebookModal.tsx`
- Modify: `web/src/pages/chat/api.ts`(editMessage/deleteMessage/getSuggestions + chatStream 增 regenerate 透传)
- Modify: i18n(chat.* 新键)
- 参照:`D:\408\DeepTutor\web\features\chat\messages\`(markdown 渲染分层)、`web\components\chat\home\StarterSuggestions.tsx`、`TurnNavigator.tsx`;以及 lore 自己的 `docs/dt-spec-chat.md` 的「Lore omits」清单(本任务 = 该清单的可实现子集)

**Interfaces:** 消费 Task 5 后端端点 + Task 7 `lib/notebooks.ts`。

- [ ] Step 1: 助手消息正文换 `MessageMarkdown`(react-markdown + gfm + math(katex css 引入 index.css)+ react-syntax-highlighter 暗色主题;**不引 rehype-raw**,LLM 输出不做原始 HTML 注入);打字机平滑(流式期间每帧仅追加渲染缓冲)
- [ ] Step 2: 消息操作:user 气泡 hover 编辑(inline textarea→PATCH edit→以 regenerate 流式重答);助手消息 hover 重新生成(DELETE 尾部→regenerate 流)/删除(其后的全删,confirm);turn 导航器(右缘 ‹ › 按轮跳滚动,轮=成对 user+assistant)
- [ ] Step 3: 空态建议词行(getSuggestions 非空才渲染,点击即填 composer);助手消息菜单加「保存到笔记本」→ SaveToNotebookModal(选本/新建本→POST record,kind=chat_snippet,content=该消息文本,conversation_id/message_id 回链)成功 toast
- [ ] Step 4: i18n;`pnpm build`;`lore start --dev` 手动:markdown 列表/代码块/公式渲染、编辑重答不重复用户消息、建议词、保存到笔记本→笔记本页可见→定位跳回
- [ ] Step 5: Commit `feat(web): chat markdown, message ops, suggestions, save-to-notebook (DT parity)`

### Task 12: 练习前端(LearningHub 卡片 → 练习视图)

**Files:**
- 新建: `web/src/pages/practice/PracticePage.tsx` + `api.ts` + `PracticeSession.tsx`(评审 runner);`web/src/pages/practice/GenerateDialog.tsx`(选文档生成)
- Modify: `web/src/lib/views.ts`(AppView 增 `"practice"`,CATEGORY_OF 归 learning)、`web/src/App.tsx`(新视图挂载)、`web/src/components/sidebar/app-sidebar.tsx`(Learning tabpanel 增 Practice 行,参照 DeepTutor `page-sections.ts` 的 Learning shelf 顺序)、`web/src/components/sidebar/command-palette.tsx`(Jump-to 增 practice)、`web/src/pages/learning/LearningPage.tsx`(Practice 卡片从"Planned"改跳转)
- Modify: i18n(practice.* + nav.practice)
- 参照:`D:\408\DeepTutor\web\components\learning\practice\`(ReviewHome / PracticeSession / PracticePage 库视图)

- [ ] Step 1: ReviewHome:summary 三计数(全部/待复习/错题)+ 开始复习按钮(due 队列)+ 题库/错题 tabs + 「从知识库生成」入口(选文档→POST generate→入 bank)
- [ ] Step 2: PracticeSession:题目卡(问/选项或作答)→ 显示答案 + 解释 → 四档评分(again/hard/good/easy,色按 DeepTutor)→ 下一题;完屏统计;中途退出确认
- [ ] Step 3: i18n;`pnpm build`;手动:生成 3 题(需 LORE_ANTHROPIC_API_KEY;无 key 时 GenerateDialog 错误横幅——离线降级)→ 复习一轮 → summary 计数变化
- [ ] Step 4: Commit `feat(web): practice view with review sessions (DT parity, kaoyan mainline)`

### Task 13: 资料域聊天记录管理页

**Files:**
- 新建: `web/src/pages/chat-history/ChatHistoryPage.tsx`(复用 `components/sidebar/history-list.tsx` 的行解剖与 `pages/chat/api.ts` 既有端点,不新增后端)
- Modify: `web/src/lib/views.ts`(AppView 增 `"chat-history"`,CATEGORY_OF 归 resources)、`web/src/App.tsx`、`app-sidebar.tsx`(Resources 面板「聊天历史」行改指新视图)、command palette、i18n(resources.* / nav.*)
- 参照:`D:\408\DeepTutor\web\components\space\ChatHistorySection.tsx`

- [ ] Step 1: 全量会话列表(搜索/排序/按天分组复用 history-list 逻辑抽公用或复制调形)+ 行内改名/删除(确认)+ 点击进入该会话(切 chat 视图带 conversationId)
- [ ] Step 2: i18n;`pnpm build`;手动:改名/删除/跳转
- [ ] Step 3: Commit `feat(web): resources chat-history management page (DT parity)`

### Task 14: 侧边栏 1:1 布局重做(用户 2026-12-09 追加)

**Files:**
- Modify: `web/src/components/sidebar/`(app-sidebar / history-list / command palette / shelf-icons)、`web/src/components/layout/app-shell.tsx`、`web/src/lib/views.ts`(AppView/CATEGORY_OF 与侧栏分类映射)、i18n(nav.* 新键)
- Modify: `web/src/index.css`(`ly-*` 侧栏结构样式段)

**参照(1:1 布局基准,全部在 `D:\408\DeepTutor\web`):** `components/sidebar/SidebarShell.tsx`、`SidebarNav.tsx`、`CategoryNavigation.tsx`、`UtilitySidebar.tsx`、`WorkspaceSidebar.tsx`、`ShelfIcons.ts`、`lib/sidebar-entries.ts`、`lib/sidebar-layout.ts`、`hooks/useSidebarResize.ts`;对照测试 `tests/sidebar-*.spec.tsx`

- [ ] Step 1: 通读上述 DT 源码,列出现 lore 侧栏与其结构差异清单(分类层级/分区/记录列表/收纳组/rail/拖宽/命令面板入口),按差异逐项重做;组件/函数 Lore 命名,`ly-` 前缀,配色沿用 Lore
- [ ] Step 2: 十一个视图(含 practice/chat-history)全部挂进 DT 同形分类;⌘K、工作区菜单、记录行解剖保持在位
- [ ] Step 3: `pnpm build`;手动桌面双栏 + <768px 抽屉 + rail 折叠各过一遍;Commit `feat(web): sidebar 1:1 DT layout`

### Task 15: 收尾集成验证

- [ ] Step 1: `uv run pytest -q`(预期 37 + 新增 ~20 全绿);`cd web && pnpm build`
- [ ] Step 2: `uv run lore start --dev` 全页手动过一遍(登录→九视图);对照 DeepTutor 同页截图/源码核对布局结构(列宽/卡片形/色板/排序)
- [ ] Step 3: 更新 `AGENTS.md`(新域、新视图、键名)+ 本计划勾选;Commit `docs: AGENTS.md for parity batch`
- [ ] Step 4: push 分支 `feat/deeptutor-parity`(自 `feat/workspace-auth-ui` 切出,堆叠 PR)

## 自查记录

- 覆盖:用户选项 1(kanban/calendar/notebook 后端+前端)、2(聊天 markdown/建议词/消息操作;分支多变体、语音、附件、think 卡、mermaid 明确不在本批)、4(三视图布局 1:1 参照 DT 源码执行)、阶段 2(practice MVP + resources 记录页)— 已全落任务
- 类型一致:契约名在 Task 2~6 定义、Task 7/9~13 消费,均按上表拼写
- Review Focus 5 条 → Task 2/3/5/6 测试覆盖
