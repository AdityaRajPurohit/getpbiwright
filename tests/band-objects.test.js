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

test('headline: one thing, most urgent first, in plain words', async () => {
  const { headline } = await import('../hooks/band/objects.ts')
  const s = { open: 2, awaiting: 0, blocked: 0, clientVisibleWeek: 0, chainOk: true }
  assert.deepEqual(headline(s, 0), { text: 'Nothing needs you, 2 open', tone: 'quiet' })
  assert.equal(headline({ ...s, awaiting: 2 }, 0).text, '2 changed, need a new yes')
  assert.equal(headline({ ...s, awaiting: 1, next: { tone: 'waiting', id: 'REQ-001', title: 'Margin' } }, 0).text, 'Needs a new yes: REQ-001 Margin')
  assert.equal(headline({ ...s, next: { tone: 'check', id: 'REQ-001', title: 'Margin' } }, 0).text, 'Check: REQ-001 Margin')
  assert.equal(headline({ ...s, next: { tone: 'publish', id: 'REQ-001', title: 'Margin' } }, 0).text, 'Publish: REQ-001 Margin')
  assert.deepEqual(headline({ ...s, awaiting: 2 }, 1), { text: '1 model change to log', tone: 'warning' })
  assert.equal(headline({ ...s, blocked: 1 }, 3).tone, 'error', 'a CLI without `next` still works')
  assert.match(headline({ ...s, blocked: 1, chainOk: false }, 3).text, /Audit log broken/)
})

test('Save state asks for report and model changes only, with or without edited objects', async () => {
  const { saveStatePrompt } = await import('../hooks/band/objects.ts')
  for (const p of [saveStatePrompt([]), saveStatePrompt(['measure: Margin'])]) {
    assert.match(p, /Never log effort or time sheets/)
    assert.match(p, /--for REQ-x/)
    assert.doesNotMatch(p, /Log any change/)
  }
  assert.match(saveStatePrompt([]), /If not, log nothing/)
})
