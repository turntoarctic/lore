/** 侧边栏:官方 shadcn sidebar-10 block 布局适配(品牌 + 工作区切换 / 导航 / 用户区,可折叠)。 */
import { Database, Languages, LogOut, MessageSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import WorkspaceSwitcher from "./WorkspaceSwitcher";
import type { AuthUser, WorkspaceInfo } from "../contracts";

type Page = "chat" | "knowledge";
type NavLabelKey = "nav.chat" | "nav.knowledge";

interface Props {
  page: Page;
  onNavigate: (page: Page) => void;
  user: AuthUser;
  onLogout: () => void;
  workspaces: WorkspaceInfo[];
  activeWorkspaceId: string;
  onSwitch: (id: string) => void;
  onCreate: (name: string) => Promise<void>;
}

export default function AppSidebar({
  page,
  onNavigate,
  user,
  onLogout,
  workspaces,
  activeWorkspaceId,
  onSwitch,
  onCreate,
}: Props) {
  const { t, i18n } = useTranslation();

  const toggleLang = () => {
    const next = i18n.language === "zh-CN" ? "en" : "zh-CN";
    void i18n.changeLanguage(next);
    localStorage.setItem("lore-lang", next);
  };

  const items: { key: Page; labelKey: NavLabelKey; icon: typeof MessageSquare }[] = [
    { key: "chat", labelKey: "nav.chat", icon: MessageSquare },
    { key: "knowledge", labelKey: "nav.knowledge", icon: Database },
  ];

  return (
    <Sidebar className="border-r-0">
      <SidebarHeader>
        <div className="px-2 py-1 text-lg font-semibold tracking-wide">Lore</div>
        <WorkspaceSwitcher
          workspaces={workspaces}
          activeWorkspaceId={activeWorkspaceId}
          onSwitch={onSwitch}
          onCreate={onCreate}
        />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((item) => (
                <SidebarMenuItem key={item.key}>
                  <SidebarMenuButton
                    isActive={page === item.key}
                    onClick={() => onNavigate(item.key)}
                  >
                    <item.icon />
                    <span>{t(item.labelKey)}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <div className="px-2 py-1 text-sm text-muted-foreground">{user.username}</div>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={onLogout}>
              <LogOut />
              <span>{t("auth.logout")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={toggleLang}>
              <Languages />
              <span>{i18n.language === "zh-CN" ? "EN" : "中文"}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
