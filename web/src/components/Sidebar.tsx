/** 侧边栏:参考官方 shadcn sidebar block 结构(品牌 / 导航区 / 用户区),w-56 固定。 */
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { AuthUser } from "../contracts";

type Page = "chat" | "knowledge";

interface Props {
  page: Page;
  onNavigate: (page: Page) => void;
  user: AuthUser;
  onLogout: () => void;
}

const NAV: { key: Page; labelKey: string }[] = [
  { key: "chat", labelKey: "nav.chat" },
  { key: "knowledge", labelKey: "nav.knowledge" },
];

export default function Sidebar({ page, onNavigate, user, onLogout }: Props) {
  const { t, i18n } = useTranslation();

  const toggleLang = () => {
    const next = i18n.language === "zh-CN" ? "en" : "zh-CN";
    void i18n.changeLanguage(next);
    localStorage.setItem("lore-lang", next);
  };

  return (
    <aside className="flex h-screen w-56 flex-none flex-col border-r border-gray-800 bg-gray-900">
      <div className="px-4 py-4 text-lg font-semibold tracking-wide">Lore</div>
      <nav className="flex flex-col gap-1 px-2">
        {NAV.map((item) => (
          <button
            key={item.key}
            onClick={() => onNavigate(item.key)}
            className={`rounded-lg px-3 py-1.5 text-left text-sm transition-colors ${
              page === item.key
                ? "bg-gray-800 text-white"
                : "text-gray-400 hover:bg-gray-800/60 hover:text-gray-200"
            }`}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-2 border-t border-gray-800 px-4 py-4 text-sm">
        <div className="truncate text-gray-300">{user.username}</div>
        <div className="flex items-center">
          <Button
            variant="ghost"
            size="sm"
            onClick={onLogout}
            className="text-gray-400 hover:text-gray-200"
          >
            {t("auth.logout")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleLang}
            className="ml-auto text-gray-400 hover:text-gray-200"
          >
            {i18n.language === "zh-CN" ? "EN" : "中文"}
          </Button>
        </div>
      </div>
    </aside>
  );
}
