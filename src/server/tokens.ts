import {existsSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import path from 'node:path'

import {findRepoRoot} from './root'

/**
 * Tokens panel API (dev only).
 * GET → effective token values per breakpoint + fluid settings.
 * Changes are never written from here: they go to the agent with element tweaks
 * (through the inbox route), so there is one way changes reach the code.
 *
 * Mount it in a Next route file:
 *   export const {GET} = createTokensHandler({tokens: 'tokens.json', ...})
 *
 * Expected shapes:
 * - tokens: {containers: {<mode>: {<key>: px}}, sizes: {<mode>: {<key>: px}}}
 * - fluid:  {tokens: {<key>: {minPx, maxPx, stops?}}}
 * - config: {minViewport, maxViewport, rootFontSize}
 */

export type TokensOptions = {
  /** paths are relative to this; default: the repo root */
  root?: string
  tokens: string
  fluid?: string
  config?: string
}

const readJson = async (p: string | undefined, fallback: unknown = {}) =>
  p && existsSync(p) ? JSON.parse(await readFile(p, 'utf8')) : fallback

export function createTokensHandler(options: TokensOptions) {
  const root = options.root ?? findRepoRoot()
  const at = (p?: string) => (p ? path.resolve(root, p) : undefined)

  async function GET() {
    if (process.env.NODE_ENV === 'production')
      return Response.json(
        {error: 'Tokens panel reads tokens only on the dev server.'},
        {status: 403},
      )
    if (!existsSync(at(options.tokens)!))
      return Response.json({error: `No tokens file at ${options.tokens}`}, {status: 404})
    const [tokens, fluid, config] = await Promise.all([
      readJson(at(options.tokens)),
      readJson(at(options.fluid), {tokens: {}}),
      readJson(at(options.config), {minViewport: 375, maxViewport: 1920, rootFontSize: 16}),
    ])
    return Response.json({containers: tokens.containers ?? {}, sizes: tokens.sizes ?? {}, fluid, config})
  }

  return {GET}
}
