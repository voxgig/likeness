
import type { Station } from '@voxgig/station'

export type Call = {
  instance: string
  method: string
  path: string
}

// `likeness mcp` serves until its client leaves, so a run keeps this many of
// its calls and only counts the rest. A command makes far fewer.
export const KEPT = 1000

// The requests a run made, as station observed them at the transport, one per
// attempt. Tapped rather than read back, because the event ring drops its oldest.
export class Calls {
  private list: Call[] = []
  private seen = 0

  constructor (station: Station | null, private kept = KEPT) {
    station?.tap((e) => {
      if ('http' === e.kind && undefined !== e.http) {
        this.seen++
        if (this.list.length < this.kept) {
          this.list.push({ instance: String(e.plugin), method: e.http.method, path: e.http.path })
        }
      }
    })
  }

  all (): Call[] { return this.list.slice() }
  count (): number { return this.seen }
}
