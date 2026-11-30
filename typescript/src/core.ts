
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Station } from '@voxgig/station'

import { serialise, render, type Envelope } from './envelope.js'
import { parseSelector, fieldsOf, SelectorError } from './selector.js'
import { evaluate } from './evaluate.js'
import { sortNotes, type Note } from './note.js'
import { Calls, type Call } from './calls.js'
import { exitFor, LikenessError } from './errors.js'
import { ADAPTERS, type Adapter, type Check } from './adapters.js'
import { supports, termOf } from './caps.js'
import { parseArgv, commandDef, commandWords, helpText, helpRows, type Parsed } from './args.js'
import { vaultEntry, vaultChain, secrets, type VaultEntry, type VaultFlags } from './vault.js'
import { add, list as sourcesList, remove, rename, type Reply } from './sources.js'
import { mcpFlags, serveMcp, type Live } from './mcp.js'
import type { Fs } from './config.js'

import { profileOf, openStation, withChain, connectionsOf, type Connection } from './station.js'

export { profileOf, openStation, withChain, connectionsOf, type Connection }

export const VERSION = '0.1.0'
export const PORT = 'ts'

export type Ctx = {
  argv: string[]
  env?: Record<string, string>
  clock: string
  seed?: number
  /* station.json in station's own grammar, and each instance's account from
   * likeness.json beside it. The connections are station's declared
   * instances, so the two cannot disagree. */
  station?: unknown
  accounts?: Record<string, string>
  /* Seed maps for the SDKs' offline test mode, by instance. Present in every
   * test and absent in production. */
  fixture?: Record<string, unknown>
  path?: { path: string, port: string, version: string }[]
  /* A path under home is shown from `~`; a relative vault path is read from
   * dir, where station.json is. The `sources` group rewrites the file at
   * config, and likeness.json beside it. */
  home?: string
  dir?: string
  config?: string
  stdin?: () => Promise<string>
  /* Stdin is a terminal, so what the environment lacks may be asked for. */
  tty?: boolean
  prompt?: (label: string) => Promise<string | undefined>
  // The fingerprint of the certificate an https base presents.
  presented?: (base: string) => Promise<string>
  // The file operations a `sources` write goes through.
  fs?: Fs
  /* For `mcp`: stdin's lines as they arrive, stdout and stderr as they are
   * written, and how long an --http server serves. Absent, stdin is read
   * whole, what is written is returned, and an --http server stops at once. */
  lines?: () => AsyncIterable<string>
  write?: (text: string) => void
  note?: (text: string) => void
  held?: (live: Live) => Promise<void>
}

type Session = {
  station: Station
  conns: Connection[]
  calls: Calls
  handle: (c: Connection) => unknown
}

export type Result = {
  exit: number
  stdout: string
  stderr: string
  calls: Call[]
}

type Flags = VaultFlags & {
  json: boolean
  raw: boolean
  limit?: number
  sort?: string
  strict: boolean
  deterministic: boolean
  instance: string[]
  source: string[]
}

function flagsOf (parsed: Parsed): Flags {
  const f = parsed.flags
  return {
    json: true === f.json,
    raw: true === f.raw,
    strict: true === f.strict,
    deterministic: true === f.deterministic,
    limit: f.limit as number | undefined,
    sort: f.sort as string | undefined,
    instance: (f.instance ?? []) as string[],
    source: (f.source ?? []) as string[],
    passphraseEnv: f['passphrase-env'] as string | undefined,
    newPassphraseEnv: f['new-passphrase-env'] as string | undefined,
    vaultKey: f['vault-key'] as string | undefined,
    reveal: true === f.reveal,
    write: true === f.write,
  }
}

function envelope (
  cmd: string[], code: string, data: unknown, meta: Partial<Envelope['meta']>,
  error?: Envelope['error'],
): Envelope {
  const env: Envelope = {
    ok: undefined === error,
    code,
    cmd: cmd.flatMap(c => c.split(' ')),
    data,
    meta: {
      count: meta.count ?? 0,
      truncated: meta.truncated ?? false,
      sources: meta.sources ?? [],
      incomplete: meta.incomplete ?? [],
      calls: meta.calls ?? 0,
      elapsed_ms: meta.elapsed_ms ?? 0,
    },
    port: PORT,
    version: VERSION,
  }
  if (undefined !== error) env.error = error
  return env
}

function fails (env: Envelope, message: string, remedy: string): Envelope {
  env.error = { message, remedy }
  env.ok = false
  return env
}

function selected (all: Connection[], flags: Flags): Connection[] {
  const unknownInstance = flags.instance.filter(
    i => !all.some(c => c.instance === i))
  if (0 < unknownInstance.length) {
    throw new LikenessError('no-such-source',
      'no connection named ' + unknownInstance.sort().map(q).join(', '),
      'run `likeness doctor` to see the configured connections')
  }
  const unknownSource = flags.source.filter(
    src => !all.some(c => c.source === src))
  if (0 < unknownSource.length) {
    throw new LikenessError('no-such-source',
      'no connection uses source ' + unknownSource.sort().map(q).join(', '),
      'run `likeness doctor` to see the configured connections')
  }

  let conns = all
  if (0 < flags.instance.length) conns = conns.filter(c => flags.instance.includes(c.instance))
  if (0 < flags.source.length) conns = conns.filter(c => flags.source.includes(c.source))
  return conns
}

function q (s: string): string { return '"' + s + '"' }

// A command only some ports serve is refused by the rest, naming those ports.
function unserved (name: string, ports: string[]): LikenessError {
  const bins = ports.map(p => 'likeness-' + p)
  return new LikenessError('unsupported-capability',
    '`' + name + '` is served by ' + bins.join(', ') + ' alone',
    'run it with ' + bins.join(' or '))
}

function adapterFor (c: Connection): Adapter | undefined {
  return ADAPTERS[c.source]
}

// Decided from the capability data alone, before any call (SPEC 12.3).
function listable (c: Connection): boolean {
  return undefined !== adapterFor(c)?.listNotes && supports(c.source, 'note', 'list')
}

function cannotList (conns: Connection[]): LikenessError {
  const sources = [...new Set(conns.map(c => c.source))].sort()
  const detail: Record<string, string> = { entity: 'note', op: 'list' }
  if (1 === sources.length) detail.source = sources[0]
  if (1 === conns.length) detail.instance = conns[0].instance
  const ref = 1 === conns.length
    ? conns[0].instance + ':<' + termOf(conns[0].source, 'note') + ' id>'
    : '<instance>:<id>'
  return new LikenessError('unsupported-capability', sources.join(', ') + ' cannot list notes',
    conns.every(c => supports(c.source, 'note', 'get'))
      ? 'get one by its ref instead: `likeness get ' + ref + '`'
      : 'narrow to a source that can list notes with --source',
    detail)
}

/* Fetch from every selected connection, carrying a failure the whole length of
 * the pipeline rather than dropping it. Silently dropping a source gives a
 * confident, smaller, wrong answer, which is much worse than a partial one
 * that says so.
 */
async function gather (session: Session, conns: Connection[], withRaw: boolean, strict: boolean):
Promise<{ notes: Note[], ok: string[], failed: string[], short: string[] }> {
  const notes: Note[] = []
  const ok: string[] = []
  const failed: string[] = []
  const short: string[] = []
  for (const c of conns) {
    const adapter = adapterFor(c)
    if (undefined === adapter) {
      // A source with no adapter is refused BEFORE the network, not sent
      // through whichever adapter happened to be imported.
      throw new LikenessError('unsupported-capability',
        'no adapter for source "' + c.source + '" (connection "' + c.instance + '")',
        'drop that connection, or narrow to one that is supported with --source')
    }
    // Asked nothing, and counted as a connection that did not answer.
    if (!listable(c) || undefined === adapter.listNotes) {
      failed.push(c.instance)
      if (strict) break
      continue
    }
    try {
      const got = await adapter.listNotes(session.handle(c), c, withRaw)
      notes.push(...got.notes)
      ok.push(c.instance)
      if (got.more) short.push(c.instance)
    }
    catch (err) {
      // A guard's refusal stops the command: it is never an unavailable source.
      if (err instanceof LikenessError && 4 === exitFor(err.code)) throw err
      failed.push(c.instance)
      // `--strict` HALTS. `fanout-halted` means the fan-out stopped after a
      // member failed; continuing through every remaining connection and only
      // then choosing that code made the name a lie and spent requests the
      // caller had asked not to spend.
      if (strict) break
    }
  }
  return { notes, ok: ok.sort(), failed: failed.sort(), short: short.sort() }
}

const UNIVERSAL = ['lid', 'id', 'title', 'url', 'created', 'updated', 'source', 'instance']

function supplies (c: Connection): Set<string> {
  return new Set([...UNIVERSAL, ...(adapterFor(c)?.SUPPLIES ?? [])])
}

function unanswerable (conns: Connection[], fields: string[]): string[] {
  if (0 === conns.length) return []
  const sets = conns.map(supplies)
  return fields.filter(f => !sets.every(s => s.has(f))).sort()
}


async function cmdList (ctx: Ctx, flags: Flags, rest: string[], session: Session): Promise<Envelope> {
  const conns = selected(session.conns, flags)
  const clockMs = Date.parse(ctx.clock)

  let filter = null
  const selector = rest.join(' ')
  if ('' !== selector) filter = parseSelector(selector)

  const unlisted = conns.filter(c => undefined !== adapterFor(c) && !listable(c))
  if (0 < conns.length && unlisted.length === conns.length) throw cannotList(unlisted)

  if (null !== filter) {
    const unsupported = unanswerable(conns.filter(c => !unlisted.includes(c)), fieldsOf(filter))
    if (0 < unsupported.length) {
      throw new LikenessError('unsupported-capability',
        'no source can answer a question about ' + unsupported.join(', '),
        'drop that term, or narrow to a source that supplies it with --source')
    }
  }

  const got = await gather(session, conns, flags.raw, flags.strict)
  let notes = got.notes
  if (null !== filter) notes = notes.filter(n => evaluate(filter, n, clockMs))
  notes = sortNotes(notes, flags.sort)

  let truncated = false
  if (undefined !== flags.limit && notes.length > flags.limit) {
    notes = notes.slice(0, flags.limit)
    truncated = true
  }

  // A source that filled its page may have more. Marked truncated and NAMED in
  // `meta.incomplete`, because a silently short list makes every selector
  // result computed from it wrong with nothing to say so.
  if (0 < got.short.length) truncated = true

  const incomplete = [...got.failed, ...got.short].sort()

  const noneAnswered = 0 < got.failed.length && 0 === got.ok.length

  const code =
    0 < got.failed.length && flags.strict ? 'fanout-halted' :
    noneAnswered ? 'source-unavailable' :
    0 < incomplete.length ? 'partial' :
    // EXIT 1 IS NOT AN ERROR - it is the answer "none", and it has its own code
    // so that a script can tell "nothing matched" from "the query was wrong"
    // without reading English. A `list` that matched nothing returned an
    // answer, so `ok` stays true; only the exit status differs.
    0 === notes.length ? 'no-match' :
    'ok'

  const env = envelope(['list'], code, notes, {
    count: notes.length, truncated, sources: got.ok, incomplete, calls: session.calls.count(),
  })
  if ('fanout-halted' === code) {
    return fails(env,
      got.failed.join(', ') + ' did not answer and --strict was given',
      'drop --strict to accept a partial answer, or fix the named connection')
  }
  if ('source-unavailable' === code) {
    // `data` IS NULL, not `[]`. The registry does not mark this code as one
    // permitted to carry results, and the distinction is the honest one: `[]`
    // means the sources were asked and held nothing, null means they could not
    // be asked at all.
    env.data = null
    return fails(env,
      'no source answered: ' + got.failed.join(', '),
      'run `likeness doctor` to see which connection is failing and why')
  }
  return env
}

async function cmdGet (flags: Flags, rest: string[], session: Session): Promise<Envelope> {
  const out: Note[] = []
  for (const ref of rest) {
    const idx = ref.indexOf(':')
    if (idx < 1) {
      throw new LikenessError('invalid-ref', 'not a ref: ' + ref,
        'a ref is <instance>:<id>, a lid, #n or @alias')
    }
    const instance = ref.slice(0, idx)
    const id = ref.slice(idx + 1)
    if ('' === id) {
      throw new LikenessError('invalid-ref', 'not a ref: ' + ref + ' (no id after the colon)',
        'a ref is <instance>:<id>, a lid, #n or @alias')
    }
    // A dot segment substituted into a route would name another resource.
    if ('.' === id || '..' === id) {
      throw new LikenessError('invalid-ref', 'not a ref: ' + ref + ' (an id is never . or ..)',
        'a ref is <instance>:<id>, a lid, #n or @alias')
    }
    const c = session.conns.find(x => x.instance === instance)
    if (undefined === c) {
      throw new LikenessError('no-such-source', 'no connection named "' + instance + '"',
        'run `likeness doctor` to see the configured connections')
    }
    const adapter = adapterFor(c)
    if (undefined === adapter) {
      throw new LikenessError('unsupported-capability',
        'no adapter for source "' + c.source + '" (connection "' + c.instance + '")',
        'this source arrives in a later stage')
    }
    if (undefined === adapter.loadNote || !supports(c.source, 'note', 'get')) {
      throw new LikenessError('unsupported-capability', c.source + ' cannot get a note',
        'run `likeness doctor` to see what each connection offers',
        { source: c.source, instance: c.instance, entity: 'note', op: 'get' })
    }
    const note = await adapter.loadNote(session.handle(c), c, id, flags.raw)
    if (null === note) {
      throw new LikenessError('not-found', ref + ' does not exist',
        'check the ref, or run `likeness list` to see what is there')
    }
    out.push(note)
  }
  return envelope(['get'], 'ok', out, {
    count: out.length, sources: [...new Set(out.map(n => n.instance))].sort(), calls: session.calls.count(),
  })
}

async function cmdDoctor (name: string, flags: Flags, session: Session): Promise<Envelope> {
  const conns = selected(session.conns, flags)
  const rows: Record<string, unknown>[] = []
  const failures: string[] = []
  let bad = 0
  for (const c of conns) {
    const adapter = adapterFor(c)
    if (undefined === adapter) {
      // `doctor` REPORTS rather than refuses: naming the unsupported source is
      // exactly the diagnosis the command exists to give.
      rows.push({
        instance: c.instance, source: c.source, check: 'FAIL',
        detail: 'no adapter for this source yet', code: 'unsupported-capability',
      })
      failures.push('unsupported-capability')
      bad++
      continue
    }
    let r: Check
    try {
      r = await adapter.check(session.handle(c))
    }
    catch {
      r = { ok: false, code: 'source-unavailable', detail: 'station could not connect this instance' }
    }
    const row: Record<string, unknown> = {
      instance: c.instance, source: c.source, check: r.ok ? 'ok' : 'FAIL', detail: r.detail,
    }
    if (!r.ok) { row.code = r.code as string; failures.push(r.code as string); bad++ }
    if (undefined !== r.remedy) row.remedy = r.remedy
    rows.push(row)
  }
  const codes = [...new Set(failures)].sort((a, b) => {
    const d = exitFor(b) - exitFor(a)
    return 0 !== d ? d : (a < b ? -1 : a > b ? 1 : 0)
  })
  const code = 0 === bad ? 'ok' : codes[0]
  const env = envelope([name], code, rows, {
    count: rows.length, sources: conns.map(c => c.instance).sort(), calls: session.calls.count(),
  })
  if (0 < bad) {
    return fails(env,
      bad + (1 === bad ? ' connection needs' : ' connections need') + ' attention',
      'start the application, check the token, and re-run `likeness ' + name + '`')
  }
  return env
}

function cmdVersion (): Envelope {
  return envelope(['version'], 'ok', { port: PORT, version: VERSION }, { count: 1 })
}

function cmdWhich (ctx: Ctx): Envelope {
  // Injected rather than probed: `which` is a corpus entry like everything
  // else, and a command that read the real PATH could not be one. The argv
  // shell does the probing; see cli.ts. An absent list means the caller
  // supplied none, which is the empty answer, NOT a placeholder row claiming
  // to be the only installation.
  const rows = ctx.path ?? []
  const code = 0 === rows.length ? 'no-match' : 'ok'
  return envelope(['which'], code, rows, { count: rows.length })
}

// Help text is rendered from the command table at build time; JSON gets the rows.
function cmdHelp (args: string[]): { env: Envelope, text: string } {
  const name = args.join(' ')
  const text = helpText(name)
  if (undefined === text) {
    throw new LikenessError('invalid-argument', 'no such command: ' + name,
      'run `likeness help` for the command list')
  }
  const rows = helpRows().filter(r =>
    '' === name || r.command === name || r.command.startsWith(name + ' '))
  return { env: envelope(['help'], 'ok', rows, { count: rows.length }), text }
}

function entryOf (ctx: Ctx, flags: Flags): VaultEntry {
  const home = ctx.home ?? homedir()
  return vaultEntry(ctx.station, {
    profile: profileOf(ctx.env),
    home,
    dir: ctx.dir ?? join(home, '.config', 'likeness'),
    key: flags.vaultKey,
  })
}

function replied (name: string, got: Reply): { env: Envelope, text?: string } {
  return { env: envelope([name], got.empty ? 'no-match' : 'ok', got.data, { count: got.count }), text: got.text }
}

// Every `sources` action but `test`, which runs as doctor does.
async function cmdSources (ctx: Ctx, parsed: Parsed, flags: Flags, watch: (s: Station) => void):
Promise<{ env: Envelope, text?: string }> {
  const name = parsed.command
  if ('sources list' === name) return replied(name, sourcesList(openConfigured(ctx), ctx.accounts ?? {}))
  if ('sources add' === name) return replied(name, await add(ctx, parsed.flags, flags, watch))
  if ('sources remove' === name) return replied(name, remove(ctx, parsed.args[0]))
  if ('sources rename' === name) return replied(name, rename(ctx, parsed.args[0], parsed.args[1]))
  throw new Error('no such sources action: ' + name)
}

async function cmdSecrets (ctx: Ctx, name: string, flags: Flags, args: string[]): Promise<{ env: Envelope, text: string }> {
  const got = await secrets(name.slice('secrets '.length), args, entryOf(ctx, flags), ctx, flags)
  const env = envelope([name], got.empty ? 'no-match' : 'ok', got.data, { count: got.count })
  return { env, text: got.text }
}


export async function run (ctx: Ctx): Promise<Result> {
  const started = Date.now()

  // The grammar decides first: a refused argument runs nothing at all.
  let parsed: Parsed
  try {
    parsed = parseArgv(ctx.argv)
  }
  catch (err) {
    return finish(ctx, commandWords(ctx.argv).join(' '), err, new Calls(null), started,
      { json: ctx.argv.includes('--json'), deterministic: ctx.argv.includes('--deterministic') })
  }

  const name = parsed.command
  const flags = flagsOf(parsed)
  let calls = new Calls(null)

  const render = (env: Envelope, text?: string): Result => {
    // Measured here, once, around the whole command. Zeroed under
    // --deterministic so the declared exception cannot defeat the byte diff.
    env.meta.elapsed_ms = flags.deterministic ? 0 : Date.now() - started
    return {
      exit: exitFor(env.code),
      stdout: flags.json ? serialise(env) : (text ?? human(env)),
      stderr: flags.json ? '' : narrate(env),
      calls: calls.all(),
    }
  }

  try {
    const def = commandDef(name)
    if (!def?.ready) {
      throw new LikenessError('unsupported-capability',
        '`' + name + '` is not implemented yet - ' + def?.short,
        'it arrives in a later stage; run `likeness help` for what works now')
    }
    if (undefined !== def.ports && !def.ports.includes(PORT)) throw unserved(name, def.ports)
    if ('help' === name) {
      const { env, text } = cmdHelp(parsed.args)
      return render(env, text)
    }
    if ('version' === name) return render(cmdVersion())
    if ('which' === name) return render(cmdWhich(ctx))
    if (name.startsWith('secrets ')) {
      const { env, text } = await cmdSecrets(ctx, name, flags, parsed.args)
      return render(env, text)
    }
    if (name.startsWith('sources ') && 'sources test' !== name) {
      const { env, text } = await cmdSources(ctx, parsed, flags, (s) => { calls = new Calls(s) })
      return render(env, text)
    }

    const serving = 'mcp' === name ? mcpFlags(parsed.flags) : undefined
    const session = await openSession(ctx, flags)
    calls = session.calls
    if (undefined !== serving) {
      const conns = selected(session.conns, flags)
      for (const c of conns) {
        if (undefined === adapterFor(c)) {
          throw new LikenessError('unsupported-capability',
            'no adapter for source "' + c.source + '" (connection "' + c.instance + '")',
            'narrow to the connections likeness supports with --source or --instance')
        }
      }
      const got = await serveMcp(session.station, () => { for (const c of conns) session.handle(c) }, serving, ctx)
      return { exit: 0, stdout: got.stdout, stderr: got.stderr, calls: calls.all() }
    }
    if ('list' === name) return render(await cmdList(ctx, flags, parsed.args, session))
    if ('get' === name) return render(await cmdGet(flags, parsed.args, session))
    if ('doctor' === name) return render(await cmdDoctor(name, flags, session))
    if ('sources test' === name) {
      return render(await cmdDoctor(name, { ...flags, instance: [...flags.instance, ...parsed.args] }, session))
    }
    throw new Error('declared ready and not dispatched: ' + name)
  }
  catch (err) {
    return render(errorEnvelope(name, err, calls))
  }
}

const STATION_REMEDY = 'fix station.json; station validates it against its own shape'

// Any refusal of station's own as it opens on the configuration is the
// project's, whatever its code: no source has been asked anything yet.
function openConfigured (ctx: Ctx): Station {
  try {
    return openStation(withChain(ctx.station, []), ctx.env)
  }
  catch (err) {
    const code = (err as { code?: unknown })?.code
    if ('string' === typeof code && code.startsWith('station_')) {
      throw new LikenessError('invalid-project', String((err as Error).message), STATION_REMEDY)
    }
    throw err
  }
}

// One station per run: every client is connected through it lazily, and the
// calls a command made are the requests it observed. A live run with a
// connection to make opens it on the vault.
async function openSession (ctx: Ctx, flags: Flags): Promise<Session> {
  const entry = entryOf(ctx, flags)
  let station = openConfigured(ctx)
  const conns = connectionsOf(station, ctx.accounts ?? {}, profileOf(ctx.env))
  const configs = configured(station, conns)
  if (undefined === ctx.fixture && 0 < conns.length) {
    const chain = await vaultChain(ctx, entry, flags)
    try {
      station = openStation(withChain(ctx.station, chain), ctx.env)
    }
    catch {
      throw new LikenessError('secret-backend-unavailable', 'station could not open the vault as its secret store',
        'this port\'s station must read minivault stores; see "Secrets" in the README')
    }
  }
  const handles = new Map<string, unknown>()
  return {
    station,
    conns,
    calls: new Calls(station),
    handle: (c: Connection): unknown => {
      if (!handles.has(c.instance)) {
        handles.set(c.instance, (adapterFor(c) as Adapter).connect(
          station, c, configs.get(c.instance), ctx.fixture?.[c.instance]))
      }
      return handles.get(c.instance)
    },
  }
}

// Each connection's block from station.json, read by its own adapter. A block
// the adapter cannot use refuses the command before any call or prompt.
function configured (station: Station, conns: Connection[]): Map<string, unknown> {
  const blocks = new Map(station.instances().map(i => [i.name, i.block as Record<string, unknown>]))
  const out = new Map<string, unknown>()
  for (const c of conns) {
    const configure = adapterFor(c)?.configure
    if (undefined !== configure) out.set(c.instance, configure(c.instance, blocks.get(c.instance) ?? {}))
  }
  return out
}

function errorEnvelope (name: string, err: unknown, calls: Calls): Envelope {
  if (err instanceof SelectorError) {
    return envelope([name], 'invalid-selector', null, { calls: calls.count() }, {
      message: err.message + ' at byte ' + err.offset,
      remedy: 'check the selector grammar with `likeness describe`',
    })
  }
  if (err instanceof LikenessError) {
    return envelope([name], err.code, null, { calls: calls.count() },
      { message: err.message, remedy: err.remedy, ...err.detail })
  }
  if ('station_config_invalid' === (err as { code?: string })?.code) {
    return envelope([name], 'invalid-project', null, { calls: calls.count() }, {
      message: String((err as Error).message),
      remedy: STATION_REMEDY,
    })
  }
  const anyErr = err as { status?: number, message?: string }
  const code =
    401 === anyErr?.status || 403 === anyErr?.status ? 'auth-failed' :
    429 === anyErr?.status ? 'rate-limited' :
    'source-unavailable'
  return envelope([name], code, null, { calls: calls.count() }, {
    // The source's own words are not repeated: they differ per port and embed
    // the URL that was tried. The code carries the meaning.
    message: 'the source did not complete the request',
    remedy: 'run `likeness doctor` to see which connection is failing and why',
  })
}

function finish (
  ctx: Ctx, name: string, err: unknown, calls: Calls, started: number,
  opts: { json: boolean, deterministic: boolean },
): Result {
  const env = errorEnvelope(name, err, calls)
  env.meta.elapsed_ms = opts.deterministic ? 0 : Date.now() - started
  return {
    exit: exitFor(env.code),
    stdout: opts.json ? serialise(env) : human(env),
    stderr: opts.json ? '' : narrate(env),
    calls: calls.all(),
  }
}


function human (env: Envelope): string {
  if (null === env.data) return ''
  const d = env.data
  // Nothing matched: print nothing. `[].join('\n') + '\n'` is a blank line,
  // which reads as one unnamed result and breaks `wc -l`.
  if (Array.isArray(d) && 0 === d.length) return ''
  if (Array.isArray(d) && 0 < d.length && 'object' === typeof d[0] && null !== d[0] &&
      'lid' in (d[0] as object)) {
    const notes = d as unknown as Note[]
    const lines = notes.map((n, i) =>
      String(i + 1).padStart(3) + '  ' + n.instance.padEnd(8) + '  ' + n.title)
    return lines.join('\n') + '\n'
  }
  // `render`, never the host's JSON writer: key order there is insertion order,
  // which differs per port and would put the parity gap straight onto stdout.
  if (Array.isArray(d)) {
    return d.map(r => render(r)).join('\n') + '\n'
  }
  return render(d) + '\n'
}

function narrate (env: Envelope): string {
  const out: string[] = []
  if (0 < env.meta.incomplete.length) {
    out.push(env.meta.incomplete.join(', ') + ' unavailable - results are incomplete')
  }
  if (undefined !== env.error) {
    out.push('error: ' + env.code)
    out.push('  ' + env.error.message)
    out.push('  remedy  ' + env.error.remedy)
  }
  return 0 === out.length ? '' : out.join('\n') + '\n'
}
