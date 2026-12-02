/** 应用壳:状态路由(console/login/register,不引 react-router)+ console 布局(侧边栏 + 主区)。 */
import { useEffect, useState } from "react";
import ChatPage from "./pages/chat/ChatPage";
import KnowledgePage from "./pages/knowledge/KnowledgePage";
import LoginPage from "./pages/auth/LoginPage";
import RegisterPage from "./pages/auth/RegisterPage";
import Sidebar from "./components/Sidebar";
import { clearToken, fetchMe, getToken, logout } from "./lib/auth";
import type { AuthUser } from "./contracts";

type View = "console" | "login" | "register";
type Tab = "chat" | "knowledge";

export default function App() {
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
    <div className="flex h-screen bg-background text-foreground">
      <Sidebar
        page={tab}
        onNavigate={setTab}
        user={user}
        onLogout={() => {
          void logout();
          setUser(null);
          setView("login");
        }}
      />
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-4 py-6">
          {tab === "chat" ? <ChatPage /> : <KnowledgePage />}
        </div>
      </main>
    </div>
  ) : null;
}
