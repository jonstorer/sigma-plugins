import { parseGroupId, pathToGroupId } from './buildItems'

/** Width of one parent-level column in the left rail. */
export const PARENT_COL_PX = 30

export interface LanePosition {
  /** The leaf group's id (see `pathToGroupId`). */
  id: string
  top: number
  height: number
}

export interface ParentCell {
  /** Id of the parent group this cell stands in for (its path prefix). */
  key: string
  /** 0 = outermost grouping column. */
  level: number
  label: string
  top: number
  height: number
}

/**
 * The merged parent cells for a left rail of leaf lanes, given in the order
 * they're drawn. Each parent level becomes one cell per run of consecutive
 * lanes sharing that path prefix, spanning from the first lane's top to the
 * last lane's bottom — like a merged row-group cell in a spreadsheet.
 *
 * vis-timeline only knows about the leaf lanes (they're passed flat, not
 * nested: a nested parent is its own full-width row, which is what vertical
 * text can't fit into), so the parent cells are derived here from where the
 * leaves actually landed.
 */
export function computeParentCells(lanes: LanePosition[]): ParentCell[] {
  const paths = lanes.map((lane) => parseGroupId(lane.id))
  const depth = Math.max(0, ...paths.map((p) => p.length))
  const cells: ParentCell[] = []

  for (let level = 0; level < depth - 1; level++) {
    let run: ParentCell | null = null
    lanes.forEach((lane, i) => {
      const path = paths[i]
      if (path.length <= level + 1) {
        run = null
        return
      }
      const key = pathToGroupId(path, level)
      if (run && run.key === key) {
        run.height = lane.top + lane.height - run.top
        return
      }
      run = { key, level, label: path[level], top: lane.top, height: lane.height }
      cells.push(run)
    })
  }
  return cells
}

const LAYER_CLASS = 'ts-parent-cells'

/**
 * Draw the parent cells into vis-timeline's label set, as an absolutely
 * positioned layer. It lives *inside* `.vis-labelset` so it scrolls with the
 * lanes natively, and being absolute it doesn't affect the rail's measured
 * width (the leaf labels reserve that room themselves — see App.css).
 *
 * Lane positions come from the rendered labels, which carry their group id on
 * a `data-group-id` child (stamped by the `groupTemplate` in LiveTimeline).
 * Cheap to call on every redraw: it rebuilds the DOM only when the computed
 * cells actually changed.
 */
export function syncParentCells(labelSet: HTMLElement): void {
  const lanes: LanePosition[] = []
  for (const label of Array.from(labelSet.children)) {
    if (!label.classList.contains('vis-label')) continue
    const id = label.querySelector<HTMLElement>('[data-group-id]')?.dataset.groupId
    if (id == null) continue
    const el = label as HTMLElement
    lanes.push({ id, top: el.offsetTop, height: el.offsetHeight })
  }

  const cells = computeParentCells(lanes)
  const signature = JSON.stringify(cells)

  let layer = Array.from(labelSet.children).find((c) =>
    c.classList.contains(LAYER_CLASS),
  ) as HTMLElement | undefined
  if (layer && layer.dataset.signature === signature) return
  if (!layer) {
    layer = labelSet.ownerDocument.createElement('div')
    layer.className = LAYER_CLASS
    labelSet.appendChild(layer)
  }
  layer.dataset.signature = signature

  layer.replaceChildren(
    ...cells.map((cell) => {
      const el = labelSet.ownerDocument.createElement('div')
      el.className = 'ts-parent-cell'
      el.title = cell.label
      el.style.top = `${cell.top}px`
      el.style.height = `${cell.height}px`
      el.style.left = `${cell.level * PARENT_COL_PX}px`
      el.style.width = `${PARENT_COL_PX}px`
      const text = labelSet.ownerDocument.createElement('span')
      text.className = 'ts-parent-cell-text'
      text.textContent = cell.label
      el.appendChild(text)
      return el
    }),
  )
}
