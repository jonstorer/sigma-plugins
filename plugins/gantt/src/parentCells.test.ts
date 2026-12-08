import { describe, expect, test } from 'vitest'
import { computeParentCells, syncParentCells } from './parentCells'

const lane = (id: string, top: number, height = 64) => ({ id, top, height })

describe('computeParentCells', () => {
  test('no cells for a single grouping level', () => {
    expect(computeParentCells([lane('Alice', 0), lane('Bob', 64)])).toEqual([])
  })

  test('one cell per parent, spanning from its first lane to its last', () => {
    const cells = computeParentCells([
      lane('Alpha|Alice', 0),
      lane('Alpha|Bob', 64),
      lane('Beta|Carol', 128, 100),
    ])
    expect(cells).toEqual([
      { key: 'Alpha', level: 0, label: 'Alpha', top: 0, height: 128 },
      { key: 'Beta', level: 0, label: 'Beta', top: 128, height: 100 },
    ])
  })

  test('uneven lane heights are summed, not assumed equal', () => {
    const [cell] = computeParentCells([
      lane('Alpha|Alice', 0, 64),
      lane('Alpha|Bob', 64, 170),
    ])
    expect(cell.height).toBe(234)
  })

  test('three levels give one column per parent level, each spanning its own children', () => {
    const cells = computeParentCells([
      lane('NA|Alpha|Alice', 0),
      lane('NA|Alpha|Bob', 64),
      lane('NA|Beta|Carol', 128),
    ])
    expect(cells).toEqual([
      { key: 'NA', level: 0, label: 'NA', top: 0, height: 192 },
      { key: 'NA|Alpha', level: 1, label: 'Alpha', top: 0, height: 128 },
      { key: 'NA|Beta', level: 1, label: 'Beta', top: 128, height: 64 },
    ])
  })

  test('the same child name under different parents never merges across them', () => {
    const cells = computeParentCells([
      lane('Alpha|Alice', 0),
      lane('Beta|Alice', 64),
    ])
    expect(cells.map((c) => c.key)).toEqual(['Alpha', 'Beta'])
  })
})

describe('syncParentCells', () => {
  function labelSetWith(lanes: { id: string; top: number; height: number }[]) {
    const labelSet = document.createElement('div')
    labelSet.className = 'vis-labelset'
    for (const l of lanes) {
      const label = document.createElement('div')
      label.className = 'vis-label'
      Object.defineProperty(label, 'offsetTop', { value: l.top })
      Object.defineProperty(label, 'offsetHeight', { value: l.height, configurable: true })
      const inner = document.createElement('div')
      inner.className = 'vis-inner'
      const span = document.createElement('span')
      span.dataset.groupId = l.id
      inner.appendChild(span)
      label.appendChild(inner)
      labelSet.appendChild(label)
    }
    return labelSet
  }

  test('draws one positioned cell per parent into the label set', () => {
    const labelSet = labelSetWith([
      { id: 'Alpha|Alice', top: 0, height: 64 },
      { id: 'Alpha|Bob', top: 64, height: 64 },
    ])
    syncParentCells(labelSet)
    const cells = labelSet.querySelectorAll<HTMLElement>('.ts-parent-cell')
    expect(cells).toHaveLength(1)
    expect(cells[0].textContent).toBe('Alpha')
    expect(cells[0].title).toBe('Alpha')
    expect(cells[0].style.top).toBe('0px')
    expect(cells[0].style.height).toBe('128px')
  })

  test('does not rebuild the DOM when nothing moved', () => {
    const labelSet = labelSetWith([
      { id: 'Alpha|Alice', top: 0, height: 64 },
      { id: 'Alpha|Bob', top: 64, height: 64 },
    ])
    syncParentCells(labelSet)
    const first = labelSet.querySelector('.ts-parent-cell')
    syncParentCells(labelSet)
    expect(labelSet.querySelector('.ts-parent-cell')).toBe(first)
  })

  test('follows a lane growing taller', () => {
    const labelSet = labelSetWith([
      { id: 'Alpha|Alice', top: 0, height: 64 },
      { id: 'Alpha|Bob', top: 64, height: 64 },
    ])
    syncParentCells(labelSet)
    Object.defineProperty(labelSet.children[1], 'offsetHeight', { value: 160 })
    syncParentCells(labelSet)
    expect(labelSet.querySelector<HTMLElement>('.ts-parent-cell')!.style.height).toBe(
      '224px',
    )
  })

  test('clears the cells when the grouping collapses to a single level', () => {
    const labelSet = labelSetWith([
      { id: 'Alpha|Alice', top: 0, height: 64 },
      { id: 'Alpha|Bob', top: 64, height: 64 },
    ])
    syncParentCells(labelSet)
    expect(labelSet.querySelectorAll('.ts-parent-cell')).toHaveLength(1)
    labelSet.querySelectorAll('.vis-label').forEach((l) => l.remove())
    syncParentCells(labelSet)
    expect(labelSet.querySelectorAll('.ts-parent-cell')).toHaveLength(0)
  })
})
