// getPbiWright band: one quiet row above the prompt that names the one thing that needs the person, a
// Details pane with the rest, a session ledger row after every turn, and a toast when model objects are
// edited with nothing logged. It never blocks a tool call.
// All logic lives in the pbi CLI (tested with node --test); this module only calls it.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { compactPercent, contextTone, contextWarning, CONTEXT_WARN, headline, LEVELS, mcpObject, projectOf, saveStatePrompt, tmdlObject, toLog } from './objects'
import type { Band, Summary } from './types'

const PANE = 'getpbiwright'
const KINDS = [['feature', 'Something new'], ['improve', 'Improve something'], ['fix', 'Fix something wrong'], ['cleanup', 'Remove something']] as const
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
  projects: [],
  ctxPct: null,
  pendingSave: [],
  form: 0,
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
  return LEVELS.some(([id]) => id === l) ? l : 'full'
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

const showBoard = ($: EngineInterface) => openBoard($).catch(() => $.ui.toast('getPbiWright: could not open the board'))

async function saveState($: EngineInterface, objects: string[]) {
  try {
    await update($, band, x => ({ ...EMPTY, ...x, pendingSave: objects }))
    await $.prompt.submit({ text: saveStatePrompt(objects), consent: 'Pressed Save state in the getPbiWright band' })
  } catch {
    $.ui.toast('getPbiWright: could not start Save state; say "save state" instead')
  }
}

async function setLevel($: EngineInterface, l: string) {
  const r = await pbi($, ['mode', l]).catch(() => undefined)
  if (r?.exitCode === 0) await update($, band, x => ({ ...EMPTY, ...x, level: l }))
  else $.ui.toast('getPbiWright: could not change the level')
}

// What is typed in the Details pane. Kept out of the state, so typing never redraws the fields.
type Draft = { title: string; ask: string; project: string; kind: string; change: string; changeKind: string }
const blank = (): Draft => ({ title: '', ask: '', project: '', kind: 'feature', change: '', changeKind: 'improve' })

// Runs a write, then empties the form and refreshes the counts. The CLI's own message says what went wrong.
async function submitForm($: EngineInterface, args: string[], ok: string, also: Partial<Band> = {}) {
  const r = await pbi($, args).catch(() => undefined)
  if (r?.exitCode !== 0) {
    $.ui.toast(`Not saved: ${r?.stderr.trim().split('\n')[0] || 'the pbi command did not answer'}`)
    return false
  }
  const s = await summary($)
  await update($, band, x => ({ ...EMPTY, ...x, ...also, summary: s ?? x.summary, form: (x.form ?? 0) + 1 }))
  $.ui.toast(ok)
  return true
}

export const register: Register = on => {
  let boardCommand = 'pbi-board'
  let draft = blank()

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
      const project = projectOf(file)
      const after = await update($, band, x => ({
        ...EMPTY,
        ...x,
        objects: [...new Set([...x.objects, object])],
        projects: project === undefined ? x.projects : [...new Set([...x.projects, project])],
      }))
      if (!after.toasted) {
        await update($, band, x => ({ ...x, toasted: true }))
        $.ui.toast(`Model changed (${object}). When it is done, log it under Details in the band.`)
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
    // How close auto-compaction is, read once per turn (a local estimate) so drawing and prompts need no call.
    const est = await $.session.usage({ breakdown: 'summary' }).catch(() => undefined)
    const bd = est?.context.breakdown
    const ctxPct = compactPercent(est?.context.tokens, bd?.isAutoCompactEnabled ? bd.autoCompactThreshold : undefined, est?.context.percent) ?? null
    const b = await update($, band, x => ({
      ...EMPTY,
      ...x,
      ctxPct,
      // A Save state turn has ended: the objects it was asked to log leave the edited list.
      objects: x.pendingSave.length ? x.objects.filter(o => !x.pendingSave.includes(o)) : x.objects,
      pendingSave: [],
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
        project: b.projects.length === 1 ? b.projects[0] : '',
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

  // Once the context is filling up, ask Claude to end each reply with a line saying to save state.
  on('prompt.submit', async ($, e, next) => {
    // Work out the extra line first, so next(e) runs exactly once whatever fails.
    let line: string | undefined
    try {
      const b = await load($)
      if (b.summary !== null && !e.command && b.ctxPct !== null && b.ctxPct >= CONTEXT_WARN) line = contextWarning(b.ctxPct)
    } catch {
      line = undefined
    }
    return next(line ? { ...e, context: [...(e.context ?? []), line] } : e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const b = await load($)
    const s = b.summary
    if (e.props.hasSurvey || s === null) return next(e)
    // Other mods share this slot: draw theirs below ours. It rejects only when nothing answers beneath (tests).
    const below = await next(e).catch(() => undefined)
    const { Box, Text, Button } = $.ui.resolve(e)
    // Only the terminal counts in cells; the least important parts go first when it is narrow.
    const width = e.surface === 'terminal' ? e.props.bodyColumns : undefined
    const room = width ?? 200
    const head = headline(s, b.objects.length)
    const tone = contextTone(b.ctxPct ?? undefined)
    const colour = head.tone === 'error' || head.tone === 'warning' ? head.tone : undefined
    const details = (focus?: true) => $.ui.open({ id: PANE, title: 'getPbiWright', ...(focus ? { focus } : {}) })
    const mine = (
      <Box flexDirection="row" alignItems="center" gap={2} width={width}>
        <Text color={b.level === 'off' ? 'inactive' : 'suggestion'} bold>
          {room < 60 ? 'pbi' : b.level === 'full' ? 'getPbiWright' : `getPbiWright ${b.level}`}
        </Text>
        <Box flexGrow={1} flexShrink={1} gap={2}>
          <Text color={colour} dimColor={head.tone === 'quiet'} wrap="truncate-end">
            {head.text}
          </Text>
          {room >= 110 && b.objects.length > 0 && head.tone !== 'warning' && <Text color="warning">{toLog(b.objects.length)}</Text>}
        </Box>
        {tone && <Text color={tone}>{room < 90 ? `${b.ctxPct}% full` : `Context ${b.ctxPct}% full`}</Text>}
        {room >= 80 && <Button key="req" plain label="+ Requirement" onPress={() => details(true)} />}
        <Button key="save" plain onPress={() => saveState($, b.objects)}>
          <Text color={tone} bold={tone !== undefined}>Save state</Text>
        </Button>
        <Button key="board" plain label="Board" onPress={() => showBoard($)} />
        <Button key="details" plain label="Details" onPress={() => details()} />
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

  // Everything the row leaves out, and two small forms that write through the pbi CLI.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const b = await load($)
    const s = b.summary
    if (s === null) return next(e)
    const { Box, Text, Button, Input, Select, Progress } = $.ui.resolve(e)
    const usage = await $.session.usage().catch(() => undefined)
    const now = await $.clock.now()
    const projects = s.projects ?? []
    const fallback = b.projects.find(p => projects.includes(p)) ?? projects[0] ?? ''
    const project = () => draft.project || fallback
    const n = b.form
    const head = headline(s, b.objects.length)
    const cost = usage?.cost?.usd
    const facts = [
      `${s.open} open`,
      (s.todo ?? 0) > 0 && `${s.todo} to do`,
      (s.check ?? 0) > 0 && `${s.check} to check or publish`,
      s.awaiting > 0 && `${s.awaiting} need a new yes`,
      s.blocked > 0 && `${s.blocked} blocked`,
      s.missingEvidence > 0 && `${s.missingEvidence} without proof`,
      s.doneWeek > 0 && `${s.doneWeek} done this week`,
      (s.additionalWeek ?? 0) > 0 && `${s.additionalWeek} additional`,
    ].filter(Boolean)
    const session = [usage && elapsed(now - usage.startedAt), cost !== undefined && `${cost.toFixed(2)}`, `${b.turns} ${b.turns === 1 ? 'turn' : 'turns'}`].filter(Boolean)

    const addReq = async () => {
      const title = draft.title.trim()
      if (!title) return void $.ui.toast('Give the requirement a title first')
      const args = ['req', 'add', '--project', project(), '--title', title, '--kind', draft.kind, '--source', 'band', '--', draft.ask.trim() || title]
      if (await submitForm($, args, `Requirement saved in ${project()}`)) draft = { ...blank(), project: draft.project }
    }
    const logChange = async () => {
      const what = draft.change.trim()
      if (!what) return void $.ui.toast('Say what you changed first')
      const args = ['req', 'log', '--project', project(), '--kind', draft.changeKind, '--objects', b.objects.join(', '), '--', what]
      if (await submitForm($, args, 'Change logged', { objects: [], toasted: false })) draft = { ...blank(), project: draft.project }
    }
    const pickProject = projects.length > 1 && (
      <Select key={`project-${n}`} label="Project" value={project()} options={projects.map(value => ({ value }))} onSelect={v => { draft.project = v }} />
    )

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text bold color={head.tone === 'error' || head.tone === 'warning' ? head.tone : undefined}>{head.text}</Text>
          {s.next && s.next.tone !== 'clear' && <Text dimColor>{s.next.text}</Text>}
          <Text dimColor>{facts.join(' · ')}</Text>
        </Box>

        {b.objects.length > 0 && (
          <Box flexDirection="column">
            <Text bold>Log what changed in the model</Text>
            <Text dimColor>{b.objects.slice(0, 8).join(', ')}{b.objects.length > 8 ? ` and ${b.objects.length - 8} more` : ''}</Text>
            <Input key={`change-${n}`} label="What and why" placeholder="Margin now leaves out returns" submitLabel="log it" onInput={v => { draft.change = v }} onSubmit={v => { draft.change = v; return logChange() }} />
            <Select key={`changeKind-${n}`} label="Type" value={draft.changeKind} options={KINDS.map(([value, label]) => ({ value, label }))} onSelect={v => { draft.changeKind = v }} />
            <Button key="log" label="Log change" variant="primary" onPress={logChange} />
          </Box>
        )}

        {projects.length > 0 ? (
          <Box flexDirection="column">
            <Text bold>New requirement</Text>
            <Input key={`title-${n}`} autoFocus label="Title" placeholder="Show margin by region" submitLabel="save" onInput={v => { draft.title = v }} onSubmit={v => { draft.title = v; return addReq() }} />
            <Input key={`ask-${n}`} label="In their words" placeholder="Finance wants margin next to revenue" rows={3} submitLabel="save" onInput={v => { draft.ask = v }} onSubmit={v => { draft.ask = v; return addReq() }} />
            {pickProject}
            <Select key={`kind-${n}`} label="Type" value={draft.kind} options={KINDS.map(([value, label]) => ({ value, label }))} onSelect={v => { draft.kind = v }} />
            <Button key="add" label="Save requirement" variant="primary" onPress={addReq} />
          </Box>
        ) : (
          <Text dimColor>No project yet. Run pbi new "Sales report" to make one.</Text>
        )}

        <Box flexDirection="column">
          <Text bold>This session</Text>
          <Text dimColor>{session.join(' · ')}</Text>
          {b.ctxPct !== null && <Progress label="Context used" value={b.ctxPct} max={100} color={contextTone(b.ctxPct)} />}
          <Select key="level" label="Rules" value={b.level} options={LEVELS.map(([value, label]) => ({ value, label }))} onSelect={v => setLevel($, v)} />
        </Box>
        <Box gap={2}>
          <Button key="pane-board" label="Open board" onPress={() => showBoard($)} />
          <Button key="pane-save" label="Save state" onPress={() => saveState($, b.objects)} />
        </Box>
      </Box>
    )
  }).catch(($, e, next) => next(e))
}
