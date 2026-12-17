import {useRef, useSyncExternalStore} from 'react'

import {THEME_CSS} from './theme'

export type Tool = 'comment' | 'tweak'

const ICONS: Record<Tool, React.ReactNode> = {
  // Lucide message-circle
  comment: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />,
  // Lucide sliders-vertical
  tweak: (
    <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4" />
  ),
}
const LABEL: Record<Tool, string> = {
  comment: 'Comments',
  tweak: 'Tweak and Tokens',
}

const noop = () => () => {}

/**
 * One launcher for every tool: Comment · Tweak (with Tokens). Each button toggles its tool;
 * a blue dot means that tool has unsent changes.
 */
export default function Launcher({
  tools,
  open,
  counts,
  onToggle,
}: {
  tools: Tool[]
  open: Record<Tool, boolean>
  counts: Record<Tool, number>
  onToggle: (t: Tool) => void
}) {
  const top = useSyncExternalStore(
    noop,
    () => window.self === window.top,
    () => false,
  )
  // when all close, the highlight fades out where it was instead of sliding home
  const last = useRef(0)
  const at = tools.findIndex((t) => open[t])
  if (at >= 0) last.current = at
  if (!top || !tools.length) return null
  return (
    <div id="dt-launcher" role="toolbar" aria-label="Design tools">
      <style>{THEME_CSS + CSS_TEXT}</style>
      <div className="dl-seg">
        <span
          className={at < 0 ? 'dl-pill' : 'dl-pill on'}
          style={{transform: `translateX(${last.current * 24}px)`}}
          aria-hidden="true"
        />
        {tools.map((t) => (
          <button
            key={t}
            className={open[t] ? 'on' : ''}
            onClick={() => onToggle(t)}
            title={`${LABEL[t]}${counts[t] ? ` · ${counts[t]} unsent` : ''}`}
            aria-label={LABEL[t]}
            aria-pressed={open[t]}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {ICONS[t]}
            </svg>
            {counts[t] > 0 && <i />}
          </button>
        ))}
      </div>
    </div>
  )
}

const CSS_TEXT = `
#dt-launcher { position: fixed; right: 16px; bottom: 16px; z-index: 2147483003; box-sizing: border-box; display: flex; align-items: center; height: 34px; padding: 4px 8px; background: var(--dt-panel); border: 1px solid var(--dt-border); border-radius: 8px; box-shadow: var(--dt-shadow); }
#dt-launcher .dl-seg { position: relative; display: flex; background: var(--dt-inset); border-radius: 6px; }
/* active highlight slides between buttons (24px each) */
#dt-launcher .dl-pill { position: absolute; left: 0; top: 0; width: 24px; height: 24px; border-radius: 6px; background: var(--dt-chip); opacity: 0; transform-origin: center; transition: transform .28s cubic-bezier(.22, 1, .36, 1), opacity .15s ease; pointer-events: none; }
#dt-launcher .dl-pill.on { opacity: 1; }
#dt-launcher button { position: relative; width: 24px; height: 24px; padding: 0; display: grid; place-items: center; border: 0; border-radius: 6px; background: none; color: var(--dt-text-3); cursor: pointer !important; transition: color .2s ease; }
#dt-launcher button:hover { color: var(--dt-text); }
@media (prefers-reduced-motion: reduce) { #dt-launcher .dl-pill, #dt-launcher button { transition: none; } }
/* beats the tools' page crosshair */
#dt-launcher#dt-launcher, #dt-launcher#dt-launcher .dl-seg { cursor: default !important; }
#dt-launcher#dt-launcher button, #dt-launcher#dt-launcher button * { cursor: pointer !important; }
#dt-launcher button.on { color: var(--dt-inverse); }
#dt-launcher button i { position: absolute; top: -6px; right: 3px; width: 4px; height: 4px; border-radius: 50%; background: var(--dt-change); }
`
