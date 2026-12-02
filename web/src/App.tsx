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
import type { AuthUser } from "./contracts";

type View = "console" | "login" | "register";
type Tab = "chat" | "knowledge";

export default function App() {
  const { t } = useTranslation();
  const [view, setView] = useState<View>("login");
  const [tab, setTab] = useState<Tab>("chat");
  const [user, setUser] = useState<AuthUser | null>(null);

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
      });
  }, []);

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

  return user ? (
    <SidebarProvider>
      <AppSidebar
        page={tab}
        onNavigate={setTab}
        user={user}
        onLogout={() => {
          void logout();
          setUser(null);
          setView("login");
        }}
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
            {tab === "chat" ? <ChatPage /> : <KnowledgePage />}
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  ) : null;
}
