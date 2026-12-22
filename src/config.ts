/**
 * Project config for the design tools.
 *
 * Everything project-specific lives here: breakpoints, the CSS class prefix the tools use to
 * name elements, the API endpoints and the extra instructions written into the agent prompt.
 * The values must be plain data (they are passed from the server layout to a client component).
 */

export type Breakpoint = {
  /** stable id; with the Tokens panel this is the mode name in tokens.json */
  key: string
  /** short display name, e.g. "Mobile" */
  label: string
  /** one-letter badge */
  short: string
  /** upper bound in px (inclusive); null for the last, open-ended breakpoint */
  max: number | null
  /** width the page snaps to when this breakpoint is picked */
  snap: number
  /** the breakpoint styled by the base CSS rule (no media query). Exactly one should set this. */
  base?: boolean
  /** key of a breakpoint whose token values this one falls back to until set (Tokens panel) */
  inherits?: string
}

export type DesignToolsConfig = {
  /** smallest first */
  breakpoints?: Breakpoint[]
  /** class prefix of the project's own components, e.g. "go-". Empty: any class. */
  classPrefix?: string
  /** inbox route (Send from Tweak and Comments) */
  endpoint?: string
  /** Tokens panel route */
  tokensEndpoint?: string
  /** Tokens panel group labels, keyed by token-name prefix, in display order */
  tokenGroups?: Record<string, string>
  /**
   * CSS variable prefixes the Tweak panel offers for each kind of control. Only :root variables
   * that start with one of them, and resolve to a length, are listed. Set a group to replace its
   * default; a name goes to the first group (in this order) that matches.
   */
  tweakTokens?: Partial<Record<TweakTokenGroup, string[]>>
  /** extra project instructions added to the agent prompt */
  agentNotes?: {
    /** how to apply element changes (where the CSS lives, conventions) */
    elements?: string
    /** how to apply token changes (token files, build step) */
    tokens?: string
  }
}

/** space / section: margin, padding, gap, height. type / typeOther: font-size. container: width, max-width. */
export type TweakTokenGroup = 'space' | 'section' | 'type' | 'typeOther' | 'container'

export const DEFAULT_TWEAK_TOKENS: Record<TweakTokenGroup, string[]> = {
  space: ['--space-'],
  section: ['--section-space-'],
  type: ['--font-size-main-'],
  typeOther: ['--font-size-'],
  container: ['--container-'],
}

export type Mode = Breakpoint & {
  range: string
  /** media query for the token preview; null for the base breakpoint */
  mq: string | null
  /** media query matching exactly this breakpoint's range */
  exact: string
}

export const DEFAULT_BREAKPOINTS: Breakpoint[] = [
  {key: 'Mobile', label: 'Mobile', short: 'M', max: 767, snap: 390},
  {key: 'Tablet', label: 'Tablet', short: 'T', max: 1279, snap: 834},
  {key: 'Desktop', label: 'Desktop', short: 'D', max: null, snap: 1440, base: true},
]

type Resolved = Required<Omit<DesignToolsConfig, 'agentNotes' | 'tokenGroups' | 'tweakTokens'>> & {
  agentNotes: NonNullable<DesignToolsConfig['agentNotes']>
  tokenGroups: Record<string, string> | null
  tweakTokens: Record<TweakTokenGroup, string[]>
}

let current: Resolved = resolve({})

/** Live list of breakpoints (mutated in place by configure so imports stay valid). */
export const MODES: Mode[] = []
/** Width the page snaps to per breakpoint key. */
export const SNAP_WIDTH: Record<string, number> = {}

function resolve(c: DesignToolsConfig): Resolved {
  return {
    breakpoints: c.breakpoints?.length ? c.breakpoints : DEFAULT_BREAKPOINTS,
    classPrefix: c.classPrefix ?? '',
    endpoint: c.endpoint ?? '/api/design-tools',
    tokensEndpoint: c.tokensEndpoint ?? '/api/design-tools/tokens',
    tokenGroups: c.tokenGroups ?? null,
    tweakTokens: {...DEFAULT_TWEAK_TOKENS, ...c.tweakTokens},
    agentNotes: c.agentNotes ?? {},
  }
}

const px = (n: number) => `${n}px`

export function configure(c: DesignToolsConfig) {
  current = resolve(c)
  const bps = current.breakpoints
  const modes = bps.map((b, i): Mode => {
    const min = i === 0 ? null : (bps[i - 1].max ?? 0) + 1
    const parts = [min != null && `(min-width: ${px(min)})`, b.max != null && `(max-width: ${px(b.max)})`]
    const exact = parts.filter(Boolean).join(' and ') || 'all'
    const range =
      min == null ? `≤ ${px(b.max!)}` : b.max == null ? `≥ ${px(min)}` : `${min}–${px(b.max)}`
    return {...b, range, exact, mq: b.base ? null : exact}
  })
  MODES.splice(0, MODES.length, ...modes)
  for (const k of Object.keys(SNAP_WIDTH)) delete SNAP_WIDTH[k]
  for (const m of modes) SNAP_WIDTH[m.key] = m.snap
}

export const config = () => current

export const modeMeta = (key: string) => MODES.find((m) => m.key === key)!

/** Breakpoint key for a viewport width. */
export function currentMode(w: number) {
  return (MODES.find((m) => m.max == null || w <= m.max) ?? MODES[MODES.length - 1]).key
}

/** The breakpoint styled by the base rule (falls back to the widest). */
export const baseKey = () => (MODES.find((m) => m.base) ?? MODES[MODES.length - 1]).key

/** "mobile (≤ 767px)": used in prompts. */
export const describeWidth = (w: number) => {
  const m = modeMeta(currentMode(w))
  return `${m.label.toLowerCase()} (${m.range})`
}

/** How breakpoints map to CSS, for the agent prompt. */
export function breakpointGuide() {
  const base = modeMeta(baseKey())
  const others = MODES.filter((m) => m.key !== base.key)
    .map((m) => `${m.label} ${m.range}`)
    .join(', ')
  return `${base.label} (${base.range}) in the base rule, others in the matching media query (${others})`
}

export const hasPrefix = (cls: string) => cls.startsWith(current.classPrefix)
export const stripPrefix = (cls: string) =>
  current.classPrefix && cls.startsWith(current.classPrefix)
    ? cls.slice(current.classPrefix.length)
    : cls

configure({})
