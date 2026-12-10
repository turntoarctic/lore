import { lazy, Suspense, type ComponentType, type ReactNode } from "react";
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useParams,
  useRouteError,
} from "react-router-dom";

import { RedirectSignal, NotFoundSignal } from "@/router/navigation";

// 布局层：按路由域提供外壳（侧栏 / 页头 / 运行时 Provider）。
import AdminLayout from "@/layouts/AdminLayout";
import AuthLayout from "@/layouts/AuthLayout";
import SettingsGroupLayout from "@/layouts/SettingsGroupLayout";
import SettingsLayout from "@/layouts/SettingsLayout";
import UtilityLayout from "@/layouts/UtilityLayout";
import AgentsLayout from "@/layouts/AgentsLayout";
import MemoryLayout from "@/layouts/MemoryLayout";
import SpaceLayout from "@/layouts/SpaceLayout";
import WorkspaceLayout from "@/layouts/WorkspaceLayout";
import CoWriterLayout from "@/layouts/CoWriterLayout";
import LearningLayout from "@/layouts/LearningLayout";
import MasteryLayout from "@/layouts/MasteryLayout";
import MasteryStudyLayout from "@/layouts/MasteryStudyLayout";
import ReadingLayout from "@/layouts/ReadingLayout";

// 页面：懒加载，保持路由级代码分割。
const AdminUsersPage = lazy(() => import("@/pages/admin/AdminUsersPage"));
const LoginPage = lazy(() => import("@/pages/auth/LoginPage"));
const RegisterPage = lazy(() => import("@/pages/auth/RegisterPage"));
const SettingsPage = lazy(() => import("@/pages/settings/SettingsPage"));
const SettingsSectionPage = lazy(() => import("@/pages/settings/SettingsSectionPage"));
const SettingsProgressPage = lazy(() => import("@/pages/settings/SettingsProgressPage"));
const AgentsPage = lazy(() => import("@/pages/agents/AgentsPage"));
const AvatarPreviewPage = lazy(() => import("@/pages/utility/AvatarPreviewPage"));
const KnowledgeBasesPage = lazy(() => import("@/pages/knowledge/KnowledgeBasesPage"));
const KnowledgeBaseDetailPage = lazy(() => import("@/pages/knowledge/KnowledgeBaseDetailPage"));
const MemoryPage = lazy(() => import("@/pages/memory/MemoryPage"));
const MemoryGraphPage = lazy(() => import("@/pages/memory/MemoryGraphPage"));
const MemoryL1Page = lazy(() => import("@/pages/memory/MemoryL1Page"));
const MemoryL2Page = lazy(() => import("@/pages/memory/MemoryL2Page"));
const MemoryL2SurfacePage = lazy(() => import("@/pages/memory/MemoryL2SurfacePage"));
const MemoryL3Page = lazy(() => import("@/pages/memory/MemoryL3Page"));
const MemoryL3SlotPage = lazy(() => import("@/pages/memory/MemoryL3SlotPage"));
const MemoryResolvePage = lazy(() => import("@/pages/memory/MemoryResolvePage"));
const NotebooksPage = lazy(() => import("@/pages/notebooks/NotebooksPage"));
const NotebookDetailPage = lazy(() => import("@/pages/notebooks/NotebookDetailPage"));
const PersonalizationPage = lazy(() => import("@/pages/utility/PersonalizationPage"));
const ProfilePage = lazy(() => import("@/pages/utility/ProfilePage"));
const SessionHandoffPage = lazy(() => import("@/pages/utility/SessionHandoffPage"));
const SpacePage = lazy(() => import("@/pages/space/SpacePage"));
const SpaceChatHistoryPage = lazy(() => import("@/pages/space/SpaceChatHistoryPage"));
const SpaceCliAppsPage = lazy(() => import("@/pages/space/SpaceCliAppsPage"));
const SpaceJournalPage = lazy(() => import("@/pages/space/SpaceJournalPage"));
const SpaceMcpPage = lazy(() => import("@/pages/space/SpaceMcpPage"));
const SpacePersonasPage = lazy(() => import("@/pages/space/SpacePersonasPage"));
const SpaceQuestionsPage = lazy(() => import("@/pages/space/SpaceQuestionsPage"));
const SpaceSkillsPage = lazy(() => import("@/pages/space/SpaceSkillsPage"));
const CalendarPage = lazy(() => import("@/pages/calendar/CalendarPage"));
const ChatPage = lazy(() => import("@/pages/chat/ChatPage"));
const ChatSessionPage = lazy(() => import("@/pages/chat/ChatSessionPage"));
const CoWriterPage = lazy(() => import("@/pages/co-writer/CoWriterPage"));
const CoWriterDocPage = lazy(() => import("@/pages/co-writer/CoWriterDocPage"));
const TaskBoardPage = lazy(() => import("@/pages/kanban/TaskBoardPage"));
const LearningPage = lazy(() => import("@/pages/learning/LearningPage"));
const LearningBooksPage = lazy(() => import("@/pages/learning/books/BooksPage"));
const LearningBookDetailPage = lazy(() => import("@/pages/learning/books/BookDetailPage"));
const LearningBookReaderPage = lazy(() => import("@/pages/learning/books/BookReaderPage"));
const LearningMasteryPage = lazy(() => import("@/pages/learning/mastery/MasteryPage"));
const LearningMasteryPathPage = lazy(() => import("@/pages/learning/mastery/MasteryPathPage"));
const LearningMasterySessionsPage = lazy(() => import("@/pages/learning/mastery/MasterySessionsPage"));
const LearningMasterySessionPage = lazy(() => import("@/pages/learning/mastery/MasterySessionPage"));
const LearningNewPage = lazy(() => import("@/pages/learning/LearningNewPage"));
const LearningPracticePage = lazy(() => import("@/pages/learning/LearningPracticePage"));
const LearningReadingPage = lazy(() => import("@/pages/learning/reading/ReadingPage"));
const LearningReadingWorkspacePage = lazy(() => import("@/pages/learning/reading/ReadingWorkspacePage"));
const LearningReadingSessionsPage = lazy(() => import("@/pages/learning/reading/ReadingSessionsPage"));
const LearningReadingSessionPage = lazy(() => import("@/pages/learning/reading/ReadingSessionPage"));
const LearningReadingFolderPage = lazy(() => import("@/pages/learning/reading/ReadingFolderPage"));
const LearningReadingMaterialsPage = lazy(() => import("@/pages/learning/reading/ReadingMaterialsPage"));
const LearningWatchingPage = lazy(() => import("@/pages/learning/watching/WatchingPage"));
const LearningWatchingSessionPage = lazy(() => import("@/pages/learning/watching/WatchingSessionPage"));
const WhisperPage = lazy(() => import("@/pages/whisper/WhisperPage"));
const HandoffPage = lazy(() => import("@/pages/handoff/HandoffPage"));

type LayoutComponent = ComponentType<{ children: ReactNode }>;

/** 布局组件以 children 接收下级路由出口。 */
function LayoutRoute({ layout: Layout }: { layout: LayoutComponent }) {
  return (
    <Layout>
      <Outlet />
    </Layout>
  );
}

/** 页面懒加载边界；加载期间保持现状（无骨架屏）。 */
function Page({ component: Component }: { component: ComponentType }) {
  return (
    <Suspense fallback={null}>
      <Component />
    </Suspense>
  );
}

/** 404 面板：未知路径与 notFound() 信号的统一出口。 */
export function NotFound() {
  return (
    <div className="flex h-full min-h-screen flex-col items-center justify-center gap-3 bg-[var(--background)] text-center">
      <p className="text-4xl font-semibold text-[var(--foreground)]">404</p>
      <p className="text-sm text-[var(--muted-foreground)]">This page could not be found.</p>
    </div>
  );
}

/** 历史路径重定向：按动态段参数拼目标地址。 */
function LegacyRedirect({
  build,
}: {
  build: (params: Record<string, string | undefined>) => string;
}) {
  const params = useParams() as Record<string, string | undefined>;
  return <Navigate to={build(params)} replace />;
}

/** 根级错误边界：承接 redirect()/notFound() 信号与其余渲染异常。 */
function RouteErrorBoundary() {
  const error = useRouteError();
  if (error instanceof RedirectSignal) {
    return <Navigate to={error.url} replace />;
  }
  if (error instanceof NotFoundSignal) {
    return <NotFound />;
  }
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "Unexpected error";
  return (
    <div
      role="alert"
      className="m-6 rounded-lg border border-destructive px-3 py-2 text-sm text-destructive"
    >
      {message}
    </div>
  );
}

/** 旧版顶层路径 → /learning/<surface>/* 的重定向表。 */
const LEGACY_SURFACES = ["books", "mastery", "reading", "watching"] as const;

export function AppRoutes() {
  return (
    <Routes>
      <Route errorElement={<RouteErrorBoundary />}>
        {/* 历史路径重定向 */}
        <Route path="/" element={<Navigate to="/chat" replace />} />
        <Route
          path="/notebook/*"
          element={<LegacyRedirect build={(p) => `/notebooks/${p["*"] ?? ""}`} />}
        />
        <Route
          path="/mastery/:pathId/study"
          element={
            <LegacyRedirect build={(p) => `/learning/mastery/${p.pathId}/sessions`} />
          }
        />
        <Route
          path="/mastery/:pathId/study/:sessionId"
          element={
            <LegacyRedirect
              build={(p) => `/learning/mastery/${p.pathId}/sessions/${p.sessionId}`}
            />
          }
        />
        {LEGACY_SURFACES.map((surface) => (
          <Route
            key={surface}
            path={`/${surface}/*`}
            element={<LegacyRedirect build={(p) => `/learning/${surface}/${p["*"] ?? ""}`} />}
          />
        ))}

        {/* 已下线的路径 */}

        {/* 登录前独立入口 */}
        <Route path="/handoff" element={<Page component={HandoffPage} />} />

        {/* 管理后台 */}
        <Route element={<LayoutRoute layout={AdminLayout} />}>
          <Route path="/admin/users" element={<Page component={AdminUsersPage} />} />
        </Route>

        {/* 登录 / 注册 */}
        <Route element={<LayoutRoute layout={AuthLayout} />}>
          <Route path="/login" element={<Page component={LoginPage} />} />
          <Route path="/register" element={<Page component={RegisterPage} />} />
        </Route>

        {/* 设置：自持导航，独立于会话侧栏 */}
        <Route element={<LayoutRoute layout={SettingsGroupLayout} />}>
          <Route element={<LayoutRoute layout={SettingsLayout} />}>
            <Route path="/settings" element={<Page component={SettingsPage} />} />
            <Route path="/settings/:section" element={<Page component={SettingsSectionPage} />} />
          </Route>
        </Route>

        {/* 工具页域 */}
        <Route element={<LayoutRoute layout={UtilityLayout} />}>
          <Route element={<LayoutRoute layout={AgentsLayout} />}>
            <Route path="/agents" element={<Page component={AgentsPage} />} />
          </Route>
          <Route path="/avatar-preview" element={<Page component={AvatarPreviewPage} />} />
          <Route path="/knowledge-bases" element={<Page component={KnowledgeBasesPage} />} />
          <Route
            path="/knowledge-bases/:kbName"
            element={<Page component={KnowledgeBaseDetailPage} />}
          />
          <Route element={<LayoutRoute layout={MemoryLayout} />}>
            <Route path="/memory" element={<Page component={MemoryPage} />} />
            <Route path="/memory/graph" element={<Page component={MemoryGraphPage} />} />
            <Route path="/memory/l1" element={<Page component={MemoryL1Page} />} />
            <Route path="/memory/l2" element={<Page component={MemoryL2Page} />} />
            <Route path="/memory/l2/:surface" element={<Page component={MemoryL2SurfacePage} />} />
            <Route path="/memory/l3" element={<Page component={MemoryL3Page} />} />
            <Route path="/memory/l3/:slot" element={<Page component={MemoryL3SlotPage} />} />
            <Route path="/memory/resolve" element={<Page component={MemoryResolvePage} />} />
          </Route>
          <Route path="/notebooks" element={<Page component={NotebooksPage} />} />
          <Route path="/notebooks/:notebookId" element={<Page component={NotebookDetailPage} />} />
          <Route path="/personalization" element={<Page component={PersonalizationPage} />} />
          <Route path="/profile" element={<Page component={ProfilePage} />} />
          <Route path="/session-handoff" element={<Page component={SessionHandoffPage} />} />
          {/* 静态段优先于 /settings/:section */}
          <Route path="/settings/progress" element={<Page component={SettingsProgressPage} />} />
          <Route element={<LayoutRoute layout={SpaceLayout} />}>
            <Route path="/space" element={<Page component={SpacePage} />} />
            <Route path="/space/chat-history" element={<Page component={SpaceChatHistoryPage} />} />
            <Route path="/space/cli-apps" element={<Page component={SpaceCliAppsPage} />} />
            <Route path="/space/journal" element={<Page component={SpaceJournalPage} />} />
            <Route path="/space/mcp" element={<Page component={SpaceMcpPage} />} />
            <Route path="/space/personas" element={<Page component={SpacePersonasPage} />} />
            <Route path="/space/questions" element={<Page component={SpaceQuestionsPage} />} />
            <Route path="/space/skills" element={<Page component={SpaceSkillsPage} />} />
          </Route>
        </Route>

        {/* 工作台域 */}
        <Route element={<LayoutRoute layout={WorkspaceLayout} />}>
          <Route path="/calendar" element={<Page component={CalendarPage} />} />
          <Route path="/chat" element={<Page component={ChatPage} />} />
          <Route path="/chat/:sessionId" element={<Page component={ChatSessionPage} />} />
          <Route element={<LayoutRoute layout={CoWriterLayout} />}>
            <Route path="/co-writer" element={<Page component={CoWriterPage} />} />
            <Route path="/co-writer/:docId" element={<Page component={CoWriterDocPage} />} />
          </Route>
          <Route path="/kanban" element={<Page component={TaskBoardPage} />} />
          <Route element={<LayoutRoute layout={LearningLayout} />}>
            <Route path="/learning" element={<Page component={LearningPage} />} />
            <Route path="/learning/new" element={<Page component={LearningNewPage} />} />
            <Route path="/learning/practice" element={<Page component={LearningPracticePage} />} />
            <Route element={<LayoutRoute layout={ReadingLayout} />}>
              <Route path="/learning/reading" element={<Page component={LearningReadingPage} />} />
              <Route
                path="/learning/reading/:workspaceId"
                element={<Page component={LearningReadingWorkspacePage} />}
              />
              <Route
                path="/learning/reading/:workspaceId/sessions"
                element={<Page component={LearningReadingSessionsPage} />}
              />
              <Route
                path="/learning/reading/:workspaceId/sessions/:sessionId"
                element={<Page component={LearningReadingSessionPage} />}
              />
              <Route
                path="/learning/reading/folders/:folderId"
                element={<Page component={LearningReadingFolderPage} />}
              />
              <Route
                path="/learning/reading/materials"
                element={<Page component={LearningReadingMaterialsPage} />}
              />
            </Route>
            <Route path="/learning/watching" element={<Page component={LearningWatchingPage} />} />
            <Route
              path="/learning/watching/:sessionId"
              element={<Page component={LearningWatchingSessionPage} />}
            />
            <Route path="/learning/books" element={<Page component={LearningBooksPage} />} />
            <Route
              path="/learning/books/:bookId"
              element={<Page component={LearningBookDetailPage} />}
            />
            <Route
              path="/learning/books/:bookId/pages/:pageId"
              element={<Page component={LearningBookReaderPage} />}
            />
            <Route element={<LayoutRoute layout={MasteryLayout} />}>
              <Route path="/learning/mastery" element={<Page component={LearningMasteryPage} />} />
              <Route
                path="/learning/mastery/:pathId"
                element={<Page component={LearningMasteryPathPage} />}
              />
              <Route element={<LayoutRoute layout={MasteryStudyLayout} />}>
                <Route
                  path="/learning/mastery/:pathId/sessions"
                  element={<Page component={LearningMasterySessionsPage} />}
                />
                <Route
                  path="/learning/mastery/:pathId/sessions/:sessionId"
                  element={<Page component={LearningMasterySessionPage} />}
                />
              </Route>
            </Route>
          </Route>
          <Route path="/whisper" element={<Page component={WhisperPage} />} />
        </Route>

        {/* 未匹配路由 → 404 */}
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
