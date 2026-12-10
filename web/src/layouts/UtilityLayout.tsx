import CalendarRuntime from "@/modules/calendar/components/CalendarRuntime";
import UtilitySidebar from "@/widgets/sidebar/UtilitySidebar";
import AppShell from "@/widgets/layout/AppShell";
import { LayoutPageBar } from "@/modules/ui-layout/slots";
import { CapabilityAccessProvider } from "@/widgets/access/CapabilityAccessContext";
import CapabilityGate from "@/widgets/access/CapabilityGate";
import { WorkspaceRuntimeBoundary } from "@/widgets/workspaces/WorkspaceRuntimeBoundary";
import { Suspense } from "react";

export default function UtilityLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <CapabilityAccessProvider>
      {/* 工具页也读取工作区自己的 store；切换工作区会重挂载它们。 */}
      <Suspense>
        <WorkspaceRuntimeBoundary>
          <CalendarRuntime>
          <AppShell sidebar={<UtilitySidebar />} pageBar={<LayoutPageBar />}>
            <CapabilityGate>{children}</CapabilityGate>
          </AppShell>
        </CalendarRuntime>
        </WorkspaceRuntimeBoundary>
      </Suspense>
    </CapabilityAccessProvider>
  );
}
