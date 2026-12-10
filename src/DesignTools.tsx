'use client'

import CommentOverlay from './components/CommentOverlay'
import TweakOverlay from './components/TweakOverlay'
import {configure, type DesignToolsConfig} from './config'

export type DesignToolsProps = {
  config?: DesignToolsConfig
  /** show the Tweak tool (with the Tokens panel). Default true. */
  tweak?: boolean
  /** show the Comment tool. Default true. */
  comments?: boolean
}

/**
 * Tweak + Comments overlays. Render once, at the end of <body> in the root layout, and gate
 * it yourself (e.g. only in development) — this component always renders when mounted.
 */
export function DesignTools({config, tweak = true, comments = true}: DesignToolsProps) {
  configure(config ?? {})
  return (
    <>
      {tweak && <TweakOverlay />}
      {comments && <CommentOverlay />}
    </>
  )
}

export default DesignTools
