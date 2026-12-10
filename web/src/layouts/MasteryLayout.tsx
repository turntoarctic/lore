import '@/widgets/space/learning/mastery-theme.css'

/** 仅作主题作用域；学习运行时从工作区继承。 */
export default function MasteryLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="flex h-full min-h-0 flex-col bg-[var(--background)]">{children}</div>
}
