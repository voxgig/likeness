# `upstream/` — findings filed upstream, and the evidence behind them

likeness consumes four generated SDKs and their toolchain and owns none of them.
[PROCESS.md](../PROCESS.md) §6 says a gap found here is **filed, not worked
around**, and says how to decide which repository owns the fix.

Each file in `issue/` is one finding as it was drafted: the repository, the
revision it was observed at, the file and line, a reproduction that needs no
credentials and no network, and what it costs likeness. The link at the top of
each file is where it was filed.

## Status, 2026-11-30

Every draft is filed. "Closed" for a `sdkgen`
issue means the generator carries the fix; an SDK carries it only once
regenerated. Joplin, Obsidian and Notion
were regenerated on sdkgen 4.54.0 with station 0.5.0's feature, and
this repository is pinned to those revisions, each the head of a pull request
that builds on October's: Joplin at `965c24a`
([joplin-sdk#5](https://github.com/voxgig-sdk/joplin-sdk/pull/5)), Obsidian at
`6f92d37` ([obsidian-sdk#5](https://github.com/voxgig-sdk/obsidian-sdk/pull/5))
and Notion at `a2736e9`
([notion-sdk#9](https://github.com/voxgig-sdk/notion-sdk/pull/9)). Linear
carries the fixes at its pin and is held (SPEC §0 decision 11).

| Draft | Filed as | Status |
|---|---|---|
| `issue/01` | [sdkgen#166](https://github.com/voxgig/sdkgen/issues/166) | closed |
| `issue/02` | [joplin-sdk#2](https://github.com/voxgig-sdk/joplin-sdk/issues/2), [linear-sdk#2](https://github.com/voxgig-sdk/linear-sdk/issues/2), [obsidian-sdk#2](https://github.com/voxgig-sdk/obsidian-sdk/issues/2), [notion-sdk#3](https://github.com/voxgig-sdk/notion-sdk/issues/3) | open; the pins stay commit shas |
| `issue/03` | [aontu-lang/aontu#245](https://github.com/aontu-lang/aontu/issues/245) | fixed upstream for the case it reported: on 0.76.0 a constraint reached through a named `type()` is counted. The case that still reads as vacuous - a disjunction of records, which the unit corpus is - is [aontu#318](https://github.com/aontu-lang/aontu/issues/318), below |
| `issue/04` | [joplin-sdk#3](https://github.com/voxgig-sdk/joplin-sdk/issues/3), [notion-sdk#4](https://github.com/voxgig-sdk/notion-sdk/issues/4) | open |
| `issue/05` | [sdkgen#165](https://github.com/voxgig/sdkgen/issues/165) | closed |
| `issue/07` | [sdkgen#167](https://github.com/voxgig/sdkgen/issues/167) | closed; Linear's offline test mode works in C and Ruby from sdkgen 4.30.2 |
| `issue/08` | [aontu-lang/aontu#246](https://github.com/aontu-lang/aontu/issues/246) | fixed upstream: on 0.76.0 `explain` accepts a code as it is printed, with or without its `aontu/` prefix |
| `issue/09` | [notion-sdk#2](https://github.com/voxgig-sdk/notion-sdk/issues/2) | answered by the regeneration in [notion-sdk#5](https://github.com/voxgig-sdk/notion-sdk/pull/5), which generates `rb`; closes when it merges |
| `issue/10` | [sdkgen#163](https://github.com/voxgig/sdkgen/issues/163) | closed; the Go harness no longer rewrites `json.Number` before seeding |
| `issue/11` | [sdkgen#164](https://github.com/voxgig/sdkgen/issues/164) | closed |
| `issue/12` | [sdkgen#418](https://github.com/voxgig/sdkgen/issues/418) | closed; the pinned SDKs carry it, and no port declares an entry waiting on it |
| `issue/13` | [sdkgen#419](https://github.com/voxgig/sdkgen/issues/419) | closed; the pinned SDKs carry it, and every port walks a vault from its root |

## Filed directly, 2026-10-14

Found in the review of the repository against its purpose and filed without a
draft here; the reproduction is in each issue. SPEC.LIKENESS.md §22 in
`metsitaba/project-specs` carries the same table with what each one blocks, and
[`docs/decisions/stage-1.md`](../docs/decisions/stage-1.md) says which stage
waits on which.

| Issue | Repository | What |
|---|---|---|
| [joplin-sdk#1](https://github.com/voxgig-sdk/joplin-sdk/issues/1), [linear-sdk#1](https://github.com/voxgig-sdk/linear-sdk/issues/1), [obsidian-sdk#1](https://github.com/voxgig-sdk/obsidian-sdk/issues/1), [notion-sdk#1](https://github.com/voxgig-sdk/notion-sdk/issues/1) | each SDK | no SDK carries the `station` feature (`@voxgig/sdkgen-station`), so nothing can register with station |
| [sdkgen#400](https://github.com/voxgig/sdkgen/issues/400) | `voxgig/sdkgen` | the regenerated Linear SDK queries `issueSearch`, `attachmentIssue` and `administrableTeams` for a bare list, load and team list |
| [sdkgen#401](https://github.com/voxgig/sdkgen/issues/401) | `voxgig/sdkgen` | relay paging cannot be followed: no model carries `page.connpath` |
| [sdkgen#402](https://github.com/voxgig/sdkgen/issues/402) | `voxgig/sdkgen` | the Python SDK depends on `requests` since 4.30.2. Open, but since 4.53.0 the SDK sends with the standard library and `requests` is opt-in, so the Python port takes no third-party dependency at its pin |
| [sdkgen#403](https://github.com/voxgig/sdkgen/issues/403) | `voxgig/sdkgen` | the C SDK has no live HTTP transport and no TLS |
| [sdkgen#404](https://github.com/voxgig/sdkgen/issues/404) | `voxgig/sdkgen` | two Ruby SDKs loaded together redefine each other's entity classes and `VoxgigStruct`. Open, but since 4.53.0 each SDK declares its names in a module of its own, and the Ruby port loads the three at its pins with no redefinition |
| [sdkgen#405](https://github.com/voxgig/sdkgen/issues/405) | `voxgig/sdkgen` | two C SDKs cannot be linked into one program |
| [sdkgen#406](https://github.com/voxgig/sdkgen/issues/406) | `voxgig/sdkgen` | a query parameter declared `fields` is generated as `field`, which Joplin ignores; both adapters pass the wire name until it is fixed |
| [sdkgen#407](https://github.com/voxgig/sdkgen/issues/407) | `voxgig/sdkgen` | the generated client discards the response body text, so `--raw` cannot be verbatim; `raw` is the record re-rendered canonically until it is fixed |
| [sdkgen#408](https://github.com/voxgig/sdkgen/issues/408) | `voxgig/sdkgen` | no generated transport can trust a self-signed certificate, so the Obsidian fingerprint pin has nothing to verify it. Open, but since 4.53.0 every target's transport takes a `tls` option; the TypeScript port pins through it, Go, Python and Ruby still install the check through the SDK's `utility.fetcher` seam, and the C port cannot reach a live source |
| [aontu#318](https://github.com/aontu-lang/aontu/issues/318) | `aontu-lang/aontu` | `vet --coverage` reads a corpus whose entries are a disjunction of records as having checked nothing (`spec/unit.aontu`: 0 of 519 leaves), so `--strict-coverage` cannot gate this repository yet |
| [station#23](https://github.com/voxgig/station/issues/23) | `voxgig/station` | station's C port is env-only and does not use sekreto's C port |
| [station#33](https://github.com/voxgig/station/issues/33) | `voxgig/station` | the ruby, php and perl stations gave sekreto no plugins, so none could open a minivault. Closed by [station#40](https://github.com/voxgig/station/pull/40); the Ruby port is pinned to a station that carries it, and reaches a live token |
| [station#34](https://github.com/voxgig/station/issues/34) | `voxgig/station` | the published `@voxgig/station` 0.1.0 depended on a sekreto with no minivault. Released in 0.2.0 ([station#62](https://github.com/voxgig/station/pull/62)); the TypeScript port takes it, and reaches a live token |

## Filed from Stage 2, 2026-10-15

Found while building the Obsidian and Notion adapters.

| Issue | Repository | What |
|---|---|---|
| [notion-sdk#6](https://github.com/voxgig-sdk/notion-sdk/issues/6) | `voxgig-sdk/notion-sdk` | the SDK never sends `Notion-Version`, which the Notion API requires; each adapter pins it in the connection's `options.headers` |
| [notion-sdk#7](https://github.com/voxgig-sdk/notion-sdk/issues/7) | `voxgig-sdk/notion-sdk` | the definition's `Page` has no `url`, `in_trash` or `public_url`, and its `parent` only `database_id`; the adapter reads them untyped |
| [obsidian-sdk#4](https://github.com/voxgig-sdk/obsidian-sdk/issues/4) | `voxgig-sdk/obsidian-sdk` | a vault directory's listing point is unreachable (it shares the file point's selector), and offline mode lists the whole vault at once; the adapter walks through the file point and derives directories from seeded paths |
| [sdkgen#416](https://github.com/voxgig/sdkgen/issues/416) | `voxgig/sdkgen` | a point's response alternatives cannot be chosen per call, so the note JSON form is asked for client-wide |
| [sdkgen#417](https://github.com/voxgig/sdkgen/issues/417) | `voxgig/sdkgen` | offline mode keys an entity with no path parameter by an optional query parameter, which then appears in the record |
| [station#49](https://github.com/voxgig/station/issues/49) | `voxgig/station` | `connect()` never applies a declared block's `options`, so likeness reads `instances()` and passes the pinned `Notion-Version` itself |
| [sdkgen#418](https://github.com/voxgig/sdkgen/issues/418) | `voxgig/sdkgen` | the vendored struct is older than its fixes: the Python and Ruby `escurl` encode `!'()*`, and Go's `Merge` drops a `null` list element; the ports declare the entries this changes as waiting (`issue/12`) |
| [sdkgen#419](https://github.com/voxgig/sdkgen/issues/419) | `voxgig/sdkgen` | in Python, Ruby and Go a listed item that is not a record arrives with no data, so a live vault cannot be walked from its root (`issue/13`) |
| [sdkgen#420](https://github.com/voxgig/sdkgen/issues/420) | `voxgig/sdkgen` | a Go operation's error keeps no cause, so the Go pinned transport holds its refusal for the adapter to collect |
| [station#50](https://github.com/voxgig/station/issues/50) | `voxgig/station` | the Go and Java stations record an `http` event's path decoded, so the Go port's call lists for escaped Obsidian paths differ from every other port's. Closed by [station#51](https://github.com/voxgig/station/pull/51); the Go port takes station's `go/v0.5.0`, and its call lists match |

## Filed for the omni runner, 2026-10-15 — fixed

SPEC.LIKENESS.md §22 Q9 in `metsitaba/project-specs` settles that the ports move onto omni's
runner rather than keep their in-tree harnesses. These were the three gaps in the way. Each
landed as an omni capability, so a port that lacks one refuses a spec that needs it, in every
one of omni's ports through [omni#75](https://github.com/voxgig/omni/pull/75), merged at
`0a93a98`. Both corpora declare what they need in their `OMNI` header.

| Issue | Repository | What | Now |
|---|---|---|---|
| [omni#72](https://github.com/voxgig/omni/issues/72) | `voxgig/omni` | an entry cannot carry both `ctx` and `args`, so a transcript's argv never reaches the subject, and it cannot name its function in `fn` | the `ctxargs` and `fn` capabilities |
| [omni#73](https://github.com/voxgig/omni/issues/73) | `voxgig/omni` | a set stops at its first failure, where each harness here lists every failing entry | the `all` runner flag |
| [omni#74](https://github.com/voxgig/omni/issues/74) | `voxgig/omni` | no entry can be declared waiting on a named cause and held to fail until that cause is fixed (`tools/parity-waiting.json` and each port's waiting list) | the `wait` capability and runner flag |

## A correction worth keeping

`issue/11` was rewritten before filing. Its first draft said the paging signal was
"computed and exposed nowhere a caller can reach". That was **wrong**: it was measured
with the feature at its default `active: false`, and the absence of `client._paging` was
read as absence of the mechanism rather than absence of the run.

The real defects are worse than the reported one — chiefly that the feature never
recognises `has_more`, which Joplin's own definition declares, so an active paging
feature reports `hasMore: false` on a short page. A missing signal is a gap; a confident
wrong one is a bug.

The lesson is the same one this directory already records about an exit code read through
a pipe: **measure the thing at the setting it actually ships with, and check whether a
null result means "absent" or "never ran".**

## Retracted

**`breaking --against` exits 0 whatever it concludes** — drafted, then withdrawn
before filing. It does not. It exits `1` on a breaking verdict and `0`
otherwise, on npm 0.67.0 and on `main` alike. The original measurement piped the
command into `head` and then read `$?`, which is `head`'s status and not
aontu's. Recorded here so the same non-bug is not found again, and as a reminder
that an exit code read through a pipeline is not an exit code.

## Filing

A new finding gets a draft here, is filed, and then carries its link at the top
of the file rather than being deleted. The evidence is worth keeping next to the
schema that depends on it, and a closed issue with a link is how a future reader
learns why a workaround in this repository exists.

## The list

| File | Repository | Severity | What |
|---|---|---|---|
| `issue/01-test-mode-random-id.md` | `voxgig-sdk/joplin-sdk` (all four) | blocker for parity | offline test mode mints a random id whose form differs between ports |
| `issue/02-no-tags-no-packages.md` | `voxgig-sdk/joplin-sdk` (all four) | blocker for consumers | no git tags and no published packages, so the documented install path has nothing to install |
| `issue/03-aontu-coverage-vacuous.md` | `aontu-lang/aontu` | major | `--coverage` reports a run checked nothing while that same run reports violations, so `--strict-coverage` rejects correct schemas |
| `issue/04-scoped-definitions.md` | `voxgig-sdk/joplin-sdk` (all four) | major | the definitions are subsets narrow enough that no source can offer search |
| `issue/05-corpus-activates-absent-features.md` | `voxgig-sdk/joplin-sdk` | major | the shared corpus activates `cost` and `netsim`, which no SDK generates, so its only feature section runs zero cases everywhere |
| `issue/07-test-feature-port-divergence.md` | `voxgig-sdk/linear-sdk` (all four) | **blocker** | the offline test feature behaves differently in each port, and in C and Ruby it cannot run the Linear SDK at all |
| `issue/08-explain-prefix-and-missing-text.md` | `aontu-lang/aontu` | minor | `explain` rejects the code as it is printed, and a large minority of codes have no text |
| `issue/09-notion-no-ruby-target.md` | `voxgig-sdk/notion-sdk` | **blocker** | no Ruby target, so likeness's Ruby port cannot reach Notion at all |
| `issue/10-go-netsim-ignores-json-number.md` | `voxgig-sdk/joplin-sdk` (Go target) | major | a `net` option decoded as `json.Number` is silently ignored, so a simulated failure does not happen and the test passes |
| `issue/11-paging-signal-unreachable.md` | `voxgig-sdk/joplin-sdk` (all four) | major | the paging feature computes `hasMore` and a cursor, and exposes them nowhere a caller can reach, so a consumer cannot follow pages or even detect one |
| `issue/12-escurl-escapes-what-encodeuricomponent-keeps.md` | `voxgig/sdkgen` | major | the Ruby and Python SDKs percent-encode `!'()*` in a path parameter where TypeScript and Go send them as they are, so the ports' requests differ on the wire |
| `issue/13-list-drops-items-that-are-not-records.md` | `voxgig/sdkgen` | major | a `list` whose items are not records returns entities with no data in Ruby, Python and Go, so a live Obsidian vault cannot be walked from its root |
