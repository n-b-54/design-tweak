import {existsSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import path from 'node:path'

import {findRepoRoot} from './root'

/**
 * Tokens panel API.
 * GET → effective token values per breakpoint + fluid settings.
 * Changes are never written from here: they go to the agent with element tweaks
 * (through the inbox route), so there is one way changes reach the code.
 *
 * Mount it in a Next route file. Import the JSON so it is bundled into the build (works on
 * staging), or pass paths relative to the repo root (read from disk, so dev only in practice):
 *   import tokens from '../../../../tokens.json'
 *   export const {GET} = createTokensHandler({tokens})
 *
 * Expected shapes:
 * - tokens: {containers: {<mode>: {<key>: px}}, sizes: {<mode>: {<key>: px}}}
 * - fluid:  {tokens: {<key>: {minPx, maxPx, stops?}}}
 * - config: {minViewport, maxViewport, rootFontSize}
 */

/** imported JSON, or a path relative to `root` */
type Source = string | object

export type TokensOptions = {
  /** paths are relative to this; default: the repo root */
  root?: string
  tokens: Source
  fluid?: Source
  config?: Source
}

export function createTokensHandler(options: TokensOptions) {
  const root = options.root ?? findRepoRoot()
  const read = async (src: Source | undefined, fallback: unknown) => {
    if (src == null) return fallback
    if (typeof src !== 'string') return src
    const p = path.resolve(/*turbopackIgnore: true*/ root, src)
    return existsSync(p) ? JSON.parse(await readFile(p, 'utf8')) : fallback
  }

  async function GET() {
    const tokens = (await read(options.tokens, null)) as {containers?: object; sizes?: object} | null
    if (!tokens)
      return Response.json({error: `No tokens file at ${options.tokens}`}, {status: 404})
    const [fluid, config] = await Promise.all([
      read(options.fluid, {tokens: {}}),
      read(options.config, {minViewport: 375, maxViewport: 1920, rootFontSize: 16}),
    ])
    return Response.json({containers: tokens.containers ?? {}, sizes: tokens.sizes ?? {}, fluid, config})
  }

  return {GET}
}
