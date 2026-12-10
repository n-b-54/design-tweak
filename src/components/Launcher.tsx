import {useSyncExternalStore} from 'react'

import {THEME_CSS} from './theme'

export type Tool = 'comment' | 'tweak' | 'tokens'

const ICONS: Record<Tool, React.ReactNode> = {
  // Lucide message-circle
  comment: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />,
  // Lucide sliders-vertical
  tweak: (
    <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4" />
  ),
  // Lucide variable
  tokens: <path d="M8 21s-4-3-4-9 4-9 4-9M16 3s4 3 4 9-4 9-4 9M15 9l-6 6M9 9l6 6" />,
}
const LABEL: Record<Tool, string> = {comment: 'Comments', tweak: 'Tweak', tokens: 'Tokens'}

const noop = () => () => {}

/**
 * One launcher for every tool: Comment · Tweak · Tokens. Each button toggles its tool;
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
  if (!top || !tools.length) return null
  return (
    <div id="dt-launcher" role="toolbar" aria-label="Design tools">
      <style>{THEME_CSS + CSS_TEXT}</style>
      <div className="dl-seg">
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
              width="10"
              height="10"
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
#dt-launcher { position: fixed; right: 16px; bottom: 16px; z-index: 2147483003; box-sizing: border-box; display: flex; align-items: center; height: 32px; padding: 4px 8px; background: var(--dt-panel); border: 1px solid var(--dt-border); border-radius: 8px; box-shadow: var(--dt-shadow); }
#dt-launcher .dl-seg { display: flex; background: var(--dt-inset); border-radius: 6px; }
#dt-launcher button { position: relative; width: 22px; height: 22px; padding: 0; display: grid; place-items: center; border: 0; border-radius: 6px; background: none; color: var(--dt-text-3); cursor: pointer !important; }
#dt-launcher button:hover { color: var(--dt-text); }
/* beats the tools' page crosshair */
#dt-launcher#dt-launcher, #dt-launcher#dt-launcher .dl-seg { cursor: default !important; }
#dt-launcher#dt-launcher button, #dt-launcher#dt-launcher button * { cursor: pointer !important; }
#dt-launcher button.on { background: var(--dt-chip); color: var(--dt-inverse); }
#dt-launcher button i { position: absolute; top: -6px; right: 3px; width: 4px; height: 4px; border-radius: 50%; background: var(--dt-change); }
`
