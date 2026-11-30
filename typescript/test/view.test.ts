import { test } from 'node:test'
import assert from 'node:assert'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readlog } from '@voxgig/station-view'

import { buildCtx, entries, type CliEntry } from './harness.js'
import { run } from '../src/core.js'

function entry (id: string): CliEntry {
  const found = entries<CliEntry>('cli').find(e => id === e.id)
  if (undefined === found) throw new Error('no corpus entry ' + id)
  return found
}

// The entry's command, timed as zero, so that its runs compare.
function logged (id: string, env: Record<string, string> = {}) {
  const ctx = buildCtx(entry(id))
  ctx.argv = [...ctx.argv, '--deterministic']
  ctx.env = { ...(ctx.env ?? {}), ...env }
  return run(ctx)
}

test('with STATION_VIEW_LOG set, each command appends its records to the log, and prints what it did before', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'likeness-view-'))
  const log = join(dir, 'records.jsonl')
  try {
    for (const id of ['list/all', 'get/one']) {
      const plain = await logged(id)
      const seen = await logged(id, { STATION_VIEW_LOG: log })
      assert.deepStrictEqual(
        [seen.exit, seen.stdout, seen.stderr, seen.calls],
        [plain.exit, plain.stdout, plain.stderr, plain.calls], id)
    }

    const records: any[] = []
    readlog(log, (rec) => { records.push(rec) })
    assert.deepStrictEqual([...new Set(records.map((r: any) => r.sdk))], ['joplin'])
    const runs = [...new Set(records.map((r: any) => r.run))]
    assert.equal(runs.length, 2, 'one run per command')

    for (const at of runs) {
      const mine = records.filter((r: any) => at === r.run && 'station' === r.source)
      const ops = mine.filter((r: any) => 'op' === r.kind)
      const http = mine.filter((r: any) => 'http' === r.kind)
      assert.equal(ops.length, 1, 'one operation per command')
      assert.equal(http.length, 1, 'one request per command')
      assert.equal(typeof ops[0].call, 'string')
      assert.equal(http[0].call, ops[0].call, 'the request joins its operation')
      const debug = records.filter((r: any) => at === r.run && 'debug' === r.source)
      assert.equal(debug.length, 1, 'one debug entry per command')
      assert.equal(debug[0].call, ops[0].call, 'the SDK\'s debug entry joins its operation')
    }
  }
  finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('without STATION_VIEW_LOG no log is written', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'likeness-view-'))
  try {
    await logged('list/all', { HOME: dir })
    assert.equal(existsSync(join(dir, '.voxgig')), false)
  }
  finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
