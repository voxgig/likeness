import { test } from 'node:test'
import assert from 'node:assert'
import { createServer } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readlog } from '@voxgig/station-view'

import { buildCtx, entries, type CliEntry } from './harness.js'
import type { Station } from '@voxgig/station'

import { Calls, KEPT } from '../src/calls.js'
import { run, type Ctx } from '../src/core.js'
import type { Live } from '../src/mcp.js'

const INIT = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }
const LIST = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'joplin_list', arguments: { entity: 'note' } } }

// A command run against the corpus's joplin fixture.
function ctxOf (argv: string[], env: Record<string, string> = {}): Ctx {
  const e = entries<CliEntry>('cli').find(x => 'list/all' === x.id) as CliEntry
  const ctx = buildCtx(e)
  ctx.argv = argv
  ctx.env = { ...(ctx.env ?? {}), ...env }
  return ctx
}

async function post (live: Live, body: unknown, token: string, session?: string): Promise<{ status: number, json: any, session: string | null }> {
  const res = await fetch(live.url, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(undefined === session ? {} : { 'mcp-session-id': session }),
    },
    body: JSON.stringify(body),
  })
  return { status: res.status, json: await res.json(), session: res.headers.get('mcp-session-id') }
}

test('on stdio each reply is written before the next message is read', async () => {
  const ctx = ctxOf(['mcp'])
  const written: string[] = []
  ctx.write = (text) => { written.push(text) }
  ctx.lines = async function * () {
    yield JSON.stringify(INIT)
    assert.equal(written.length, 1, 'initialize was answered before the next line')
    yield JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
    yield JSON.stringify(LIST)
    assert.equal(written.length, 2, 'the call was answered before the input ended')
  }
  const r = await run(ctx)
  assert.deepStrictEqual([r.exit, r.stdout, r.stderr], [0, '', ''])
  const replies = written.map(w => JSON.parse(w))
  assert.deepStrictEqual(replies.map(x => x.id), [1, 2])
  assert.ok(replies[1].result.content[0].text.includes('Retention policy for archived notes'))
  assert.deepStrictEqual(r.calls, [{ instance: 'joplin', method: 'GET', path: '/notes' }])
})

test('with --http it serves on loopback, printing the address and the token it made', async () => {
  const ctx = ctxOf(['mcp', '--http'])
  let note = ''
  ctx.note = (text) => { note += text }
  let served = false
  ctx.held = async (live) => {
    assert.match(live.url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
    assert.equal(note, 'MCP at ' + live.url + '\n  Authorization: Bearer ' + live.token + '\n')
    const init = await post(live, INIT, live.token)
    assert.equal(init.status, 200)
    const call = await post(live, LIST, live.token, init.session ?? undefined)
    assert.ok(call.json.result.content[0].text.includes('Launch checklist'))
    assert.equal((await post(live, INIT, 'x'.repeat(43))).status, 401)
    served = true
  }
  const r = await run(ctx)
  assert.ok(served)
  assert.deepStrictEqual([r.exit, r.stdout, r.stderr], [0, '', ''])
})

test('--token-env names the bearer token, which is then not printed', async () => {
  const token = 't0ken-from-the-environment'
  const ctx = ctxOf(['mcp', '--http', '--token-env', 'MCP_TOKEN'], { MCP_TOKEN: token })
  let note = ''
  ctx.note = (text) => { note += text }
  ctx.held = async (live) => {
    assert.equal(live.token, token)
    assert.equal((await post(live, INIT, token)).status, 200)
  }
  const r = await run(ctx)
  assert.equal(r.exit, 0)
  assert.ok(!note.includes(token), 'the token was printed')
  assert.match(note, /^MCP at http:\/\/127\.0\.0\.1:\d+\/mcp\n$/)
})

test('a missing or short --token-env token, and a port in use, are refused before serving', async () => {
  const envs: Record<string, string>[] = [{}, { MCP_TOKEN: 'short' }, { MCP_TOKEN: 'has a space in it, too' }]
  for (const env of envs) {
    const r = await run(ctxOf(['mcp', '--http', '--token-env', 'MCP_TOKEN', '--json'], env))
    assert.equal(r.exit, 3, JSON.stringify(env))
    assert.equal(JSON.parse(r.stdout).code, 'invalid-argument')
  }

  const holder = createServer()
  await new Promise<void>((resolve) => holder.listen(0, '127.0.0.1', resolve))
  const port = (holder.address() as { port: number }).port
  try {
    const r = await run(ctxOf(['mcp', '--http', '--port', String(port), '--json']))
    assert.equal(r.exit, 3)
    assert.match(JSON.parse(r.stdout).error.message, new RegExp('cannot listen on port ' + port))
  }
  finally {
    holder.close()
  }
})

test('with STATION_VIEW_LOG set, the calls a tool makes are in the log', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'likeness-mcp-'))
  const log = join(dir, 'records.jsonl')
  try {
    const ctx = ctxOf(['mcp'], { STATION_VIEW_LOG: log })
    ctx.stdin = async () => JSON.stringify(INIT) + '\n' + JSON.stringify(LIST) + '\n'
    assert.equal((await run(ctx)).exit, 0)
    const records: any[] = []
    readlog(log, (rec) => { records.push(rec) })
    const http = records.filter(r => 'station' === r.source && 'http' === r.kind)
    assert.deepStrictEqual(http.map(r => [r.sdk, r.method, r.path]), [['joplin', 'GET', '/notes']])
  }
  finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a server keeps a bounded record of its calls, and counts every one', () => {
  let emit: (e: unknown) => void = () => {}
  const calls = new Calls({ tap: (fn: (e: unknown) => void) => { emit = fn } } as unknown as Station)
  for (let i = 0; i < KEPT + 5; i++) emit({ kind: 'http', plugin: 'joplin', http: { method: 'GET', path: '/notes/' + i } })
  emit({ kind: 'op', plugin: 'joplin' })
  assert.equal(calls.count(), KEPT + 5)
  assert.equal(calls.all().length, KEPT)
  assert.deepStrictEqual(calls.all()[0], { instance: 'joplin', method: 'GET', path: '/notes/0' })
})
