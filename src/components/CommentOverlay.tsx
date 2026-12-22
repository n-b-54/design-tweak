'use client'

/**
 * Comment overlay (dev tool, standalone).
 * Crosshair → click any element → write a comment pinned to it. Comments are kept in
 * localStorage and can be copied as a prompt, downloaded as .md, or sent to the repo
 * (POST to the inbox route → .comments/inbox/<stamp>.md, locally or via GitHub on staging).
 * Whatever way they leave, sent comments are cleared so they can't be sent twice (Undo keeps
 * the last batch). No dependency on the Tweak overlay.
 */

import {useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react'

import {MODES, config, currentMode, hasPrefix, modeMeta, stripPrefix} from '../config'
import {DeviceIcon} from './icons'
import {copyText} from './clipboard'
import {usePresence, useSizeMorph} from './presence'
import {autoScope, namedBreakpoints, type Scope} from './scope'
import {THEME_CSS} from './theme'

type Note = {
  id: string
  n: number
  page: string
  text: string
  selector: string
  element: string
  snippet: string
  blockType: string | null
  viewport: number
  breakpoint: string
  /** 'bp' = only at some breakpoints (see `only`), 'all' = every breakpoint */
  scope?: Scope
  /** labels it applies to when scope is 'bp'; default: the breakpoint it was made at */
  only?: string[]
  /** picked up from the wording, e.g. spacing, size, animation */
  tags?: string[]
  at: string
}

type Draft = {
  el: Element
  noteId: string | null
  text: string
  /** scope set by clicking the chip (or saved before); null = follow the wording */
  picked: Scope | null
  /** breakpoints a saved comment already applies to */
  only?: string[]
}

/* ---------- auto tags from the wording ---------- */

const TAGS: {tag: string; words: RegExp; hint: string}[] = [
  {
    tag: 'spacing',
    words:
      /\b(space|spacing|spaced|gap|gaps|margin|padding|gutter|tight(er)?|loose(r)?|breathing room|closer|further apart|whitespace)\b/i,
    hint: 'use the --space-* tokens on the wrapper that owns the margin (layout-structure), not gap hacks or one-off px',
  },
  {
    tag: 'size',
    words:
      /\b(size|sizes|bigger|smaller|larger|font|text size|type|typography|scale|heading size|weight|bold(er)?|line ?height|leading|tracking)\b/i,
    hint: 'use the --font-size-* tokens; check every breakpoint the comment applies to',
  },
  {
    tag: 'layout',
    words:
      /\b(align(ed|ment)?|centre|center|left|right|column|columns|row|stack(ed)?|wrap|grid|width|wider|narrower|full[- ]width|container|order|direction)\b/i,
    hint: 'use the container / text-max-width tokens and the section → container → slice → cell structure',
  },
  {
    tag: 'animation',
    words:
      /\b(animate|animated|animation|animations|motion|fade|fades|slide|slides|transition|hover|scroll(ing)?|parallax|ease|easing|stagger|reveal|load[- ]in)\b/i,
    hint: 'follow the interaction-design skill: Motion for React, respect prefers-reduced-motion, keep timings consistent with the existing motion layer',
  },
  {
    tag: 'colour',
    words: /\b(colou?r|colou?rs|background|bg|dark(er)?|light(er)?|contrast|opacity|tint)\b/i,
    hint: 'use the theme colour tokens; check contrast',
  },
  {
    tag: 'image',
    words: /\b(image|images|photo|photos|picture|crop|cropped|aspect|ratio|video|media)\b/i,
    hint: 'keep Sanity image handling (SanityImage) and its sizes; change aspect via CSS, not the asset',
  },
  {
    tag: 'copy',
    words: /\b(copy|wording|typo|reword|rename|headline text|change the text)\b/i,
    hint: 'text usually lives in Sanity: say which document/field to edit instead of hard-coding it',
  },
]

/**
 * Tags shown in the comment box, in order. Every other tag is still detected from the wording
 * and sent to the agent with its hint: simple on the front, detailed behind.
 */
const SHOWN: {tag: string; label: string}[] = [
  {tag: 'animation', label: 'Animation'},
  {tag: 'spacing', label: 'Spacing'},
  {tag: 'size', label: 'Sizing'},
]

const autoTags = (text: string) => TAGS.filter((t) => t.words.test(text)).map((t) => t.tag)
/** Tags come only from the wording: the box shows them, nothing to switch on or off. */
const tagsFor = (d: Draft) => autoTags(d.text)

/** Breakpoint labels a saved comment applies to; null = all. */
const targetsOf = (n: Note) => (n.scope === 'all' ? null : (n.only ?? [n.breakpoint]))
const appliesAt = (n: Note, label: string) => targetsOf(n)?.includes(label) ?? true

/** Scope of the comment being written: the clicked choice, else what the wording suggests. */
function scopeFor(d: Draft, here: string): {scope: Scope; only?: string[]} {
  const scope = d.picked ?? autoScope(d.text, tagsFor(d), bpOrder())
  if (scope === 'all') return {scope, only: undefined}
  const named = namedBreakpoints(d.text, bpOrder())
  return {scope, only: named.length ? named : (d.only ?? [here])}
}

const STORE = 'dt-comment:notes'
/** the last batch sent, kept for Undo */
const LAST = 'dt-comment:last'
/** review password for sending from a staging site */
const PASS = 'dt-comment:pass'
const ROOT_ID = 'dt-comment'

/* ---------- helpers ---------- */

const breakpointOf = (w: number) => modeMeta(currentMode(w)).label
const rangeOf = (label: string) => MODES.find((m) => m.label === label)?.range ?? ''
const bpOrder = () => MODES.map((m) => m.label)

/** Device bar: width the page is previewed at for each breakpoint. */
const devices = () => MODES.map((m) => ({label: m.label, w: m.snap}))
/** gap above the preview frame (the device toggles live in the panel, not a top bar) */
const BAR_H = 8

const subscribeResize = (cb: () => void) => {
  window.addEventListener('resize', cb)
  return () => window.removeEventListener('resize', cb)
}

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

/** Element name as the prompt records it: its class without the prefix, else the tag. */
function labelFor(el: Element) {
  const cls = Array.from(el.classList).find((c) => hasPrefix(c))
  return cls ? stripPrefix(cls) : el.tagName.toLowerCase()
}

const snippetOf = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)

/** Element check that also works for nodes inside the preview iframe (different realm). */
const isEl = (t: unknown): t is Element =>
  !!t && typeof t === 'object' && (t as Node).nodeType === 1
/** The tool's own UI (and the launcher) is never picked as a page element. */
const inRoot = (t: EventTarget | null) => isEl(t) && !!t.closest(`#${ROOT_ID}, #dt-launcher`)

function load(): Note[] {
  if (typeof window === 'undefined') return []
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '[]')
  } catch {
    return []
  }
}

function buildPrompt(notes: Note[]) {
  const byPage = new Map<string, Note[]>()
  for (const n of notes) byPage.set(n.page, [...(byPage.get(n.page) ?? []), n])
  const lines = [
    '# Design comments',
    '',
    'Tags show what kind of change each comment is about; follow the tag notes at the bottom.',
    '',
    'Each comment is pinned to an element on the page. Find the element by its selector (and block / text if the selector has drifted), then make the change in the code. Follow the project layout and token rules: change wrappers and tokens, not one-off values.',
    '',
  ]
  for (const [page, list] of byPage) {
    lines.push(`## Page ${page}`, '')
    const all = list.filter((n) => !targetsOf(n))
    if (all.length) {
      lines.push(
        '### All breakpoints',
        '',
        "Change the shared style, not one breakpoint's media query, and check the result at every breakpoint. If a comment is about a general style (hover, colour, a button's look), change the shared component or class so every instance matches, unless it says to change only this one.",
        '',
      )
      for (const n of all) noteLines(lines, n)
    }
    // one group per set of breakpoints, smallest first
    const groups = new Map<string, Note[]>()
    for (const n of list) {
      const key = targetsOf(n)?.join(' + ')
      if (key) groups.set(key, [...(groups.get(key) ?? []), n])
    }
    const rank = (key: string) => bpOrder().indexOf(key.split(' + ')[0])
    for (const [key, group] of [...groups].sort(([x], [y]) => rank(x) - rank(y))) {
      const ranges = key.split(' + ').map(rangeOf).filter(Boolean).join(', ')
      lines.push(
        `### ${key} only${ranges ? ` (${ranges})` : ''}`,
        '',
        `Apply these at ${key} only; don't change other breakpoints.`,
        '',
      )
      for (const n of group) noteLines(lines, n)
    }
  }
  lines.push(...tagNotes(notes))
  return lines.join('\n')
}

function noteLines(lines: string[], n: Note) {
  lines.push(
    `${n.n}. ${n.text.trim()}`,
    `   - Element: ${n.element}${n.blockType ? ` in block \`${n.blockType}\`` : ''}`,
    `   - Selector: \`${n.selector}\``,
  )
  if (n.snippet) lines.push(`   - Text: "${n.snippet}"`)
  if (n.tags?.length) lines.push(`   - Tags: ${n.tags.map((t) => `#${t}`).join(' ')}`)
  lines.push(`   - Seen at: ${n.breakpoint} (${n.viewport}px wide)`, '')
}

function tagNotes(notes: Note[]) {
  const used = TAGS.filter((t) => notes.some((n) => n.tags?.includes(t.tag)))
  if (!used.length) return []
  return ['## Tag notes', '', ...used.map((t) => `- #${t.tag}: ${t.hint}`), '']
}

const noop = () => () => {}

/* ---------- component ---------- */

export type CommentOverlayProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** unsent comments, for the launcher dot */
  onCount?: (n: number) => void
}

export default function CommentOverlay(props: CommentOverlayProps) {
  const mounted = useSyncExternalStore(
    noop,
    () => window.self === window.top,
    () => false,
  )
  if (!mounted) return null
  return <Comments {...props} />
}

function Comments({open, onOpenChange, onCount}: CommentOverlayProps) {
  const setOpen = onOpenChange
  const openTool = () => onOpenChange(true)
  const panelIn = usePresence(open)
  const [notes, setNotes] = useState<Note[]>(load)
  useEffect(() => onCount?.(notes.length), [notes.length, onCount])
  const [hover, setHover] = useState<{el: Element; r: DOMRect} | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const draftOpen = useRef(false)
  draftOpen.current = draft != null
  const [draftRect, setDraftRect] = useState<DOMRect | null>(null)
  const [pins, setPins] = useState<{id: string; n: number; x: number; y: number; here: boolean}[]>(
    [],
  )
  const [listMin, setListMin] = useState(false)
  const panelRef = useSizeMorph<HTMLElement>(listMin)
  // panel position once dragged (null = default bottom-right corner)
  const [panelPos, setPanelPos] = useState<{x: number; y: number} | null>(null)
  const dragRef = useRef<{dx: number; dy: number} | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  // tag filter in the panel: empty = every comment
  const [filter, setFilter] = useState<string[]>([])
  const width = useSyncExternalStore(
    subscribeResize,
    () => window.innerWidth,
    () => 0,
  )
  const height = useSyncExternalStore(
    subscribeResize,
    () => window.innerHeight,
    () => 0,
  )
  // device preview: null = the real window, otherwise the page runs in an iframe this wide
  const [frameW, setFrameW] = useState<number | null>(null)
  const [resizing, setResizing] = useState(false)
  const [frameLoads, setFrameLoads] = useState(0)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const viewW = frameW ?? width
  const bp = breakpointOf(viewW)
  const frameScale = frameW ? Math.min(1, (width - 32) / frameW) : 1

  // the frame is centred, so each edge moves half the width change
  const startResize = (e: React.PointerEvent<HTMLElement>) => {
    if (frameW == null) return
    const startX = e.clientX
    const startW = frameW
    const scale = frameScale
    setResizing(true)
    const move = (ev: PointerEvent) =>
      setFrameW(
        Math.round(Math.max(320, Math.min(2560, startW + ((ev.clientX - startX) * 2) / scale))),
      )
    const up = () => {
      setResizing(false)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    e.preventDefault()
  }

  /** The document being commented on: the preview frame's, or this page's. */
  const activeDoc = useCallback(
    () => (frameW ? (frameRef.current?.contentDocument ?? null) : document),
    [frameW],
  )
  /** An element's box in this window's coordinates (maps through the scaled preview frame). */
  const toView = useCallback(
    (el: Element) => {
      const r = el.getBoundingClientRect()
      if (el.ownerDocument === document || !frameRef.current || !frameW) return r
      const f = frameRef.current.getBoundingClientRect()
      const k = f.width / frameW
      return new DOMRect(f.left + r.left * k, f.top + r.top * k, r.width * k, r.height * k)
    },
    [frameW],
  )

  const pickDevice = (w: number | null) => {
    setDraft(null)
    setHover(null)
    setFrameW(w)
  }
  const textRef = useRef<HTMLTextAreaElement>(null)
  const page = typeof window === 'undefined' ? '/' : window.location.pathname

  const pageNotes = useMemo(() => notes.filter((n) => n.page === page), [notes, page])

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify(notes))
  }, [notes])

  // crosshair while picking
  useEffect(() => {
    document.documentElement.classList.toggle('gc-picking', open)
    return () => document.documentElement.classList.remove('gc-picking')
  }, [open])

  // hover + click to pick
  useEffect(() => {
    if (!open) return
    const doc = activeDoc()
    if (!doc) return
    // crosshair inside the preview frame too
    let frameStyle: HTMLStyleElement | null = null
    if (doc !== document && doc.head) {
      frameStyle = doc.createElement('style')
      frameStyle.textContent = 'html, html * { cursor: crosshair !important; }'
      doc.head.appendChild(frameStyle)
    }
    const onMove = (e: MouseEvent) => {
      const t = e.target
      if (!isEl(t) || inRoot(t) || t === doc.documentElement || t === doc.body) {
        setHover(null)
        return
      }
      setHover({el: t, r: toView(t)})
    }
    const onClick = (e: MouseEvent) => {
      if (inRoot(e.target) || !isEl(e.target)) return
      e.preventDefault()
      e.stopPropagation()
      const el = e.target
      setDraft((d) => ({
        el,
        noteId: null,
        text: d && !d.noteId ? d.text : '',
        picked: d && !d.noteId ? d.picked : 'bp',
      }))
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Esc closes the box first, then the tool
      if (draftOpen.current) setDraft(null)
      else setOpen(false)
    }
    doc.addEventListener('mousemove', onMove, true)
    doc.addEventListener('click', onClick, true)
    doc.addEventListener('keydown', onKey)
    if (doc !== document) document.addEventListener('keydown', onKey)
    return () => {
      doc.removeEventListener('mousemove', onMove, true)
      doc.removeEventListener('click', onClick, true)
      doc.removeEventListener('keydown', onKey)
      if (doc !== document) document.removeEventListener('keydown', onKey)
      frameStyle?.remove()
      setTimeout(() => setHover(null), 0)
    }
  }, [open, activeDoc, toView, frameLoads])

  // keep pins + the draft box glued to their elements while scrolling
  useEffect(() => {
    if (!open) return
    let raf = 0
    const loop = () => {
      setHover((h) => (h?.el.isConnected ? {el: h.el, r: toView(h.el)} : null))
      setDraftRect(draft?.el.isConnected ? toView(draft.el) : null)
      const doc = activeDoc()
      setPins(
        pageNotes.flatMap((n) => {
          let el: Element | null = null
          try {
            el = doc?.querySelector(n.selector) ?? null
          } catch {
            /* stale selector */
          }
          if (!el) return []
          const r = toView(el)
          return [
            {
              id: n.id,
              n: n.n,
              x: r.right,
              y: r.top,
              here: appliesAt(n, bp),
            },
          ]
        }),
      )
      raf = requestAnimationFrame(loop)
    }
    loop()
    return () => cancelAnimationFrame(raf)
  }, [open, draft, pageNotes, bp, activeDoc, toView, frameLoads])

  const save = useCallback(() => {
    if (!draft || !draft.text.trim()) return
    const el = draft.el
    if (draft.noteId) {
      setNotes((ns) =>
        ns.map((n) =>
          n.id === draft.noteId
            ? {...n, text: draft.text, ...scopeFor(draft, n.breakpoint), tags: tagsFor(draft)}
            : n,
        ),
      )
    } else {
      const wrap = el.closest<HTMLElement>('[data-block]')
      setNotes((ns) => [
        ...ns,
        {
          id: Math.random().toString(36).slice(2),
          n: ns.reduce((m, x) => Math.max(m, x.n), 0) + 1,
          page,
          text: draft.text,
          selector: selectorFor(el),
          element: labelFor(el),
          snippet: snippetOf(el),
          blockType: wrap?.dataset.block ?? null,
          viewport: viewW,
          breakpoint: breakpointOf(viewW),
          ...scopeFor(draft, breakpointOf(viewW)),
          tags: tagsFor(draft),
          at: new Date().toISOString(),
        },
      ])
    }
    setDraft(null)
  }, [draft, page, viewW])

  const editNote = (n: Note) => {
    let el: Element | null = null
    try {
      el = activeDoc()?.querySelector(n.selector) ?? null
    } catch {
      /* stale selector */
    }
    if (!el) return flash('That element is not on this page any more.')
    el.scrollIntoView({block: 'center', behavior: 'smooth'})
    openTool()
    setDraft({
      el,
      noteId: n.id,
      text: n.text,
      picked: n.scope ?? 'bp',
      only: n.only ?? [n.breakpoint],
    })
    const at = targetsOf(n)
    if (at && !at.includes(bp))
      flash(`Applies to ${at.join(', ')} only. Pick ${at[0]} in the panel to see it there.`)
  }

  const remove = (id: string) => {
    setNotes((ns) => ns.filter((n) => n.id !== id))
    setDraft((d) => (d?.noteId === id ? null : d))
  }

  // Sent comments leave the list so they can never be sent twice. The last batch is kept for Undo.
  const [lastSent, setLastSent] = useState<Note[] | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flash = (msg: string, ms = 3500) => {
    setStatus(msg)
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => {
      setStatus(null)
      setLastSent(null)
    }, ms)
  }

  const prompt = () => buildPrompt(notes)

  const markSent = (msg: string) => {
    localStorage.setItem(LAST, JSON.stringify(notes))
    setLastSent(notes)
    setNotes([])
    setDraft(null)
    flash(msg, 8000)
  }
  const undoSent = () => {
    if (lastSent) setNotes((ns) => [...lastSent, ...ns])
    setLastSent(null)
    setStatus(null)
  }

  const copy = async () => {
    // no clipboard on insecure origins: download the same markdown instead
    if (await copyText(prompt())) markSent('✓ Copied and cleared. Paste it into your agent.')
    else download()
  }

  const download = () => {
    const blob = new Blob([prompt()], {type: 'text/markdown'})
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `comments-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.md`
    a.click()
    URL.revokeObjectURL(a.href)
    markSent('✓ Downloaded and cleared.')
  }

  const [sending, setSending] = useState(false)
  const [canSend, setCanSend] = useState(true)
  useEffect(() => {
    if (!open) return
    let live = true
    fetch(config().endpoint)
      .then((r) => (r.ok ? r.json() : {mode: 'off'}))
      .then((j) => {
        if (live) setCanSend(j.mode !== 'off')
      })
      .catch(() => {
        if (live) setCanSend(false)
      })
    return () => {
      live = false
    }
  }, [open])
  const send = async (retry = false): Promise<void> => {
    setSending(true)
    try {
      const res = await fetch(config().endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-comments-passcode': localStorage.getItem(PASS) ?? '',
        },
        body: JSON.stringify({notes, prompt: prompt(), site: window.location.origin}),
      })
      const json = await res.json().catch(() => ({}))
      if (res.status === 401 && !retry) {
        const pass = window.prompt(
          localStorage.getItem(PASS) ? 'Wrong password. Review password:' : 'Review password:',
        )
        if (pass === null) return
        localStorage.setItem(PASS, pass)
        return send(true)
      }
      if (!res.ok) throw new Error(json.error ?? res.statusText)
      markSent(
        json.mode === 'github'
          ? `✓ Sent to the ${json.branch} branch.`
          : '✓ Sent. Tell your agent "do the comments".',
      )
    } catch (e) {
      flash(`Send failed: ${(e as Error).message}. Use Copy prompt instead.`)
    } finally {
      setSending(false)
    }
  }

  const clearAll = () => {
    if (window.confirm(`Delete all ${notes.length} comments?`)) setNotes([])
  }

  // comment box position: below the element, else above; clamped to the screen
  const boxPos = (() => {
    if (!draftRect) return null
    const W = 300,
      H = 150,
      gap = 8
    const left = Math.min(Math.max(8, draftRect.left), window.innerWidth - W - 8)
    const below = draftRect.bottom + gap
    const top =
      below + H < window.innerHeight
        ? below
        : draftRect.top - gap - H > 0
          ? draftRect.top - gap - H
          : Math.min(window.innerHeight - H - 8, Math.max(8, draftRect.top + gap))
    return {left, top, width: W}
  })()

  const box = (r: DOMRect, color: string, dashed = false) => ({
    left: r.left,
    top: r.top,
    width: r.width,
    height: r.height,
    outline: `2px ${dashed ? 'dashed' : 'solid'} ${color}`,
  })

  // tags the comment text matches: the element chip and dot take the first one's colour
  const detected = draft ? SHOWN.filter((s) => tagsFor(draft).includes(s.tag)) : []
  const listed = notes.filter((n) => !filter.length || n.tags?.some((t) => filter.includes(t)))
  const notesAt = (label: string) => notes.some((n) => targetsOf(n)?.includes(label))

  // focus the textarea as soon as the comment box mounts or switches target
  const boxReady = open && !!draft && !!boxPos
  useEffect(() => {
    if (!boxReady) return
    const ta = textRef.current
    if (!ta) return
    ta.focus({preventScroll: true})
    ta.setSelectionRange(ta.value.length, ta.value.length)
  }, [boxReady, draft?.el, draft?.noteId])

  return (
    <div id={ROOT_ID}>
      <style>{THEME_CSS + CSS_TEXT}</style>

      {open && frameW && (
        <div className="gc-stage">
          <div
            className="gc-frame"
            style={{
              left: (width - frameW * frameScale) / 2,
              top: BAR_H + 8,
              width: frameW * frameScale,
              height: height - BAR_H - 24,
            }}
          >
            <iframe
              ref={frameRef}
              src={window.location.pathname + window.location.search}
              title={`${bp} preview`}
              onLoad={() => setFrameLoads((n) => n + 1)}
              style={{
                width: frameW,
                height: (height - BAR_H - 24) / frameScale,
                transform: `scale(${frameScale})`,
              }}
            />
            {resizing && <div className="gc-shield" />}
            <div className="gc-handle" onPointerDown={startResize} title="Drag to resize">
              <span>{frameScale < 1 ? `${Math.round(frameScale * 100)}%` : ''}</span>
            </div>
          </div>
        </div>
      )}

      {open && hover && hover.el !== draft?.el && (
        <div className="gc-outline gc-outline--hover" style={box(hover.r, 'var(--dt-change)', true)}>
          <span className={hover.r.top < 22 ? 'gc-label gc-label--in' : 'gc-label'}>
            {labelFor(hover.el)}
            <em>
              {Math.round(hover.r.width)}×{Math.round(hover.r.height)}
            </em>
          </span>
        </div>
      )}
      {open && draftRect && <div className="gc-outline" style={box(draftRect, 'var(--dt-change)')} />}

      {open &&
        pins.map((p) => (
          <button
            key={p.id}
            className={p.here ? 'gc-pin' : 'gc-pin gc-pin--other'}
            style={{left: Math.max(4, p.x - 11), top: Math.max(4, p.y - 11)}}
            onClick={() => {
              const n = notes.find((x) => x.id === p.id)
              if (n) editNote(n)
            }}
            title={(() => {
              const n = notes.find((x) => x.id === p.id)
              return n ? `${n.text}${p.here ? '' : ` (${targetsOf(n)?.join(' + ')} only)`}` : ''
            })()}
          >
            {p.n}
          </button>
        ))}

      {open && draft && boxPos && (
        <div className="gc-box" style={boxPos}>
          <button
            className="gc-close"
            onClick={() => setDraft(null)}
            title="Close (Esc)"
            aria-label="Close"
          >
            ×
          </button>
          <div className="gc-input" onClick={() => textRef.current?.focus()}>
            <div className="gc-chips">
              <span
                className={detected[0] ? `gc-chip gc-tag--${detected[0].tag}` : 'gc-chip'}
                title={Array.from(draft.el.classList).join(' ')}
              >
                {labelFor(draft.el)}
              </span>
              {(detected.length ? detected : SHOWN).map(({tag, label}) => (
                <span key={tag} className="gc-tag">
                  {label}
                </span>
              ))}
            </div>
            <textarea
              ref={textRef}
              rows={2}
              placeholder="Enter your changes"
              value={draft.text}
              onChange={(e) => setDraft({...draft, text: e.target.value})}
              onKeyDown={(e) => {
                // ↵ saves; ⇧↵ is a new line. Skip while an IME is composing.
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  if (draft.text.trim()) save()
                }
              }}
            />
          </div>
          <div className="gc-foot">
            <div className="gc-seg gc-scope" role="tablist" aria-label="Breakpoint scope">
              <button
                type="button"
                role="tab"
                aria-selected={draft.picked !== 'all'}
                className={draft.picked !== 'all' ? 'on' : ''}
                onClick={() => setDraft({...draft, picked: 'bp'})}
                title={`Apply to ${bp} (${rangeOf(bp)}) only`}
              >
                <i className={detected[0] ? `gc-tag--${detected[0].tag}` : undefined} />
                {`${bp} ${viewW}px`}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={draft.picked === 'all'}
                className={draft.picked === 'all' ? 'on' : ''}
                onClick={() => setDraft({...draft, picked: 'all'})}
                title="Apply to all breakpoints"
              >
                All
              </button>
            </div>
            {draft.noteId && (
              <button className="gc-link" onClick={() => remove(draft.noteId!)}>
                Delete
              </button>
            )}
            <span className="gc-kbd" title="↵ to save · ⇧↵ new line · Esc to cancel">
              ↵
            </span>
            <button
              className="gc-send"
              disabled={!draft.text.trim()}
              onClick={save}
              title="Save (↵)"
              aria-label="Save"
            >
              ↑
            </button>
          </div>
        </div>
      )}

      {panelIn.mounted && (
        <aside
          ref={panelRef}
          className={`gc-panel ${panelIn.cls}${listMin ? ' gc-panel--min' : ''}`}
          style={
            panelPos
              ? {left: panelPos.x, top: panelPos.y, right: 'auto', bottom: 'auto'}
              : undefined
          }
        >
          <header
            className="gc-drag"
            title="Drag to move · double-click to reset"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('button')) return
              const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect()
              dragRef.current = {dx: e.clientX - r.left, dy: e.clientY - r.top}
              e.currentTarget.setPointerCapture(e.pointerId)
              e.preventDefault()
            }}
            onPointerMove={(e) => {
              const d = dragRef.current
              if (!d) return
              const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect()
              const x = Math.min(Math.max(0, e.clientX - d.dx), window.innerWidth - box.width)
              const y = Math.min(Math.max(0, e.clientY - d.dy), window.innerHeight - 40)
              setPanelPos({x, y})
            }}
            onPointerUp={(e) => {
              dragRef.current = null
              e.currentTarget.releasePointerCapture(e.pointerId)
            }}
            onDoubleClick={(e) => {
              if (!(e.target as HTMLElement).closest('button')) setPanelPos(null)
            }}
          >
            <strong>Comments</strong>
            <button
              className="gc-icon"
              onClick={() => setListMin((m) => !m)}
              title={listMin ? 'Expand' : 'Minimise'}
            >
              {listMin ? '+' : '–'}
            </button>
            <button
              className="gc-icon"
              onClick={() => (setOpen(false), setDraft(null))}
              title="Close (Esc)"
            >
              ×
            </button>
          </header>
          {!listMin && (
            <div className="gc-body">
              <div className="gc-row">
                <div className="gc-seg" role="tablist" aria-label="Show comments about">
                  <button
                    role="tab"
                    aria-selected={!filter.length}
                    className={filter.length ? '' : 'on'}
                    onClick={() => setFilter([])}
                  >
                    All
                  </button>
                  {SHOWN.map(({tag, label}) => (
                    <button
                      key={tag}
                      role="tab"
                      aria-selected={filter[0] === tag}
                      className={filter[0] === tag ? 'on' : ''}
                      title={`Only ${label.toLowerCase()} comments`}
                      onClick={() => setFilter([tag])}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="gc-seg gc-seg--icons" role="tablist" aria-label="Preview breakpoint">
                  <button
                    className={frameW == null ? 'on' : ''}
                    onClick={() => pickDevice(null)}
                    title={`This window (${width}px, ${breakpointOf(width)})`}
                  >
                    <DeviceIcon w={0} />
                  </button>
                  {[...devices()].reverse().map((d) => (
                    <button
                      key={d.label}
                      className={frameW === d.w ? 'on' : ''}
                      onClick={() => pickDevice(d.w)}
                      title={`${d.label} ${rangeOf(d.label)} · preview at ${d.w}px`}
                    >
                      <DeviceIcon w={d.w} />
                      {notesAt(d.label) && <i className="gc-dot" />}
                    </button>
                  ))}
                </div>
              </div>

              {notes.length === 0 ? (
                <p className="gc-empty">Click anything on the page to comment on it.</p>
              ) : (
                <>
                  <div className="gc-title">Comments</div>
                  {!listed.length && (
                    <p className="gc-empty">
                      No {SHOWN.find((x) => x.tag === filter[0])?.label.toLowerCase()} comments yet.
                    </p>
                  )}
                  <ol className="gc-list">
                    {listed.map((n) => (
                      <li key={n.id}>
                        <button
                          className="gc-item"
                          onClick={() => editNote(n)}
                          disabled={n.page !== page}
                          title={`${n.element} · ${targetsOf(n)?.join(' + ') ?? 'All breakpoints'}${n.page !== page ? ` · ${n.page}` : ''}`}
                        >
                          <span className="gc-text">{n.text}</span>
                        </button>
                        <button className="gc-x" onClick={() => remove(n.id)} title="Delete">
                          ×
                        </button>
                      </li>
                    ))}
                  </ol>
                  <button className="gc-clear" onClick={clearAll}>
                    Clear all
                  </button>
                </>
              )}
              <div className="gc-actions">
                <button
                  className={canSend ? undefined : 'gc-primary'}
                  disabled={!notes.length}
                  onClick={copy}
                >
                  Copy prompt
                </button>
                <button disabled={!notes.length} onClick={download}>
                  Download md
                </button>
                {canSend && (
                  <button
                    className="gc-primary"
                    disabled={!notes.length || sending}
                    onClick={() => send()}
                  >
                    {sending ? 'Sending…' : 'Send'}
                  </button>
                )}
              </div>
            </div>
          )}
          {status && (
            <p className={status.startsWith('✓') ? 'gc-status' : 'gc-status gc-status--error'}>
              {status}
              {lastSent && (
                <button className="gc-undo" onClick={undoSent}>
                  Undo
                </button>
              )}
            </p>
          )}
        </aside>
      )}
    </div>
  )
}

const CSS_TEXT = `
/* crosshair over the page only: never over the tool's own UI or the launcher */
html.gc-picking, html.gc-picking * { cursor: crosshair !important; }
html.gc-picking :is(#dt-comment :is(.gc-panel, .gc-box), #dt-launcher, #dt-tweak .vp-bar),
html.gc-picking :is(#dt-comment :is(.gc-panel, .gc-box), #dt-launcher, #dt-tweak .vp-bar) * { cursor: default !important; }
html.gc-picking #dt-comment#dt-comment :is(button, button *) { cursor: pointer !important; }
html.gc-picking #dt-comment#dt-comment textarea { cursor: text !important; }
html.gc-picking #dt-comment#dt-comment .gc-drag { cursor: grab !important; }
#dt-comment, #dt-comment * { box-sizing: border-box; font: 400 12px/1.4 var(--dt-font); letter-spacing: 0; text-transform: none; -webkit-font-smoothing: antialiased; }
#dt-comment button { cursor: pointer; border: 0; background: var(--dt-active); color: var(--dt-text); border-radius: 6px; padding: 4px 8px; }
#dt-comment button:disabled { opacity: .4; cursor: default; }

/* page outlines + pins */
#dt-comment .gc-outline { position: fixed; pointer-events: none; z-index: 2147483000; outline-offset: -1px; }
#dt-comment .gc-outline--hover { background: var(--dt-change-soft); }
#dt-comment .gc-label { position: absolute; left: -2px; bottom: 100%; margin-bottom: 2px; display: inline-flex; gap: 6px; padding: 1px 6px; border-radius: 4px; background: var(--dt-change); color: var(--dt-inverse-text); font-size: 11px; font-weight: 500; white-space: nowrap; }
#dt-comment .gc-label--in { bottom: auto; top: 2px; left: 2px; }
#dt-comment .gc-label em { font-style: normal; font-size: 10px; opacity: .7; }
#dt-comment .gc-pin { position: fixed; z-index: 2147483000; width: 22px; height: 22px; padding: 0; border-radius: 50%; background: var(--dt-change); border: 2px solid #fff; color: var(--dt-inverse-text); font-size: 11px; font-weight: 600; box-shadow: 0 2px 8px #0006; }
#dt-comment .gc-pin--other { background: var(--dt-text-4); color: #fff; opacity: .7; }
#dt-comment .gc-stage { position: fixed; inset: 0; z-index: 2147482990; background: #0d0d0df2; }
#dt-comment .gc-frame { position: absolute; background: #fff; box-shadow: 0 0 0 1px var(--dt-line), 0 20px 60px #000a; }
#dt-comment .gc-frame iframe { border: 0; display: block; transform-origin: 0 0; }
html #dt-comment .gc-handle { position: absolute; top: 0; bottom: 0; right: -16px; width: 12px; border-radius: 6px; background: var(--dt-line); cursor: ew-resize !important; display: flex; align-items: center; justify-content: center; }
html #dt-comment .gc-handle span { writing-mode: vertical-rl; font-size: 9px; color: var(--dt-text-3); }
#dt-comment .gc-handle:hover { background: var(--dt-change); }
html #dt-comment .gc-shield { position: absolute; inset: 0; cursor: ew-resize !important; }

/* panel: 320 wide, header 33, body 10/12/12 with 16 between groups */
#dt-comment .gc-panel { position: fixed; right: 16px; bottom: 56px; width: 320px; max-height: calc(100vh - 72px); overflow: auto; z-index: 2147483001; background: var(--dt-panel); color: var(--dt-text); border: 1px solid var(--dt-border); border-radius: 10px; box-shadow: var(--dt-shadow); }
#dt-comment .gc-panel header { display: flex; align-items: center; gap: 4px; padding: 6px 12px; border-bottom: 1px solid var(--dt-border); }
#dt-comment .gc-panel header strong { margin-right: auto; padding: 2px 8px; font-size: 11px; font-weight: 600; }
#dt-comment .gc-panel--min { width: 156px; overflow: hidden; }
#dt-comment .gc-panel header strong { white-space: nowrap; }
#dt-comment .gc-panel--min header { border-bottom: 0; }
#dt-comment .gc-icon { width: 20px; height: 20px; padding: 0; display: grid; place-items: center; background: var(--dt-close); color: #d8d8d8; border-radius: 6px; font-size: 13px; line-height: 1; }
#dt-comment .gc-icon:first-of-type { background: var(--dt-min); color: #b4b4b4; }
#dt-comment .gc-drag { cursor: grab; user-select: none; touch-action: none; }
#dt-comment .gc-drag:active { cursor: grabbing; }
#dt-comment .gc-body { padding: 10px 12px 12px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
#dt-comment .gc-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }

/* tab switcher + breakpoint toggles */
#dt-comment .gc-seg { display: inline-flex; gap: 2px; padding: 2px; background: var(--dt-inset); border: 1px solid var(--dt-line); border-radius: 6px; flex: none; }
#dt-comment .gc-seg button { position: relative; background: none; color: var(--dt-text-3); padding: 1px 6px; font-size: 10px; font-weight: 600; border-radius: 4px; }
#dt-comment .gc-seg button.on { background: var(--dt-chip-on); }
#dt-comment .gc-seg--icons { padding: 0; gap: 0; background: none; border: 0; flex: 0 1 auto; min-width: 0; overflow-x: auto; scrollbar-width: none; }
#dt-comment .gc-seg--icons::-webkit-scrollbar { display: none; }
#dt-comment .gc-seg--icons button { flex: none; width: 22px; height: 22px; padding: 0; display: grid; place-items: center; border-radius: 6px; }
#dt-comment .gc-seg--icons button.on { background: var(--dt-hover); color: var(--dt-text); }
#dt-comment .gc-dot { position: absolute; top: 0; right: 0; width: 4px; height: 4px; border-radius: 50%; background: var(--dt-change); }

/* list */
#dt-comment .gc-empty { margin: 0; color: var(--dt-text-4); font-size: 10px; }
#dt-comment .gc-title { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--dt-text-4); margin-bottom: -12px; }
#dt-comment .gc-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
#dt-comment .gc-list li { display: flex; gap: 4px; align-items: center; min-width: 0; }
#dt-comment .gc-item { flex: 1; min-width: 0; min-height: 33px; display: flex; align-items: center; text-align: left; background: var(--dt-row); padding: 4px 8px; border-radius: 6px; }
#dt-comment .gc-item:hover { background: var(--dt-hover); }
#dt-comment .gc-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px; }
#dt-comment .gc-x { width: 8px; padding: 0; background: none; color: var(--dt-text-x); font-size: 12px; }
#dt-comment .gc-clear { justify-self: start; margin-top: -12px; background: none; padding: 0; color: var(--dt-danger); font-size: 10px; }

/* footer */
#dt-comment .gc-actions { display: flex; gap: 4px; }
#dt-comment .gc-primary { margin-left: auto; background: var(--dt-inverse); color: var(--dt-inverse-text); font-weight: 500; }
#dt-comment .gc-status { margin: -4px 0 0; padding: 0 12px 12px; color: var(--dt-success); font-size: 10px; }
#dt-comment .gc-status--error { color: var(--dt-danger); }
#dt-comment .gc-undo { margin-left: 8px; padding: 0; background: none; color: var(--dt-text); text-decoration: underline; font-size: 10px; }

/* comment box: 300 wide */
#dt-comment .gc-box { position: fixed; z-index: 2147483002; display: grid; gap: 8px; padding: 8px; background: var(--dt-panel); color: var(--dt-text); border: 1px solid var(--dt-border); border-radius: 10px; box-shadow: var(--dt-shadow); }
#dt-comment .gc-close { position: absolute; top: -10px; right: -10px; width: 22px; height: 22px; padding: 0; border-radius: 50%; background: var(--dt-panel); border: 1px solid var(--dt-border); color: var(--dt-text); font-size: 14px; line-height: 1; display: grid; place-items: center; box-shadow: 0 2px 8px rgb(0 0 0 / .5); }
#dt-comment .gc-input { display: grid; gap: 8px; padding: 8px; background: var(--dt-input); border: 1px solid var(--dt-input-line); border-radius: 6px; cursor: text; }
#dt-comment .gc-chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
#dt-comment .gc-chip { padding: 1px 6px; border-radius: 4px; background: var(--dt-change); color: var(--dt-inverse-text); font-size: 11px; font-weight: 500; }
#dt-comment .gc-tag { padding: 1px 6px; border-radius: 4px; background: var(--dt-chip-on); color: var(--dt-text-3); font-size: 10px; font-weight: 600; }
#dt-comment .gc-tag--animation { background: var(--dt-tag-animation) !important; }
#dt-comment .gc-tag--spacing { background: var(--dt-tag-spacing) !important; }
#dt-comment .gc-tag--size { background: var(--dt-tag-sizing) !important; }
#dt-comment .gc-box textarea { width: 100%; resize: none; background: none; color: var(--dt-text-btn); border: 0; padding: 0; outline: 0; }
#dt-comment .gc-box textarea::placeholder { color: var(--dt-text-ph); }
#dt-comment .gc-foot { display: flex; align-items: center; gap: 8px; }
#dt-comment .gc-scope button { display: inline-flex; align-items: center; gap: 4px; }
#dt-comment .gc-scope i { width: 6px; height: 6px; border-radius: 50%; background: var(--dt-change); flex: none; }
#dt-comment .gc-scope button:not(.on) i { background: var(--dt-text-4); }
#dt-comment .gc-kbd { margin-left: auto; font-size: 10px; color: var(--dt-text-4); }
#dt-comment .gc-link { background: none; color: var(--dt-danger); padding: 0; font-size: 10px; }
#dt-comment .gc-send { width: 18px; height: 18px; padding: 0; border-radius: 50%; background: var(--dt-inverse); color: var(--dt-inverse-text); font-size: 11px; font-weight: 700; line-height: 1; box-shadow: 0 1.6px 6.5px rgb(0 0 0 / .5); }
`
