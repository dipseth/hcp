// Who would really hear a GitHub call. `gh pr create` notifies people only
// where there are people: on a repo nobody else watches it tells no one. The
// command is read here (which repo, which issue, who it names), GitHub says
// who is there, and code decides. Whatever can't be read stays held.

import { bashHits, maskText } from './reach'
import type { ReachLevel } from './reach'

/** One `gh issue` or `gh pr` call, read closely enough to ask GitHub who it reaches. */
export type GhCall = {
  noun: 'issue' | 'pr'
  verb: string
  /** `owner/name`, when the command names it; else the repo of the directory it runs in. */
  repo?: string
  number?: number
  /** Where a `cd` before it moved to. */
  cd?: string
  /** Logins and teams it assigns, asks for review or mentions. */
  named: string[]
  /** A file that holds the body: its mentions count too. */
  bodyFile?: string
  /** The same command also does something others can see, such as `git push`. */
  isShared: boolean
}

// Merging lands work and a release publishes it: those keep their card whoever is watching.
const VERBS = new Set(['comment', 'create', 'review', 'close', 'reopen', 'edit', 'ready'])
const MENTION = /(?<![\w.@/-])@([a-z\d][a-z\d-]{0,38}(?:\/[a-z\d][\w-]*)?)/gi

/** The people a GitHub text mentions; `@name` inside code is only text there. */
export const mentionsIn = (text: string): string[] =>
  [...new Set([...text.replace(/\\`/g, '`').replace(/```[\s\S]*?```|`[^`\n]*`/g, ' ').matchAll(MENTION)].map(m => m[1]!.toLowerCase()))].filter(n => n !== 'me')

/** The value after the flag at `at`: from the command itself, since the mask blanks quotes. */
const valueAt = (raw: string, at: number) => /^\s*-{1,2}[\w-]+(?:\s*=\s*|\s+)(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(raw.slice(at))?.slice(1).find(v => v !== undefined)

const flagsAt = (masked: string, flag: RegExp) => [...masked.matchAll(new RegExp(`(?<=\\s)(?:${flag.source})(?=[\\s=])`, 'g'))].map(m => m.index)

/** Text the shell fills in as it runs: what it will say can't be read beforehand. */
function hasUnknown(raw: string): boolean {
  const literal = raw
    .replace(/<<-?\s*(['"])(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|\)|$)/g, '$3')
    .replace(/<<-?\s*(\w+)([^\n]*)\n([\s\S]*?)\n\s*\1(?=\s|\)|$)/g, '$2 $3')
    .replace(/\\[\s\S]/g, '')
    .replace(/\$\(\s*cat\s*\)/g, '')
    .replace(/'[^']*'/g, '')

  return /\$[\w{(]|`/.test(literal)
}

/**
 * The one GitHub call in `command`, or undefined when there is any doubt:
 * two outward calls, another login or host, a number, name or body filled in
 * by the shell. Undefined means the call is treated as before: held.
 */
export function readGhCall(command: string): GhCall | undefined {
  const masked = maskText(command)
  if (/\b(GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|GH_HOST|GH_REPO)=|\bgh\s+(auth|repo\s+set-default)\b|--hostname\b/.test(masked)) return undefined
  const hits = bashHits(command).filter(h => h.idle === undefined)
  const loud = hits.filter(h => h.rule.level !== 'shared')
  const hit = loud[0]
  if (hit === undefined || loud.length !== 1) return undefined
  const m = /^gh\s+(issue|pr)\s+(\w+)(?:\s+(\S+))?/.exec(masked.slice(hit.index, hit.end))
  if (!m || !VERBS.has(m[2]!)) return undefined
  const noun = m[1] as GhCall['noun']
  const verb = m[2]!
  const raw = command.slice(hit.index, hit.end)
  const line = masked.slice(hit.index, hit.end)
  // Short flags run together (`-Rme/repo`, `-wR`) aren't read here, so they settle nothing.
  if (/\s-[a-zA-Z][^\s=]/.test(line)) return undefined
  if (hasUnknown(raw) || /\s(--fill(-first|-verbose)?|-f|--recover|--template|-T)(\s|=|$)/.test(line)) return undefined

  let repo: string | undefined
  let number: number | undefined
  if (verb !== 'create') {
    const url = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/(\d+)/.exec(m[3] ?? '')
    if (url) [repo, number] = [url[1], Number(url[2])]
    else if (/^\d+$/.test(m[3] ?? '')) number = Number(m[3])
    else return undefined
  }
  const [repoFlag] = flagsAt(line, /-R|--repo/)
  if (repoFlag !== undefined) {
    const parts = valueAt(raw, repoFlag)?.split('/') ?? []
    if (parts.length === 3 && parts[0] === 'github.com') parts.shift()
    if (parts.length !== 2 || !parts.every(p => /^[\w.-]+$/.test(p))) return undefined
    repo ??= parts.join('/')
  }

  const people = flagsAt(line, verb === 'create' ? /--(?:add-)?(?:assignee|reviewer)|-a|-r/ : /--(?:add-)?(?:assignee|reviewer)/)
  const named = people.flatMap(at => (valueAt(raw, at) ?? '?').split(',')).map(n => n.trim().replace(/^@/, '').toLowerCase())
  const [bodyFlag] = flagsAt(line, /-F|--body-file/)
  let bodyFile = bodyFlag === undefined ? undefined : valueAt(raw, bodyFlag)
  if (bodyFlag !== undefined && bodyFile === undefined) return undefined
  if (bodyFile === '-') {
    // The body comes in on standard input: readable only as a heredoc on the call itself.
    if (!raw.includes('<<')) return undefined
    bodyFile = undefined
  } else if (bodyFile !== undefined && command.split(bodyFile).length > 2) {
    // Written by this same command: what is on disk now isn't what will be sent, unless a heredoc shows it.
    const before = command.slice(0, hit.index)
    const isWritten = new RegExp(`cat\\s*>\\s*["']?${bodyFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?\\s*<<`).test(before)
    if (!isWritten || hasUnknown(before)) return undefined
    named.push(...mentionsIn(before))
    bodyFile = undefined
  }

  let cd: string | undefined
  if (repo === undefined) {
    const moves = [...masked.slice(0, hit.index).matchAll(/(?:^|[;&|({\n])\s*cd\s/g)]
    if (moves.length > 0) {
      const last = moves[moves.length - 1]!
      cd = /^\s*(?:"([^"]*)"|'([^']*)'|([^\s;&|]+))/.exec(command.slice(last.index + last[0].length))?.slice(1).find(v => v !== undefined)
      if (cd === undefined || /[$`*?]/.test(cd) || (moves.length > 1 && !/^[/~]/.test(cd))) return undefined
    }
    if (/\bpushd\b|\bpopd\b/.test(masked)) return undefined
  }

  return {
    noun,
    verb,
    ...(repo ? { repo } : {}),
    ...(number !== undefined ? { number } : {}),
    ...(cd ? { cd } : {}),
    named: [...new Set([...named.filter(n => n !== 'me' && n !== ''), ...mentionsIn(raw)])],
    ...(bodyFile ? { bodyFile } : {}),
    isShared: hits.some(h => h.rule.level === 'shared'),
  }
}

/** The one GitHub repo a working copy's remotes name; undefined with none, or with more than one to choose from. */
export function repoOfRemotes(remotes: string): string | undefined {
  const found = [...remotes.matchAll(/(?:github\.com[:/])([\w.-]+\/[\w.-]+?)(?:\.git)?\/?\s/g)].map(m => m[1]!)
  const lines = remotes.split('\n').filter(Boolean)

  return found.length === lines.length && new Set(found.map(r => r.toLowerCase())).size === 1 ? found[0] : undefined
}

const LOGINS = '{ totalCount nodes { login } }'
const OWNERS = ['CODEOWNERS', '.github/CODEOWNERS', 'docs/CODEOWNERS']

/** `gh api graphql` arguments: who watches and works on the repo, and who is on the issue or pull request. */
export function hearsArgv(repo: string, number?: number): string[] {
  const on = (type: string, more: string) => `... on ${type} { participants(first: 20) ${LOGINS} assignees(first: 20) ${LOGINS} ${more} }`
  const thread =
    number === undefined
      ? ''
      : `issueOrPullRequest(number: ${number}) { ${on('Issue', '')} ${on('PullRequest', 'reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login } ... on Team { slug } } } }')} }`
  const query = `query($owner: String!, $name: String!) { viewer { login } repository(owner: $owner, name: $name) { isPrivate isFork owner { login } watchers(first: 20) ${LOGINS} collaborators(first: 20) ${LOGINS} ${OWNERS.map((path, at) => `owners${at}: object(expression: "HEAD:${path}") { __typename }`).join(' ')} ${thread} } }`
  const [owner, name] = repo.split('/')

  return ['gh', 'api', 'graphql', '-f', `query=${query}`, '-f', `owner=${owner}`, '-f', `name=${name}`]
}

type People = { totalCount?: number; nodes?: ({ login?: string } | null)[] } | null
type Answer = {
  data?: {
    viewer?: { login?: string }
    repository?: {
      isPrivate?: boolean
      isFork?: boolean
      owner?: { login?: string }
      watchers?: People
      collaborators?: People
      owners0?: unknown
      owners1?: unknown
      owners2?: unknown
      issueOrPullRequest?: { participants?: People; assignees?: People; reviewRequests?: { nodes?: ({ requestedReviewer?: { login?: string; slug?: string } | null } | null)[] } } | null
    } | null
  }
  errors?: { type?: string; path?: string[] }[]
}

const some = (names: readonly string[]) => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`)

/**
 * How far the call really goes: `notifies` with who hears it, `shared` when
 * nobody is told but others could look, `own` when only the person is there.
 * Undefined where GitHub's answer doesn't settle it, or the repo isn't theirs.
 */
export function whoHears(call: GhCall, repo: string, answer: Answer): { level: ReachLevel; why: string } | undefined {
  const me = answer.data?.viewer?.login?.toLowerCase()
  const r = answer.data?.repository
  if (me === undefined || r === undefined) return undefined
  const isMissing = (field: string) => answer.errors?.some(e => e.type === 'NOT_FOUND' && e.path?.[e.path.length - 1] === field) ?? false
  if (r === null) return isMissing('repository') ? { level: 'own', why: `your GitHub login finds no ${repo}, so the call can only fail` } : undefined
  if (r.owner?.login?.toLowerCase() !== me) return undefined
  // In a fork, gh talks to the parent repo unless the command names another.
  if (r.isFork && call.repo === undefined) return undefined
  const thread = r.issueOrPullRequest
  const at = call.number === undefined ? repo : `${repo}#${call.number}`
  if (call.number !== undefined && !thread) return isMissing('issueOrPullRequest') ? { level: 'own', why: `there is no ${at}, so the call can only fail` } : undefined

  if (!r.watchers || typeof r.watchers.totalCount !== 'number') return undefined
  const lists = [r.watchers, thread?.participants, thread?.assignees]
  const others = new Set([
    ...lists.flatMap(l => l?.nodes ?? []).map(n => n?.login ?? '?'),
    ...(thread?.reviewRequests?.nodes ?? []).map(n => n?.requestedReviewer?.login ?? n?.requestedReviewer?.slug ?? '?'),
    ...call.named,
  ].map(n => n.toLowerCase()))
  others.delete(me)
  const unseen = lists.reduce((n, l) => n + Math.max(0, (l?.totalCount ?? 0) - (l?.nodes?.length ?? 0)), 0)
  const team = typeof r.collaborators?.totalCount === 'number' ? r.collaborators.totalCount - 1 : undefined
  // Opening a pull request asks its code owners for review.
  if (call.noun === 'pr' && (call.verb === 'create' || call.verb === 'ready') && team !== 0 && (r.owners0 || r.owners1 || r.owners2)) others.add('its code owners')
  if (others.size > 0 || unseen > 0) return { level: 'notifies', why: `GitHub tells ${some([...others, ...(unseen > 0 ? [`${unseen} more`] : [])])}` }

  if (r.isPrivate && team === 0 && !call.isShared) return { level: 'own', why: `only you are on ${at}: nobody is told` }

  return { level: 'shared', why: `nobody else watches ${repo}${call.number === undefined ? '' : ` or is on #${call.number}`}, so nobody is told${r.isPrivate ? '' : '; it is public'}` }
}
