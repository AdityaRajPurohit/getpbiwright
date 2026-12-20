// The band's model-change matchers (hooks/band/objects.ts). Node 24 strips the TypeScript types.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mcpObject, tmdlObject } from '../hooks/band/objects.ts'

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
