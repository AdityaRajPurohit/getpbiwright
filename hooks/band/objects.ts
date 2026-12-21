// Which model object a tool call changed. Pure functions, tested by tests/band-objects.test.js.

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

// What the Save state button asks Claude to do: log what this session changed, save NOTES.md, point to a new session.
export function saveStatePrompt(objects: readonly string[]) {
  const edited = objects.length
    ? `Model objects edited this session and not yet logged: ${objects.join(', ')}. Log them with ` +
      `pbi req log "<what and why>" --objects "<the objects>", one entry per change; add --client-visible no when only ` +
      `descriptions, annotations or "/// reason:" lines changed.`
    : 'Log any change this session made that is not yet logged, with pbi req log "<what and why>" --objects "...".'
  return [
    'Save state (getPbiWright).',
    `1. ${edited}`,
    '2. Rewrite projects/<P>/NOTES.md as /pbi-save does: ## State, ## Decisions, ## Open items, ## Next step. Keep the rest of the file.',
    '3. Reply in one line: what was saved, then "Saved. Start a new session and say resume."',
  ].join('\n')
}

