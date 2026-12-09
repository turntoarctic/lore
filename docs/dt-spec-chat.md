# DeepTutor 聊天界面 布局与交互规格（chat UI LAYOUT + INTERACTION SPEC）

> 依据 DeepTutor 仓库 web/ 前端源码（Next.js App Router + Tailwind）整理，供复刻布局与交互使用。
> **颜色不在本规格范围内**；涉及状态差异时只描述“填充/描边/形状/动效”。所有尺寸、圆角、留白、层级均来自源码实测值。
> 文中每个交互按「触发 → 行为 → 状态变化」描述。

---

## 0. 页面入口与整体结构

- 路由 /chat 与 /chat/[sessionId] 都是薄壳，直接渲染同一个组件 ChatWorkspace（features/chat/components/ChatWorkspace.tsx）。**聊天页面本身不包含会话列表**；会话列表在全局应用外壳的左侧边栏中（WorkspaceSidebar → LayoutSidebarShell → SidebarShell）。
- 页面骨架（DOM 层级，缩进表示嵌套）：

    <div class="relative h-full overflow-hidden">            <!-- 页面根 -->
      <div class="chat-preview-shell flex h-full flex-col overflow-hidden">  <!-- 纵向主轴 -->
        <div class="dt-chat-head mx-auto w-full max-w-[960px] flex-wrap ..."> <!-- ① 页头 -->
        <div class="flex w-full flex-1 min-h-0 flex-col">                     <!-- ② 内容列 -->
          [加载态 | 空态欢迎 | 消息滚动区]
          [提交失败横幅(条件)]
          <ChatComposer/>                       <!-- ③ 底部输入区（钉在底部） -->
          <StarterSuggestions/>                 <!-- 仅空态 -->
          <div style="flex-grow: 0|1.4; transition: 650ms"/>  <!-- 弹性垫片 -->
        </div>
      </div>
    </div>
    <FilePreviewDrawer/> <SessionViewerPanel/>  <!-- 抽屉 / 右侧活动面板（浮层） -->

- chat-preview-shell：当文件预览抽屉打开且视口足够宽时，整个聊天列被推左（drawer 占右侧）；窄视口时抽屉改为覆盖。
- 中央内容列统一 max-w-[960px] mx-auto px-6（页头、消息列、输入框三者同轴）。

---

## 1. 左侧会话列表（应用外壳侧边栏）

### 1.1 尺寸与结构

- 展开宽度：CSS 变量 --sidebar-width，默认 **272px**；可拖拽调整，范围 **220–480px**，且不超过视口宽 45%；持久化在 localStorage（key 为 deeptutor.sidebar.width）。移动端（<md）：宽 220px、max-w 85vw，作为抽屉+遮罩。
- 折叠态：**60px 图标栏**（w-[60px]），只留图标；展开/折叠互切：
  - 展开态头部右侧 ChevronsLeft（“收起侧栏”）；折叠态顶部 ChevronsRight（“展开侧栏”）。
  - 触发 → 行为 → 状态：点击按钮 → 写入全局 AppShellContext 的 sidebarCollapsed → aside 在 60px 栏与展开面板间切换（width 过渡 200ms）。移动端忽略折叠偏好（抽屉模式始终全展开）。
- 展开态纵向结构：

    <aside class="flex h-dvh flex-col bg-[--secondary]" style="--sidebar-width: 272px">
      <div class="dt-sidebar-header">  <!-- 工作区菜单(账户) + 搜索 + 收起 -->
      <CategoryTabs/>                  <!-- 顶部一级导航(对话/学习/伙伴…) -->
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
        <section class="dt-navigation-section dt-session-section">
          <RecordHeader/>              <!-- 标题 + 计数 + 排序 + 搜索（见 5.4） -->
          <OrganizedSessionList/>      <!-- 会话行（见 5.x） -->
      </div>
      <div class="dt-sidebar-footer">  <!-- “新对话”按钮 + 设置按钮 -->
      <div role="separator" class="absolute inset-y-0 -right-1 w-2 cursor-col-resize"/> <!-- 拖拽手柄 -->
    </aside>

- 底部：“新对话”（SquarePen 图标+文字，点击 = 新建会话并跳 /chat，快捷键 Cmd/Ctrl+Shift+O）+ 设置入口。
- 搜索按钮（顶部/折叠栏）：打开 CommandPalette（Cmd/Ctrl+K），可搜会话与导航项。

### 1.2 侧边栏拖拽调宽（useSidebarResize）

- 触发：按住右缘命中区（外层 8px、w-2，role=separator，带 aria-valuemin/max/now）左键拖动。
- 行为：pointer capture；宽度 = 起始宽 + dx，实时 clamp(220, min(480, 45vw)) 并写 localStorage；拖拽期间 body 设 cursor: col-resize; user-select: none。
- 状态变化：resizing → 手柄内 2px 竖线高亮；宽度变量即时生效。
- 附加：**双击恢复默认 272px**；键盘聚焦手柄后 ←/→ ±10px（Shift ±40px）、Home/End = 最小/最大。

### 1.3 会话数据与行状态

- 列表 = 当前工作区的全部会话，过滤掉已归档（preferences.archived）、辅导子线程（parent_session_id）与笔记会话；学习类会话归入“学习”分区。
- 排序基准（organizeSessionTree）：**置顶(pin) > 正在流式输出(live) > 更新时间倒序**。“live”取自前端运行时状态而非数据库 status（避免僵尸 running 钉顶）。
- 行首状态标记（SessionAvatar，12px）：
  - running：微型思维 orb 动画（速度 1.3）；
  - unread：实心圆点（对方答完而你没看）；
  - failed：实心圆点的另一态（最近一轮失败）；
  - idle：空心细描圆环；hover 行时描边透明度提升。
  - 阅读类会话 idle 态为“页面”形（圆角矩形）而非圆。
  - 置顶行标题右侧常驻 Pin 小图标。

---

## 2. 页头（聊天区顶部）

DOM：

    <div class="dt-chat-head mx-auto max-w-[960px] flex flex-wrap items-center justify-between gap-x-3 px-6 pt-3 pb-0">
      <PageBarSlot name="instance">   <!-- 左：标题区 -->
      <PageBarSlot name="actions" class="flex shrink-0 items-center gap-0.5">  <!-- 右：动作按钮组 -->
    </div>

### 2.1 标题区（左）

- 三种形态：
  1. **标题挂在应用页头条上**（titleInBar）：渲染面包屑 ChatLocation（“聊天 / 本会话”实例 crumb）。点击标题弹菜单：最近会话列表（60 条，过滤归档/子线程/学习会话）、搜索（40 条）、顶部“新聊天”、底部“全部会话”链接，菜单内含“重命名”入口。
  2. **普通模式**：标题是一个按钮（serif 17px 半粗、圆角 xl、hover 出浅底）。hover 所在组（group/title）时右侧浮现 PenLine 小笔图标。触发：单击标题 → 进入就地编辑（第 3 形态）。尚无会话（草稿）时禁用并提示“开始对话后才能重命名”。
  3. **就地编辑**：<input>（圆角 xl、带边框、px-3 py-1.5、serif 17px、maxLength 100、autofocus）。**Enter/失焦提交，Escape 取消**；提交中显示“Saving...”，失败显示错误提示文字。
- 附加状态行内标注：已归档时显示 “Archived · Restore”（点击 Restore 恢复并回到列表）。

### 2.2 动作按钮组（右）

统一规格 HeaderActionButton：32×32（h-8 w-8）圆角 lg、无边框裸图标(16px)、hover 出浅底、按下 scale-90；tooltip 在下方；开关型带 aria-pressed，菜单型带 aria-haspopup + aria-expanded。菜单开着时按钮呈“按下”底色且 tooltip 抑制。

| 按钮 | 图标 | 交互 |
|---|---|---|
| 页面自定义 | — | 打开页面定制面板（compact 形态） |
| Markdown 笔记 | NotebookPen | 打开右侧活动面板的 Markdown 笔记标签页 |
| 活动 | PanelRight | 开关右侧 SessionViewerPanel（会话活动/附件/预览），active 态高亮（aria-pressed） |
| 会话菜单 | MoreHorizontal(⋯) | 见下 |

**ChatSessionMenu（⋯）**：
- 触发：点击 ⋯（草稿会话禁用）→ 经 placeMenuBelow 定位，portal 到 body，role="menu"，卡片 = SESSION_MENU_SURFACE（fixed z-[100]、**宽 240px**、圆角 xl、边框、p-2、阴影 xl、内部可滚动）。
- 菜单项（与侧边栏行菜单共用同一组件 SessionActionsMenuItems，保证两处一致）：重命名、置顶/取消置顶、归档/恢复归档、任务链接开关（扩展项）、保存到笔记本（无内容禁用）、下载 Markdown（无消息禁用）、移动到工作区（分隔线 + 小标题 + 各工作区项，当前项带勾选；归档/未就绪/流式中/移动中禁用）、删除（danger 语义）。
- 触发任一项 → **先关闭菜单再执行**（删除的确认框不得压在菜单上）。删除走 window.confirm(“永久删除…不可撤销”)。
- 关闭：外部 mousedown、Escape（capture 且阻止冒泡，避免右侧面板同关）、window resize、任何滚动（capture）。

---

## 3. 消息区

### 3.1 滚动容器与列

    <div class="relative flex w-full flex-1 min-h-0 flex-col">
      <div data-chat-scroll-root
           class="w-full flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable_both-edges] pt-6"
           style="paddingBottom:48px; mask-image: linear-gradient(to bottom, transparent 0, #000 32px, #000 calc(100%-40px), transparent 100%)"
           onScroll onClick onCopy onMouseUp onKeyUp>   <!-- 滚动根；需 overflow-anchor:none -->
        <div data-chat-column class="mx-auto w-full max-w-[960px] space-y-9 px-6">
          <ChatMessageList/>…
          <div ref="messagesEndRef" class="h-px w-full"/>  <!-- 底部哨兵 -->
        </div>
      </div>
      <SelectionActions/>   <!-- 划词浮条（浮层） -->
      <TurnNavigator/>      <!-- 左侧刻度导航轨（浮层，见 6.2） -->
    </div>

- 顶部 32px / 底部 40px **渐隐蒙版**：内容“溶入”上/下边缘；48px 底 padding 保证渐隐落在空白上。
- scrollbar-gutter: stable both-edges：两侧预留滚动条槽，保证消息列与页头/输入框同轴。
- 消息间距：列内 space-y-9（36px）。

### 3.2 消息行排布（用户 vs 助手）

每条消息一个 div.w-full，带 data-chat-message-id / data-chat-message-role。**无头像列**——角色由对齐与气泡区分：

- **用户消息**（右对齐）：

    <div class="group flex justify-end">
      <div data-turn-key class="flex max-w-[75%] flex-col items-end gap-1.5">
        [模式徽标 | “交给 X”徽标]        <!-- 10px 小字: Chat / Deep Research / 交给伙伴 -->
        [气泡 | 行内编辑卡]
        [发送失败行: “Not sent” + Retry / Discard]
        [ContextReferenceTree 引用树]    <!-- 折叠 “N attachments” -->
        [动作行: 分支切换 + Copy/Edit(hover 显)]
      </div>
    </div>

  - 气泡：rounded-2xl + 次级底色 + px-4 py-2.5 + text-[14px] leading-relaxed + 阴影，纯文本 whitespace-pre-wrap + dir="auto"。
  - 气泡顶部可含：阅读引用段（引用线样式，line-clamp-3，是链接 → 点击跳回原文）；引用附件；“回答卡”锚点 chips（点击滚动到对应问题卡）。
  - **编辑**：hover 显示 Pencil → 行内编辑卡替换气泡（w-[min(620px,75vw)]、圆角 2xl、primary 调边框、textarea rows=2..8 自动、底部 Cancel + Send）。键位：**Enter 提交**（IME 合成中不触发）、**Cmd/Ctrl+Enter 提交、Escape 取消**；空文本或未变更时 Send 禁用；失败显示 alert 且保留草稿。提交 = 原消息编辑分叉出新分支。
  - **分支导航**：编辑产生分支后显示 “‹ n/N ›”（12px 箭头 + 等宽数字）常驻动作行（不随 hover 隐藏），点击切换兄弟分支。
  - 动作行 hover 显隐：opacity-0 → group-hover:opacity-100 + focus-within:opacity-100；含 Copy（成功后图标变勾 1.6s，失败变叉，aria-live=polite）与 Edit。
  - 引用树 ContextReferenceTree：折叠态 “N attachments” + 三点折叠标记 + ChevronDown；展开为一行一项（图标 + 类型小字 + 文件名，可点预览、可移除 X）。

- **助手消息**（通栏，无气泡底）：结构为「活动头 → 主体 → 附加卡 → 动作行」纵向堆叠，见 3.3–3.6。

### 3.3 助手活动头（流式状态展示）

消息顶部固定 AssistantActivity（mb-3）：

    <div class="mb-3">
      <ActivityHeader/>  <!-- 一行: orb(或回答者头像) + 标签 + · 时长 + · 摘要 + FoldCaret -->
      <ActivityFold/>    <!-- 折叠层: 过程内容 或 轨迹行 或 “加载完整轨迹…” -->
    </div>

- **标签（StreamingStatus）**：按事件流判定阶段 → “DeepTutor Reasoning… / Planning… / Exploring… / Quizzing… / Reflecting…”、“Tool Calling…”；结束时定格 “DeepTutor responded.”。**流式期间每秒 tick 计时**（如 “· 8s”），结束冻结为总时长。运行中标签带呼吸动画（dt-breathing-text），结束后静止淡化。role="status" aria-live="polite"；可折叠时整行是 <button aria-expanded>。
- **Orb**：header 左侧为“点云” orb；行级为单点。阶段→orb 形态映射：reasoning→working、planning→shaping、exploring→working、responding→solving、tool_using→searching、reflecting→weaving、quizzing→solving、responded→breathing（半速）。转交给伙伴/子代理时 orb 位换成 AnswererMark（伙伴头像或代理品牌图标 + 呼吸描边环），标签变为“X is thinking…”。
- **折叠交互（核心）**：
  - 可展开条件：有过程段(process) / 有可渲染轨迹行 / 服务端存有完整轨迹(hasStoredTrace)。
  - 默认态：工作中**自动展开**；进入最终答案阶段（流结束或最后一轮已定型）**自动折叠**。
  - 用户点击 header → userOpen 钉住选择（此后自动逻辑不再干预）；打开持久化消息时展开触发拉取完整轨迹（收起时释放），未返回前折叠层显示脉点 + “Loading the full trace…”。
  - 动画：ActivityFold 用 grid-template-rows 0fr↔1fr + opacity，220ms cubic-bezier(0.32,0.72,0,1)；caret 为 ChevronRight，展开时 rotate-90。
- 摘要文字：折叠层含过程段时显示 “N tool calls”（只数 tool_call 事件）。

### 3.4 主体：段布局与折叠

- 事件流解析为段序列：text 文字 / trace 步骤 / ask_user 提问卡 / mastery_question 测学卡 / source_view 教材页 / user_input 用户中途消息。
- **答案边界**：消息尾部连续 prose 段 = 答案；之前的全部内容 = “过程”。正在写的内容总是立即按答案展示（不闪折）。首轮开头的过程段直接挂进活动头的折叠层（只留一行 chrome）；卡片之后的过程段渲染为 ProcessFold：

    <div class="mb-3">
      <button aria-expanded class="text-[12px] font-medium">N tool calls | Working notes <FoldCaret/></button>
      <ActivityFold><ProcessBody/></ActivityFold>
    </div>

  默认：未定型时展开、定型后折叠；点击互切。
- ProcessBody：flex flex-col gap-3；padding-left: 27px（ROW_GUTTER）；trace 行 margin-left:-27px 拉回，使**步骤文字与正文同一左缘、状态点悬在页边**（段间距统一由容器管理）。
- 卡片独立于折叠层：未回答的 ask_user 卡、测学卡、教材页、用户中途插话（SentMidTurn：右侧小号用户气泡 + “You, while it worked” 小字）都平铺展示。
- 思考期文字（模型 deliberation / chat round）：**活动行斜体**；活动中自动展开全量流式渲染，回合落定后自动折叠；折叠时标题行尾随内容预览（截断）。

### 3.5 工具调用行（TraceRowItem → ActivityRow）

    <div class="group/row">
      <div role="button" aria-expanded class="flex items-start gap-2.5 py-1 text-[14px]">  <!-- 可展开时 -->
        <StatusDot/>   <!-- 15px 点列: 运行=脉动点 / 完成=静态点 / 错误=错误态 / 等待输入=等待态 -->
        <div class="min-w-0 flex-1">
          <span class="font-medium">动词/标题</span> <span class="truncate opacity-50">对象 chip(工具参数, 可 mono)</span>
        </div>
        <ChevronDown class="opacity-0 group-hover:opacity-100 (开:0°, 合:-90°)"/>
      </div>
      [展开体: 左缩进 + 左侧细线(ml-[7px] border-l pl-[17px]), max-h-[520px] overflow-y-auto]
    </div>

- 一行一步：工具调用 = “动词 + 摘要 chip”（如“联网搜索 + query”；MCP/CLI 进行中显示其上报的进度文本取代 chip）。
- 展开体：二级详情（参数/结果键值网格）；autoScrollDetail 时流式期间用 StickyScroll 钉在最新一行——**读者上滚超过 30px 即停钉**，回到底部恢复。
- 行默认全收起（level one 契约），唯一自开例外是“模型思考中”。所有行点击可开合；无展开内容的行仅在运行中显示。
- CallTracePanel 按 call_id 分组；ActivityStack 将行的点列对齐到 header orb 正下（ml-[2px]）；组间用 ActivityDivider（大写小字标签 + 细线），组是分隔不是第三层折叠。

### 3.6 Markdown 渲染层级（AssistantResponse）

    <div role="article" aria-live="polite" aria-atomic="false" lang=内容语言 class="text-[16px] leading-[1.75]">
      [逐段: think 块 → ModelThinkingCard; 普通文本 → MarkdownRenderer; 答案标记 → AnswerCard]
    </div>

- **打字机流式**：useSmoothStreamText 以 rAF 平滑揭示字符（每帧 max(2, backlog/5)，上限 120 字符；按消息长度施加 0–120ms 揭示间隔），把突发 chunk 抹成匀速推进；非流式直通。
- **think 思考卡（ModelThinkingCard）**：原生 <details>。流式写思考时默认展开（summary 行内带旋转 loader），闭合标记到达即自动折叠；用户手动开关后以用户为准。summary：ChevronDown(180° 旋转) + BrainCircuit + “Model thinking”；主体以 trace 变体渲染 markdown，无内容时 “Thinking...” 占位。
- **渲染器选择**：MarkdownRenderer 检测 math / 三反引号代码栅栏 / mermaid / HTML → 命中任一走 RichMarkdownRenderer（公式、代码高亮、mermaid、图片），否则轻量 SimpleMarkdownRenderer。检测单调（出现后不回退），流式中 Simple→Rich 只切一次。流式期间修复未闭合的加粗强调。
- **引用来源渲染**：
  - 行内：阅读定位引用 / 媒体时间戳被链接化（仅当本轮持久化事件验证过 locator 归属），点击回跳原文；
  - 消息下方：RagSourceFigures（sources 事件中的 RAG 图卡：约 128px 图 + 单行标题，圆角 lg 带边框，点击进预览抽屉）；
  - 教学呈现类 sources → MasterySourcePresentation；
  - 生成文件 → GeneratedFileCards（持久化附件 + tool_result 产物合并去重；已在正文中内联展示的图片不再出卡）。

### 3.7 结束态与消息动作行

- **已停止**：turn 以 cancelled 终止 → role="status" 一行 “Stopped” + Square 小图标。
- **失败/空回复**：role="alert" 错误卡（max-w-[min(520px,90%)]、圆角 xl、带边框、px-3 py-2）：错误文案 + 行内 Retry（重新生成）/ Resend（重发原请求）。
- **动作行**（完成后，mt-3 flex items-center）：左侧 15px 图标按钮组（tooltip 在上方）：Copy、朗读 PlayAudio（仅最后一条 + 倍速 select）、Retry（RotateCcw，把整轮取回输入框编辑重发；否则 Regenerate 用 RefreshCcw 原样重跑）、删除轮（Trash2 → **行内确认**：“Delete this turn?” + Delete/Cancel，非弹窗）。右侧 UsageFooter 用量胶囊（容器查询 container-type:inline-size 决定自身收缩）。
- **孤儿失败提交**：用户消息后跟错误卡（带 turn_id 标记），可 Retry / 放弃草稿。
- 消息级“小导师”线程标记 MessageThreadMarker（用户行右对齐 / 助手行左对齐）。

---

## 4. 输入区（Composer）

### 4.1 位置与外框

- **钉在底部**：它是内容 flex 列的最后一个常驻子元素（其后仅空态 StarterSuggestions 与弹性垫片）。有消息时 px-6 pb-7 pt-1 max-w-[960px]；空态 max-w-[768px]；max-width 有 650ms 缓动过渡（发送首条消息时输入框从 768 平滑展宽到 960）。顶部一条 h-6 渐隐遮罩衔接消息区。
- 外框（表面）：**rounded-[26px]** 大圆角 + 细边框（border-[--border]/55）+ 柔和阴影；表面为容器查询上下文（container: chat-composer / inline-size）。
- **拖放文件**：dragover 时边框变 primary 调 + 表面上覆盖 rounded-[26px] 内衬虚线框（回形针图标 + “Drop files here” + “Images, Office docs, code & text”）。

### 4.2 内部结构（自上而下）

    <div class="rounded-[26px] border …">
      [inputHeader: 重试横幅(条件)]
      [回答 chips] [QuotedPassage 引用段] [SelectedResources 选中资源树] [AttachmentProcessingStatus]
      [inputFooter: QueuedMessages 排队消息]
      <ComposerInput class="px-4 pt-3.5 pb-2">   <!-- 文本输入 -->
      [附件/录音错误行]
      <div class="px-3 pb-2 pt-0.5"><toolbar/></div>  <!-- 工具行 -->
    </div>
    <ComposerTray/>   <!-- 盒子下方的托盘层 -->

### 4.3 文本域（ComposerInput + 自动增高）

- <textarea>：rows=1、resize-none + overflow-hidden、16px / leading-relaxed、maxLength=32000、dir="auto"。
- **自动增高** useAutoSizedTextarea(min, max=200px)：用**离屏镜像 textarea** 按计算样式测量 scrollHeight（绝不收缩活字段，避免抖动兄弟滚动位置），高度 clamp(min, 200)；超出 max 后 overflow-y:auto 出现内部滚动。min = 28px（有消息）/ 64px（空屏首页）。高度过渡 0.15s；宽度变化（ResizeObserver）时重测。
- **占位符**：默认 “How can I help you today?”；会话个性化提示（placeholderCompletion）模式下：原生 placeholder 置空，改为覆盖层提示 + 右侧固定 “→ Tab to complete”；**Tab（仅当输入框为空）一键填入建议文本**；aria-label 同步提示文案。
- **前导 token（ComposerLead）**：技能等 token 渲染在文本域内部起始位（用 text-indent 让出宽度）；光标在行首按 **Backspace 两次**（第一次 arm、第二次删）才移除 token，长按清稿不会误删；文本域滚动时隐藏。
- **弹出层**：@ 触发代理提及（300px listbox，ArrowUp/Down + Enter/Tab 选择，Esc 关闭；主聊天外则是资源菜单）；/ 触发命令（persona / 回复语言）；全部在框上方（bottom-full）弹出。点击外部（mousedown）关闭。

### 4.4 发送/停止按钮（单按钮状态机）

- 一个 32×32 圆形按钮承载整轮生命周期（“send / working / stop” 同一元素，**永不在点击瞬间换位**）：

| 状态 | 皮 | 行为 |
|---|---|---|
| idle | 细描边环 + 灰箭头 | disabled（无内容且无引用） |
| blocked | 灰调填充 + 前景箭头 | 可点击：点击 → 打开右侧配置确认卡（能力需确认时） |
| ready | primary 填充 + 外扩光环(3px ring)；hover 上浮 1px + ring 增至 5px | 点击发送 |
| streaming | primary 填充；**箭头与方块(Square)在同一 grid 单元交叉淡入淡出**；-3px 外圈出现旋转进度环（hover 时环淡出 30%） | 点击 = 取消生成 |

- aria-label / tooltip 随状态：Send / Send answer（等回答卡时）/ Queue message（排队中）/ Stop generating；blocked 态 tooltip “Confirm settings on the right to send.”。
- **排队模式**（queueWhileStreaming 且流式中且有内容）：出现**独立的停止按钮**（圆环 + 旋转环 + 方块），发送按钮变为 “Queue message”（把消息排进队列）。排队消息显示在输入框上方：CornerDownRight 图标 + 内容(2 行截断) + 状态文字（“Read after this step” / “Sent after this reply” / 完成后 “Sending…”）+ hover 显 X 撤回。
- **禁用/拦截条件**：hasIntent（文本或引用）= false → idle；能力配置未确认 → blocked；流式中且不允许排队 → streaming（点击=停止）；awaitingUserReply（turn 暂停等回答）时**不锁**输入。

### 4.5 键位

- **Enter 发送；Shift+Enter 换行**（shouldSubmitOnEnter：Enter 且无 Shift 且非 IME 合成；IME 以 isComposing / keyCode 229 双重判定）。流式中 Enter 不发送。
- Escape：关闭 @、/、语言弹出层；用户编辑卡中 Escape 取消。
- Tab：接受占位建议（仅空输入框时）。
- 任一弹出层打开时 Enter：确认高亮项而非发送。

### 4.6 工具行（toolbar）

- 布局：flex flex-wrap items-center justify-end gap:4px；左组（context，flex:1 可换行）+ 右组（actions，不换行）。**容器查询 ≥600px 才显示文字标签**（data-toolbar-label，最大 140px 截断），窄面只留图标。
- 左组：**资源 “+” 按钮（ComposerResources）** → portal 面板（分组 “Reference materials / Answer preferences”，每项带计数与摘要，可进二级（ArrowLeft 返回）、可搜索、可复用上次选择）；已选知识库 chip；**能力模式 chip**（图标+名称+ChevronDown，菜单向上弹出 w-[260px]；底部 “More Capabilities” hover/focus 弹出右侧二级飞出 w-[240px]）。
- 右组：模型选择器（不在托盘时）、上下文预算 chip、**麦克风**（h-8 w-8 圆角 [10px]；录音中：脉冲边框 + “Stop recording”；转写中 spinner 且禁用；流式中禁用）、停止（条件）、发送。
- 选中资源统一以 SelectedResources 树显示在输入框上方（同 3.2 的引用树组件，可移除）。

### 4.7 托盘（ComposerTray，盒子下方一层）

- 形态：dt-composer-tray，data-placement=down|up（空屏朝下开、会话中朝上开）。**中下缘 grip 按钮**：点击或拖拽把整条托盘折叠到只剩边缘（--dt-tray-reveal 变量控制露出量；折叠时 bar inert；aria-expanded；再点/拖回展开）。等回答卡打开时强制展开。
- 一行内容（TrayMenu：图标+标签+值）：**Mode**（Shapes；选中某模式后自身折叠为两个小标记；再选一次回到纯对话）、**Skills**（Wand2；首项“全部”，选择即收窄）、**Connectors**（MCP 服务器列表，行尾状态点 + 工具数）、Create（创作物类型）、PartnerLinkMenu（协作伙伴）、AnswerModeMenu（谁回答）。列表 ≥7 项时内嵌搜索框。

### 4.8 空态与启动建议（StarterSuggestions）

- 位于输入框下方（max-w-[768px] px-6 pb-6，与空态输入框同轴），**首条消息出现即消失**。
- 上排“入门方式”标签（explain / solve / practice / plan / research，各带手绘图标）：点击弹**浮动卡**（浮在下方内容之上，不推挤布局）列出完整请求句，hover 显示全文 tooltip；再点写入输入框（**只填入不发送**）。选中 tab 的高亮块用 framer-motion layoutId 滑动。
- 下一行“为你推荐”单条建议条：主按钮（图标 + 标签 + 建议文本，tooltip 全文）+ 刷新小按钮（重新生成，期间 spinner “Finding what to explore next...”）；无素材/失败给出解释与重试入口。

---

## 5. 会话列表行与操作（细节）

### 5.1 行结构（OrganizedSessionList，timeline 视图）

    <div class="group/session flex items-center gap-1.5 rounded-lg py-1.5 pr-1 pl-1.5 (active: 浅底)">
      <!-- role=button tabIndex=0, Enter/Space 选择 -->
      [可展开时: caret 按钮(ChevronRight, 开:90°)] 或 [w-3 占位(仅当列表存在线程列)]
      <SessionAvatar/>                       <!-- 12px 状态标记 -->
      [子线程: “Side chat” 药丸]
      <span class="min-w-0 flex-1 truncate text-[12.5px]">标题 | 占位“新会话”(斜体呼吸)</span>
      <!-- Tooltip “Conversation: 标题” -->
      [Pin 图标(置顶)] [折叠线程数徽标]
      <span class="relative …">              <!-- 时间/动作互换位 -->
        <RecordTime/>   <!-- 相对时间(hover 显精确时间); hover/focus 时 invisible -->
        <button ⋯ class="absolute right-0 (hover/focus 显)"/>  <!-- 行菜单 -->
      </span>
    </div>
    [子线程行: ml-4 border-l pl-2, 头像 11px, 整体透明度降]

- 分组（timeline）：**置顶组（“Pinned”）在最上**，其余按 **今天 / 一周内 / 更早** 三个日历桶（本地日、UTC 轴计算）分组，组内新→旧；每页 30 条，“Show more” 按钮 +30。搜索按标题子串过滤；无结果显示“无匹配”（区分未搜索的空态文案）。
- 空/加载：加载中渲染 3 行脉冲骨架（h-10 rounded-md；compact 版 h-4 w-3/4）；空态 “No conversations yet”。
- 非 timeline 模式（如空间历史页）：organizeSessionTree 排序 + 父子线程（preferences.parent_session_id，环检测安全）；子线程折叠显示计数徽标，caret 开合（aria-expanded）；disclosure 占位列仅当列表确有线程时保留。

### 5.2 行操作菜单

- 触发：行尾 ⋯（hover/focus 显；菜单开着时常显）。portal 到 body、fixed、**宽 240px**、role="menu"；按 placeMenu 就近翻转（快到底部时向上弹，transform-origin 随之）。
- 项：重命名 / 置顶·取消置顶 / 归档·恢复 / 任务链接开关 / —— 分隔 —— “Move to workspace” 小标题 + 通用工作区 + 各工作区（当前项勾选；归档、未就绪、流式中、移动中禁用）/（手动排序存在时）恢复默认顺序 / —— 分隔 —— 删除（danger）。
- 任一项点击：**先关菜单再执行**；删除弹 window.confirm。关闭监听：外部 mousedown、Escape、resize、任意滚动（capture）。
- **归档** → preferences.archived=true，行从主列表消失；若归档的是当前打开会话，聊天页头出现 “Archived · Restore” 条（Restore 一键还原）；归档会话另在设置 › Archive 管理。
- **重命名 = 行内编辑**：菜单点“重命名” → 行标题替换为 <input>（autofocus、点击 stopPropagation、data-no-drag）；**Enter 或失焦提交（trim 后非空才提交），Escape 取消**；提交后恢复标题显示。
- **删除**：确认框通过 → 删除会话；若删的是当前打开会话：取消其流式、开新草稿、导航回 /chat（阅读会话则回阅读路线）。
- **拖拽排序**（提供 onReorder 的表面）：顶层行与组可拖（拖起行：浅底 + 阴影 + ring）；组的拖把手是**组标题**（拖行内行不动组）；顺序持久化，行菜单提供 “Reset chat order”。

### 5.3 经典列表变体（SessionList，非 timeline 表面/骨架）

- 分组卡片式：组标题（11px 大写宽字距）+ divide-y rounded-lg border 卡片；行内两行：标题（12px，line-clamp-1）+ 次行“最后消息摘要(截 120 字) 或相对时间”（11px）。激活行左缘 3px 圆角指示条。hover 显内联 **Pencil / Trash2** 小按钮（无菜单；删除同样 confirm）。compact 变体：单行 头像+标题+hover 双按钮。

### 5.4 列表头（RecordHeader）

    <div class="dt-record-header">
      <div class="dt-navigation-heading">
        <h2>标题 <span class="dt-navigation-count">N</span></h2>
        <div class="dt-navigation-actions">
          [排序按钮 ArrowDownUp 14px]   <!-- ≥2 种排序才显示 -->
          [搜索按钮 Search 14px (开: is-active 态)]
        </div>
      </div>
      [搜索行(条件): <label><Search/><input type=search autofocus/><X/></label>]
    </div>

- 排序菜单（popover，role=menu）：menuitemradio “Last active(updatedAt) / Created time(createdAt)”，当前项带勾；选择持久化（per-list localStorage key），并重置分页。标题旁计数在加载期隐藏。
- 搜索：点击放大镜 → 行内展开搜索行（autofocus）；**Esc 或点 X 关闭并清空**；输入即过滤（见 5.1）。

---

## 6. 键盘、滚动与可达性细节

### 6.1 自动跟随滚动（useChatAutoScroll）

- **跟随**：内容尺寸变化（ResizeObserver 滚动根+内容子节点、MutationObserver 子树、媒体 load 事件）→ rAF 合帧，若 shouldAutoScroll 则 scrollTop=scrollHeight（钉底）。触发条件覆盖流式 delta、markdown/图片沉降、折叠动画、composer 高度变化。
- **脱离**（释放钉底）：滚轮向上、触摸下滑 >4px、ArrowUp/PageUp/Home/Shift+Space（焦点不在输入框时）、pointerdown 落在 button/a/summary/role=button（打开轨迹/引用属主动浏览）。
- **重新钉底**：手动滚回距底 <80px 内自动恢复跟随；流式中拖动滚动条不误判（对比“无读者时的期望位置”）。
- 跳转某轮（TurnNavigator）：滚动定位带 **56px 顶部偏移**（避开顶部渐隐），目标用户气泡 data-turn-bubble **闪烁标记**；同时释放钉底。等回答卡出现时强制重新钉底并下一帧滚到底（卡必须可见）。

### 6.2 轮次导航轨（TurnNavigator）

- 位置：滚动容器的**绝对定位兄弟**（不受上下渐隐蒙版裁剪）；贴合消息列左缘（测量 data-chat-column，距边 14px、上限 40px；栏内空隙 <44px 时整轨不渲染，但快捷键仍有效）。
- 形态：每条用户提问一个刻度；静止态几乎隐没（向窗缘回缩 7px、短刻度 5–12px、行高 11px）；指针进入整轨内移、行距拉开（行高 18px、刻度 9–28px），行高随会话长度收缩（>24、>40 两档），>40 条时轨道内滚动（最高 62vh）。
- 激活刻度：气泡顶边越过 140px 基线的当前轮。hover 刻度 → 右侧 290px 预览卡（序号 n/N、能力徽标、问题标题 3 行、回复预览 2 行）。
- 键盘：**Alt+↑/↓ 在轮次间跳转**（即使轨道被隐藏也生效）；跳底 = 恢复跟随最新。

### 6.3 焦点与无障碍

- 新会话/清空/预填（点击建议、划词加入对话）后输入框**自动聚焦**，setValue 经 rAF 聚焦并把光标移到末尾。
- 会话行 role="button" tabIndex=0 + Enter/Space；菜单/折叠全面 aria-expanded / aria-haspopup / aria-controls；侧栏拖拽手柄 role=separator 带 aria-value*。
- 助手正文 role="article" aria-live="polite" aria-atomic="false"（流式增量可被读屏播报而不重读全段）；活动头 role="status" aria-live="polite"；错误卡 role="alert"；停止/加载 role="status"；复制按钮 aria-live=polite。
- 弹出列表（@、/、语言）role=listbox/option + aria-selected + aria-activedescendant（挂在 textarea 上），Arrow 导航带 scrollIntoView(nearest)。
- **IME 安全**：所有 Enter 提交路径统一挂 compositionstart/end + keyCode 229 判定（输入框、消息编辑卡）。
- 每条消息/文本域 dir="auto"（阿拉伯语/希伯来语自动方向）；助手正文按消息语言设 lang（驱动 CJK 字体栈）。
- 时间：相对时间（Intl.RelativeTimeFormat，秒→年自动档），<time datetime> + title 给出精确本地时间。
- 减少动效：折叠共享 220ms 曲线，全局在 reduce-motion 下缩短；启动建议高亮滑动在 reduce-motion 下时长归零。

### 6.4 全局快捷键（侧栏壳）

- Cmd/Ctrl+K：命令面板（搜会话/导航）；Cmd/Ctrl+Shift+O：新对话；Cmd/Ctrl+Alt+1..9：切换顶部分区；Alt+↑/↓：轮次导航（聊天页）。

---

## 7. 加载与异常态速查

| 场景 | 呈现 |
|---|---|
| 会话加载中 | 页面中央 logo + spinner（不定进度），右上 X 可取消；>8s 追加 “Still loading…” 提示 |
| 加载失败 | 三角警示 + “Failed to load session” + Retry 按钮（带边框圆角 lg） |
| 提交失败(服务器未收到) | 输入框上方 role=alert 横幅（圆角 xl、px-3 py-2）：文案 + Resend 按钮；本地草稿保留 |
| turn 终止错误 / 空回复 | 消息位置错误卡（≤520px）+ Retry / Resend |
| 用户主动停止 | “Stopped” 状态行 |
| 附件处理中 | 输入框上方处理状态行 |
| 录音错误 | 输入框下方 alert 行 |

---

## 附：关键语义类名索引（复刻时保持）

dt-chat-head（页头行）、dt-chat-title（标题/标题输入）、chat-preview-shell（抽屉推挤外壳）、data-chat-scroll-root / data-chat-column / data-chat-message-id / data-chat-message-role / data-turn-key / data-turn-bubble（滚动与跳转锚点）、dt-composer-surface（输入框表面容器查询）、dt-composer-tray / dt-tray-grip / dt-tray-bar（托盘）、dt-record-header / dt-navigation-heading / dt-navigation-actions / dt-record-search / dt-record-time / dt-record-group（记录列表头/行时间/分组）、SESSION_MENU_SURFACE（240px 会话菜单卡）、dt-breathing-text（呼吸动画）、dt-answerer-mark（回答者标记）、dt-navigation-empty（空态文案）。
