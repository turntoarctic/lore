/**
 * 日历条目的落位方式：一天内重叠的定时事件左右并排成列，
 * 横跨一周行的跨天项堆叠成道。
 */

export interface TimedBox {
  id: string
  /** 自当日午夜起的分钟数，已裁剪到 [0, 1440]。 */
  start: number
  end: number
}

export interface PlacedBox extends TimedBox {
  /** 列宽的分数。 */
  left: number
  width: number
  column: number
  columns: number
}

/**
 * Google 风格的装箱。直接重叠或通过链条重叠的事件形成一个共享列数的簇；
 * 每个事件占据第一个空闲列，然后向右扩展到它不冲突的列上。
 * 短于 `minLength` 的盒子按该长度参与冲突计算，因此一个五分钟的事件
 * 永远不会藏在邻居的文字下面。
 */
export function layoutDay(boxes: TimedBox[], minLength = 20): PlacedBox[] {
  const sorted = [...boxes].sort(
    (a, b) => a.start - b.start || b.end - a.end || a.id.localeCompare(b.id)
  )
  const visualEnd = (box: TimedBox) => Math.max(box.end, box.start + minLength)
  const placed: PlacedBox[] = []
  let cluster: { box: TimedBox; column: number }[] = []
  let columnEnds: number[] = []
  let clusterEnd = -Infinity

  const flush = () => {
    const columns = columnEnds.length
    for (const { box, column } of cluster) {
      let span = 1
      while (
        column + span < columns &&
        !cluster.some(
          other =>
            other.column === column + span &&
            other.box.start < visualEnd(box) &&
            box.start < visualEnd(other.box)
        )
      )
        span++
      placed.push({ ...box, column, columns, left: column / columns, width: span / columns })
    }
    cluster = []
    columnEnds = []
  }

  for (const box of sorted) {
    if (box.start >= clusterEnd) {
      flush()
      clusterEnd = -Infinity
    }
    let column = columnEnds.findIndex(end => end <= box.start)
    if (column === -1) {
      column = columnEnds.length
      columnEnds.push(visualEnd(box))
    } else columnEnds[column] = visualEnd(box)
    cluster.push({ box, column })
    clusterEnd = Math.max(clusterEnd, visualEnd(box))
  }
  flush()
  return placed
}

export interface SpanItem {
  id: string
  /** Inclusive day indexes inside the row. */
  first: number
  last: number
  /** Ties order shorter-first-after-longer, then by this. */
  order?: number
}

export interface PlacedSpan extends SpanItem {
  lane: number
}

/** Lowest free lane for each span; earlier and longer spans go first. */
export function packLanes(items: SpanItem[]): PlacedSpan[] {
  const sorted = [...items].sort(
    (a, b) =>
      a.first - b.first ||
      b.last - b.first - (a.last - a.first) ||
      (a.order ?? 0) - (b.order ?? 0) ||
      a.id.localeCompare(b.id)
  )
  const lanes: number[] = []
  return sorted.map(item => {
    let lane = lanes.findIndex(lastDay => lastDay < item.first)
    if (lane === -1) {
      lane = lanes.length
      lanes.push(item.last)
    } else lanes[lane] = item.last
    return { ...item, lane }
  })
}
