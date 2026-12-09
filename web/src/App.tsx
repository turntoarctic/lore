/** 应用壳:react-router 路由(URL 即视图,支持深链/前进后退;/login、/register
 *  与各功能页;工作区切换仍走 localStorage,不进 URL)。
 *  布局为 Lore 自有壳层(布局模式移植自 DeepTutor):AppShell 双栏/抽屉、
 *  分类 tab 侧栏。配色沿用 Lore 主题。 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import ChatPage from "./pages/chat/ChatPage";
import KnowledgePage from "./pages/knowledge/KnowledgePage";
import ChatHistoryPage from "./pages/chat-history/ChatHistoryPage";
import LearningPage from "./pages/learning/LearningPage";
import ResourcesPage from "./pages/resources/ResourcesPage";
import CalendarPage from "./pages/calendar/CalendarPage";
import TaskBoardPage from "./pages/kanban/TaskBoardPage";
import NotebookPage from "./pages/notebook/NotebookPage";
import NotesPage from "./pages/notes/NotesPage";
import StudyLogPage from "./pages/study-log/StudyLogPage";
import PracticePage from "./pages/practice/PracticePage";
import PersonalizationPage from "./pages/personalization/PersonalizationPage";
import LoginPage from "./pages/auth/LoginPage";
import RegisterPage from "./pages/auth/RegisterPage";
import AppShell from "./components/layout/app-shell";
import { PageBar } from "./components/layout/page-bar";
import AppSidebar from "./components/sidebar/app-sidebar";
import { ChatRuntimeProvider } from "./context/chat-runtime";
import { clearToken, fetchMe, getToken, logout } from "./lib/auth";
import { createWorkspace, listWorkspaces } from "./lib/workspaces";
import { PATH_OF, type AppView } from "./lib/views";
import type { AuthUser, WorkspaceInfo } from "./contracts";

const WS_KEY = "lore-ws";

function viewFromPathname(pathname: string): AppView {
  const seg = pathname.replace(/^\/+/, "");
  return seg && Object.prototype.hasOwnProperty.call(PATH_OF, seg)
    ? (seg as AppView)
    : "chat";
}

interface ConsoleProps {
  user: AuthUser;
  wsId: string;
  workspaces: WorkspaceInfo[];
  onSwitchWorkspace: (id: string) => void;
  onCreateWorkspace: (name: string) => Promise<WorkspaceInfo>;
  onLogout: () => void;
}

/** 登录后的控制台:URL → 视图;侧栏/页面导航走 navigate */
function Console({
  user,
  wsId,
  workspaces,
  onSwitchWorkspace,
  onCreateWorkspace,
  onLogout,
}: ConsoleProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const page = viewFromPathname(location.pathname);
  // 同路径不重复 push,否则历史栈堆积相同条目,Back 按了没反应
  const onNavigate = (view: AppView) => {
    if (location.pathname !== PATH_OF[view]) navigate(PATH_OF[view]);
  };

  const PAGE_LABEL: Record<AppView, string> = {
    chat: t("nav.chat"),
    calendar: t("nav.calendar"),
    kanban: t("nav.kanban"),
    notebook: t("nav.notebook"),
    learning: t("nav.learning"),
    resources: t("nav.resources"),
    knowledge: t("nav.knowledge"),
    "chat-history": t("resources.chat_history"),
    notes: t("resources.notes"),
    "study-log": t("resources.journal"),
    practice: t("resources.question_bank"),
    personalization: t("nav.personalization"),
  };

  return (
    <AppShell
      sidebar={
        <AppSidebar
          view={page}
          onNavigate={onNavigate}
          workspaceId={wsId}
          workspaces={workspaces ?? []}
          activeWorkspaceId={wsId}
          onSwitchWorkspace={onSwitchWorkspace}
          onCreateWorkspace={onCreateWorkspace}
          user={user}
          onLogout={onLogout}
        />
      }
      pageBar={<PageBar featureLabel={PAGE_LABEL[page]} />}
    >
      <main className="h-full min-h-0">
        <Outlet />
      </main>
    </AppShell>
  );
}

/** 登录后各视图的路由表;wsId 就绪(string)才生成 */
function pageRoutes(wsId: string) {
  return (
    <>
      <Route
        path={PATH_OF.chat}
        element={<ChatPage key={wsId} workspaceId={wsId} />}
      />
      <Route
        path={PATH_OF.calendar}
        element={<CalendarPage key={wsId} workspaceId={wsId} />}
      />
      <Route
        path={PATH_OF.kanban}
        element={<TaskBoardPage key={wsId} workspaceId={wsId} />}
      />
      <Route
        path={PATH_OF.notebook}
        element={<NotebookPage key={wsId} workspaceId={wsId} />}
      />
      <Route path={PATH_OF.learning} element={<LearningPage />} />
      <Route
        path={PATH_OF.resources}
        element={<ResourcesPage key={wsId} workspaceId={wsId} />}
      />
      <Route
        path={PATH_OF.knowledge}
        element={<KnowledgePage key={wsId} workspaceId={wsId} />}
      />
      <Route
        path={PATH_OF["chat-history"]}
        element={<ChatHistoryPage key={wsId} workspaceId={wsId} />}
      />
      <Route path={PATH_OF.notes} element={<NotesPage />} />
      <Route path={PATH_OF["study-log"]} element={<StudyLogPage />} />
      <Route path={PATH_OF.practice} element={<PracticePage key={wsId} />} />
      <Route path={PATH_OF.personalization} element={<PersonalizationPage />} />
      <Route path="*" element={<Navigate to={PATH_OF.chat} replace />} />
    </>
  );
}

function LoginRoute({ onLogin }: { onLogin: (u: AuthUser) => void }) {
  const navigate = useNavigate();
  return (
    <LoginPage
      onLogin={(u) => {
        onLogin(u);
        navigate(PATH_OF.chat, { replace: true });
      }}
      onSwitchRegister={() => navigate("/register")}
    />
  );
}

function RegisterRoute() {
  const navigate = useNavigate();
  return <RegisterPage onSwitchLogin={() => navigate("/login")} />;
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(() => Boolean(getToken()));
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[] | null>(null);
  const [wsId, setWsId] = useState<string | null>(null);
  const [wsError, setWsError] = useState<string | null>(null);

  // 挂载时有 token 则验证;失败清 token 回 login
  useEffect(() => {
    if (!getToken()) return;
    fetchMe()
      .then(setUser)
      .catch(() => clearToken())
      .finally(() => setChecking(false));
  }, []);

  // console 就绪后拉工作区列表;恢复上次选中,否则默认区
  useEffect(() => {
    if (!user) return;
    listWorkspaces()
      .then((items) => {
        setWorkspaces(items);
        const stored = localStorage.getItem(WS_KEY);
        const picked =
          (stored && items.find((w) => w.id === stored)) ||
          items.find((w) => w.is_default) ||
          items[0];
        if (picked) {
          setWsId(picked.id);
          localStorage.setItem(WS_KEY, picked.id);
        }
      })
      .catch((e) => setWsError(e instanceof Error ? e.message : String(e)));
  }, [user]);

  const switchWs = (id: string) => {
    setWsId(id);
    localStorage.setItem(WS_KEY, id);
  };

  const handleCreate = async (name: string) => {
    const ws = await createWorkspace(name);
    setWorkspaces((prev) => [...(prev ?? []), ws]);
    switchWs(ws.id);
    return ws;
  };

  const handleLogin = (u: AuthUser) => {
    setUser(u);
    setWorkspaces(null);
    setWsId(null);
    setWsError(null);
  };

  if (checking) return null;

  return (
    <ChatRuntimeProvider workspaceId={wsId}>
      <BrowserRouter>
        <Routes>
          <Route
            path="/login"
            element={
              user ? (
                <Navigate to={PATH_OF.chat} replace />
              ) : (
                <LoginRoute onLogin={handleLogin} />
              )
            }
          />
          <Route
            path="/register"
            element={
              user ? <Navigate to={PATH_OF.chat} replace /> : <RegisterRoute />
            }
          />
          {/* 登录后页面:一视图一路由;未登录回 /login,已登录但工作区未就绪给提示 */}
          {user && wsId ? (
            <Route
              element={
                <Console
                  user={user}
                  wsId={wsId}
                  workspaces={workspaces ?? []}
                  onSwitchWorkspace={switchWs}
                  onCreateWorkspace={handleCreate}
                  onLogout={() => {
                    void logout();
                    setUser(null);
                    setWorkspaces(null);
                    setWsId(null);
                    setWsError(null);
                  }}
                />
              }
            >
              {pageRoutes(wsId)}
            </Route>
          ) : user ? (
            <Route
              path="*"
              element={
                wsError ? (
                  <div
                    role="alert"
                    className="m-6 rounded-lg border border-destructive px-3 py-2 text-sm text-destructive"
                  >
                    {wsError}
                  </div>
                ) : null
              }
            />
          ) : (
            <Route path="*" element={<Navigate to="/login" replace />} />
          )}
        </Routes>
      </BrowserRouter>
    </ChatRuntimeProvider>
  );
}
