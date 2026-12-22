'use client'

/**
 * Tokens panel (prototype).
 *
 * Edit the design tokens themselves, one breakpoint at a time (the breakpoint comes from
 * the shared bar at the top of the screen):
 * - fixed tokens: one value per breakpoint
 * - fluid tokens: one value per breakpoint, pinned at that breakpoint's width and
 *   scaling smoothly in between (so changing iPad doesn't move Mobile or Desktop)
 * Changes preview live through an injected stylesheet that mirrors
 * the project's token build. Changes are sent to the agent with the element tweaks.
 */

import {useCallback, useEffect, useMemo, useRef, useState} from 'react'

import {Chevron} from './icons'
import {usePresence, useSizeMorph} from './presence'
import {
  BreakpointIcons,
  MODES,
  SNAP_WIDTH,
  modeMeta,
  useDraggablePanel,
  useViewport,
} from './TweakViewport'
import {baseKey, config} from '../config'

type Kind = 'containers' | 'sizes'
type ModeValues = Record<string, Record<string, number>>
type Stops = Record<string, number> // width (px) → value (px)
type FluidMeta = {minPx: number; maxPx: number; stops?: Stops}
type Data = {
  containers: ModeValues
  sizes: ModeValues
  fluid: {tokens: Record<string, FluidMeta>}
  config: {minViewport: number; maxViewport: number; rootFontSize: number}
}
type FixedEdits = Record<Kind, ModeValues>

export const DRAFT_KEY = 'dt-tokens:draft'

/* ---------- mirrors scripts/build-tokens.mjs ---------- */

function toCssName(p: string) {
  return `--${p
    .replace(/\s+/g, '-')
    .replace(/[/.]/g, '-')
    .replace(/,/g, '-')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .toLowerCase()}`
}
const f4 = (n: number) => String(Math.round(n * 10000) / 10000)

function fluidClamp(minPx: number, maxPx: number, minV: number, maxV: number, root: number) {
  if (minPx === maxPx) return `${f4(minPx / root)}rem`
  const slope = (maxPx - minPx) / (maxV - minV)
  const intercept = (minPx - slope * minV) / root
  const lo = Math.min(minPx, maxPx) / root
  const hi = Math.max(minPx, maxPx) / root
  return `clamp(${f4(lo)}rem, ${f4(intercept)}rem + ${f4(slope * 100)}vi, ${f4(hi)}rem)`
}

const sortedStops = (s: Stops) =>
  Object.entries(s)
    .map(([w, v]) => [Number(w), v] as [number, number])
    .sort((a, b) => a[0] - b[0])

/** Value of a per-breakpoint fluid token at a given viewport width. */
function valueAt(s: Stops, w: number) {
  const pts = sortedStops(s)
  if (w <= pts[0][0]) return pts[0][1]
  for (let i = 0; i < pts.length - 1; i++) {
    const [w0, v0] = pts[i]
    const [w1, v1] = pts[i + 1]
    if (w <= w1) return Math.round((v0 + ((v1 - v0) * (w - w0)) / (w1 - w0)) * 10) / 10
  }
  return pts[pts.length - 1][1]
}

/** CSS for a fluid token: base declaration + min-width segments. */
function stopsCss(name: string, s: Stops, root: number) {
  const pts = sortedStops(s)
  if (pts.length === 1)
    return {
      base: `${name}: ${f4(pts[0][1] / root)}rem;`,
      media: [] as [number, string][],
    }
  const seg = (i: number) => fluidClamp(pts[i][1], pts[i + 1][1], pts[i][0], pts[i + 1][0], root)
  return {
    base: `${name}: ${seg(0)};`,
    media: pts.slice(1, -1).map(([w], i) => [w, `${name}: ${seg(i + 1)};`] as [number, string]),
  }
}

/** Collect var(--x) names from every CSS rule currently applying to the element. */
function collectVarRefs(el: Element, out: Set<string>) {
  const win = el.ownerDocument.defaultView ?? window
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      const media = (rule as CSSMediaRule).media
      if (media && 'cssRules' in rule) {
        if (win.matchMedia(media.mediaText).matches) visit((rule as CSSMediaRule).cssRules)
        continue
      }
      const sr = rule as CSSStyleRule
      if (typeof sr.selectorText === 'string') {
        let hit = false
        try {
          hit = el.matches(sr.selectorText)
        } catch {
          /* selector the browser can't test */
        }
        if (hit) for (const m of sr.style.cssText.matchAll(/var\((--[\w-]+)/g)) out.add(m[1])
      }
      if ('cssRules' in rule && !media) visit((rule as CSSGroupingRule).cssRules)
    }
  }
  for (const sheet of Array.from(el.ownerDocument.styleSheets)) {
    try {
      visit(sheet.cssRules)
    } catch {
      /* cross-origin */
    }
  }
}

const cssNameFor = (kind: Kind, key: string) =>
  kind === 'containers' ? toCssName(`container-${key}`) : toCssName(key)

/* ---------- grouping ---------- */

/** group labels in display order, from the project config (unlisted groups go last) */
const groupLabels = () => config().tokenGroups ?? {}

/** Folder for a token: `space.m`, `space/m` and `space-m` all go in "space" (config prefixes win). */
function groupOf(key: string) {
  if (/[./]/.test(key)) return key.split(/[./]/)[0]
  const listed = Object.keys(groupLabels())
    .filter((p) => key === p || key.startsWith(`${p}-`))
    .sort((a, b) => b.length - a.length)[0]
  return listed ?? key.split('-')[0]
}

/* ---------- small number input that tolerates half-typed values ---------- */

function Num({
  value,
  onChange,
  changed,
  inherit,
  inheritTitle,
}: {
  value: number | undefined
  onChange: (n: number) => void
  changed?: boolean
  inherit?: boolean
  inheritTitle?: string
}) {
  const [text, setText] = useState(value == null ? '' : String(value))
  const [focused, setFocused] = useState(false)
  const shown = focused ? text : value == null ? '' : String(value)
  return (
    <input
      className={`tp-num${changed ? ' tp-num--changed' : ''}${inherit ? ' tp-num--inherit' : ''}`}
      title={inherit ? inheritTitle : undefined}
      inputMode="decimal"
      value={shown}
      placeholder="–"
      onFocus={() => (setText(value == null ? '' : String(value)), setFocused(true))}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setText(e.target.value)
        const n = parseFloat(e.target.value)
        if (Number.isFinite(n)) onChange(n)
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const from = Number.isFinite(value) ? value! : parseFloat(text) || 0
        const n = Math.round((from + (e.key === 'ArrowUp' ? step : -step)) * 10) / 10
        setText(String(n))
        onChange(n)
      }}
    />
  )
}

/* ---------- panel ---------- */

/** Pending token changes, sent to the agent together with element tweaks. */
export type TokenDraft = {
  count: number
  /** breakpoints with a changed token value (for the blue dots) */
  modes: string[]
  lines: string[]
  payload: {
    range?: {minViewport: number; maxViewport: number}
    fluid: Record<string, {stops: Stops}>
    fixed: FixedEdits
  }
}

export default function TokenPanel({
  show,
  onClose,
  footer,
  minimized,
  onToggleMin,
  onDraft,
  focus,
}: {
  show: boolean
  onClose: () => void
  /** Copy prompt · Download md · Send, shared with the Tweaks panel */
  footer?: React.ReactNode
  minimized: boolean
  onToggleMin: () => void
  onDraft: (d: TokenDraft | null) => void
  /** element selected in the Elements panel (+ the wrapper its spacing comes from) */
  focus?: {label: string; els: Element[]} | null
}) {
  const open = show && !minimized
  const presence = usePresence(show)
  const panelRef = useSizeMorph<HTMLElement>(minimized)
  const v = useViewport()
  const bp = v.bp
  const bpMeta = modeMeta(bp)
  const snapW = SNAP_WIDTH[bp]
  const drag = useDraggablePanel()

  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [range, setRange] = useState<{
    minViewport: number
    maxViewport: number
  } | null>(null)
  const [fluidEdits, setFluidEdits] = useState<Record<string, Stops>>({})
  const [fixedEdits, setFixedEdits] = useState<FixedEdits>({
    containers: {},
    sizes: {},
  })
  const [query, setQuery] = useState('')
  const [now, setNow] = useState<Record<string, number>>({})

  const restoredDraft = useRef(false)
  const load = useCallback(async () => {
    const res = await fetch(config().tokensEndpoint)
    const json = await res.json()
    if (!res.ok) return setError(json.error || 'Could not load tokens')
    // fixed values may be written "40px" in tokens.json: the panel works in plain px numbers
    for (const kind of ['containers', 'sizes'] as const)
      for (const values of Object.values<Record<string, unknown>>(json[kind] ?? {}))
        for (const [k, v] of Object.entries(values))
          if (typeof v === 'string' && Number.isFinite(parseFloat(v))) values[k] = parseFloat(v)
    setData(json)
    setRange({
      minViewport: json.config.minViewport,
      maxViewport: json.config.maxViewport,
    })
    // first load: bring back unsaved edits from this browser
    if (!restoredDraft.current) {
      restoredDraft.current = true
      try {
        const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
        if (d?.fluidEdits) setFluidEdits(d.fluidEdits)
        if (d?.fixedEdits) setFixedEdits(d.fixedEdits)
        if (d?.range) setRange(d.range)
      } catch {
        /* ignore bad storage */
      }
    }
  }, [])

  // load on page start so saved drafts preview even with the panel closed
  useEffect(() => {
    const t = setTimeout(load, 0)
    return () => clearTimeout(t)
  }, [load])

  // keep unsaved edits in this browser so a reload doesn't lose them
  useEffect(() => {
    if (!restoredDraft.current || !data || !range) return
    const empty =
      !Object.keys(fluidEdits).length &&
      !Object.values(fixedEdits.containers).length &&
      !Object.values(fixedEdits.sizes).length &&
      range.minViewport === data.config.minViewport &&
      range.maxViewport === data.config.maxViewport
    if (empty) localStorage.removeItem(DRAFT_KEY)
    else localStorage.setItem(DRAFT_KEY, JSON.stringify({fluidEdits, fixedEdits, range}))
  }, [data, range, fluidEdits, fixedEdits])

  const rangeChanged =
    !!data &&
    !!range &&
    (range.minViewport !== data.config.minViewport || range.maxViewport !== data.config.maxViewport)

  /* fixed tokens */
  const base = (kind: Kind, mode: string, key: string) => data?.[kind][mode]?.[key]
  const eff = (kind: Kind, mode: string, key: string): number | undefined =>
    fixedEdits[kind][mode]?.[key] ??
    base(kind, mode, key) ??
    (modeMeta(mode)?.inherits ? eff(kind, modeMeta(mode).inherits!, key) : undefined)
  /** value not set yet on a breakpoint that inherits: shown greyed, follows its parent */
  const inherits = (kind: Kind, mode: string, key: string) =>
    !!modeMeta(mode)?.inherits &&
    fixedEdits[kind][mode]?.[key] == null &&
    base(kind, mode, key) == null

  /* fluid tokens: saved stops, or the two-point min/max line across the fluid range */
  const savedStops = (key: string, r = range): Stops => {
    const meta = data!.fluid.tokens[key]
    return (
      meta.stops ?? {
        [r!.minViewport]: meta.minPx,
        [r!.maxViewport]: meta.maxPx,
      }
    )
  }
  const stopsOf = (key: string) => fluidEdits[key] ?? savedStops(key)
  const pinnedAt = (key: string, w: number) => String(w) in stopsOf(key)

  const editCount =
    Object.keys(fluidEdits).length +
    (['containers', 'sizes'] as Kind[]).reduce(
      (n, k) => n + new Set(Object.values(fixedEdits[k]).flatMap((x) => Object.keys(x))).size,
      0,
    ) +
    (rangeChanged ? 1 : 0)

  /* live preview stylesheet */
  const previewCss = useMemo(() => {
    if (!data || !range) return ''
    const root: string[] = []
    const media: Record<string, string[]> = {}
    const minW: Record<number, string[]> = {}
    for (const key of Object.keys(data.fluid.tokens)) {
      if (!fluidEdits[key] && !(rangeChanged && !data.fluid.tokens[key].stops)) continue
      const css = stopsCss(toCssName(key), stopsOf(key), data.config.rootFontSize)
      root.push(css.base)
      for (const [w, line] of css.media) (minW[w] ||= []).push(line)
    }
    for (const kind of ['containers', 'sizes'] as Kind[]) {
      const keys = new Set(Object.values(fixedEdits[kind]).flatMap((x) => Object.keys(x)))
      for (const key of keys) {
        const name = cssNameFor(kind, key)
        // re-emit every breakpoint so cascade order inside this sheet stays correct
        for (const m of MODES) {
          const val = eff(kind, m.key, key)
          if (val == null) continue
          if (!m.mq) root.push(`${name}: ${val}px;`)
          else (media[m.mq] ||= []).push(`${name}: ${val}px;`)
        }
      }
    }
    let css = root.length ? `:root{${root.join('')}}` : ''
    for (const m of MODES)
      if (m.mq && media[m.mq]) css += `@media ${m.mq}{:root{${media[m.mq].join('')}}}`
    for (const w of Object.keys(minW)
      .map(Number)
      .sort((a, b) => a - b))
      css += `@media (min-width: ${w}px){:root{${minW[w].join('')}}}`
    return css
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, range, fluidEdits, fixedEdits, rangeChanged])

  // mirror the live preview stylesheet into the snapped frame
  useEffect(() => {
    if (v.frameW == null) return
    const doc = v.frameRef.current?.contentDocument
    if (!doc?.head) return
    let tag = doc.getElementById('dt-token-preview')
    if (!tag) {
      tag = doc.createElement('style')
      tag.id = 'dt-token-preview'
      doc.head.appendChild(tag)
    }
    tag.textContent = previewCss
  }, [v.frameW, v.frameRef, v.frameLoads, previewCss])

  // resolve each token to px at the width being viewed (after the preview applies)
  useEffect(() => {
    if (!open || !data) return
    const id = requestAnimationFrame(() => {
      const doc = v.viewDoc()
      if (!doc?.body) return
      const probe = doc.createElement('div')
      probe.style.cssText = 'position:absolute;visibility:hidden;left:-9999px;top:0;max-width:none'
      doc.body.appendChild(probe)
      const out: Record<string, number> = {}
      const names = [
        ...Object.keys(data.containers[baseKey()] || {}).map((k) => cssNameFor('containers', k)),
        ...Object.keys(data.sizes[baseKey()] || {}).map((k) => cssNameFor('sizes', k)),
      ]
      for (const n of names) {
        probe.style.width = `var(${n})`
        out[n] = parseFloat((doc.defaultView ?? window).getComputedStyle(probe).width)
      }
      probe.remove()
      setNow(out)
    })
    return () => cancelAnimationFrame(id)
  }, [open, data, previewCss, v])

  const setFixed = (kind: Kind, mode: string, key: string, n: number) =>
    setFixedEdits((e) => ({
      ...e,
      [kind]: {...e[kind], [mode]: {...(e[kind][mode] || {}), [key]: n}},
    }))

  /** × on a changed row: put this breakpoint's value back to the saved one. */
  const revertFixed = (kind: Kind, mode: string, key: string) =>
    setFixedEdits((e) => {
      const at = {...(e[kind][mode] || {})}
      delete at[key]
      return {...e, [kind]: {...e[kind], [mode]: at}}
    })
  const revertFluid = (key: string, w: number) =>
    setFluidEdits((e) => {
      const cur = e[key]
      if (!cur) return e
      const saved = savedStops(key)
      const next: Stops = {...cur, [w]: valueAt(saved, w)}
      const still = MODES.some(
        (m) => valueAt(next, SNAP_WIDTH[m.key]) !== valueAt(saved, SNAP_WIDTH[m.key]),
      )
      const out = {...e}
      if (still) out[key] = next
      else delete out[key]
      return out
    })

  /** Pin a fluid token's value at this breakpoint's width; other breakpoints keep theirs. */
  const setFluidAt = (key: string, w: number, n: number) =>
    setFluidEdits((e) => {
      const cur = e[key] ?? savedStops(key)
      // pin the current value at every breakpoint width first, so only this one moves
      const pinned: Stops = {}
      for (const m of MODES) pinned[SNAP_WIDTH[m.key]] = valueAt(cur, SNAP_WIDTH[m.key])
      return {...e, [key]: {...cur, ...pinned, [w]: n}}
    })

  /* rows */
  const groups = useMemo(() => {
    if (!data) return []
    const q = query.trim().toLowerCase()
    const out: {
      id: string
      label: string
      rows: {kind: Kind; key: string; fluid: boolean}[]
    }[] = []
    const push = (id: string, row: {kind: Kind; key: string; fluid: boolean}) => {
      if (q && !row.key.toLowerCase().includes(q) && !id.includes(q)) return
      let g = out.find((x) => x.id === id)
      if (!g) out.push((g = {id, label: groupLabels()[id] ?? id, rows: []}))
      g.rows.push(row)
    }
    for (const key of Object.keys(data.containers[baseKey()] || {}))
      push('containers', {kind: 'containers', key, fluid: false})
    for (const key of Object.keys(data.sizes[baseKey()] || {}))
      push(groupOf(key), {
        kind: 'sizes',
        key,
        fluid: key in data.fluid.tokens,
      })
    const rank = (id: string) => (id in groupLabels() ? Object.keys(groupLabels()).indexOf(id) : 99)
    return out.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id))
  }, [data, query])

  const shortName = (key: string) => key.replace(/^[^./]*[./]/, '') || key
  const nameOf = (kind: Kind, key: string) => (kind === 'containers' ? key : shortName(key))
  const goTo = (mode: string) => v.setFrameW(mode === v.screenMode ? null : SNAP_WIDTH[mode])

  // human-readable list of pending changes, with the breakpoint spelled out
  const changeList: {
    id: string
    token: string
    detail: string
    mode?: string
  }[] = []
  if (data && range) {
    if (rangeChanged)
      changeList.push({
        id: 'range',
        token: 'Fluid range',
        detail: `${data.config.minViewport}→${data.config.maxViewport}px  ⇒  ${range.minViewport}→${range.maxViewport}px`,
      })
    for (const [k, s] of Object.entries(fluidEdits))
      for (const m of MODES) {
        const before = valueAt(savedStops(k), SNAP_WIDTH[m.key])
        const after = valueAt(s, SNAP_WIDTH[m.key])
        if (before !== after)
          changeList.push({
            id: `${k}${m.key}`,
            token: shortName(k),
            detail: `${m.label}: ${before} → ${after}`,
            mode: m.key,
          })
      }
    for (const kind of ['containers', 'sizes'] as Kind[])
      for (const m of MODES)
        for (const [k, val] of Object.entries(fixedEdits[kind][m.key] || {}))
          if (val !== base(kind, m.key, k))
            changeList.push({
              id: `${kind}${m.key}${k}`,
              token: nameOf(kind, k),
              detail: `${m.label}: ${base(kind, m.key, k) ?? '–'} → ${val}`,
              mode: m.key,
            })
  }

  // report pending token changes to the shared outbox (sent with element tweaks)
  const draftJson = JSON.stringify(
    changeList.length && range
      ? {
          count: changeList.length,
          modes: [...new Set(changeList.flatMap((c) => (c.mode ? [c.mode] : [])))],
          lines: changeList.map((c) => `${c.token} · ${c.detail}`),
          payload: {
            range: rangeChanged ? range : undefined,
            fluid: Object.fromEntries(
              Object.entries(fluidEdits).map(([k, st]) => [k, {stops: st}]),
            ),
            fixed: fixedEdits,
          },
        }
      : null,
  )
  useEffect(() => {
    onDraft(JSON.parse(draftJson))
  }, [draftJson, onDraft])

  const [showAllTokens, setShowAllTokens] = useState(false)
  const usedRows = useMemo(() => {
    if (!data || !focus?.els.length) return null
    const byName = new Map<string, Row>()
    for (const key of Object.keys(data.containers[baseKey()] || {}))
      byName.set(cssNameFor('containers', key), {
        kind: 'containers',
        key,
        fluid: false,
      })
    for (const key of Object.keys(data.sizes[baseKey()] || {}))
      byName.set(cssNameFor('sizes', key), {
        kind: 'sizes',
        key,
        fluid: key in data.fluid.tokens,
      })
    const names = new Set<string>()
    for (const el of focus.els) collectVarRefs(el, names)
    return Array.from(names)
      .map((n) => byName.get(n))
      .filter((r): r is Row => !!r)
  }, [data, focus])

  const isRowChanged = ({kind, key, fluid}: {kind: Kind; key: string; fluid: boolean}) => {
    if (fluid) {
      const s = stopsOf(key)
      const saved = savedStops(key)
      return MODES.some((m) => valueAt(s, SNAP_WIDTH[m.key]) !== valueAt(saved, SNAP_WIDTH[m.key]))
    }
    return MODES.some(
      (m) =>
        fixedEdits[kind][m.key]?.[key] != null &&
        fixedEdits[kind][m.key][key] !== base(kind, m.key, key),
    )
  }

  /** M · T · D · L · W values under a token name; click one to jump to that breakpoint. */
  const summary = (valueFor: (mode: string) => string, changedAt: (mode: string) => boolean) => (
    <span className="tp-sub">
      {MODES.map((m) => (
        <button
          key={m.key}
          className={`${m.key === bp ? 'on' : ''}${changedAt(m.key) ? ' changed' : ''}`}
          onClick={() => goTo(m.key)}
          title={`${m.label} (${m.range}): click to edit this breakpoint`}
        >
          {m.short} {valueFor(m.key)}
        </button>
      ))}
    </span>
  )

  type Row = {kind: Kind; key: string; fluid: boolean}
  const editedModes = [...new Set(changeList.flatMap((c) => (c.mode ? [c.mode] : [])))]
  const colHead = (
    <div className="tp-colhead">
      <span>Token</span>
      <BreakpointIcons marked={editedModes} />
    </div>
  )
  const renderRow = ({kind, key, fluid}: Row) => {
    const name = cssNameFor(kind, key)
    const nowPx = now[name]
    const nowCell = (
      <span
        className="tp-unit"
        title={Number.isFinite(nowPx) ? `${Math.round(nowPx)}px on screen now` : undefined}
      >
        px
      </span>
    )

    if (fluid) {
      const s = stopsOf(key)
      const saved = savedStops(key)
      const changedAt = (mode: string) =>
        valueAt(s, SNAP_WIDTH[mode]) !== valueAt(saved, SNAP_WIDTH[mode])
      const edited = MODES.some((m) => changedAt(m.key))
      return (
        <div key={key} className="tp-line">
          <div className="tp-row">
            <span
              className={changedAt(bp) ? 'tp-name tp-name--changed' : 'tp-name'}
              title={
                edited
                  ? `${name} · changed at ${MODES.filter((m) => changedAt(m.key))
                      .map((m) => m.label)
                      .join(', ')}`
                  : name
              }
            >
              {name}
              {summary((mode) => String(valueAt(s, SNAP_WIDTH[mode])), changedAt)}
            </span>
            <Num
              value={valueAt(s, snapW)}
              inherit={!pinnedAt(key, snapW)}
              inheritTitle={`Not set at ${snapW}px: follows the fluid scale. Type a value to set ${bpMeta.label}.`}
              changed={changedAt(bp)}
              onChange={(n) => setFluidAt(key, snapW, n)}
            />
            {nowCell}
          </div>
          {changedAt(bp) && (
            <button
              className="tp-x"
              onClick={() => revertFluid(key, snapW)}
              title="Undo this change"
              aria-label="Undo this change"
            >
              ×
            </button>
          )}
        </div>
      )
    }

    const changedAt = (mode: string) =>
      fixedEdits[kind][mode]?.[key] != null && fixedEdits[kind][mode][key] !== base(kind, mode, key)
    const edited = MODES.some((m) => changedAt(m.key))
    return (
      <div key={key} className="tp-line">
        <div className="tp-row">
          <span
            className={changedAt(bp) ? 'tp-name tp-name--changed' : 'tp-name'}
            title={
              edited
                ? `${name} · changed at ${MODES.filter((m) => changedAt(m.key))
                    .map((m) => m.label)
                    .join(', ')}`
                : name
            }
          >
            {name}
            {summary(
              (mode) => (inherits(kind, mode, key) ? '=D' : String(eff(kind, mode, key) ?? '–')),
              changedAt,
            )}
          </span>
          <Num
            value={eff(kind, bp, key)}
            inherit={inherits(kind, bp, key)}
            inheritTitle="Same as Desktop until you change it"
            changed={changedAt(bp)}
            onChange={(n) => setFixed(kind, bp, key, n)}
          />
          {nowCell}
        </div>
        {changedAt(bp) && (
          <button
            className="tp-x"
            onClick={() => revertFixed(kind, bp, key)}
            title="Undo this change"
            aria-label="Undo this change"
          >
            ×
          </button>
        )}
      </div>
    )
  }

  return (
    <>
      {previewCss && <style id="dt-token-preview">{previewCss}</style>}

      {presence.mounted && (
        <aside
          ref={panelRef}
          className={`gt-panel tp-panel ${presence.cls}${minimized ? ' gt-panel--min' : ''}`}
          style={drag.style}
        >
          <header
            className="gt-head"
            onPointerDown={drag.onPointerDown}
            onDoubleClick={drag.reset}
            title="Drag to move · double-click to reset"
          >
            <strong title={`Editing ${bpMeta.label}${editCount ? ` · ${editCount} changed` : ''}`}>
              Tokens
            </strong>
            <button
              className="gt-min-btn"
              onClick={onToggleMin}
              title={minimized ? 'Open panel' : 'Minimise'}
            >
              {minimized ? '+' : '–'}
            </button>
            <button className="gt-min-btn gt-close-btn" onClick={onClose} title="Close">
              ×
            </button>
          </header>
          {!minimized && (
            <div className="gt-body">
              <div className="gt-row">
                <div className="gt-tabs" role="tablist">
                  {usedRows && (
                    <button
                      role="tab"
                      aria-selected={!showAllTokens}
                      className={showAllTokens ? '' : 'on'}
                      onClick={() => setShowAllTokens(false)}
                      title={`Tokens ${focus!.label} uses`}
                    >
                      Used here
                    </button>
                  )}
                  <button
                    role="tab"
                    aria-selected={!usedRows || showAllTokens}
                    className={!usedRows || showAllTokens ? 'on' : ''}
                    onClick={() => setShowAllTokens(true)}
                  >
                    All
                  </button>
                </div>
                <BreakpointIcons marked={editedModes} />
              </div>

              {error && <p className="gt-empty">{error}</p>}
              {!data && !error && <p className="gt-empty">Loading…</p>}

              {data && range && (
                <div className="tp-groups">
                  {usedRows && !showAllTokens && (
                    <div className="tp-group tp-group--open">
                      <div className="tp-group-title">
                        Used by <span className="gt-accent">{focus!.label}</span>
                      </div>
                      {usedRows.length ? (
                        <>
                          {colHead}
                          <div className="tp-rows">{usedRows.map(renderRow)}</div>
                        </>
                      ) : (
                        <p className="gt-empty">
                          This element doesn&apos;t use any tokens directly.
                        </p>
                      )}
                    </div>
                  )}

                  {(!usedRows || showAllTokens) && (
                    <>
                      {groups.map((g) => {
                        const changed = g.rows.some(isRowChanged)
                        return (
                          <details
                            key={g.id}
                            className={`tp-group${changed ? ' tp-group--changed' : ''}`}
                          >
                            <summary>
                              {g.label}
                              <Chevron />
                            </summary>
                            {colHead}
                            <div className="tp-rows">{g.rows.map(renderRow)}</div>
                          </details>
                        )
                      })}
                      <details
                        className={`tp-group${rangeChanged ? ' tp-group--changed' : ''}`}
                      >
                        <summary
                          title={`Fluid tokens you haven't set per breakpoint scale between these two widths`}
                        >
                          Fluid range
                          <Chevron />
                        </summary>
                        <div className="tp-range-row">
                          <Num
                            value={range.minViewport}
                            changed={range.minViewport !== data.config.minViewport}
                            onChange={(n) => setRange({...range, minViewport: n})}
                          />
                          <span>→</span>
                          <Num
                            value={range.maxViewport}
                            changed={range.maxViewport !== data.config.maxViewport}
                            onChange={(n) => setRange({...range, maxViewport: n})}
                          />
                          <span className="tp-unit">px</span>
                        </div>
                      </details>
                    </>
                  )}
                </div>
              )}

              {footer}
            </div>
          )}
        </aside>
      )}
    </>
  )
}

export const TOKEN_PANEL_CSS = `
#dt-tweak .tp-panel { right: auto; left: 16px; }
#dt-tweak .tp-groups { display: grid; gap: 4px; }
#dt-tweak .tp-group { background: var(--dt-field); border-radius: 6px; padding: 6px 4px 6px 8px; }
#dt-tweak .tp-group summary { list-style: none; display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: var(--dt-text-2); }
#dt-tweak .tp-group--changed > summary { color: var(--dt-change); }
#dt-tweak .tp-group summary::-webkit-details-marker { display: none; }
#dt-tweak .tp-group summary svg { color: var(--dt-text-3); transition: transform .15s; }
#dt-tweak .tp-group[open] summary { margin-bottom: 8px; }
#dt-tweak .tp-group[open] summary svg { transform: rotate(180deg); }
#dt-tweak .tp-group-title, #dt-tweak .tp-group-title * { font-size: 11px; color: var(--dt-text-2); }
#dt-tweak .tp-group-title { margin-bottom: 8px; }
#dt-tweak .tp-group-title .gt-accent { color: var(--dt-change); }
#dt-tweak .tp-colhead { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 8px; margin-right: 12px; }
#dt-tweak .tp-colhead > span { font-size: 10px; color: var(--dt-text-4); }
#dt-tweak .tp-rows { display: grid; gap: 4px; }
#dt-tweak .tp-line { display: flex; align-items: center; gap: 4px; }
#dt-tweak .tp-row { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; min-height: 33px; padding: 4px 8px; margin-right: 12px; border-radius: 6px; background: var(--dt-row); }
#dt-tweak .tp-line:has(.tp-x) .tp-row { margin-right: 0; }
#dt-tweak .tp-x { width: 8px; padding: 0; background: none; color: var(--dt-text-x); font-size: 12px; }
#dt-tweak .tp-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--dt-mono); font-size: 11px; color: var(--dt-inverse); }
#dt-tweak .tp-name--changed { color: var(--dt-change); }
#dt-tweak .tp-sub { display: none; }
#dt-tweak .tp-unit { font-size: 11px; color: var(--dt-text-x); }
#dt-tweak .tp-num { width: 36px; height: 23px; background: var(--dt-field); color: var(--dt-text-dim); border: 0; border-radius: 6px; padding: 4px; text-align: right; font-size: 11px; font-variant-numeric: tabular-nums; outline: 0; }
#dt-tweak .tp-num:focus { box-shadow: inset 0 0 0 1px var(--dt-line); color: var(--dt-text); }
#dt-tweak .tp-num--inherit { color: var(--dt-text-4); font-style: italic; }
#dt-tweak .tp-num--changed { color: var(--dt-text); background: var(--dt-panel); box-shadow: inset 0 0 0 1px var(--dt-border); }
#dt-tweak .tp-range-row { display: flex; align-items: center; gap: 6px; }
`
