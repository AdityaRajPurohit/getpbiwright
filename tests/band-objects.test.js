// The band's model-change matchers (hooks/band/objects.ts). Node 24 strips the TypeScript types.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mcpObject, tmdlObject, projectOf, compactPercent, contextTone, contextWarning, saveStatePrompt } from '../hooks/band/objects.ts'

test('contextTone: nothing below 70%, warning from 70%, error from 85%', () => {
  assert.deepEqual([undefined, 0, 69, 70, 84, 85, 100].map(contextTone), [undefined, undefined, undefined, 'warning', 'warning', 'error', 'error'])
})

test('compactPercent measures against the auto-compact threshold, falling back to the window percent', () => {
  assert.equal(compactPercent(140_000, 200_000, 14), 70, 'a 1M window reads 14%, but compaction is 70% away')
  assert.equal(compactPercent(250_000, 200_000, 25), 100, 'capped at 100')
  assert.equal(compactPercent(50_000, undefined, 5), 5, 'auto-compact off: window percent')
  assert.equal(compactPercent(undefined, 200_000, undefined), undefined, 'no figures yet')
})

test('contextWarning names the percent and the Save state step', () => {
  assert.match(contextWarning(72), /72% full.*Save state.*new session/)
})

test('saveStatePrompt lists unlogged objects, the description-only flag, NOTES.md and the resume line', () => {
  const p = saveStatePrompt(['measure: Margin', 'Sales'])
  assert.match(p, /measure: Margin, Sales/)
  assert.match(p, /--client-visible no/)
  assert.match(p, /NOTES\.md/)
  assert.match(p, /say resume/)
  assert.doesNotMatch(saveStatePrompt([]), /edited this session and not yet logged/)
})

test('projectOf reads the project folder from a workspace path', () => {
  assert.equal(projectOf('E:\\ws\\projects\\Originator Performance\\model\\x.txt'), 'Originator Performance')
  assert.equal(projectOf('E:/ws/projects/_template/model/x.txt'), undefined)
  assert.equal(projectOf('E:/ws/kb/facts/a.md'), undefined)
})

const TABLE = 'mcp__plugin_getpbiwright_powerbi-modeling__table_operations'

test('MCP rename nested under request counts as a model change', () => {
  const e = { tool: TABLE, request: { operation: 'Rename', renameDefinitions: [{ currentName: 'financials', newName: 'financials_' }] } }
  assert.equal(mcpObject(e), 'table: financials_')
})

test('MCP create and delete name the first object', () => {
  const m = 'mcp__plugin_powerbi-authoring_powerbi-modeling-mcp__measure_operations'
  assert.equal(mcpObject({ tool: m, request: { operation: 'Create', definitions: [{ name: 'Margin' }] } }), 'measure: Margin')
  assert.equal(mcpObject({ tool: TABLE, request: { operation: 'Delete', references: [{ name: 'Old' }] } }), 'table: Old')
})

test('MCP reads and non-model tools are ignored', () => {
  assert.equal(mcpObject({ tool: TABLE, request: { operation: 'List' } }), undefined)
  assert.equal(mcpObject({ tool: TABLE, request: { operation: 'Get', references: [{ name: 'x' }] } }), undefined)
  assert.equal(mcpObject({ tool: 'mcp__other__table_operations', request: { operation: 'Create' } }), undefined)
})

test('MCP write with no name falls back to the kind', () => {
  assert.equal(mcpObject({ tool: TABLE, request: { operation: 'Update' } }), 'table')
})

test('TMDL paths give the file name; other files give nothing', () => {
  assert.equal(tmdlObject('D:\\p\\Sales.SemanticModel\\definition\\tables\\financials.tmdl'), 'financials')
  assert.equal(tmdlObject('D:/p/Sales.Report/definition/pages/x/visual.json'), undefined)
})
