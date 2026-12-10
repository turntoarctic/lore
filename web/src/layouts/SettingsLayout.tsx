import SettingsMain from "@/widgets/settings/SettingsMain";
import {
  ModelCatalogProvider,
  SettingsDraftProvider,
  SettingsProvider,
  UiSettingsProvider,
} from "@/modules/settings/store";
import { SettingsAccessProvider } from "@/modules/settings/navigation/SettingsAccessProvider";
import { SettingsTourOverlay } from "@/widgets/settings/SettingsTourOverlay";

export default function SettingsLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <SettingsProvider>
      <SettingsAccessProvider>
        <UiSettingsProvider>
          <ModelCatalogProvider>
            <SettingsDraftProvider>
              <SettingsMain>{children}</SettingsMain>
              {/* 在布局层只挂载一次，使跨路由的引导之旅
                  在枢纽页与其子页面之间导航时保持存活。 */}
              <SettingsTourOverlay />
            </SettingsDraftProvider>
          </ModelCatalogProvider>
        </UiSettingsProvider>
      </SettingsAccessProvider>
    </SettingsProvider>
  );
}
