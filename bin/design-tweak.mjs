#!/usr/bin/env node
/**
 * design-tweak CLI
 *
 *   design-tweak init [dir]   wire the tools into a Next.js app (dir: the app's folder, default .)
 *   design-tweak pull         list design batches waiting in .comments/inbox, pulling new ones
 *                             sent from staging (the "comments" branch on origin)
 */
import {execFileSync, spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs'
import path from 'node:path'

const [cmd, ...args] = process.argv.slice(2)

const git = (cwd, ...a) =>
  execFileSync('git', a, {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim()

function repoRoot(from) {
  try {
    return git(from, 'rev-parse', '--show-toplevel')
  } catch {
    return path.resolve(from)
  }
}

const rel = (from, to) => {
  const r = path.relative(from, to).split(path.sep).join('/')
  return r.startsWith('.') ? r : `./${r}`
}

/** write a file unless it exists; returns a line for the summary */
function put(file, content, root) {
  const shown = path.relative(root, file) || file
  if (existsSync(file)) return `  skip    ${shown} (exists)`
  mkdirSync(path.dirname(file), {recursive: true})
  writeFileSync(file, content)
  return `  create  ${shown}`
}

/* ---------- init ---------- */

function init() {
  const dir = path.resolve(args.find((a) => !a.startsWith('-')) ?? '.')
  const pkgFile = path.join(dir, 'package.json')
  if (!existsSync(pkgFile)) fail(`No package.json in ${dir}. Pass the Next.js app folder: design-tweak init frontend`)
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
  const deps = {...pkg.dependencies, ...pkg.devDependencies}
  if (!deps.next) fail(`${dir} is not a Next.js app (no "next" dependency). Pass the app folder.`)

  const appDir = ['app', 'src/app'].map((d) => path.join(dir, d)).find((d) => existsSync(d))
  if (!appDir) fail('No app/ or src/app/ folder: design-tweak needs the App Router.')
  const layout = ['tsx', 'jsx', 'js', 'ts']
    .map((x) => path.join(appDir, `layout.${x}`))
    .find((f) => existsSync(f))

  const root = repoRoot(dir)
  const configFile = path.join(dir, 'design-tools.config.ts')
  const tokensRoute = path.join(appDir, 'api/design-tools/tokens/route.ts')
  const tokensFile = [dir, root].map((d) => path.join(d, 'tokens.json')).find((f) => existsSync(f))
  const out = []

  out.push(
    put(
      configFile,
      `import {defineConfig} from 'design-tweak/config'

/**
 * Design tools config. Everything is optional.
 */
export default defineConfig({
  // Breakpoints are read from the page's @media rules (named after the tokens.json modes).
  // Set them here only if that guess is wrong. Smallest first; "max" is inclusive; the base
  // breakpoint is the one styled without a media query.
  // breakpoints: [
  //   {key: 'Mobile', label: 'Mobile', short: 'M', max: 767, snap: 390},
  //   {key: 'Tablet', label: 'Tablet', short: 'T', max: 1279, snap: 834},
  //   {key: 'Desktop', label: 'Desktop', short: 'D', max: null, snap: 1440, base: true},
  // ],
  // class prefix of your own components, used to name elements (e.g. 'go-'); '' = any class
  classPrefix: '',
  agentNotes: {
    // elements: '- The CSS lives in app/globals.css.',
    // tokens: '- Token values live in tokens.json; run \`npm run tokens\` after editing.',
  },
})
`,
      root,
    ),
  )
  out.push(
    put(
      path.join(appDir, 'api/design-tools/route.ts'),
      `import {createInboxHandler} from 'design-tweak/server'

// Send from Tweak / Comments: writes .comments/inbox/<stamp>.md (locally), or commits it to the
// COMMENTS_GITHUB_BRANCH branch when COMMENTS_GITHUB_TOKEN + COMMENTS_PASSCODE are set.
export const {GET, POST} = createInboxHandler()
`,
      root,
    ),
  )
  out.push(
    put(
      tokensRoute,
      tokensFile
        ? `import {createTokensHandler} from 'design-tweak/server'

import tokens from '${rel(path.dirname(tokensRoute), tokensFile)}'

// Tokens panel data. Imported so it is bundled into the build and works on staging too.
// Optional: fluid (tokens.fluid.json) and config ({minViewport, maxViewport}), imported the same way.
export const {GET} = createTokensHandler({tokens})
`
        : `import {createTokensHandler} from 'design-tweak/server'

// Tokens panel data. No tokens.json was found: import yours so it is bundled into the build,
//   import tokens from '../../../../tokens.json'
// shape: {containers: {<breakpoint>: {<token>: px}}, sizes: {<breakpoint>: {<token>: px}}}
export const {GET} = createTokensHandler({tokens: 'tokens.json'})
`,
      root,
    ),
  )

  out.push(put(path.join(root, '.comments/inbox/.gitkeep'), '', root))
  out.push(put(path.join(root, '.comments/done/.gitkeep'), '', root))
  out.push(put(path.join(root, '.comments/README.md'), AGENT_README, root))

  // npm run comments at the repo root
  const rootPkgFile = path.join(root, 'package.json')
  if (existsSync(rootPkgFile)) {
    const raw = readFileSync(rootPkgFile, 'utf8')
    const rootPkg = JSON.parse(raw)
    rootPkg.scripts ??= {}
    if (rootPkg.scripts.comments) out.push(`  skip    "comments" script (exists: ${rootPkg.scripts.comments})`)
    else {
      rootPkg.scripts.comments = 'design-tweak pull'
      const indent = raw.match(/^\s+/m)?.[0] ?? '  '
      writeFileSync(rootPkgFile, JSON.stringify(rootPkg, null, indent) + '\n')
      out.push(`  update  ${path.relative(root, rootPkgFile)} (script "comments")`)
    }
  }

  let manual = false
  if (!layout) manual = true
  else {
    let src = readFileSync(layout, 'utf8')
    if (src.includes('design-tweak')) out.push(`  skip    ${path.relative(root, layout)} (already wired)`)
    else if (!src.includes('</body>')) manual = true
    else {
      const imports = `import {DesignTools} from 'design-tweak'\nimport designTools from '${rel(path.dirname(layout), configFile).replace(/\.ts$/, '')}'\n`
      const lastImport = [...src.matchAll(/^import(?:[\s\S]*?from\s+|\s+)['"][^'"]+['"];?[ \t]*$/gm)].pop()
      const at = lastImport ? lastImport.index + lastImport[0].length + 1 : 0
      src = src.slice(0, at) + imports + src.slice(at)
      src = src.replace(/(\n?)(\s*)<\/body>/, `$1$2  ${RENDER}\n$2</body>`)
      writeFileSync(layout, src)
      out.push(`  update  ${path.relative(root, layout)} (renders <DesignTools /> in dev and on staging)`)
    }
  }

  console.log(`design-tweak init\n\n${out.join('\n')}\n`)
  if (manual)
    console.log(`Add this to your root layout yourself, at the end of <body>:

  import {DesignTools} from 'design-tweak'
  import designTools from '${rel(appDir, configFile).replace(/\.ts$/, '')}'
  ...
  ${RENDER}
`)
  console.log(`Next:
  1. Run the dev server, open Comment / Tweak / Tokens in the bar at the bottom, Send.
  2. Ask your agent to "do the comments" (see .comments/README.md).
  3. Staging: run \`npx design-tweak staging\` for the guided setup.`)
}

// on in development; on staging with NEXT_PUBLIC_DESIGN_TOOLS=1 (read at build time)
const RENDER = `{(process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_DESIGN_TOOLS === '1') && <DesignTools config={designTools} />}`

const AGENT_README = `# Design comments

The Tweak and Comment tools (package \`design-tweak\`) save each Send as one markdown file in
\`.comments/inbox/\`: locally the dev server writes it; on a staging site it is committed to the
\`comments\` branch (set COMMENTS_GITHUB_TOKEN and COMMENTS_PASSCODE on the staging host).

When asked to "do the comments":

1. Run \`npm run comments\`. It pulls new batches from \`origin/comments\` and lists what is waiting.
2. Work on a new branch (\`comments/<date>\`). Make each change the file asks for.
3. Each file names the commit it was made against. If the code has moved on, find each element
   again by block, text and selector before editing.
4. Move the file from \`.comments/inbox/\` to \`.comments/done/\` in the same commit as its changes.
`

/* ---------- pull ---------- */

function pull() {
  const root = repoRoot(process.cwd())
  const branch = process.env.COMMENTS_GITHUB_BRANCH || 'comments'
  const INBOX = '.comments/inbox'
  const DONE = '.comments/done'
  const list = (d) => (existsSync(path.join(root, d)) ? readdirSync(path.join(root, d)).filter((f) => f.endsWith('.md')) : [])

  mkdirSync(path.join(root, INBOX), {recursive: true})
  const known = new Set([...list(INBOX), ...list(DONE)])

  let pulled = 0
  try {
    git(root, 'fetch', 'origin', branch)
    const remote = git(root, 'ls-tree', '--name-only', `origin/${branch}`, `${INBOX}/`)
      .split('\n')
      .filter((f) => f.endsWith('.md'))
    for (const f of remote) {
      const name = f.split('/').pop()
      if (known.has(name)) continue
      writeFileSync(path.join(root, INBOX, name), git(root, 'show', `origin/${branch}:${f}`) + '\n')
      pulled++
    }
  } catch {
    // no remote comments branch yet: local comments only
  }

  const waiting = list(INBOX)
  if (pulled) console.log(`Pulled ${pulled} new batch${pulled === 1 ? '' : 'es'} from origin/${branch}.`)
  if (!waiting.length) console.log('No design comments waiting.')
  else {
    console.log(`${waiting.length} batch${waiting.length === 1 ? '' : 'es'} waiting:`)
    for (const f of waiting) console.log(`  ${INBOX}/${f}`)
  }
}

/* ---------- staging ---------- */

function parseGitHubRepo(url) {
  const m = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/)
  return m ? m[1] : null
}

function openUrl(url) {
  const cmd =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open'
  const a = process.platform === 'win32' ? ['/c', 'start', '', url] : [url]
  try {
    const child = spawn(cmd, a, {detached: true, stdio: 'ignore'})
    child.on('error', () => {})
    child.unref()
    return true
  } catch {
    return false
  }
}

function staging() {
  const root = repoRoot(process.cwd())
  let repo = null
  try {
    repo = parseGitHubRepo(git(root, 'remote', 'get-url', 'origin'))
  } catch {
    // no origin remote
  }
  const repoLabel = repo ?? '<owner/repo>'
  const passcode = randomBytes(6).toString('base64url')
  const tokenUrl = 'https://github.com/settings/personal-access-tokens/new'
  const opened = !args.includes('--no-open') && openUrl(tokenUrl)

  console.log(`design-tweak staging setup\n`)
  console.log(
    `1. Create a GitHub token${opened ? ' (opened in your browser)' : ''}:\n   ${tokenUrl}`,
  )
  console.log(`   - Token name:        design-tweak (${repoLabel})`)
  console.log(`   - Repository access: Only select repositories -> ${repoLabel}`)
  console.log(`   - Permissions:       Repository permissions -> Contents: Read and write`)
  console.log(`   - Click Generate token and copy it.\n`)
  console.log(`2. Paste these environment variables into your staging host (Netlify / Vercel):`)
  console.log(`   NEXT_PUBLIC_DESIGN_TOOLS=1`)
  console.log(`   COMMENTS_GITHUB_TOKEN=<paste your token here>`)
  console.log(`   COMMENTS_PASSCODE=${passcode}`)
  console.log(`   COMMENTS_GITHUB_REPO=${repoLabel}   (optional on Vercel / Netlify: read from the deploy)\n`)
  console.log(`3. Redeploy your staging site.`)
  console.log(`   Never set NEXT_PUBLIC_DESIGN_TOOLS on your production site.`)
  console.log(`   Share the passcode (${passcode}) with reviewers.\n`)
}

/* ---------- main ---------- */

function fail(msg) {
  console.error(`design-tweak: ${msg}`)
  process.exit(1)
}

if (cmd === 'init') init()
else if (cmd === 'pull') pull()
else if (cmd === 'staging') staging()
else
  console.log(`Usage:
  design-tweak init [dir]   wire Tweak + Comments into a Next.js app (dir: the app folder)
  design-tweak staging      guided setup for Send on a staging site (GitHub token + env vars)
  design-tweak pull         list design batches waiting in .comments/inbox`)
