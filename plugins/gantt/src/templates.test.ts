import { describe, expect, test } from 'vitest'
import type { TimelineItem } from 'vis-timeline/esnext'
import { renderItemContent } from './templates'
import type { ItemVisual } from './types'

function makeItem(id: string, content = 'Hello'): TimelineItem {
  return { id, content, start: new Date() } as TimelineItem
}

describe('renderItemContent', () => {
  test('renders just the text when item has no visual entry', () => {
    const visuals = new Map<string, ItemVisual>()
    const out = renderItemContent(makeItem('x'), visuals)
    expect(out.textContent).toBe('Hello')
    expect(out.children).toHaveLength(0)
  })

  test('renders empty content when content is not a string and no visual', () => {
    const visuals = new Map<string, ItemVisual>()
    const item = { id: 'x', content: document.createElement('span') }
    const out = renderItemContent(item as TimelineItem, visuals)
    expect(out.textContent).toBe('')
  })

  test('stamps the item id on the outermost element, however the item renders', () => {
    // blockers.ts finds each rendered box through this attribute.
    const plain = renderItemContent(makeItem('a|b'), new Map())
    expect(plain.dataset.itemId).toBe('a|b')

    const withPill = renderItemContent(
      makeItem('p'),
      new Map<string, ItemVisual>([['p', { pill: 'P1' }]]),
    )
    expect(withPill.dataset.itemId).toBe('p')

    const sourceBLink = renderItemContent(
      makeItem('b|x'),
      new Map<string, ItemVisual>([['b|x', { pill: 'P1', linkUrl: 'https://e.com' }]]),
    )
    expect(sourceBLink.dataset.itemId).toBe('b|x')
  })

  test('renders wrapper with text node when only label exists in visuals', () => {
    // Visual entry exists but has no pill — wrapper should still render with
    // the text. (Note: visuals isn't set in current build for label-only, but
    // the renderer handles this defensively.)
    const visuals = new Map<string, ItemVisual>([['x', { pill: '' }]])
    const out = renderItemContent(makeItem('x', 'Hello'), visuals)
    expect(out).toBeInstanceOf(HTMLElement)
    if (out instanceof HTMLElement) {
      expect(out.className).toBe('ts-item-wrapper')
      expect(out.querySelector('.ts-item-text')?.textContent).toBe('Hello')
    }
  })

  test('renders pill element with text when pill is set', () => {
    const visuals = new Map<string, ItemVisual>([['x', { pill: 'P1' }]])
    const out = renderItemContent(makeItem('x', 'Task'), visuals)
    expect(out).toBeInstanceOf(HTMLElement)
    if (out instanceof HTMLElement) {
      const pill = out.querySelector('.ts-pill')
      expect(pill?.textContent).toBe('P1')
    }
  })

  test('fills the pill background from pillColor when set', () => {
    const visuals = new Map<string, ItemVisual>([
      ['x', { pill: 'HIGH', pillColor: '#ef4444' }],
    ])
    const out = renderItemContent(makeItem('x', 'Task'), visuals)
    expect(out).toBeInstanceOf(HTMLElement)
    if (out instanceof HTMLElement) {
      const pill = out.querySelector<HTMLElement>('.ts-pill')
      expect(pill!.style.backgroundColor).toBe('rgb(239, 68, 68)')
    }
  })

  test('pill with no pillColor leaves the inline background unset (CSS default applies)', () => {
    const visuals = new Map<string, ItemVisual>([['x', { pill: 'P1' }]])
    const out = renderItemContent(makeItem('x', 'Task'), visuals)
    if (out instanceof HTMLElement) {
      const pill = out.querySelector<HTMLElement>('.ts-pill')
      expect(pill!.style.backgroundColor).toBe('')
    }
  })

  test('renders pill + text together in order', () => {
    const visuals = new Map<string, ItemVisual>([['x', { pill: 'TAG' }]])
    const out = renderItemContent(makeItem('x', 'Body'), visuals)
    expect(out).toBeInstanceOf(HTMLElement)
    if (out instanceof HTMLElement) {
      const children = Array.from(out.children) as HTMLElement[]
      expect(children).toHaveLength(2)
      expect(children[0].className).toBe('ts-pill')
      expect(children[1].className).toBe('ts-item-text')
      expect(children[1].textContent).toBe('Body')
    }
  })

  test('source A (draggable): renders a small link glyph, not a whole-item wrap', () => {
    // Source A items can be dragged — wrapping the whole pill in a link
    // would swallow the click a drag gesture starts with, so it gets a
    // small, separate glyph instead, left of the pill.
    const visuals = new Map<string, ItemVisual>([
      ['x', { pill: 'P0', linkUrl: 'https://example.com/r/1' }],
    ])
    const out = renderItemContent(makeItem('x', 'Task'), visuals)
    expect(out).toBeInstanceOf(HTMLElement)
    const wrapper = out as HTMLElement
    expect(wrapper.className).toBe('ts-item-wrapper')
    const link = wrapper.querySelector<HTMLAnchorElement>('a.ts-item-link')
    expect(link).not.toBeNull()
    expect(link!.getAttribute('href')).toBe('https://example.com/r/1')
    expect(link!.target).toBe('_blank')
    expect(link!.rel).toContain('noopener')
    expect(link!.textContent).toBe('↗')
    // Left-anchored: first child, before the pill.
    expect(wrapper.firstElementChild).toBe(link)
  })

  test('source B (never draggable): wraps the whole item in a link instead of a glyph', () => {
    // Source B ids are prefixed "b|" (see secondarySource.ts) and are always
    // editable: false, so there's no drag gesture for a whole-item link to
    // conflict with.
    const visuals = new Map<string, ItemVisual>([
      ['b|x', { pill: 'P0', linkUrl: 'https://example.com/r/1' }],
    ])
    const out = renderItemContent(makeItem('b|x', 'Task'), visuals)
    expect(out).toBeInstanceOf(HTMLElement)
    expect((out as HTMLElement).tagName).toBe('A')
    const link = out as HTMLAnchorElement
    expect(link.className).toBe('ts-item-link-wrap')
    expect(link.getAttribute('href')).toBe('https://example.com/r/1')
    expect(link.target).toBe('_blank')
    expect(link.rel).toContain('noopener')
    // No small glyph in this mode — the pill/text content lives directly
    // inside the whole-item link.
    expect(link.querySelector('.ts-item-link')).toBeNull()
    expect(link.querySelector('.ts-item-wrapper')).not.toBeNull()
    expect(link.querySelector('.ts-pill')?.textContent).toBe('P0')
    expect(link.querySelector('.ts-item-text')?.textContent).toBe('Task')
  })

  test('no link is rendered when linkUrl is absent', () => {
    const visuals = new Map<string, ItemVisual>([['x', { pill: 'P1' }]])
    const out = renderItemContent(makeItem('x', 'Task'), visuals)
    if (out instanceof HTMLElement) {
      expect(out.querySelector('.ts-item-link')).toBeNull()
    }
  })

  test('pill text is set via textContent, preventing HTML injection', () => {
    const visuals = new Map<string, ItemVisual>([
      ['x', { pill: '<script>alert(1)</script>' }],
    ])
    const out = renderItemContent(makeItem('x', 'T'), visuals)
    expect(out).toBeInstanceOf(HTMLElement)
    if (out instanceof HTMLElement) {
      const pill = out.querySelector('.ts-pill') as HTMLElement
      // textContent escapes — no <script> child is created
      expect(pill.querySelector('script')).toBeNull()
      expect(pill.textContent).toBe('<script>alert(1)</script>')
    }
  })

  test('item id is coerced to string for visuals lookup', () => {
    const visuals = new Map<string, ItemVisual>([['42', { pill: 'X' }]])
    const item = { id: 42 as unknown as string, content: 'X', start: new Date() }
    const out = renderItemContent(item as TimelineItem, visuals)
    expect(out).toBeInstanceOf(HTMLElement)
  })

  test('has-actual-overlay class on the item has no effect on rendered content', () => {
    // The actual-dates overlay is painted entirely via CSS background-image
    // layers on the outer box (see App.css) — see buildItems.ts's
    // resolveActualOverlayWidening doc comment for why a DOM content wrapper
    // doesn't work here (vis-timeline's sticky-label content transform).
    // renderItemContent doesn't need to know about has-actual-overlay at all.
    const visuals = new Map<string, ItemVisual>([
      ['x', { pill: 'P0', linkUrl: 'https://example.com/r/1' }],
    ])
    const item = {
      id: 'x',
      content: 'Task',
      start: new Date(),
      className: 'has-projection-behind has-actual-overlay',
    } as TimelineItem
    const out = renderItemContent(item, visuals)
    expect(out).toBeInstanceOf(HTMLElement)
    const wrapper = out as HTMLElement
    expect(wrapper.className).toBe('ts-item-wrapper')
    expect(wrapper.querySelector('.ts-pill')?.textContent).toBe('P0')
    expect(wrapper.querySelector('a.ts-item-link')).not.toBeNull()
  })
})
