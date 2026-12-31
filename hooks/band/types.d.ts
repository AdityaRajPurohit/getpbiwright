export type Summary = {
  total: number
  open: number
  todo?: number
  check?: number
  additionalWeek?: number
  awaiting: number
  blocked: number
  missingEvidence: number
  doneWeek: number
  clientVisibleWeek: number
  chainOk: boolean
  // The one next thing, and the project folders. Absent from a CLI older than 0.4.0.
  next?: { tone: string; text: string; id?: string; project?: string; title?: string }
  projects?: string[]
}

export type Band = {
  // null: not in a getPbiWright workspace, so the band stays out of the way.
  summary: Summary | null
  level: string
  key: string
  started: string
  turns: number
  agentMs: number
  tokensTotal: number
  tokensOutput: number
  // Model objects edited this session (.tmdl files, modeling MCP writes).
  objects: string[]
  // Completed this week at session start, so the ledger row counts this session's own.
  doneAtStart: number
  visibleAtStart: number
  toasted: boolean
  model: string
  // Project folders (projects/<P>) of the files edited this session; one entry names the ledger row's project.
  projects: string[]
  // Percent of the way to auto-compaction after the last turn; null until known.
  ctxPct: number | null
  // Objects a Save state press asked Claude to log; cleared from `objects` when that turn ends.
  pendingSave: string[]
  // Goes up when a form in the Details pane was saved, so its fields start empty again.
  form: number
}

declare module 'claude-code' {
  interface PluginState {
    getpbiwright: { band: Band }
  }
}
