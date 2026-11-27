import { StationMcp } from '@voxgig/station-mcp'
import type { Station } from '@voxgig/station'

import { LikenessError } from './errors.js'

export type Live = { url: string, port: number, token: string }

/* How `mcp` meets its process: stdin's lines as they arrive, stdout and
 * stderr as they are written, and how long an --http server serves. A caller
 * that gives none hands stdin over whole and reads what was written. */
export type Serving = {
  stdin?: () => Promise<string>
  lines?: () => AsyncIterable<string>
  write?: (text: string) => void
  note?: (text: string) => void
  held?: (live: Live) => Promise<void>
  env?: Record<string, string>
}

export type McpFlags = { http: boolean, port?: number, tokenEnv?: string, write: boolean }

const MIN_TOKEN = 16

function bad (message: string, remedy: string): LikenessError {
  return new LikenessError('invalid-argument', message, remedy)
}

export function mcpFlags (flags: Record<string, unknown>): McpFlags {
  const out: McpFlags = {
    http: true === flags.http,
    port: flags.port as number | undefined,
    tokenEnv: flags['token-env'] as string | undefined,
    write: true === flags.write,
  }
  if (!out.http) {
    const stray = undefined !== out.port ? 'port' : undefined !== out.tokenEnv ? 'token-env' : undefined
    if (undefined !== stray) {
      throw bad('--' + stray + ' is for --http, which is not given', 'add --http, or drop --' + stray)
    }
  }
  return out
}

function tokenOf (flags: McpFlags, env: Record<string, string>): string | undefined {
  if (undefined === flags.tokenEnv) return undefined
  const token = env[flags.tokenEnv]
  if (undefined === token || '' === token) {
    throw bad('no bearer token: the variable --token-env names is not set',
      'set it to a token of at least ' + MIN_TOKEN + ' characters, or drop --token-env to have one made')
  }
  if (token.length < MIN_TOKEN || /\s/.test(token)) {
    throw bad('the bearer token --token-env names is under ' + MIN_TOKEN + ' characters, or holds a space',
      'give a token of at least ' + MIN_TOKEN + ' characters, without spaces')
  }
  return token
}

async function * linesOf (io: Serving): AsyncIterable<string> {
  if (undefined !== io.lines) {
    yield * io.lines()
    return
  }
  const text = undefined === io.stdin ? '' : await io.stdin()
  yield * text.split('\n')
}

/* The extension is handed over before any client is bound, so it hears of
 * each one; `bind` then binds the connections this command serves. */
export async function serveMcp (station: Station, bind: () => void, flags: McpFlags, io: Serving):
Promise<{ stdout: string, stderr: string }> {
  station.use(StationMcp, { write: flags.write })
  bind()
  const mcp = station.extension('mcp/mcp')
  let stdout = ''
  let stderr = ''
  const write = io.write ?? ((text: string) => { stdout += text })
  const note = io.note ?? ((text: string) => { stderr += text })

  if (flags.http) {
    const token = tokenOf(flags, io.env ?? {})
    let live
    try {
      live = await mcp.listen({ port: flags.port ?? 0, ...(undefined === token ? {} : { token }) })
    }
    catch (err: any) {
      if ('EADDRINUSE' === err?.code || 'EACCES' === err?.code) {
        throw bad('cannot listen on port ' + flags.port, 'give another with --port, or leave it out for a free one')
      }
      throw err
    }
    note('MCP at ' + live.url + '\n' +
      (undefined === token ? '  Authorization: Bearer ' + live.token + '\n' : ''))
    try { await (io.held ?? (() => Promise.resolve()))(live) }
    finally { await live.close() }
    return { stdout, stderr }
  }

  // One message at a time, so replies come in the order asked.
  for await (const line of linesOf(io)) {
    const text = line.trim()
    if ('' === text) continue
    let message: unknown
    try { message = JSON.parse(text) }
    catch {
      write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n')
      continue
    }
    const reply = await mcp.handle(message)
    if (undefined !== reply) write(JSON.stringify(reply) + '\n')
  }
  return { stdout, stderr }
}
