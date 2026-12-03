# Harness upgrade notes

The upgrade brought a request queue, run history, recovery tools, and model evals to Wharness. This is a record of the implementation and its verification.

**Gnani credit rule.** Automated checks make no Gnani calls. Tests use a local mock model. The browser check sets `GNANI_BASE_URL` to the mock, so even the built-in Gnani provider and voice probes stay on this machine.

Baseline before changes: `npm test`, 6 of 6 passing.

## Phase 1: Gnani limits and request handling

Every part of the app talks to the provider through the same request path, so this comes first.

- [x] 1.1 Queue requests per credential. Gnani allows one active request per key (`RATE_LIMITED`: "only one active request"), so chat, summaries, titles, voice and model tests wait their turn. Chat and voice go before background title requests. Set `EVON_GNANI_CONCURRENCY` to change the limit.
- [x] 1.2 Give each HTTP request its own `X-API-Request-ID`. Record it and any request ID the response returns.
- [x] 1.3 Classify limit errors as a temporary rate limit or a used-up quota, with a different message for each. An exhausted quota can still move to an approved fallback, but it never retries the same provider.
- [x] 1.4 Retry a temporary 429 automatically: two retries, honoring `Retry-After` up to 10 s. The retry happens at the HTTP layer, so it works mid-turn and after tool calls.
- [x] 1.5 Let users turn off model-written chat titles, which saves one Gnani call per chat. The title then comes from the prompt.
- Check: the mock returns 429 once and the reply still completes, with the retry recorded. A quota 429 makes no second request. The mock never sees two requests at once on one key.

## Phase 2: Run record

A run record works like DeepSeek's trajectory: one record of what happened in a turn.

- [x] 2.1 Save a `run` record for each reply, covering attempts, HTTP requests with request IDs and timing, queue waits, retries, model steps with token use, tool calls, approval waits, notices, errors and how the turn ended.
- [x] 2.2 Record which context was sent: history messages and characters, the history budget, and whether a summary was created, reused or replaced with excerpts. Also record the system text size, skills and files (names and sizes, never their text), `AGENTS.md`, how many tools were offered and active, and which tool results were trimmed.
- [x] 2.3 Stream run updates live so the panel fills while the reply runs.
- Check: a test asserts the request IDs, steps, end reason and context are recorded.

## Phase 3: Runs panel and diagnostic export

- [x] 3.1 Add a **Runs** panel beside the chat: one entry per reply showing the end state, model, request IDs, context, a timed event list, tools and tokens.
- [x] 3.2 Add a diagnostic export (JSON). The export redacts known credentials and full workspace and home paths. Prompts, replies, reasoning, and tool details are opt-in.
- Check: a test shows the export holds no credential value and no tool output by default.

## Phase 4: Recovery inside a chat

- [x] 4.1 Add **Retry with N tokens** to a reply that hit the output limit when no tool action ran.
- [x] 4.2 Replace the 180 s total time limit with a 180 s inactivity limit that pauses while an approval waits. Give approvals 10 minutes instead of 90 s.
- [x] 4.3 Add a **Max tool steps** setting (default 12, up to 40) and a **Continue** button when a reply stops at the step limit.
- Check: a step-limit run records `step-limit` as its end reason.

## Phase 5: Branch and undo

- [x] 5.1 **Fork from here** on any finished reply copies the chat up to that reply into a new chat.
- [x] 5.2 **Revert edit** restores a file to its state before an approved edit. It refuses if the file has changed since.
- [x] 5.3 **Isolated worktree** in Session creates a Git worktree on a new branch and switches the chat's workspace to it.
- Check: tests for fork contents, revert and its refusal, and worktree creation in a temporary repo.

## Phase 6: Coding tools

- [x] 6.1 Allow several edits to one file in a single approval and a single diff.
- [x] 6.2 Load the workspace's `AGENTS.md` into the instructions.
- [x] 6.3 Add **Always allow in this chat** for an exact command or an MCP tool. File writes always ask.
- [x] 6.4 Show what the command runner enforces, and what it doesn't, on the approval card.
- [x] 6.5 When the selected tools exceed the provider's limit (Gnani: 20), offer a `find_tools` tool and switch tools on as the model asks for them.
- Check: tests for multi-edit, always-allow auto-approval, and `find_tools` enabling a tool.

## Phase 7: Evals for Indian languages

- [x] 7.1 Build a shared eval runner. It runs suites against several provider and model targets with the same settings and sorts each reply as correct, wrong, blank or format mismatch. It records exact replies and request IDs and saves results under `.evon-harness/evals/`.
- [x] 7.2 Add a CLI with an NDJSON event stream: `npm run eval -- <suite> --target <provider>:<model>`.
- [x] 7.3 Add an **Evals** dialog. It shows the request count before running, then a results grid, counts per target and an export.
- [x] 7.4 Add starter suites that pair Gurmukhi with Romanized Punjabi, plus Hindi and Hinglish.
- Check: the runner, run against the mock, produces all four outcomes.

## Phase 8: Docs and full check

- [x] 8.1 Update the README.
- [x] 8.2 Run `npm run check`, `npm test`, and a browser pass against the mock (Runs panel, export, retry, fork, evals). Then review all changes together.

## Deferred

- **OS-level sandbox.** Windows has no write confinement that Node can request without native code (AppContainer or low-integrity tokens), and a Linux `bwrap` path can't be tested here. Step 6.4 states the limits instead.
- **Persistent terminals and background jobs.** Add these when a workflow needs a long-running dev server.
- **Subagents.** Gnani's one-request-per-key limit would make them run one at a time anyway.

### What the full check found and fixed

- Revert edit stayed disabled after approving an edit until a reload, because it shared the approval card's busy state.
- An added eval target had an empty, required model field, so Run silently did nothing.
- Running the same model twice in an eval merged both columns. Repeated targets are now labelled "(2)".
- Diagnostic exports with tool details kept the full workspace path. It is now replaced with `<workspace>`.
- The 45-minute hard stop reported "3 minutes without activity", the revert route did not check that the edit belonged to the chat, and a crafted approval could save an empty allow rule.
