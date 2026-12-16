# gantt

A Sigma plugin that renders worksheet rows as a Gantt-style timeline using
[vis-timeline](https://visjs.github.io/vis-timeline/). Built to be embedded
twice in the same workbook — once grouped by assignee (per-person load), once
grouped by project (per-project state).

One plugin in the [sigma-plugins](../../README.md) monorepo.

## Dev

```bash
npm install                    # from the repo root, once
npm run dev --workspace=gantt  # from the repo root
# or, from this directory:
npm install && npm run dev
```

Then in Sigma, drop a "Plugin Dev Playground" element on a workbook page and
point it at `http://localhost:3030`. The plugin renders inside the element
and exposes its config slots in Sigma's editor panel.

## What it does

- One swimlane per unique value in the configured **Group by** column(s).
  Pick multiple columns to build a nested hierarchy (e.g. Region → Team →
  Assignee) — vis-timeline renders each parent level as a collapsible header
  above its children. The left rail stays narrow: lane names are drawn
  vertically (bottom to top) on a single line — a name longer than ~140px ends
  in an ellipsis, with the full name on hover — and each parent level is one
  merged vertical cell spanning all of its lanes (one ~30px column per level),
  rather than a header row.
- Multi-value group cells (an array or JSON-array string) produce one item per
  value, each in its own swimlane. A plain string is always one group, even if
  it contains commas (e.g. "Research, Plan, & Execute" stays a single lane).
  With multiple group columns
  and several multi-value cells on the same row, the values are paired by
  index, not cartesian-producted — see [Multi-level grouping](#multi-level-grouping).
- Drag an item horizontally to change its start/end, or onto another swimlane
  to reassign its lane; the new times **and** lane round-trip to the source row
  via the Sigma Action API as a single JSON payload **keyed by your source
  column names** — the id, start, and end columns, plus each **Group by**
  column. The edit action writes each field straight back to its column.
  Double-click-to-create is not yet wired. See
  [Lane reassignment](#lane-reassignment) for details.
- Select an item to fire a Sigma Action with the row's pass-through columns as a
  JSON payload — e.g. to populate a detail form for the record with no
  per-column lookups, since the values ride along in the payload.
- Optional per-row highlight color (a source column holding a `#hex`) shown as
  a left-edge bar on the item, an optional 0–1 **progress** column that fills the
  bar to show percent complete, and an optional text pill that can carry its own
  per-row color — all read straight from source columns (no separate legend
  table or status lookup).
- Visible-window range (start + end) is pushed to workbook variables on every
  pan/zoom, so a Sigma-side filter can lazy-load only the rows in view.

## Editor-panel config

Sigma's `group` config type can only contain `text` fields — there's no way
to visually section off `column`/`variable`/`action-trigger` fields in the
editor panel at all (an earlier attempt at "Planned dates"/"Actual
dates"/"Other fields" headings rendered as permanently empty sections in a
live workbook, since none of the fields meant to sit under them could
actually be nested there). Source A's fields are ordered and labeled instead
(e.g. "Actual start date (optional)") to keep a growing field list
navigable; `sourceAName`/`sourceBName` are the one pair that's a real,
visible group ("Show/hide menu labels"), since both are genuinely `text`
fields.

### Data (required)

| Slot | Type | Purpose |
|---|---|---|
| `source` | element | The data source (worksheet / table). |
| `startDate` | column (datetime) | Item start. |
| `endDate` | column (datetime) | Item end. |

A week is the smallest planning unit this Gantt supports, but that's enforced
only when you **edit** an item (drag). Reading a row does not correct its
dates — a row whose stored Start/End aren't Monday/Friday renders exactly as
stored (e.g. a Tue–Sat row draws as a 5-day Tue–Sat bar). Dragging that item
even slightly snaps both edges onto the Mon–Fri grid and writes the corrected
dates back. There's no bulk "fix everything" — each off-grid row is corrected
individually, on its next edit.
| `label` | column (text/number) | Text shown on the item bar. |
| `group` | column (multi) | Swimlane assignment. Leave empty to render items flat (no lanes), pick one column for a flat list of lanes, or several in order (top → bottom) for nested groups. Each column may hold single or multi-value cells. |
| `idColumn` | column | Row id. Required if you want to persist edits. |

### Edit existing item (optional)

Wire both slots to enable drag-to-edit on item start/end. On drop, the
plugin writes a JSON payload to the text variable and fires the action.

| Slot | Type | Purpose |
|---|---|---|
| `editPayloadVariable` | variable (text) | Receives a JSON object **keyed by your source column names**: the id column → `<rowId>`, start/end columns → `"YYYY-MM-DD HH:MM:SS"`, and each **Group by** column → an array of that column's values for the row. |
| `editAction` | action-trigger | Fires after the variable is set. |

`idColumn` must also be configured — without it the plugin has no row id
to round-trip and drag stays disabled.

The payload keys are the **column names** (labels) from the source element, so
the edit action maps each field directly back to its column. For example, with
an id column `ID`, dates `Start`/`End`, and a Group-by column `Assignees`:

```json
{ "ID": "r1", "Start": "2026-05-04 00:00:00", "End": "2026-05-08 00:00:00", "Assignees": ["Carol", "Bob"] }
```

`Start` is always a Monday, `End` is always the **Friday of that same or a
later week** — the inclusive last day of the item, not an exclusive
end-of-next-week.

Sigma-side, parse with `Json()` + dot notation (substitute your own column
names). Dot-notation access returns **variant** data, not text — wrap it in
`Text()` before handing it to `Date()`, or `Date()` receives a variant it
can't parse and silently fails. The date format itself has no `T`, `Z`, or
milliseconds, so plain `Date()` is enough once it's given text — `DateParse`
isn't needed:

```
Text(Json([editPayload]).ID)
Date(Text(Json([editPayload]).Start))
Date(Text(Json([editPayload]).End))
Json([editPayload]).Assignees   // JSON array of the column's new values
```

A field name with spaces needs quotes: `Json([editPayload])."Start Date"`.

#### Lane reassignment

Drag an item onto a different swimlane to reassign it — handled by the same edit
payload/action. Group-by columns are treated **independently** (no enforced
parent→child hierarchy), so each Group-by column key carries the row's **full
value set for that column after the move**: the dragged lane's old value is
swapped for the new one and the row's other memberships are preserved. This is
what makes a one-row-many-lanes move work without collapsing the row.

- **Multi-value rows.** A row whose Group-by cell holds several values shows up
  in several lanes at once. Dragging one instance to a new lane swaps just that
  value (e.g. `["Alice","Bob"]` → `["Carol","Bob"]`); the others stay put.
- **Merge on collision.** Dropping onto a lane the row already occupies dedupes
  that column's values (the two instances merge).
- Lane drag turns on together with start/end editing (same `editAction`). If the
  action doesn't write the Group-by columns, the item snaps back to its original
  lane on the next data refresh.

Double-click-to-create (new items) is not wired in this build.

### Select an item (optional)

Wire these slots to fire a Sigma Action when an item is selected. On select the
plugin serializes the configured **pass-through columns** for that row into a
JSON string, writes it to the text variable, then fires the action. Sigma-side,
pull out the fields you need with `Json()` + dot notation (wrap in `Text()`,
`Number()`, etc. for a typed value) — no per-column lookups, since the values
ride along in the payload.

| Slot | Type | Purpose |
|---|---|---|
| `passthroughColumns` | column (multi) | Columns serialized into the JSON payload, keyed by column name. Add every column your detail form needs — the timeline's own mapped columns are **not** included automatically; select all columns here if you want the whole row. |
| `passthroughVariable` | variable (text) | Receives the row's JSON payload. |
| `selectAction` | action-trigger | Fires after the JSON is set. |

The JSON is keyed by **column name**, so a control's value is just
`Text(Json([<passthroughVariable>])."<Column Name>")`. Re-selecting the same
row produces identical JSON, so the action does not re-fire (matching drag-edits,
which no-op when nothing changed). A reset button can re-run the same populate
sequence to restore the form from the still-current payload.

Only columns bound to the element reach the plugin, which is why extras must be
added to `passthroughColumns` — binding a column there is what makes its data
available to serialize.

### Visual styling (optional)

Colors are read directly from the source table — each color slot is a column
holding a `#hex` string per row. There's no separate legend table or status
lookup; map the color on the source (e.g. a calculated column) and point the
slot at it.

| Slot | Type | Purpose |
|---|---|---|
| `highlightColorColumn` | column (text) | Per-row `#hex` — drives the left-edge highlight bar on the item. Blank rows render un-highlighted. |
| `progressColumn` | column (number) | Per-row **0–1 fraction** — fills the left portion of the bar to show percent complete (0.6 → 60% filled). The fill is a translucent tint of the highlight color (neutral blue when none). Blank/0/non-numeric → no fill. |
| `pillLabelColumn` | column | Text shown as a Bootstrap-style pill on the left of the item. |
| `pillColorColumn` | column (text) | Per-row `#hex` filling the pill background (falls back to the default grey when blank). |
| `linkColumn` | column (url/text) | Per-row URL. When present, a small link glyph sits at the left of the item (before the pill) and opens the URL in a new tab. Left-anchored so it stays visible as a wide item scrolls. Rows with a blank value show no link. |
| `descriptionColumn` | column | Shown in the hover card when the item is hovered. |
| `keyColumn` | column | Optional. This item's own key from the source system (e.g. its Jira key, `PLAT-123`) — the value other rows' blocked-by cells refer to. Separate from `idColumn` (the Sigma record id used for editing). |
| `blockedByColumn` | column | Optional. Each row's blockers: an array (or JSON array) of the **key column** values of the items that must finish first. Needs `keyColumn`. See [Blocked-by](#blocked-by-dependencies). |
| `blockingColumn` | column | Optional. The reverse list: per row, the **key column** values of the items that can't finish until this one does. A separate field, not derived from the Blocked-by column — each side shows exactly what its own column says. Needs `keyColumn`. |
| `relatesToColumn` | column | Optional. Per row, the **key column** values of the items it relates to (e.g. Jira "relates to" links). Read one direction only, from this row's own cell — never mirrored from other rows. Needs `keyColumn`. See [Related items](#related-items). |

### Projected completion (optional)

Wire this slot to show whether an item is tracking ahead of or behind its
stated end date. The plugin doesn't compute the projection itself — that's
deliberate: you own the algorithm in Sigma (a calculated column), and the
plugin only renders whatever date it produces. This keeps the projection
formula a workbook-level decision you can change without a plugin deploy.

| Slot | Type | Purpose |
|---|---|---|
| `projectedEndColumn` | column (datetime) | Per-row projected completion date, computed in Sigma. |

A checkbox in the header's display settings menu ("Show projected
completion") only appears once this slot is configured, and toggles the
overlay on/off. Unchecked by default even once the column is configured —
it's an opt-in, not an opt-out. It's a plain UI toggle — it doesn't persist
across reloads and isn't wired to a Sigma variable.

**Visual.** A small strip directly above the planned bar (not inline with
it — see [Actual dates](#actual-dates-optional) for why), comparing the
projected date against the item's own stored end:

- **Projected later** (behind schedule): a red hatched strip from the bar's
  real end to the projected end. The bar itself is still widened out to the
  projected date under the hood — that's what makes vis-timeline's own
  lane-stacking treat the overrun as real estate, bumping a colliding
  sibling onto its own row instead of the overrun visually running through
  it — but a row's rendered height no longer depends on this: the strip's
  space is always reserved once the column is configured, so toggling the
  checkbox only shows/hides the strip's content, not the row's height. The
  right-edge drag handle sits at the projected date while this is showing,
  but editing still writes the item's real end — the plugin compensates
  automatically.
- **Projected earlier** (ahead of schedule): a hollow, dashed green strip
  from the projected end back to the bar's real end — the portion of the
  plan that won't be needed. The bar's own width is unchanged.
- **Projected on the same day**: no overlay — on track.

**Example formula** (pace extrapolation — "at the rate you've been going,
you'll finish on this date"):

```
DateAdd("day",
  DateDiff("day", [Start], Today()) / [Progress],
  [Start]
)
```

Undefined when `[Progress]` is 0 (no pace yet) — guard for that in your
formula (e.g. return `[End]` or null) so the column doesn't produce a
divide-by-zero result for not-yet-started items.

### Actual dates (optional)

For when you can additionally surface when work *actually* started and when
it's now projected to actually finish — e.g. the datetime the first child
ticket of an epic transitioned to in progress — alongside (not instead of)
the planned Start/End/Projected-completion dates above. Fully independent of
[Projected completion](#projected-completion-optional): both can be
configured and toggled on at the same time, and turning one on has no effect
on the other.

| Slot | Type | Purpose |
|---|---|---|
| `actualStartColumn` | column (datetime) | Per-row actual start date. |
| `projectedActualEndColumn` | column (datetime) | Per-row projected finish date, computed from the actual start rather than the planned start. |

Both columns must be configured (and both must resolve to a value on a given
row) for anything to render — half the pair isn't enough to place a span.

**Visual.** A "sandwich" layout around the planned bar rather than one
composed line, so the planned-side projection and the actual-dates span can
each render without crowding the other: a small strip above the planned bar
for the planned-side projection (a red hatch from the real end to the
projected end when behind schedule, or a hollow dashed green strip from the
projected end back to the real end — "time saved" — when ahead), the planned
bar itself unchanged at its own real width, and a small strip below it for
the actual-dates span (solid amber from Actual Start up to "now," hatched
for the remainder up to Projected Actual End — there's no separate "actual
progress" column, so elapsed-so-far stands in). A row's rendered height is
the same whether these strips have anything to show or not, once a row has
the data for them — toggling either checkbox below only shows or hides a
strip's content, it doesn't change row height or reflow neighboring rows.

A checkbox in the header's display settings menu ("Show actual dates") only
appears once both slots are configured, same conditional-appearance pattern
as the projected-completion checkbox. Unchecked by default even once the
columns are configured — it's an opt-in, not an opt-out. It's a plain UI
toggle, it doesn't persist across reloads and isn't wired to a Sigma
variable. Hiding Source A also hides the overlay even while the checkbox is
checked, since the overlay is Source-A-only.

### Second source (optional)

For overlaying a second, independently-configured table on the same chart —
e.g. an on-call schedule alongside project tasks — without building a SQL
blend/union of the two tables first.

A full duplicate of the display slots above (`labelB`, `groupB`, `startDateB`,
`endDateB`, `highlightColorColumnB`, `progressColumnB`, `pillLabelColumnB`,
`pillColorColumnB`, `linkColumnB`, `descriptionColumnB`), all sourced from a
second **Second source** element. Rendered on the same chart as the primary
source: a group whose value matches a primary-source group (e.g. the same
person's name) lands on the **same row**, so vis-timeline's own stacking
makes any time overlap between the two sources visible without either one
knowing about the other.

Source B's `startDateB`/`endDateB` render at their **exact instant**, not
floored to the day the way the primary source's dates are — the primary
Gantt is week/day-granular by design, but source B is built for data with
genuine sub-day boundaries (e.g. an on-call shift changing at 4pm). This
isn't configurable; source B always uses exact time.

Source B renders as the same pill shape as a work item, just filled entirely
with its color instead of white-with-a-left-accent, in its own dedicated
band pinned to the **top of every swimlane**. That band reserves its own
vertical space regardless of how many work items stack beneath it in that
row — both are driven by vis-timeline's `subgroup` mechanism:
`subgroupOrder` controls which band renders on top, and `subgroupStack`
forces each subgroup to stack independently rather than only separating
when items happen to collide. Both `work` and `oncall` must be listed in
`subgroupStack` — vis-timeline treats it as a per-subgroup whitelist once
it's an object at all, so leaving one out silently disables *that*
subgroup's own stacking (a real regression caught during development: work
items briefly started rendering directly on top of each other).

Without `highlightColorColumnB` configured, each item gets a consistent
color hashed from its own label (`colorHash.ts`) — the same pattern
Slack/Linear/GitHub use for avatar colors, so distinct on-call people are
visually distinguishable with zero color setup required. This is hashed
from the label, not the group: a group can be shared by many people (e.g.
grouped by team), which would otherwise give everyone on that row the same
color. The hash maps algorithmically onto a hue (0–359) rather than
indexing into a small fixed palette, so it scales to a large roster without
constant collisions — background and text share the hash-chosen hue but
differ in fixed saturation/lightness, so contrast is guaranteed regardless
of which hue a name lands on. An explicit `highlightColorColumnB` value
always overrides the hashed default.

`margin.item.horizontal` is `0` globally (not a per-source setting — vis-
timeline has no per-item-type margin) specifically so two contiguous
source-B items (e.g. back-to-back on-call shifts with zero gap between them)
pack onto one line instead of each getting bumped onto its own row — margin
is pixels, and any positive value forces a stack at a 0px gap
regardless of zoom level.

Source B is strictly read-only — no id/edit/select wiring exists for it, so
its items always render with `editable: false` regardless of the main
Edit/Select config. One consequence: `linkColumnB` makes the **whole item**
clickable rather than the small glyph `linkColumn` uses on the primary
source — wrapping a draggable item's whole pill in a link swallows the click
a drag gesture starts with, but source B is never draggable, so there's no
such conflict to avoid.

### Display settings menu

A gear button in the header opens a dropdown with up to four checkboxes,
grouped by what they actually affect: **Show Source A**, **Show projected
completion** (only once `projectedEndColumn` is configured), and **Show
actual dates** (only once both `actualStartColumn` and
`projectedActualEndColumn` are configured) all affect the roadmap, so they're
listed together; **Show Source B** (only once `sourceB` is configured) sits
below a divider since it's an unrelated read-only on-call schedule overlay,
not another roadmap signal. Both the projected-completion and actual-dates
checkboxes default to **unchecked** even once their columns are configured
— they're overlays a viewer turns on when they want them, not ones that show
up unasked. The menu stays open while you check things inside it; it only
closes on an outside click.

| Slot | Type | Purpose |
|---|---|---|
| `sourceAName` | text (optional) | Relabels "Show Source A" in the menu, e.g. "Show Roadmap". |
| `sourceBName` | text (optional) | Relabels "Show Source B" in the menu, e.g. "Show On-Call". |

These are purely cosmetic and only affect the plugin's own rendered menu —
Sigma's editor-panel field labels are static and can't be driven by another
field's value, so "Data source" / "Second source" etc. in the editor panel
itself always say that, regardless of what you type here.

Source A starts checked; Source B starts **unchecked**, so it doesn't crowd
the primary source's own items the moment it's configured — check it on
when you actually want to see it overlaid.

Hiding a source only removes *its own* items — a row that still has the
other source's items in it keeps its place. A row left with nothing in it
at all (every source contributing to it is now hidden, or it only ever had
items from the now-hidden source) disappears entirely rather than lingering
as an empty swimlane. In a multi-level hierarchy this is recursive: a parent
group disappears too once every one of its descendants is empty.

### Blocked-by (dependencies)

Two columns drive this, and both are needed:

- **Key column** — each item's own key from the source system, e.g. its Jira
  key (`PLAT-123`). This is *not* the Row id column (the Sigma record id used
  for edit write-back); blockers are matched on the key.
- **Blocked-by column** — per row, the keys of the items that must finish
  before this one can: an array, or a JSON-array string. A plain string is one
  key. Keys are trimmed before matching.
- **Blocking column** (optional) — per row, the keys of the items this one
  holds up, in the same format. Nothing is inferred between the two columns:
  *Blocked by* in the hover comes only from the Blocked-by column and *Blocks*
  only from the Blocking column, so a link that's one-way in your data stays
  one-way, and items that (wrongly) block each other don't loop.

- **Hover** an item: the hover card gets a *Blocked by* list under the
  description (each blocker with the day it ends) and a *Blocks* list of the
  rows waiting on it. A blocker that ends **after** the item starts is flagged
  in red — a scheduling conflict. Blocker keys that don't match any item on
  the chart are counted ("1 not on the chart").
- **Select** an item (click it) to see its chain, one direction at a time: an
  item that has blockers shows **what blocks it**, and an item nothing blocks
  shows **what it blocks** (so picking a child shows its parent, and picking a
  parent shows its children). Everything outside the chain fades, and
  an elbow arrow runs from the end of each blocker to the start of the blocked
  item — amber when the blocker finishes in time, red and dashed when it
  doesn't, blue for what a selected blocker is holding up. An item in the
  middle of a chain shows its blockers; the hover card lists both sides. There
  are no arrows until something is selected. Click empty space to clear.
- A blocker that's scrolled out of view (another lane, or off to the side)
  can't be anchored, so its arrow is drawn as a short dashed stub from the
  visible end instead.
- A key in several lanes counts as one item: its blockers apply to every
  instance, and selecting a blocker highlights all of its instances. If two
  rows share a key, the first one's dates and blockers are used.
- Without a Key column there's nothing for the blocked-by values to refer to,
  so the feature is off. The Row id column isn't needed. Only the primary
  source is supported.

#### Related items

An optional **Relates-to column** adds undirected "see also" links, using the
same **Key column** as blockers: per row, an array (or JSON array) of the keys
of the items it relates to. As with blockers, the data is the source of truth —
each item shows exactly the keys in its own cell and nothing is mirrored, so
list a link on both rows if you want it to show from both.

- **Hover:** a *Related* list under the blocker lists, with each item's dates
  (and "n not on the chart" for keys that don't resolve).
- **Select:** related items stay at full strength and connect to the selection
  with a violet dotted line, no arrowhead. They're drawn alongside whichever
  blocker direction is shown. Off-screen items get a short dashed stub.
- Works on its own: the Blocked-by and Blocking columns aren't required.

### Multi-level grouping

The **Group by** slot accepts an ordered list of columns. The first column is
the top of the hierarchy; the last is the leaf swimlane where items actually
sit.

Multi-value cells (a row whose group cell holds an array or JSON-array string)
are fanned out as the **cartesian product** of every level — the item shows up
in every combination of values:

- All single-valued cells on a row → one path through the hierarchy → the
  item appears once.
- One multi-valued cell on a row → one path per value in that cell.
- Multi-valued cells at two or more levels → every combination. E.g. a row
  with `team = ["Alpha", "Beta"]` and `person = ["Alice", "Bob"]` produces
  four paths: `Alpha > Alice`, `Alpha > Bob`, `Beta > Alice`, `Beta > Bob`.
- Different-length arrays still expand fully: `team = [A, B, C]` and
  `person = [alice, bob]` produces 6 paths (3 × 2).
- A row with any empty group cell is skipped entirely.

This means an item tagged with multiple teams AND multiple people appears in
every team's view of every person — useful when the multi-value cells are
independent "memberships" rather than a paired list.

### Lazy load by visible window (optional)

**Not implemented in this build** — no `visibleStartVariable`/`visibleEndVariable`
slots exist in the editor panel and no debounced writer exists in the code.
Documented here as the intended design; treat this section as aspirational
until it's wired up.

Wire these to drive a server-side date-range filter. On every pan/zoom
(debounced 300ms), the plugin writes the visible window to the variables;
your Sigma-side filter then refetches only the matching rows.

| Slot | Type | Purpose |
|---|---|---|
| `visibleStartVariable` | variable (date) | Receives the left edge of the visible window. |
| `visibleEndVariable` | variable (date) | Receives the right edge. |

Recommended filter on the data source:

```
startDate <= @visibleEnd AND endDate >= @visibleStart
```

(overlap test, so items that straddle the window are still included.)

**Caveat:** with a date-range filter active, assignees whose items all fall
outside the window will have their swimlane disappear. If you need stable
lanes, drive the lane list from a separate workbook element that's not
filtered — not yet wired into the plugin.

## Defaults

- Time axis is locked to the **week** scale (one tick per Monday); major
  labels roll up to month/year.
- Initial visible window is **today − 1 month → today + 2 months**.
- Dragging an item snaps it to a whole Monday→Friday week — the smallest unit
  this Gantt edits in. Each edge snaps independently to its *nearest* week
  boundary (not the boundary it's currently over) — that dead zone is what
  keeps a resize handle from drifting a week on a stray pixel of movement. A
  body drag (grabbing the item, not an edge) moves both edges together, so its
  duration in weeks is preserved. An item can't be shrunk below one week.
  Reading a row applies none of this — see the Data section above.
- `zoomMin` is 4 weeks, `zoomMax` is 2 years.
- Vertical scroll is on; each swimlane has a minimum 64px height with a
  6px white separator between lanes.

## Stack

- React 19 + Vite 8 + TypeScript
- `@sigmacomputing/plugin` ^1.1.1
- `vis-timeline` ^8.5.1 + `vis-data` ^8.0.4
- `moment` ^2.30.1 (ISO week — Monday start)
- Dev port: 3030
