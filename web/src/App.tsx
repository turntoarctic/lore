/** 应用壳:状态路由(console/login/register,不引 react-router)+ console 布局(sidebar-10 block:可折叠侧栏 + inset 头部)。 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import ChatPage from "./pages/chat/ChatPage";
import KnowledgePage from "./pages/knowledge/KnowledgePage";
import LoginPage from "./pages/auth/LoginPage";
import RegisterPage from "./pages/auth/RegisterPage";
import AppSidebar from "./components/AppSidebar";
import { Separator } from "@/components/ui/separator";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { clearToken, fetchMe, getToken, logout } from "./lib/auth";
import { createWorkspace, listWorkspaces } from "./lib/workspaces";
import type { AuthUser, WorkspaceInfo } from "./contracts";

type View = "console" | "login" | "register";
type Tab = "chat" | "knowledge";

const WS_KEY = "lore-ws";

export default function App() {
  const { t } = useTranslation();
  const [view, setView] = useState<View>("login");
  const [tab, setTab] = useState<Tab>("chat");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(() => Boolean(getToken()));
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[] | null>(null);
  const [wsId, setWsId] = useState<string | null>(null);
  const [wsError, setWsError] = useState<string | null>(null);

  // 挂载时有 token 则验证;验证期间渲染 null 防登录页闪烁;失败清 token 回 login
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

  // console 就绪后拉工作区列表;恢复上次选中(lore-ws),否则默认区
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
  // 工作区未就绪:加载中渲染 null,失败给出错误提示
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

  return (
    <SidebarProvider>
      <AppSidebar
        page={tab}
        onNavigate={setTab}
        user={user}
        onLogout={() => {
          void logout();
          setUser(null);
          setView("login");
          setWorkspaces(null);
          setWsId(null);
          setWsError(null);
        }}
        workspaces={workspaces ?? []}
        activeWorkspaceId={wsId}
        onSwitch={switchWs}
        onCreate={handleCreate}
      />
      <SidebarInset>
        <header className="flex h-14 shrink-0 items-center gap-2">
          <div className="flex flex-1 items-center gap-2 px-3">
            <SidebarTrigger />
            <Separator
              orientation="vertical"
              className="mr-2 data-[orientation=vertical]:h-4"
            />
            <span className="line-clamp-1 text-sm">
              {tab === "chat" ? t("nav.chat") : t("nav.knowledge")}
            </span>
          </div>
        </header>
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-4xl px-4 py-6">
            {/* key=wsId:切换工作区时重挂载页面,消息/文档列表按区隔离 */}
            {tab === "chat" ? (
              <ChatPage key={wsId} workspaceId={wsId} />
            ) : (
              <KnowledgePage key={wsId} workspaceId={wsId} />
            )}
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
