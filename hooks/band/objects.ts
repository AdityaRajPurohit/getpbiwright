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

