/** Feature page standard (Lore's own module, layout modeled on the
 *  reference app): centered 1180px container with 24/36px gutters and
 *  28/36px vertical padding; 27px page title (hidden page icon), 12.5px
 *  description, 13.5px section titles; grids share container breakpoints
 *  (520/800/1040px) with a 12px gap; header actions and meta portal into
 *  the page bar. Use FeaturePage once per scrolling page. */
import type { ComponentPropsWithRef, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { PageBarSlot } from "./page-chrome";

export function PageContainer({
  children,
  className = "",
  spacing = "page",
  maxWidth = "max-w-[1180px]",
  gutter = "px-6 md:px-9",
  ...props
}: ComponentPropsWithRef<"div"> & {
  spacing?: "page" | "toolbar" | "none";
  maxWidth?: string;
  gutter?: string;
}) {
  return (
    <div
      {...props}
      data-page-container
      className={`ly-page-container mx-auto w-full min-w-0 ${maxWidth} ${gutter} ${
        spacing === "page" ? "py-7 lg:py-9" : spacing === "toolbar" ? "py-3" : ""
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function FeaturePage({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      data-feature-page
      className={"h-full min-h-0 w-full min-w-0 overflow-y-auto bg-background text-foreground [scrollbar-gutter:stable] " + className}
    >
      <PageContainer>{children}</PageContainer>
    </section>
  );
}

export const PAGE_TITLE_CLASS = "ly-page-title min-w-0 break-words font-semibold leading-normal tracking-[-0.02em] text-foreground";
export const PAGE_DESCRIPTION_CLASS = "mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-muted-foreground";
export const PAGE_SECTION_TITLE_CLASS = "text-[13.5px] font-semibold text-foreground";
const PAGE_ACTIONS_CLASS = "flex max-w-full shrink-0 flex-wrap items-center gap-2 [&>div]:max-w-full [&>div]:flex-wrap";

/** No divider; the page icon renders only where a layout shows it.
 *  Level 1 = the page's single h1; its meta/actions portal into the bar.
 *  Section pages keep their own title under level 2. */
export function PageHeader({
  title,
  description,
  action,
  meta,
  level = 1,
  icon: Icon,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  meta?: ReactNode;
  level?: 1 | 2;
  icon?: LucideIcon;
}) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <header data-page-header data-level={level} className="ly-page-header mb-6 flex min-w-0 flex-col gap-4">
      <div className="min-w-0">
        {Icon && level === 1 && (
          <span aria-hidden className="ly-page-icon">
            <Icon size={28} strokeWidth={1.5} />
          </span>
        )}
        <div className="flex flex-wrap items-center gap-2.5">
          <Heading className={level === 1 ? PAGE_TITLE_CLASS : PAGE_SECTION_TITLE_CLASS}>
            {title}
          </Heading>
          {meta && (level === 1 ? <PageBarSlot name="meta">{meta}</PageBarSlot> : meta)}
        </div>
        {description && <p className={PAGE_DESCRIPTION_CLASS}>{description}</p>}
      </div>
      {action &&
        (level === 1 ? (
          <PageBarSlot name="actions" className={PAGE_ACTIONS_CLASS}>
            {action}
          </PageBarSlot>
        ) : (
          <div data-page-actions className={PAGE_ACTIONS_CLASS}>
            {action}
          </div>
        ))}
    </header>
  );
}

export function pageActionClass(variant: "primary" | "secondary" = "primary") {
  return (
    "ly-page-action inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-[12.5px] font-medium leading-[18px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 " +
    (variant === "primary"
      ? "bg-primary text-primary-foreground hover:opacity-90"
      : "border border-border text-foreground hover:bg-muted")
  );
}

/** Column limits describe content; container breakpoints (520/800/1040)
 *  control every grid. Works on divs and semantic lists alike. */
export function pageGridClass(columns: 2 | 3 | "board" = 2) {
  return "ly-page-grid ly-page-grid-" + columns;
}