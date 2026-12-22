import {execSync} from 'node:child_process'
import {timingSafeEqual} from 'node:crypto'
import {mkdir, writeFile} from 'node:fs/promises'
import path from 'node:path'

import {findRepoRoot} from './root'

/**
 * Design inbox, shared by the Comment and Tweak tools. Each Send saves one markdown file into
 * the repo at .comments/inbox/<stamp>.md.
 *
 * Mount it in a Next route file:
 *   export const {GET, POST} = createInboxHandler()
 *
 * - Local dev: writes the file straight into the working folder.
 * - Staging: with COMMENTS_GITHUB_TOKEN + COMMENTS_PASSCODE set, commits the file to the
 *   COMMENTS_GITHUB_BRANCH branch (default "comments") through the GitHub API. Reviewers never
 *   need a GitHub login; the token stays on the server. The repo is COMMENTS_GITHUB_REPO, or
 *   the one Vercel / Netlify deployed from.
 * - COMMENTS_PASSCODE is the review password the tools ask for once. Required for staging.
 */

export type InboxOptions = {
  /** repo root the inbox lives in; default: nearest folder with .git above the app */
  root?: string
  /** inbox folder, relative to root */
  inbox?: string
}

/** owner/name: COMMENTS_GITHUB_REPO, else the repo the host (Vercel, Netlify) deployed from */
function repoFromEnv() {
  const e = process.env
  if (e.COMMENTS_GITHUB_REPO) return e.COMMENTS_GITHUB_REPO
  if (e.VERCEL_GIT_PROVIDER === 'github' && e.VERCEL_GIT_REPO_OWNER && e.VERCEL_GIT_REPO_SLUG)
    return `${e.VERCEL_GIT_REPO_OWNER}/${e.VERCEL_GIT_REPO_SLUG}`
  const m = e.REPOSITORY_URL?.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/) // Netlify
  return m ? m[1] : undefined
}

function config() {
  const token = process.env.COMMENTS_GITHUB_TOKEN
  const repo = repoFromEnv()
  const branch = process.env.COMMENTS_GITHUB_BRANCH || 'comments'
  const passcode = process.env.COMMENTS_PASSCODE || ''
  const local = process.env.NODE_ENV !== 'production'
  // committing to the repo from a public URL always needs the review password
  const mode: 'github' | 'local' | 'off' =
    token && repo && passcode ? 'github' : local ? 'local' : 'off'
  const reason =
    mode !== 'off'
      ? undefined
      : !token
        ? 'COMMENTS_GITHUB_TOKEN is not set'
        : !repo
          ? 'COMMENTS_GITHUB_REPO is not set'
          : 'COMMENTS_PASSCODE is not set'
  return {token, repo, branch, mode, passcode: mode === 'github' ? passcode : '', reason}
}

function passOk(given: string | null, expected: string) {
  if (!expected) return true
  const a = Buffer.from(given ?? '')
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function commitSha() {
  // Vercel, Netlify, generic
  const env =
    process.env.VERCEL_GIT_COMMIT_SHA || process.env.COMMIT_REF || process.env.COMMIT_SHA
  if (env) return env
  try {
    return execSync('git rev-parse HEAD', {stdio: ['ignore', 'pipe', 'ignore']})
      .toString()
      .trim()
  } catch {
    return 'unknown'
  }
}

export function createInboxHandler(options: InboxOptions = {}) {
  const INBOX = options.inbox ?? '.comments/inbox'
  const root = options.root ?? findRepoRoot()

  /** Tells the Comment tool whether sending works here and if it needs the review password. */
  async function GET() {
    const {mode, passcode, reason} = config()
    return Response.json({mode, needsPasscode: !!passcode, ...(reason && {reason})})
  }

  async function POST(request: Request) {
    const cfg = config()
    if (cfg.mode === 'off')
      return Response.json(
        {error: `Sending is not set up on this site (${cfg.reason})`},
        {status: 403},
      )
    if (!passOk(request.headers.get('x-comments-passcode'), cfg.passcode))
      return Response.json({error: 'Wrong review password'}, {status: 401})

    const body = await request.json().catch(() => null)
    const prompt = typeof body?.prompt === 'string' ? body.prompt : ''
    const count =
      typeof body?.count === 'number'
        ? body.count
        : Array.isArray(body?.notes)
          ? body.notes.length
          : 0
    const from = body?.from === 'tweak' ? 'tweak' : 'comment'
    // raw values (element tweaks, token edits) so the agent has exact numbers, not just prose
    const data = body?.data ?? null
    if (!prompt || !count) return Response.json({error: 'No comments'}, {status: 400})

    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const file = `${INBOX}/${stamp}.md`
    const sha = commitSha()
    const content = [
      '---',
      `sent: ${new Date().toISOString()}`,
      `from: ${from} tool`,
      `items: ${count}`,
      `site: ${String(body?.site ?? '')}`,
      `commit: ${sha}`,
      '---',
      '',
      `> Made against commit \`${sha.slice(0, 7)}\`. If the code has changed since, find each element again before editing.`,
      '> When the changes are done, move this file to `.comments/done/` in the same commit.',
      '',
      prompt,
      ...(data ? ['', '## Raw data', '', '```json', JSON.stringify(data, null, 2), '```', ''] : []),
    ].join('\n')

    try {
      if (cfg.mode === 'local') {
        await mkdir(path.join(/*turbopackIgnore: true*/ root, INBOX), {recursive: true})
        await writeFile(path.join(/*turbopackIgnore: true*/ root, file), content)
      } else {
        await commitToGitHub(cfg.token!, cfg.repo!, cfg.branch, file, content, count)
      }
    } catch (e) {
      return Response.json({error: (e as Error).message}, {status: 502})
    }
    return Response.json({file, mode: cfg.mode, branch: cfg.mode === 'github' ? cfg.branch : null})
  }

  return {GET, POST}
}

async function gh(token: string, url: string, init?: RequestInit) {
  const res = await fetch(`https://api.github.com${url}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
  })
  return res
}

async function commitToGitHub(
  token: string,
  repo: string,
  branch: string,
  file: string,
  content: string,
  count: number,
) {
  // make the inbox branch from the default branch the first time
  const ref = await gh(token, `/repos/${repo}/git/ref/heads/${branch}`)
  if (ref.status === 404) {
    const info = await gh(token, `/repos/${repo}`)
    if (!info.ok) throw new Error(`GitHub: cannot read ${repo} (${info.status})`)
    const {default_branch} = await info.json()
    const base = await gh(token, `/repos/${repo}/git/ref/heads/${default_branch}`)
    if (!base.ok) throw new Error(`GitHub: cannot read ${default_branch} (${base.status})`)
    const {object} = await base.json()
    const made = await gh(token, `/repos/${repo}/git/refs`, {
      method: 'POST',
      body: JSON.stringify({ref: `refs/heads/${branch}`, sha: object.sha}),
    })
    if (!made.ok) throw new Error(`GitHub: cannot create branch ${branch} (${made.status})`)
  } else if (!ref.ok) {
    throw new Error(`GitHub: cannot read branch ${branch} (${ref.status})`)
  }

  const put = await gh(token, `/repos/${repo}/contents/${file}`, {
    method: 'PUT',
    body: JSON.stringify({
      message: `comments: ${count} design change${count === 1 ? '' : 's'} [skip ci]`,
      content: Buffer.from(content).toString('base64'),
      branch,
    }),
  })
  if (!put.ok) throw new Error(`GitHub: commit failed (${put.status})`)
}
