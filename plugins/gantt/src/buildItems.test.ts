import { describe, expect, test } from 'vitest'
import {
  applyLaneMove,
  buildItemsAndGroups,
  buildPathsForRow,
  compareGroupIds,
  parseGroupCell,
  parseGroupId,
  parseProgress,
  pathToGroupId,
  resolveActualOverlay,
  resolveActualOverlayWidening,
  resolveProjection,
  safeId,
} from './buildItems'

describe('buildItemsAndGroups rowIdByItemId', () => {
  test('maps each item id to its source row id', () => {
    const config = { startDate: 'start', endDate: 'end', idColumn: 'id' }
    const data = {
      start: ['2026-01-01', '2026-02-01'],
      end: ['2026-01-05', '2026-02-05'],
      id: ['r1', 'r2'],
    }
    const { rowIdByItemId } = buildItemsAndGroups(config, data)
    expect(rowIdByItemId.get('r1')).toBe('r1')
    expect(rowIdByItemId.get('r2')).toBe('r2')
  })
})

describe('buildItemsAndGroups description', () => {
  test('carries the description column value verbatim into visuals', () => {
    const config = {
      startDate: 'start',
      endDate: 'end',
      idColumn: 'id',
      descriptionColumn: 'desc',
    }
    const data = {
      start: ['2026-01-01', '2026-02-01'],
      end: ['2026-01-05', '2026-02-05'],
      id: ['r1', 'r2'],
      desc: ['Kickoff meeting\nwith client', ''],
    }
    const { visuals } = buildItemsAndGroups(config, data)
    expect(visuals.get('r1')?.description).toBe('Kickoff meeting\nwith client')
    // Blank cells leave no description (and no visual at all here).
    expect(visuals.has('r2')).toBe(false)
  })

  test('no description column means no description on visuals', () => {
    const config = { startDate: 'start', endDate: 'end', idColumn: 'id' }
    const data = {
      start: ['2026-01-01'],
      end: ['2026-01-05'],
      id: ['r1'],
    }
    const { visuals } = buildItemsAndGroups(config, data)
    expect(visuals.get('r1')?.description).toBeUndefined()
  })
})

describe('parseGroupCell', () => {
  test('null and undefined return empty', () => {
    expect(parseGroupCell(null)).toEqual({ values: [], wasMulti: false })
    expect(parseGroupCell(undefined)).toEqual({ values: [], wasMulti: false })
  })

  test('empty string returns empty', () => {
    expect(parseGroupCell('')).toEqual({ values: [], wasMulti: false })
    expect(parseGroupCell('   ')).toEqual({ values: [], wasMulti: false })
  })

  test('single string returns one value, not multi', () => {
    expect(parseGroupCell('Alice')).toEqual({
      values: ['Alice'],
      wasMulti: false,
    })
  })

  test('single string with surrounding whitespace is trimmed', () => {
    expect(parseGroupCell('  Alice  ')).toEqual({
      values: ['Alice'],
      wasMulti: false,
    })
  })

  test('array input is multi', () => {
    expect(parseGroupCell(['Alice', 'Bob'])).toEqual({
      values: ['Alice', 'Bob'],
      wasMulti: true,
    })
  })

  test('JSON-array string is parsed and multi', () => {
    expect(parseGroupCell('["Alice","Bob","Carol"]')).toEqual({
      values: ['Alice', 'Bob', 'Carol'],
      wasMulti: true,
    })
  })

  test('a plain string with commas stays a single value (not split)', () => {
    // Comma-splitting is ambiguous, so a plain string is always one group even
    // when it contains commas — genuine multi-value arrives as an array.
    expect(parseGroupCell('Research, Plan, & Execute')).toEqual({
      values: ['Research, Plan, & Execute'],
      wasMulti: false,
    })
    expect(parseGroupCell('Alice, Bob, Carol')).toEqual({
      values: ['Alice, Bob, Carol'],
      wasMulti: false,
    })
  })

  test('array filters empty strings', () => {
    expect(parseGroupCell(['Alice', '', 'Bob'])).toEqual({
      values: ['Alice', 'Bob'],
      wasMulti: true,
    })
  })

  test('a malformed JSON-array string is kept as a single value', () => {
    // Looks like JSON but doesn't parse → treated as a plain (single) value,
    // not split on the comma.
    expect(parseGroupCell('[Alice, Bob')).toEqual({
      values: ['[Alice, Bob'],
      wasMulti: false,
    })
  })

  test('JSON-array string with one element is still multi', () => {
    expect(parseGroupCell('["Alice"]')).toEqual({
      values: ['Alice'],
      wasMulti: true,
    })
  })

  test('numbers in array are coerced to strings', () => {
    expect(parseGroupCell([1, 2, 3])).toEqual({
      values: ['1', '2', '3'],
      wasMulti: true,
    })
  })
})

describe('safeId', () => {
  test('passes through strings without pipes', () => {
    expect(safeId('Alice')).toBe('Alice')
    expect(safeId('row-123')).toBe('row-123')
  })

  test('escapes pipe characters', () => {
    expect(safeId('foo|bar')).toBe('foo\\|bar')
    expect(safeId('a|b|c')).toBe('a\\|b\\|c')
  })

  test('coerces non-strings', () => {
    expect(safeId(42)).toBe('42')
    expect(safeId(null)).toBe('null')
  })
})

describe('buildItemsAndGroups', () => {
  const baseConfig = {
    startDate: 'start_col',
    endDate: 'end_col',
    group: 'group_col',
    label: 'label_col',
    idColumn: 'id_col',
  }

  test('returns empty when config is missing', () => {
    const result = buildItemsAndGroups(null, undefined)
    expect(result.items).toEqual([])
    expect(result.groups).toEqual([])
  })

  test('returns empty when required cols are not configured', () => {
    const result = buildItemsAndGroups({ label: 'x' }, { x: [1] })
    expect(result.items).toEqual([])
    expect(result.groups).toEqual([])
  })

  test('one row, one group → one item in one lane', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
      label_col: ['Task A'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(baseConfig, data)
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      id: 'r1|Alice',
      group: 'Alice',
      content: 'Task A',
      type: 'range',
    })
    expect(result.groups).toEqual([{ id: 'Alice', content: 'Alice' }])
    expect(result.rowIdByItemId.get('r1|Alice')).toBe('r1')
  })

  test('rowIdByItemId maps every fanned-out item back to the source row', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: [['Alice', 'Bob']],
      label_col: ['Task'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(baseConfig, data)
    expect(result.items).toHaveLength(2)
    for (const item of result.items) {
      expect(result.rowIdByItemId.get(String(item.id))).toBe('r1')
    }
  })

  test('rowIdByItemId is empty when no idColumn is configured', () => {
    const cfg = { ...baseConfig, idColumn: undefined }
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
      label_col: ['T'],
    }
    const result = buildItemsAndGroups(cfg, data)
    expect(result.items).toHaveLength(1)
    expect(result.rowIdByItemId.size).toBe(0)
  })

  test('one row with multi-value group → one item per group', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: [['Alice', 'Bob']],
      label_col: ['Task'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(baseConfig, data)
    expect(result.items).toHaveLength(2)
    expect(result.items.map((i) => i.group).sort()).toEqual(['Alice', 'Bob'])
    expect(result.groups.map((g) => g.id).sort()).toEqual(['Alice', 'Bob'])
  })

  test('groups are sorted alphabetically by id', () => {
    const data = {
      start_col: ['2026-05-01', '2026-05-01', '2026-05-01'],
      end_col: ['2026-05-08', '2026-05-08', '2026-05-08'],
      group_col: ['Zach', 'Alice', 'Mike'],
      label_col: ['', '', ''],
      id_col: ['r1', 'r2', 'r3'],
    }
    const result = buildItemsAndGroups(baseConfig, data)
    expect(result.groups.map((g) => g.id)).toEqual(['Alice', 'Mike', 'Zach'])
  })

  test('rows with null start or end are skipped', () => {
    const data = {
      start_col: ['2026-05-01', null, '2026-05-01'],
      end_col: ['2026-05-08', '2026-05-08', null],
      group_col: ['A', 'B', 'C'],
      label_col: ['', '', ''],
      id_col: ['r1', 'r2', 'r3'],
    }
    const result = buildItemsAndGroups(baseConfig, data)
    expect(result.items).toHaveLength(1)
    expect(result.items[0].group).toBe('A')
  })

  test('rows with empty group cell are skipped', () => {
    const data = {
      start_col: ['2026-05-01', '2026-05-01'],
      end_col: ['2026-05-08', '2026-05-08'],
      group_col: ['Alice', null],
      label_col: ['', ''],
      id_col: ['r1', 'r2'],
    }
    const result = buildItemsAndGroups(baseConfig, data)
    expect(result.items).toHaveLength(1)
  })

  test('highlight color column drives the --item-color custom property (no visual on its own)', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
      label_col: ['T'],
      id_col: ['r1'],
      color_col: ['#22c55e'],
    }
    const result = buildItemsAndGroups(
      { ...baseConfig, highlightColorColumn: 'color_col' },
      data,
    )
    expect(result.items[0].style).toBe('--item-color: #22c55e;')
    // No progress → no `has-progress` class, so the bar stays solid.
    expect(result.items[0].className).toBeUndefined()
    // The color lives in the item style, not the visuals map — a row with only
    // a highlight color has nothing to render inside the item.
    expect(result.visuals.has('r1|Alice')).toBe(false)
  })

  test('blank highlight color leaves the item un-styled with no visual', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
      label_col: ['T'],
      id_col: ['r1'],
      color_col: ['   '],
    }
    const result = buildItemsAndGroups(
      { ...baseConfig, highlightColorColumn: 'color_col' },
      data,
    )
    expect(result.items[0].style).toBeUndefined()
    expect(result.visuals.has('r1|Alice')).toBe(false)
  })

  test('progress column sets --progress and the has-progress class', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
      label_col: ['T'],
      id_col: ['r1'],
      progress_col: [0.6],
    }
    const result = buildItemsAndGroups(
      { ...baseConfig, progressColumn: 'progress_col' },
      data,
    )
    // No highlight → only the progress custom property; the fill itself is
    // applied in CSS (a tint of the color, up to --progress).
    expect(result.items[0].style).toBe('--progress: 60%;')
    expect(result.items[0].className).toBe('has-progress')
  })

  test('progress fill tints with the highlight color and combines with the bar', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
      label_col: ['T'],
      id_col: ['r1'],
      color_col: ['#22c55e'],
      progress_col: [0.25],
    }
    const result = buildItemsAndGroups(
      {
        ...baseConfig,
        highlightColorColumn: 'color_col',
        progressColumn: 'progress_col',
      },
      data,
    )
    expect(result.items[0].style).toBe('--item-color: #22c55e; --progress: 25%;')
    expect(result.items[0].className).toBe('has-progress')
  })

  test('zero / blank / non-numeric progress adds no fill', () => {
    const data = {
      start_col: ['2026-05-01', '2026-05-01', '2026-05-01'],
      end_col: ['2026-05-08', '2026-05-08', '2026-05-08'],
      group_col: ['A', 'B', 'C'],
      label_col: ['', '', ''],
      id_col: ['r1', 'r2', 'r3'],
      progress_col: [0, '', 'n/a'],
    }
    const result = buildItemsAndGroups(
      { ...baseConfig, progressColumn: 'progress_col' },
      data,
    )
    for (const item of result.items) expect(item.style).toBeUndefined()
  })

  test('pill text populates visuals map but not style', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
      label_col: ['T'],
      id_col: ['r1'],
      pill_col: ['P1'],
    }
    const result = buildItemsAndGroups(
      { ...baseConfig, pillLabelColumn: 'pill_col' },
      data,
    )
    expect(result.visuals.get('r1|Alice')).toEqual({ pill: 'P1' })
    expect(result.items[0].style).toBeUndefined()
  })

  test('pill color column rides into visuals alongside the pill text', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
      label_col: ['T'],
      id_col: ['r1'],
      pill_col: ['HIGH'],
      pillcolor_col: ['#ef4444'],
    }
    const result = buildItemsAndGroups(
      {
        ...baseConfig,
        pillLabelColumn: 'pill_col',
        pillColorColumn: 'pillcolor_col',
      },
      data,
    )
    expect(result.visuals.get('r1|Alice')).toEqual({
      pill: 'HIGH',
      pillColor: '#ef4444',
    })
    expect(result.items[0].style).toBeUndefined()
  })

  test('link column populates linkUrl only for rows that have a url', () => {
    const data = {
      start_col: ['2026-05-01', '2026-05-01'],
      end_col: ['2026-05-08', '2026-05-08'],
      group_col: ['Alice', 'Bob'],
      label_col: ['T1', 'T2'],
      id_col: ['r1', 'r2'],
      link_col: ['https://example.com/r/1', ''],
    }
    const result = buildItemsAndGroups(
      { ...baseConfig, linkColumn: 'link_col' },
      data,
    )
    expect(result.visuals.get('r1|Alice')).toEqual({
      linkUrl: 'https://example.com/r/1',
    })
    // Blank url → no visual at all for that row.
    expect(result.visuals.has('r2|Bob')).toBe(false)
  })

  test('highlight and pill colors are independent — both can appear on one item', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
      label_col: ['T'],
      id_col: ['r1'],
      color_col: ['#22c55e'],
      pill_col: ['HIGH'],
      pillcolor_col: ['#ef4444'],
    }
    const result = buildItemsAndGroups(
      {
        ...baseConfig,
        highlightColorColumn: 'color_col',
        pillLabelColumn: 'pill_col',
        pillColorColumn: 'pillcolor_col',
      },
      data,
    )
    expect(result.items[0].style).toBe('--item-color: #22c55e;')
    expect(result.visuals.get('r1|Alice')).toEqual({
      pill: 'HIGH',
      pillColor: '#ef4444',
    })
  })

  test('row ids fall back to row index when idColumn is not configured', () => {
    const config = {
      startDate: 'start_col',
      endDate: 'end_col',
      group: 'group_col',
    }
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
    }
    const result = buildItemsAndGroups(config, data)
    expect(result.items[0].id).toBe('__row_0|Alice')
  })

  test('row id with pipe is escaped in item id', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
      label_col: ['T'],
      id_col: ['weird|id'],
    }
    const result = buildItemsAndGroups(baseConfig, data)
    expect(result.items[0].id).toBe('weird\\|id|Alice')
  })

  test('no group column → items render ungrouped, no groups emitted', () => {
    const data = {
      start_col: ['2026-05-01', '2026-05-08'],
      end_col: ['2026-05-08', '2026-05-15'],
      label_col: ['T1', 'T2'],
      id_col: ['r1', 'r2'],
    }
    const result = buildItemsAndGroups(
      {
        startDate: 'start_col',
        endDate: 'end_col',
        label: 'label_col',
        idColumn: 'id_col',
      },
      data,
    )
    expect(result.groups).toEqual([])
    expect(result.items).toHaveLength(2)
    // Items must not carry a `group` field — vis-timeline renders them flat.
    expect(result.items[0]).not.toHaveProperty('group')
    expect(result.items[0].id).toBe('r1')
    expect(result.items[1].id).toBe('r2')
  })

  test('empty group array also renders ungrouped', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      label_col: ['T'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups({ ...baseConfig, group: [] }, data)
    expect(result.groups).toEqual([])
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).not.toHaveProperty('group')
  })

  test('ungrouped items still carry the highlight bar style', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      label_col: ['T'],
      id_col: ['r1'],
      color_col: ['#22c55e'],
    }
    const result = buildItemsAndGroups(
      {
        startDate: 'start_col',
        endDate: 'end_col',
        label: 'label_col',
        idColumn: 'id_col',
        highlightColorColumn: 'color_col',
      },
      data,
    )
    expect(result.items[0].style).toBe('--item-color: #22c55e;')
    expect(result.visuals.has('r1')).toBe(false)
  })

  test('group column may be passed as a single-element array', () => {
    // Sigma's allowMultiple:true returns an array even with one selection.
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
      label_col: ['T'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(
      { ...baseConfig, group: ['group_col'] },
      data,
    )
    expect(result.items).toHaveLength(1)
    expect(result.groups).toEqual([{ id: 'Alice', content: 'Alice' }])
  })
})

describe('buildItemsAndGroups day-bound display (no week snapping on read)', () => {
  const config = { startDate: 'start_col', endDate: 'end_col', idColumn: 'id_col' }

  test('an off-grid row renders exactly as stored, NOT corrected to Mon/Fri', () => {
    // Tue May 5 -> Sat May 9, 2026 — deliberately not a Mon/Fri week.
    const data = {
      start_col: ['2026-05-05'],
      end_col: ['2026-05-09'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(config, data)
    expect(result.items[0].start).toEqual(new Date(2026, 4, 5)) // Tue, unchanged
    expect(result.items[0].end).toEqual(new Date(2026, 4, 10)) // Sun = Sat + 1 (display offset only)
  })

  test('a UTC-midnight epoch start does not slip to the previous local day', () => {
    const data = {
      start_col: [Date.UTC(2026, 4, 5)],
      end_col: [Date.UTC(2026, 4, 9)],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(config, data)
    expect(result.items[0].start).toEqual(new Date(2026, 4, 5))
  })

  test('an inverted end (before start) clamps to a one-day span, not a full week', () => {
    const data = {
      start_col: ['2026-05-11'],
      end_col: ['2026-05-04'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(config, data)
    expect(result.items[0].start).toEqual(new Date(2026, 4, 11))
    expect(result.items[0].end).toEqual(new Date(2026, 4, 12))
  })

  test('an unparseable date cell skips the row', () => {
    const data = {
      start_col: ['garbage'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(config, data)
    expect(result.items).toHaveLength(0)
  })
})

describe('buildItemsAndGroups exactTime option', () => {
  const config = { startDate: 'start_col', endDate: 'end_col', idColumn: 'id_col' }

  test('without the option, a sub-day span is floored to full days (default/unchanged behavior)', () => {
    const data = {
      start_col: ['2026-05-04T16:30:00Z'],
      end_col: ['2026-05-04T22:00:00Z'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(config, data)
    expect(result.items[0].start).toEqual(new Date(2026, 4, 4))
    expect(result.items[0].end).toEqual(new Date(2026, 4, 5))
  })

  test('with exactTime: true, the exact instant is kept, no day-flooring or +1-day offset', () => {
    const data = {
      start_col: ['2026-05-04T16:30:00Z'],
      end_col: ['2026-05-04T22:00:00Z'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(config, data, { exactTime: true })
    expect(result.items[0].start).toEqual(new Date(Date.UTC(2026, 4, 4, 16, 30, 0)))
    expect(result.items[0].end).toEqual(new Date(Date.UTC(2026, 4, 4, 22, 0, 0)))
  })
})

describe('pathToGroupId', () => {
  test('joins path segments with pipe', () => {
    expect(pathToGroupId(['NA', 'Team Alpha', 'Alice'], 2)).toBe(
      'NA|Team Alpha|Alice',
    )
  })

  test('slices to the requested level', () => {
    const path = ['NA', 'Team Alpha', 'Alice']
    expect(pathToGroupId(path, 0)).toBe('NA')
    expect(pathToGroupId(path, 1)).toBe('NA|Team Alpha')
  })

  test('escapes pipes in segments', () => {
    expect(pathToGroupId(['a|b', 'c'], 1)).toBe('a\\|b|c')
  })
})

describe('parseGroupId', () => {
  test('splits a pipe-joined group id into ordered segments', () => {
    expect(parseGroupId('NA|Team Alpha|Alice')).toEqual([
      'NA',
      'Team Alpha',
      'Alice',
    ])
  })

  test('a single segment with no pipe is one value', () => {
    expect(parseGroupId('Alice')).toEqual(['Alice'])
  })

  test('unescapes \\| inside a segment (does not split on it)', () => {
    expect(parseGroupId('a\\|b|c')).toEqual(['a|b', 'c'])
  })

  test('round-trips with pathToGroupId for a full path', () => {
    const path = ['NA', 'Team|X', 'Alice']
    const id = pathToGroupId(path, path.length - 1)
    expect(parseGroupId(id)).toEqual(path)
  })
})

describe('applyLaneMove', () => {
  test('single column, single value → swaps to the new lane', () => {
    expect(applyLaneMove([['Alice']], ['Alice'], ['Carol'])).toEqual([
      ['Carol'],
    ])
  })

  test('single column, multi-value → swaps the dragged value, preserves the rest', () => {
    expect(applyLaneMove([['Alice', 'Bob']], ['Alice'], ['Carol'])).toEqual([
      ['Carol', 'Bob'],
    ])
  })

  test('unchanged column (old === new) is returned as-is', () => {
    expect(applyLaneMove([['Alice', 'Bob']], ['Alice'], ['Alice'])).toEqual([
      ['Alice', 'Bob'],
    ])
  })

  test('dropping onto a lane the row already occupies dedupes (merge)', () => {
    expect(applyLaneMove([['Alice', 'Bob']], ['Alice'], ['Bob'])).toEqual([
      ['Bob'],
    ])
  })

  test('multi-level: each column swaps independently, preserving other lanes', () => {
    // Team [Alpha, Beta] × Person [Alice]; drag Alpha|Alice → Gamma|Alice.
    expect(
      applyLaneMove(
        [
          ['Alpha', 'Beta'],
          ['Alice'],
        ],
        ['Alpha', 'Alice'],
        ['Gamma', 'Alice'],
      ),
    ).toEqual([
      ['Gamma', 'Beta'],
      ['Alice'],
    ])
  })

  test('a level missing from the dropped path leaves that column unchanged', () => {
    // Dropped on a parent lane → only the parent level is in newPath.
    expect(
      applyLaneMove(
        [
          ['Alpha'],
          ['Alice', 'Bob'],
        ],
        ['Alpha', 'Alice'],
        ['Beta'],
      ),
    ).toEqual([
      ['Beta'],
      ['Alice', 'Bob'],
    ])
  })
})

describe('parseProgress', () => {
  test('parses a 0–1 fraction', () => {
    expect(parseProgress(0.6)).toBe(0.6)
    expect(parseProgress('0.25')).toBe(0.25)
    expect(parseProgress(0)).toBe(0)
    expect(parseProgress(1)).toBe(1)
  })

  test('clamps out-of-range values to [0, 1]', () => {
    expect(parseProgress(1.5)).toBe(1)
    expect(parseProgress(-0.2)).toBe(0)
  })

  test('returns null for null, empty, or non-numeric input', () => {
    expect(parseProgress(null)).toBeNull()
    expect(parseProgress(undefined)).toBeNull()
    expect(parseProgress('')).toBeNull()
    expect(parseProgress('n/a')).toBeNull()
  })
})

describe('resolveProjection', () => {
  // A 5-day display span: Mon May 4 -> Sat May 9, 2026.
  const span = { start: new Date(2026, 4, 4), end: new Date(2026, 4, 9) }

  test('projected later than the stored end: a "behind" overlay with the widened display end', () => {
    // Projected last day Mon May 11 -> display end Tue May 12. Widened box is
    // Mon May 4 -> Tue May 12 (8 days); the real 5-day portion is 62.5% of it.
    expect(resolveProjection(span, '2026-05-11')).toEqual({
      kind: 'behind',
      className: 'has-projection-behind',
      style: '--projection-ratio: 62.5%;',
      displayEnd: new Date(2026, 4, 12),
      realRatio: 0.625,
      projectedDisplayEnd: new Date(2026, 4, 12),
    })
  })

  test('projected earlier than the stored end: an "ahead" CSS overlay positioned inside the bar', () => {
    // Projected last day Tue May 5 -> display end Wed May 6 -> 2 days into
    // the bar's own 5-day width, i.e. 40% from the start.
    expect(resolveProjection(span, '2026-05-05')).toEqual({
      kind: 'ahead',
      className: 'has-projection-ahead',
      style: '--projection-ratio: 40%;',
      projectedDisplayEnd: new Date(2026, 4, 6),
    })
  })

  test('projected exactly on the stored end: on track, no overlay', () => {
    // Projected last day Fri May 8 -> display end Sat May 9 === span.end.
    expect(resolveProjection(span, '2026-05-08')).toBeNull()
  })

  test('no value, or an unparseable value, yields no overlay', () => {
    expect(resolveProjection(span, null)).toBeNull()
    expect(resolveProjection(span, undefined)).toBeNull()
    expect(resolveProjection(span, 'garbage')).toBeNull()
  })
})

describe('buildItemsAndGroups projected-end overlay', () => {
  const config = {
    startDate: 'start_col',
    endDate: 'end_col',
    idColumn: 'id_col',
    projectedEndColumn: 'projected_col',
  }

  test('a row projected to slip gets the behind-schedule class/style on the item itself, plus its widened end', () => {
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'], // display end Sat May 9
      id_col: ['r1'],
      projected_col: ['2026-05-11'], // display end Tue May 12
    }
    const result = buildItemsAndGroups(config, data)
    // The real item's own start/end are untouched (unwidened) — widening is
    // applied by the caller (LiveTimeline), conditionally on the toggle.
    expect(result.items[0].start).toEqual(new Date(2026, 4, 4))
    expect(result.items[0].end).toEqual(new Date(2026, 4, 9))
    expect(result.items[0].className).toBe('has-projection-behind')
    expect(result.items[0].style).toContain('--projection-ratio: 62.5%;')
    // --planned-right (here 37.5% = 100% - 62.5% realRatio) pulls the main
    // card back from the widened box's new right edge, leaving room for the
    // overage strip above it — see App.css's has-projection-behind::before.
    expect(result.widenedByItemId.get('r1')).toEqual({
      end: new Date(2026, 4, 12),
      style: '--projection-ratio: 62.5%; --planned-right: 37.5%;',
    })
  })

  test('a row projected to finish early gets the ahead-of-schedule overlay, and no widened end', () => {
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
      projected_col: ['2026-05-05'],
    }
    const result = buildItemsAndGroups(config, data)
    expect(result.items[0].className).toBe('has-projection-ahead')
    expect(result.widenedByItemId.has('r1')).toBe(false)
  })

  test('the ahead overlay combines with an existing has-progress class rather than overwriting it', () => {
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
      projected_col: ['2026-05-05'],
    }
    const result = buildItemsAndGroups(
      { ...config, progressColumn: 'progress_col' },
      { ...data, progress_col: [0.5] },
    )
    expect(result.items[0].className).toBe('has-progress has-projection-ahead')
    expect(result.items[0].style).toContain('--progress: 50%;')
    expect(result.items[0].style).toContain('--projection-ratio: 40%;')
  })

  test('the behind overlay also combines with an existing has-progress class', () => {
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
      projected_col: ['2026-05-11'],
    }
    const result = buildItemsAndGroups(
      { ...config, progressColumn: 'progress_col' },
      { ...data, progress_col: [0.5] },
    )
    expect(result.items[0].className).toBe('has-progress has-projection-behind')
    expect(result.items[0].style).toContain('--progress: 50%;')
    expect(result.items[0].style).toContain('--projection-ratio: 62.5%;')
  })

  test('widenedByItemId rescales the progress fill so its absolute position stays anchored', () => {
    // The fill is a % of the item's own (always-visible) width. Widening the
    // box to include the overrun without rescaling would shrink the fill's
    // absolute position even though the progress value didn't change -
    // 50% * 62.5% (the real portion's share of the widened box) = 31.25%.
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
      projected_col: ['2026-05-11'],
    }
    const result = buildItemsAndGroups(
      { ...config, progressColumn: 'progress_col' },
      { ...data, progress_col: [0.5] },
    )
    const widened = result.widenedByItemId.get('r1')
    expect(widened?.style).toContain('--progress: 31.25%;')
    expect(widened?.style).toContain('--projection-ratio: 62.5%;')
  })

  test('widenedByItemId always carries --planned-right, even with no progress value to rescale', () => {
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
      projected_col: ['2026-05-11'],
    }
    const result = buildItemsAndGroups(config, data)
    const style = result.widenedByItemId.get('r1')?.style
    expect(style).toContain('--planned-right: 37.5%;')
    expect(style).not.toContain('--progress:')
  })

  test('no projectedEndColumn configured: no overlay class/style and no widened end', () => {
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(
      { startDate: 'start_col', endDate: 'end_col', idColumn: 'id_col' },
      data,
    )
    expect(result.items[0].className).toBeUndefined()
    expect(result.items[0].style).toBeUndefined()
    expect(result.widenedByItemId.size).toBe(0)
  })

  test('an unparseable projected-end cell leaves the item without an overlay', () => {
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
      projected_col: ['garbage'],
    }
    const result = buildItemsAndGroups(config, data)
    expect(result.items[0].className).toBeUndefined()
    expect(result.widenedByItemId.size).toBe(0)
  })
})

describe('resolveActualOverlay', () => {
  test('both dates present: a span from the actual start through the day after the projected actual end', () => {
    expect(resolveActualOverlay('2026-05-04', '2026-05-11')).toEqual({
      start: new Date(2026, 4, 4),
      end: new Date(2026, 4, 12),
    })
  })

  test('missing actual start: no overlay', () => {
    expect(resolveActualOverlay(null, '2026-05-11')).toBeNull()
    expect(resolveActualOverlay(undefined, '2026-05-11')).toBeNull()
  })

  test('missing projected actual end: no overlay', () => {
    expect(resolveActualOverlay('2026-05-04', null)).toBeNull()
    expect(resolveActualOverlay('2026-05-04', undefined)).toBeNull()
  })

  test('unparseable values: no overlay', () => {
    expect(resolveActualOverlay('garbage', '2026-05-11')).toBeNull()
    expect(resolveActualOverlay('2026-05-04', 'garbage')).toBeNull()
  })

  test('projected actual end before actual start: degenerate span, no overlay', () => {
    expect(resolveActualOverlay('2026-05-11', '2026-05-04')).toBeNull()
  })
})

describe('resolveActualOverlayWidening', () => {
  // A 5-day display span: Mon May 4 -> Sat May 9, 2026 (= dayBoundDisplaySpan
  // of raw dates May 4 -> May 8).
  const span = { start: new Date(2026, 4, 4), end: new Date(2026, 4, 9) }
  // Well before every overlay used below, so --actual-elapsed-ratio clamps
  // to 0% in every test that isn't specifically exercising it — keeps the
  // planned-left/right/projection assertions focused on what they're
  // actually testing. Elapsed-ratio clamping itself is covered separately.
  const past = new Date(2000, 0, 1)

  test('actual start earlier and projected actual end later: widens both edges, with insets for the real planned portion', () => {
    // Overlay: Mon Apr 27 -> display end Wed May 13 (raw May 12 + 1).
    // Widened box: Apr 27 -> May 13 (16 days). Planned (May 4 -> May 9) sits
    // 7 days in from the left (43.75%) and 4 days short of the right (25%).
    const overlay = { start: new Date(2026, 3, 27), end: new Date(2026, 4, 13) }
    const widened = resolveActualOverlayWidening(span, overlay, null, null, undefined, past)
    expect(widened.start).toEqual(overlay.start)
    expect(widened.end).toEqual(overlay.end)
    expect(widened.style).toContain('--planned-left: 43.75%;')
    expect(widened.style).toContain('--planned-right: 25%;')
    // The actual strip itself spans the whole widened box here (overlay IS
    // what defines startMs/endMs), so its own insets are 0.
    expect(widened.style).toContain('--actual-left: 0%;')
    expect(widened.style).toContain('--actual-right: 0%;')
  })

  test('overlay fully inside the planned span: widened box equals the planned span, actual strip insets reflect where it sits', () => {
    const overlay = { start: new Date(2026, 4, 5), end: new Date(2026, 4, 8) }
    const widened = resolveActualOverlayWidening(span, overlay, null, null, undefined, past)
    expect(widened.start).toEqual(span.start)
    expect(widened.end).toEqual(span.end)
    expect(widened.style).toBe(
      '--planned-left: 0%; --planned-right: 0%; --actual-left: 20%; --actual-right: 20%; --actual-elapsed-ratio: 0%;',
    )
  })

  test('appends to an existing base style rather than replacing it', () => {
    const overlay = { start: new Date(2026, 4, 5), end: new Date(2026, 4, 8) }
    const widened = resolveActualOverlayWidening(
      span,
      overlay,
      null,
      null,
      '--item-color: #f00;',
      past,
    )
    expect(widened.style).toBe(
      '--item-color: #f00; --planned-left: 0%; --planned-right: 0%; --actual-left: 20%; --actual-right: 20%; --actual-elapsed-ratio: 0%;',
    )
  })

  test('a progress value computes --progress-point as an absolute percentage of the widened box', () => {
    // Overlay widens left by 7 days and right by 4 days (same as the first
    // test above): planned sits at 43.75%-75% of the 16-day union box.
    // 50% progress through the planned portion (31.25 points wide) lands at
    // 43.75 + 0.5*31.25 = 59.375%.
    const overlay = { start: new Date(2026, 3, 27), end: new Date(2026, 4, 13) }
    const widened = resolveActualOverlayWidening(span, overlay, null, 50, undefined, past)
    expect(widened.style).toContain('--progress-point: 59.375%;')
  })

  test('no progress value: no --progress-point in the style', () => {
    const overlay = { start: new Date(2026, 4, 5), end: new Date(2026, 4, 8) }
    const widened = resolveActualOverlayWidening(span, overlay, null, null, undefined, past)
    expect(widened.style).not.toContain('--progress-point')
  })

  test('composes a behind-schedule projection into the same union box, recomputing its ratio and adding a right-inset for the overrun stripe', () => {
    // Projected completion: last day Mon May 18 -> display end Tue May 19
    // (further right than the actual-overlay's own May 13 end).
    const overlay = { start: new Date(2026, 3, 27), end: new Date(2026, 4, 13) }
    const projection = resolveProjection(span, '2026-05-18')
    const widened = resolveActualOverlayWidening(span, overlay, projection, null, undefined, past)
    // Union: Apr 27 -> May 19 (22 days). Planned (May 4 -> May 9) sits 7
    // days in (31.818...%) and 10 days short of the right (45.454...%).
    expect(widened.start).toEqual(new Date(2026, 3, 27))
    expect(widened.end).toEqual(new Date(2026, 4, 19))
    expect(widened.style).toContain('--planned-left: 31.818181818181817%;')
    expect(widened.style).toContain('--planned-right: 45.45454545454545%;')
    // --projection-ratio marks the real end (May 9) within the union box;
    // --projection-end-right insets the stripe back from the union's right
    // edge (May 19) to the projected end (also May 19 here) -- 0%, since
    // the projection IS what pushed the union that far right.
    expect(widened.style).toContain('--projection-ratio: 54.54545454545454%;')
    expect(widened.style).toContain('--projection-end-right: 0%;')
  })

  test('composes an ahead-of-schedule projection, recomputing its ratio relative to the union box', () => {
    const overlay = { start: new Date(2026, 3, 27), end: new Date(2026, 4, 13) }
    const projection = resolveProjection(span, '2026-05-05') // ahead: display end May 6
    const widened = resolveActualOverlayWidening(span, overlay, projection, null, undefined, past)
    // Union stays Apr 27 -> May 13 (16 days) -- the ahead projection (May 6)
    // never extends past what the actual-overlay already covers.
    expect(widened.end).toEqual(new Date(2026, 4, 13))
    // May 6 is 9 days after the union start (Apr 27), i.e. 9/16 = 56.25%.
    expect(widened.style).toContain('--projection-ratio: 56.25%;')
    expect(widened.style).not.toContain('--projection-end-right')
  })

  test('actual-overlay extends further right than the projected end: the overrun stripe stops short of the union edge', () => {
    // Projected completion ends well before the actual-overlay's own end.
    const overlay = { start: new Date(2026, 4, 4), end: new Date(2026, 4, 20) } // ends May 20
    const projection = resolveProjection(span, '2026-05-11') // behind: display end May 12
    const widened = resolveActualOverlayWidening(span, overlay, projection, null, undefined, past)
    // Union: May 4 -> May 20 (16 days). Real end (May 9) is 5 days in = 31.25%.
    expect(widened.end).toEqual(new Date(2026, 4, 20))
    expect(widened.style).toContain('--projection-ratio: 31.25%;')
    // Projected end (May 12) is 8 days short of the union's right edge
    // (May 20) out of 16 total = 50%.
    expect(widened.style).toContain('--projection-end-right: 50%;')
  })

  describe('--actual-elapsed-ratio', () => {
    // A plain 4-day overlay, no widening beyond the planned span, to keep
    // the elapsed-ratio math isolated from the union-box insets above.
    const overlay = { start: new Date(2026, 4, 5), end: new Date(2026, 4, 9) }

    test('now before the overlay start: clamped to 0%, nothing elapsed yet', () => {
      const widened = resolveActualOverlayWidening(
        span,
        overlay,
        null,
        null,
        undefined,
        new Date(2026, 4, 1),
      )
      expect(widened.style).toContain('--actual-elapsed-ratio: 0%;')
    })

    test('now after the overlay end: clamped to 100%, fully elapsed', () => {
      const widened = resolveActualOverlayWidening(
        span,
        overlay,
        null,
        null,
        undefined,
        new Date(2026, 4, 30),
      )
      expect(widened.style).toContain('--actual-elapsed-ratio: 100%;')
    })

    test('now partway through the overlay: a fraction of the strip, not the outer box', () => {
      // 1 day into a 4-day overlay = 25%, regardless of how much wider the
      // outer (widened) box might otherwise be.
      const widened = resolveActualOverlayWidening(
        span,
        overlay,
        null,
        null,
        undefined,
        new Date(2026, 4, 6),
      )
      expect(widened.style).toContain('--actual-elapsed-ratio: 25%;')
    })
  })
})

describe('buildItemsAndGroups actual-dates overlay', () => {
  const config = {
    startDate: 'start_col',
    endDate: 'end_col',
    idColumn: 'id_col',
    actualStartColumn: 'actual_start_col',
    projectedActualEndColumn: 'projected_actual_end_col',
  }

  test('both columns configured and present: has-actual-overlay class, no extra item, and a widenedByActualId entry', () => {
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
      actual_start_col: ['2026-05-05'],
      projected_actual_end_col: ['2026-05-11'],
    }
    const result = buildItemsAndGroups(config, data)
    // No separate DataItem — see resolveActualOverlay's doc comment for why
    // a second type:'background' item couldn't reliably track its own row.
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      id: 'r1',
      className: 'has-actual-overlay',
      // The main item's own start/end are untouched (unwidened) — widening
      // is applied by the caller (LiveTimeline), conditionally on the toggle.
      start: new Date(2026, 4, 4),
      end: new Date(2026, 4, 9),
    })
    const widened = result.widenedByActualId.get('r1')
    expect(widened?.start).toEqual(new Date(2026, 4, 4)) // actual start (May 5) is after planned start, so unchanged
    expect(widened?.end).toEqual(new Date(2026, 4, 12)) // projected actual end (May 11) display end
  })

  test('only one of the two columns configured: no overlay class and no widenedByActualId entry', () => {
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
      actual_start_col: ['2026-05-05'],
    }
    const result = buildItemsAndGroups(
      { ...config, projectedActualEndColumn: undefined },
      data,
    )
    expect(result.items[0].className).toBeUndefined()
    expect(result.widenedByActualId.size).toBe(0)
  })

  test('neither column configured: no overlay class and no widenedByActualId entry', () => {
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(
      { startDate: 'start_col', endDate: 'end_col', idColumn: 'id_col' },
      data,
    )
    expect(result.items[0].className).toBeUndefined()
    expect(result.widenedByActualId.size).toBe(0)
  })

  test('columns configured but the row has no actual-date values: no overlay class and no widenedByActualId entry', () => {
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
      actual_start_col: [null],
      projected_actual_end_col: [null],
    }
    const result = buildItemsAndGroups(config, data)
    expect(result.items[0].className).toBeUndefined()
    expect(result.widenedByActualId.size).toBe(0)
  })

  test('multi-group row: each leaf item gets its own widenedByActualId entry', () => {
    const data = {
      start_col: ['2026-05-04'],
      end_col: ['2026-05-08'],
      id_col: ['r1'],
      group_col: ['Alice'],
      actual_start_col: ['2026-05-05'],
      projected_actual_end_col: ['2026-05-11'],
    }
    const result = buildItemsAndGroups({ ...config, group: 'group_col' }, data)
    const item = result.items[0]
    expect(result.widenedByActualId.has(String(item.id))).toBe(true)
  })
})

describe('buildPathsForRow', () => {
  test('all single values → one path', () => {
    const paths = buildPathsForRow([
      { values: ['NA'], wasMulti: false },
      { values: ['Alpha'], wasMulti: false },
      { values: ['Alice'], wasMulti: false },
    ])
    expect(paths).toEqual([['NA', 'Alpha', 'Alice']])
  })

  test('single × multi produces one path per value in the multi cell', () => {
    // team=A (single), assignee=[alice,bob] (multi) → 2 paths, both under A
    const paths = buildPathsForRow([
      { values: ['Team A'], wasMulti: false },
      { values: ['Alice', 'Bob'], wasMulti: true },
    ])
    expect(paths).toEqual([
      ['Team A', 'Alice'],
      ['Team A', 'Bob'],
    ])
  })

  test('multi × multi produces the full cartesian product', () => {
    // team=[A,B], assignee=[alice,bob] → 4 paths
    const paths = buildPathsForRow([
      { values: ['Team A', 'Team B'], wasMulti: true },
      { values: ['Alice', 'Bob'], wasMulti: true },
    ])
    expect(paths).toEqual([
      ['Team A', 'Alice'],
      ['Team A', 'Bob'],
      ['Team B', 'Alice'],
      ['Team B', 'Bob'],
    ])
  })

  test('uneven multi lengths still produce the full cartesian product', () => {
    // team=[A,B,C], assignee=[alice,bob] → 3×2 = 6 paths, nothing dropped
    const paths = buildPathsForRow([
      { values: ['A', 'B', 'C'], wasMulti: true },
      { values: ['alice', 'bob'], wasMulti: true },
    ])
    expect(paths).toHaveLength(6)
    expect(paths).toEqual([
      ['A', 'alice'],
      ['A', 'bob'],
      ['B', 'alice'],
      ['B', 'bob'],
      ['C', 'alice'],
      ['C', 'bob'],
    ])
  })

  test('three levels of multi-values expand correctly', () => {
    // region=[NA,EU] × team=[A,B] × person=[alice,bob] → 8 paths
    const paths = buildPathsForRow([
      { values: ['NA', 'EU'], wasMulti: true },
      { values: ['A', 'B'], wasMulti: true },
      { values: ['alice', 'bob'], wasMulti: true },
    ])
    expect(paths).toHaveLength(8)
  })

  test('any empty cell drops the row', () => {
    const paths = buildPathsForRow([
      { values: ['A'], wasMulti: false },
      { values: [], wasMulti: false },
    ])
    expect(paths).toEqual([])
  })

  test('empty input yields no paths', () => {
    expect(buildPathsForRow([])).toEqual([])
  })
})

describe('buildItemsAndGroups — multi-level', () => {
  const config = {
    startDate: 'start_col',
    endDate: 'end_col',
    group: ['team_col', 'person_col'],
    label: 'label_col',
    idColumn: 'id_col',
  }

  test('two levels emit parent + leaf groups with nestedGroups wired up', () => {
    const data = {
      start_col: ['2026-05-01', '2026-05-01'],
      end_col: ['2026-05-08', '2026-05-08'],
      team_col: ['Alpha', 'Beta'],
      person_col: ['Alice', 'Bob'],
      label_col: ['T1', 'T2'],
      id_col: ['r1', 'r2'],
    }
    const result = buildItemsAndGroups(config, data)

    // Two items, each placed in its leaf group
    expect(result.items.map((i) => i.group).sort()).toEqual([
      'Alpha|Alice',
      'Beta|Bob',
    ])

    // Four groups: two parents (Alpha, Beta) + two leaves
    expect(result.groups.map((g) => g.id).sort()).toEqual([
      'Alpha',
      'Alpha|Alice',
      'Beta',
      'Beta|Bob',
    ])

    const alpha = result.groups.find((g) => g.id === 'Alpha')!
    expect(alpha.content).toBe('Alpha')
    expect(alpha.nestedGroups).toEqual(['Alpha|Alice'])

    const alphaAlice = result.groups.find((g) => g.id === 'Alpha|Alice')!
    expect(alphaAlice.content).toBe('Alice')
    expect(alphaAlice.nestedGroups).toBeUndefined()
  })

  test('siblings sharing a parent share one parent row', () => {
    const data = {
      start_col: ['2026-05-01', '2026-05-01'],
      end_col: ['2026-05-08', '2026-05-08'],
      team_col: ['Alpha', 'Alpha'],
      person_col: ['Alice', 'Bob'],
      label_col: ['T1', 'T2'],
      id_col: ['r1', 'r2'],
    }
    const result = buildItemsAndGroups(config, data)
    const alpha = result.groups.find((g) => g.id === 'Alpha')!
    expect(alpha.nestedGroups).toEqual(['Alpha|Alice', 'Alpha|Bob'])
  })

  test('multi-value cells at multiple levels fan out cartesian-style', () => {
    // Item with two teams and two assignees: one row, four leaf lanes.
    // The item appears under every combination of team × assignee.
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      team_col: [['Alpha', 'Beta']],
      person_col: [['Alice', 'Bob']],
      label_col: ['Cross-team'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(config, data)
    expect(result.items).toHaveLength(4)
    expect(result.items.map((i) => i.group).sort()).toEqual([
      'Alpha|Alice',
      'Alpha|Bob',
      'Beta|Alice',
      'Beta|Bob',
    ])
  })

  test('nested children are sorted alphabetically by content', () => {
    const data = {
      start_col: ['2026-05-01', '2026-05-01', '2026-05-01'],
      end_col: ['2026-05-08', '2026-05-08', '2026-05-08'],
      team_col: ['Alpha', 'Alpha', 'Alpha'],
      person_col: ['Zach', 'Alice', 'Mike'],
      label_col: ['', '', ''],
      id_col: ['r1', 'r2', 'r3'],
    }
    const result = buildItemsAndGroups(config, data)
    const alpha = result.groups.find((g) => g.id === 'Alpha')!
    expect(alpha.nestedGroups).toEqual([
      'Alpha|Alice',
      'Alpha|Mike',
      'Alpha|Zach',
    ])
  })

  test('three levels of nesting build a full chain', () => {
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      region_col: ['NA'],
      team_col: ['Alpha'],
      person_col: ['Alice'],
      label_col: ['T'],
      id_col: ['r1'],
    }
    const result = buildItemsAndGroups(
      {
        startDate: 'start_col',
        endDate: 'end_col',
        group: ['region_col', 'team_col', 'person_col'],
        label: 'label_col',
        idColumn: 'id_col',
      },
      data,
    )
    expect(result.groups.map((g) => g.id).sort()).toEqual([
      'NA',
      'NA|Alpha',
      'NA|Alpha|Alice',
    ])
    const na = result.groups.find((g) => g.id === 'NA')!
    expect(na.nestedGroups).toEqual(['NA|Alpha'])
    const naAlpha = result.groups.find((g) => g.id === 'NA|Alpha')!
    expect(naAlpha.nestedGroups).toEqual(['NA|Alpha|Alice'])
    // Parents emitted before leaves (stable order for debugging).
    const ids = result.groups.map((g) => g.id)
    expect(ids.indexOf('NA')).toBeLessThan(ids.indexOf('NA|Alpha'))
    expect(ids.indexOf('NA|Alpha')).toBeLessThan(ids.indexOf('NA|Alpha|Alice'))
  })

  test('item id encodes the full leaf path so siblings are unique per parent', () => {
    // Same person under different teams must not collide.
    const data = {
      start_col: ['2026-05-01', '2026-05-01'],
      end_col: ['2026-05-08', '2026-05-08'],
      team_col: ['Alpha', 'Beta'],
      person_col: ['Alice', 'Alice'],
      label_col: ['A1', 'A2'],
      id_col: ['r1', 'r2'],
    }
    const result = buildItemsAndGroups(config, data)
    expect(result.items.map((i) => i.id).sort()).toEqual([
      'r1|Alpha|Alice',
      'r2|Beta|Alice',
    ])
  })
})

describe('compareGroupIds', () => {
  test('orders lanes by full path, so lanes under one parent stay together', () => {
    const ids = ['Beta|Alice', 'Alpha|Zed', 'Alpha|Bob', 'Beta|Aaron']
    expect([...ids].sort(compareGroupIds)).toEqual([
      'Alpha|Bob',
      'Alpha|Zed',
      'Beta|Aaron',
      'Beta|Alice',
    ])
  })

  test('honors escaped pipes inside a segment', () => {
    expect(compareGroupIds('A\\|B|x', 'A|y')).toBeGreaterThan(0)
  })
})

describe('blocked-by index', () => {
  const base = {
    startDate: 'start_col',
    endDate: 'end_col',
    label: 'label_col',
    // The record id and the Jira key are different columns on purpose: blockers
    // must resolve by the key, never by the record id.
    idColumn: 'id_col',
    keyColumn: 'key_col',
    blockedByColumn: 'blocked_col',
  }
  const data = {
    start_col: ['2026-05-01', '2026-05-11', 'not a date'],
    end_col: ['2026-05-08', '2026-05-18', 'nope'],
    label_col: ['Auth', 'Checkout', 'Broken'],
    id_col: ['rec-1', 'rec-2', 'rec-3'],
    key_col: ['PLAT-1', 'PLAT-2', 'PLAT-3'],
    blocked_col: [[], ['PLAT-1', 'PLAT-3'], []],
  }

  test('indexes each row by its key with its span, label and blockers', () => {
    const { blockers } = buildItemsAndGroups(base, data)
    expect(blockers.rows.get('PLAT-2')).toMatchObject({ label: 'Checkout' })
    expect(blockers.rows.get('PLAT-2')!.start.getDate()).toBe(11)
    expect(blockers.blockedBy.get('PLAT-2')).toEqual(['PLAT-1', 'PLAT-3'])
    expect(blockers.blockedBy.has('PLAT-1')).toBe(false)
  })

  test('record ids are not keys: a blocker value equal to a record id does not resolve', () => {
    const { blockers } = buildItemsAndGroups(base, data)
    expect(blockers.rows.has('rec-1')).toBe(false)
  })

  test('a row that never gets an item (bad dates) is not a resolvable blocker', () => {
    const { blockers } = buildItemsAndGroups(base, data)
    expect(blockers.rows.has('PLAT-3')).toBe(false)
  })

  test('accepts a JSON-array string cell as well as an array, and trims whitespace on both sides', () => {
    const { blockers } = buildItemsAndGroups(base, {
      ...data,
      key_col: [' PLAT-1 ', 'PLAT-2', 'PLAT-3'],
      blocked_col: ['', '[" PLAT-1"]', ''],
    })
    expect(blockers.rows.has('PLAT-1')).toBe(true)
    expect(blockers.blockedBy.get('PLAT-2')).toEqual(['PLAT-1'])
  })

  test('a row in several lanes keeps every rendered item id and maps each back to its key', () => {
    const { blockers } = buildItemsAndGroups(
      { ...base, group: 'who_col' },
      { ...data, who_col: [['Alice', 'Bob'], 'Alice', 'Alice'] },
    )
    expect(blockers.itemIdsByKey.get('PLAT-1')).toEqual(['rec-1|Alice', 'rec-1|Bob'])
    expect(blockers.keyByItemId.get('rec-1|Bob')).toBe('PLAT-1')
    expect(blockers.itemIdsByKey.get('PLAT-2')).toEqual(['rec-2|Alice'])
  })

  test('blockers do not need a row id column, only a key column', () => {
    const { blockers } = buildItemsAndGroups({ ...base, idColumn: undefined }, data)
    expect(blockers.rows.size).toBe(2)
    expect(blockers.blockedBy.get('PLAT-2')).toEqual(['PLAT-1', 'PLAT-3'])
  })

  test('without a key column there is nothing for blockers to refer to', () => {
    const { blockers } = buildItemsAndGroups({ ...base, keyColumn: undefined }, data)
    expect(blockers.rows.size).toBe(0)
    expect(blockers.blockedBy.size).toBe(0)
  })

  test('Blocking is read from its own column and never mirrored from Blocked-by', () => {
    const { blockers } = buildItemsAndGroups(
      { ...base, blockingColumn: 'blocking_col' },
      // PLAT-1 lists PLAT-2 as blocked; PLAT-2's Blocked-by lists PLAT-1 and
      // PLAT-3. Nothing is derived either way: each map is just its column.
      { ...data, blocking_col: [['PLAT-2'], [], []] },
    )
    expect(blockers.blocking.get('PLAT-1')).toEqual(['PLAT-2'])
    expect(blockers.blocking.has('PLAT-2')).toBe(false)
    expect(blockers.blockedBy.get('PLAT-2')).toEqual(['PLAT-1', 'PLAT-3'])
  })

  test('a Blocking column alone (no Blocked-by) still builds the index', () => {
    const { blockers } = buildItemsAndGroups(
      { ...base, blockedByColumn: undefined, blockingColumn: 'blocking_col' },
      { ...data, blocking_col: ['["PLAT-2"]', '', ''] },
    )
    expect(blockers.blockedBy.size).toBe(0)
    expect(blockers.blocking.get('PLAT-1')).toEqual(['PLAT-2'])
  })

  test('Relates-to is read one direction only, deduped, with self-links dropped', () => {
    const { blockers } = buildItemsAndGroups(
      { ...base, relatesToColumn: 'relates_col' },
      {
        ...data,
        // PLAT-1 lists PLAT-2 (twice) and itself; PLAT-2 lists nothing.
        relates_col: [['PLAT-2', 'PLAT-1', 'PLAT-2'], [], []],
      },
    )
    expect(blockers.relatesTo.get('PLAT-1')).toEqual(['PLAT-2'])
    expect(blockers.relatesTo.has('PLAT-2')).toBe(false)
  })

  test('a Relates-to column alone (no blocker columns) still builds the index', () => {
    const { blockers } = buildItemsAndGroups(
      { ...base, blockedByColumn: undefined, relatesToColumn: 'relates_col' },
      { ...data, relates_col: ['["PLAT-2"]', '', ''] },
    )
    expect(blockers.relatesTo.get('PLAT-1')).toEqual(['PLAT-2'])
  })

  test('Relates-to needs a key column', () => {
    const { blockers } = buildItemsAndGroups(
      { ...base, keyColumn: undefined, relatesToColumn: 'relates_col' },
      { ...data, relates_col: [['PLAT-2'], [], []] },
    )
    expect(blockers.relatesTo.size).toBe(0)
  })

  test('without a blocked-by column the index only carries keys and item ids', () => {
    const { blockers } = buildItemsAndGroups({ ...base, blockedByColumn: undefined }, data)
    expect(blockers.blockedBy.size).toBe(0)
    expect(blockers.rows.size).toBe(2)
  })
})
