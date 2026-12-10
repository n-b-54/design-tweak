'use client'

/**
 * Tweak overlay (prototype).
 *
 * Click any element on the page, swap its spacing / type / layout for an existing
 * token, see the result live, then send the change list to an agent that edits the
 * source. The overlay never touches code itself: it only sets inline styles in the
 * browser and records what changed.
 *
 * Tokens are read from the :root CSS variables at runtime, so any project that
 * ships tokens as CSS variables works without configuration.
 */

import {useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react'

import TokenPanel, {DRAFT_KEY, TOKEN_PANEL_CSS, type TokenDraft} from './TokenPanel'
import {usePathname} from 'next/navigation'

import {
  BreakpointBar,
  BreakpointIcons,
  MODES,
  PreviewStage,
  SNAP_WIDTH,
  VIEWPORT_CSS,
  ViewportProvider,
  modeMeta,
  useDraggablePanel,
  useViewportState,
} from './TweakViewport'
import {breakpointGuide, config, describeWidth, hasPrefix, stripPrefix} from '../config'
import {Chevron} from './icons'
import {THEME_CSS} from './theme'

/** review password for sending from a staging site (same key as the Comment tool) */
const PASS_KEY = 'dt-comment:pass'

/** Computed style in the element's own window (it may live in the preview frame). */
const csOf = (el: Element) => (el.ownerDocument.defaultView ?? window).getComputedStyle(el)

type Token = {name: string; px: number}
type TokenGroup = {label: string; tokens: Token[]}

type Control =
  | {
      prop: string
      label: string
      kind: 'token'
      groups: string[]
      when?: (cs: CSSStyleDeclaration) => boolean
    }
  | {
      prop: string
      label: string
      kind: 'enum'
      values: string[]
      when?: (cs: CSSStyleDeclaration) => boolean
    }

type Change = {
  id: string
  page: string
  breakpoint: string
  viewport: number
  selector: string
  blockType: string | null
  blockKey: string | null
  classes: string[]
  text: string
  property: string
  from: {value: string; token: string | null}
  to: {value: string; token: string | null}
  /** breakpoint key (TweakViewport MODES): the change only applies in that range */
  bp: string
  /** CSS value applied, e.g. var(--space-5) or column */
  css: string
  /** 'one' = just this element (selector is a unique path); otherwise the class it applies to */
  scope?: 'one' | 'class'
  className?: string
}

/** Selector a change targets: the unique element path, or every element with the class. */
const targetSelector = (el: Element, scope: string) =>
  scope === 'one' ? selectorFor(el) : `.${CSS.escape(scope)}`

const STORAGE_KEY = 'dt-tweak:changes'
const NOTES_KEY = 'dt-tweak:notes'

/** Free-form comment for the agent, optionally pinned to an element at a breakpoint. */
type Note = {
  id: string
  page: string
  text: string
  bp: string
  viewport: number
  selector?: string
  element?: string
  blockType?: string | null
}

/** Scoped stylesheet: each change applies only inside its breakpoint's exact range. */
function changesCss(changes: Change[], page: string) {
  return changes
    .filter((c) => c.page === page)
    .map(
      (c) =>
        `@media ${MODES.find((m) => m.key === c.bp)?.exact ?? 'all'}{[data-gt~="${c.id}"]{${c.property}:${c.css} !important}}`,
    )
    .join('\n')
}

/** Tag matching elements with their change ids and (re)write the stylesheet in a document. */
function applyChanges(doc: Document, changes: Change[], page: string) {
  if (!doc.head || !doc.body) return
  let tag = doc.getElementById('dt-tweak-changes')
  if (!tag) {
    tag = doc.createElement('style')
    tag.id = 'dt-tweak-changes'
    doc.head.appendChild(tag)
  }
  const css = changesCss(changes, page)
  if (tag.textContent !== css) tag.textContent = css
  const want = new Map<Element, string[]>()
  for (const c of changes) {
    if (c.page !== page) continue
    let els: Element[] = []
    try {
      els =
        c.scope === 'class'
          ? Array.from(doc.querySelectorAll(c.selector))
          : [doc.querySelector(c.selector)].filter((e): e is Element => !!e)
    } catch {
      /* stale selector */
    }
    for (const el of els) want.set(el, [...(want.get(el) ?? []), c.id])
  }
  doc.querySelectorAll('[data-gt]').forEach((el) => {
    if (!want.has(el)) el.removeAttribute('data-gt')
  })
  want.forEach((ids, el) => {
    const v = ids.join(' ')
    if (el.getAttribute('data-gt') !== v) el.setAttribute('data-gt', v)
  })
}

/* ---------- token discovery ---------- */

const TOKEN_GROUPS: {
  key: string
  label: string
  match: (n: string) => boolean
}[] = [
  {key: 'space', label: 'Space', match: (n) => /^--space-/.test(n)},
  {
    key: 'section',
    label: 'Section space',
    match: (n) => /^--section-space-/.test(n),
  },
  {
    key: 'font-main',
    label: 'Type: main',
    match: (n) => /^--font-size-main-/.test(n),
  },
  {
    key: 'font-other',
    label: 'Type: other',
    match: (n) => /^--font-size-/.test(n) && !/^--font-size-main-/.test(n),
  },
  {
    key: 'container',
    label: 'Containers',
    match: (n) => /^--container-/.test(n),
  },
]

const isLayout = (cs: CSSStyleDeclaration) => /flex|grid/.test(cs.display)
const isFlex = (cs: CSSStyleDeclaration) => /flex/.test(cs.display)

const CONTROLS: Control[] = [
  {
    prop: 'margin-top',
    label: 'Space above',
    kind: 'token',
    groups: ['space', 'section'],
  },
  {
    prop: 'margin-bottom',
    label: 'Space below',
    kind: 'token',
    groups: ['space', 'section'],
  },
  {
    prop: 'padding-top',
    label: 'Inner top',
    kind: 'token',
    groups: ['space', 'section'],
  },
  {
    prop: 'padding-bottom',
    label: 'Inner bottom',
    kind: 'token',
    groups: ['space', 'section'],
  },
  {
    prop: 'padding-left',
    label: 'Inner left',
    kind: 'token',
    groups: ['space', 'section'],
  },
  {
    prop: 'padding-right',
    label: 'Inner right',
    kind: 'token',
    groups: ['space', 'section'],
  },
  {
    prop: 'gap',
    label: 'Gap between',
    kind: 'token',
    groups: ['space', 'section'],
    when: isLayout,
  },
  {
    prop: 'font-size',
    label: 'Size',
    kind: 'token',
    groups: ['font-main', 'font-other'],
  },
  {
    prop: 'line-height',
    label: 'Line height',
    kind: 'enum',
    values: [
      '0.9',
      '0.95',
      '1',
      '1.05',
      '1.1',
      '1.15',
      '1.2',
      '1.25',
      '1.3',
      '1.35',
      '1.4',
      '1.5',
      '1.6',
      '1.75',
    ],
  },
  {
    prop: 'max-width',
    label: 'Max width',
    kind: 'token',
    groups: ['container'],
  },
  {
    // Line length in ch (ui/measure.ts, Heading): only on elements that have one
    prop: '--measure',
    label: 'Measure (ch)',
    kind: 'enum',
    values: Array.from({length: 45}, (_, i) => `${8 + i * 0.5}ch`),
    when: (cs) => Boolean(cs.getPropertyValue('--measure').trim()),
  },
  {
    prop: 'display',
    label: 'Display',
    kind: 'enum',
    values: ['block', 'flex', 'grid', 'inline-flex'],
  },
  {
    prop: 'flex-direction',
    label: 'Direction',
    kind: 'enum',
    values: ['row', 'column', 'row-reverse', 'column-reverse'],
    when: isFlex,
  },
  {
    prop: 'align-items',
    label: 'Align',
    kind: 'enum',
    values: ['stretch', 'flex-start', 'center', 'flex-end', 'baseline'],
    when: isLayout,
  },
  {
    prop: 'justify-content',
    label: 'Justify',
    kind: 'enum',
    values: ['flex-start', 'center', 'flex-end', 'space-between'],
    when: isLayout,
  },
]

function readRootVarNames(doc: Document): string[] {
  const names = new Set<string>()
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      const sr = rule as CSSStyleRule
      if (typeof sr.selectorText === 'string' && /(^|,)\s*:root\s*(,|$)/.test(sr.selectorText)) {
        for (const p of Array.from(sr.style)) if (p.startsWith('--')) names.add(p)
      } else if ('cssRules' in rule) {
        visit((rule as CSSGroupingRule).cssRules)
      }
    }
  }
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      visit(sheet.cssRules)
    } catch {
      /* cross-origin sheet */
    }
  }
  return Array.from(names)
}

/** Resolve every token to px at the current viewport (tokens are fluid + per-breakpoint). */
function resolveTokens(doc: Document): Record<string, TokenGroup> {
  const names = readRootVarNames(doc)
  const probe = doc.createElement('div')
  probe.style.cssText =
    'position:absolute;visibility:hidden;pointer-events:none;max-width:none;min-width:0;left:-9999px;top:0'
  doc.body.appendChild(probe)
  const out: Record<string, TokenGroup> = {}
  for (const g of TOKEN_GROUPS) out[g.key] = {label: g.label, tokens: []}
  for (const name of names) {
    const group = TOKEN_GROUPS.find((g) => g.match(name))
    if (!group) continue
    probe.style.width = `var(${name})`
    const px = parseFloat(csOf(probe).width)
    if (Number.isFinite(px)) out[group.key].tokens.push({name, px})
  }
  probe.remove()
  for (const g of Object.values(out))
    g.tokens.sort((a, b) => a.px - b.px || a.name.localeCompare(b.name))
  return out
}

/* ---------- element helpers ---------- */

function selectorFor(el: Element): string {
  const parts: string[] = []
  let node: Element | null = el
  while (node && node !== el.ownerDocument.body && parts.length < 6) {
    if (node.id) {
      parts.unshift(`#${CSS.escape(node.id)}`)
      break
    }
    const cls = Array.from(node.classList).find((c) => hasPrefix(c))
    let part = node.tagName.toLowerCase() + (cls ? `.${CSS.escape(cls)}` : '')
    const parent: Element | null = node.parentElement
    if (parent) {
      const same = Array.from(parent.children).filter((c) => c.tagName === node!.tagName)
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`
    }
    parts.unshift(part)
    node = parent
  }
  return parts.join(' > ')
}

function blockInfo(el: Element) {
  const wrap = el.closest<HTMLElement>('[data-block]')
  const key = wrap?.getAttribute('data-sanity')?.match(/_key=="([^"]+)"/)?.[1] ?? null
  return {blockType: wrap?.dataset.block ?? null, blockKey: key}
}

function matchToken(px: number, groups: string[], tokens: Record<string, TokenGroup>) {
  for (const g of groups) {
    const hit = tokens[g]?.tokens.find((t) => Math.abs(t.px - px) < 0.6)
    if (hit) return hit.name
  }
  return null
}

/** Strip runtime-only fields before sending. */
const serialise = (changes: Change[]) => changes

const fmt = (px: number) => `${Math.round(px * 10) / 10}px`

/* ---------- spacing visualisation ---------- */

type Band = {
  x: number
  y: number
  w: number
  h: number
  kind: 'margin' | 'padding' | 'gap'
  px: number
}

/** Margin, padding and gap areas of an element, in viewport coords (like Figma redlines). */
function spacingBands(el: HTMLElement): Band[] {
  const r = el.getBoundingClientRect()
  const cs = csOf(el)
  const n = (p: string) => parseFloat(cs.getPropertyValue(p)) || 0
  const bands: Band[] = []
  const add = (b: Band) => b.w > 0.5 && b.h > 0.5 && bands.push(b)
  const mt = n('margin-top'),
    mb = n('margin-bottom'),
    pt = n('padding-top'),
    pb = n('padding-bottom'),
    pl = n('padding-left'),
    pr = n('padding-right')
  add({x: r.left, y: r.top - mt, w: r.width, h: mt, kind: 'margin', px: mt})
  add({x: r.left, y: r.bottom, w: r.width, h: mb, kind: 'margin', px: mb})
  add({x: r.left, y: r.top, w: r.width, h: pt, kind: 'padding', px: pt})
  add({
    x: r.left,
    y: r.bottom - pb,
    w: r.width,
    h: pb,
    kind: 'padding',
    px: pb,
  })
  add({
    x: r.left,
    y: r.top + pt,
    w: pl,
    h: r.height - pt - pb,
    kind: 'padding',
    px: pl,
  })
  add({
    x: r.right - pr,
    y: r.top + pt,
    w: pr,
    h: r.height - pt - pb,
    kind: 'padding',
    px: pr,
  })
  if (/flex|grid/.test(cs.display)) {
    const kids = Array.from(el.children)
      .map((k) => k.getBoundingClientRect())
      .filter((k) => k.width > 0 || k.height > 0)
    const column = /flex/.test(cs.display) ? cs.flexDirection.startsWith('column') : true
    for (let i = 0; i < kids.length - 1; i++) {
      const a = kids[i],
        b = kids[i + 1]
      if (column && b.top - a.bottom > 0.5)
        add({
          x: r.left,
          y: a.bottom,
          w: r.width,
          h: b.top - a.bottom,
          kind: 'gap',
          px: b.top - a.bottom,
        })
      if (!column && b.left - a.right > 0.5)
        add({
          x: a.right,
          y: r.top,
          w: b.left - a.right,
          h: r.height,
          kind: 'gap',
          px: b.left - a.right,
        })
    }
  }
  return bands
}

const SPACING_PROPS = [
  'margin-top',
  'margin-bottom',
  'padding-top',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'gap',
]

type Nearby = {
  el: HTMLElement
  depth: number
  prop: string
  px: number
  token: string | null
  label: string
}

/** Every non-zero spacing value on the element and its wrappers, up to the block boundary. */
function nearbySpacing(el: HTMLElement, tokens: Record<string, TokenGroup>): Nearby[] {
  const out: Nearby[] = []
  let node: HTMLElement | null = el
  let depth = 0
  while (node && node !== el.ownerDocument.body && depth < 6) {
    const cs = csOf(node)
    const label =
      Array.from(node.classList).find((c) => hasPrefix(c) && c.includes('__')) ??
      Array.from(node.classList).find((c) => hasPrefix(c)) ??
      node.tagName.toLowerCase()
    for (const prop of SPACING_PROPS) {
      if (prop === 'gap' && !/flex|grid/.test(cs.display)) continue
      const px = parseFloat(cs.getPropertyValue(prop))
      if (px > 0.5)
        out.push({
          el: node,
          depth,
          prop,
          px,
          token: matchToken(px, ['space', 'section'], tokens),
          label,
        })
    }
    if (node.hasAttribute('data-block')) break
    node = node.parentElement
    depth++
  }
  return out
}

const BAND_COLOR = {margin: '#f59e0b', padding: '#22c55e', gap: '#d946ef'}

/* ---------- prompt ---------- */

function buildPrompt(changes: Change[], tokens: TokenDraft | null, notes: Note[] = []) {
  const parts = [
    `Apply these design changes to the codebase. They were made visually in the tweak tools and are exact: use the values and tokens given, do not pick different ones. Work on a new branch.`,
  ]
  if (tokens) {
    parts.push(`## Token changes (${tokens.count})

${tokens.lines.map((l) => `- ${l}`).join('\n')}

How to apply:
- Fluid tokens: "stops" are exact (width px → value px); replace any min/max for that token. If "range" is given, it is the new fluid viewport range.
- Fixed tokens: "fixed" values are per breakpoint mode → token key.
${config().agentNotes.tokens ?? '- Update the token source files, rebuild the token CSS and check it changed as expected.'}
- List the changed tokens in your summary so the designer can update the design file to match.

\`\`\`json
${JSON.stringify(tokens.payload, null, 2)}
\`\`\``)
  }
  if (changes.length) {
    parts.push(`## Element changes (${changes.length})

For each change:
- Find the CSS that styles this element (start from its classes; the block type tells you which component renders it).
- Set the property to the change's "css" value (var(<token>) for spacing/type tokens; a plain ratio for line-height) in that rule, only at the change's breakpoint: ${breakpointGuide()}.
- "scope": "class" means the designer chose every element with that class (see "className"): change that class's rule so all of them update.
- "scope": "one" (or missing) means only this element: if its class is shared, add a modifier class for this instance instead and say so.
${config().agentNotes.elements ? config().agentNotes.elements + '\n' : ''}- Do not add inline styles. Summarise what you changed per change id.

\`\`\`json
${JSON.stringify(serialise(changes), null, 2)}
\`\`\``)
  }
  if (notes.length) {
    parts.push(`## Comments (${notes.length})

Free-form requests from the designer. Apply what's clear; if a comment is ambiguous, ask instead of guessing. Element comments include a selector and the breakpoint they were made at.

${notes
  .map((n) => {
    const where = [
      n.page,
      modeMeta(n.bp)?.label,
      n.element ? `on .${n.element}${n.blockType ? ` (${n.blockType})` : ''}` : 'page',
    ]
      .filter(Boolean)
      .join(' · ')
    return `- [${where}] ${n.text}${n.selector ? `\n  selector: \`${n.selector}\`` : ''}`
  })
  .join('\n')}`)
  }
  return parts.join('\n\n') + '\n'
}

/* ---------- component ---------- */

const noopSubscribe = () => () => {}

/** Don't render inside iframes (the Tokens panel's breakpoint preview, Sanity Presentation). */
export type TweakOverlayProps = {
  /** Tweaks panel open (click elements to edit them) */
  tweaks: boolean
  /** Tokens panel open (edit token values) */
  tokens: boolean
  /** close both: the top bar's × */
  onClose: () => void
  /** close one panel: its header × */
  onCloseTweaks?: () => void
  onCloseTokens?: () => void
  /** unsent counts, for the launcher dots */
  onCounts?: (c: {tweak: number; tokens: number}) => void
}

export default function TweakOverlayGate(props: TweakOverlayProps) {
  const inFrame = useSyncExternalStore(
    noopSubscribe,
    () => window.self !== window.top,
    () => false,
  )
  return inFrame ? null : <TweakOverlay {...props} />
}

function TweakOverlay({
  tweaks,
  tokens: tokensOpen,
  onClose,
  onCloseTweaks,
  onCloseTokens,
  onCounts,
}: TweakOverlayProps) {
  const [tab, setTab] = useState<'canvas' | 'changes'>('canvas')
  // Tweak and Tokens are separate launcher toggles that share the top bar; either opens it
  const open = tweaks || tokensOpen

  // lets other dev tools (Comments) hide their button while Tweak is open
  useEffect(() => {
    document.documentElement.classList.toggle('dt-tweak-open', open)
    return () => document.documentElement.classList.remove('dt-tweak-open')
  }, [open])

  const [elMin, setElMin] = useState(false)
  const [tokMin, setTokMin] = useState(false)
  // picking elements on the page only while the Elements panel is open
  const active = tweaks && !elMin
  const vp = useViewportState(open)
  const [hoverRect, setHoverRect] = useState<DOMRect | null>(null)
  const [rawSelected, setSelected] = useState<HTMLElement | null>(null)
  // a selection only counts in the page being viewed (window or preview frame)
  const inView = (el: Element) =>
    vp.frameW == null ? el.ownerDocument === document : el.ownerDocument !== document
  const selected =
    rawSelected && rawSelected.isConnected && inView(rawSelected) ? rawSelected : null
  const [selRect, setSelRect] = useState<DOMRect | null>(null)
  const [bands, setBands] = useState<Band[]>([])
  const [tokens, setTokens] = useState<Record<string, TokenGroup>>({})
  const [changes, setChanges] = useState<Change[]>([])
  const [restored, setRestored] = useState(false)
  const [showAllFor, setShowAllFor] = useState<HTMLElement | null>(null)
  const [notes, setNotes] = useState<Note[]>([])
  const [noteText, setNoteText] = useState('')
  // the comment is tagged to the selected element unless the user unpins it
  const [untaggedFor, setUntaggedFor] = useState<HTMLElement | null>(null)
  const [pins, setPins] = useState<{id: string; n: number; x: number; y: number; here: boolean}[]>(
    [],
  )
  const [openNote, setOpenNote] = useState<string | null>(null)
  // 'one' or a class name; resets to 'one' when the selection changes
  const [scopeState, setScopeState] = useState<{
    el: HTMLElement | null
    scope: string
  }>({
    el: null,
    scope: 'one',
  })
  const [matchRects, setMatchRects] = useState<DOMRect[]>([])
  const scope = scopeState.el === selected ? scopeState.scope : 'one'
  const setScope = (v: string) => setScopeState({el: selected, scope: v})
  const [showLayers, setShowLayers] = useState(true)
  // token edits live in the Tokens panel; it reports them here so both go out together
  const [tokenDraft, setTokenDraft] = useState<TokenDraft | null>(null)
  const [tokensKey, setTokensKey] = useState(0)
  const pathname = usePathname()
  const [tick, setTick] = useState(0) // re-read computed styles after edits
  const [status, setStatus] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const drag = useDraggablePanel()

  // the overlay's own UI and the launcher are never picked as page elements
  const insideOverlay = (t: EventTarget | null) =>
    !!(
      t instanceof Node &&
      (rootRef.current?.contains(t) || document.getElementById('dt-launcher')?.contains(t))
    )

  // crosshair cursor over the page while tweaking
  useEffect(() => {
    document.documentElement.classList.toggle('dt-tweaking', active)
    const fd = vp.frameW != null ? vp.frameRef.current?.contentDocument : null
    if (fd?.head && active && !fd.getElementById('dt-tweak-cursor')) {
      const st = fd.createElement('style')
      st.id = 'dt-tweak-cursor'
      st.textContent = '*{cursor:crosshair!important}'
      fd.head.appendChild(st)
    }
    if (fd && !active) fd.getElementById('dt-tweak-cursor')?.remove()
    return () => document.documentElement.classList.remove('dt-tweaking')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, vp.frameW != null, vp.frameLoads])

  // token discovery (and re-resolve on resize: tokens are fluid)
  useEffect(() => {
    if (!active) return
    const id = requestAnimationFrame(() => {
      const doc = vp.viewDoc()
      if (!doc?.body) return
      setTokens(resolveTokens(doc))
      setTick((n) => n + 1)
    })
    return () => cancelAnimationFrame(id)
  }, [active, vp])

  // hover + click-to-select (capture phase so links/buttons don't fire)
  useEffect(() => {
    if (!active) return
    const onMove = (e: MouseEvent) => {
      if (insideOverlay(e.target)) return
      const el = e.target as HTMLElement
      if (!el.getBoundingClientRect) return
      setHoverRect(vp.toViewport(el.getBoundingClientRect(), el))
    }
    const onClick = (e: MouseEvent) => {
      if (insideOverlay(e.target)) return
      e.preventDefault()
      e.stopPropagation()
      setSelected(e.target as HTMLElement)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null)
    }
    const frameDoc = vp.frameW != null ? vp.frameRef.current?.contentDocument : null
    const docs = frameDoc ? [document, frameDoc] : [document]
    for (const d of docs) {
      d.addEventListener('mousemove', onMove, true)
      d.addEventListener('click', onClick, true)
      d.addEventListener('keydown', onKey)
    }
    return () => {
      for (const d of docs) {
        d.removeEventListener('mousemove', onMove, true)
        d.removeEventListener('click', onClick, true)
        d.removeEventListener('keydown', onKey)
      }
      setHoverRect(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, vp.frameW != null, vp.frameLoads])

  // keep the selection outline glued to the element while scrolling
  useEffect(() => {
    if (!selected) return
    let raf = 0
    const loop = () => {
      const alive = selected.isConnected
      setSelRect(alive ? vp.toViewport(selected.getBoundingClientRect(), selected) : null)
      setMatchRects(
        alive && scope !== 'one'
          ? Array.from(selected.ownerDocument.querySelectorAll(`.${CSS.escape(scope)}`))
              .filter((m) => m !== selected)
              .slice(0, 80)
              .map((m) => vp.toViewport(m.getBoundingClientRect(), m))
          : [],
      )
      setBands(
        alive
          ? spacingBands(selected).map((b) => {
              const r = vp.toViewport({left: b.x, top: b.y, width: b.w, height: b.h}, selected)
              return {...b, x: r.left, y: r.top, w: r.width, h: r.height}
            })
          : [],
      )
      raf = requestAnimationFrame(loop)
    }
    loop()
    return () => cancelAnimationFrame(raf)
  }, [selected, vp, scope])

  // Switching breakpoint can swap the page being viewed (window ↔ preview frame).
  // Remember what's selected and how far down the page is, then carry both across.
  const selSelector = useRef<string | null>(null)
  const scrollRatio = useRef(0)
  useEffect(() => {
    if (rawSelected?.isConnected) selSelector.current = selectorFor(rawSelected)
  }, [rawSelected])
  useEffect(() => {
    if (!open) return
    const doc = vp.viewDoc()
    const win = doc?.defaultView
    if (!doc || !win) return
    const onScroll = () => {
      const max = doc.documentElement.scrollHeight - win.innerHeight
      scrollRatio.current = max > 0 ? win.scrollY / max : 0
    }
    win.addEventListener('scroll', onScroll, {passive: true})
    return () => win.removeEventListener('scroll', onScroll)
  }, [open, vp])
  useEffect(() => {
    if (!open) return
    // wait a beat so the frame's page has laid out
    const t = setTimeout(() => {
      const doc = vp.viewDoc()
      const win = doc?.defaultView
      if (!doc?.body || !win) return
      let el: HTMLElement | null = null
      try {
        el = selSelector.current ? doc.querySelector<HTMLElement>(selSelector.current) : null
      } catch {
        el = null
      }
      if (el && el !== rawSelected) {
        setScopeState((prev) => ({
          el,
          scope: prev.el === rawSelected ? prev.scope : 'one',
        }))
        setSelected(el)
        el.scrollIntoView({
          block: 'center',
          behavior: 'instant' as ScrollBehavior,
        })
      } else if (!el) {
        const max = doc.documentElement.scrollHeight - win.innerHeight
        win.scrollTo({
          top: scrollRatio.current * max,
          behavior: 'instant' as ScrollBehavior,
        })
      }
    }, 120)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, vp.frameW != null, vp.frameLoads])

  // numbered pins on commented elements
  useEffect(() => {
    if (!open) return
    let raf = 0
    let last = ''
    const loop = () => {
      const doc = vp.viewDoc()
      const out: {
        id: string
        n: number
        x: number
        y: number
        here: boolean
      }[] = []
      notes.forEach((nt, i) => {
        if (!doc || nt.page !== pathname || !nt.selector) return
        let el: Element | null = null
        try {
          el = doc.querySelector(nt.selector)
        } catch {
          el = null
        }
        if (!el) return
        const r = vp.toViewport(el.getBoundingClientRect(), el)
        out.push({
          id: nt.id,
          n: i + 1,
          x: r.left,
          y: r.top,
          here: nt.bp === vp.bp,
        })
      })
      const key = JSON.stringify(out)
      if (key !== last) {
        last = key
        setPins(out)
      }
      raf = requestAnimationFrame(loop)
    }
    loop()
    return () => cancelAnimationFrame(raf)
  }, [open, notes, pathname, vp])

  /** Select a comment's element (and switch to its breakpoint if needed). */
  const revealNote = (nt: Note) => {
    setOpenNote(nt.id)
    if (nt.bp !== vp.bp) {
      vp.setFrameW(nt.bp === vp.screenMode ? null : SNAP_WIDTH[nt.bp])
      return
    }
    if (!nt.selector) return
    const el = vp.viewDoc()?.querySelector<HTMLElement>(nt.selector)
    if (el) {
      setElMin(false)
      setSelected(el)
    }
  }

  // restore changes saved in this browser (survive reloads until applied to code)
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setChanges(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'))
        setNotes(JSON.parse(localStorage.getItem(NOTES_KEY) || '[]'))
      } catch {
        /* ignore bad storage */
      }
      setRestored(true)
    }, 0)
    return () => clearTimeout(t)
  }, [])
  useEffect(() => {
    if (restored) localStorage.setItem(STORAGE_KEY, JSON.stringify(changes))
    if (restored) localStorage.setItem(NOTES_KEY, JSON.stringify(notes))
  }, [changes, notes, restored])

  // apply changes as breakpoint-scoped CSS, in the window and the preview frame;
  // re-tag elements whenever the DOM changes (client navigation, React re-renders)
  useEffect(() => {
    const frameDoc = vp.frameW != null ? vp.frameRef.current?.contentDocument : null
    const docs = frameDoc ? [document, frameDoc] : [document]
    let raf = 0
    const run = () => {
      raf = 0
      for (const d of docs) applyChanges(d, changes, pathname)
    }
    run()
    const observers = docs.map((d) => {
      const o = new MutationObserver(() => {
        if (!raf) raf = requestAnimationFrame(run)
      })
      if (d.body) o.observe(d.body, {childList: true, subtree: true})
      return o
    })
    return () => {
      observers.forEach((o) => o.disconnect())
      cancelAnimationFrame(raf)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changes, pathname, vp.frameW != null, vp.frameLoads])

  const changeFor = (el: Element, prop: string, bp: string) => {
    const sel = targetSelector(el, scope)
    return changes.find(
      (ch) => ch.page === pathname && ch.selector === sel && ch.property === prop && ch.bp === bp,
    )
  }

  const rows = useMemo(() => {
    if (!selected) return []
    const cs = csOf(selected)
    return CONTROLS.filter((c) => !c.when || c.when(cs)).map((c) => {
      const value = cs.getPropertyValue(c.prop).trim()
      const px = parseFloat(value)
      const token =
        c.kind === 'token' && Number.isFinite(px) ? matchToken(px, c.groups, tokens) : null
      const pending = changeFor(selected, c.prop, vp.bp)
      return {c, value, px, token, pending}
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, tokens, changes, tick, vp.bp])

  const nearby = useMemo(
    () => (selected ? nearbySpacing(selected, tokens) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected, tokens, changes, tick],
  )

  const apply = useCallback(
    (prop: string, next: string, isToken: boolean, from: {value: string; token: string | null}) => {
      if (!selected) return
      const existing = changeFor(selected, prop, vp.bp)
      const toPx = isToken
        ? Object.values(tokens)
            .flatMap((g) => g.tokens)
            .find((t) => t.name === next)?.px
        : undefined
      const w = vp.viewW
      const change: Change = {
        id: existing?.id ?? `t${Date.now().toString(36)}`,
        page: pathname,
        bp: vp.bp,
        breakpoint: describeWidth(w),
        viewport: w,
        selector: targetSelector(selected, scope),
        scope: scope === 'one' ? 'one' : 'class',
        className: scope === 'one' ? undefined : scope,
        ...blockInfo(selected),
        classes: Array.from(selected.classList),
        text: (selected.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60),
        property: prop,
        from: existing ? existing.from : from,
        to: {
          value: isToken ? (toPx != null ? fmt(toPx) : '') : next,
          token: isToken ? next : null,
        },
        css: isToken ? `var(${next})` : next,
      }
      setChanges((list) =>
        existing ? list.map((ch) => (ch.id === existing.id ? change : ch)) : [...list, change],
      )
      // re-read computed styles once the scoped stylesheet has applied
      requestAnimationFrame(() => setTick((n) => n + 1))
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected, changes, tokens, vp.viewW, vp.bp, pathname, scope],
  )

  /** Changes made on just this element (any breakpoint) that could move to its whole class. */
  const ownChanges = selected
    ? changes.filter(
        (c) => c.page === pathname && c.scope !== 'class' && c.selector === selectorFor(selected),
      )
    : []

  /** Move "only this one" changes to every element with the class (replacing class-wide duplicates). */
  const promoteToClass = (cls: string, only: Change[] = ownChanges) => {
    if (!only.length) return
    const ids = new Set(only.map((c) => c.id))
    const sel = `.${CSS.escape(cls)}`
    setChanges((list) => {
      const moved = list
        .filter((c) => ids.has(c.id))
        .map((c) => ({
          ...c,
          selector: sel,
          scope: 'class' as const,
          className: cls,
        }))
      const clash = (c: Change) =>
        moved.some((m) => m.selector === c.selector && m.property === c.property && m.bp === c.bp)
      return [...list.filter((c) => !ids.has(c.id) && !clash(c)), ...moved]
    })
    requestAnimationFrame(() => setTick((n) => n + 1))
  }

  /** The class a single-element change could be widened to, and how many elements share it. */
  const widenTarget = (ch: Change) => {
    if (ch.scope === 'class' || ch.page !== pathname) return null
    const cls = ch.classes.find((c) => hasPrefix(c))
    if (!cls) return null
    let count = 0
    try {
      count = vp.viewDoc()?.querySelectorAll(`.${CSS.escape(cls)}`).length ?? 0
    } catch {
      /* ignore */
    }
    return count > 1 ? {cls, count} : null
  }

  const undo = (ch: Change) => {
    setChanges((list) => list.filter((c) => c.id !== ch.id))
    requestAnimationFrame(() => setTick((n) => n + 1))
  }

  /** Jump to a change: switch to its breakpoint, or select its element if already there. */
  const reveal = (ch: Change) => {
    if (ch.bp !== vp.bp) return vp.setFrameW(ch.bp === vp.screenMode ? null : SNAP_WIDTH[ch.bp])
    const el = vp.viewDoc()?.querySelector<HTMLElement>(ch.selector)
    if (el) setSelected(el)
  }

  const total = changes.length + (tokenDraft?.count ?? 0) + notes.length
  const tokenCount = tokenDraft?.count ?? 0
  /** breakpoints with any unsent change: element tweaks or token values */
  const changedModes = [...new Set([...changes.map((c) => c.bp), ...(tokenDraft?.modes ?? [])])]
  useEffect(() => {
    onCounts?.({tweak: changes.length + notes.length, tokens: tokenCount})
  }, [changes.length, notes.length, tokenCount, onCounts])

  const noteTarget = selected && untaggedFor !== selected ? selected : null
  const addNote = () => {
    const text = noteText.trim()
    if (!text) return
    const target = noteTarget
    const label = target ? layerLabel(target) : null
    setNotes((list) => [
      ...list,
      {
        id: `n${Date.now().toString(36)}`,
        page: pathname,
        text,
        bp: vp.bp,
        viewport: vp.viewW,
        selector: target ? selectorFor(target) : undefined,
        element: label ? label.name || label.tag : undefined,
        blockType: target ? blockInfo(target).blockType : undefined,
      },
    ])
    setNoteText('')
  }

  // share the selection with the Tokens panel: the element + the wrapper its spacing comes from
  const tokenFocus = useMemo(() => {
    if (!selected) return null
    const src = nearby.some((n) => n.depth === 0) ? undefined : nearby.find((n) => n.depth > 0)?.el
    const label = layerLabel(selected)
    return {
      label: label.name || label.tag,
      els: src ? [selected, src] : [selected],
    }
  }, [selected, nearby])

  // Same method as the Comment tool: everything goes to the repo inbox (/api/comments), and sent
  // changes clear so they can't be sent twice. The last batch is kept for Undo.
  const [lastSent, setLastSent] = useState<{
    changes: Change[]
    notes: Note[]
    tokens: string | null
  } | null>(null)
  const markSent = (msg: string) => {
    setLastSent({changes, notes, tokens: localStorage.getItem(DRAFT_KEY)})
    setChanges([])
    setNotes([])
    localStorage.removeItem(DRAFT_KEY)
    setTokenDraft(null)
    setTokensKey((k) => k + 1)
    setStatus(msg)
  }
  const undoSent = () => {
    if (!lastSent) return
    setChanges((list) => [...lastSent.changes, ...list])
    setNotes((list) => [...lastSent.notes, ...list])
    if (lastSent.tokens) {
      localStorage.setItem(DRAFT_KEY, lastSent.tokens)
      setTokensKey((k) => k + 1) // remount the Tokens panel so it reloads the draft
    }
    setLastSent(null)
    setStatus(null)
  }

  const downloadMd = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([buildPrompt(changes, tokenDraft, notes)], {
        type: 'text/markdown',
      }),
    )
    a.download = `tweaks-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.md`
    a.click()
    URL.revokeObjectURL(a.href)
    markSent('✓ Downloaded and cleared.')
  }

  const copyPrompt = async () => {
    await navigator.clipboard.writeText(buildPrompt(changes, tokenDraft, notes))
    markSent('✓ Copied and cleared. Paste it into your agent.')
  }

  const [sending, setSending] = useState(false)
  const send = async (retry = false): Promise<void> => {
    setSending(true)
    try {
      const res = await fetch(config().endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-comments-passcode': localStorage.getItem(PASS_KEY) ?? '',
        },
        body: JSON.stringify({
          from: 'tweak',
          count: total,
          notes,
          site: window.location.origin,
          prompt: buildPrompt(changes, tokenDraft, notes),
          data: {
            changes: serialise(changes),
            tokens: tokenDraft?.payload ?? null,
          },
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (res.status === 401 && !retry) {
        const pass = window.prompt(
          localStorage.getItem(PASS_KEY) ? 'Wrong password. Review password:' : 'Review password:',
        )
        if (pass === null) return
        localStorage.setItem(PASS_KEY, pass)
        return send(true)
      }
      if (!res.ok) throw new Error(json.error ?? res.statusText)
      markSent(
        json.mode === 'github'
          ? `✓ Sent to the ${json.branch} branch.`
          : '✓ Sent. Tell your agent "do the comments".',
      )
    } catch (e) {
      setStatus(`Send failed: ${(e as Error).message}. Use Copy prompt instead.`)
    } finally {
      setSending(false)
    }
  }

  /** Drop every pending change: element tweaks and token edits. */
  const clearAll = () => {
    if (!confirm('Remove all pending changes (tokens and elements)?')) return
    setChanges([])
    setNotes([])
    localStorage.removeItem(DRAFT_KEY)
    setTokenDraft(null)
    setTokensKey((k) => k + 1) // remount the Tokens panel with no draft
    setStatus(null)
  }

  /** Same controls at the bottom of both panels: one way changes leave the browser. */
  const outbox = (
    <div className="vp-actions">
      <button disabled={!total} onClick={copyPrompt}>
        Copy prompt
      </button>
      <button className="vp-clear" disabled={!total} onClick={clearAll}>
        Clear all
      </button>
      <button className="gt-primary" disabled={!total || sending} onClick={() => send()}>
        {sending ? 'Sending…' : 'Send'}
      </button>
      <button
        className="vp-close"
        onClick={() => (onClose(), setSelected(null))}
        title="Close (changes stay)"
      >
        ✕
      </button>
      {status && !(tweaks && !elMin) && !(tokensOpen && !tokMin) && (
        <div className={status.startsWith('✓') ? 'vp-status' : 'vp-status vp-status--error'}>
          {status}{' '}
          {lastSent && (
            <button className="vp-undo" onClick={undoSent}>
              Undo
            </button>
          )}
          <button
            className="vp-status-x"
            onClick={() => (setStatus(null), setLastSent(null))}
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      )}
    </div>
  )

  /** Footer of each panel: the same outbox as the top bar (one send covers tweaks + tokens). */
  const panelFoot = (
    <>
      <div className="gt-actions">
        <button disabled={!total} onClick={copyPrompt}>
          Copy prompt
        </button>
        <button disabled={!total} onClick={downloadMd}>
          Download md
        </button>
        <button className="gt-primary" disabled={!total || sending} onClick={() => send()}>
          {sending ? 'Sending…' : 'Send'}
        </button>
      </div>
      {status && (
        <p className={status.startsWith('✓') ? 'gt-status' : 'gt-status gt-status--error'}>
          {status}
          {lastSent && (
            <button className="gt-undo" onClick={undoSent}>
              Undo
            </button>
          )}
        </p>
      )}
    </>
  )

  const short = (name: string) =>
    name
      .replace(/^--/, '')
      .replace(/^font-size-/, '')
      .replace(/^container-/, '')

  const renderControl = ({c, value, px, token, pending}: (typeof rows)[number]) => (
    <div
      key={c.prop}
      className={`gt-ctl${pending ? ' gt-ctl--changed' : ''}${c.kind === 'token' && (token || pending?.to.token) ? ' gt-ctl--token' : ''}`}
    >
      <span>{c.label}</span>
      {c.prop === 'flex-direction' ? (
        <span className="gt-toggle">
          {['row', 'column'].map((v) => (
            <button
              key={v}
              className={value.startsWith(v) ? 'on' : ''}
              onClick={(e) => (e.preventDefault(), apply(c.prop, v, false, {value, token: null}))}
            >
              {v === 'row' ? '→ Row' : '↓ Column'}
            </button>
          ))}
        </span>
      ) : c.prop === 'line-height' && c.kind === 'enum' ? (
        (() => {
          // computed line-height is px: show it as a ratio of the font size, like the CSS
          const fs = selected ? parseFloat(csOf(selected).fontSize) : NaN
          const now =
            value === 'normal' || !Number.isFinite(px) || !fs
              ? 'normal'
              : String(Math.round((px / fs) * 100) / 100)
          const cur = pending?.to.value ?? now
          return (
            <Dropdown
              value={cur}
              empty={cur}
              was={pending ? String(pending.from.value) : null}
              groups={[
                {
                  options: [...(c.values.includes(cur) ? [] : [cur]), ...c.values].map((v) => ({
                    value: v,
                    name: v,
                    hint: fs && v !== 'normal' ? `${Math.round(parseFloat(v) * fs)}px` : undefined,
                  })),
                },
              ]}
              display={(o) => (o.hint ? `${o.name} · ${o.hint}` : o.name)}
              onChange={(v) => apply(c.prop, v, false, {value: now, token: null})}
            />
          )
        })()
      ) : c.kind === 'token' ? (
        <Dropdown
          value={pending?.to.token ?? token ?? ''}
          display={(o) => `--${o.name}`}
          empty={Number.isFinite(px) ? `${Math.round(px)} (no token)` : value}
          was={
            pending
              ? `${pending.from.token ? short(pending.from.token) : pending.from.value}${pending.from.token && Number.isFinite(parseFloat(pending.from.value)) ? ` · ${Math.round(parseFloat(pending.from.value))}px` : ''}`
              : null
          }
          groups={c.groups.flatMap((g) =>
            tokens[g]?.tokens.length
              ? [
                  {
                    label: tokens[g].label,
                    options: tokens[g].tokens.map((t) => ({
                      value: t.name,
                      name: short(t.name),
                      hint: `${Math.round(t.px)}px`,
                    })),
                  },
                ]
              : [],
          )}
          onChange={(v) => apply(c.prop, v, true, {value: fmt(px), token})}
        />
      ) : (
        <Dropdown
          value={value}
          empty={value}
          was={pending ? String(pending.from.value) : null}
          groups={[
            {
              options: [...(c.values.includes(value) ? [] : [value]), ...c.values].map((v) => ({
                value: v,
                name: v.replace('flex-', '').replace('space-', 'space '),
              })),
            },
          ]}
          onChange={(v) => apply(c.prop, v, false, {value, token: null})}
        />
      )}
    </div>
  )

  const box = (r: DOMRect, color: string, dashed = false) => ({
    position: 'fixed' as const,
    left: r.left,
    top: r.top,
    width: r.width,
    height: r.height,
    outline: `2px ${dashed ? 'dashed' : 'solid'} ${color}`,
    outlineOffset: -1,
    pointerEvents: 'none' as const,
    zIndex: 2147483000,
  })

  return (
    <ViewportProvider value={vp}>
      <div ref={rootRef} id="dt-tweak" data-lenis-prevent>
        <style>{THEME_CSS + CSS_TEXT + TOKEN_PANEL_CSS + VIEWPORT_CSS}</style>
        {open && (
          <>
            <BreakpointBar marked={changedModes}>{outbox}</BreakpointBar>
            <PreviewStage insetLeft={16} insetRight={16} />
          </>
        )}
        <TokenPanel
          key={tokensKey}
          show={tokensOpen}
          onClose={() => (onCloseTokens ?? onClose)()}
          footer={panelFoot}
          minimized={tokMin}
          onToggleMin={() => setTokMin((m) => !m)}
          onDraft={setTokenDraft}
          focus={tokenFocus}
        />
        {active && hoverRect && <div style={box(hoverRect, 'var(--dt-change)', true)} />}
        {active && selected && selRect && <div style={box(selRect, 'var(--dt-change)')} />}
        {active &&
          selected &&
          matchRects.map((r, i) => <div key={`m${i}`} style={box(r, 'var(--dt-change)', true)} />)}
        {open &&
          pins.map((p) => {
            const nt = notes.find((x) => x.id === p.id)
            return (
              <button
                key={p.id}
                className={`gt-pin${p.here ? '' : ' gt-pin--other'}${openNote === p.id ? ' gt-pin--open' : ''}`}
                style={{
                  left: Math.max(4, p.x - 10),
                  top: Math.max(4, p.y - 10),
                }}
                onClick={() => nt && revealNote(nt)}
                title={nt ? `${nt.text}${p.here ? '' : ` (${modeMeta(nt.bp)?.label})`}` : ''}
              >
                {p.n}
              </button>
            )
          })}
        {active &&
          selected &&
          bands.map((b, i) => (
            <div
              key={i}
              className="gt-band"
              style={{
                left: b.x,
                top: b.y,
                width: b.w,
                height: b.h,
                background: `${BAND_COLOR[b.kind]}40`,
                borderColor: BAND_COLOR[b.kind],
              }}
            >
              {b.h >= 14 && b.w >= 18 && (
                <span style={{background: BAND_COLOR[b.kind]}}>{Math.round(b.px)}</span>
              )}
            </div>
          ))}

        {tweaks && (
          <aside className={elMin ? 'gt-panel gt-panel--min' : 'gt-panel'} style={drag.style}>
            <header
              className="gt-head"
              onPointerDown={drag.onPointerDown}
              onDoubleClick={drag.reset}
              title="Drag to move · double-click to reset"
            >
              <strong title={`Editing ${modeMeta(vp.bp).label}`}>Tweaks</strong>
              <button
                className="gt-min-btn"
                onClick={() => (setElMin((m) => !m), setSelected(null))}
                title={
                  elMin ? 'Open panel (click elements to edit)' : 'Minimise (stops element picking)'
                }
              >
                {elMin ? '+' : '–'}
              </button>
              <button
                className="gt-min-btn gt-close-btn"
                onClick={() => (onCloseTweaks ?? onClose)()}
                title="Close"
              >
                ×
              </button>
            </header>
            {!elMin && (
              <div className="gt-body">
                <div className="gt-row">
                  <div className="gt-tabs" role="tablist">
                    {(['canvas', 'changes'] as const).map((t) => (
                      <button
                        key={t}
                        role="tab"
                        aria-selected={tab === t}
                        className={tab === t ? 'on' : ''}
                        onClick={() => setTab(t)}
                      >
                        {t === 'canvas' ? 'Canvas' : 'Changes'}
                      </button>
                    ))}
                  </div>
                  <BreakpointIcons marked={changedModes} />
                </div>

                {tab === 'canvas' && !selected && (
                  <p className="gt-empty">Click anything on the page to edit it.</p>
                )}

                {tab === 'canvas' &&
                  selected &&
                  (() => {
                    const label = layerLabel(selected)
                    const showAll = showAllFor === selected
                    const ownSpacing = nearby.some((n) => n.depth === 0)
                    const source = !ownSpacing
                      ? (nearby.find((n) => n.depth > 0 && !/left|right/.test(n.prop)) ??
                        nearby.find((n) => n.depth > 0))
                      : undefined
                    const hasText = Array.from(selected.childNodes).some(
                      (n) => n.nodeType === 3 && n.textContent?.trim(),
                    )
                    const visible = (r: (typeof rows)[number]) => {
                      if (showAll || r.pending) return true
                      if (r.c.prop === 'display') return false
                      if (r.c.prop === 'font-size' || r.c.prop === 'line-height') return hasText
                      if (r.c.prop === 'max-width') return r.value !== 'none'
                      if (r.c.kind === 'token') return r.px > 0.5
                      return true
                    }
                    const section = (title: string, props: string[]) => {
                      const list = rows.filter((r) => props.includes(r.c.prop) && visible(r))
                      if (!list.length) return null
                      return (
                        <div className="gt-sec">
                          <div className="gt-sec-title">{title}</div>
                          {list.map(renderControl)}
                        </div>
                      )
                    }
                    const hidden = rows.filter((r) => !visible(r)).length
                    return (
                      <>
                        <div className="gt-sec">
                          <div className="gt-sec-title">Element</div>
                          <div className="gt-sel">
                            <span
                              className="gt-el-chip"
                              title={Array.from(selected.classList).join(' ')}
                            >
                              {label.name || label.tag}
                            </span>
                            <button
                              className={showLayers ? 'gt-layers on' : 'gt-layers'}
                              onClick={() => setShowLayers((s) => !s)}
                              title="Show the element tree"
                            >
                              Layers <Chevron />
                            </button>
                          </div>
                          {showLayers && (
                            <ul className="gt-tree" onMouseLeave={() => setHoverRect(null)}>
                              <LayerNode
                                el={
                                  selected.closest('[data-block]') ??
                                  selected.closest('header, footer, main') ??
                                  selected.ownerDocument.body
                                }
                                depth={0}
                                selected={selected}
                                onSelect={setSelected}
                                onHover={(el) =>
                                  setHoverRect(
                                    el ? vp.toViewport(el.getBoundingClientRect(), el) : null,
                                  )
                                }
                              />
                            </ul>
                          )}
                        </div>
                        {(() => {
                          const goClasses = Array.from(selected.classList).filter((c) =>
                            hasPrefix(c),
                          )
                          if (!goClasses.length) return null
                          return (
                            <>
                              <div className="gt-ctl gt-scope">
                                <span>Apply to</span>
                                <Dropdown
                                  value={scope}
                                  empty="Only this one"
                                  groups={[
                                    {options: [{value: 'one', name: 'Only this one'}]},
                                    {
                                      label: 'Every element with the class',
                                      options: goClasses.map((c) => ({
                                        value: c,
                                        name: `All .${stripPrefix(c)}`,
                                        hint: String(
                                          selected.ownerDocument.querySelectorAll(
                                            `.${CSS.escape(c)}`,
                                          ).length,
                                        ),
                                      })),
                                    },
                                  ]}
                                  onChange={setScope}
                                />
                              </div>
                              {scope !== 'one' && ownChanges.length > 0 && (
                                <div className="gt-promote">
                                  <span>
                                    {ownChanges.length} change
                                    {ownChanges.length > 1 ? 's' : ''}{' '}
                                    {ownChanges.length > 1 ? 'are' : 'is'} on just this one. Apply{' '}
                                    {ownChanges.length > 1 ? 'them' : 'it'} to all .
                                    {stripPrefix(scope)} (
                                    {
                                      selected.ownerDocument.querySelectorAll(
                                        `.${CSS.escape(scope)}`,
                                      ).length
                                    }
                                    )?
                                  </span>
                                  <button
                                    className="gt-primary-sm"
                                    onClick={() => promoteToClass(scope)}
                                  >
                                    Apply to all
                                  </button>
                                </div>
                              )}
                            </>
                          )
                        })()}

                        {source && (
                          <p className="gt-source">
                            The space around this comes from <b>.{source.label}</b> (
                            {source.prop.replace('-', ' ')}).{' '}
                            <button className="gt-link" onClick={() => setSelected(source.el)}>
                              Select it
                            </button>
                          </p>
                        )}

                        {section('Spacing', [
                          'margin-top',
                          'margin-bottom',
                          'padding-top',
                          'padding-bottom',
                          'padding-left',
                          'padding-right',
                          'gap',
                        ])}
                        {section('Type', ['font-size', 'line-height'])}
                        {section('Layout', [
                          'display',
                          'flex-direction',
                          'align-items',
                          'justify-content',
                          'max-width',
                          '--measure',
                        ])}

                        {(hidden > 0 || showAll) && (
                          <button
                            className="gt-link gt-more"
                            onClick={() => setShowAllFor(showAll ? null : selected)}
                          >
                            {showAll ? 'Show less' : `Show all (${hidden} more)`}
                          </button>
                        )}
                      </>
                    )
                  })()}

                {tab === 'changes' &&
                  (changes.length || notes.length ? (
                    <div className="gt-sec">
                      <div className="gt-sec-title">Changes</div>
                      <ul className="gt-list">
                        {notes.map((n, i) => (
                          <li
                            key={n.id}
                            className={openNote === n.id ? 'gt-note gt-note--open' : 'gt-note'}
                          >
                            <div className="gt-item">
                              <button
                                className="gt-link gt-note-where"
                                onClick={() => revealNote(n)}
                                title="Select this element"
                              >
                                <b>{i + 1}</b> {n.element ? n.element : 'page'}
                              </button>
                              <span className="gt-note-text">{n.text}</span>
                              <span className="gt-bp">{modeMeta(n.bp)?.label}</span>
                            </div>
                            <button
                              className="gt-x"
                              onClick={() => setNotes((list) => list.filter((x) => x.id !== n.id))}
                              aria-label="Remove comment"
                            >
                              ×
                            </button>
                          </li>
                        ))}
                        {[...changes].reverse().map((ch) => {
                          const widen = widenTarget(ch)
                          return (
                            <li key={ch.id}>
                              <div className="gt-item">
                                <button
                                  className="gt-change-el"
                                  onClick={() => reveal(ch)}
                                  title={`${ch.page} · ${ch.selector}`}
                                >
                                  {ch.scope === 'class' && ch.className
                                    ? `all .${stripPrefix(ch.className)}`
                                    : stripPrefix(
                                        ch.classes.find((c) => hasPrefix(c)) ??
                                          ch.selector.split(' > ').pop() ??
                                          '',
                                      )}
                                </button>
                                <span>
                                  {CONTROLS.find((c) => c.prop === ch.property)?.label ??
                                    ch.property}{' '}
                                  →{' '}
                                  <b className="gt-change-to">
                                    {ch.to.token?.replace(/^--/, '') ?? ch.to.value}
                                  </b>
                                </span>
                                <span className={ch.bp === vp.bp ? 'gt-bp gt-bp--on' : 'gt-bp'}>
                                  {modeMeta(ch.bp)?.label ?? ch.breakpoint}
                                </span>
                                {widen && (
                                  <button
                                    className="gt-widen"
                                    onClick={() => promoteToClass(widen.cls, [ch])}
                                    title={`Apply this change to all ${widen.count} .${stripPrefix(widen.cls)} elements at ${modeMeta(ch.bp)?.label ?? ch.breakpoint}`}
                                  >
                                    All .{stripPrefix(widen.cls)} ({widen.count})
                                  </button>
                                )}
                              </div>
                              <button className="gt-x" onClick={() => undo(ch)} aria-label="Undo">
                                ×
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                      <button className="gt-clear" onClick={clearAll}>
                        Clear all
                      </button>
                    </div>
                  ) : (
                    <p className="gt-empty">No changes yet. Edit something on the Canvas tab.</p>
                  ))}

                {panelFoot}
              </div>
            )}
          </aside>
        )}
      </div>
    </ViewportProvider>
  )
}

/* ---------- dropdown ---------- */

type DropdownOption = {value: string; name: string; hint?: string}

/**
 * Token picker: groups (SPACE, …), each option "name  px", the current one highlighted, and
 * "Was …" under the list once the value has been changed.
 */
function Dropdown({
  value,
  empty,
  display,
  was = null,
  groups,
  onChange,
}: {
  value: string
  /** shown when the value is not one of the options */
  empty: string
  /** button text for an option (default: its name) */
  display?: (o: DropdownOption) => string
  /** the value before the change, or null when unchanged */
  was?: string | null
  groups: {label?: string; options: DropdownOption[]}[]
  onChange: (value: string) => void
}) {
  const [box, setBox] = useState<{left: number; top: number; maxH: number} | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!box) return
    const close = (e: Event) => {
      const t = e.target
      if (t instanceof Node && (list.current?.contains(t) || btn.current?.contains(t))) return
      setBox(null)
      // a click on the page that closes the menu only closes it: don't pick an element too
      if (
        e.type === 'pointerdown' &&
        t instanceof Node &&
        !btn.current?.closest('#dt-tweak')?.contains(t)
      ) {
        const swallow = (ev: Event) => (ev.preventDefault(), ev.stopPropagation())
        window.addEventListener('click', swallow, {capture: true, once: true})
        setTimeout(() => window.removeEventListener('click', swallow, true), 500)
      }
    }
    // Esc closes just the menu (not the selection): catch it before the page handlers
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setBox(null)
    }
    document.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', key, true)
    // centre the current option without scrolling anything else
    const m = list.current
    const on = m?.querySelector<HTMLElement>('.on')
    if (m && on) m.scrollTop = on.offsetTop - m.clientHeight / 2 + on.offsetHeight / 2
    return () => {
      document.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [box])
  const current = groups.flatMap((g) => g.options).find((o) => o.value === value)
  const toggle = (e: React.MouseEvent) => {
    e.preventDefault()
    if (box) return setBox(null)
    const r = btn.current!.getBoundingClientRect()
    const W = 200
    const below = window.innerHeight - r.bottom - 12
    const above = r.top - 12
    const down = below >= 240 || below >= above
    const maxH = Math.min(360, down ? below : above)
    const top = down ? r.bottom + 4 : r.top - 4 - maxH
    setBox({left: Math.min(r.right - W, window.innerWidth - W - 8), top: Math.max(8, top), maxH})
  }
  return (
    <>
      <button ref={btn} type="button" className="gt-select" onClick={toggle} aria-expanded={!!box}>
        <span>{current ? (display ? display(current) : current.name) : empty}</span>
        <Chevron />
      </button>
      {box && (
        <div
          ref={list}
          className="gt-menu"
          style={{left: box.left, top: box.top, maxHeight: box.maxH}}
          role="listbox"
        >
          {groups.map((g, i) => (
            <div key={g.label ?? i}>
              {i > 0 && <hr />}
              {g.label && <div className="gt-menu-group">{g.label}</div>}
              {g.options.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={o.value === value}
                  className={o.value === value ? 'on' : ''}
                  onClick={() => (onChange(o.value), setBox(null))}
                >
                  <span>{o.name}</span>
                  {o.hint && <em>{o.hint}</em>}
                </button>
              ))}
            </div>
          ))}
          {was && (
            <>
              <hr />
              <div className="gt-menu-was">Was: {was}</div>
            </>
          )}
        </div>
      )}
    </>
  )
}

/* ---------- layers tree ---------- */

function layerLabel(el: Element) {
  const go = Array.from(el.classList).filter((c) => hasPrefix(c))
  const main = go.find((c) => c.includes('__')) ?? go[0]
  if (main) return {tag: el.tagName.toLowerCase(), name: stripPrefix(main)}
  const block = (el as HTMLElement).dataset?.block
  return {
    tag: el.tagName.toLowerCase(),
    name: block ? `block: ${block}` : '',
  }
}

function hasSpacing(el: Element) {
  const cs = csOf(el)
  return (
    SPACING_PROPS.some((p) => p !== 'gap' && parseFloat(cs.getPropertyValue(p)) > 0.5) ||
    (/flex|grid/.test(cs.display) && parseFloat(cs.columnGap || cs.gap) > 0.5) ||
    (/flex|grid/.test(cs.display) && parseFloat(cs.rowGap) > 0.5)
  )
}

function LayerNode({
  el,
  depth,
  selected,
  onSelect,
  onHover,
}: {
  el: Element
  depth: number
  selected: HTMLElement
  onSelect: (el: HTMLElement) => void
  onHover: (el: HTMLElement | null) => void
}) {
  const [open, setOpen] = useState<boolean | null>(null)
  const onPath = el === selected || el.contains(selected)
  const kids =
    el.tagName === 'svg'
      ? []
      : Array.from(el.children).filter((k) => !['SCRIPT', 'STYLE', 'TEMPLATE'].includes(k.tagName))
  const expanded = open ?? onPath
  const {tag, name} = layerLabel(el)
  return (
    <li>
      <div
        className={el === selected ? 'gt-layer gt-layer--sel' : 'gt-layer'}
        style={{paddingLeft: 6 + depth * 10}}
        onMouseEnter={() => onHover(el as HTMLElement)}
        onMouseLeave={() => onHover(null)}
      >
        <button className="gt-twisty" disabled={!kids.length} onClick={() => setOpen(!expanded)}>
          {kids.length ? (expanded ? '▾' : '▸') : ''}
        </button>
        <button className="gt-layer-name" onClick={() => onSelect(el as HTMLElement)}>
          <span className="gt-muted">{tag}</span> {name}
        </button>
      </div>
      {expanded && kids.length > 0 && (
        <ul>
          {kids.slice(0, 40).map((k, i) => (
            <LayerNode
              key={i}
              el={k}
              depth={depth + 1}
              selected={selected}
              onSelect={onSelect}
              onHover={onHover}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

const CSS_TEXT = `
/* crosshair over the page only: never over the tool's own UI or the launcher */
html.dt-tweaking, html.dt-tweaking * { cursor: crosshair !important; }
html.dt-tweaking :is(#dt-tweak, #dt-launcher) * { cursor: default !important; }
html.dt-tweaking :is(#dt-tweak, #dt-launcher) :is(button:not(:disabled), button:not(:disabled) *, select, summary, summary *) { cursor: pointer !important; }
html.dt-tweaking #dt-tweak input { cursor: text !important; }
html.dt-tweaking #dt-tweak :is(.gt-head, .vp-bar) { cursor: grab !important; }
#dt-tweak, #dt-tweak * { box-sizing: border-box; font: 400 12px/1.4 var(--dt-font); letter-spacing: 0; text-transform: none; -webkit-font-smoothing: antialiased; }
#dt-tweak button { cursor: pointer; border: 0; background: var(--dt-active); color: var(--dt-text); border-radius: 6px; padding: 4px 8px; }
#dt-tweak button:disabled { opacity: .4; cursor: default; }
#dt-tweak ul { list-style: none; margin: 0; padding: 0; }

/* panel: 320 wide, header 33, body 10/12/12 with 16 between groups */
#dt-tweak .gt-panel { position: fixed; right: 16px; bottom: 56px; width: 320px; max-height: calc(100vh - 128px); overflow: auto; z-index: 2147483001; background: var(--dt-panel); color: var(--dt-text); border: 1px solid var(--dt-border); border-radius: 10px; box-shadow: var(--dt-shadow); }
#dt-tweak .gt-head { display: flex; align-items: center; gap: 4px; padding: 6px 12px; border-bottom: 1px solid var(--dt-border); }
#dt-tweak .gt-head > strong { margin-right: auto; padding: 2px 8px; font-size: 11px; font-weight: 600; }
#dt-tweak .gt-panel--min { overflow: hidden; }
#dt-tweak .gt-panel--min .gt-head { border-bottom: 0; }
html #dt-tweak .gt-min-btn { cursor: pointer !important; width: 20px; height: 20px; padding: 0; display: grid; place-items: center; background: var(--dt-min); color: #b4b4b4; border-radius: 6px; font-size: 13px; line-height: 1; }
html #dt-tweak .gt-close-btn { background: var(--dt-close); color: #d8d8d8; }
#dt-tweak .gt-body { padding: 10px 12px 12px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
#dt-tweak .gt-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
#dt-tweak .gt-tabs { display: inline-flex; gap: 2px; padding: 2px; background: var(--dt-inset); border: 1px solid var(--dt-line); border-radius: 6px; }
#dt-tweak .gt-tabs button { background: none; color: var(--dt-text-3); padding: 1px 6px; font-size: 10px; font-weight: 600; border-radius: 4px; }
#dt-tweak .gt-tabs button.on { background: var(--dt-chip-on); }
#dt-tweak .gt-empty { margin: 0; color: var(--dt-text-4); font-size: 10px; }
#dt-tweak .gt-sec { display: grid; gap: 6px; }
#dt-tweak .gt-sec-title { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--dt-text-4); }
#dt-tweak .gt-muted { color: var(--dt-text-3); }
#dt-tweak .gt-accent { color: var(--dt-change); }
#dt-tweak .gt-link { background: none; padding: 0; color: var(--dt-change); text-decoration: underline; font-size: 10px; }
#dt-tweak .gt-more { justify-self: start; }

/* element row + layers */
#dt-tweak .gt-sel { display: flex; align-items: center; gap: 6px; }
#dt-tweak .gt-el-chip { margin-right: auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 6px; border-radius: 4px; background: var(--dt-change); color: var(--dt-inverse-text); font-size: 11px; font-weight: 500; }
#dt-tweak .gt-layers { display: inline-flex; align-items: center; gap: 4px; padding: 6px 8px; background: var(--dt-hover); color: var(--dt-text-3); font-size: 11px; line-height: 11px; }
#dt-tweak .gt-layers.on { color: var(--dt-text); }
#dt-tweak .gt-tree { padding: 6px 8px; background: var(--dt-field); border-radius: 6px; max-height: 220px; overflow: auto; }
#dt-tweak .gt-tree ul { display: block; }
#dt-tweak .gt-layer { display: flex; align-items: center; gap: 6px; padding: 3px 6px; border-radius: 4px; white-space: nowrap; }
#dt-tweak .gt-layer:hover { background: var(--dt-hover); }
#dt-tweak .gt-layer--sel { background: rgb(79 79 79 / .2); }
#dt-tweak .gt-layer button { background: none; padding: 0; text-align: left; font-size: 11px; line-height: 13px; color: var(--dt-text-dim); }
#dt-tweak .gt-layer-name .gt-muted { color: #fff; margin-right: 4px; }
#dt-tweak .gt-layer--sel .gt-layer-name .gt-muted { color: var(--dt-change); }
#dt-tweak .gt-layer--sel .gt-layer-name { color: var(--dt-text); }
#dt-tweak .gt-layer .gt-twisty { width: 6px; color: var(--dt-text-x); font-size: 10px; }
#dt-tweak .gt-layer-name { overflow: hidden; text-overflow: ellipsis; }
#dt-tweak .gt-dot { width: 4px; height: 4px; border-radius: 50%; background: var(--dt-tag-spacing); flex: none; }

/* controls: label 12 text-2, value field 151 wide */
#dt-tweak .gt-ctl { display: grid; grid-template-columns: 1fr 151px; align-items: center; gap: 8px; min-height: 23px; }
#dt-tweak .gt-ctl > span { color: var(--dt-text-2); }
#dt-tweak .gt-ctl--zero > span { color: var(--dt-text-4); }
#dt-tweak select { width: 100%; appearance: none; background: var(--dt-hover) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='11' height='11' viewBox='0 0 24 24' fill='none' stroke='%23a3a3a3' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 4px center; color: var(--dt-text-3); border: 0; border-radius: 6px; padding: 6px 18px 6px 8px; font-size: 11px; line-height: 11px; }
#dt-tweak .gt-ctl--token select { font-family: var(--dt-mono); }
#dt-tweak .gt-ctl--changed select { color: var(--dt-change); }
#dt-tweak .gt-toggle { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
#dt-tweak .gt-toggle button { padding: 4px; font-size: 11px; background: var(--dt-hover); color: var(--dt-text-3); }
#dt-tweak .gt-toggle button.on { background: var(--dt-chip-on); color: var(--dt-text); }
#dt-tweak .gt-scope { margin: 0; }
#dt-tweak .gt-promote { padding: 8px; display: grid; gap: 6px; font-size: 10px; background: var(--dt-change-soft); border-radius: 6px; color: var(--dt-change); }
#dt-tweak .gt-promote span { font-size: 10px; }
#dt-tweak .gt-primary-sm { justify-self: start; background: var(--dt-inverse); color: var(--dt-inverse-text); font-weight: 500; }
#dt-tweak .gt-source { margin: 0; padding: 6px 8px; font-size: 10px; background: rgb(244 128 52 / .12); border-radius: 6px; color: var(--dt-tag-spacing); }
#dt-tweak .gt-source * { font-size: 10px; }

/* changes list: rows .03, text 10, × outside */
#dt-tweak .gt-list { display: grid; gap: 4px; max-height: 260px; overflow: auto; }
#dt-tweak .gt-list li { display: flex; align-items: center; gap: 4px; min-width: 0; }
#dt-tweak .gt-item { flex: 1; min-width: 0; min-height: 33px; display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 6px; background: var(--dt-row); overflow: hidden; white-space: nowrap; }
#dt-tweak .gt-item, #dt-tweak .gt-item * { font-size: 10px; }
#dt-tweak .gt-item > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
#dt-tweak .gt-change-el { flex: none; background: none; padding: 0; color: var(--dt-text-4); }
#dt-tweak .gt-change-to { color: var(--dt-change); font-weight: 400; }
#dt-tweak .gt-note-where { flex: none; color: var(--dt-text-4); text-decoration: none; }
#dt-tweak .gt-note--open .gt-item { background: var(--dt-change-soft); }
#dt-tweak .gt-bp { margin-left: auto; flex: none; color: var(--dt-text-4); }
#dt-tweak .gt-widen { flex: none; padding: 1px 6px; border-radius: 4px; background: var(--dt-change-soft); color: var(--dt-change); }
#dt-tweak .gt-x { width: 8px; padding: 0; background: none; color: var(--dt-text-x); font-size: 12px; }
#dt-tweak .gt-clear { justify-self: start; background: none; padding: 0; color: var(--dt-danger); font-size: 10px; }

/* footer */
#dt-tweak .gt-actions { display: flex; gap: 4px; }
#dt-tweak .gt-primary { margin-left: auto; background: var(--dt-inverse); color: var(--dt-inverse-text); font-weight: 500; }
#dt-tweak .gt-status { margin: -12px 0 0; color: var(--dt-success); font-size: 10px; }
#dt-tweak .gt-status--error { color: var(--dt-danger); }
#dt-tweak .gt-undo { margin-left: 8px; padding: 0; background: none; color: var(--dt-text); text-decoration: underline; font-size: 10px; }

/* top bar outbox */
#dt-tweak .vp-actions { position: relative; display: flex; align-items: center; gap: 8px; }
#dt-tweak .vp-actions > button { color: var(--dt-text-btn); }
#dt-tweak .vp-actions > .vp-clear { color: var(--dt-danger); background: var(--dt-danger-soft); }
#dt-tweak .vp-actions > .gt-primary { margin: 0; color: var(--dt-inverse-text); }
#dt-tweak .vp-actions > .vp-close { width: 20px; height: 20px; padding: 0; display: grid; place-items: center; background: var(--dt-close); color: #d8d8d8; font-size: 9px; }
#dt-tweak .vp-status { position: absolute; top: calc(100% + 14px); right: 0; display: flex; gap: 8px; align-items: center; white-space: nowrap; padding: 8px 12px; background: var(--dt-panel); border: 1px solid var(--dt-border); border-radius: 8px; font-size: 11px; font-weight: 500; color: var(--dt-success); box-shadow: var(--dt-shadow); }
#dt-tweak .vp-status--error { color: var(--dt-danger); }
#dt-tweak .vp-undo { background: none; padding: 0; color: var(--dt-text); text-decoration: underline; font-size: 11px; font-weight: 500; }
#dt-tweak .vp-status-x { background: none; padding: 0 2px; color: var(--dt-text-3); }

/* token dropdown: 200 wide, #191919, options 11 + px 10 */
#dt-tweak .gt-select { width: 100%; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 4px; padding: 6px 4px 6px 8px; background: var(--dt-hover); color: var(--dt-text-3); font-size: 11px; line-height: 11px; text-align: left; }
#dt-tweak .gt-select span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; line-height: 11px; }
#dt-tweak .gt-select svg { flex: none; color: var(--dt-text-3); }
#dt-tweak .gt-ctl--token .gt-select span { font-family: var(--dt-mono); }
#dt-tweak .gt-ctl--changed .gt-select span { color: var(--dt-change); }
#dt-tweak .gt-menu { position: fixed; z-index: 2147483005; width: 200px; overflow: auto; padding: 4px; background: var(--dt-field); border: 1px solid var(--dt-border); border-radius: 8px; box-shadow: var(--dt-shadow); }
#dt-tweak .gt-menu-group { padding: 6px 8px 2px; font-size: 9px; font-weight: 600; text-transform: uppercase; color: var(--dt-text-4); }
#dt-tweak .gt-menu button { width: 100%; display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 5px 8px; border-radius: 4px; background: none; text-align: left; }
#dt-tweak .gt-menu button span { font-size: 11px; color: var(--dt-text-dim); }
#dt-tweak .gt-menu button em { font-style: normal; font-size: 10px; color: var(--dt-text-4); }
#dt-tweak .gt-menu button:hover { background: var(--dt-hover); }
#dt-tweak .gt-menu button.on { background: var(--dt-chip-on); }
#dt-tweak .gt-menu button.on span { color: var(--dt-text); }
#dt-tweak .gt-menu button.on em { color: var(--dt-inverse); }
#dt-tweak .gt-menu hr { border: 0; height: 1px; margin: 4px 5px; background: var(--dt-active); }
#dt-tweak .gt-menu-was { padding: 5px 8px; font-size: 10px; color: var(--dt-text-4); }

/* page overlays */
#dt-tweak .gt-band { position: fixed; pointer-events: none; z-index: 2147482999; border: 1px dashed; display: flex; align-items: center; justify-content: center; }
#dt-tweak .gt-band span { color: #000; font-size: 10px; font-weight: 600; padding: 0 4px; border-radius: 3px; }
html #dt-tweak .gt-pin { position: fixed; z-index: 2147483000; width: 22px; height: 22px; padding: 0; border-radius: 50% 50% 50% 2px; background: var(--dt-change); border: 2px solid #fff; color: #fff; font-size: 11px; font-weight: 600; line-height: 1; box-shadow: 0 2px 8px #0006; cursor: pointer !important; }
#dt-tweak .gt-pin--other { background: var(--dt-text-4); }
#dt-tweak .gt-pin--open { outline: 2px solid var(--dt-change); outline-offset: 2px; }
`
