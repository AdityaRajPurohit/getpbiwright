export type Summary = {
  total: number
  open: number
  awaiting: number
  blocked: number
  missingEvidence: number
  doneWeek: number
  clientVisibleWeek: number
  chainOk: boolean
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
}

declare module 'claude-code' {
  interface PluginState {
    getpbiwright: { band: Band }
  }
}
