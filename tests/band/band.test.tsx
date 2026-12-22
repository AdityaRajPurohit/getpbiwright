// The band row and the Details pane, on every surface. Run with: claude plugin test .
import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

const SUMMARY = {
  total: 4, open: 3, awaiting: 1, blocked: 1, missingEvidence: 0, doneWeek: 1, clientVisibleWeek: 1, chainOk: true,
  next: { tone: 'blocked', text: 'REQ-002 Refresh twice a day is blocked.', id: 'REQ-002', project: 'Sales', title: 'Refresh twice a day' },
  projects: ['Sales', 'Stock'],
}
const scroll = { offset: 0, bodyRows: 20 }
const BAND = {
  plugin: 'getpbiwright', component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll, view: {} },
} as const
const PANE = {
  plugin: 'getpbiwright', component: 'Pane', requestId: 'getpbiwright',
  props: { title: 'getPbiWright', isFocused: false, bodyColumns: 60, placement: 'dock', scroll, view: {} },
} as const
const SURFACES = ['terminal', 'desktop', 'vscode'] as const

// Stands in for the engine and the pbi CLI; returns the CLI calls and toasts it saw.
function engine(on: On, summary: object | null = SUMMARY) {
  const seen = { runs: [] as string[][], toasts: [] as string[], opened: [] as unknown[] }
  on('command.register', () => ({ value: { command: 'pbi-board' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('clock.now', () => ({ value: 0 as never }))
  on('session.usage', () => ({ value: undefined as never }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_ROOT: '/p' } as never }))
  on('process.run', (_, e) => {
    const args = (e as unknown as { argv: string[] }).argv.slice(2)
    seen.runs.push(args)
    const stdout = args[1] === 'summary' ? JSON.stringify(summary) : args[0] === 'mode' ? 'full' : ''
    return { value: { exitCode: args[1] === 'summary' && summary === null ? 1 : 0, stdout, stderr: '' } as never }
  })
  on('ui.open', (_, e) => { seen.opened.push(e); return { value: { isPlaced: true } } })
  on('ui.toast', (_, e) => { seen.toasts.push((e as { text: string }).text); return { value: undefined as never } })
  return seen
}
const begin = { cwd: '/', surface: 'desktop', isInteractive: true } as const

test('the row names the one thing that needs you, and opens Details', async ($, on) => {
  const seen = engine(on)
  await $.session.start(begin)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ type: 'Text', text: /Blocked: REQ-002 Refresh twice a day/ })).toBeDefined()
    await ui.press({ key: 'details' })
    await ui.press({ key: 'req' })
    await ui.unmount()
  }
  expect(seen.opened.length).toBe(6)
})

test('a narrow terminal keeps Save state, Board and Details', async ($, on) => {
  engine(on)
  await $.session.start(begin)
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 55 }, surface: 'terminal' })
  expect(await ui.find({ key: 'req' })).toBeUndefined()
  for (const key of ['save', 'board', 'details']) expect(await ui.find({ key })).toBeDefined()
  await ui.unmount()
})

test('a requirement typed in the pane goes through pbi req add', async ($, on) => {
  const seen = engine(on)
  await $.session.start(begin)
  for (const [n, surface] of SURFACES.entries()) {
    seen.runs.length = 0
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'add' })
    expect(seen.runs.some(r => r[1] === 'add')).toBe(false)
    await ui.input({ key: `ask-${n}`, text: 'Finance wants returns', kind: 'change' })
    await ui.select({ key: `project-${n}`, value: 'Stock' })
    await ui.input({ key: `title-${n}`, text: 'Show returns' })
    const add = seen.runs.find(r => r[1] === 'add')
    expect(add?.join('|')).toBe('req|add|--project|Stock|--title|Show returns|--kind|feature|--source|band|--|Finance wants returns')
    await ui.unmount()
  }
})

test('outside a workspace there is no row', async ($, on) => {
  engine(on, null)
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>engine</Text> })
  await $.session.start(begin)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})
