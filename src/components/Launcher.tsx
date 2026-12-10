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
            strokeWidth="2"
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
  )
}

const CSS_TEXT = `
#dt-launcher { position: fixed; right: 16px; bottom: 16px; z-index: 2147483003; display: flex; gap: 2px; padding: 5px; background: var(--dt-panel); border: 1px solid var(--dt-line); border-radius: 8px; box-shadow: var(--dt-shadow); }
#dt-launcher button { position: relative; width: 22px; height: 22px; padding: 0; display: grid; place-items: center; border: 0; border-radius: 5px; background: none; color: var(--dt-text-3); cursor: pointer; }
#dt-launcher button:hover { color: var(--dt-text); }
#dt-launcher button.on { background: var(--dt-chip-on); color: var(--dt-text); }
#dt-launcher button i { position: absolute; top: -3px; right: -3px; width: 5px; height: 5px; border-radius: 50%; background: var(--dt-change); }
`
