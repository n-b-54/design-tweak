import {useEffect, useRef, useState} from 'react'

import {Chevron} from './icons'

export type DropdownOption = {value: string; name: string; hint?: string}

/**
 * Token picker: groups (SPACE, …), each option "name  px", the current one highlighted, and
 * "Was …" under the list once the value has been changed.
 */
export function Dropdown({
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
  // opening upwards it is pinned by its bottom edge, so a short menu still sits on the button
  const [box, setBox] = useState<{left: number; top?: number; bottom?: number; maxH: number} | null>(
    null,
  )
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
    const left = Math.max(8, Math.min(r.right - W, window.innerWidth - W - 8))
    setBox(
      down
        ? {left, top: r.bottom + 4, maxH}
        : {left, bottom: window.innerHeight - r.top + 4, maxH},
    )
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
          style={{left: box.left, top: box.top, bottom: box.bottom, maxHeight: box.maxH}}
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
