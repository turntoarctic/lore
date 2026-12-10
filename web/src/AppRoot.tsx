import { BrowserRouter } from "react-router-dom";

import "@/styles/globals.css";
import "@/modules/ui-layout/classic/classic.css";
import "@/modules/ui-layout/modern/modern.css";

import { AppShellProvider } from "@/providers/AppShellContext";
import ToastViewport from "@/widgets/common/ToastViewport";
import MotionProvider from "@/widgets/common/MotionProvider";
import SettingsReturnTracker from "@/widgets/settings/SettingsReturnTracker";
import { WorkspaceNavigation } from "@/widgets/workspaces/WorkspaceNavigation";
import { I18nClientBridge } from "@/i18n/I18nClientBridge";

import { AppRoutes } from "@/router/AppRoutes";

/**
 * 应用根组件：
 * - 全局样式（globals / 两套 UI 布局主题）在此挂载；
 * - Router 包在最外层：全局组件（SettingsReturnTracker、WorkspaceNavigation
 *   等）也会经路由桥接层读取路径状态；
 * - 主题与 UI 布局的首帧预置脚本位于 index.html（避免闪烁）。
 */
export default function AppRoot() {
  return (
    <BrowserRouter>
      <AppShellProvider>
        <SettingsReturnTracker />
        <WorkspaceNavigation />
        <MotionProvider>
          <I18nClientBridge>
            <AppRoutes />
          </I18nClientBridge>
        </MotionProvider>
        <ToastViewport />
      </AppShellProvider>
    </BrowserRouter>
  );
}
