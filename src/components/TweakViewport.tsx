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

export function BreakpointBar({children}: {children?: React.ReactNode}) {
  const v = useViewport()
  const pick = (key: string) => v.setFrameW(key === v.screenMode ? null : SNAP_WIDTH[key])
  return (
    <div className="vp-bar">
      <div className="vp-seg">
        {MODES.map((m) => (
          <button
            key={m.key}
            className={m.key === v.bp ? 'on' : ''}
            onClick={() => pick(m.key)}
            title={`${m.label} ${m.range}`}
          >
            <b>{m.label}</b>
            <small>{m.range}</small>
            {m.key === v.screenMode && <i className="vp-here" title="Your window is this size" />}
          </button>
        ))}
      </div>
      <div className="vp-readout">
        <b>{v.viewW}px</b>
        {v.frameW != null ? (
          <button
            className="gt-link"
            onClick={() => v.setFrameW(null)}
            title="Stop previewing and use the real window"
          >
            preview · back to window ×
          </button>
        ) : (
          <span className="gt-muted">your window</span>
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
#dt-tweak .vp-bar { position: fixed; top: 10px; left: 50%; transform: translateX(-50%); z-index: 2147483002; display: flex; gap: 10px; align-items: center; padding: 5px; background: var(--dt-panel); border: 1px solid var(--dt-line); border-radius: 10px; box-shadow: 0 8px 30px #0008; color: var(--dt-text); }
#dt-tweak .vp-seg { display: flex; gap: 3px; }
#dt-tweak .vp-seg button { position: relative; display: grid; gap: 0; padding: 4px 10px; text-align: center; border-radius: 7px; border-color: transparent; background: none; }
#dt-tweak .vp-seg button:hover { background: var(--dt-active); }
#dt-tweak .vp-seg button small { font-size: 10px; color: var(--dt-text-3); white-space: nowrap; }
#dt-tweak .vp-seg button.on { background: var(--dt-chip-on); color: var(--dt-text); }
#dt-tweak .vp-seg button.on small { color: #fff; }
#dt-tweak .vp-here { position: absolute; top: 3px; right: 3px; width: 6px; height: 6px; border-radius: 50%; background: var(--dt-change); box-shadow: 0 0 0 2px var(--dt-panel); }
#dt-tweak .vp-readout { display: grid; padding: 0 8px 0 4px; font-variant-numeric: tabular-nums; min-width: 120px; }
#dt-tweak .vp-readout .gt-link { font-size: 10px; text-align: left; }
#dt-tweak .vp-readout .gt-muted { font-size: 10px; }
#dt-tweak .vp-stage { position: fixed; inset: 0; z-index: 2147482990; background: #0d0d0df2; }
#dt-tweak .vp-frame { position: absolute; box-shadow: 0 0 0 1px var(--dt-line), 0 20px 60px #000a; background: #fff; }
#dt-tweak .vp-frame iframe { border: 0; transform-origin: 0 0; display: block; }
html #dt-tweak .vp-handle { position: absolute; top: 0; bottom: 0; right: -16px; width: 12px; border-radius: 6px; background: var(--dt-line); cursor: ew-resize !important; display: flex; align-items: center; justify-content: center; }
html #dt-tweak .vp-handle span { writing-mode: vertical-rl; font-size: 9px; color: var(--dt-text-3); }
#dt-tweak .vp-handle:hover { background: var(--dt-change); }
html #dt-tweak .vp-shield { position: absolute; inset: 0; cursor: ew-resize !important; }
html.dt-tweak-dragging, html.dt-tweak-dragging * { user-select: none !important; }
html #dt-tweak .gt-head { cursor: grab !important; user-select: none; }
`
