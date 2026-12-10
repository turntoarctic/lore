// 空壳布局——页面自带内边距与滚动（带最大宽度容器的可滚动枢纽），
// 与其他顶层控制台（memory）保持一致。
export default function AgentsLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <main className="flex h-full min-h-0 flex-col bg-[var(--background)]">
      {children}
    </main>
  );
}
