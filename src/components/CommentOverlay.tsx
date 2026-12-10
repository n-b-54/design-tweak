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
  /** 'bp' = only at the breakpoint it was made at, 'all' = every breakpoint */
  scope?: 'bp' | 'all'
  /** picked up from the wording, e.g. spacing, size, animation */
  tags?: string[]
  at: string
}

type Draft = {
  el: Element
  noteId: string | null
  text: string
  scope: 'bp' | 'all'
  /** auto tags the user switched off */
  off: string[]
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

const autoTags = (text: string) => TAGS.filter((t) => t.words.test(text)).map((t) => t.tag)
const tagsFor = (d: Draft) => autoTags(d.text).filter((t) => !d.off.includes(t))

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
const BAR_H = 64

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

function labelFor(el: Element) {
  const cls = Array.from(el.classList).find((c) => hasPrefix(c))
  if (cls) return stripPrefix(cls).replace(/__/, ' › ').replace(/-/g, ' ')
  const tag = el.tagName.toLowerCase()
  return (
    {
      h1: 'Heading',
      h2: 'Heading',
      h3: 'Heading',
      p: 'Paragraph',
      img: 'Image',
      a: 'Link',
      button: 'Button',
    }[tag] ?? tag
  )
}

const snippetOf = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)

/** Element check that also works for nodes inside the preview iframe (different realm). */
const isEl = (t: unknown): t is Element =>
  !!t && typeof t === 'object' && (t as Node).nodeType === 1
const inRoot = (t: EventTarget | null) => isEl(t) && !!t.closest(`#${ROOT_ID}`)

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
    const all = list.filter((n) => n.scope === 'all')
    const groups: [string, Note[]][] = [
      ...(all.length ? [['All breakpoints', all] as [string, Note[]]] : []),
      ...bpOrder().map(
        (bp) =>
          [
            `${bp} only (${rangeOf(bp)})`,
            list.filter((n) => n.scope !== 'all' && n.breakpoint === bp),
          ] as [string, Note[]],
      ).filter(([, l]) => l.length),
    ]
    for (const [heading, group] of groups) {
      lines.push(`### ${heading}`, '')
      if (heading !== 'All breakpoints')
        lines.push(
          `Apply these inside the ${heading.split(' ')[0]} breakpoint only; don't change other breakpoints.`,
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

export default function CommentOverlay() {
  const mounted = useSyncExternalStore(
    noop,
    () => window.self === window.top,
    () => false,
  )
  if (!mounted) return null
  return <Comments />
}

function Comments() {
  const [open, setOpen] = useState(false)

  // only one dev tool open at a time (Tweak / Comments)
  useEffect(() => {
    const onOther = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== 'comment') setOpen(false)
    }
    window.addEventListener('dt-devtool-open', onOther)
    return () => window.removeEventListener('dt-devtool-open', onOther)
  }, [])
  const openTool = () => {
    window.dispatchEvent(new CustomEvent('dt-devtool-open', {detail: 'comment'}))
    setOpen(true)
  }
  const [notes, setNotes] = useState<Note[]>(load)
  const [hover, setHover] = useState<{el: Element; r: DOMRect} | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [draftRect, setDraftRect] = useState<DOMRect | null>(null)
  const [pins, setPins] = useState<{id: string; n: number; x: number; y: number; here: boolean}[]>(
    [],
  )
  const [listMin, setListMin] = useState(false)
  // panel position once dragged (null = default bottom-right corner)
  const [panelPos, setPanelPos] = useState<{x: number; y: number} | null>(null)
  const dragRef = useRef<{dx: number; dy: number} | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [onlyBp, setOnlyBp] = useState(false)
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
  const [frameLoads, setFrameLoads] = useState(0)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const viewW = frameW ?? width
  const bp = breakpointOf(viewW)
  const frameScale = frameW ? Math.min(1, (width - 32) / frameW) : 1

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
        scope: d && !d.noteId ? d.scope : 'bp',
        off: d && !d.noteId ? d.off : [],
      }))
      setTimeout(() => textRef.current?.focus(), 0)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setDraft((d) => {
        if (!d) setOpen(false)
        return null
      })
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
              here: n.scope === 'all' || n.breakpoint === bp,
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
            ? {...n, text: draft.text, scope: draft.scope, tags: tagsFor(draft)}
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
          scope: draft.scope,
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
      scope: n.scope ?? 'bp',
      off: autoTags(n.text).filter((t) => n.tags && !n.tags.includes(t)),
    })
    if (n.scope !== 'all' && n.breakpoint !== bp)
      flash(
        `Made at ${n.breakpoint} (${rangeOf(n.breakpoint)}). Pick ${n.breakpoint} in the device bar to see it there.`,
      )
    setTimeout(() => textRef.current?.focus(), 0)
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
    await navigator.clipboard.writeText(prompt())
    markSent('Prompt copied and cleared from the list. Paste it into your agent.')
  }

  const download = () => {
    const blob = new Blob([prompt()], {type: 'text/markdown'})
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `comments-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.md`
    a.click()
    URL.revokeObjectURL(a.href)
    markSent('Downloaded and cleared from the list.')
  }

  const [sending, setSending] = useState(false)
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
          ? `Sent to the repo (branch "${json.branch}"). The developer will pick it up.`
          : `Sent: saved ${json.file}. Tell your agent "do the comments".`,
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

  return (
    <div id={ROOT_ID}>
      <style>{THEME_CSS + CSS_TEXT}</style>

      {open && (
        <div className="gc-bar">
          <div className="gc-devices" role="tablist" aria-label="Preview device">
            <button
              className={frameW == null ? 'on' : ''}
              onClick={() => pickDevice(null)}
              title="Comment on this window at its real size"
            >
              Screen
              <small>{width}px</small>
            </button>
            {devices().map((d) => (
              <button
                key={d.label}
                className={frameW === d.w ? 'on' : ''}
                onClick={() => pickDevice(d.w)}
                title={`${d.label} ${rangeOf(d.label)}: preview at ${d.w}px`}
              >
                {d.label}
                {breakpointOf(width) === d.label && <i title="This window is here" />}
                <small>{rangeOf(d.label)}</small>
              </button>
            ))}
          </div>
          <span className="gc-readout">
            {viewW}px · {bp}
            {frameScale < 1 ? ` · ${Math.round(frameScale * 100)}%` : ''}
          </span>
        </div>
      )}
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
          </div>
        </div>
      )}

      {open && hover && hover.el !== draft?.el && (
        <div className="gc-outline gc-outline--hover" style={box(hover.r, 'var(--dt-change)')}>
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
              return n ? `${n.text}${p.here ? '' : ` (made at ${n.breakpoint})`}` : ''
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
              <span className="gc-chip" title={`Commenting on this element at ${bp}`}>
                @ {labelFor(draft.el)}
                <span>{draft.scope === 'all' ? 'All sizes' : bp}</span>
              </span>
              {autoTags(draft.text).map((t) => {
                const off = draft.off.includes(t)
                return (
                  <button
                    key={t}
                    className={off ? 'gc-hash gc-hash--off' : 'gc-hash'}
                    title={
                      off
                        ? 'Switched off: click to include'
                        : 'Picked up from your wording: click to remove'
                    }
                    onClick={(e) => {
                      e.stopPropagation()
                      setDraft({
                        ...draft,
                        off: off ? draft.off.filter((x) => x !== t) : [...draft.off, t],
                      })
                    }}
                  >
                    #{t}
                  </button>
                )
              })}
            </div>
            <textarea
              ref={textRef}
              rows={3}
              placeholder="What should change here?"
              value={draft.text}
              onChange={(e) => setDraft({...draft, text: e.target.value})}
              onKeyDown={(e) => {
                // Enter saves; Shift+Enter adds a line break. Skip while an IME is composing.
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  if (draft.text.trim()) save()
                }
              }}
            />
          </div>
          <div className="gc-foot">
            <div className="gc-scope" role="group" aria-label="Applies to">
              <button
                className={draft.scope === 'bp' ? 'on' : ''}
                onClick={() => setDraft({...draft, scope: 'bp'})}
                title={`Only ${bp} (${rangeOf(bp)})`}
              >
                {bp} only
              </button>
              <button
                className={draft.scope === 'all' ? 'on' : ''}
                onClick={() => setDraft({...draft, scope: 'all'})}
              >
                All sizes
              </button>
            </div>
            <span title="↵ to save · ⇧↵ new line · Esc to cancel">↵</span>
            {draft.noteId && (
              <button className="gc-link" onClick={() => remove(draft.noteId!)}>
                Delete
              </button>
            )}
            <button
              className="gc-send"
              disabled={!draft.text.trim()}
              onClick={save}
              title="Save (↵)"
            >
              ↑
            </button>
          </div>
        </div>
      )}

      {!open ? (
        <button className="gc-fab" onClick={openTool}>
          Comment
          {notes.length > 0 && <span className="gc-badge">{notes.length}</span>}
        </button>
      ) : (
        <aside
          className={listMin ? 'gc-panel gc-panel--min' : 'gc-panel'}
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
            <span className="gc-badge gc-badge--title">Comments</span>
            <span className="gc-bp" title={rangeOf(bp)}>
              <i />
              {bp} · {width}px
            </span>
            <button onClick={() => setListMin((m) => !m)} title={listMin ? 'Expand' : 'Minimise'}>
              {listMin ? '+' : '—'}
            </button>
            <button onClick={() => (setOpen(false), setDraft(null))} title="Close (Esc)">
              ✕
            </button>
          </header>
          {!listMin && (
            <>
              <p className="gc-muted gc-help">
                Click any element to comment on it. Comments are tagged {bp} ({rangeOf(bp)}); pick a
                device in the bar at the top to comment on another breakpoint.
              </p>
              {notes.length > 0 && (
                <div className="gc-filter">
                  <button className={!onlyBp ? 'on' : ''} onClick={() => setOnlyBp(false)}>
                    All ({notes.length})
                  </button>
                  <button className={onlyBp ? 'on' : ''} onClick={() => setOnlyBp(true)}>
                    {bp} ({notes.filter((n) => n.scope === 'all' || n.breakpoint === bp).length})
                  </button>
                </div>
              )}
              {notes.length > 0 && (
                <ol className="gc-list">
                  {notes
                    .filter((n) => !onlyBp || n.scope === 'all' || n.breakpoint === bp)
                    .map((n) => (
                      <li key={n.id}>
                        <button
                          className="gc-item"
                          onClick={() => editNote(n)}
                          disabled={n.page !== page}
                        >
                          <span className="gc-num">{n.n}</span>
                          <span>
                            {n.text}
                            <small className="gc-muted">
                              <em
                                className={
                                  n.scope === 'all' || n.breakpoint === bp
                                    ? 'gc-tag gc-tag--here'
                                    : 'gc-tag'
                                }
                              >
                                {n.scope === 'all' ? 'All sizes' : n.breakpoint}
                              </em>
                              {n.element}
                              {n.tags?.map((t) => (
                                <b key={t} className="gc-hash gc-hash--small">
                                  #{t}
                                </b>
                              ))}
                              {n.page !== page ? ` · ${n.page}` : ''}
                            </small>
                          </span>
                        </button>
                        <button className="gc-x" onClick={() => remove(n.id)} title="Delete">
                          ×
                        </button>
                      </li>
                    ))}
                </ol>
              )}
              <div className="gc-actions">
                <button disabled={!notes.length} onClick={copy}>
                  Copy prompt
                </button>
                <button disabled={!notes.length} onClick={download}>
                  Download .md
                </button>
                <button disabled={!notes.length} onClick={clearAll}>
                  Clear
                </button>
                <button
                  className="gc-primary"
                  disabled={!notes.length || sending}
                  onClick={() => send()}
                >
                  {sending ? 'Sending…' : 'Send to repo'}
                </button>
              </div>
            </>
          )}
          {status && (
            <p className="gc-status">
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
html.gc-picking, html.gc-picking * { cursor: crosshair !important; }
html.gc-picking #dt-comment button, html.gc-picking #dt-comment button * { cursor: pointer !important; }
html.gc-picking #dt-comment textarea { cursor: text !important; }
#dt-comment, #dt-comment * { box-sizing: border-box; font: 12px/1.4 var(--dt-font); letter-spacing: 0; text-transform: none; }
#dt-comment button { cursor: pointer; border: 1px solid var(--dt-line); background: var(--dt-hover); color: var(--dt-text); border-radius: 6px; padding: 4px 8px; }
#dt-comment button:disabled { opacity: .4; cursor: default; }
#dt-comment .gc-muted { color: var(--dt-text-3); }
#dt-comment .gc-outline { position: fixed; pointer-events: none; z-index: 2147483000; outline-offset: -1px; }
#dt-comment .gc-outline--hover { background: var(--dt-change-soft); }
#dt-comment .gc-label { position: absolute; left: -2px; bottom: 100%; margin-bottom: 2px; display: inline-flex; gap: 6px; padding: 1px 6px; border-radius: 3px; background: var(--dt-change); color: #fff; font-size: 11px; font-weight: 600; white-space: nowrap; }
#dt-comment .gc-label--in { bottom: auto; top: 2px; left: 2px; }
#dt-comment .gc-label em { font-style: normal; font-weight: 400; opacity: .8; font-size: 10px; }
html.dt-tweak-open #dt-comment .gc-fab { display: none; }
#dt-comment .gc-fab { position: fixed; right: 112px; bottom: 16px; z-index: 2147483001; background: var(--dt-inset); border-color: var(--dt-change); padding: 8px 14px; border-radius: 999px; font-weight: 600; }
#dt-comment .gc-badge { margin-left: 6px; background: var(--dt-change); border-radius: 999px; padding: 0 6px; font-weight: 600; }
#dt-comment .gc-badge--title { margin: 0; padding: 2px 8px; font-size: 11px; }
#dt-comment .gc-panel { position: fixed; right: 16px; bottom: 16px; width: 320px; max-height: calc(100vh - 32px); overflow: auto; z-index: 2147483001; background: var(--dt-panel); color: var(--dt-text); border: 1px solid var(--dt-line); border-radius: 10px; box-shadow: 0 12px 40px #0008; }
#dt-comment .gc-panel header { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--dt-active); }
#dt-comment .gc-panel header .gc-muted { flex: 1; font-size: 11px; }
#dt-comment .gc-panel--min header { border-bottom: 0; }
#dt-comment .gc-drag { cursor: grab; user-select: none; touch-action: none; }
#dt-comment .gc-drag:active { cursor: grabbing; }
#dt-comment .gc-drag button { cursor: pointer; }
#dt-comment .gc-help { margin: 10px 12px 0; font-size: 11px; }
#dt-comment .gc-list { list-style: none; margin: 8px 0 0; padding: 0 12px; display: grid; gap: 4px; }
#dt-comment .gc-list li { display: flex; gap: 4px; align-items: flex-start; }
#dt-comment .gc-item { flex: 1; display: flex; gap: 8px; text-align: left; background: var(--dt-hover); border: 0; padding: 6px 8px; }
#dt-comment .gc-item small { display: block; font-size: 10px; margin-top: 2px; }
#dt-comment .gc-num { flex: none; width: 18px; height: 18px; border-radius: 50%; background: var(--dt-change); display: grid; place-items: center; font-size: 10px; font-weight: 700; }
#dt-comment .gc-x { border: 0; background: none; color: var(--dt-text-3); padding: 4px 6px; }
#dt-comment .gc-actions { display: flex; flex-wrap: wrap; gap: 6px; padding: 12px; }
#dt-comment .gc-primary { background: var(--dt-inverse); border-color: var(--dt-inverse); color: var(--dt-inverse-text); font-weight: 600; margin-left: auto; }
#dt-comment .gc-status { margin: 0 12px 12px; padding: 8px 10px; background: var(--dt-hover); border-radius: 6px; font-size: 11px; }
#dt-comment .gc-undo { margin-left: 8px; padding: 1px 8px; font-size: 11px; }
#dt-comment .gc-tags { display: flex; flex-wrap: wrap; gap: 4px; }
#dt-comment .gc-hash { border: 0; padding: 1px 6px; border-radius: 999px; background: var(--dt-change-soft); color: var(--dt-change); font-size: 10px; font-weight: 600; }
#dt-comment .gc-hash--off { background: var(--dt-hover); color: var(--dt-text-4); text-decoration: line-through; }
#dt-comment .gc-hash--small { display: inline-block; margin-left: 4px; padding: 0 5px; }
#dt-comment .gc-bar { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); max-width: calc(100vw - 32px); width: max-content; overflow-x: auto; z-index: 2147483001; display: flex; align-items: center; gap: 12px; padding: 6px 8px; background: var(--dt-panel); color: var(--dt-text); border: 1px solid var(--dt-line); border-radius: 10px; box-shadow: 0 8px 30px #0008; }
#dt-comment .gc-devices { display: flex; gap: 2px; padding: 2px; background: var(--dt-inset); border-radius: 8px; }
#dt-comment .gc-devices button { display: grid; justify-items: start; position: relative; border: 0; background: none; padding: 4px 10px; border-radius: 6px; font-weight: 600; }
#dt-comment .gc-devices button small { font-size: 10px; font-weight: 400; color: var(--dt-text-3); }
#dt-comment .gc-devices button.on { background: var(--dt-chip-on); }
#dt-comment .gc-devices button.on small { color: var(--dt-inverse-text); }
#dt-comment .gc-devices i { position: absolute; top: 6px; right: 4px; width: 6px; height: 6px; border-radius: 50%; background: var(--dt-change); }
#dt-comment .gc-readout { font-size: 11px; color: var(--dt-text-3); font-variant-numeric: tabular-nums; }
#dt-comment .gc-stage { position: fixed; inset: 0; z-index: 2147482990; background: #0d0d0df2; }
#dt-comment .gc-frame { position: absolute; overflow: hidden; background: #fff; box-shadow: 0 0 0 1px var(--dt-line), 0 20px 60px #000a; }
#dt-comment .gc-frame iframe { border: 0; display: block; transform-origin: 0 0; }
#dt-comment .gc-pin--other { background: var(--dt-text-4) !important; opacity: .7; }
#dt-comment .gc-bp { flex: 1; display: inline-flex; align-items: center; gap: 6px; font-size: 11px; color: var(--dt-text); }
#dt-comment .gc-bp i { width: 6px; height: 6px; border-radius: 50%; background: var(--dt-change); }
#dt-comment .gc-filter, #dt-comment .gc-scope { display: inline-flex; gap: 2px; padding: 2px; background: var(--dt-inset); border: 1px solid var(--dt-line); border-radius: 6px; }
#dt-comment .gc-filter { margin: 8px 12px 0; }
#dt-comment .gc-filter button, #dt-comment .gc-scope button { border: 0; background: none; color: var(--dt-text-3); padding: 2px 8px; font-size: 11px; border-radius: 4px; }
#dt-comment .gc-filter button.on, #dt-comment .gc-scope button.on { background: var(--dt-active); color: var(--dt-text); }
#dt-comment .gc-box-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
#dt-comment .gc-tag { font-style: normal; font-size: 10px; padding: 0 5px; margin-right: 6px; border-radius: 999px; background: var(--dt-active); color: var(--dt-text-3); }
#dt-comment .gc-tag--here { background: var(--dt-change-soft); color: var(--dt-change); }
#dt-comment .gc-pin { position: fixed; z-index: 2147483000; width: 22px; height: 22px; padding: 0; border-radius: 50%; background: var(--dt-change); border: 2px solid #fff; color: #fff; font-size: 11px; font-weight: 700; box-shadow: 0 2px 8px #0006; }
#dt-comment .gc-box { position: fixed; z-index: 2147483002; display: grid; gap: 6px; padding: 8px; background: var(--dt-panel); color: var(--dt-text); border: 1px solid var(--dt-line); border-radius: 10px; box-shadow: 0 12px 40px #0008; }
#dt-comment .gc-chip { justify-self: start; display: inline-flex; gap: 6px; align-items: center; padding: 1px 6px; border-radius: 4px; background: var(--dt-active); border: 1px solid var(--dt-line); font-size: 11px; }
#dt-comment .gc-chip span { color: var(--dt-text-3); font-size: 10px; }
#dt-comment .gc-close { position: absolute; top: -9px; right: -9px; width: 22px; height: 22px; padding: 0; border-radius: 50%; background: var(--dt-chip-on); border: 1px solid #ffffff33; color: var(--dt-text); font-size: 14px; line-height: 1; display: grid; place-items: center; box-shadow: 0 2px 8px #0008; }
#dt-comment .gc-close:hover { background: var(--dt-change); border-color: var(--dt-change); }
#dt-comment .gc-input { display: grid; gap: 4px; padding: 6px 8px; background: var(--dt-inset); border: 1px solid var(--dt-line); border-radius: 6px; cursor: text; }
#dt-comment .gc-input:focus-within { border-color: var(--dt-change); }
#dt-comment .gc-chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
#dt-comment .gc-box textarea { width: 100%; resize: none; background: none; color: var(--dt-text); border: 0; padding: 0; outline: 0; }
#dt-comment .gc-foot { display: flex; align-items: center; gap: 8px; font-size: 10px; color: var(--dt-text-4); }
#dt-comment .gc-foot > span { flex: 1; text-align: right; font-size: 10px; color: var(--dt-text-4); }
#dt-comment .gc-link { border: 0; background: none; color: var(--dt-danger); padding: 0; font-size: 11px; }
#dt-comment .gc-send { width: 22px; height: 22px; padding: 0; border-radius: 50%; background: var(--dt-inverse); border-color: var(--dt-inverse); color: var(--dt-inverse-text); font-weight: 700; }
`
