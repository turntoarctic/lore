import { useEffect, useRef, useState } from "react";

interface SmoothStreamOptions {
  /**
   * 每个 rAF 帧揭示的可见字符数上限。
   * 揭示速度会根据当前积压量自适应，因此长时间停顿后突然到达的 2KB
   * 数据块不会花 30 秒才打完：每帧揭示 max(MIN_CHARS_PER_FRAME,
   * backlog / catchUpDivisor)，上限为 ``maxCharsPerFrame``。
   */
  maxCharsPerFrame?: number;
  /** 每帧最少揭示的字符数，保证光标始终前进。 */
  minCharsPerFrame?: number;
  /** 越大表示相对积压量揭示越慢。约 5 体验自然。 */
  catchUpDivisor?: number;
  /**
   * 两次揭示之间强制间隔的每毫秒字符数。
   *
   * 每次揭示都会使消费方重新渲染，而 markdown 消费方会重新解析*整个*
   * 文档——因此一轮的成本是（揭示次数 × 长度）。如果每帧都揭示，
   * 长回答的成本就会随自身长度呈二次增长，这正是"一开始流式很流畅，
   * 运行越久越卡顿"的确切成因。
   *
   * 该上限无法用字符数表达：一次只发三个字符的模型决定了节奏，
   * 也没有可在其之前揭示的文本。所以间隔以时间计。按此默认值，
   * 1KB 的回复仍在每帧揭示，5KB 的降到 20fps，12KB 的降到上限——
   * 这些看起来都仍是连续到达的文本，因为眼睛跟随的是词语的出现，
   * 而非运动。
   */
  revealGapCharsPerMs?: number;
  /** 无论消息多长，速率上限所施加的最大间隔。 */
  maxRevealGapMs?: number;
  /**
   * 为 ``false`` 时，该 hook 是直通的：平滑器被禁用，
   * ``displayContent`` 始终等于 ``content``。调用方可因此对流式与空闲消息
   * 保留同一条渲染路径。
   */
  enabled?: boolean;
}

/**
 * 下一次揭示前进的字符数。
 *
 * 该函数为纯函数且被导出，因为节奏控制就是这个 hook 的全部行为，
 * 也是值得在没有渲染器的情况下固定下来的部分。
 */
export function revealStep(
  current: number,
  target: number,
  {
    maxCharsPerFrame = 120,
    minCharsPerFrame = 2,
    catchUpDivisor = 5,
  }: SmoothStreamOptions = {},
): number {
  const backlog = target - current;
  if (backlog <= 0) return 0;
  return Math.min(
    maxCharsPerFrame,
    Math.max(minCharsPerFrame, Math.ceil(backlog / catchUpDivisor)),
  );
}

/**
 * 对这一长度的消息，两次揭示之间允许的最短时间。
 *
 * 对短到重新解析没有成本的内容为零；随长度上升，使每秒的工作量保持平稳，
 * 而不是随回答增长。参见 ``revealGapCharsPerMs``。
 */
export function revealGapMs(
  length: number,
  { revealGapCharsPerMs = 100, maxRevealGapMs = 120 }: SmoothStreamOptions = {},
): number {
  const gap = Math.floor(length / revealGapCharsPerMs);
  // 不足一帧就根本不算上限——rAF 本身就是下限。
  return gap <= 16 ? 0 : Math.min(maxRevealGapMs, gap);
}

/**
 * 将可见的 markdown 增长速率与 WebSocket 增量的节奏解耦，
 * 使用户无论上游 LLM 分块多么突发，都能感知到平滑的"打字机"式流式输出。
 *
 * 机制：
 *   - 当 ``isStreaming`` 为 true 且传入的 ``content`` 长于已展示的内容时，
 *     一个 ``requestAnimationFrame`` 循环使光标向 ``content.length`` 推进。
 *   - 当消息长到每帧重新渲染的成本超过其展示价值时，帧会被跳过——
 *     见 ``revealGapCharsPerMs``。
 *   - 当 ``isStreaming`` 变为 false 时，下一帧直接跳到完整的 ``content``，
 *     使完成的消息立即呈现。这也处理了短消息的情况，否则平滑器会
 *     在流结束时留下几个未揭示的尾部字符。
 *   - 当 ``content`` 收缩时（重新生成 / 编辑分支路径重置流式气泡），
 *     直接跳回新的长度。否则光标会短暂显示过期的尾部文本。
 *
 * 该 hook 有意保持通用：它不了解 markdown 或助手轮次，
 * 因此可复用于任何流式界面（聊天、测验追问、图书聊天、记忆工作台等）。
 */
export function useSmoothStreamText(
  content: string,
  isStreaming: boolean,
  options: SmoothStreamOptions = {},
): string {
  const {
    maxCharsPerFrame = 120,
    minCharsPerFrame = 2,
    catchUpDivisor = 5,
    revealGapCharsPerMs = 100,
    maxRevealGapMs = 120,
    enabled = true,
  } = options;

  const [shown, setShown] = useState<string>(content);
  const shownLenRef = useRef<number>(content.length);
  const rafRef = useRef<number>(0);
  // 在每个 delta 对 rAF 链造成的取消/重啓中存活下来，
  // 因此速率上限是消息的属性而非单条链的属性。
  const lastRevealRef = useRef<number>(0);

  useEffect(() => {
    if (!enabled) {
      // 禁用模式：表现为纯直通。
      if (shownLenRef.current !== content.length || shown !== content) {
        shownLenRef.current = content.length;
        setShown(content);
      }
      return;
    }

    // 流式一停止就跳到完整内容，使用户在轮次结束时绝不会看到揭示到一半的尾部。
    if (!isStreaming) {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      if (shownLenRef.current !== content.length || shown !== content) {
        shownLenRef.current = content.length;
        setShown(content);
      }
      return;
    }

    // 内容收缩了（重新生成 / 分支切换）：直接跳回，避免上一条流留下幻影尾部。
    if (shownLenRef.current > content.length) {
      shownLenRef.current = content.length;
      setShown(content);
      return;
    }

    if (shownLenRef.current >= content.length) {
      // 已追上——等待下一个 delta 重新啓动循环。
      return;
    }

    const step = (now: number) => {
      rafRef.current = 0;
      const target = content.length;
      const current = shownLenRef.current;
      if (current >= target) return;
      const gap = revealGapMs(target, { revealGapCharsPerMs, maxRevealGapMs });
      if (gap > 0 && now - lastRevealRef.current < gap) {
        // 还不到支付另一次完整重解析的时候。继续等待而不是渲染；
        // 期间到达的文本将搭上下一次揭示。
        rafRef.current = requestAnimationFrame(step);
        return;
      }
      const advance = revealStep(current, target, {
        maxCharsPerFrame,
        minCharsPerFrame,
        catchUpDivisor,
      });
      const next = Math.min(target, current + advance);
      shownLenRef.current = next;
      lastRevealRef.current = now;
      setShown(content.slice(0, next));
      if (next < target) {
        rafRef.current = requestAnimationFrame(step);
      }
    };

    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(step);
    }

    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
    // ``shown`` 有意不列入依赖——包含它会让循环在每次推进后重启，
    // 从而丢失 rAF 链。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    content,
    isStreaming,
    enabled,
    maxCharsPerFrame,
    minCharsPerFrame,
    catchUpDivisor,
    revealGapCharsPerMs,
    maxRevealGapMs,
  ]);

  return shown;
}
