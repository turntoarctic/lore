import { PageCustomizationProvider } from "@/providers/PageCustomizationContext";
import CalendarRuntime from "@/modules/calendar/components/CalendarRuntime";
import TaskBoardRuntime from "@/widgets/tasks/TaskBoardRuntime";
import WorkspaceSidebar from "@/widgets/sidebar/WorkspaceSidebar";
import AppShell from "@/widgets/layout/AppShell";
import { LayoutPageBar } from "@/modules/ui-layout/slots";
import { CapabilityAccessProvider } from "@/widgets/access/CapabilityAccessContext";
import CapabilityGate from "@/widgets/access/CapabilityGate";
import { ChatRuntimeProvider } from "@/modules/chat";
import { ReadingProvider } from "@/providers/ReadingContext";
import { Suspense } from "react";
import { WorkspaceRuntimeBoundary } from "@/widgets/workspaces/WorkspaceRuntimeBoundary";

export default function WorkspaceLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <CapabilityAccessProvider>
      <PageCustomizationProvider>
      <Suspense>
        <WorkspaceRuntimeBoundary>
          <CalendarRuntime>
          {/* 位于边界之内：每个工作区有自己的看板。 */}
          <TaskBoardRuntime>
            <ChatRuntimeProvider>
              {/* 刻意放在页面之上：发送第一条消息会让
            /chat → /chat/<id>，页面随之重挂载。当前打开的
            文档绝不能随之消失。 */}
              <ReadingProvider>
                  <AppShell sidebar={<WorkspaceSidebar />} pageBar={<LayoutPageBar />}>
                    <CapabilityGate>{children}</CapabilityGate>
                  </AppShell>
              </ReadingProvider>
            </ChatRuntimeProvider>
          </TaskBoardRuntime>
        </CalendarRuntime>
        </WorkspaceRuntimeBoundary>
      </Suspense>
    </PageCustomizationProvider>
    </CapabilityAccessProvider>
  );
}
