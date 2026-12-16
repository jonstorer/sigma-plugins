import { describe, expect, test, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'

// Mock vis-timeline's Timeline constructor so we don't drive heavy DOM work
// in jsdom. We just need the LiveTimeline component to render and the empty-
// state branches to show the right header copy.
vi.mock('vis-timeline/esnext', async () => {
  const actual =
    await vi.importActual<typeof import('vis-timeline/esnext')>(
      'vis-timeline/esnext',
    )
  return {
    ...actual,
    Timeline: vi.fn().mockImplementation(() => ({
      destroy: vi.fn(),
      setGroups: vi.fn(),
      setOptions: vi.fn(),
      on: vi.fn(),
      off: vi.fn(),
      setWindow: vi.fn(),
      getWindow: vi.fn(() => ({ start: new Date(2026, 5, 1), end: new Date(2026, 6, 1) })),
      getEventProperties: vi.fn(() => ({ item: undefined })),
      setSelection: vi.fn(),
      getSelection: vi.fn(() => []),
    })),
  }
})

import { DataSet } from 'vis-data'
import { Timeline } from 'vis-timeline/esnext'
import { LiveTimeline } from './LiveTimeline'
import { SOURCE } from './editorPanel'

type CapturedOptions = {
  editable: { updateTime: boolean; updateGroup: boolean }
  itemsAlwaysDraggable: { item: boolean; range: boolean }
  snap: unknown
  groupTemplate: (group: { id: string; content: string }) => HTMLElement
  onMove: (
    item: {
      id: unknown
      start: Date
      end: Date | null
      group?: unknown
      type?: string
    },
    callback: (item: unknown) => void,
  ) => void
  onMoving: (
    item: {
      id: unknown
      start: Date
      end: Date | null
      group?: unknown
      type?: string
    },
    callback: (item: unknown) => void,
  ) => void
}

// LiveTimeline calls `new Timeline(container, items, groups, options)`, but
// vis-timeline's constructor type only declares 3 params, so the options live
// at index 3 of an untyped-length tuple — widen to unknown[] to read it.
const lastTimelineOptions = () =>
  (vi.mocked(Timeline).mock.calls.at(-1)! as unknown[])[3] as CapturedOptions

const lastTimelineInstance = () =>
  vi.mocked(Timeline).mock.results.at(-1)!.value as {
    setOptions: ReturnType<typeof vi.fn>
    setGroups: ReturnType<typeof vi.fn>
    on: ReturnType<typeof vi.fn>
    off: ReturnType<typeof vi.fn>
    setWindow: ReturnType<typeof vi.fn>
    getWindow: ReturnType<typeof vi.fn>
    getEventProperties: ReturnType<typeof vi.fn>
    setSelection: ReturnType<typeof vi.fn>
    getSelection: ReturnType<typeof vi.fn>
  }

// Pull the callback LiveTimeline registered for a given Timeline event.
const lastEventHandler = (event: string) => {
  const call = lastTimelineInstance()
    .on.mock.calls.findLast((c) => c[0] === event)
  return call?.[1] as
    | ((props: { items?: unknown[]; item?: unknown }) => void)
    | undefined
}

const oneRowConfig = {
  [SOURCE]: 'element-1',
  startDate: 'start_col',
  endDate: 'end_col',
  label: 'label_col',
  idColumn: 'id_col',
}
const oneRowData = {
  start_col: ['2026-05-01'],
  end_col: ['2026-05-08'],
  label_col: ['T'],
  id_col: ['r1'],
}

describe('LiveTimeline', () => {
  test('prompts for a data source when none configured', () => {
    const { getByText } = render(
      <LiveTimeline config={null} data={undefined} />,
    )
    expect(getByText(/Pick a data source/i)).toBeInTheDocument()
  })

  test('prompts for required columns when source is set but cols are not', () => {
    const { getByText } = render(
      <LiveTimeline
        config={{ [SOURCE]: 'element-1' }}
        data={undefined}
      />,
    )
    expect(getByText(/Pick Start and End columns/i)).toBeInTheDocument()
  })

  test('reports just an item count when no group columns configured', () => {
    const config = {
      [SOURCE]: 'element-1',
      startDate: 'start_col',
      endDate: 'end_col',
      label: 'label_col',
      idColumn: 'id_col',
    }
    const data = {
      start_col: ['2026-05-01', '2026-05-08'],
      end_col: ['2026-05-08', '2026-05-15'],
      label_col: ['T1', 'T2'],
      id_col: ['r1', 'r2'],
    }
    const { getByText } = render(
      <LiveTimeline config={config} data={data} />,
    )
    expect(getByText(/^2 items\.$/)).toBeInTheDocument()
  })

  test('reports item and lane counts when fully configured', () => {
    const config = {
      [SOURCE]: 'element-1',
      startDate: 'start_col',
      endDate: 'end_col',
      group: 'group_col',
      label: 'label_col',
      idColumn: 'id_col',
    }
    const data = {
      start_col: ['2026-05-01', '2026-05-01', '2026-05-15'],
      end_col: ['2026-05-08', '2026-05-08', '2026-05-22'],
      group_col: ['Alice', 'Bob', 'Alice'],
      label_col: ['T1', 'T2', 'T3'],
      id_col: ['r1', 'r2', 'r3'],
    }
    const { getByText } = render(
      <LiveTimeline config={config} data={data} />,
    )
    expect(getByText(/3 items across 2 lanes/i)).toBeInTheDocument()
  })

  test('uses singular wording for one item / one lane', () => {
    const config = {
      [SOURCE]: 'element-1',
      startDate: 'start_col',
      endDate: 'end_col',
      group: 'group_col',
      label: 'label_col',
      idColumn: 'id_col',
    }
    const data = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      group_col: ['Alice'],
      label_col: ['T'],
      id_col: ['r1'],
    }
    const { getByText } = render(
      <LiveTimeline config={config} data={data} />,
    )
    expect(getByText(/1 item across 1 lane\./i)).toBeInTheDocument()
  })
})

describe('LiveTimeline projection toggle', () => {
  test('hides the checkbox when no projectedEndColumn is configured', () => {
    const { getByLabelText, queryByLabelText } = render(
      <LiveTimeline config={oneRowConfig} data={oneRowData} />,
    )
    fireEvent.click(getByLabelText(/display settings/i))
    expect(queryByLabelText(/show projected completion/i)).not.toBeInTheDocument()
  })

  test('shows the checkbox, unchecked by default, when projectedEndColumn is configured', () => {
    const { getByLabelText, container } = render(
      <LiveTimeline
        config={{ ...oneRowConfig, projectedEndColumn: 'projected_col' }}
        data={{ ...oneRowData, projected_col: ['2026-05-11'] }}
      />,
    )
    fireEvent.click(getByLabelText(/display settings/i))
    const checkbox = getByLabelText(/show projected completion/i)
    expect(checkbox).not.toBeChecked()
    expect(container.querySelector('.timeline-host')).not.toHaveClass(
      'show-projection',
    )
  })

  test('toggling with an ahead-of-schedule row only flips a CSS class — the real item is untouched', () => {
    // Weekends resync on every pass of this effect regardless (unrelated
    // noise — see PR #22), so this scopes its assertion to the real item's
    // own id rather than asserting zero DataSet calls overall.
    const { getByLabelText, container } = render(
      <LiveTimeline
        config={{ ...oneRowConfig, projectedEndColumn: 'projected_col' }}
        data={{ ...oneRowData, projected_col: ['2026-05-05'] }} // ahead of schedule
      />,
    )
    const host = container.querySelector('.timeline-host')!
    fireEvent.click(getByLabelText(/display settings/i))
    const checkbox = getByLabelText(/show projected completion/i)

    const addSpy = vi.spyOn(DataSet.prototype, 'add')
    const removeSpy = vi.spyOn(DataSet.prototype, 'remove')

    // Starts unchecked (off by default) — first click turns it on.
    fireEvent.click(checkbox)
    expect(checkbox).toBeChecked()
    expect(host).toHaveClass('show-projection')

    fireEvent.click(checkbox)
    expect(checkbox).not.toBeChecked()
    expect(host).not.toHaveClass('show-projection')

    expect(removeSpy).not.toHaveBeenCalledWith('r1')
    expect(addSpy).not.toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ id: 'r1' })]),
    )

    addSpy.mockRestore()
    removeSpy.mockRestore()
  })

  test('toggling with a behind-schedule row widens/unwidens the item\'s own end in the DataSet', () => {
    // Unlike the ahead case, the behind overlay widens the item's actual
    // rendered end (see resolveProjection), so showing/hiding it genuinely
    // mutates the DataSet — this is the one case where the checkbox isn't
    // pure CSS. It's the SAME item id ('r1'), not a separate ghost.
    const { getByLabelText } = render(
      <LiveTimeline
        config={{ ...oneRowConfig, projectedEndColumn: 'projected_col' }}
        data={{ ...oneRowData, projected_col: ['2026-05-11'] }} // behind schedule
      />,
    )
    fireEvent.click(getByLabelText(/display settings/i))
    const checkbox = getByLabelText(/show projected completion/i)

    // Starts unchecked (off by default, real end) — first click turns it on,
    // widening to the projected display end.
    const addSpy = vi.spyOn(DataSet.prototype, 'add')
    fireEvent.click(checkbox)
    expect(addSpy).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ id: 'r1', end: new Date(2026, 4, 12) }),
      ]),
    )
    addSpy.mockRestore()

    const secondAddSpy = vi.spyOn(DataSet.prototype, 'add')
    fireEvent.click(checkbox)
    expect(secondAddSpy).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ id: 'r1', end: new Date(2026, 4, 9) }),
      ]),
    )
    secondAddSpy.mockRestore()
  })
})

describe('LiveTimeline actual-dates toggle', () => {
  const actualDatesConfig = {
    ...oneRowConfig,
    actualStartColumn: 'actual_start_col',
    projectedActualEndColumn: 'projected_actual_end_col',
  }
  const actualDatesData = {
    ...oneRowData,
    actual_start_col: ['2026-05-02'],
    projected_actual_end_col: ['2026-05-11'],
  }

  test('hides the checkbox unless both actual-dates columns are configured', () => {
    const { getByLabelText, queryByLabelText } = render(
      <LiveTimeline config={oneRowConfig} data={oneRowData} />,
    )
    fireEvent.click(getByLabelText(/display settings/i))
    expect(queryByLabelText(/show actual dates/i)).not.toBeInTheDocument()
  })

  test('hides the checkbox when only one actual-dates column is configured', () => {
    const { getByLabelText, queryByLabelText } = render(
      <LiveTimeline
        config={{ ...oneRowConfig, actualStartColumn: 'actual_start_col' }}
        data={actualDatesData}
      />,
    )
    fireEvent.click(getByLabelText(/display settings/i))
    expect(queryByLabelText(/show actual dates/i)).not.toBeInTheDocument()
  })

  test('shows the checkbox, unchecked by default, when both columns are configured', () => {
    const { getByLabelText } = render(
      <LiveTimeline config={actualDatesConfig} data={actualDatesData} />,
    )
    fireEvent.click(getByLabelText(/display settings/i))
    expect(getByLabelText(/show actual dates/i)).not.toBeChecked()
  })

  test('toggling widens/unwidens the item\'s own box in the DataSet, independent of the projection toggle', () => {
    // Unlike the old separate-DataItem design, the overlay is the SAME item
    // id ('r1'), widened — see resolveActualOverlayWidening's doc comment
    // for why a second DataItem couldn't reliably track the main item's own
    // (dynamically stacked) row.
    const { getByLabelText } = render(
      <LiveTimeline
        config={{ ...actualDatesConfig, projectedEndColumn: 'projected_col' }}
        data={{ ...actualDatesData, projected_col: ['2026-05-05'] }}
      />,
    )
    fireEvent.click(getByLabelText(/display settings/i))
    const actualCheckbox = getByLabelText(/show actual dates/i)
    const projectionCheckbox = getByLabelText(/show projected completion/i)
    // Both start unchecked (off by default) and projection is left alone
    // here, so this test isolates the actual-dates toggle's own behavior.
    expect(projectionCheckbox).not.toBeChecked()
    expect(actualCheckbox).not.toBeChecked()

    // actual_start_col (May 2) is after the planned start (May 1), so the
    // start is unchanged; projected_actual_end_col (May 11) widens the end
    // to its display end (May 12) while the toggle is on — unwidens back to
    // the real end (May 9) when turned off.
    const addSpy = vi.spyOn(DataSet.prototype, 'add')
    fireEvent.click(actualCheckbox)
    expect(actualCheckbox).toBeChecked()
    expect(addSpy).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ id: 'r1', end: new Date(2026, 4, 12) }),
      ]),
    )
    addSpy.mockRestore()

    const secondAddSpy = vi.spyOn(DataSet.prototype, 'add')
    fireEvent.click(actualCheckbox)
    expect(actualCheckbox).not.toBeChecked()
    expect(secondAddSpy).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ id: 'r1', end: new Date(2026, 4, 9) }),
      ]),
    )
    secondAddSpy.mockRestore()
  })

  test('hiding Source A also removes the item (and its overlay styling) from the DataSet', () => {
    const { getByLabelText } = render(
      <LiveTimeline config={actualDatesConfig} data={actualDatesData} />,
    )
    fireEvent.click(getByLabelText(/display settings/i))
    fireEvent.click(getByLabelText(/show actual dates/i))

    const removeSpy = vi.spyOn(DataSet.prototype, 'remove')
    fireEvent.click(getByLabelText(/show source a/i))
    expect(removeSpy).toHaveBeenCalledWith(expect.arrayContaining(['r1']))
    removeSpy.mockRestore()
  })
})

describe('LiveTimeline source visibility toggles', () => {
  const twoSourceConfig = {
    ...oneRowConfig,
    group: 'group_col',
    sourceB: 'element-b',
    startDateB: 'start_b',
    endDateB: 'end_b',
    groupB: 'group_b',
  }
  // "Alice" has items from both sources; "Bob" has a primary item only —
  // this is what makes the empty-row-pruning tests below meaningful: a row
  // should only disappear once *every* source contributing to it is hidden.
  const twoSourceData = {
    start_col: ['2026-05-01', '2026-05-15'],
    end_col: ['2026-05-08', '2026-05-22'],
    label_col: ['T1', 'T2'],
    id_col: ['r1', 'r2'],
    group_col: ['Alice', 'Bob'],
  }
  const dataB = {
    start_b: ['2026-05-02T12:00:00Z'],
    end_b: ['2026-05-03T12:00:00Z'],
    group_b: ['Alice'],
  }

  test('shows Source A toggle but not Source B toggle when sourceB is unconfigured', () => {
    const { getByLabelText, queryByLabelText } = render(
      <LiveTimeline config={oneRowConfig} data={oneRowData} />,
    )
    fireEvent.click(getByLabelText(/display settings/i))
    expect(getByLabelText(/show source a/i)).toBeChecked()
    expect(queryByLabelText(/show source b/i)).not.toBeInTheDocument()
  })

  test('shows both toggles when sourceB is configured; Source A checked, Source B starts unchecked', () => {
    const { getByLabelText } = render(
      <LiveTimeline config={twoSourceConfig} data={twoSourceData} dataB={dataB} />,
    )
    fireEvent.click(getByLabelText(/display settings/i))
    expect(getByLabelText(/show source a/i)).toBeChecked()
    // Starts hidden so it doesn't crowd the primary source on first load.
    expect(getByLabelText(/show source b/i)).not.toBeChecked()
  })

  test('custom sourceAName/sourceBName relabel the toggles, not the default "Source A"/"Source B"', () => {
    const { getByLabelText, queryByLabelText } = render(
      <LiveTimeline
        config={{ ...twoSourceConfig, sourceAName: 'Roadmap', sourceBName: 'On-Call' }}
        data={twoSourceData}
        dataB={dataB}
      />,
    )
    fireEvent.click(getByLabelText(/display settings/i))
    expect(getByLabelText(/show roadmap/i)).toBeInTheDocument()
    expect(getByLabelText(/show on-call/i)).toBeInTheDocument()
    expect(queryByLabelText(/show source a/i)).not.toBeInTheDocument()
    expect(queryByLabelText(/show source b/i)).not.toBeInTheDocument()
  })

  test('unchecking "show source a" hides source-A items, and prunes a row left fully empty', () => {
    const { getByLabelText, getByText } = render(
      <LiveTimeline config={twoSourceConfig} data={twoSourceData} dataB={dataB} />,
    )
    // Source B starts hidden: only the 2 primary items show, across 2 lanes.
    expect(getByText(/2 items across 2 lanes/i)).toBeInTheDocument()

    fireEvent.click(getByLabelText(/display settings/i))
    fireEvent.click(getByLabelText(/show source a/i))
    // Both rows now have nothing visible at all (source B is still hidden).
    expect(getByText(/^0 items\.$/i)).toBeInTheDocument()
  })

  test('checking "show source b" reveals source-B items alongside the primary source', () => {
    const { getByLabelText, getByText } = render(
      <LiveTimeline config={twoSourceConfig} data={twoSourceData} dataB={dataB} />,
    )
    expect(getByText(/2 items across 2 lanes/i)).toBeInTheDocument()

    fireEvent.click(getByLabelText(/display settings/i))
    fireEvent.click(getByLabelText(/show source b/i))
    // Alice: primary + source-B items. Bob: primary item only. Still 2 lanes.
    expect(getByText(/^3 items across 2 lanes\.$/i)).toBeInTheDocument()
  })

  test('hiding both sources leaves no items and no rows at all', () => {
    const { getByLabelText, getByText } = render(
      <LiveTimeline config={twoSourceConfig} data={twoSourceData} dataB={dataB} />,
    )
    // Second source already starts hidden — just hide the primary too.
    fireEvent.click(getByLabelText(/display settings/i))
    fireEvent.click(getByLabelText(/show source a/i))
    expect(getByText(/^0 items\.$/i)).toBeInTheDocument()
  })

  test('hiding every source never detaches the Timeline from grouped mode, and re-checking a box recovers it', () => {
    // Regression test: setGroups(undefined) was previously called whenever
    // the *filtered* view had zero groups, including from toggling sources
    // off — and re-attaching later left the Timeline stuck with nothing
    // drawable. Grouping attach/detach must stay keyed on whether grouping
    // is configured at all, not on the current toggle state.
    const { getByLabelText } = render(
      <LiveTimeline config={twoSourceConfig} data={twoSourceData} dataB={dataB} />,
    )
    const setGroups = lastTimelineInstance().setGroups
    setGroups.mockClear()

    // Second source already starts hidden — hide the primary too, so both
    // are off at once.
    fireEvent.click(getByLabelText(/display settings/i))
    fireEvent.click(getByLabelText(/show source a/i))
    expect(setGroups).not.toHaveBeenCalledWith(undefined)

    fireEvent.click(getByLabelText(/show source a/i))
    expect(setGroups).not.toHaveBeenCalledWith(undefined)
  })

  test('the settings menu closes on an outside click', () => {
    const { getByLabelText, queryByLabelText, container } = render(
      <LiveTimeline config={twoSourceConfig} data={twoSourceData} dataB={dataB} />,
    )
    fireEvent.click(getByLabelText(/display settings/i))
    expect(getByLabelText(/show source a/i)).toBeInTheDocument()

    fireEvent.pointerDown(container.querySelector('.timeline-header-text')!)
    expect(queryByLabelText(/show source a/i)).not.toBeInTheDocument()
  })
})

describe('LiveTimeline drag editing', () => {
  test('constructs read-only when no edit handler is provided', () => {
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
      />,
    )
    expect(lastTimelineOptions().editable.updateTime).toBe(false)
  })

  test('constructs draggable when an edit handler is provided at mount', () => {
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemEdit={vi.fn()}
      />,
    )
    expect(lastTimelineOptions().editable.updateTime).toBe(true)
    // Lane reassignment rides on the same edit handler.
    expect(lastTimelineOptions().editable.updateGroup).toBe(true)
  })

  test('makes items always draggable so the whole item moves on a body drag (not just edge resize)', () => {
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemEdit={vi.fn()}
      />,
    )
    expect(lastTimelineOptions().itemsAlwaysDraggable).toEqual({
      item: true,
      range: true,
    })
  })

  test('enables editing and re-issues items when the edit handler is wired after mount', () => {
    const { rerender } = render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
      />,
    )

    const instance = lastTimelineInstance()
    instance.setOptions.mockClear()
    const updateSpy = vi.spyOn(DataSet.prototype, 'update')

    rerender(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemEdit={vi.fn()}
      />,
    )

    expect(instance.setOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        editable: expect.objectContaining({ updateTime: true }),
      }),
    )
    expect(updateSpy).toHaveBeenCalled()

    updateSpy.mockRestore()
  })

  test('passes snap: null so week granularity is decided in onMoving/onMove, not snap', () => {
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemEdit={vi.fn()}
      />,
    )
    expect(lastTimelineOptions().snap).toBeNull()
  })

  test('onMoving snaps a dragged span to whole Monday->Saturday weeks', () => {
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemEdit={vi.fn()}
      />,
    )
    const callback = vi.fn()
    // Wed May 6 -> Wed May 20 (display space), dragged mid-week.
    lastTimelineOptions().onMoving(
      { id: 'r1', start: new Date(2026, 4, 6), end: new Date(2026, 4, 20) },
      callback,
    )
    expect(callback).toHaveBeenCalledWith(
      expect.objectContaining({
        start: new Date(2026, 4, 4), // Mon May 4
        end: new Date(2026, 4, 23), // Sat May 23
      }),
    )
  })

  test('onMoving passes weekend background items through untouched', () => {
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemEdit={vi.fn()}
      />,
    )
    const callback = vi.fn()
    const weekend = {
      id: '__weekend_1',
      start: new Date(2026, 4, 9),
      end: new Date(2026, 4, 11),
      type: 'background',
    }
    lastTimelineOptions().onMoving(weekend, callback)
    expect(callback).toHaveBeenCalledWith(weekend)
  })

  test('onMove maps the dragged item to a Sigma-format payload and accepts the snapped move', () => {
    const onItemEdit = vi.fn()
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemEdit={onItemEdit}
      />,
    )

    const callback = vi.fn()
    // Already a snapped display span: Mon May 4 -> Sat May 9.
    const moved = {
      id: 'r1',
      start: new Date(2026, 4, 4),
      end: new Date(2026, 4, 9),
    }
    lastTimelineOptions().onMove(moved, callback)

    // Payload is keyed by the source column ids (the same keys the data arrived
    // under), not synthetic names. Ungrouped → no group keys. Format has no T,
    // Z, or milliseconds (Sigma's Date() can't parse those), and the end is
    // the data Friday, not the display Saturday.
    expect(onItemEdit).toHaveBeenCalledWith({
      id_col: 'r1',
      start_col: '2026-05-04 00:00:00',
      end_col: '2026-05-08 00:00:00',
    })
    expect(callback).toHaveBeenCalledWith(
      expect.objectContaining({
        start: new Date(2026, 4, 4),
        end: new Date(2026, 4, 9),
      }),
    )
  })

  test('onMove compensates a widened (behind-schedule) drag so write-back targets the real end', () => {
    // Base span: Mon May 4 -> Sat May 9 (display). Projected last day Mon
    // May 18 -> widened display end Tue May 19 (a 10-day overrun).
    const onItemEdit = vi.fn()
    const { getByLabelText } = render(
      <LiveTimeline
        config={{ ...oneRowConfig, projectedEndColumn: 'projected_col' }}
        data={{ ...oneRowData, projected_col: ['2026-05-18'] }}
        onItemEdit={onItemEdit}
      />,
    )
    // The toggle is off by default — turn it on so the item is rendered
    // widened, since the compensation only applies while showProjection is
    // true.
    fireEvent.click(getByLabelText(/display settings/i))
    fireEvent.click(getByLabelText(/show projected completion/i))

    const callback = vi.fn()
    // Simulate the user dragging the (widened) right edge from Tue May 19
    // out another 7 days to Tue May 26.
    lastTimelineOptions().onMove(
      { id: 'r1', start: new Date(2026, 4, 4), end: new Date(2026, 4, 26) },
      callback,
    )

    // The real end moves by the same 7-day drag distance (May 8 -> May 15),
    // not to the dragged (projected) position — snapping lands the widened
    // edge on Sat May 23, 10 days later than the original Tue May 19
    // overrun, so subtracting that same 10-day overrun recovers the real
    // Friday one week later than the stored May 8.
    expect(onItemEdit).toHaveBeenCalledWith({
      id_col: 'r1',
      start_col: '2026-05-04 00:00:00',
      end_col: '2026-05-15 00:00:00',
    })
  })

  test('onMove compensates a widened (actual-dates) drag on both edges so write-back targets the real planned dates', () => {
    // Base span: Mon May 4 -> Sat May 9 (display). Actual start Mon Apr 27
    // (7 days earlier) and projected actual end Fri May 15 -> display end
    // Sat May 16 (7 days later) -- both edges widen by 7 days.
    const onItemEdit = vi.fn()
    const { getByLabelText } = render(
      <LiveTimeline
        config={{
          ...oneRowConfig,
          actualStartColumn: 'actual_start_col',
          projectedActualEndColumn: 'projected_actual_end_col',
        }}
        data={{
          ...oneRowData,
          start_col: ['2026-05-04'],
          end_col: ['2026-05-08'],
          actual_start_col: ['2026-04-27'],
          projected_actual_end_col: ['2026-05-15'],
        }}
        onItemEdit={onItemEdit}
      />,
    )
    // The toggle is off by default — turn it on so the item is rendered
    // widened, since the compensation only applies while showActualDates is
    // true.
    fireEvent.click(getByLabelText(/display settings/i))
    fireEvent.click(getByLabelText(/show actual dates/i))

    const callback = vi.fn()
    // Simulate a body drag shifting the whole widened box (Apr 27 -> May 16)
    // by +7 days, landing on Mon May 4 -> Sat May 23 — both already on the
    // Monday/Saturday lattice, so snapping is a no-op.
    lastTimelineOptions().onMove(
      { id: 'r1', start: new Date(2026, 4, 4), end: new Date(2026, 4, 23) },
      callback,
    )

    // Both edges shift by the same 7-day drag distance: real start moves
    // from May 4 to May 11, real (data) end from May 8 to May 15.
    expect(onItemEdit).toHaveBeenCalledWith({
      id_col: 'r1',
      start_col: '2026-05-11 00:00:00',
      end_col: '2026-05-15 00:00:00',
    })
  })

  test('onMove clamps a right-edge drag past the start to the start\'s own Friday', () => {
    const onItemEdit = vi.fn()
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemEdit={onItemEdit}
      />,
    )
    const callback = vi.fn()
    lastTimelineOptions().onMove(
      { id: 'r1', start: new Date(2026, 4, 4), end: new Date(2026, 4, 5) },
      callback,
    )
    expect(onItemEdit).toHaveBeenCalledWith({
      id_col: 'r1',
      start_col: '2026-05-04 00:00:00',
      end_col: '2026-05-08 00:00:00',
    })
  })

  test('onMove emits a null end when the item has no end', () => {
    const onItemEdit = vi.fn()
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemEdit={onItemEdit}
      />,
    )
    const callback = vi.fn()
    lastTimelineOptions().onMove(
      { id: 'r1', start: new Date(2026, 4, 4), end: null },
      callback,
    )
    expect(onItemEdit).toHaveBeenCalledWith(
      expect.objectContaining({ end_col: null }),
    )
  })

  test('drag commit restores vertical scroll that vis-timeline\'s own redraw shifted', () => {
    // Observed in the wild both ways (revealing rows above OR below the
    // viewport depending on the drag), so this guards the fix generically:
    // whatever vis-timeline's own redraw does to scrollTop as a side effect
    // of accepting the move gets undone, both synchronously and on vis's
    // 'changed' event (a deferred redraw pass).
    const onItemEdit = vi.fn()
    const { container } = render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemEdit={onItemEdit}
      />,
    )
    const host = container.querySelector('.timeline-host')!
    const panel = document.createElement('div')
    panel.className = 'vis-panel vis-left'
    host.appendChild(panel)
    panel.scrollTop = 100

    // Simulate vis-timeline shifting scroll as a side effect of accepting the
    // moved item, the same way the real library does internally.
    const callback = vi.fn(() => {
      panel.scrollTop = 40
    })
    lastTimelineOptions().onMove(
      { id: 'r1', start: new Date(2026, 4, 4), end: new Date(2026, 4, 9) },
      callback,
    )
    expect(panel.scrollTop).toBe(100)

    // A deferred second redraw pass, signaled by vis's own 'changed' event.
    panel.scrollTop = 7
    lastEventHandler('changed')!({})
    expect(panel.scrollTop).toBe(100)
  })

  test('onMove reassigns a lane and emits the full updated value set for the group column', () => {
    const onItemEdit = vi.fn()
    // r1 is multi-valued on the group column, so it occupies two lanes at once.
    const groupedConfig = {
      [SOURCE]: 'element-1',
      startDate: 'start_col',
      endDate: 'end_col',
      label: 'label_col',
      idColumn: 'id_col',
      group: 'assignee_col',
    }
    const groupedData = {
      start_col: ['2026-05-01'],
      end_col: ['2026-05-08'],
      label_col: ['T'],
      id_col: ['r1'],
      assignee_col: [['Alice', 'Bob']],
    }
    render(
      <LiveTimeline
        config={groupedConfig}
        data={groupedData}
        onItemEdit={onItemEdit}
      />,
    )

    const callback = vi.fn()
    // Drag the Alice instance (item id "r1|Alice") onto the Carol lane.
    const moved = {
      id: 'r1|Alice',
      start: new Date(2026, 4, 4),
      end: new Date(2026, 4, 9),
      group: 'Carol',
    }
    lastTimelineOptions().onMove(moved, callback)

    // The group column key carries the row's full membership after the move:
    // Alice → Carol, Bob preserved (the other lane the row still occupies).
    expect(onItemEdit).toHaveBeenCalledWith({
      id_col: 'r1',
      start_col: '2026-05-04 00:00:00',
      end_col: '2026-05-08 00:00:00',
      assignee_col: ['Carol', 'Bob'],
    })
  })

  test('onMove cancels the move when no edit handler is wired', () => {
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
      />,
    )

    const callback = vi.fn()
    lastTimelineOptions().onMove(
      { id: 'r1', start: new Date(2026, 4, 4), end: new Date(2026, 4, 9) },
      callback,
    )

    expect(callback).toHaveBeenCalledWith(null)
  })

  // vis-timeline only builds its drag-time date tooltip for *selected* items,
  // but itemsAlwaysDraggable lets a drag start without selecting. Selecting the
  // item under the pointer on pointerdown is what makes the tooltip appear.
  test('selects the item under the pointer on pointerdown so the drag tooltip shows', () => {
    const { container } = render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemEdit={vi.fn()}
      />,
    )
    const instance = lastTimelineInstance()
    instance.getEventProperties.mockReturnValue({ item: 'r1' })

    container
      .querySelector('.timeline-host')!
      .dispatchEvent(new Event('pointerdown', { bubbles: true }))

    expect(instance.setSelection).toHaveBeenCalledWith(['r1'])
  })

  test('does not select on pointerdown when no edit handler is wired (drag disabled)', () => {
    const { container } = render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
      />,
    )
    const instance = lastTimelineInstance()
    instance.getEventProperties.mockReturnValue({ item: 'r1' })

    container
      .querySelector('.timeline-host')!
      .dispatchEvent(new Event('pointerdown', { bubbles: true }))

    expect(instance.setSelection).not.toHaveBeenCalled()
  })

  test('ignores a pointerdown that lands on empty space (no item)', () => {
    const { container } = render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemEdit={vi.fn()}
      />,
    )
    const instance = lastTimelineInstance()
    instance.getEventProperties.mockReturnValue({ item: null })

    container
      .querySelector('.timeline-host')!
      .dispatchEvent(new Event('pointerdown', { bubbles: true }))

    expect(instance.setSelection).not.toHaveBeenCalled()
  })

  test('opens to a ~3-month window via onInitialDrawComplete (not start/end options)', () => {
    // No start/end options (they gate vis's reveal on an unreliable rangechanged
    // event in the Sigma iframe). Without them vis auto-fits to the data on first
    // draw, so the fixed 3-month window is applied in onInitialDrawComplete —
    // which fires AFTER that auto-fit, so it wins.
    render(<LiveTimeline config={oneRowConfig} data={oneRowData} />)
    const opts = lastTimelineOptions() as unknown as Record<string, unknown>
    expect(opts.start).toBeUndefined()
    expect(opts.end).toBeUndefined()

    // Not applied at construction (vis would override it with the auto-fit).
    const setWindow = lastTimelineInstance().setWindow
    expect(setWindow).not.toHaveBeenCalled()

    // vis calls onInitialDrawComplete once the initial draw + auto-fit are done.
    expect(typeof opts.onInitialDrawComplete).toBe('function')
    ;(opts.onInitialDrawComplete as () => void)()

    expect(setWindow).toHaveBeenCalledTimes(1)
    const [start, end] = setWindow.mock.calls[0] as [Date, Date]
    const spanDays = (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)
    expect(spanDays).toBeGreaterThan(80) // ~3 months (now−1mo … now+2mo)
    expect(spanDays).toBeLessThan(100)
  })

  test('switches the Timeline to ungrouped mode with setGroups(undefined) when no group columns', () => {
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
      />,
    )
    expect(lastTimelineInstance().setGroups).toHaveBeenCalledWith(undefined)
  })

  test('passes a groups DataSet to setGroups when group columns are configured', () => {
    render(
      <LiveTimeline
        config={{ ...oneRowConfig, group: 'group_col' }}
        data={{ ...oneRowData, group_col: ['Alice'] }}
      />,
    )
    expect(lastTimelineInstance().setGroups).toHaveBeenCalledWith(
      expect.any(DataSet),
    )
    expect(lastTimelineInstance().setGroups).not.toHaveBeenCalledWith(undefined)
  })

  test('hands vis-timeline only the leaf lanes — parents are drawn as merged cells, not nested groups', () => {
    render(
      <LiveTimeline
        config={{ ...oneRowConfig, group: ['team_col', 'person_col'] }}
        data={{ ...oneRowData, team_col: ['Alpha'], person_col: ['Alice'] }}
      />,
    )
    const groups = lastTimelineInstance().setGroups.mock.calls.at(-1)![0] as DataSet<{
      id: string
      nestedGroups?: string[]
    }>
    expect(groups.getIds()).toEqual(['Alpha|Alice'])
    expect(groups.get('Alpha|Alice')!.nestedGroups).toBeUndefined()
  })

  test('lane labels carry their group id (for the merged parent cells) and the full name as a tooltip', () => {
    render(<LiveTimeline config={oneRowConfig} data={oneRowData} />)
    const label = lastTimelineOptions().groupTemplate({
      id: 'Alpha|Epsilon Pre Public Beta Quality Sprint',
      content: 'Epsilon Pre Public Beta Quality Sprint',
    })
    expect(label.dataset.groupId).toBe('Alpha|Epsilon Pre Public Beta Quality Sprint')
    expect(label.title).toBe('Epsilon Pre Public Beta Quality Sprint')
  })

  describe('blocked-by', () => {
    const blockedConfig = {
      ...oneRowConfig,
      keyColumn: 'key_col',
      blockedByColumn: 'blocked_col',
      blockingColumn: 'blocking_col',
      descriptionColumn: 'desc_col',
    }
    const blockedData = {
      start_col: ['2026-05-01', '2026-05-04', '2026-05-18'],
      end_col: ['2026-05-08', '2026-05-15', '2026-05-22'],
      label_col: ['Auth', 'Payments', 'Checkout'],
      id_col: ['r1', 'r2', 'r3'],
      // Jira keys, deliberately not the record ids above.
      key_col: ['PLAT-1', 'PLAT-2', 'PLAT-3'],
      // Checkout is blocked by both (plus one key that isn't on the chart).
      blocked_col: [[], [], ['PLAT-1', 'PLAT-2', 'PLAT-999']],
      // Auth blocks Checkout (the other side of the link above).
      blocking_col: [['PLAT-3'], [], []],
      desc_col: ['', '', 'About checkout'],
    }
    const hover = (itemId: string) => {
      const card = document.querySelector<HTMLElement>('.ts-hover-card')!
      lastEventHandler('itemover')!({
        item: itemId,
        event: { clientX: 10, clientY: 10 },
      } as never)
      return card
    }

    test('hover appends the blocker list below the existing description', () => {
      render(<LiveTimeline config={blockedConfig} data={blockedData} />)
      const card = hover('r3')
      expect(card.style.display).toBe('block')
      expect(card.querySelector('.ts-hover-description')!.textContent).toBe(
        'About checkout',
      )
      const section = card.querySelector('.ts-blockers')!
      expect(section.textContent).toContain('Blocked by (3)')
      expect(section.textContent).toContain('Auth')
      expect(section.textContent).toContain('Payments')
      expect(section.textContent).toContain('1 not on the chart')
    })

    test('hover shows the blocker list even when the item has no description', () => {
      render(<LiveTimeline config={blockedConfig} data={blockedData} />)
      const card = hover('r1')
      expect(card.style.display).toBe('block')
      expect(card.querySelector('.ts-hover-description')).toBeNull()
      expect(card.textContent).toContain('Blocks (1)')
      expect(card.textContent).toContain('Checkout')
    })

    test('hover lists related items for an item with only a relates-to cell', () => {
      render(
        <LiveTimeline
          config={{ ...oneRowConfig, keyColumn: 'key_col', relatesToColumn: 'relates_col' }}
          data={{ ...blockedData, relates_col: [['PLAT-2'], [], []] }}
        />,
      )
      const card = hover('r1')
      expect(card.style.display).toBe('block')
      expect(card.textContent).toContain('Related (1)')
      expect(card.textContent).toContain('Payments')
      expect(card.textContent).not.toContain('Blocked by')
    })

    test('hover stays hidden for an item with no description and no blockers', () => {
      render(
        <LiveTimeline
          config={oneRowConfig}
          data={oneRowData}
        />,
      )
      expect(hover('r1').style.display).toBe('none')
    })

    test('selecting an item repaints the blocker chain, including via pointerdown in edit mode', () => {
      const { container } = render(
        <LiveTimeline config={blockedConfig} data={blockedData} onItemEdit={vi.fn()} />,
      )
      const instance = lastTimelineInstance()
      instance.getEventProperties.mockReturnValue({ item: 'r3' })
      instance.getSelection.mockReturnValue(['r3'])
      container
        .querySelector('.timeline-host')!
        .dispatchEvent(new Event('pointerdown', { bubbles: true }))
      expect(
        container.querySelector<SVGElement>('.ts-blocker-overlay')!.dataset.active,
      ).toBe('1')

      instance.getSelection.mockReturnValue([])
      lastEventHandler('select')!({})
      expect(
        container.querySelector<SVGElement>('.ts-blocker-overlay')!.dataset.active,
      ).toBe('0')
    })
  })

  test('does not clear the items DataSet or re-call setGroups on a no-op data refresh', () => {
    // A drag-edit round-trip re-sends the whole dataset, giving `data` a new
    // object identity even when content is unchanged. That used to blow away
    // and rebuild every item/group (and re-call setGroups every time), which
    // is what was resetting the user's scroll position on every edit.
    const config = { ...oneRowConfig, group: 'group_col' }
    const data = { ...oneRowData, group_col: ['Alice'] }
    const { rerender } = render(<LiveTimeline config={config} data={data} />)

    const instance = lastTimelineInstance()
    instance.setGroups.mockClear()
    const clearSpy = vi.spyOn(DataSet.prototype, 'clear')
    const removeSpy = vi.spyOn(DataSet.prototype, 'remove')

    // New object identities, identical content.
    rerender(
      <LiveTimeline
        config={{ ...config }}
        data={{ ...data, group_col: [...data.group_col] }}
      />,
    )

    expect(clearSpy).not.toHaveBeenCalled()
    // The unrelated weekend-band resync always removes/re-adds its own ids
    // (a separate, pre-existing behavior) — assert only that the row/group
    // the sync effect owns wasn't touched.
    expect(removeSpy).not.toHaveBeenCalledWith('r1|Alice')
    expect(removeSpy).not.toHaveBeenCalledWith('Alice')
    expect(instance.setGroups).not.toHaveBeenCalled()

    clearSpy.mockRestore()
    removeSpy.mockRestore()
  })

  test('a data refresh only removes the row that actually changed, not the whole DataSet', () => {
    const config = {
      [SOURCE]: 'element-1',
      startDate: 'start_col',
      endDate: 'end_col',
      label: 'label_col',
      idColumn: 'id_col',
    }
    const data = {
      start_col: ['2026-05-01', '2026-06-01'],
      end_col: ['2026-05-08', '2026-06-08'],
      label_col: ['T1', 'T2'],
      id_col: ['r1', 'r2'],
    }
    const { rerender } = render(<LiveTimeline config={config} data={data} />)

    const removeSpy = vi.spyOn(DataSet.prototype, 'remove')

    // Only r1's label changes.
    rerender(
      <LiveTimeline
        config={config}
        data={{ ...data, label_col: ['T1 edited', 'T2'] }}
      />,
    )

    // r1 (content changed) is removed-and-replaced; r2 (unchanged) never is.
    expect(removeSpy).toHaveBeenCalledWith('r1')
    expect(removeSpy).not.toHaveBeenCalledWith('r2')
    expect(removeSpy).not.toHaveBeenCalledWith(
      expect.arrayContaining(['r2']),
    )

    removeSpy.mockRestore()
  })
})

describe('LiveTimeline double-click select', () => {
  test('emits the double-clicked row id (from the id column)', () => {
    const onItemSelect = vi.fn()
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemSelect={onItemSelect}
      />,
    )

    lastEventHandler('doubleClick')!({ item: 'r1' })

    expect(onItemSelect).toHaveBeenCalledWith('r1')
  })

  test('ignores double-clicks that miss an item (no item)', () => {
    const onItemSelect = vi.fn()
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
        onItemSelect={onItemSelect}
      />,
    )

    lastEventHandler('doubleClick')!({ item: null })

    expect(onItemSelect).not.toHaveBeenCalled()
  })

  test('does nothing when no select handler is wired', () => {
    render(
      <LiveTimeline
        config={oneRowConfig}
        data={oneRowData}
      />,
    )

    expect(() =>
      lastEventHandler('doubleClick')!({ item: 'r1' }),
    ).not.toThrow()
  })
})
