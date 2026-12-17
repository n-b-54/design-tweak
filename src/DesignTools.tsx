'use client'

import {useCallback, useEffect, useState} from 'react'

import CommentOverlay from './components/CommentOverlay'
import Launcher, {type Tool} from './components/Launcher'
import TweakOverlay from './components/TweakOverlay'
import {config as current, configure, type Breakpoint, type DesignToolsConfig} from './config'
import {detectBreakpoints} from './detect'

export type DesignToolsProps = {
  config?: DesignToolsConfig
  /** show the Tweak tool (Tweaks + Tokens panels). Default true. */
  tweak?: boolean
  /** show the Comment tool. Default true. */
  comments?: boolean
}

type Panels = {comment: boolean; tweak: boolean; tokens: boolean}
const CLOSED: Panels = {comment: false, tweak: false, tokens: false}

/**
 * Launcher + Comment / Tweak overlays. Render once, at the end of <body> in the root
 * layout, and gate it yourself (e.g. only in development): this component always renders when
 * mounted. One tool is open at a time: Comments or Tweak (the Tweaks and Tokens panels together).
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
  const [counts, setCounts] = useState({comment: 0, tweak: 0, tokens: 0})

  // one tool at a time: opening one closes the others
  const toggle = (t: Tool) =>
    setOpen((o) => {
      if (t === 'comment') return {...CLOSED, comment: !o.comment}
      const on = o.tweak || o.tokens
      return {...CLOSED, tweak: !on, tokens: !on}
    })
  const onComment = useCallback((n: number) => setCounts((c) => ({...c, comment: n})), [])
  const onTweak = useCallback(
    (n: {tweak: number; tokens: number}) => setCounts((c) => ({...c, ...n})),
    [],
  )

  const tools: Tool[] = [
    ...(comments ? ['comment' as const] : []),
    ...(tweak ? ['tweak' as const] : []),
  ]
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
      <Launcher
        tools={tools}
        open={{comment: open.comment, tweak: open.tweak || open.tokens}}
        counts={{comment: counts.comment, tweak: counts.tweak + counts.tokens}}
        onToggle={toggle}
      />
    </>
  )
}

export default DesignTools
