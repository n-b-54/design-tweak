import {useEffect, useLayoutEffect, useRef, useState} from 'react'

/** Exit animation length; matches `dt-out` in THEME_CSS. */
const LEAVE_MS = 160
const MORPH_MS = 280
const MORPH_EASE = 'cubic-bezier(.22, 1, .36, 1)'

/**
 * Keeps a panel mounted while it animates out. Render it while `mounted`, and add
 * `cls` to its root: `dt-enter` on the way in, `dt-leave` on the way out.
 */
export function usePresence(show: boolean) {
  const [mounted, setMounted] = useState(show)
  if (show && !mounted) setMounted(true)
  useEffect(() => {
    if (show) return
    const t = setTimeout(() => setMounted(false), LEAVE_MS)
    return () => clearTimeout(t)
  }, [show])
  return {mounted: show || mounted, cls: show ? 'dt-enter' : 'dt-leave'}
}

/**
 * Animates a panel's width and height between their natural sizes whenever `key`
 * changes (minimise / expand). While it runs, the panel gets `dt-morph` and
 * `--dt-inner` so its content can hold the final width instead of rewrapping.
 */
export function useSizeMorph<T extends HTMLElement>(key: unknown) {
  const ref = useRef<T>(null)
  const last = useRef<{w: number; h: number} | null>(null)
  const prevKey = useRef(key)
  const anim = useRef<Animation | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    const changed = prevKey.current !== key
    prevKey.current = key
    if (!el) {
      last.current = null
      return
    }
    const running = anim.current?.playState === 'running'
    if (!changed) {
      if (!running) last.current = {w: el.offsetWidth, h: el.offsetHeight}
      return
    }
    const from = running ? {w: el.offsetWidth, h: el.offsetHeight} : last.current
    anim.current?.cancel()
    const to = {w: el.offsetWidth, h: el.offsetHeight}
    last.current = to
    if (!from || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.style.setProperty('--dt-inner', `${el.clientWidth}px`)
    el.classList.add('dt-morph')
    const a = el.animate(
      [
        {width: `${from.w}px`, height: `${from.h}px`},
        {width: `${to.w}px`, height: `${to.h}px`},
      ],
      {duration: MORPH_MS, easing: MORPH_EASE},
    )
    const done = () => {
      if (anim.current !== a) return
      el.classList.remove('dt-morph')
      last.current = {w: el.offsetWidth, h: el.offsetHeight}
    }
    a.onfinish = done
    a.oncancel = done
    anim.current = a
  })

  return ref
}
