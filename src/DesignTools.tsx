'use client'

import {useCallback, useEffect, useState} from 'react'

import CommentOverlay from './components/CommentOverlay'
import Launcher, {type Tool} from './components/Launcher'
import TweakOverlay from './components/TweakOverlay'
import {config as current, configure, type Breakpoint, type DesignToolsConfig} from './config'
import {detectBreakpoints} from './detect'

export type DesignToolsProps = {
  config?: DesignToolsConfig
  /** show the Tweak and Tokens tools. Default true. */
  tweak?: boolean
  /** show the Comment tool. Default true. */
  comments?: boolean
}

const CLOSED: Record<Tool, boolean> = {comment: false, tweak: false, tokens: false}

/**
 * Launcher + Comment / Tweak / Tokens overlays. Render once, at the end of <body> in the root
 * layout, and gate it yourself (e.g. only in development): this component always renders when
 * mounted. Tweak and Tokens can be open together (they share the top bar); Comments opens alone.
 * Without config breakpoints, they are detected from the page (see detect.ts) before it shows.
 */
export function DesignTools({config, tweak = true, comments = true}: DesignToolsProps) {
  const fixed = !!config?.breakpoints?.length
  const [detected, setDetected] = useState<Breakpoint[] | null | undefined>(undefined)
  configure({...config, breakpoints: fixed ? config!.breakpoints : (detected ?? undefined)})
  const tokensEndpoint = current().tokensEndpoint
  useEffect(() => {
    if (fixed) return
    let live = true
    detectBreakpoints(tokensEndpoint).then((b) => {
      if (!live) return
      // shown so a wrong guess can be copied into design-tools.config.ts and fixed there
      console.info('design-tweak: breakpoints', b ?? 'defaults (none detected)')
      setDetected(b)
    })
    return () => {
      live = false
    }
  }, [fixed, tokensEndpoint])

  const [open, setOpen] = useState(CLOSED)
  const [counts, setCounts] = useState<Record<Tool, number>>({comment: 0, tweak: 0, tokens: 0})

  const toggle = (t: Tool) =>
    setOpen((o) =>
      t === 'comment'
        ? {...CLOSED, comment: !o.comment}
        : {...o, comment: false, [t]: !o[t]},
    )
  const onComment = useCallback((n: number) => setCounts((c) => ({...c, comment: n})), [])
  const onTweak = useCallback(
    (n: {tweak: number; tokens: number}) => setCounts((c) => ({...c, ...n})),
    [],
  )

  const tools: Tool[] = [...(comments ? ['comment' as const] : []), ...(tweak ? ['tweak' as const, 'tokens' as const] : [])]
  if (!fixed && detected === undefined) return null
  return (
    <>
      {tweak && (
        <TweakOverlay
          tweaks={open.tweak}
          tokens={open.tokens}
          onClose={() => setOpen(CLOSED)}
          onCloseTweaks={() => setOpen((o) => ({...o, tweak: false}))}
          onCloseTokens={() => setOpen((o) => ({...o, tokens: false}))}
          onCounts={onTweak}
        />
      )}
      {comments && (
        <CommentOverlay
          open={open.comment}
          onOpenChange={(v) => setOpen({...CLOSED, comment: v})}
          onCount={onComment}
        />
      )}
      <Launcher tools={tools} open={open} counts={counts} onToggle={toggle} />
    </>
  )
}

export default DesignTools
