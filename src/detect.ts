/**
 * Breakpoints when the config leaves them out: the widths come from the page's own @media
 * rules, the names (and how many) from the modes in tokens.json, so the Tokens panel lines up.
 */

import type {Breakpoint} from './config'

/* ---------- @media widths ---------- */

const WIDTH =
  /\(\s*(min|max)-width\s*:\s*([\d.]+)(px|em|rem)\s*\)|\(\s*width\s*(<=|>=|<|>)\s*([\d.]+)(px|em|rem)\s*\)/g

type Scan = {
  /** boundary (inclusive max of the narrower side, in px) → number of rules using it */
  bounds: Map<number, number>
  /** rules written mobile-first (min-width) vs desktop-first (max-width) */
  up: number
  down: number
}

function scanMedia(doc: Document): Scan {
  const scan: Scan = {bounds: new Map(), up: 0, down: 0}

  const read = (media: string) => {
    const seen = new Set<number>()
    for (const m of media.matchAll(WIDTH)) {
      const [, side, v1, u1, op, v2, u2] = m
      const px = Number(v1 ?? v2) * ((u1 ?? u2) === 'px' ? 1 : 16)
      // a lower bound (min-width: 768 / width >= 768) ends the narrower range at 767
      const lower = side === 'min' || op === '>=' || op === '>'
      const at = op === '>' || op === '<=' || side === 'max' ? Math.floor(px) : Math.ceil(px) - 1
      if (at < 200 || at > 4000 || seen.has(at)) continue
      seen.add(at)
      if (lower) scan.up++
      else scan.down++
      scan.bounds.set(at, (scan.bounds.get(at) ?? 0) + 1)
    }
  }

  const visit = (rules: CSSRuleList) => {
    for (const r of Array.from(rules)) {
      if (r instanceof CSSMediaRule) read(r.media.mediaText)
      if (r instanceof CSSImportRule && r.styleSheet) visitSheet(r.styleSheet)
      else if ('cssRules' in r) visit((r as CSSGroupingRule).cssRules)
    }
  }
  const visitSheet = (sheet: CSSStyleSheet) => {
    const owner = sheet.ownerNode as Element | null
    if (owner?.closest?.('[id^="dt-"]') || owner?.id?.startsWith('dt-')) return
    try {
      visit(sheet.cssRules)
    } catch {
      /* cross-origin sheet */
    }
  }
  for (const sheet of Array.from(doc.styleSheets)) visitSheet(sheet)

  // 767 / 768 style near-duplicates: fold into the more used one
  const merged = new Map<number, number>()
  for (const [at, n] of [...scan.bounds].sort((a, b) => b[1] - a[1])) {
    const near = [...merged.keys()].find((k) => Math.abs(k - at) <= 2)
    if (near != null) merged.set(near, merged.get(near)! + n)
    else merged.set(at, n)
  }
  scan.bounds = merged
  return scan
}

/** The `want` most used boundaries (or, without a count, the clearly common ones), ascending. */
function pickBounds(bounds: Map<number, number>, want: number | null) {
  const byUse = [...bounds].sort((a, b) => b[1] - a[1])
  let picked: [number, number][]
  if (want != null) picked = byUse.slice(0, want)
  else {
    const common = byUse.filter(([, n]) => n >= 2)
    picked = (common.length ? common : byUse).slice(0, 4)
  }
  return picked.map(([at]) => at).sort((a, b) => a - b)
}

/* ---------- token mode names ---------- */

const WORDS: [RegExp, number][] = [
  [/mobile|phone|small|\bsm\b|\bxs\b/i, 1],
  [/tablet|ipad|\bmd\b/i, 2],
  [/laptop/i, 3],
  [/desktop|\blg\b/i, 4],
  [/wide|\bxl\b|xxl|large/i, 5],
]
const wordRank = (name: string) => WORDS.find(([re]) => re.test(name))?.[1]
const numberIn = (name: string) => Number(name.match(/\d{3,4}/)?.[0] ?? NaN)

/** Mode names smallest first: by device word, else by the px number in the name, else as listed. */
function orderModes(names: string[]) {
  const words = names.map(wordRank)
  if (words.every((w) => w != null) && new Set(words).size === names.length)
    return [...names].sort((a, b) => wordRank(a)! - wordRank(b)! || numberIn(a) - numberIn(b))
  if (names.every((n) => !Number.isNaN(numberIn(n))))
    return [...names].sort((a, b) => numberIn(a) - numberIn(b))
  return names
}

async function tokenModes(endpoint: string): Promise<string[]> {
  try {
    const res = await fetch(endpoint)
    if (!res.ok) return []
    const json = await res.json()
    const keys = new Set([...Object.keys(json.sizes ?? {}), ...Object.keys(json.containers ?? {})])
    return orderModes([...keys])
  } catch {
    return []
  }
}

/* ---------- build ---------- */

const SNAPS = [390, 834, 1024, 1280, 1440, 1920]

/** A common device width inside the range (the largest one below its middle). */
function snapFor(min: number, max: number | null) {
  const lo = Math.max(min, 320)
  const hi = max ?? lo + 640
  const mid = (lo + hi) / 2
  const inRange = SNAPS.filter((s) => s >= lo && s <= hi)
  return inRange.filter((s) => s <= mid).pop() ?? inRange[0] ?? Math.round(mid)
}

const labelFor = (snap: number) =>
  snap < 600 ? 'Mobile' : snap < 1024 ? 'Tablet' : snap < 1366 ? 'Laptop' : snap < 1800 ? 'Desktop' : 'Wide'

const tidy = (name: string) => name.replace(/\s*\(.*\)\s*$/, '').trim() || name

function unique(list: string[], make: (s: string, i: number) => string) {
  const out: string[] = []
  for (const s of list) {
    let v = make(s, 1)
    for (let i = 2; out.includes(v); i++) v = make(s, i)
    out.push(v)
  }
  return out
}

function build(bounds: number[], names: string[], mobileFirst: boolean): Breakpoint[] {
  const ranges = [...bounds, null].map((max, i) => ({min: i ? bounds[i - 1] + 1 : 0, max}))
  const snaps = ranges.map((r) => snapFor(r.min, r.max))
  const keys = names.length === ranges.length ? names : unique(snaps.map(labelFor), (s, i) => (i > 1 ? `${s} ${i}` : s))
  const labels = keys.map(tidy)
  const shorts = unique(labels, (l, i) => l.slice(0, i).toUpperCase())
  const baseAt = mobileFirst ? 0 : ranges.length - 1
  return ranges.map((r, i) => ({
    key: keys[i],
    label: labels[i],
    short: shorts[i],
    max: r.max,
    snap: snaps[i],
    ...(i === baseAt ? {base: true} : {}),
  }))
}

/** Breakpoints for this page, or null to keep the defaults. */
export async function detectBreakpoints(tokensEndpoint: string): Promise<Breakpoint[] | null> {
  const names = await tokenModes(tokensEndpoint)
  const scan = scanMedia(document)
  const want = names.length > 1 ? names.length - 1 : null
  let bounds = pickBounds(scan.bounds, want)

  if (want != null && bounds.length < want) {
    // the CSS doesn't show enough breakpoints: keep the token names on default widths
    const fallback = [767, 1279, 1727, 1919]
    bounds = want <= fallback.length ? fallback.slice(0, want) : []
    if (!bounds.length) return null
    return build(bounds, names, false)
  }
  if (!bounds.length) return null
  return build(bounds, names, scan.up > scan.down)
}
