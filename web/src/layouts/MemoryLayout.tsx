// 空壳布局——每个 memory 页面自带内边距与滚动行为。
// 枢纽页使用 `overflow-y-auto` 加最大宽度容器；L2/L3 工作台页面使用
// 全高 flex 列，每个窗格（预览 / LLM 工作区）内部各自滚动，
// 因此外层页面永远不会撑高。
export default function MemoryLayout({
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
