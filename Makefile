# likeness - root Makefile.
#
# The schema gates come first because they are the cheapest checks in the
# project and the ones that catch a whole class of mistake before any port is
# built. `make spec-check` should be the first thing a change runs and the
# first thing CI runs.

AONTU ?= npx --yes aontu@0.76.0
SPEC  := spec
DEF   := $(SPEC)/def

# Every data file, paired with the shape it must satisfy. Adding a data file
# without adding it here is the one gap this Makefile cannot catch, so
# `spec-list` prints both lists for comparison.
VET_PAIRS := \
	$(DEF)/source.aontu:$(SPEC)/sources.aontu \
	$(DEF)/capability.aontu:$(SPEC)/caps.aontu \
	$(DEF)/error.aontu:$(SPEC)/errors.aontu \
	$(DEF)/project.aontu:$(SPEC)/example/likeness.aontu \
	$(DEF)/replica.aontu:$(SPEC)/replica.aontu \
	$(DEF)/corpus.aontu:$(SPEC)/unit.aontu \
	$(DEF)/corpus.aontu:$(SPEC)/cli.aontu \
	$(DEF)/command.aontu:$(SPEC)/commands.aontu

# Files that MUST fail to vet, AND MUST FAIL FOR THE RIGHT REASON. `aontu vet`
# exits 1 for a contradiction, 2 for a usage error and 3 for an incomplete
# model, so a loop that accepts any non-zero status also accepts a deleted or
# renamed file - and then prints "fails as required" while proving nothing,
# which is the exact failure this target exists to prevent. Exit 1, or it is a
# build failure.
VET_MUSTFAIL := \
	$(DEF)/project.aontu:$(SPEC)/example/likeness-broken.aontu \
	$(DEF)/corpus.aontu:$(SPEC)/example/unit-broken.aontu \
	$(DEF)/corpus.aontu:$(SPEC)/example/cli-broken.aontu \
	$(DEF)/command.aontu:$(SPEC)/example/commands-broken.aontu


.PHONY: help
help:
	@echo 'likeness make targets:'
	@echo '  spec-check    every data file satisfies its shape, and the red tests go red'
	@echo '  spec-expect   every committed JSON expectation satisfies the envelope shape'
	@echo '  spec-agree    the registry is present, capability rows match it, and the'
	@echo '                registry matches the cloned SDK models (needs `make sdk`)'
	@echo '  spec-build    compile the data files to the JSON every port reads'
	@echo '  spec-fresh    fail if a committed JSON file is stale'
	@echo '  spec-json     export the shapes as JSON Schema'
	@echo '  spec-fmt      check schema formatting'
	@echo '  spec-hash     print a content hash per schema file'
	@echo '  spec          spec-fmt, spec-check, spec-expect, spec-fresh and spec-agree'
	@echo '  sdk           clone the generated SDKs at their pinned revisions, and ts-libs'
	@echo '  ts-libs       clone the station extensions the TypeScript port installs, at their pins'
	@echo '  sdk-check     fail if a clone is missing or off its pin'
	@echo '  test-ts       build and run the TypeScript port against both corpora'
	@echo '  test-go       build and run the Go port against both corpora'
	@echo '  py-deps       clone the checkouts the Python port imports, build python/.venv'
	@echo '  test-py       run the Python port against both corpora'
	@echo '  test-rb       run the Ruby port against both corpora'
	@echo '  rb-libs       clone the voxgig libraries the Ruby port loads, at their pinned revisions'
	@echo '  c-libs        clone omni, which the C test programs compile, at its pinned revision'
	@echo '  c-deps        c-libs, then verify that pin and link the checkout under c/vendor/'
	@echo '  test-c        build and run the C port: the unit corpus and what it answers'
	@echo '  test-c-asan   the C suite under AddressSanitizer and UBSan'
	@echo '  test-c-valgrind  the C suite under Valgrind'
	@echo '  parity        the ports produce the same bytes, and each names itself'
	@echo '  matrix        the CLI of every port reaches every source through station, against mock/'
	@echo '  guards        no source name outside its adapter, and no TLS check turned off'
	@echo '  check         spec, every port, the parity comparison and the matrix'
	@echo '  expect        REGENERATE the committed expectations - read the diff'
	@echo '  mock          run the local source mock server'
	@echo '  mock-deps     install the mock server dependencies the wire tests need'


.PHONY: spec
spec: spec-fmt spec-check spec-expect spec-fresh spec-agree


# Everything. What CI runs, and what a change should run before it is pushed.
.PHONY: check
check: comments guards spec test-ts test-go test-py test-rb test-c parity matrix


# The two rules a port's code may not break whatever its tests say: a source
# named outside its adapter, and certificate verification turned off. The
# self-test plants a breach of each and requires it to be reported.
.PHONY: guards
guards:
	@node tools/check-guards.mjs
	@node tools/check-guards.mjs --selftest


.PHONY: spec-expect
spec-expect:
	@AONTU="$(AONTU)" node tools/vet-expect.mjs


.PHONY: spec-build
spec-build:
	@AONTU="$(AONTU)" node tools/build-spec.mjs


# Drift between a .aontu file and the JSON committed beside it fails a build here
# rather than being discovered a month later, when a port disagrees with the
# spec it claims to implement.
.PHONY: spec-fresh
spec-fresh:
	@AONTU="$(AONTU)" node tools/build-spec.mjs --check


# The generated SDKs are not published to any language registry yet, so there
# is no lockfile to hold them and this does the job instead. The revisions come
# from spec/sources.json and are never restated in the Makefile.
.PHONY: sdk
sdk: ts-libs
	@node tools/fetch-sdk.mjs


.PHONY: sdk-check
sdk-check:
	@node tools/fetch-sdk.mjs --check


# sdk-check first: a port built against a drifted clone produces a corpus
# result about an SDK nobody else has.
.PHONY: test-ts
test-ts: sdk-check mock-deps ts-deps
	@cd typescript && npm run build && npm test


.PHONY: test-go
test-go: sdk-check mock-deps
	@cd go && gofmt -l . | (! grep .) && go vet ./... && go test ./...


# station, sekreto and plugin publish no Python package, so the port imports
# pinned checkouts through its own venv. The pins are python/deps.json and
# python/requirements.txt and are never restated here; the venv is rebuilt
# only when one of them, or PYTHON, changes.
.PHONY: py-deps
py-deps:
	@node tools/py-deps.mjs


.PHONY: test-py
test-py: sdk-check mock-deps py-deps
	@cd python && .venv/bin/python -m unittest discover -s tests -t .


# station, sekreto and plugin are no more published than the SDKs, so the
# Ruby port loads them from checkouts at the revisions ruby/libs.json pins, and
# its tests load omni the same way: `rb-libs` clones them, and `rb-deps`
# verifies every pin and links each checkout, and the SDK clones, under
# ruby/vendor/ - the one place the port looks. Point STATION_HOME,
# SEKRETO_HOME, PLUGIN_HOME or OMNI_HOME at a checkout of the pin to use it
# instead of a clone.
RB_SDK_ROOT := $(abspath $(or $(LIKENESS_SDK_ROOT),$(CURDIR)/../voxgig-sdk))
RB_SDKS := joplin-sdk notion-sdk obsidian-sdk

.PHONY: rb-libs
rb-libs:
	@node tools/fetch-lib.mjs ruby/libs.json

.PHONY: rb-deps
rb-deps: sdk-check
	@node tools/fetch-lib.mjs ruby/libs.json --check --link ruby/vendor
	@for sdk in $(RB_SDKS); do ln -sfn "$(RB_SDK_ROOT)/$$sdk" "ruby/vendor/$$sdk"; done

RB_TEST := ruby -Ilib -Itest -e 'ARGV.each { |f| require File.expand_path(f) }'

.PHONY: test-rb
test-rb: rb-deps mock-deps
	@cd ruby && $(RB_TEST) test/*_test.rb


# The C port reads no SDK. Its test programs run both corpora on omni, compiled
# from a checkout at the revision c/libs.json pins: `c-libs` clones it, and
# `c-deps` runs that, then verifies the pin and links it under c/vendor/, so
# every C test target fetches what it compiles. Point OMNI_HOME at a
# checkout of the pin to use it instead of a clone. The library and the binary
# compile nothing from it. Until the C SDK has a live transport, its SDKs link
# into one program and station's C library reads the vault, the port answers
# the unit corpus and the transcript entries that need no source, and
# `parity` does not include it.
.PHONY: c-libs c-deps test-c test-c-asan test-c-valgrind
c-libs:
	@node tools/fetch-lib.mjs c/libs.json

c-deps: c-libs
	@node tools/fetch-lib.mjs c/libs.json --check --link c/vendor

test-c: c-deps
	@$(MAKE) --no-print-directory -C c test

test-c-asan: c-deps
	@$(MAKE) --no-print-directory -C c asan

test-c-valgrind: c-deps
	@$(MAKE) --no-print-directory -C c valgrind


# The cross-port byte comparison. Each port's suite writes its RAW transcript
# output when LIKENESS_PARITY_OUT is set; the comparison then requires the
# stripped bytes to MATCH and the raw bytes to DIFFER, because every envelope
# carries its own `port` and two that were byte-identical would mean one was
# reporting the other's name.
#
# --selftest runs immediately after, introducing a deliberate single-port
# difference and requiring it to be reported: a comparison nobody has seen go
# red might be comparing nothing at all.
PARITY_DIR := build/parity
PARITY_PORTS := go,py,rb,ts

.PHONY: parity
parity: sdk-check mock-deps ts-deps py-deps rb-deps
	@rm -rf $(PARITY_DIR) && mkdir -p $(PARITY_DIR)
	@cd typescript && npm run build >/dev/null && \
	  LIKENESS_PARITY_OUT="$(CURDIR)/$(PARITY_DIR)" npm test >/dev/null
	@# -count=1 defeats the test cache. Without it Go reports a cached PASS and
	@# writes no files, and the comparison then reports every Go answer missing -
	@# which is at least loud, but only because --ports names Go.
	@cd go && LIKENESS_PARITY_OUT="$(CURDIR)/$(PARITY_DIR)" go test -count=1 -run TestEmitParity ./... >/dev/null
	@cd python && out=$$(LIKENESS_PARITY_OUT="$(CURDIR)/$(PARITY_DIR)" \
	  .venv/bin/python -m unittest tests.test_parity 2>&1) || { echo "$$out"; exit 1; }
	@cd ruby && LIKENESS_PARITY_OUT="$(CURDIR)/$(PARITY_DIR)" $(RB_TEST) test/parity_test.rb >/dev/null
	@node tools/parity.mjs $(PARITY_DIR) --ports $(PARITY_PORTS)
	@node tools/parity.mjs $(PARITY_DIR) --ports $(PARITY_PORTS) --selftest 2>/dev/null


# The source x port matrix: each port's own CLI binary, through its
# station-bound SDK and a vault the run makes, against mock/ served from the
# tool's process. A red cell is declared in tools/matrix-waiting.json with the
# upstream issue it waits on, and held to what that issue predicts; then
# --selftest plants faults and requires each to turn the matrix red. In CI the
# table also goes to the step summary.
MATRIX_GO := build/matrix/likeness-go

.PHONY: matrix
matrix: sdk-check mock-deps ts-deps py-deps rb-deps
	@cd typescript && npm run build >/dev/null
	@cd go && go build -o "$(CURDIR)/$(MATRIX_GO)" ./cmd/likeness-go
	@$(MAKE) --no-print-directory -C c bin/likeness-c >/dev/null
	@node tools/matrix.mjs --selftest


# NOT A TEST, and never run to make one pass. It rewrites the contract to agree
# with whatever the code now does, which is the opposite of what the corpus is
# for. Run it deliberately, read the diff, and commit it only if the change was
# the one you meant to make. CI never runs this; it runs `make check`.
.PHONY: expect
expect:
	@echo '  Regenerating committed expectations from the CANONICAL (ts) port.' >&2
	@echo '  READ THE DIFF before committing: this rewrites the contract.' >&2
	@node tools/regen-expect.mjs


.PHONY: spec-check
spec-check:
	@fail=0; \
	for pair in $(VET_PAIRS); do \
	  shape=$${pair%%:*}; data=$${pair#*:}; \
	  printf '  vet %-34s %s ... ' "$$(basename $$data)" "$$(basename $$shape)"; \
	  if $(AONTU) vet "$$shape" "$$data" >/tmp/likeness-vet.$$$$ 2>&1; then \
	    echo 'valid'; \
	  else \
	    echo 'INVALID'; cat /tmp/likeness-vet.$$$$; fail=1; \
	  fi; rm -f /tmp/likeness-vet.$$$$; \
	done; \
	for pair in $(VET_MUSTFAIL); do \
	  shape=$${pair%%:*}; data=$${pair#*:}; \
	  printf '  red %-34s %s ... ' "$$(basename $$data)" "$$(basename $$shape)"; \
	  $(AONTU) vet "$$shape" "$$data" >/dev/null 2>&1; rc=$$?; \
	  if [ 1 -eq $$rc ]; then \
	    echo 'fails as required'; \
	  elif [ 0 -eq $$rc ]; then \
	    echo 'PASSED BUT MUST FAIL'; fail=1; \
	  else \
	    echo "WRONG FAILURE (exit $$rc, wanted 1)"; fail=1; \
	  fi; \
	done; \
	exit $$fail


# sdk-check first: the cross-check reads the cloned models, and a clone off
# its pin would check the registry against an SDK nobody else has.
.PHONY: spec-agree
spec-agree: sdk-check
	@AONTU="$(AONTU)" node tools/check-registry.mjs --selftest


.PHONY: spec-json
# The notes go to STDERR so that `make spec-json > schema.json` produces JSON
# rather than JSON with two English sentences on top of it.
spec-json:
	@echo '  NOTE: an export, not the gate. aontu prints a "lossy:" line for each' >&2
	@echo '  declaration it could not carry across; read them before trusting it.' >&2
	@echo '  Known losses: a value reached through a named type exports as {} and' >&2
	@echo '  admits anything, and every type() definition appears as a REQUIRED' >&2
	@echo '  top-level property, so no likeness document satisfies the export.' >&2
	@echo '  `aontu vet` is the authority. This is for readers, not validators.' >&2
	@$(AONTU) jsonschema $(DEF)/likeness.aontu


.PHONY: spec-fmt
spec-fmt:
	@$(AONTU) fmt --check $(DEF)/*.aontu $(SPEC)/*.aontu $(SPEC)/example/*.aontu && echo '  fmt ok'


.PHONY: spec-hash
spec-hash:
	@for f in $(DEF)/*.aontu $(SPEC)/*.aontu; do printf '  %-32s ' "$$(basename $$f)"; $(AONTU) hash "$$f"; done


.PHONY: spec-list
spec-list:
	@echo 'data files present:'; ls $(SPEC)/*.aontu $(SPEC)/example/*.aontu
	@echo 'data files vetted:'; for p in $(VET_PAIRS) $(VET_MUSTFAIL); do echo "  $${p#*:}"; done


.PHONY: mock
mock:
	@cd mock && npm start


# Each port's wire tests drive its real transport against mock/, so the mock's
# own dependencies must be installed. `npm ci` honours its lockfile.
.PHONY: mock-deps
mock-deps:
	@test -d mock/node_modules || (cd mock && npm ci --no-audit --no-fund >/dev/null)


# station-view and station-mcp are no more published than the SDKs, so the
# TypeScript port installs them from checkouts at the revisions
# typescript/libs.json pins, linked under typescript/vendor/. `sdk` takes them
# too, since CI installs the port right after it. Point STATION_VIEW_HOME or
# STATION_MCP_HOME at a checkout of the pin to use it instead of a clone.
.PHONY: ts-libs
ts-libs:
	@node tools/fetch-lib.mjs typescript/libs.json --link typescript/vendor

# typescript/.npmrc installs the SDK clones and the extensions as copies, so
# that their peer dependency on station resolves from the port. A copy does
# not follow its checkout when that moves, so each is taken again on every run.
.PHONY: ts-deps
ts-deps:
	@node tools/fetch-lib.mjs typescript/libs.json --check --link typescript/vendor
	@cd typescript && rm -rf node_modules/@voxgig-sdk node_modules/@voxgig/station-view node_modules/@voxgig/station-mcp && \
	  npm install --no-audit --no-fund --loglevel=error >/dev/null


.PHONY: comments comments-test hooks
comments:
	node tools/comment-gate.cjs

comments-test:
	node --test tools/comment-gate.test.cjs

hooks:
	git config core.hooksPath .githooks

test: comments
