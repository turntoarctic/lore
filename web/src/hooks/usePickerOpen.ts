import { useEffect, useState } from "react";

/**
 * 跟踪 ``PickerShell`` 在全屏选择器或模态框存在期间放到 ``<body>`` 上的
 * ``data-picker-open`` 标记。
 *
 * CSS 驱动的环境动画通过该属性自我冻结（globals.css 中的
 * ``animation-play-state: paused``），因为它们的重绘会被遮罩的
 * ``backdrop-filter`` 重新采样，读起来像是背后持续的微光。
 * 画布由自己的 rAF 循环绘制，任何样式表都管不到——
 * 因此基于画布的指示器必须读取该标记并自行暂停。
 */
export function usePickerOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const read = () => setOpen(document.body.hasAttribute("data-picker-open"));
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["data-picker-open"],
    });
    return () => observer.disconnect();
  }, []);

  return open;
}
