import { CapabilityAccessProvider } from "@/widgets/access/CapabilityAccessContext";
import CapabilityGate from "@/widgets/access/CapabilityGate";

/** 设置拥有自己的导航，独立于会话侧栏。 */
export default function SettingsGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <CapabilityAccessProvider>
      <CapabilityGate>{children}</CapabilityGate>
    </CapabilityAccessProvider>
  );
}
