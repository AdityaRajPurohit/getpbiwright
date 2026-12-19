// getPbiWright band: one quiet row above the prompt, a session ledger row after every turn, and
// a toast when model objects are edited with nothing logged. It never blocks a tool call.
// All logic lives in the pbi CLI (tested with node --test); this module only calls it.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Band, Summary } from './types'

const LEVELS = ['lite', 'full', 'strict', 'off']
const EMPTY: Band = {
  summary: null,
  level: 'full',
  key: '',
  started: '',
  turns: 0,
  agentMs: 0,
  tokensTotal: 0,
  tokensOutput: 0,
  objects: [],
  doneAtStart: 0,
  visibleAtStart: 0,
  toasted: false,
  model: '',
}
const band = atom({ plugin: 'getpbiwright', key: 'band' } as const, EMPTY)
// State kept by an older version of the band lacks newer fields.
const load = async ($: EngineInterface): Promise<Band> => ({ ...EMPTY, ...(await read($, band)) })

// Runs the plugin's own CLI in the session's folder.
async function pbi($: EngineInterface, args: string[]) {
  const env = await $.process.hookEnv()
  return $.process.run(['node', `${env.CLAUDE_PLUGIN_ROOT}/cli/pbi.js`, ...args], { env, timeoutMs: 20000 })
}

async function summary($: EngineInterface): Promise<Summary | null> {
  const r = await pbi($, ['req', 'summary', '--json']).catch(() => undefined)
  if (!r || r.exitCode !== 0) return null
  try {
    return JSON.parse(r.stdout) as Summary
  } catch {
    return null
  }
}

async function level($: EngineInterface): Promise<string> {
  const r = await pbi($, ['mode']).catch(() => undefined)
  const l = r?.exitCode === 0 ? r.stdout.trim() : ''
  return LEVELS.includes(l) ? l : 'full'
}

// A semantic-model file (PBIP TMDL) names the object it holds: tables/Sales.tmdl -> Sales.
// shortcut: file name only, not the measure or column inside it; read the edit's TMDL if that detail matters.
const tmdlObject = (file: string) => {
  const f = file.replace(/\\/g, '/')
  if (!/\.tmdl$/i.test(f) && !/\.SemanticModel\//i.test(f)) return undefined
  return (f.split('/').pop() ?? f).replace(/\.tmdl$/i, '')
}

// Modeling MCP writes: mcp__<server>__measure_operations with operation Create, Update, Delete or Rename.
// shortcut: the first definition's name, or the kind alone; upgrade when the MCP names every object it changed.
const MODEL_TOOL = /powerbi-modeling.*__(measure|table|column|relationship|security_role|partition|calculation_group|user_hierarchy)_operations$/
const WRITE_OP = /^(create|update|delete|rename)/i
function mcpObject(e: { readonly tool: string } & Record<string, unknown>): string | undefined {
  const kind = MODEL_TOOL.exec(e.tool)?.[1]
  // The MCP wraps its arguments in `request`: { request: { operation, definitions, renameDefinitions } }.
  const r = (typeof e.request === 'object' && e.request !== null ? e.request : e) as Record<string, unknown>
  if (kind === undefined || !WRITE_OP.test(String(r.operation ?? ''))) return undefined
  const first = (k: string) => (Array.isArray(r[k]) ? (r[k] as Record<string, unknown>[])[0] : undefined)
  const name = first('renameDefinitions')?.newName ?? first('definitions')?.name ?? first('references')?.name
  return typeof name === 'string' && name !== '' ? `${kind}: ${name}` : kind
}

// Local wall-clock time, as the person reads it on the board (toISOString would give UTC).
const localStamp = (ms: number) => {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
const minutes = (ms: number) => String(Math.round(ms / 60000))
const elapsed = (ms: number) => {
  const m = Math.round(ms / 60000)
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

async function start($: EngineInterface) {
  const s = await summary($)
  const usage = await $.session.usage().catch(() => undefined)
  const startedMs = usage?.startedAt ?? (await $.clock.now())
  const key = `${await $.session.id()}`
  const l = s ? await level($) : 'full'
  await update($, band, b => {
    const same = b.key === key
    return {
      ...EMPTY,
      ...(same ? b : {}),
      summary: s,
      level: l,
      key,
      started: localStamp(startedMs),
      doneAtStart: same ? b.doneAtStart : (s?.doneWeek ?? 0),
      visibleAtStart: same ? b.visibleAtStart : (s?.clientVisibleWeek ?? 0),
    }
  })
}

async function openBoard($: EngineInterface) {
  const r = await pbi($, ['board', '--open'])
  if (r.exitCode !== 0) throw new Error(r.stderr)
}

export const register: Register = on => {
  let boardCommand = 'pbi-board'

  on('session.start', async ($, e, next) => {
    await start($)
    const made = await $.command.register({ name: 'pbi-board', description: 'Open the getPbiWright delivery board' })
    boardCommand = made.command
    return next(e)
  }).catch(($, e, next) => next(e))

  // /clear and /resume carry on under another session id without session.start.
  on('command.run', { command: ['clear', 'resume', 'branch'] }, async ($, e, next) => {
    const result = await next(e)
    await start($).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))

  on('command.run', async ($, e, next) => {
    if (e.command !== boardCommand && e.command !== 'pbi-board') return next(e)
    const r = await pbi($, ['board', '--open'])
    return { text: r.exitCode === 0 ? r.stdout.trim() : r.stderr.trim() }
  }).catch(($, e, next) => next(e))

  // Warn, never block: the edit runs first, then the object is noted.
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError) return ran
    // After next(e) nothing may throw: the .catch below would run the tool a second time.
    try {
      const b = await load($)
      if (b.summary === null) return ran
      const ev = e as unknown as { readonly tool: string } & Record<string, unknown>
      const file = typeof ev.file_path === 'string' ? ev.file_path : ''
      const object = ev.tool === 'Edit' || ev.tool === 'Write' || ev.tool === 'MultiEdit' ? tmdlObject(file) : mcpObject(ev)
      if (object === undefined) return ran
      const after = await update($, band, x => ({ ...EMPTY, ...x, objects: [...new Set([...x.objects, object])] }))
      if (!after.toasted) {
        await update($, band, x => ({ ...x, toasted: true }))
        $.ui.toast(`Model changed (${object}). Log it: pbi req log "<what and why>" --objects "${object}"`)
      }
    } catch {
      // bookkeeping only; the tool already ran
    }
    return ran
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const used = e.usage
    const tokens = used ? used.input_tokens + used.output_tokens + used.cache_read_input_tokens + used.cache_creation_input_tokens : 0
    if (e.agentId !== undefined) {
      // A subagent's tokens count; its cost is already in the session cost.
      if (used) await update($, band, b => ({ ...EMPTY, ...b, tokensTotal: b.tokensTotal + tokens, tokensOutput: b.tokensOutput + used.output_tokens }))
      return next(e)
    }
    const b = await update($, band, x => ({
      ...EMPTY,
      ...x,
      turns: x.turns + 1,
      agentMs: x.agentMs + e.durationMs,
      tokensTotal: x.tokensTotal + tokens,
      tokensOutput: x.tokensOutput + (used?.output_tokens ?? 0),
      model: typeof used?.model === 'string' ? used.model : x.model,
    }))
    if (b.summary !== null) {
      const usage = await $.session.usage().catch(() => undefined)
      const now = await $.clock.now()
      const s = await summary($)
      const row = {
        key: b.key,
        started: b.started,
        project: '',
        name: '',
        wall_min: minutes(now - (usage?.startedAt ?? now)),
        agent_min: minutes(b.agentMs),
        turns: String(b.turns),
        cost_usd: usage?.cost ? usage.cost.usd.toFixed(2) : '',
        tokens_total: String(b.tokensTotal),
        tokens_output: String(b.tokensOutput),
        objects_touched: b.objects.join(', '),
        done: String(Math.max(0, (s?.doneWeek ?? 0) - b.doneAtStart)),
        client_visible: String(Math.max(0, (s?.clientVisibleWeek ?? 0) - b.visibleAtStart)),
        level: b.level,
        model: b.model,
      }
      const r = await pbi($, ['board', 'record', JSON.stringify(row)]).catch(() => undefined)
      if (!r || r.exitCode !== 0) $.ui.status('getPbiWright: could not write the session ledger')
      await update($, band, x => ({ ...x, summary: s ?? x.summary }))
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const b = await load($)
    const s = b.summary
    if (e.props.hasSurvey || s === null) return next(e)
    // Other mods share this slot: draw theirs below ours. It rejects only when nothing answers beneath (tests).
    const below = await next(e).catch(() => undefined)
    const usage = await $.session.usage().catch(() => undefined)
    const cost = usage?.cost?.usd
    const now = await $.clock.now()

    const setLevel = async () => {
      const l = LEVELS[(LEVELS.indexOf(b.level) + 1) % LEVELS.length] ?? 'full'
      const r = await pbi($, ['mode', l]).catch(() => undefined)
      if (r?.exitCode === 0) await update($, band, x => ({ ...x, level: l }))
      else $.ui.toast('getPbiWright: could not change the level')
    }
    const board = () => openBoard($).catch(() => $.ui.toast('getPbiWright: could not open the board'))
    const log = async () => {
      const objects = b.objects.join(', ')
      const text = `pbi req log "<what and why>" --kind fix${objects ? ` --objects "${objects}"` : ''}`
      const done = await $.ui.copy({ text, surface: e.surface })
      $.ui.toast(done.isCopied ? 'Command copied: paste it, then fill in the title' : `Copy failed: ${done.reason}`)
    }

    const { Box, Text, Button } = $.ui.resolve(e)
    const width = e.surface === 'terminal' ? e.props.bodyColumns : undefined
    const unlogged = b.objects.length
    const mine = (
      <Box flexDirection="row" alignItems="center" gap={2} width={width}>
        <Button key="level" plain onPress={setLevel}>
          <Text color={b.level === 'off' ? 'inactive' : 'suggestion'}>●</Text> pbi {b.level}
        </Button>
        <Text dimColor={s.open === 0}>{s.open} open</Text>
        {s.awaiting > 0 && <Text>{s.awaiting} awaiting</Text>}
        {s.blocked > 0 && <Text color="error">{s.blocked} blocked</Text>}
        {s.doneWeek > 0 && (
          <Text dimColor>
            {s.doneWeek} done
            {s.clientVisibleWeek > 0 ? ` (${s.clientVisibleWeek} visible)` : ''}
          </Text>
        )}
        {unlogged > 0 && <Text color="warning">{unlogged} edited</Text>}
        <Text color={s.chainOk ? undefined : 'error'} dimColor={s.chainOk}>
          {s.chainOk ? 'chain ok' : 'chain broken'}
        </Text>
        {usage && <Text dimColor>{elapsed(now - usage.startedAt)}</Text>}
        {cost !== undefined && <Text dimColor>${cost.toFixed(2)}</Text>}
        <Box flexGrow={1} />
        <Button key="log" plain label="Log change" onPress={log} />
        <Button key="board" plain label="Board" onPress={board} />
      </Box>
    )
    return below ? (
      <Box flexDirection="column">
        {mine}
        {below}
      </Box>
    ) : (
      mine
    )
  }).catch(($, e, next) => next(e))
}
