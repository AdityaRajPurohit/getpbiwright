// Which model object a tool call changed, and what the band says. Pure functions, tested by tests/band-objects.test.js.
import type { Summary } from './types'

// A semantic-model file (PBIP TMDL) names the object it holds: tables/Sales.tmdl -> Sales.
// shortcut: file name only, not the measure or column inside it; read the edit's TMDL if that detail matters.
export const tmdlObject = (file: string) => {
  const f = file.replace(/\\/g, '/')
  if (!/\.tmdl$/i.test(f) && !/\.SemanticModel\//i.test(f)) return undefined
  return (f.split('/').pop() ?? f).replace(/\.tmdl$/i, '')
}

// Modeling MCP writes: mcp__<server>__measure_operations with operation Create, Update, Delete or Rename.
// shortcut: the first definition's name, or the kind alone; upgrade when the MCP names every object it changed.
const MODEL_TOOL = /powerbi-modeling.*__(measure|table|column|relationship|security_role|partition|calculation_group|user_hierarchy)_operations$/
const WRITE_OP = /^(create|update|delete|rename)/i
export function mcpObject(e: { readonly tool: string } & Record<string, unknown>): string | undefined {
  const kind = MODEL_TOOL.exec(e.tool)?.[1]
  // The MCP wraps its arguments in `request`: { request: { operation, definitions, renameDefinitions } }.
  const r = (typeof e.request === 'object' && e.request !== null ? e.request : e) as Record<string, unknown>
  if (kind === undefined || !WRITE_OP.test(String(r.operation ?? ''))) return undefined
  const first = (k: string) => (Array.isArray(r[k]) ? (r[k] as Record<string, unknown>[])[0] : undefined)
  const name = first('renameDefinitions')?.newName ?? first('definitions')?.name ?? first('references')?.name
  return typeof name === 'string' && name !== '' ? `${kind}: ${name}` : kind
}

// The project folder a workspace path sits in: .../projects/<P>/... -> P. Anything else gives undefined.
export const projectOf = (file: string) => {
  const m = /(?:^|\/)projects\/([^/]+)\//i.exec(file.replace(/\\/g, '/'))
  return m && m[1] !== '_template' ? m[1] : undefined
}

// The one thing the band says, most urgent first. `log` means pressing it leads to the edited objects.
export type Headline = { text: string; tone: 'error' | 'warning' | 'plain' | 'quiet' }
export function headline(s: Summary, unlogged: number): Headline {
  if (!s.chainOk) return { text: 'Audit log broken: open the board', tone: 'error' }
  const name = s.next?.title ? `${s.next.id} ${s.next.title}` : ''
  if (s.blocked > 0) return { text: name && s.next?.tone === 'blocked' ? `Blocked: ${name}` : `${s.blocked} blocked`, tone: 'error' }
  if (unlogged > 0) return { text: toLog(unlogged), tone: 'warning' }
  if (s.awaiting > 0) return { text: s.awaiting === 1 && name && s.next?.tone === 'waiting' ? `Needs a new yes: ${name}` : `${s.awaiting} changed, need a new yes`, tone: 'plain' }
  if (s.next?.tone === 'failed' && s.next.short) return { text: s.next.short, tone: 'warning' }
  if (s.next?.tone === 'check' && name) return { text: `Check: ${name}`, tone: 'plain' }
  if (s.next?.tone === 'publish' && name) return { text: `Publish${s.next.stage ? ` to ${s.next.stage}` : ''}: ${name}`, tone: 'plain' }
  if (s.next?.tone === 'finish' && name) return { text: `Published, mark as done: ${name}`, tone: 'plain' }
  if (s.next?.tone === 'release' && s.next.short) return { text: s.next.short, tone: 'plain' }
  if (s.next?.tone === 'evidence' && name) return { text: `Needs proof: ${name}`, tone: 'plain' }
  if (s.next?.tone === 'visible') return { text: `${s.next.count ?? s.clientVisibleWeek} done this week to tell the client about`, tone: 'plain' }
  if (s.next?.tone === 'start' && name) return { text: `Next to start: ${name}`, tone: 'quiet' }
  return { text: s.open > 0 ? `Nothing needs you, ${s.open} open` : 'Nothing needs you', tone: 'quiet' }
}
export const toLog = (n: number) => `${n} model ${n === 1 ? 'change' : 'changes'} to log`

// What each level does, in one line.
export const LEVELS = [
  ['lite', 'Lite: gives advice only'],
  ['full', 'Full: applies the lean rules (default)'],
  ['strict', 'Strict: search the KB and model before anything new'],
  ['off', 'Off: no rules'],
] as const

// How full the context window is, as a band colour: nothing below 70%, warning from 70%, error from 85%.
export const CONTEXT_WARN = 70
export const CONTEXT_URGENT = 85
export const contextTone = (percent: number | undefined) =>
  percent === undefined || percent < CONTEXT_WARN ? undefined : percent < CONTEXT_URGENT ? ('warning' as const) : ('error' as const)

// How close the session is to auto-compaction, as a whole percent: input tokens over the compaction threshold.
// Auto-compact off (no threshold) or no figures yet: the window's own percent, which may be undefined.
export function compactPercent(tokens: number | undefined, threshold: number | undefined, windowPercent: number | undefined) {
  if (tokens === undefined || threshold === undefined || threshold <= 0) return windowPercent
  return Math.min(100, Math.round((tokens / threshold) * 100))
}

// The line Claude is asked to end each reply with once the context is filling up.
export const contextWarning = (percent: number) =>
  `The context window is ${percent}% full. End your reply with this line, as written: ` +
  `"⚠ Context ${percent}% full: press Save state (or say 'save state'), then start a new session."`

// What belongs in the log, in one place for both cases below.
const WHAT_TO_LOG =
  'Log only changes to the report or the model. Use --for REQ-x when the change is part of a request; without it, it is listed as Additional Works. ' +
  'Never log effort or time sheets, notes, documents, helper scripts or folder tidying: put those in NOTES.md.'

// What the Save state button asks Claude to do: log what this session changed, save NOTES.md, point to a new session.
export function saveStatePrompt(objects: readonly string[]) {
  const edited = objects.length
    ? `Model objects edited this session and not yet logged: ${objects.join(', ')}. Log them with ` +
      `pbi req log "<what and why>" --for REQ-x --objects "<the objects>", one entry per change; add --client-visible no when only ` +
      `descriptions, annotations or "/// reason:" lines changed. ${WHAT_TO_LOG}`
    : `If this session changed the report or the model and that is not yet logged, log it with pbi req log "<what and why>" --for REQ-x --objects "...". If not, log nothing. ${WHAT_TO_LOG}`
  return [
    'Save state (getPbiWright).',
    `1. ${edited}`,
    '2. Rewrite projects/<P>/NOTES.md as /pbi-save does: ## State, ## Decisions, ## Open items, ## Next step. Keep the rest of the file.',
    '3. Reply in one line: what was saved, then "Saved. Start a new session and say resume."',
  ].join('\n')
}

