/** 动效预设由画廊和未来的 registry 消费者共享。 */
export const motionTokens = {
  /** 界面动效保持在 300ms 以内；退出比进入更快。`considered` 用于少数较大的展开。 */
  duration: { instant: 0.1, fast: 0.15, exit: 0.14, standard: 0.2, considered: 0.36 },
  ease: {
    enter: [0.16, 1, 0.3, 1],
    exit: [0.7, 0, 0.84, 0],
    standard: [0.22, 1, 0.36, 1],
    /** 用于已在屏幕上移动的元素。 */
    inOut: [0.65, 0, 0.35, 1],
  },
  spring: {
    responsive: { type: "spring", stiffness: 520, damping: 44 },
    gentle: { type: "spring", stiffness: 340, damping: 34 },
    /** 按压、开关、滑块和小指示器。快速稳定且从不过冲，因此不会抖动。 */
    snappy: { type: "spring", visualDuration: 0.2, bounce: 0 },
    /** 面板、高度变化与布局位移。临界阻尼，从不过冲。 */
    smooth: { type: "spring", visualDuration: 0.3, bounce: 0 },
    /** 形状变形、共享布局高亮，以及随新内容变化的宽度。无回弹：尺寸与位置稳定落地，不过冲。 */
    morph: { type: "spring", visualDuration: 0.3, bounce: 0 },
  },
  /** 交错步进，单位为秒。总交错时长保持在约 0.4s 以内。 */
  stagger: { char: 0.016, word: 0.04, line: 0.08, item: 0.035 },
  /** 文本与内容交叉淡入淡出用的模糊半径，单位为 px。模糊保持小而短。 */
  blur: { subtle: 2, soft: 4, text: 8 },
} as const;
