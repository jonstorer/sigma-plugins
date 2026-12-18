import { describe, expect, test } from 'vitest'
import {
  createBlockerOverlay,
  elbowPath,
  relatedPath,
  renderBlockerSection,
  resolveChain,
  resolveSelection,
  syncBlockerOverlay,
} from './blockers'
import type { BlockerIndex } from './types'

const d = (iso: string) => new Date(`${iso}T00:00:00`)

// Keyed by Jira key. Checkout (PLAT-3) is blocked by Auth (PLAT-1, finishes in
// time) and Payments (PLAT-2, ends after Checkout starts), and appears in two
// lanes; Mobile (PLAT-4) waits on Checkout.
function index(): BlockerIndex {
  const itemIdsByKey = new Map([
    ['PLAT-1', ['r1']],
    ['PLAT-2', ['r2']],
    ['PLAT-3', ['r3|Alice', 'r3|Bob']],
    ['PLAT-4', ['r4']],
  ])
  return {
    rows: new Map([
      ['PLAT-1', { label: 'Auth migration', start: d('2026-11-03'), end: d('2026-11-24') }],
      ['PLAT-2', { label: 'Payments API', start: d('2026-11-10'), end: d('2026-12-08') }],
      ['PLAT-3', { label: 'Checkout rewrite', start: d('2026-12-01'), end: d('2026-12-29') }],
      ['PLAT-4', { label: 'Mobile release', start: d('2026-12-29'), end: d('2027-01-12') }],
    ]),
    blockedBy: new Map([
      ['PLAT-3', ['PLAT-1', 'PLAT-2']],
      ['PLAT-4', ['PLAT-3']],
    ]),
    // The two fields are independent in the data; this fixture just happens to
    // list the same relationships from both sides.
    blocking: new Map([
      ['PLAT-1', ['PLAT-3']],
      ['PLAT-2', ['PLAT-3']],
      ['PLAT-3', ['PLAT-4']],
    ]),
    // One-way on purpose: Auth lists Mobile, Mobile lists nothing.
    relatesTo: new Map([['PLAT-1', ['PLAT-4', 'PLAT-404']]]),
    itemIdsByKey,
    keyByItemId: new Map(
      [...itemIdsByKey].flatMap(([key, ids]) => ids.map((id) => [id, key] as const)),
    ),
  }
}

describe('resolveChain', () => {
  test('flags a blocker that ends after the blocked item starts as late', () => {
    const chain = resolveChain('PLAT-3', index())!
    expect(chain.upstream.map((l) => [l.key, l.status])).toEqual([
      ['PLAT-1', 'ok'],
      ['PLAT-2', 'late'],
    ])
  })

  test('a blocker ending exactly when the item starts is on time', () => {
    const chain = resolveChain('PLAT-4', index())!
    expect(chain.upstream).toMatchObject([{ key: 'PLAT-3', status: 'ok' }])
  })

  test('lists the rows waiting on this one, flagged late if this ends too late for them', () => {
    const chain = resolveChain('PLAT-3', index())!
    expect(chain.downstream.map((l) => [l.key, l.status])).toEqual([['PLAT-4', 'ok']])

    const idx = index()
    idx.rows.get('PLAT-4')!.start = d('2026-12-15')
    expect(resolveChain('PLAT-3', idx)!.downstream[0].status).toBe('late')
  })

  test('each side comes only from its own column: a Blocked-by with no matching Blocking is not mirrored', () => {
    const idx = index()
    idx.blocking.delete('PLAT-1')
    // PLAT-3 still says it's blocked by PLAT-1, but PLAT-1 no longer claims to
    // block anything — so PLAT-1 shows no downstream.
    expect(resolveChain('PLAT-3', idx)!.upstream.map((l) => l.key)).toContain('PLAT-1')
    expect(resolveChain('PLAT-1', idx)!.downstream).toEqual([])
  })

  test('counts blocker ids that are not on the chart instead of dropping them silently', () => {
    const idx = index()
    idx.blockedBy.set('PLAT-4', ['PLAT-3', 'PLAT-999'])
    idx.blocking.set('PLAT-4', ['PLAT-998'])
    const chain = resolveChain('PLAT-4', idx)!
    expect(chain.upstream).toHaveLength(1)
    expect(chain.missing).toBe(1)
    expect(chain.downstream).toHaveLength(0)
    expect(chain.missingDownstream).toBe(1)
  })

  test('null when the row has no relationships, or is not on the chart', () => {
    expect(resolveChain('PLAT-1', { ...index(), blockedBy: new Map(), blocking: new Map(), relatesTo: new Map() })).toBeNull()
    expect(resolveChain('NOPE-1', index())).toBeNull()
  })
})

describe('renderBlockerSection', () => {
  test('lists blockers with their last day, calling out the late one', () => {
    const el = renderBlockerSection(resolveChain('PLAT-3', index())!)
    const text = el.textContent!
    expect(text).toContain('Blocked by (2)')
    // `end` is exclusive: Auth's display end Nov 24 means the last day is Nov 23.
    expect(text).toContain('Auth migration — ends Nov 23')
    expect(text).toContain('Payments API — ends Dec 7, after this starts')
    expect(el.querySelectorAll('.ts-blocker-late')).toHaveLength(1)
    expect(text).toContain('Blocks (1)')
    expect(text).toContain('Mobile release — starts Dec 29')
  })

  test('renders labels as text, never markup', () => {
    const idx = index()
    idx.rows.get('PLAT-1')!.label = '<img src=x onerror=alert(1)>'
    const el = renderBlockerSection(resolveChain('PLAT-3', idx)!)
    expect(el.querySelector('img')).toBeNull()
    expect(el.textContent).toContain('<img src=x onerror=alert(1)>')
  })
})

describe('resolveSelection', () => {
  test('an item nothing blocks shows what it blocks, expanded to every lane', () => {
    const sel = resolveSelection('r1', index())!
    expect(sel.selfItemId).toBe('r1')
    expect(sel.direction).toBe('downstream')
    // Checkout is in two lanes, so Auth's one downstream key is two items.
    expect(sel.downstream.map((x) => x.itemId)).toEqual(['r3|Alice', 'r3|Bob'])
    expect(sel.upstream).toEqual([])
  })

  test('an item with blockers shows only what blocks it, even if it blocks others too', () => {
    // Checkout is blocked by Auth/Payments AND blocks Mobile — only the
    // blockers are drawn; Mobile is left out.
    const chk = resolveSelection('r3|Alice', index())!
    expect(chk.selfItemId).toBe('r3|Alice')
    expect(chk.direction).toBe('upstream')
    expect(chk.upstream).toEqual([
      { itemId: 'r1', status: 'ok' },
      { itemId: 'r2', status: 'late' },
    ])
    expect(chk.downstream).toEqual([])
  })

  test('two items that block each other draw one arrow each way round, never a loop', () => {
    const idx = index()
    idx.blockedBy.set('PLAT-1', ['PLAT-3'])
    idx.blocking.set('PLAT-3', ['PLAT-4', 'PLAT-1'])
    const auth = resolveSelection('r1', idx)!
    expect(auth.direction).toBe('upstream')
    expect(auth.upstream.map((x) => x.itemId)).toEqual(['r3|Alice', 'r3|Bob'])
    expect(auth.downstream).toEqual([])
  })

  test('null for an item with no key (e.g. source B) or no relationships', () => {
    expect(resolveSelection('b|x', index())).toBeNull()
    expect(resolveSelection('r1', { ...index(), blockedBy: new Map(), blocking: new Map(), relatesTo: new Map() })).toBeNull()
  })
})

describe('related items', () => {
  test('resolveChain reads related from the item\'s own cell, with a missing count', () => {
    const chain = resolveChain('PLAT-1', index())!
    expect(chain.related.map((l) => l.key)).toEqual(['PLAT-4'])
    expect(chain.missingRelated).toBe(1)
  })

  test('relationships are never mirrored: the other side shows nothing', () => {
    const chain = resolveChain('PLAT-4', index())!
    expect(chain.related).toEqual([])
    expect(chain.missingRelated).toBe(0)
  })

  test('an item with only related items still has a chain and a selection', () => {
    const idx = index()
    idx.blockedBy = new Map()
    idx.blocking = new Map()
    expect(resolveChain('PLAT-1', idx)).not.toBeNull()
    expect(resolveSelection('r1', idx)).toMatchObject({
      upstream: [],
      downstream: [],
      related: [{ itemId: 'r4' }],
    })
  })

  test('related items ride along with the blocker direction', () => {
    const idx = index()
    idx.blockedBy.set('PLAT-1', ['PLAT-2'])
    const sel = resolveSelection('r1', idx)!
    expect(sel.direction).toBe('upstream')
    expect(sel.related).toEqual([{ itemId: 'r4' }])
  })

  test('renderBlockerSection lists related items with their dates and a missing count', () => {
    const text = renderBlockerSection(resolveChain('PLAT-1', index())!).textContent
    expect(text).toContain('Related (2)')
    expect(text).toContain('Mobile release — Dec 29 – Jan 11')
    expect(text).toContain('1 not on the chart')
  })
})

describe('relatedPath', () => {
  const box = (left: number, right: number, top: number) => ({ left, right, top, bottom: top + 28 })

  test('bars with a clear gap use the usual elbow, earlier bar first', () => {
    const a = box(0, 100, 0)
    const b = box(200, 300, 60)
    expect(relatedPath(a, b)).toBe(elbowPath(a, b))
    expect(relatedPath(b, a)).toBe(elbowPath(a, b))
  })

  test('overlapping bars are joined by a short vertical line near the right end of the overlap', () => {
    // Overlap is x 100..300, so the line drops at 286, from the upper bar's
    // bottom (28) to the lower bar's top (60), whichever order they're given.
    expect(relatedPath(box(100, 400, 0), box(40, 300, 60))).toBe('M286,28 V60')
    expect(relatedPath(box(40, 300, 60), box(100, 400, 0))).toBe('M286,28 V60')
  })

  test('stays inside the visible lanes when a bar starts or ends beyond them', () => {
    const bounds = { left: 0, right: 800 }
    // Starts before the view: anchored at the visible left edge, not its real one.
    expect(relatedPath(box(-500, 300, 0), box(40, 400, 60), bounds)).toBe('M286,28 V60')
    // Runs past the view's right edge: anchored at the right edge.
    expect(relatedPath(box(0, 5000, 0), box(0, 5000, 60), bounds)).toBe('M786,28 V60')
  })
})

describe('elbowPath', () => {
  const box = (left: number, right: number, top: number) => ({ left, right, top, bottom: top + 28 })

  test('same row: a straight line', () => {
    expect(elbowPath(box(0, 100, 10), box(140, 200, 10))).toBe('M100,24 H140')
  })

  test('different rows with room: right, down, right', () => {
    expect(elbowPath(box(0, 100, 10), box(160, 220, 74))).toBe('M100,24 H108 V88 H160')
  })

  test('a conflict (target starts before the source ends) dips through the gap between rows instead of drawing backwards through the bars', () => {
    const path = elbowPath(box(0, 100, 10), box(60, 220, 74))
    // gap between the rows: midway between source bottom (38) and target top (74)
    expect(path).toBe('M100,24 H108 V56 H50 V88 H60')
  })
})

describe('syncBlockerOverlay', () => {
  function host() {
    const el = document.createElement('div')
    el.innerHTML = `
      <div class="vis-panel vis-center"></div>
      ${['a', 'b', 'c']
        .map(
          (id) =>
            `<div class="vis-item vis-range" id="box-${id}"><div class="vis-item-content"><span data-item-id="${id}">${id}</span></div></div>`,
        )
        .join('')}`
    document.body.appendChild(el)
    return el
  }

  test('fades everything outside the selected chain', () => {
    const el = host()
    const overlay = createBlockerOverlay()
    el.appendChild(overlay)
    syncBlockerOverlay(el, overlay, {
      selfItemId: 'b',
      direction: 'upstream',
      upstream: [{ itemId: 'a', status: 'late' }],
      downstream: [],
      related: [],
    })
    expect(el.querySelector('#box-b')!.classList).not.toContain('ts-chain-dim')
    expect(el.querySelector('#box-a')!.classList).not.toContain('ts-chain-dim')
    expect(el.querySelector('#box-c')!.classList).toContain('ts-chain-dim')
    el.remove()
  })

  test('related items stay lit and get a dotted line with no arrowhead', () => {
    const el = host()
    const overlay = createBlockerOverlay()
    el.appendChild(overlay)
    syncBlockerOverlay(el, overlay, {
      selfItemId: 'b',
      direction: 'downstream',
      upstream: [],
      downstream: [],
      related: [{ itemId: 'a' }],
    })
    expect(el.querySelector('#box-a')!.classList).not.toContain('ts-chain-dim')
    expect(el.querySelector('#box-c')!.classList).toContain('ts-chain-dim')
    const paths = overlay.querySelectorAll('.ts-blocker-arrows path')
    expect(paths).toHaveLength(1)
    expect(paths[0].getAttribute('marker-end')).toBeNull()
    expect(paths[0].getAttribute('d')).toMatch(/^M[\d.,-]+ (H|V)/)
    expect(paths[0].getAttribute('stroke')).toBe('#7c3aed')
    el.remove()
  })

  test('clearing the selection removes every highlight and arrow', () => {
    const el = host()
    const overlay = createBlockerOverlay()
    el.appendChild(overlay)
    syncBlockerOverlay(el, overlay, {
      selfItemId: 'b',
      direction: 'upstream',
      upstream: [{ itemId: 'a', status: 'ok' }],
      downstream: [],
      related: [],
    })
    syncBlockerOverlay(el, overlay, null)
    expect(el.querySelectorAll('[class*="ts-chain-"]')).toHaveLength(0)
    expect(overlay.querySelector('.ts-blocker-arrows')!.children).toHaveLength(0)
    expect(overlay.dataset.active).toBe('0')
    el.remove()
  })

  test('does nothing (and touches no DOM) while nothing is selected', () => {
    const el = host()
    const overlay = createBlockerOverlay()
    el.appendChild(overlay)
    el.querySelector('#box-a')!.classList.add('unrelated-class')
    syncBlockerOverlay(el, overlay, null)
    expect(el.querySelector('#box-a')!.classList).toContain('unrelated-class')
    el.remove()
  })
})
