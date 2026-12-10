import type { TFunction } from "i18next";
import type { LearningOrigin } from '@/utils/learning-library'
import { apiFetch, apiUrl } from '@/utils/api'
import { scopedUrl } from '@/utils/workspace-scope'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { SUBAGENT_KB_TYPE } from '@/utils/knowledge-helpers'
import type { TopicSourceInput, TopicSourceKind } from '@/utils/learning-api'
import { listNotebookEntries } from '@/utils/notebook-api'
import { listPartnerGroups, listPartnerGroupSessions } from '@/utils/partner-groups-api'
import { getPartnerSessions, listPartners } from '@/utils/partners-api'

export type SourceCandidateKind = Exclude<TopicSourceKind, 'goal'>

/**
 * 只为被打开而存在的行：题库分类、学习伙伴、伙伴组。它自身不持有文本——
 * 文本在其子项上——因此渲染时不带复选框，也永远不会进入选择。
 */
export type SourceContainerKind = 'category' | 'partner' | 'partner_group_root'

export interface SourceCandidate extends LearningOrigin {
  key: string
  kind: SourceCandidateKind | SourceContainerKind
  sourceId: string
  label: string
  detail: string
  available: boolean
  /**
   * 容器行为 false——即被打开而非被选择的行。选择与水合都会跳过它们，
   * 因此伙伴或分类永远不会作为素材传到服务端。
   */
  selectable?: boolean
  /** 打开该行是否会拉取子列表。 */
  expandable?: boolean
  /**
   * 产生该行的列表所携带的提示词上下文，使水合不必重新拉取列表已展示过的
   * 内容。只有大纲生成器读取它；辅导时由服务端读取真实文本。
   */
  excerpt?: string
  /**
   * 对于 `file` 候选项，是其所在的知识库。
   *
   * 读取它需要两半信息：知识库解析访问权限，路径解析其中的文档。
   * `parentKey` 使得选择整个库与选择其中单个文件可以互斥。
   */
  kbName?: string
  path?: string
  parentKey?: string
}

export interface SourceLibrary {
  books: SourceCandidate[]
  notebooks: SourceCandidate[]
  knowledgeBases: SourceCandidate[]
  /** 历史会话——学习者已经学习过的内容。 */
  chats: SourceCandidate[]
  /** 来自所有工作区的题目，每条都带有其来源。 */
  questionSets: SourceCandidate[]
  questionPage?: { hasMore: boolean; loading: boolean; search: (query: string) => void; more: () => void }
  /** 共写草稿——学习者自己就该主题写的内容。 */
  drafts: SourceCandidate[]
  /** 学习伙伴与伙伴组；其会话记录在打开时加载。 */
  partners: SourceCandidate[]
  failures: string[]
  /**
   * 请求尚未落定的库字段。每个 kind 各自落定，因此某个知识库就绪后即可
   * 选择，而较大的题库仍在加载。手工构建的完全解析库中没有此字段。
   */
  loadingKinds?: string[]
}

/** 某个可展开行的子列表当前的状态。 */
export interface SourceChildren {
  candidates: SourceCandidate[]
  loading: boolean
  error: string
}

/** @deprecated 作为 {@link SourceChildren} 的旧名称保留。 */
export type KnowledgeBaseFiles = SourceChildren

const EMPTY_LIBRARY: SourceLibrary = {
  books: [],
  notebooks: [],
  knowledgeBases: [],
  chats: [],
  questionSets: [],
  drafts: [],
  partners: [],
  failures: [],
}

//: 一个题库分类下列出的条目。
const MAX_CATEGORY_ENTRIES = 50

/** 一个库字段，也用作选择器的标签页键。 */
type SourceField =
  | 'books'
  | 'notebooks'
  | 'knowledgeBases'
  | 'chats'
  | 'questionSets'
  | 'drafts'
  | 'partners'

/** 仪表盘来源库接口的 kind，按拉取顺序排列。 */
type SourceRequestKind = 'books' | 'notebooks' | 'knowledge' | 'chats' | 'practice' | 'drafts'

const SOURCE_REQUEST_KINDS: SourceRequestKind[] = [
  'books',
  'notebooks',
  'knowledge',
  'chats',
  'practice',
  'drafts',
]

const KIND_FIELD: Record<SourceRequestKind, SourceField> = {
  books: 'books',
  notebooks: 'notebooks',
  knowledge: 'knowledgeBases',
  chats: 'chats',
  practice: 'questionSets',
  drafts: 'drafts',
}

const SOURCE_FIELDS: SourceField[] = [
  'books',
  'notebooks',
  'knowledgeBases',
  'chats',
  'questionSets',
  'drafts',
  'partners',
]

//: 每个字段初始都处于加载状态；各自的请求落定后逐一清除。
const INITIAL_LIBRARY: SourceLibrary = { ...EMPTY_LIBRARY, loadingKinds: [...SOURCE_FIELDS] }

type Translate = (cn: string, en: string, vars?: Record<string, string | number>) => string

/**
 * 中文保留其内联文本；其他语言在其语言目录中查找英文文本。调用方过去把
 * i18next 的 `t` 传到这里，它会把中文文本当作键，导致中文界面也显示英文。
 */
export function catalogTranslate(
 t: TFunction,
  zh: boolean
): Translate {
  return (cn, en, vars) =>
    zh ? cn.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(vars?.[name] ?? '')) : t(en, vars ?? {})
}

function questionCandidate(row: Record<string, unknown>, tr: Translate): SourceCandidate {
  return { key: JSON.stringify([row.content_workspace_id ?? '', 'question_bank', row.id]), kind: 'question_bank', sourceId: String(row.id), label: String(row.question || tr('未命名', 'Untitled')), detail: '', excerpt: String(row.question || ''), content_workspace_id: String(row.content_workspace_id ?? ''), content_workspace_name: String(row.content_workspace_name ?? ''), available: row.available !== false && !row.unreadable }
}

export function useTopicSourceLibrary(tr: Translate) {
  const [library, setLibrary] = useState<SourceLibrary>(INITIAL_LIBRARY)
  const [loading, setLoading] = useState(true)
  const [questionPage, setQuestionPage] = useState({ query: '', offset: 0, total: 0, loading: false })
  const [questionSeen, setQuestionSeen] = useState<Record<string, SourceCandidate>>({})
  const questionEpoch = useRef(0)
  const loadQuestions = useCallback(async (query: string, offset = 0) => {
    const epoch = ++questionEpoch.current
    setQuestionPage(previous => ({ ...previous, query, loading: true }))
    try {
      const params = new URLSearchParams({ search: query, offset: String(offset), limit: '50' })
      const value = await sourceRequest<{ items: Record<string, unknown>[]; total: number }>(`/api/dashboard/source-library/practice?${params}`)
      if (epoch !== questionEpoch.current) return
      const rows = value.items.map(row => questionCandidate(row, tr))
      setQuestionSeen(previous => ({ ...previous, ...Object.fromEntries(rows.map(row => [row.key, row])) }))
      setLibrary(previous => ({ ...previous, loadingKinds: (previous.loadingKinds ?? []).filter(kind => kind !== 'questionSets'), questionSets: offset ? [...previous.questionSets, ...rows.filter(row => !previous.questionSets.some(old => old.key === row.key))] : rows, failures: previous.failures.filter(value => value !== 'practice') }))
      setQuestionPage({ query, offset: offset + rows.length, total: value.total, loading: false })
    } catch {
      if (epoch !== questionEpoch.current) return
      setLibrary(previous => ({ ...previous, loadingKinds: (previous.loadingKinds ?? []).filter(kind => kind !== 'questionSets'), failures: [...new Set([...previous.failures, 'practice'])] }))
      setQuestionPage(previous => ({ ...previous, loading: false }))
    }
  }, [tr])
  const searchQuestions = useCallback((query: string) => { void loadQuestions(query) }, [loadQuestions])
  const moreQuestions = useCallback(() => { if (!questionPage.loading) void loadQuestions(questionPage.query, questionPage.offset) }, [loadQuestions, questionPage])

  useEffect(() => {
    let disposed = false
    const questionVersion = ++questionEpoch.current
    setQuestionSeen({})
    setLibrary(INITIAL_LIBRARY)
    setLoading(true)

    const candidate = (
      row: Record<string, unknown>,
      kind: SourceCandidateKind,
      id: unknown,
      label: unknown,
      detail: unknown = ''
    ): SourceCandidate => ({
      key: JSON.stringify([row.content_workspace_id ?? '', kind, id]),
      kind,
      sourceId: String(id),
      label: String(label || tr('未命名', 'Untitled')),
      detail: String(detail || ''),
      content_workspace_id: String(row.content_workspace_id ?? ''),
      content_workspace_name: String(row.content_workspace_name || ''),
      available: row.available !== false && !row.unreadable,
    })

    const mapRows = (
      kind: SourceRequestKind,
      items: Record<string, unknown>[]
    ): SourceCandidate[] => {
      switch (kind) {
        case 'books':
          return items.map(row => candidate(row, 'book', row.id, row.title))
        case 'notebooks':
          return items.map(row => candidate(row, 'notebook', row.id, row.name))
        case 'knowledge':
          return items
            .filter(
              row => (row.metadata as Record<string, unknown> | undefined)?.type !== SUBAGENT_KB_TYPE
            )
            .map(row => ({
              ...candidate(row, 'knowledge_base', row.id || row.name, row.name),
              expandable: true,
            }))
        case 'chats':
          return items.map(row => ({
            ...candidate(row, 'chat', row.session_id, row.title),
            excerpt: String(row.last_message || ''),
          }))
        case 'practice':
          return items.map(row => questionCandidate(row, tr))
        case 'drafts':
          return items.map(row => ({
            ...candidate(row, 'cowriter', row.id, row.title),
            excerpt: String(row.preview || ''),
          }))
      }
    }

    // 各 kind 的请求落定后落入各自的分片，因此就绪的知识库可以立即选择，
    // 而较大的题库仍在加载（或已失败），不必等待最慢的 kind。
    const land = (field: SourceField, rows: SourceCandidate[], failure?: string) => {
      if (disposed) return
      setLibrary(previous => {
        const next: SourceLibrary = {
          ...previous,
          loadingKinds: (previous.loadingKinds ?? []).filter(kind => kind !== field),
          failures:
            failure && !previous.failures.includes(failure)
              ? [...previous.failures, failure]
              : previous.failures,
        }
        next[field] = rows
        return next
      })
    }

    const tasks: Promise<void>[] = SOURCE_REQUEST_KINDS.map(kind =>
      sourceRequest<{ items: Record<string, unknown>[]; unavailable_workspaces: string[]; total?: number }>(
        `/api/dashboard/source-library/${kind}`
      )
        .then(value => {
          if (disposed || (kind === 'practice' && questionVersion !== questionEpoch.current)) return
          const rows = mapRows(kind, value.items)
          if (kind === 'practice') {
            setQuestionPage({ query: '', offset: rows.length, total: value.total ?? rows.length, loading: false })
            setQuestionSeen(Object.fromEntries(rows.map(row => [row.key, row])))
          }
          land(KIND_FIELD[kind], rows, value.unavailable_workspaces.length ? kind : undefined)
        })
        .catch(() => land(KIND_FIELD[kind], [], kind))
    )

    tasks.push(
      Promise.all([listPartners().catch(() => []), listPartnerGroups().catch(() => [])]).then(
        ([partners, groups]) =>
          land('partners', [
            ...partners.map(row => ({
              key: `partner:${row.partner_id}`,
              kind: 'partner' as const,
              sourceId: row.partner_id,
              label: row.name,
              detail: '',
              available: true,
              selectable: false,
              expandable: true,
            })),
            ...groups.map(row => ({
              key: `partner_group_root:${row.group_id}`,
              kind: 'partner_group_root' as const,
              sourceId: row.group_id,
              label: row.name,
              detail: '',
              available: true,
              selectable: false,
              expandable: true,
            })),
          ])
      )
    )

    // 聚合结果仍会在全部落定时报告，供以整个库为门条件的调用方使用；
    // 上面各字段的分片早已可用。
    Promise.allSettled(tasks).then(() => {
      if (!disposed) setLoading(false)
    })

    return () => {
      disposed = true
      questionEpoch.current += 1
    }
  }, [tr])

  // 子列表按行拉取，且只在学习者展开该行时才拉取：否则一个拥有十几个库、
  // 分类和伙伴的工作区，要为回答其中某一项的问题而付出所有列表的代价。
  const [childLists, setChildLists] = useState<Record<string, SourceChildren>>({})

  const loadChildren = useCallback(
    async (candidate: SourceCandidate) => {
      const parentKey = candidate.key
      setChildLists(previous =>
        previous[parentKey]?.candidates.length
          ? previous
          : {
              ...previous,
              [parentKey]: { candidates: [], loading: true, error: '' },
            }
      )
      try {
        const listed = await fetchChildren(candidate, tr)
        setChildLists(previous => ({
          ...previous,
          [parentKey]: { loading: false, error: '', candidates: listed },
        }))
      } catch (reason) {
        setChildLists(previous => ({
          ...previous,
          [parentKey]: {
            candidates: [],
            loading: false,
            error:
              reason instanceof Error
                ? reason.message
                : tr('无法读取列表', 'Could not load the list'),
          },
        }))
      }
    },
    [tr]
  )

  const candidates = useMemo(
    () =>
      [
        ...library.books,
        ...library.notebooks,
        ...library.knowledgeBases,
        ...library.chats,
        ...Object.values(questionSeen),
        ...library.drafts,
        ...library.partners,
        ...Object.values(childLists).flatMap(entry => entry.candidates),
        // 容器只被打开，绝不被选择——把它们排除在这里，
        // 选择和水合就都不必知道它们的存在。
      ].filter(candidate => candidate.selectable !== false),
    [library, childLists, questionSeen]
  )
  return { library: { ...library, questionPage: { hasMore: questionPage.offset < questionPage.total, loading: questionPage.loading, search: searchQuestions, more: moreQuestions } }, loading, candidates, childLists, loadChildren }
}

/** 按类型展开某个可展开行的子项。抛出异常以便调用方展示原因。 */
async function fetchChildren(
  candidate: SourceCandidate,
  tr: Translate
): Promise<SourceCandidate[]> {
  const parentKey = candidate.key
  if (candidate.kind === 'knowledge_base') {
    const kbName = candidate.sourceId
    const { files: listed } = await sourceRequest<{
      files: import('@/modules/knowledge/model/types').KnowledgeBaseFile[]
    }>(
      `/api/knowledge-bases/${encodeURIComponent(kbName)}/files?resource_library=true`,
      candidate.content_workspace_id
    )
    return (
      listed
        // 文件夹仅用于组织——它们不含可用于支撑大纲的文本，
        // 而且其中的文件本来就会按完整路径列出。
        .filter(entry => entry.type !== 'folder')
        .map(entry => ({
          key: JSON.stringify([candidate.content_workspace_id ?? '', 'file', kbName, entry.name]),
          kind: 'file' as const,
          sourceId: entry.name,
          label: entry.name,
          detail: tr('{{name}} 中的文件', 'File in {{name}}', { name: kbName }),
          available: true,
          kbName,
          path: entry.name,
          parentKey,
          content_workspace_id: candidate.content_workspace_id,
          content_workspace_name: candidate.content_workspace_name,
        }))
    )
  }
  if (candidate.kind === 'category') {
    const { items } = await listNotebookEntries({
      category_id: Number(candidate.sourceId),
      limit: MAX_CATEGORY_ENTRIES,
    })
    return items.map(entry => ({
      key: `question_bank:${entry.id}`,
      kind: 'question_bank' as const,
      sourceId: String(entry.id),
      label: entry.question.slice(0, 80) || tr('未命名题目', 'Untitled question'),
      detail: entry.is_correct
        ? tr('已答对', 'Answered correctly')
        : tr('答错过', 'Answered wrong'),
      available: true,
      excerpt: entry.question,
      parentKey,
    }))
  }
  if (candidate.kind === 'partner') {
    const sessions = await getPartnerSessions(candidate.sourceId)
    return sessions.map(session => ({
      key: `chat:partner:${candidate.sourceId}:${session.session_key}`,
      kind: 'chat' as const,
      // 引用形式为 chat 自带的会话记录读取器所能理解的格式。
      sourceId: `partner:${candidate.sourceId}:${session.session_key}`,
      label: session.title || tr('未命名对话', 'Untitled conversation'),
      detail: tr('{{count}} 条消息', '{{count}} messages', { count: session.message_count }),
      available: true,
      excerpt: session.last_message || '',
      parentKey,
    }))
  }
  if (candidate.kind === 'partner_group_root') {
    const sessions = await listPartnerGroupSessions(candidate.sourceId)
    return sessions.map(session => ({
      key: `partner_group:${candidate.sourceId}:${session.session_key}`,
      kind: 'partner_group' as const,
      sourceId: `${candidate.sourceId}:${session.session_key}`,
      label: session.title || tr('未命名讨论', 'Untitled discussion'),
      detail: tr('{{count}} 条消息', '{{count}} messages', { count: session.message_count }),
      available: true,
      parentKey,
    }))
  }
  return []
}

/**
 * 向选择中添加或移除一个来源。
 *
 * 需要说明的规则：选择整个知识库会丢弃其中被单独选出的文档。两者同时发送
 * 意味着同一素材到达两次——一次作为对库的检索，一次作为提取的文件文本——
 * 并且在衡量大纲覆盖度时被计算两次。
 *
 * 该函数是纯函数且被导出，使向导与其测试不会对此产生分歧。
 */
export function toggleSourceSelection(
  selected: Set<string>,
  key: string,
  candidates: readonly SourceCandidate[]
): Set<string> {
  const next = new Set(selected)
  if (next.has(key)) {
    next.delete(key)
    return next
  }
  next.add(key)
  for (const candidate of candidates) {
    if (candidate.parentKey === key) next.delete(candidate.key)
  }
  return next
}

/** 将选中的来源解析为有界的提示词上下文；失败保持可见。 */
export async function hydrateTopicSource(candidate: SourceCandidate): Promise<TopicSourceInput> {
  const source = await hydrateSource(candidate)
  return candidate.content_workspace_id === undefined
    ? source
    : {
        ...source,
        metadata: { ...source.metadata, content_workspace_id: candidate.content_workspace_id },
      }
}

async function hydrateSource(candidate: SourceCandidate): Promise<TopicSourceInput> {
  try {
    if (candidate.kind === 'book') {
      const { spine } = await sourceRequest<{
        spine: { chapters: { title: string; learning_objectives: string[]; summary: string }[] }
      }>(
        `/api/books/${encodeURIComponent(candidate.sourceId)}/spine`,
        candidate.content_workspace_id
      )
      return {
        kind: 'book',
        source_id: candidate.sourceId,
        label: candidate.label,
        excerpt: spine.chapters
          .map(
            chapter =>
              `${chapter.title}: ${[...chapter.learning_objectives, chapter.summary]
                .filter(Boolean)
                .join('; ')}`
          )
          .join('\n')
          .slice(0, 8_000),
        available: true,
        metadata: { chapter_count: spine.chapters.length },
      }
    }
    if (candidate.kind === 'notebook') {
      const notebook = await sourceRequest<import('@/utils/notebook-api').NotebookDetail>(
        `/api/notebooks/${encodeURIComponent(candidate.sourceId)}`,
        candidate.content_workspace_id
      )
      return {
        kind: 'notebook',
        source_id: candidate.sourceId,
        label: candidate.label,
        excerpt: notebook.records
          .slice(0, 16)
          .map(
            record =>
              `${record.title}\n${record.summary || record.user_query || ''}\n${record.output || ''}`
          )
          .join('\n\n')
          .slice(0, 8_000),
        available: true,
        metadata: { record_count: notebook.records.length },
      }
    }
    if (candidate.kind === 'file') {
      // 没有 excerpt：浏览器无法从知识库中读取 PDF，因此服务端在支撑大纲
      // 时提取文本（见 `_ground_file_source`）。从这里传递的是地址。
      return {
        kind: 'file',
        source_id: candidate.path || candidate.sourceId,
        label: candidate.label,
        excerpt: '',
        available: candidate.available,
        metadata: {
          kb_name: candidate.kbName || '',
          path: candidate.path || candidate.sourceId,
        },
      }
    }
    if (
      candidate.kind === 'chat' ||
      candidate.kind === 'question_bank' ||
      candidate.kind === 'cowriter' ||
      candidate.kind === 'partner_group'
    ) {
      // 列表展示的内容已足以支撑大纲，完整文本在辅导时由服务端读取——
      // 因此这里的水合只是地址加上学习者刚看到的内容，而不是再次拉取。
      return {
        kind: candidate.kind,
        source_id: candidate.sourceId,
        label: candidate.label,
        excerpt: (candidate.excerpt || candidate.detail).slice(0, 4_000),
        available: candidate.available,
      }
    }
    return {
      kind: 'knowledge_base',
      source_id: candidate.sourceId,
      label: candidate.label,
      excerpt: candidate.detail,
      available: candidate.available,
    }
  } catch {
    return {
      // 容器永远不会到达水合（它们已从 `candidates` 中过滤掉），
      // 因此该断言是在收窄类型，而非猜测。
      kind: candidate.kind as TopicSourceKind,
      source_id: candidate.sourceId,
      label: candidate.label,
      excerpt: '',
      available: false,
      metadata: { unavailable_during_generation: true },
    }
  }
}

export async function sourceRequest<T>(path: string, workspaceId?: string): Promise<T> {
  const response = await apiFetch(apiUrl(scopedUrl(path, workspaceId)), { cache: 'no-store' })
  if (!response.ok) throw new Error(`Could not load source (${response.status})`)
  return response.json() as Promise<T>
}
