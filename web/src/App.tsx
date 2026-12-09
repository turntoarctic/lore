/** 应用壳:状态路由(console/login/register,不引 react-router)。
 *  布局为 Lore 自有壳层(布局模式移植自 DeepTutor):AppShell 双栏/抽屉、
 *  分类 tab 侧栏、九个顶级视图(聊天/日历/看板/笔记本/学习/资料/知识库/
 *  伙伴/个性化)。配色沿用 Lore 主题。 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import ChatPage from "./pages/chat/ChatPage";
import KnowledgePage from "./pages/knowledge/KnowledgePage";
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
import type { AppView } from "./lib/views";
import type { AuthUser, WorkspaceInfo } from "./contracts";

type View = "console" | "login" | "register";

const WS_KEY = "lore-ws";

export default function App() {
  const { t } = useTranslation();
  const [view, setView] = useState<View>("login");
  const [page, setPage] = useState<AppView>("chat");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(() => Boolean(getToken()));
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[] | null>(null);
  const [wsId, setWsId] = useState<string | null>(null);
  const [wsError, setWsError] = useState<string | null>(null);

  // 挂载时有 token 则验证;失败清 token 回 login
  useEffect(() => {
    if (!getToken()) return;
    fetchMe()
      .then((u) => {
        setUser(u);
        setView("console");
      })
      .catch(() => {
        clearToken();
        setView("login");
      })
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

  if (checking) return null;
  if (view === "login") {
    return (
      <LoginPage
        onLogin={(u) => {
          setUser(u);
          setView("console");
        }}
        onSwitchRegister={() => setView("register")}
      />
    );
  }
  if (view === "register") {
    return <RegisterPage onSwitchLogin={() => setView("login")} />;
  }
  if (!user) return null;
  if (!wsId) {
    return wsError ? (
      <div
        role="alert"
        className="m-6 rounded-lg border border-destructive px-3 py-2 text-sm text-destructive"
      >
        {wsError}
      </div>
    ) : null;
  }

  const PAGE_LABEL: Record<AppView, string> = {
    chat: t("nav.chat"),
    calendar: t("nav.calendar"),
    kanban: t("nav.kanban"),
    notebook: t("nav.notebook"),
    learning: t("nav.learning"),
    resources: t("nav.resources"),
    knowledge: t("nav.knowledge"),
    notes: t("resources.notes"),
    "study-log": t("resources.journal"),
    practice: t("resources.question_bank"),
    personalization: t("nav.personalization"),
  };

  const renderPage = () => {
    switch (page) {
      case "chat":
        return <ChatPage key={wsId} workspaceId={wsId} />;
      case "calendar":
        return <CalendarPage key={wsId} workspaceId={wsId} />;
      case "kanban":
        return <TaskBoardPage key={wsId} workspaceId={wsId} />;
      case "notebook":
        return <NotebookPage />;
      case "learning":
        return <LearningPage />;
      case "resources":
        return <ResourcesPage workspaceId={wsId} onNavigate={setPage} />;
      case "knowledge":
        return <KnowledgePage key={wsId} workspaceId={wsId} />;
      case "notes":
        return <NotesPage />;
      case "study-log":
        return <StudyLogPage />;
      case "practice":
        return <PracticePage />;
      case "personalization":
        return <PersonalizationPage />;
    }
  };

  return (
    <ChatRuntimeProvider workspaceId={wsId}>
      <AppShell
        sidebar={
          <AppSidebar
            view={page}
            onNavigate={setPage}
            workspaceId={wsId}
            workspaces={workspaces ?? []}
            activeWorkspaceId={wsId}
            onSwitchWorkspace={switchWs}
            onCreateWorkspace={handleCreate}
            user={user}
            onLogout={() => {
              void logout();
              setUser(null);
              setView("login");
              setWorkspaces(null);
              setWsId(null);
              setWsError(null);
            }}
            onNewChat={() => setPage("chat")}
          />
        }
        pageBar={<PageBar featureLabel={PAGE_LABEL[page]} />}
      >
        <main className="h-full min-h-0">{renderPage()}</main>
      </AppShell>
    </ChatRuntimeProvider>
  );
}