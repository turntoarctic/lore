import lazyComponent from "@/router/lazy-component";
import { PageBar } from "@/widgets/sidebar/PageBar";
import { SidebarShell } from "@/widgets/sidebar/SidebarShell";
import type { UiLayoutSlots } from "../types";

/** The dt-exp redesign. Its components live where they always have. */
export const modernSlots: UiLayoutSlots = {
  SidebarShell,
  PageBar,
  LearningHome: lazyComponent(() =>
    import("@/widgets/learning/LearningDashboard").then((module) => module.LearningDashboard),
  ),
};
