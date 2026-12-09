# DeepTutor 知识库前端:布局与交互规格(复刻用)

> **依据源码**(DeepTutor `web/`):`components/knowledge/`(KnowledgeHome、KnowledgePage、KnowledgeBaseDetail、CreateKbModal、FileDropZone、KbDocumentList、KbFilesTab、KbStatusBadge、KbDocumentsSection)、`components/sidebar/`(CommandPalette、CategoryNavigation、NavigationPrimitives、SidebarShell)、`components/common/Modal.tsx`、`shared/ui/Tooltip.tsx`、`app/(auth)/layout.tsx` 与 `app/(auth)/login/page.tsx`、`hooks/useSidebarResize.ts`、`hooks/useKnowledgeProgress.ts`、`lib/shortcuts.ts`。
> **范围**:仅 DOM 层级结构(骨架)与交互行为(触发 → 行为 → 状态变化)。**颜色不在规格内**:文中"强调色 / 警示态 / 错误态 / 成功态 / 进行中态 / 中性"是语义状态分组,配色由实现方自选。
> 文案均走 i18n(`t()`);下文以英文 key 标注文案来源。字号 px 值、间距为源码实测,可作实现参考。
>
> 交互条目统一格式:**触发 → 行为 → 状态变化**。

---

## 1. 全局构件与约定

### 1.1 页面骨架 FeaturePage / PageHeader(由 KnowledgeHome 用法推断的契约)

    FeaturePage
    ├─ PageHeader
    │  ├─ (icon) 页面图标,如 BookOpen
    │  ├─ h 标题(tracking-tight)+ 描述文字(muted)
    │  └─ action 槽:右上角主操作按钮(pageActionClass;KnowledgeHome 放 "New knowledge base")
    └─ 内容区(pageGridClass(2) = 响应式两列卡片网格)

### 1.2 通用对话框 Modal(CreateKbModal 的底座)

DOM:`fixed inset-0`(遮罩,居中 flex,z-50)> `div[role=dialog][aria-modal=true][aria-labelledby=标题id]`,宽度档位:sm=400 / md=500 / **lg=600** / xl=800,均 `max-w:calc(100vw-2rem)`;结构 = 头部(标题 h3 + 图标 + 右侧 X 关闭按钮,`p-4 border-b`)/ 内容区(`flex-1 overflow-y-auto`)/ 页脚(`p-4 border-t`,由调用方注入)。

行为契约:
- **打开时**:锁 body 滚动(overflow hidden);记录当前焦点元素;下一帧把焦点移入对话框(优先 `[data-autofocus]`,否则第一个可聚焦元素)。
- **Esc**(closeOnEscape):停止冒泡并调用 onClose。
- **点击遮罩**(closeOnBackdrop):用 **mousedown**(非 click,防止从输入框拖选时误关)且仅当点击目标是遮罩本身。
- **Tab 循环**:焦点陷阱在对话框内首尾循环。
- **关闭时**:焦点还原到触发元素。

### 1.3 Tooltip(shared/ui/Tooltip)

- 包裹单个触发元素(cloneElement 注入 `aria-describedby`),弹层 portal 到 body,渲染 `role=tooltip` 文本(`label + ". " + description`)与可视化浮层,可带快捷键徽标。
- **触发**:hover 延迟 **180ms**;键盘 focus **立即**显示;touch 点按立即显示、3 秒后自动隐藏、点按外部隐藏。
- **隐藏**:指针离开(除非键盘焦点仍在)、blur、按 Esc、`suppressed=true`(触发器正持有弹层/菜单或标签已可见时)。
- `side` 控制方向(bottom / right / top 等);`shortcut` 在浮层内打印键位(见 §1.5)。

### 1.4 状态徽章体系

**KbStatusBadge**(知识库详情页头部;输入 = kb 对象 + 是否本地重建中):
- 状态推导顺序(取第一个命中):`embedding 不可用` → **"Embedding model deleted" / "Check embedding model"**(警示态,三角图标);`needsReindex` → **"Needs reindex"**(警示态);`error` → **"Error"**(错误态);`isLive`(有实时进度或本地重建中)→ **"Processing live"**(进行中态,时钟图标);`ready` 且无遗留项 → **"Ready"**(成功态,对勾图标);其余显示原状态串(下划线换空格)。
- 结构:圆角胶囊(`px-2 py-0.5 text-[12px]`)+ 12px 图标 + 文案。

**StatusDot**(首页卡片上的 8px 圆点):状态映射与上表同源:needsReindex → 警示态;error → 错误态;进行中 → 进行中态 **且带 animate-pulse**;ready → 成功态;其余中性。

**EngineStatusBadge**(首页引擎卡):`ready` → "Ready" + 对勾;`needs_key` → "Needs key";`needs_setup` → "Needs setup";未安装 → 中性胶囊 "Not installed"。

### 1.5 快捷键体系(lib/shortcuts.ts)

- `Shortcut = { key, mod?, alt?, shift? }`;**mod 在 mac=⌘ / 其他=Ctrl**。打印格式:⌘ ⌥ ⇧ K(mac)或 Ctrl Alt Shift K(其他)。
- 匹配用**物理键** `event.code`(`Digit1` / `KeyK`),因为 mac 的 ⌥ 会改写 `event.key`。
- 定义:`search = mod+K`;`newChat = mod+Shift+O`;`sideChat = mod+Alt+S`;`category(i) = mod+Alt+(i+1 数字)`。
- `isEditableTarget()`:目标在 input/textarea/select/contenteditable 内时,阅读器类快捷键不抢键(shell 层约定)。

---

## 2. 知识中心首页 KnowledgeHome

### 2.1 页面结构

    FeaturePage
    ├─ PageHeader(icon=BookOpen · title="Knowledge Center" · description · action=[+ New knowledge base])
    ├─ div[role=tablist aria-orientation=horizontal · 底部 1px 分隔线]
    │  ├─ button[role=tab id=knowledge-bases-tab]  (Database 图标 + "Knowledge bases" + 计数胶囊)
    │  └─ button[role=tab id=knowledge-engines-tab] (Cpu 图标 + "Knowledge engines" + 计数胶囊)
    └─ tabpanel(按 activeSection 二选一,见 §2.3 / §2.4)

- **主按钮位置**:PageHeader 右上角("New knowledge base",Plus 图标 14px,强调色实底)。
- **Tab 视觉**:水平、左对齐、`px-3/4 py-2.5`;激活 = 强调色文字 + **底部 2px 指示条**(`absolute inset-x-0 -bottom-px h-0.5`);计数胶囊在 <420px 隐藏。

### 2.2 顶部 Tab 交互

- **点击 tab** → `onSectionChange(id)` → 切换下方 tabpanel;URL 出现 `?section=engines`(仅 engines 时)。
- **键盘**(roving tabindex:激活 tab tabIndex=0,其余 -1):`←→↑↓` 循环移动,`Home/End` 跳首尾;移动同时切换 section 并把 DOM 焦点移到新 tab。
- **进入页面**:无 engine/section 参数 → 默认 "knowledge-bases"。

### 2.3 知识库列表面板(knowledge-bases)

    section[role=tabpanel]
    ├─ 小节头(左:大写小标题 "Knowledge bases" + Database 图标 + 计数胶囊;右:搜索框)
    └─ 三态内容
       ├─ 空态:虚线圆角卡(Database 图标居中 · "No knowledge bases yet" · 说明文 · [+ New knowledge base] 主按钮)
       ├─ 搜索无结果:虚线圆角卡 "No matches"
       └─ 卡片网格 pageGridClass(2)
          └─ button(每张 KB 卡)
             ├─ 行 1:32px 引擎图标 + [StatusDot + 名称(truncate) + 默认星标(实心星,is_default)]
             ├─ (可选)provenance 行:kb.provenance_label(truncate)
             └─ 行 2:引擎名胶囊(描边) + "N docs"

- **搜索框**:`kbs.length > 6` 时才渲染(相对定位,左内嵌 Search 图标,`w-48`,`text-[12px]`)。
  - **输入** → 本地即时过滤(`kb.name.toLowerCase().includes(q)`,大小写不敏感);清空即恢复全量;无命中渲染 "No matches" 卡。
- **点击卡片** → `onOpenKb(knowledgeBaseRef(kb))` → 页面切到详情视图(`view="kb"`),URL 变为 `/knowledge-bases/<name>`(router.replace,scroll:false)。
- **点击空态 / 页头创建按钮** → 打开 CreateKbModal(§4)。

### 2.4 引擎面板(knowledge-engines)

四个 section 顺序排列(各带小节头:图标 + h2 标题 + 一行说明),每节下方 `pageGridClass(2)` 卡片网格:

1. **Local engines**(HardDrive)/ 2. **Server engines**(Server)/ 3. **Cloud services**(Cloud)/ 4. **External knowledge sources**(Library)。

**引擎卡**(button):

    button.rounded-2xl.border.p-3.5(hover:描边变强调)
    ├─ 行 1:24px 引擎图标 + 名称(truncate) + EngineStatusBadge(§1.4)
    ├─ 行 2:描述(line-clamp-2,12px,muted)
    └─ 行 3(mt-auto):默认模式胶囊(等宽字体,provider 有 modes 时) + "N KB" 计数 + ChevronRight(hover 才出现,透明度过渡)

- **点击引擎卡** → `onOpenEngine(id)` → 视图切到引擎详情(`view="engine"`,URL `?engine=<id>`)。

**外部源卡**(Obsidian / MarginNote 4 / Kiwix / ZIM):同卡型;图标 26px;行 3 = 动作文案("Connect vault / Connect library / Connect archive")+ 已连接计数("N connected")+ hover ChevronRight。
- **点击**:`kiwix` → 直接打开 ConnectKiwixModal;其余 → 打开 CreateKbModal 并**预置 link 模式 + 对应 source**。

---

## 3. 知识页路由与编排 KnowledgePage

- **路由**:`/knowledge-bases/[kbName]` + query(`engine`、`section=engines`)。内部 `view ∈ home | kb | engine`;深链决定初始 view。
- **URL 同步**:view/section 变化时 `router.replace(pathname?search, { scroll:false })`——KB 身份入路径,engine/section 作为视图态入 query。
- **全局错误横幅**(内容区顶部,`border-b` 通栏):message(truncate)+ [Retry](强制刷新)+ [Dismiss](清空 error)。**触发**:任何 API 失败回调 setError;**状态**:显示/隐藏 + 刷新 loading。
- **加载中**:整页居中 spinner。详情页与引擎详情 `dynamic()` 懒加载,挂起时渲染居中 spinner 占位。
- **数据过滤**:`metadata.type === "subagent"` 的 KB 不进知识中心。
- **选中回退**:显式选择仍存在时优先;加载完成但选择失效 → 回退默认 KB(is_default)→ 第一个;旧版限定 ID 通过详情端点别名解析修复。
- **删除 KB**(详情 Settings 区触发 `onDelete`):先查被引用 workspace,**window.confirm** 原生弹窗("Delete knowledge base "X"? + 被哪些工作区使用");取消则中止;确认 → 删除 → 若删除的是当前选中项,清空选择回 home。

---

## 4. 创建知识库对话框 CreateKbModal

底座 = 通用 Modal(§1.2),`width="lg"`(600px),title="Create knowledge base" + Plus 图标,头部 X 关闭。

### 4.1 打开 / 关闭

- **触发**:首页页头 / 空态按钮;首页外部源卡(Obsidian/MarginNote,预置 `mode="link" source=<id>`)。
- **打开时重置**:仅在 closed→open 转换时执行——重置 mode(用 initialMode)、清空 name/files/error、provider 与 linkSource(用 initialSource)、清空各探测结果;**打开期间后台数据轮询刷新 providers 不清空用户输入**(防丢字)。
- **提交中保护**:`submitting=true` 时——backdrop 点击与 Esc 关闭均被禁用(onClose 变空操作),全部输入与按钮 disabled。
- **关闭**:X / Cancel / Esc / backdrop(非提交中)→ 调 `onClose` + 重置 IMA 连接态。

### 4.2 内容区结构(`space-y-4 px-5 py-4`)

    Modal 内容区
    ├─ ModeToggle:两列选项卡(button × 2)
    │   "Create new"(Plus · "Upload documents and build a fresh index.")
    │   "Link existing"(Link2 · "Reuse an index you already built …")
    │   选中 = 强调色描边 + 浅强调底;disabled=submitting
    ├─ 名称字段
    │   ├─ label(大写小字号 11px)"Knowledge base name"
    │   ├─ input(autofocus,placeholder "e.g. project-papers",aria-invalid)
    │   └─ (非法字符时)字段下错误行:列出禁用字符(forbiddenKbNameChars)
    ├─ NewModeFields 或 LinkModeFields(按 mode)
    └─ (error 时)错误卡:警示错误描边浅底,内容为 <pre>(等宽、pre-wrap,保留服务端多行错误)

**名称即时校验**:**输入** → trim 后跑 `forbiddenKbNameChars` → 命中即渲染行内错误(不阻塞输入);`isValidKbName` 失败时提交按钮禁用。

### 4.3 New 模式字段组(NewModeFields)

1. **Index engine 引擎选择**:`grid sm:grid-cols-2` 引擎卡(button):
   - 卡内:24px 图标 + 名称 + 右上徽章(需 key → 警示胶囊 "Needs key";未安装 → 中性胶囊 "Not installed";选中 → 强调色对勾)+ 描述(11.5px)。
   - **点击卡** → `setProvider(id)` 并**清空 Retrieval mode**;触发引擎默认配置拉取(见下)。
   - pageindex 卡下方附外链 "PageIndex API plans"(新标签页)。
2. **引擎不可用警示条**(providerUnavailable):说明文本(需 key 的定制文案或 readiness_reason);需 key 且可配置时右侧 **[Configure]** → `onConfigureProvider(provider)`(关闭本弹窗、跳引擎设置页)。
3. **Engine defaults 卡**(有活动引擎时,中性浅底):标题 + 说明 + 右上 **"Edit defaults"** 链接按钮(ChevronRight)→ 同 `onConfigureProvider`;下方摘要 chip 组(flex-wrap,如 "Results per query: 5")。
4. **嵌入模型选择**(needsEmbedding = llamaindex / lightrag / graphrag):EmbeddingModelSelector(内部目录 loading/error 会锁提交);lightrag 配置缺失/不完整 → `role=alert` 错误文案("Configure valid LightRAG defaults in Settings …")。
5. **Retrieval mode 下拉**(引擎有 modes 时):首项 = "Use engine default: <mode>",选定值仅覆盖本 KB,附说明文字。
6. **Index mode 下拉**(仅 pageindex-oss):Default / Flash / Standard,附说明。
7. **上传区 / 连接表单(二选一)**:
   - 普通引擎:**"Initial documents"(optional)** + FileDropZone(§7)+ "可跳过,创建后再加" 提示。
   - **LightRAG Server / WeKnora**:替换为连接表单——Server URL(等宽输入)+ [Test connection](探测中 spinner;输入空或提交中禁用)+ API key(password;LightRAG 可选、WeKnora 必填)+ WeKnora 额外 "knowledge base ID" 输入(内嵌 Database 图标)。探测卡:成功 = 成功态卡(对勾 "Connected to …" + Core 版本 + "API key accepted" / "Open access");失败 = 错误卡("Could not connect" + 原因)。已保存默认值时显示 "Using saved engine default · editable for this KB" 等提示。

### 4.4 Link 模式字段组(LinkModeFields)

1. **Source 引擎选择**:`grid sm:grid-cols-2`,= providers 卡 + Obsidian 卡 + MarginNote 4 卡。
   - 云引擎不可 link:disabled + Tooltip 解释("This engine's index lives in the cloud …")+ 中性胶囊 "Cloud index";IMA 卡带 "Read only" 胶囊;选中 → 对勾。
   - **点击** → `setLinkSource(id)`。
2. 分支内容:
   - **MarginNote 4**:仅一段说明("library starts empty; Devices tab 配对后由 Add-on 同步")。
   - **IMA**:ImaConnectionFields(独立连接态 hook 管理,可提交性由其给出)。
   - **Obsidian**:Vault path 输入(等宽,示例占位)+ 说明;无探测按钮(直接可提交)。
   - **其他引擎**:Folder path 输入 + **[Check folder]**(空路径/探测中/提交中禁用,探测中 spinner)→ 探测卡:成功 = "Ready index found"(版本、文档数、"Embedding model matches" 对勾行)+ 警告列表;失败 = 错误卡("This folder can't be linked" + 原因)。

### 4.5 canSubmit 判定与提交流程

**主按钮禁用条件**(命中任一即禁用):submitting;name 为空;名称非法;new 模式——LightRAG Server / WeKnora 必须探测通过(`probe.ok`)+ URL / key / KB ID 齐备;lightrag 本地索引配置未加载完 / 出错 / 选择不完整;需嵌入模型但目录 loading/error 或未选;provider 不可用。link 模式——IMA 看 IMA 连接态;MarginNote 恒可;路径为空不可;Obsidian 恒可;其余引擎必须探测通过。

**Footer**:右对齐 [Cancel](提交中禁用)+ 主按钮。图标:提交中 = spinner;创建 = Plus;其余 = Link2。文案:`new + 普通引擎 → "Create"`;`new + 服务器连接 → "Connect"`;link(Obsidian/IMA/MarginNote)→ "Connect";link 文件夹 → "Link"。

**点击主按钮** → `handleSubmit`:置 submitting=true、清 error → 按 mode/source 分发到 `onCreate`(带 name / provider / 有效文件列表 / 当前 workspace id / pageindexMode / searchMode / embeddingModel)或 `onConnect*` → 成功后 handleClose(关闭并复位);失败 → 错误卡展示、submitting=false。

---

## 5. 知识库详情页 KnowledgeBaseDetail

### 5.1 无选中空态

`main` 居中:虚线圆角卡(Database 图标占位块 12×12 + "No knowledge base selected" + 说明 + [Create your first knowledge base] 主按钮 → onCreate)。

### 5.2 头部(卡片底、底部分隔线,`px-6 py-4`)

    header
    ├─ (desktop ≥768)面包屑槽:KnowledgeBaseCrumb(kb 名称)
    ├─ 主行(flex,两端)
    │  ├─ 左:36px 引擎图标 + 文本块
    │  │   ├─ 返回链接 "Knowledge bases"(ArrowLeft 14px;muted → hover 前景)→ onBack(回首页)
    │  │   ├─ 标题行(h1 18px truncate · 页面标题字体变量) + [Default 徽章(星标,is_default)] + [assigned/provenance 徽章] + KbStatusBadge(§1.4)
    │  │   ├─ 元信息行(12px muted):provider · 嵌入模型+维度 · "Updated <时间>" · "Last indexed <时间>"
    │  │   └─ LightRagEmbeddingWarning(条件警示)
    │  └─ 右:[Retry indexing] 按钮(仅 canRetry 时)
    └─ Section 导航(见 §5.3)

**Retry indexing 按钮**:
- **出现条件**:status=error 且非 read_only、非 MarginNote、非 kiwix。
- **触发** → 点击 → `retrySubmitting=true` → 调 onRetry(lightrag 例外:**不直接重试**,切到 "versions" tab 做重建审查);完成/失败后复位。
- **状态变化**:执行中(本地 task 为 reindex/retry 且 executing)或提交中 → 文案 "Retrying…" + spinner + disabled;按钮带 Tooltip(顶侧)解释行为。

### 5.3 Section 导航(内容区 tab)

- 水平 tab 条(`overflow-x-auto`,<768 右侧渐隐遮罩 + ChevronRight 提示可横滚)。可用 section 集合由 `kbDetailSections(kb)` 按引擎类型决定:`files / add / folders / github / web / versions / devices / kiwix / settings`(MarginNote 无 Files;kiwix 型显示 Articles)。
- 每个按钮:13px 图标 + label(`px-3 py-2`);**激活 = 底部 2px 强调色下边框**;非激活 muted、hover 变前景。
- **点击** → `setSection(key)`;若当前选中 section 在新 KB 不存在 → **自动回退第一个可用 section**。
- 内容区包一层 `min-h-0 flex-1 overflow-hidden`:`files` 走通铺(full-bleed)master-detail;其余 section 在 `overflow-y-auto px-6 py-5` + `max-w-3xl` 居中容器内渲染。

### 5.4 任务日志与进度(KbTaskLogs / 进度机制)

- 上传 / 重建进度经 **WebSocket** `/ws/knowledge-bases/{kb}/progress` 汇成 `TaskState`:`kind(upload|sync|reindex|retry)`、`executing`、`logs[]`(每条 progress 消息追加)、终态 `completed` → executing=false,或 `error` → executing=false + error / error_code / retryable。
- 正文上方常驻渲染 **KbTaskLogs**(`key=kbRef` 切 KB 重挂):任务执行时展示实时过程日志;这是"上传进度"的呈现面(无百分比进度条,以日志流 + 徽章状态表达)。
- versions tab 激活时额外挂载 KbIndexingRun。

---

## 6. 文件 Tab:KbFilesTab + KbDocumentList

### 6.1 布局(master-detail)

    KbFilesTab(通铺,flex h-full)
    ├─ KbDocumentList:md 左列(220px)+ 右侧预览;移动端上下排(列表 42% 高)
    │   collapsed=true → 44px 图标窄条
    └─ 右侧列(flex-1)
       ├─ KbVisualCoverage(选中文件时;key=kb/file)
       └─ KbFilePreview(内联预览;source=文件 URL + 提取文本 URL + mime + size)

- **折叠状态持久化**:useCollapsiblePanel("knowledge-file-list")。
- **自动刷新**:`task.executing` 从 true→false(任务落定)→ refreshKey+1 → 列表重拉(新索引文件自动出现)。

### 6.2 KbDocumentList 展开态

    aside(卡片底、右描边)
    ├─ 头部行:"Files" + 文件计数胶囊 | [New folder][Refresh][Collapse] 三个 8×8 图标按钮(均带 Tooltip 顶侧)
    ├─ (New folder 开启时)内联输入行:autofocus 输入(placeholder "Folder name")+ [Add](空名/执行中禁用)
    └─ 滚动列表(flex-1 overflow-y-auto)
       ├─ 错误卡(错误态描边 + 文案 + 内联 Retry)
       ├─ 加载骨架:3 条 8px 高脉动条
       ├─ 空态:"No files yet. Add one using the Add Documents tab."(Folder 图标)
       └─ ul 树(按路径构建;目录先注册所以空目录也显示;同级目录优先、名称不区分大小写排序;默认全部展开;每层缩进 12px)
          ├─ 文件夹行:chevron(下/右) + Folder 图标 + 名称(12px medium);点击切换展开
          └─ 文件行(group/row,relative)
             ├─ 主按钮:类型图标(docIconFor 带色调)+ 名称 + 次行(大小 · 相对时间 just now/Xm/Xh/Xd/日期)
             └─ 行尾操作组(hover 才显形,opacity 过渡):[Move to…][Delete]

- **点击文件行** → `onSelect(file)` → 右侧预览装载;激活行 = 强调色浅底。
- **New folder**:点击 FolderPlus → 出现输入行;**Enter 或 Add** → 创建 → 清空并收起输入行 → 强制刷新;**Esc** → 关闭输入行。
- **Refresh**:点击 → 强制刷新(loading 时图标为 spinner,与 busy 时禁用)。
- **Collapse**:点击 → 切 44px 窄条。

### 6.3 行操作

**Move to…**(MoveRight 图标):
- **触发**:hover 行 → 点击 Move to…(同时关闭任何行内删除确认)。
- **行为**:渲染菜单 = 全屏透明遮罩(点击关闭)+ 行右上绝对定位菜单(`w-44 max-h-60 overflow-y-auto`,"Move to" 小标题;文件不在根时含 "/ Root" 项;列出除当前父目录外全部文件夹;无可选时显示 "No folders yet")。
- **选择目标** → `moveKbFile` → 强制刷新;若移动的是正在预览的文件,**预览跟随新路径**。
- **替代手势(拖拽)**:文件行 `draggable`(dragstart 写入 `text/plain=路径`,effectAllowed=move,拖拽中行半透明);文件夹行 dragover 时高亮 ring;drop 到文件夹 → 移入该文件夹;drop 到列表空白区 → 移到根;dragleave 清除高亮。

**Delete**(Trash2 图标):
- **触发**:hover 行 → 点击 Delete(同时关闭移动菜单)。
- **行为**:该行操作位**原位替换**为确认组:"Delete?" 文本 + [✓ 确认](红色系 hover)+ [✗ 取消](均带 Tooltip)。
- **确认** → `deleteKbFile` → 若删除的是当前预览文件则清空预览 → 强制刷新;**取消** → 恢复常规操作组;操作期间 busy 禁用确认。

### 6.4 折叠态(44px 窄条)

- 顶部 [展开](PanelLeftOpen)+ 分隔线;下方纵向滚动区内**逐文件图标按钮**(仅文件,不含文件夹;docIconFor 图标 13px)。
- **点击图标** → 选中该文件(右侧预览装载);激活图标 = 浅强调底 + 描边 + **左缘 2.5px 竖指示条**。

---

## 7. 上传交互:FileDropZone + "Add documents" tab

### 7.1 FileDropZone 结构

    div(space-y-3)
    ├─ 虚线框主按钮(整块可点,w-full;padding 常规 px-5 py-7 / compact px-4 py-5)
    │   ├─ Files 图标 20px
    │   ├─ 主文案行(13px medium,三态,见下)
    │   └─ 次文案行(11px muted,三态)
    ├─ "Or upload a folder (one-time import)" 文字按钮(下划线,禁用时隐藏)
    ├─ 策略提示行:"N types · Maximum file size: <size>"(hidePolicyHint 可关)
    ├─ 隐藏 input[type=file multiple accept=policy.accept](选文件用)
    ├─ 隐藏 input(目录用;运行时注入 webkitdirectory / directory 属性)
    └─ (有选择时)SelectionSummary 摘要卡

### 7.2 拖拽交互(触发 → 行为 → 状态)

- **dragenter / dragover(含文件)** → depth 计数器 +1(dragenter)防止子元素抖动;仅当 dataTransfer 含 `Files`;over 时设 `dropEffect="copy"`;从 dataTransfer.items 预览拖入文件并跑 validateFiles → **状态**:`dropState={active:true, invalid, draggedCount}`;按钮切换为拖拽态样式(有效 = 高亮描边浅底;含不支持文件 = 警示描边浅底),主文案变 "Drop files to add them" / "Some dragged files are not supported",次文案变 "N files detected" / "Release to attach the files"。
- **dragleave** → depth-1,归零 → 复位空状态。
- **drop** → 复位 → 取 `dataTransfer.files` → **`onChange(mergeSelectedFiles(已有, 新拖入))`**(合并去重,不直接上传——本组件只负责"选择")。
- **disabled** 时所有拖拽 / 点击事件直接忽略。

### 7.3 点击选择与选择摘要

- **点击主按钮** → 打开系统文件选择器(multiple;accept 限定);**选定** → merge 进选择并**清空 input.value**(允许再次选同一文件)。idle 主文案三态:无选择 "Choose files...";有选择 "N files ready"(存在无效文件则 "N invalid files");次文案无选择 "Click to browse supported documents",有选择为总大小。
- **点击目录按钮** → 目录选择器(文件带 webkitRelativePath,上传保留目录结构;不支持类型标记而非阻断)。
- **SelectionSummary 摘要卡**(圆角 2xl):整体成功态 / 警示态(按是否含无效文件);头部 = 图标(对勾 / 警示三角)+ 标题("N files ready" 或 "N ready, M will be skipped")+ 次行(总大小;有无效文件时附 "Unsupported files are skipped…")+ 右上 **[Clear selection]**(清空全部并复位 input)。
- **文件条目行**(每文件):类型图标块 + 文件名(truncate)+ 扩展名 / 大小 / 状态胶囊("Supported" / "Needs attention")+ 可选错误说明行 + 右侧 **[×]** 移除单文件(Tooltip "Remove";从选择中剔除)。

### 7.4 "Add documents" tab(KbDocumentsSection,增量上传流程)

    div(space-y-5)
    ├─ 标题块:"Add documents" + 两行说明(拖入即加;文件夹选择 = 一次性导入,长期同步用 Linked folders)
    ├─ (lightrag)LightRagIndexingProvenance(compact)
    ├─ (被阻断时)警示条:blockedReason 文案(嵌入模型不可用 / LightRAG 需先全量重建 / 旧版索引需重建 / 状态未就绪)
    ├─ (error 且未被阻断)KbIndexFailureBanner + 内嵌 [Retry indexing / Review rebuild](执行中 spinner+disabled)
    ├─ FileDropZone(!canUpload || 正在上传时 disabled)
    ├─ (有文件夹且有选择时)"Add to folder" 下拉(目标文件夹;默认 "Knowledge base root")
    ├─ 右对齐 [Upload] 主按钮
    └─ KbUpdateHistory(历史更新事件列表 + 清除)

- **上传触发**:**点击 Upload** → 条件(可上传 + 有效文件数>0 + 非 submitting + 非正在上传)→ `submitting=true` → `onUpload(validFiles, destSubdir)` → 成功后**清空文件选择**;按钮与下拉在提交中 / 上传中显示 spinner 并禁用。
- **进度呈现**:上传任务经 §5.4 的 WS 进度流 → TaskState;页头 KbStatusBadge 转为 "Processing live"(进行中态),KbTaskLogs 展示日志流;任务落定后 Files tab 自动刷新(§6.1)。
- **错误处理**:上传失败 → 页面级错误横幅(§3,Retry / Dismiss);索引失败 → 失败横幅 + Retry;**错误态 KB 不锁上传**(允许替换出错文件),仅重建进行中 / 旧版索引真正阻断。
- **canUpload 推导**:kbCanUploadDocuments(kb, isIndexingHere)——状态 ready 或 error 可传;legacy / 转换中禁用并给出对应文案。

---

## 8. 命令面板 CommandPalette(⌘K / Ctrl+K)

### 8.1 打开与关闭

- **触发 1**:全局 `window keydown`(SidebarShell 挂载一次,handler 经 ref 每次渲染重绑)匹配 `SHORTCUTS.search`(mod+K)→ **toggle** 面板开关。同处还监听 newChat(mod+Shift+O)与分类快捷键(mod+Alt+数字)。
- **触发 2**:侧栏搜索图标按钮(`dt-nav-icon`,`aria-haspopup="dialog"`,Tooltip 印出 ⌘K)→ 打开。
- **打开时**:记录当前焦点元素 → 下一帧 focus 搜索输入框;面板**条件挂载**(open 才渲染),因此每次打开 query / activeIndex 天然复位;关闭时焦点还原到触发元素。
- **关闭**:Esc / 点击 backdrop 自身 / 选中执行任意项(先关后执行)。

### 8.2 布局(portal 到 body)

    div.dt-palette-backdrop(全屏遮罩;仅点击 backdrop 自身关闭)
    └─ div[role=dialog aria-modal=true aria-label="Search everything"].dt-palette
       ├─ 输入区.dt-palette-field:Search 图标 + input[role=combobox aria-expanded aria-controls=结果id aria-activedescendant]
       ├─ 结果区[role=listbox].dt-palette-results
       │  └─ 每个 group[role=group aria-label=组名]
       │     ├─ 组标题.dt-palette-group
       │     └─ 行[role=option id=dt-palette-<i> data-index aria-selected]
       │        [图标] [label(flex-1 truncate)] [detail(muted)] (选中行尾附 ↵ 图标)
       │  (无结果时)空态文案.dt-palette-empty
       └─ 底部提示行.dt-palette-hints(aria-hidden):[↑][↓] Select · [↵] Open · [esc] Close

### 8.3 数据与分组(全部客户端缓存,与侧栏同源,打开零额外请求)

分组顺序与空闲限量(空组剔除):
1. **Jump to**:新聊天 + 各分类 + Calendar / Task Board / Co-Writer(按策略过滤)+ 资源库 / 个性化组的条目(detail=组名)+ Settings——空闲显示 1+分类数+2 条。
2. **Conversations**:非归档、非子线程、非笔记会话——空闲 5 条。
3. **Little Tutor**:子线程会话(detail = 父会话标题)——空闲 3 条(这是侧栏之外唯一的跨会话索引)。
4. **Learning**:学习活动索引——查询时最多 6 条(空闲 0)。
5. **Partners**:伙伴(PartnerAvatar 图标)+ 伙伴分组——查询时最多 6 条(空闲 0)。

**过滤**:**输入**(每次 change)→ query trim 小写后,对 `label + detail` 拼串做 includes 过滤,每组取前 6;同时 **activeIndex 重置为 0**。无输入时按上述空闲限量展示。

### 8.4 键盘与执行

- **↑ / ↓** → preventDefault,flat 展平列表上循环移动(`(current±1+len)%max(1,len)`);选中行 `scrollIntoView({block:'nearest'})`;aria-activedescendant 同步。
- **指针 hover(pointermove)** → 把选中移到该行。
- **Enter** → preventDefault → `run(flat[current])`:**先 onClose 再执行 item.run**(路由跳转 navigateTask / 选择会话回调 / 新建聊天);空列表忽略。
- **Esc** → preventDefault → onClose。
- **点击行** → 同 run。

---

## 9. 侧栏导航:CategoryNavigation + NavigationPrimitives

### 9.1 分类模型

`CATEGORIES`:home(/chat)· learning(/learning)· resources(/space)· partners(/partners,account)· personalization(/personalization,account)。按导航策略(allowedSurfaces)过滤可用项。`categoryForPath(pathname)` 推导当前分类;`select()` 在 startTransition 里记录 visited 集合与选择。

### 9.2 CategoryTabs(tab 条)

    div.dt-category-bar(展开 | is-collapsed)
    └─ div[role=tablist aria-orientation=horizontal|vertical aria-label="Categories"]
       ├─ 工作区类目 tab × N
       ├─ (aria-hidden 分隔线)
       └─ div.dt-account-tabs(account 类目:partners/personalization;可"收纳")
    └─ (rail 时)搜索按钮.dt-nav-icon(aria-haspopup=dialog → 打开命令面板)

**tab 按钮**:`role=tab aria-controls="category-content" aria-selected tabIndex`(roving:激活 0);内容 = 20px 图标 + 类目名;**激活背景 = framer-motion layoutId 共享的 pill 元素**(reduced-motion 时无动画)。**选中态 class `is-active`**。

- **点击 tab** → `select(id)`;**折叠(rail)态点击还会导航**到该分类 href;展开态由 CategoryBody 面板切换承载。
- **键盘**:`←→↑↓` 循环、`Home/End` 首尾;移动即 select + DOM 焦点跟移(roving tabindex)。
- **Tooltip**:side=bottom(展开)/ right(rail);带快捷键徽标(`Ctrl+Alt+1..n`);**展开 + 激活 + 非 account 类目时抑制**(名称已可见),account 类目与 rail 一律显示。
- **account 类目收纳(tucked)**:展开且未 hover / focus 且当前激活不是 account 类目时,收纳为小图标组;**hover(非 touch)/ 聚焦 / 选中其一** → 展开;指针离开且焦点不在其内 → 收回。

### 9.3 CategoryBody(展开态面板)

    div[role=tabpanel id="category-content" aria-labelledby=category-<id>]
    ├─ home:OverviewRow(/chat 主行,MessageCircle) + Section("Workspace":Calendar/Task Board/Co-Writer,按策略过滤) + 会话列表 slot
    └─ learning / partners / resources / personalization:dynamic() 懒加载面板
        (已访问类目保留挂载,用 hidden 属性切换;partners/learning 有固定高度变体 class)

### 9.4 NavigationRow(通用导航行)与原语

    Tooltip(as=div, side=right)
    └─ Link(prefetch=false)[.dt-navigation-row (+ .is-active)][aria-current="page" 当激活]
       ├─ 图标(16px)或 children
       ├─ span(flex-1 truncate)label
       └─ trailing 或 detail(11px muted,最多占 34%)

- **激活判定**:`isNavigationTargetActive(href, pathname, search)`(无显式 active 时)。
- **点击**(无修饰键)→ 关闭移动端抽屉 drawer;修饰键点击保留默认行为(新标签等)。
- **OverviewRow**:shelf 首行(`.dt-overview-row`,激活 = pathname===href),右侧可挂一个 action。
- **Section**:`<section class=dt-navigation-section>` + 标题行(`dt-navigation-heading`,可挂 action)+ 内容。
- **Status** 原语:loading → 3 条骨架(pulse);error → 一行 "load error" 文案 + 内联下划线 **[Retry]**。

### 9.5 折叠 rail 态

- `dt-category-bar.is-collapsed`:tablist 转 **vertical**;搜索按钮与 tabs 同处;所有 Tooltip 转右侧。
- CategoryBody 在 collapsed 时**不渲染**(rail 只承载 tab + 搜索);点击 tab 直接路由跳转。

---

## 10. 登录页(app/(auth)/login)

### 10.1 布局(居中卡片,是)

    (auth)/layout.tsx:min-h-screen flex items-center justify-center(整页居中)
    └─ page:w-full max-w-sm(窄列)
       ├─ 标题区(居中,mb-8):h1 "DeepTutor"(serif 2xl semibold)+ 副标题 "Sign in to your account"
       ├─ (registered=1)成功提示卡(描边+浅底,文案 "Account created! Sign in to continue.")
       ├─ 卡片:rounded-2xl 描边卡(px-8 py-8)
       │  └─ form(space-y-5)
       │     ├─ 字段 1:label "Email or username" + input[type=text required autocomplete=username placeholder="you@example.com"]
       │     ├─ 字段 2:label "Password" + input[type=password required autocomplete=current-password placeholder="••••••••"]
       │     ├─ (提交失败时)表单级错误段:错误文案(错误色字浅底圆角条)
       │     └─ 提交按钮:全宽主按钮("Sign in";loading 时 "Signing in…" + disabled)
       ├─ 注册引导行:"Don't have an account? [Create one → /register]"
       └─ 底部 tagline(11px muted 居中)

字段样式:圆角输入框,焦点时描边消失 + 2px 焦点环(变量色)。

### 10.2 交互

- **挂载**:先 `fetchAuthStatus()` → 已认证 → `router.replace(next)`;再 `checkIsFirstUser()` → 系统尚无用户 → 直接送 `/register`。
- **next 参数**:从 URL 取 `next`,`normalizeInternalReturnPath` 白名单化;登录成功后 `inheritLoginHash` 把当前页面 hash 继承过去。
- **提交**:**点击 / Enter** → preventDefault → 清 error、`loading=true` → `login(username, password)` → 成功:临时密码(`mustChangePassword`)→ `/profile?change=1`;否则 → next;失败:`setError(服务端错误或 "Login failed")`、`loading=false`。
- **状态变化**:按钮 disabled + 文案切换;错误条出现 / 消失;组件外层有 Suspense,fallback 为 "Loading sign in..."。

---

## 11. useSidebarResize(侧栏宽度调节)

### 11.1 参数与持久化

- 常量:`MIN_WIDTH=220`、`MAX_WIDTH=480`、`DEFAULT_WIDTH=220`;宽度一律 **取整并 clamp**。
- **动态上限**:`max = clamp(220..480, floor(innerWidth × 0.45))`;`window resize` 时重算。
- **持久化**:browserStorage local,key 默认 `deeptutor.sidebar.width`(可注入 storageKey)。挂载后(useLayoutEffect)读取并 clamp 写回 state(延迟到 mount,保证 SSR 首帧一致);每次 `saveWidth` 同步写回。
- shell 调用:`useSidebarResize(collapsed || isMobile, initialWidth, key)` —— 折叠 / 移动端时 disabled。

### 11.2 拖拽(handleProps)

- **pointerdown**(button 0 且非 disabled)→ preventDefault → **handle 自身 focus** → `setPointerCapture` → 记录 {pointerId, startX, startWidth} → `resizing=true`。
- **pointermove**(同 pointerId)→ `saveWidth(startWidth + clientX - startX)`(实时 clamp + 持久化)。
- **pointerup / pointercancel / lostpointercapture** → 清 drag、`resizing=false`。
- **resizing 期间**:body 样式置 `cursor: col-resize`、`user-select: none`;结束还原。
- **双击 handle** → `saveWidth(defaultWidth)` 恢复默认宽。

### 11.3 键盘可达性(handle 元素可聚焦)

- **← / →** → 宽度 ∓10;**Shift+← / →** → ∓40(粗调);**Home** → MIN(220);**End** → 当前 max。均 preventDefault 并 saveWidth(持久化)。
- disabled 时键盘调整同样失效。

---

## 附:状态速查表(知识库域)

| 场景 | 信号 | 呈现 |
|---|---|---|
| 目录加载 | listKnowledgeBaseFiles 未返回 | 骨架 3 条(pulse) |
| 目录加载失败 | 异常 | 错误卡 + 内联 Retry |
| 无文件 | 空 entries | "No files yet…" 文案 |
| 上传进行中 | task(upload/sync).executing | KbStatusBadge "Processing live" + KbTaskLogs 日志流;Files tab 落定后自动刷新 |
| 索引失败 | resolveKbStatus=error | 徽章 "Error";详情头 Retry 按钮;Add tab 失败横幅 + Retry;仍允许替换上传 |
| 需重建索引 | kbNeedsReindex | 徽章 / 圆点警示态;Add tab 阻断条 |
| 嵌入模型不可用 | kbEmbeddingUnavailable | 徽章 "Embedding model deleted" / "Check embedding model";上传阻断条 |
| 创建弹窗探测中 | probing / serverProbing | 对应 Test / Check 按钮 spinner |
| 创建弹窗提交失败 | onCreate / onConnect* 抛错 | 弹窗底部错误卡(pre 等宽),submitting 复位 |
