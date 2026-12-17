'use client'

/**
 * Shared viewport for the Tweak and Tokens panels (prototype).
 *
 * One breakpoint bar at the top of the screen drives both panels. Picking a breakpoint
 * other than the window's snaps the page into a preview frame at that width; the edge
 * can be dragged to any width. Both panels then read and edit inside that frame.
 */

import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react'

export {MODES, SNAP_WIDTH, currentMode, modeMeta} from '../config'
import {MODES, SNAP_WIDTH, currentMode, modeMeta} from '../config'
import {DeviceIcon} from './icons'

/* ---------- shared state ---------- */

type Viewport = {
  /** preview frame width, null = the real window */
  frameW: number | null
  setFrameW: (w: number | null) => void
  frameRef: React.RefObject<HTMLIFrameElement | null>
  /** bumps every time the frame (re)loads */
  frameLoads: number
  onFrameLoad: () => void
  winW: number
  winH: number
  /** width the page is being viewed at (frame or window) */
  viewW: number
  /** breakpoint being viewed and edited */
  bp: string
  screenMode: string
  /** document being viewed: the frame's when snapped */
  viewDoc: () => Document | null
  /** map a rect from an element's own document into top-window viewport coords */
  toViewport: (
    r: {left: number; top: number; width: number; height: number},
    el: Element,
  ) => DOMRect
}

const Ctx = createContext<Viewport | null>(null)
export const ViewportProvider = Ctx.Provider
export function useViewport() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useViewport outside ViewportProvider')
  return v
}

export function useViewportState(enabled: boolean): Viewport {
  const [frameW, setFrameWRaw] = useState<number | null>(null)
  const [frameLoads, setFrameLoads] = useState(0)
  const [win, setWin] = useState({w: 1440, h: 900})
  const frameRef = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    const onResize = () => setWin({w: window.innerWidth, h: window.innerHeight})
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const snapped = enabled && frameW != null
  const viewW = snapped ? frameW! : win.w
  const screenMode = currentMode(win.w)

  const viewDoc = useCallback(
    () => (snapped ? (frameRef.current?.contentDocument ?? null) : document),
    [snapped],
  )

  const toViewport = useCallback(
    (r: {left: number; top: number; width: number; height: number}, el: Element) => {
      if (el.ownerDocument === document || !frameRef.current || frameW == null)
        return new DOMRect(r.left, r.top, r.width, r.height)
      const f = frameRef.current.getBoundingClientRect()
      const s = f.width / frameW
      return new DOMRect(f.left + r.left * s, f.top + r.top * s, r.width * s, r.height * s)
    },
    [frameW],
  )

  const onFrameLoad = useCallback(() => setFrameLoads((n) => n + 1), [])
  // stable object so effects that depend on it don't re-run every render
  return useMemo(
    () => ({
      frameW: snapped ? frameW : null,
      setFrameW: setFrameWRaw,
      frameRef,
      frameLoads,
      onFrameLoad,
      winW: win.w,
      winH: win.h,
      viewW,
      bp: currentMode(viewW),
      screenMode,
      viewDoc,
      toViewport,
    }),
    [snapped, frameW, frameLoads, onFrameLoad, win, viewW, screenMode, viewDoc, toViewport],
  )
}

/* ---------- top bar ---------- */

/** Breakpoint icons (Desktop · Laptop · Tablet · Mobile): pick one to preview the page at it. */
export function BreakpointIcons({marked = []}: {marked?: string[]}) {
  const v = useViewport()
  const pick = (key: string) => v.setFrameW(key === v.screenMode ? null : SNAP_WIDTH[key])
  return (
    <div className="vp-seg" role="tablist" aria-label="Breakpoint">
      {[...MODES].reverse().map((m) => (
        <button
          key={m.key}
          role="tab"
          aria-selected={m.key === v.bp}
          className={m.key === v.bp ? 'on' : ''}
          onClick={() => pick(m.key)}
          title={`${m.label} ${m.range}${m.key === v.screenMode ? ' · your window' : ''}`}
          aria-label={m.label}
        >
          <DeviceIcon w={m.snap} />
          {marked.includes(m.key) && <i className="vp-dot" />}
        </button>
      ))}
    </div>
  )
}

/** Shared top bar: breakpoints, size, then the outbox. Drag it by any empty part. */
export function BreakpointBar({
  children,
  marked = [],
  className,
}: {
  children?: React.ReactNode
  /** breakpoint keys that have unsent changes (shown with a blue dot) */
  marked?: string[]
  className?: string
}) {
  const v = useViewport()
  const [off, setOff] = useState({x: 0, y: 0})
  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, input, select, a')) return
    const sx = e.clientX - off.x
    const sy = e.clientY - off.y
    const move = (ev: PointerEvent) => setOff({x: ev.clientX - sx, y: Math.max(-4, ev.clientY - sy)})
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.documentElement.classList.remove('dt-tweak-dragging')
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    document.documentElement.classList.add('dt-tweak-dragging')
    e.preventDefault()
  }
  return (
    <div
      className={className ? `vp-bar ${className}` : 'vp-bar'}
      style={{translate: `${off.x}px ${off.y}px`}}
      onPointerDown={onPointerDown}
      onDoubleClick={(e) => {
        if (!(e.target as HTMLElement).closest('button')) setOff({x: 0, y: 0})
      }}
      title="Drag to move · double-click to reset"
    >
      <BreakpointIcons marked={marked} />
      <div className="vp-readout">
        {v.viewW} px - {v.winH} px
        {v.frameW != null && (
          <button
            className="gt-link"
            onClick={() => v.setFrameW(null)}
            title="Stop previewing and use the real window"
          >
            back to window
          </button>
        )}
      </div>
      {children}
    </div>
  )
}

/* ---------- preview frame ---------- */

export function PreviewStage({insetLeft, insetRight}: {insetLeft: number; insetRight: number}) {
  const {frameW, setFrameW, frameRef, winW, winH, bp, onFrameLoad} = useViewport()
  const [resizing, setResizing] = useState(false)
  if (frameW == null) return null

  const w = frameW
  const top = 64
  const availW = Math.max(200, winW - insetLeft - insetRight)
  const availH = winH - top - 16
  const scale = Math.min(1, availW / w)

  // the frame is centred, so each edge moves half the width change
  const startResize = (e: React.PointerEvent<HTMLElement>) => {
    const startX = e.clientX
    setResizing(true)
    const move = (ev: PointerEvent) =>
      setFrameW(Math.round(Math.max(320, Math.min(2560, w + ((ev.clientX - startX) * 2) / scale))))
    const up = () => {
      setResizing(false)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    e.preventDefault()
  }

  return (
    <div className="vp-stage">
      <div
        className="vp-frame"
        style={{left: insetLeft + (availW - w * scale) / 2, top, width: w * scale, height: availH}}
      >
        <iframe
          ref={frameRef}
          src={
            typeof window === 'undefined' ? '/' : window.location.pathname + window.location.search
          }
          title={`${modeMeta(bp).label} preview`}
          onLoad={onFrameLoad}
          style={{width: w, height: availH / scale, transform: `scale(${scale})`}}
        />
        {resizing && <div className="vp-shield" />}
        <div className="vp-handle" onPointerDown={startResize} title="Drag to resize">
          <span>{scale < 1 ? `${Math.round(scale * 100)}%` : ''}</span>
        </div>
      </div>
    </div>
  )
}

/* ---------- drag a panel by its header ---------- */

export function useDraggablePanel() {
  const [pos, setPos] = useState<{x: number; y: number} | null>(null)
  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, input, select, a')) return
    const panel = e.currentTarget.closest('aside')
    if (!panel) return
    const r = panel.getBoundingClientRect()
    const dx = e.clientX - r.left
    const dy = e.clientY - r.top
    const clamp = (val: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, val))
    const move = (ev: PointerEvent) =>
      setPos({
        x: clamp(ev.clientX - dx, 0, window.innerWidth - r.width),
        y: clamp(ev.clientY - dy, 0, window.innerHeight - 48),
      })
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.documentElement.classList.remove('dt-tweak-dragging')
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    document.documentElement.classList.add('dt-tweak-dragging')
    e.preventDefault()
  }
  const style: React.CSSProperties | undefined = pos
    ? {
        left: pos.x,
        top: pos.y,
        right: 'auto',
        bottom: 'auto',
        maxHeight: `calc(100vh - ${pos.y + 16}px)`,
      }
    : undefined
  return {style, onPointerDown, reset: () => setPos(null)}
}

export const VIEWPORT_CSS = `
#dt-tweak .vp-bar { position: fixed; top: 10px; left: 50%; transform: translateX(-50%); z-index: 2147483002; display: flex; gap: 12px; align-items: center; padding: 8px 12px; background: var(--dt-panel); border: 1px solid var(--dt-border); border-radius: 10px; box-shadow: var(--dt-shadow); color: var(--dt-text); cursor: grab; user-select: none; touch-action: none; }
#dt-tweak .vp-seg { display: flex; }
#dt-tweak .vp-seg button { position: relative; width: 22px; height: 22px; padding: 0; display: grid; place-items: center; border: 0; border-radius: 6px; background: none; color: var(--dt-text-3); }
#dt-tweak .vp-seg button:hover { color: var(--dt-text); }
#dt-tweak .vp-seg button.on { background: var(--dt-hover); color: var(--dt-text); }
#dt-tweak .vp-dot { position: absolute; top: -1px; right: -1px; width: 5px; height: 5px; border-radius: 50%; background: var(--dt-change); box-shadow: 0 0 0 1.5px var(--dt-panel); }
#dt-tweak .vp-readout { display: flex; gap: 8px; align-items: center; font-size: 11px; color: var(--dt-text-3); font-variant-numeric: tabular-nums; white-space: nowrap; margin-right: 50px; }
#dt-tweak .vp-readout .gt-link { font-size: 10px; }
#dt-tweak .vp-stage { position: fixed; inset: 0; z-index: 2147482990; background: #0d0d0df2; }
#dt-tweak .vp-frame { position: absolute; box-shadow: 0 0 0 1px var(--dt-line), 0 20px 60px #000a; background: #fff; }
#dt-tweak .vp-frame iframe { border: 0; transform-origin: 0 0; display: block; }
html #dt-tweak .vp-handle { position: absolute; top: 0; bottom: 0; right: -16px; width: 12px; border-radius: 6px; background: var(--dt-line); cursor: ew-resize !important; display: flex; align-items: center; justify-content: center; }
html #dt-tweak .vp-handle span { writing-mode: vertical-rl; font-size: 9px; color: var(--dt-text-3); }
#dt-tweak .vp-handle:hover { background: var(--dt-change); }
html #dt-tweak .vp-shield { position: absolute; inset: 0; cursor: ew-resize !important; }
html.dt-tweak-dragging, html.dt-tweak-dragging * { user-select: none !important; }
html #dt-tweak :is(.gt-head, .vp-bar) { cursor: grab !important; user-select: none; touch-action: none; }
`
