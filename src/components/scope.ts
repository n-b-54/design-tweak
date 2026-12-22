/**
 * Which breakpoints a comment applies to, guessed from its wording. The comment box shows the
 * guess and one click overrides it.
 *
 * 1. names a screen size ("on mobile")          → those breakpoints
 * 2. "everywhere", "sitewide", "except mobile"  → all (the wording carries the exception)
 * 3. spacing, size, layout, show / hide         → the breakpoint it was made at
 * 4. anything else (hover, colour, wording…)    → all
 */

export type Scope = 'bp' | 'all'

const EVERYWHERE =
  /\b(everywhere|site[- ]?wide|globally|(all|every|each) (screens?|sizes?|breakpoints?|devices?|widths?))\b/i
const EXCEPT = /\b(except|apart from|but not|not on|other than)\b/i
const VISIBILITY = /\b(hide|hides|hidden|show|shows|visible|invisible)\b/i
const LOCAL_TAGS = ['spacing', 'size', 'layout']

const DEVICES = [
  /\b(mobiles?|phones?)\b/i,
  /\b(tablets?|ipads?)\b/i,
  /\b(laptops?)\b/i,
  /\b(desktops?)\b/i,
]

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Labels (smallest first) of the breakpoints the text names. */
export function namedBreakpoints(text: string, labels: string[]): string[] {
  const devices = DEVICES.filter((d) => d.test(text))
  return labels.filter(
    (label) =>
      devices.some((d) => d.test(label)) ||
      // a project's own names can be everyday words ("Wide"), so they need "on / at / for"
      new RegExp(`\\b(on|at|for) (the )?${escape(label)}(?!\\w)`, 'i').test(text),
  )
}

export function autoScope(text: string, tags: string[], labels: string[]): Scope {
  if (EXCEPT.test(text)) return 'all'
  if (namedBreakpoints(text, labels).length) return 'bp'
  if (EVERYWHERE.test(text)) return 'all'
  return VISIBILITY.test(text) || tags.some((t) => LOCAL_TAGS.includes(t)) ? 'bp' : 'all'
}
