import { useState } from "react";
import { useTranslation } from "react-i18next";
import ChatPage from "./pages/chat/ChatPage";
import KnowledgePage from "./pages/knowledge/KnowledgePage";

type Tab = "chat" | "knowledge";

const TABS: { key: Tab; labelKey: string }[] = [
  { key: "chat", labelKey: "app.tabs.chat" },
  { key: "knowledge", labelKey: "app.tabs.knowledge" },
];

export default function App() {
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useState<Tab>("chat");

  const toggleLang = () => {
    const next = i18n.language === "zh-CN" ? "en" : "zh-CN";
    void i18n.changeLanguage(next);
    localStorage.setItem("lore-lang", next);
  };

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100">
      <header className="border-b border-gray-800 bg-gray-900">
        <div className="mx-auto flex max-w-4xl items-center gap-6 px-4 py-3">
          <span className="text-lg font-semibold tracking-wide">Lore</span>
          <nav className="flex gap-1">
            {TABS.map((item) => (
              <button
                key={item.key}
                onClick={() => setTab(item.key)}
                className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${
                  tab === item.key
                    ? "bg-gray-800 text-white"
                    : "text-gray-400 hover:bg-gray-800/60 hover:text-gray-200"
                }`}
              >
                {t(item.labelKey)}
              </button>
            ))}
          </nav>
          <button
            onClick={toggleLang}
            className="ml-auto rounded-lg px-3 py-1.5 text-sm text-gray-400 transition-colors hover:bg-gray-800/60 hover:text-gray-200"
          >
            {i18n.language === "zh-CN" ? "EN" : "中文"}
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6">
        {tab === "chat" ? <ChatPage /> : <KnowledgePage />}
      </main>
    </div>
  );
}
