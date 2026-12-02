import { useState } from "react";
import ChatPage from "./features/chat/ChatPage";
import KnowledgePage from "./features/knowledge/KnowledgePage";

type Tab = "chat" | "knowledge";

const TABS: { key: Tab; label: string }[] = [
  { key: "chat", label: "聊天" },
  { key: "knowledge", label: "知识库" },
];

export default function App() {
  const [tab, setTab] = useState<Tab>("chat");

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100">
      <header className="border-b border-gray-800 bg-gray-900">
        <div className="mx-auto flex max-w-4xl items-center gap-6 px-4 py-3">
          <span className="text-lg font-semibold tracking-wide">Lore</span>
          <nav className="flex gap-1">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${
                  tab === t.key
                    ? "bg-gray-800 text-white"
                    : "text-gray-400 hover:bg-gray-800/60 hover:text-gray-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6">
        {tab === "chat" ? <ChatPage /> : <KnowledgePage />}
      </main>
    </div>
  );
}
