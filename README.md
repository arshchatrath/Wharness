# Wharness

Wharness is a local browser workspace for testing Gnani’s **Evon v3.5** and other models. Chat with documents, let a model work on a Git project with your approval, and compare answers on Indic-language evals.

[Run locally](#run-locally) · [Workflows](#workflows) · [Evals](#compare-models-with-evals) · [Usage guide](docs/usage.md) · [Contribute](#contribute-on-github)

[![Verify on Windows and Ubuntu](https://github.com/arshchatrath/Wharness/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/arshchatrath/Wharness/actions/workflows/verify.yml)

![Evon Studio showing chat history, starter prompts, and the composer](docs/images/evon-studio.webp)

## Run locally

Install **Node.js 22.13 or newer** and Git. Clone the repo and open it in your terminal.

```bash
git clone https://github.com/arshchatrath/Wharness.git
cd Wharness
```

**Windows PowerShell**

```powershell
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

**macOS or Linux**

```bash
npm ci
[ -e .env ] || cp .env.example .env
```

Add your `GNANI_API_KEY` to `.env`. The built-in provider uses `evon-v3.5` at `https://api.vachana.ai/v1`. To use a different provider, open **Session → Manage providers** after startup. [Provider setup](docs/usage.md#choose-a-model-and-provider)

Start the server with **`npm.cmd run dev`** in PowerShell or **`npm run dev`** on macOS or Linux. Open [Evon Studio](http://127.0.0.1:4173/) and keep the terminal open. Press `Ctrl+C` in the terminal to stop it. Restart after editing `.env`.

For PDF and DOCX attachments, run `npm run documents:setup` once from the repo root. Use `npm.cmd` in PowerShell. [Document setup and formats](docs/usage.md#read-pdfs-and-word-documents)

## Workflows

| I want to… | Start here |
| --- | --- |
| Chat with a document or use a skill | Attach a file in the composer, or select a skill from the 45 bundled options and your own imports. [Documents](docs/usage.md#read-pdfs-and-word-documents) · [Skills](docs/usage.md#use-skills) |
| Inspect a slow, failed, or blank reply | Open **Runs** to see context sizes, model request IDs, retries, approvals, tool steps, and how the reply ended. [Runs and limits](docs/usage.md#inspect-a-reply) |
| Try a different approach | Use **Fork from here** to continue in a separate chat. Use **Retry** after an output cutoff or **Continue** after a tool-step cutoff when the relevant button appears. [Chat controls](docs/usage.md#chat-and-resume-your-work) |
| Review or edit a repo | Pick **Read-only Review** or **Coding** in **Session**. Preview file edits, approve commands, and use a separate Git worktree when you want a separate checkout. [Workspace tools](docs/usage.md#review-or-edit-a-local-repository) |
| Connect an external tool | Add a local stdio or Streamable HTTP server under **Harness → MCP servers**, then select it for your chat. [MCP setup and local test](docs/usage.md#connect-mcp-tools) |
| Dictate or listen to a reply | Use the mic or read-aloud controls when your selected provider supports voice. [Voice setup](docs/usage.md#dictate-a-prompt-or-read-replies-aloud) |

Wharness also supports DeepSeek, OpenAI, Anthropic, and OpenAI-compatible endpoints. Model selection and optional fallbacks are per chat. [Provider setup and fallbacks](docs/usage.md#choose-a-model-and-provider)

## Compare models with evals

Open **Evals** in the sidebar, pick a suite, and select up to four model targets. Each target receives the same prompts and settings. Results distinguish **correct**, **wrong**, **blank**, **format mismatch**, and **error**. You can inspect a reply and its request IDs or export the run as JSON.

Wharness ships Gurmukhi and Romanized Punjabi pairs and a Hindi and Hinglish suite. Use the CLI to list them and preview how many requests a run would make.

```bash
npm run eval -- --list
npm run eval -- punjabi-scripts --target gnani:evon-v3.5 --dry-run
```

`--dry-run` counts requests locally. Live runs use the selected provider’s quota. [Run evals and write a suite](docs/usage.md#compare-models-with-evals)

## Local data and permissions

- The server binds to loopback. Chat history lives in local SQLite. Model requests can include your prompt, selected skills, extracted document text, and tool results. MCP calls can send arguments to the server you selected.
- Keep keys in `.env` or your process environment. Provider and MCP settings refer to credential variable names. The [usage guide](docs/usage.md#local-data-and-permissions) lists storage locations and overrides.
- Approvals control when an action runs. Approved commands use Studio’s operating system permissions. A Git worktree gives the chat a separate checkout.
- **Export diagnostics** starts with run metadata. You can opt into prompts, replies, model reasoning, and tool details before downloading. Review the export for filenames and other private context before sharing.

## Contribute on GitHub

Run these checks before opening a pull request. In PowerShell, substitute `npm.cmd` for `npm`.

```bash
npm ci
npm run check
npm test
```

`npm run check` checks source syntax and builds the app. Regression tests use local model and MCP fixtures. GitHub Actions runs the same commands on Windows and Ubuntu. Include what changed and how you verified it. Use synthetic files and prompts in tests and screenshots.

## Repository map

| Folder | Contents |
| --- | --- |
| `src/` | React workspace, chat, Runs, and Evals |
| `server/` and `shared/` | API, SQLite history, providers, tools, and shared limits |
| `evals/` and `test/` | Model-eval suites and offline regression fixtures |
| [`skills/`](skills/README.md) | Bundled agent skills and their licenses |
| `scripts/` | Eval CLI, setup, asset generation, and source checks |
| `public/`, `art/`, and `mascot/` | Browser assets, original artwork, and mascot preview |
| [`docs/`](docs/usage.md) | Usage guide, images, and [upgrade notes](docs/harness-plan.md) |

The workspace approval design draws on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). The interface follows the [Wharness design guide](design.md). Samarkan’s distribution terms are under [`public/fonts/samarkan/`](public/fonts/samarkan/).
