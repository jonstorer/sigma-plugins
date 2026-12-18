import moment from 'moment'
import type { BlockerIndex } from './types'

/** Whether a blocker finishes in time: 'late' when it ends after the blocked
 * item is scheduled to start (a scheduling conflict). */
export type BlockerStatus = 'ok' | 'late'

export interface BlockerLink {
  /** The blocker's key (e.g. its Jira key). */
  key: string
  label: string
  start: Date
  end: Date
  status: BlockerStatus
}

export interface BlockerChain {
  /** Rows that must finish before this one (resolved ones only). */
  upstream: BlockerLink[]
  /** Rows that are waiting on this one. */
  downstream: BlockerLink[]
  /** Blocked-by keys that don't resolve to any row on the chart (filtered
   * out, dates that don't parse, no lane, …). */
  missing: number
  /** Same, for Blocking keys. */
  missingDownstream: number
  /** Rows this one relates to (from its own Relates-to cell). No direction
   * or status: a related item can't be "late". */
  related: RelatedLink[]
  /** Relates-to keys that don't resolve to any row on the chart. */
  missingRelated: number
}

export interface RelatedLink {
  key: string
  label: string
  start: Date
  end: Date
}

export function emptyBlockerIndex(): BlockerIndex {
  return {
    rows: new Map(),
    blockedBy: new Map(),
    blocking: new Map(),
    relatesTo: new Map(),
    itemIdsByKey: new Map(),
    keyByItemId: new Map(),
  }
}

/**
 * Everything blocking / blocked by an item (by key), with each link flagged
 * `late` when the blocker's end falls after the blocked item's start. Null
 * when it has no relationships at all (nothing to show), so callers can skip
 * the UI.
 */
export function resolveChain(
  key: string,
  index: BlockerIndex,
): BlockerChain | null {
  const self = index.rows.get(key)
  if (!self) return null

  const upstream: BlockerLink[] = []
  let missing = 0
  for (const id of index.blockedBy.get(key) ?? []) {
    const info = index.rows.get(id)
    if (!info) {
      missing++
      continue
    }
    upstream.push({
      key: id,
      ...info,
      status: info.end.getTime() > self.start.getTime() ? 'late' : 'ok',
    })
  }

  // What this item blocks comes only from its own Blocking cell — never
  // inferred from other rows' Blocked-by cells, so each side shows exactly
  // what the data says.
  const downstream: BlockerLink[] = []
  let missingDownstream = 0
  for (const id of index.blocking.get(key) ?? []) {
    const other = index.rows.get(id)
    if (!other) {
      missingDownstream++
      continue
    }
    downstream.push({
      key: id,
      ...other,
      status: self.end.getTime() > other.start.getTime() ? 'late' : 'ok',
    })
  }

  const related: RelatedLink[] = []
  let missingRelated = 0
  for (const id of index.relatesTo.get(key) ?? []) {
    const other = index.rows.get(id)
    if (!other) {
      missingRelated++
      continue
    }
    related.push({ key: id, ...other })
  }

  if (
    upstream.length === 0 &&
    downstream.length === 0 &&
    missing === 0 &&
    missingDownstream === 0 &&
    related.length === 0 &&
    missingRelated === 0
  ) {
    return null
  }
  return { upstream, downstream, missing, missingDownstream, related, missingRelated }
}

// `end` is the exclusive display end (midnight after the last day), so the
// last day the work actually covers is the day before it.
const lastDay = (end: Date) => moment(end).subtract(1, 'day').format('MMM D')
const firstDay = (start: Date) => moment(start).format('MMM D')

/**
 * The blocker info appended to the item hover card: who blocks this item (and
 * whether they finish in time) and who's waiting on it. Built with
 * `textContent` only — labels come straight from the data.
 */
export function renderBlockerSection(chain: BlockerChain): HTMLElement {
  const section = document.createElement('div')
  section.className = 'ts-blockers'

  const heading = (text: string) => {
    const el = document.createElement('div')
    el.className = 'ts-blockers-head'
    el.textContent = text
    section.appendChild(el)
  }
  const line = (link: BlockerLink, mark: string, detail: string) => {
    const el = document.createElement('div')
    el.className = `ts-blocker ts-blocker-${link.status}`
    const markEl = document.createElement('span')
    markEl.className = 'ts-blocker-mark'
    markEl.textContent = mark
    const text = document.createElement('span')
    text.textContent = `${link.label || link.key} — ${detail}`
    el.append(markEl, text)
    section.appendChild(el)
  }

  const missingLine = (count: number) => {
    const el = document.createElement('div')
    el.className = 'ts-blocker ts-blocker-missing'
    el.textContent = `${count} not on the chart`
    section.appendChild(el)
  }

  if (chain.upstream.length > 0 || chain.missing > 0) {
    heading(`Blocked by (${chain.upstream.length + chain.missing})`)
    for (const link of chain.upstream) {
      line(
        link,
        link.status === 'late' ? '⚠' : '✓',
        link.status === 'late'
          ? `ends ${lastDay(link.end)}, after this starts`
          : `ends ${lastDay(link.end)}`,
      )
    }
    if (chain.missing > 0) missingLine(chain.missing)
  }
  if (chain.downstream.length > 0 || chain.missingDownstream > 0) {
    heading(`Blocks (${chain.downstream.length + chain.missingDownstream})`)
    for (const link of chain.downstream) {
      line(
        link,
        link.status === 'late' ? '⚠' : '→',
        link.status === 'late'
          ? `starts ${firstDay(link.start)}, before this ends`
          : `starts ${firstDay(link.start)}`,
      )
    }
    if (chain.missingDownstream > 0) missingLine(chain.missingDownstream)
  }
  if (chain.related.length > 0 || chain.missingRelated > 0) {
    heading(`Related (${chain.related.length + chain.missingRelated})`)
    for (const link of chain.related) {
      const el = document.createElement('div')
      el.className = 'ts-blocker ts-blocker-related'
      const markEl = document.createElement('span')
      markEl.className = 'ts-blocker-mark'
      markEl.textContent = '↔'
      const text = document.createElement('span')
      text.textContent = `${link.label || link.key} — ${firstDay(link.start)} – ${lastDay(link.end)}`
      el.append(markEl, text)
      section.appendChild(el)
    }
    if (chain.missingRelated > 0) missingLine(chain.missingRelated)
  }
  return section
}

// ---- Selection: highlight the chain and draw arrows ----------------------

export interface ChainSelection {
  selfItemId: string
  /** Which side of the selection is shown — see `resolveSelection`. */
  direction: 'upstream' | 'downstream'
  /** Rendered item ids of the blockers, with whether each finishes in time.
   * Empty unless `direction` is 'upstream'. */
  upstream: { itemId: string; status: BlockerStatus }[]
  /** Rendered item ids of what the selection blocks. Empty unless
   * `direction` is 'downstream'. */
  downstream: { itemId: string; status: BlockerStatus }[]
  /** Rendered item ids of the selection's related items. Drawn alongside
   * whichever blocker direction is shown. */
  related: { itemId: string }[]
}

/**
 * Turn a selected item into the concrete item ids to highlight and connect.
 * A key can appear in several lanes (several items), so a blocker contributes
 * all of its items; the selected item itself is just the one instance that
 * was clicked.
 *
 * Only one direction is drawn per selection, which keeps the chart readable
 * (and, when two items block each other, avoids a loop of arrows):
 *   - an item with blockers shows what blocks it (picking a child shows its
 *     parent), and
 *   - an item nothing blocks shows what it blocks (picking a parent shows its
 *     children).
 * An item in the middle of a chain therefore shows its blockers; the hover
 * card still lists both sides.
 */
export function resolveSelection(
  itemId: string,
  index: BlockerIndex,
): ChainSelection | null {
  const key = index.keyByItemId.get(itemId)
  if (key == null) return null
  const chain = resolveChain(key, index)
  if (!chain) return null
  const expand = (links: BlockerLink[]) =>
    links.flatMap((link) =>
      (index.itemIdsByKey.get(link.key) ?? []).map((id) => ({
        itemId: id,
        status: link.status,
      })),
    )
  const related = chain.related.flatMap((link) =>
    (index.itemIdsByKey.get(link.key) ?? []).map((id) => ({ itemId: id })),
  )
  const upstream = expand(chain.upstream)
  if (upstream.length > 0) {
    return { selfItemId: itemId, direction: 'upstream', upstream, downstream: [], related }
  }
  const downstream = expand(chain.downstream)
  if (downstream.length === 0 && related.length === 0) return null
  return { selfItemId: itemId, direction: 'downstream', upstream: [], downstream, related }
}

export interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

const midY = (b: Box) => (b.top + b.bottom) / 2

/**
 * Elbow connector from the end of `from` to the start of `to`, the usual
 * finish-to-start dependency shape. When the target starts too close to (or
 * before) the source's end — i.e. a conflict — the route dips through the
 * gap between the two rows instead of drawing backwards through the bars.
 */
export function elbowPath(from: Box, to: Box): string {
  const x1 = from.right
  const y1 = midY(from)
  const x2 = to.left
  const y2 = midY(to)
  if (y1 === y2 && x2 >= x1) return `M${x1},${y1} H${x2}`
  if (x2 >= x1 + 16) return `M${x1},${y1} H${x1 + 8} V${y2} H${x2}`
  const gapY =
    y2 > y1 ? (from.bottom + to.top) / 2 : y2 < y1 ? (from.top + to.bottom) / 2 : y1 - 24
  return `M${x1},${y1} H${x1 + 8} V${gapY} H${x2 - 10} V${y2} H${x2}`
}

/**
 * Route for an undirected related-items link. Bars with a clear gap between
 * them use the usual elbow (earlier bar's end to later bar's start). Bars that
 * overlap in time have no sensible "end to start" path, so they're joined by a
 * short vertical line, dropped from the upper bar to the lower one at a point
 * near the right end of their *visible* overlap. `bounds` is the visible lane
 * area: a bar can start before the view (or end after it), and anchoring to its
 * real edge would draw the line off the page.
 */
export function relatedPath(
  from: Box,
  to: Box,
  bounds: { left: number; right: number } = { left: -Infinity, right: Infinity },
): string {
  const [first, second] = from.left <= to.left ? [from, to] : [to, from]
  if (second.left >= first.right + 16) return elbowPath(first, second)
  const lo = Math.max(first.left, second.left, bounds.left)
  const hi = Math.min(first.right, second.right, bounds.right)
  const [upper, lower] = from.top <= to.top ? [from, to] : [to, from]
  if (hi <= lo || upper.bottom >= lower.top) return elbowPath(first, second)
  const x = Math.max(lo, hi - 14)
  return `M${x},${upper.bottom} V${lower.top}`
}

const SVG_NS = 'http://www.w3.org/2000/svg'
const COLORS = { ok: '#d97706', late: '#dc2626', down: '#2563eb', related: '#7c3aed' }
const DIM_CLASS = 'ts-chain-dim'

function svgEl<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string> = {},
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, name)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  return el
}

/** The overlay the arrows are drawn into, with one arrowhead per color. */
export function createBlockerOverlay(): SVGSVGElement {
  const svg = svgEl('svg', { class: 'ts-blocker-overlay' })
  const defs = svgEl('defs')
  for (const [name, color] of Object.entries(COLORS)) {
    const marker = svgEl('marker', {
      id: `ts-arrow-${name}`,
      viewBox: '0 0 8 8',
      refX: '7',
      refY: '4',
      markerWidth: '7',
      markerHeight: '7',
      orient: 'auto',
    })
    marker.appendChild(svgEl('path', { d: 'M0,0 L8,4 L0,8 z', fill: color }))
    defs.appendChild(marker)
  }
  svg.append(defs, svgEl('g', { class: 'ts-blocker-arrows' }))
  return svg
}

const STUB = 18

/**
 * Highlight the selected item's chain and draw its arrows. Arrows exist only
 * for the selection (null clears everything). Positions come from the
 * rendered item boxes, found through the `data-item-id` the item template
 * stamps on every item's content. vis-timeline only keeps boxes for items
 * that are scrolled into view, so a link with one end off-screen draws a short
 * dashed stub from the visible end instead of a full connector.
 */
export function syncBlockerOverlay(
  host: HTMLElement,
  overlay: SVGSVGElement,
  selection: ChainSelection | null,
): void {
  const arrows = overlay.querySelector('.ts-blocker-arrows')!
  const wasActive = overlay.dataset.active === '1'
  if (!selection && !wasActive) return

  host
    .querySelectorAll('.vis-item')
    .forEach((el) => el.classList.remove(DIM_CLASS))
  arrows.replaceChildren()
  overlay.dataset.active = selection ? '1' : '0'
  if (!selection) return

  const boxes = new Map<string, HTMLElement>()
  host.querySelectorAll<HTMLElement>('[data-item-id]').forEach((el) => {
    const box = el.closest<HTMLElement>('.vis-item.vis-range')
    if (box) boxes.set(el.dataset.itemId!, box)
  })

  const chainIds = new Set<string>([
    selection.selfItemId,
    ...selection.upstream.map((u) => u.itemId),
    ...selection.downstream.map((d) => d.itemId),
    ...selection.related.map((r) => r.itemId),
  ])
  host.querySelectorAll('.vis-item.vis-range').forEach((el) => {
    el.classList.add(DIM_CLASS)
  })
  for (const id of chainIds) boxes.get(id)?.classList.remove(DIM_CLASS)

  const hostRect = host.getBoundingClientRect()
  overlay.setAttribute('width', String(hostRect.width))
  overlay.setAttribute('height', String(hostRect.height))
  // Keep arrows off the rail and the time axis: only the lane area.
  const lanes = host.querySelector('.vis-panel.vis-center')?.getBoundingClientRect()
  if (lanes) {
    overlay.style.clipPath = `inset(${lanes.top - hostRect.top}px ${hostRect.right - lanes.right}px ${hostRect.bottom - lanes.bottom}px ${lanes.left - hostRect.left}px)`
  }
  const visible = lanes
    ? { left: lanes.left - hostRect.left, right: lanes.right - hostRect.left }
    : undefined
  const boxOf = (id: string): Box | null => {
    const el = boxes.get(id)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return {
      left: r.left - hostRect.left,
      right: r.right - hostRect.left,
      top: r.top - hostRect.top,
      bottom: r.bottom - hostRect.top,
    }
  }

  const self = boxOf(selection.selfItemId)
  const draw = (
    from: string,
    to: string,
    kind: 'ok' | 'late' | 'down',
  ) => {
    const a = boxOf(from)
    const b = boxOf(to)
    const color = COLORS[kind]
    const style = {
      fill: 'none',
      stroke: color,
      'stroke-width': kind === 'late' ? '2.2' : '2',
      ...(kind === 'late' ? { 'stroke-dasharray': '5 3' } : {}),
    }
    if (a && b) {
      arrows.appendChild(
        svgEl('path', { ...style, d: elbowPath(a, b), 'marker-end': `url(#ts-arrow-${kind})` }),
      )
    } else if (a) {
      const y = midY(a)
      arrows.appendChild(
        svgEl('path', { ...style, 'stroke-dasharray': '3 3', d: `M${a.right},${y} h${STUB}` }),
      )
      arrows.appendChild(svgEl('circle', { cx: String(a.right + STUB), cy: String(y), r: '2.5', fill: color }))
    } else if (b) {
      const y = midY(b)
      arrows.appendChild(
        svgEl('path', {
          ...style,
          'stroke-dasharray': '3 3',
          d: `M${b.left - STUB},${y} h${STUB}`,
          'marker-end': `url(#ts-arrow-${kind})`,
        }),
      )
    }
  }

  // Related items: routed along the lanes (see relatedPath), dotted, with no
  // arrowhead since there's no direction.
  const drawRelated = (to: string) => {
    const a = boxOf(selection.selfItemId)
    const b = boxOf(to)
    const style = {
      fill: 'none',
      stroke: COLORS.related,
      'stroke-width': '2',
      'stroke-dasharray': '2 3',
      'stroke-linecap': 'round',
    }
    if (a && b) {
      arrows.appendChild(svgEl('path', { ...style, d: relatedPath(a, b, visible) }))
    } else if (b) {
      const y = midY(b)
      arrows.appendChild(
        svgEl('path', { ...style, d: `M${b.left - STUB},${y} h${STUB}` }),
      )
    }
  }

  // The selected item itself being off-screen (programmatic selection) leaves
  // nothing meaningful to anchor to.
  if (!self) return
  for (const u of selection.upstream) {
    draw(u.itemId, selection.selfItemId, u.status === 'late' ? 'late' : 'ok')
  }
  for (const d of selection.downstream) {
    draw(selection.selfItemId, d.itemId, d.status === 'late' ? 'late' : 'down')
  }
  for (const r of selection.related) drawRelated(r.itemId)
}
