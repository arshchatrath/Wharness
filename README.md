# W-harness

## TL;DR

W-harness runs **Evon Studio**, a local browser workspace for Gnani’s Evon v3.5 and other models. Chat with files and 45 bundled skills, resume saved conversations, and approve repository changes, commands, and MCP calls before they run.

[Run locally](#run-locally) · [How a turn works](#how-a-turn-works) · [Skills](#use-skills) · [Connect MCP tools](#connect-mcp-tools) · [Repository map](#repository-map) · [Contribute](#contribute-on-github)

[![Verify checks on Windows and Ubuntu](https://github.com/arshchatrath/Wharness/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/arshchatrath/Wharness/actions/workflows/verify.yml)

![Evon Studio home with chat history, starter prompts, document and skill controls, and the pixel mascot above the composer](docs/images/evon-studio.webp)

## Run locally

Use Node.js 22.13 or newer. Clone Wharness and open it in your terminal.

```bash
git clone https://github.com/arshchatrath/Wharness.git
cd Wharness
```

Install the locked dependencies and create a local `.env` using the commands for your shell.

**Windows PowerShell**

```powershell
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

In PowerShell, use `npm.cmd` in place of `npm` throughout this guide.

**macOS or Linux**

```bash
npm ci
[ -e .env ] || cp .env.example .env
```

Set `GNANI_API_KEY` in `.env` to a key with access to Gnani’s large language model (LLM) API. The built-in route uses `https://api.vachana.ai/v1` and `evon-v3.5`. Set `GNANI_BASE_URL` or `GNANI_MODEL` if your invite specifies different values. You can leave the Gnani key blank when you plan to configure another provider.

Start the development server with `npm run dev`, or `npm.cmd run dev` in Windows PowerShell. Keep that terminal open and open [Evon Studio](http://127.0.0.1:4173/) in your browser. Use `Ctrl+C` to stop the server. Restart it after changing `.env`.

To serve a production build locally, run `npm run build` followed by `npm start`. For PDF and DOCX support, complete [document setup](#read-pdfs-and-word-documents).

## How a turn works

![Isometric Wharness workstation with a prompt terminal, local history drawers, a context tray, an approval switch, and tool ports](docs/images/wharness-anatomy.svg)

1. **Terminal and tray.** Write a prompt and select files or skills. Studio prepares that context locally, along with the relevant chat history.
2. **Provider.** Studio sends the prepared request to the model you selected in **Session**. The reply streams into the chat.
3. **Approval switch and ports.** When the model requests a file write, shell command, or MCP call, Studio shows what it wants to do. The approved tool’s result goes back to the model.
4. **History drawers.** Studio saves conversations and tool activity in local SQLite so you can reopen the chat after a restart.

## What the harness adds to Evon v3.5

Evon Studio uses Gnani’s `evon-v3.5` model through the Vachana chat API. The API streams responses and can request tool calls. Studio adds the workflows below around that model. [Gnani Vachana documentation](https://pypi.org/project/gnani-vachana/#llm-chat-completions)

| Workflow | Direct Evon API | Evon Studio |
| --- | --- | --- |
| Continue a conversation | Your client stores and supplies conversation messages. | Reopen saved chats after restarting. Studio summarizes older context and keeps the full transcript. |
| Ask about a document | Your client extracts document text and adds it to the request. | Attach a PDF or Word file. Studio extracts the text locally and includes it in the prompt. |
| Reuse instructions | Your client supplies the instructions for each request. | Search the skill library and select instructions for one prompt or the whole chat. |
| Work on a repository | Your client implements and executes the tools the model can ask for. | Pick a folder, inspect Git changes, and review proposed edits or commands. |
| Connect external tools | Your client connects to each service and handles tool requests. | Connect Model Context Protocol (MCP) servers, discover their tools, and approve individual calls. |
| Dictate or listen | Your client integrates speech APIs and manages audio. | Use the mic and read-aloud controls when the provider supports them. |
| Switch models | Your client configures endpoints, credentials, and retries. | Set the model per chat, opt into ordered fallbacks, and see which model answered. |

## Chat and resume your work

Use **New chat** to start fresh, or pick a starter prompt for translation, writing, explanations, or code-switching. You can write in English, an Indian language, or a mix. Desktop and mobile layouts share the same composer.

- Replies stream into the chat. Use **Stop generation** to retain partial output. Open **Model reasoning** and **Reply details** to see reasoning, token counts, and timing when available.
- The model generates a short topic title from the first prompt after the turn finishes. Rename it from the chat menu. A red title marks a chat whose latest turn ended without answer text.
- Use **Find a chat**, `Ctrl+K`, or `⌘+K` to search saved titles. Open a chat’s **…** menu to rename it, export the visible transcript as Markdown, or delete it.
- Edit an earlier prompt to replace the messages that follow it. Use **Regenerate reply** to retry the latest prompt with its attached skills.
- Set temperature, maximum output tokens, and system instructions in **Settings**. Blank numeric fields use provider defaults.
- Copy replies or individual code blocks. Use **Jump to latest message** to return to the end of a long chat.

Chat history includes messages, partial replies, tool records, and session settings. Open an existing chat to continue with its saved workspace and model.

### How chat context works

Studio rebuilds context for each turn from the saved transcript. It sends the conversation as-is until its text crosses the default history budget of 52,000 characters. This is a character threshold. The selected provider applies its own model token limits.

For longer chats, Studio keeps the newest turns and asks the selected model to summarize earlier work into a checkpoint. The summary tracks the original task, constraints, decisions, tool actions, test results, and unfinished work. If summarization fails, Studio falls back to excerpts. SQLite retains the full transcript.

Studio adds your current system instructions, selected skills, and the extracted text of selected files to the request. Skill and file text share a separate 80,000-character limit. Use `EVON_CONTEXT_CHARS` to adjust the history threshold. Editing or regenerating a turn invalidates any affected checkpoint.

## Dictate a prompt or read replies aloud

Studio checks voice support when you select a provider. Gnani uses its Prisma speech-to-text (STT) and Timbre text-to-speech (TTS) endpoints. OpenAI and compatible providers need to advertise suitable audio models and accept the standard audio routes. [Gnani transcription](https://docs.gnani.ai/api/STT/speech-to-text) · [Gnani text-to-speech](https://docs.gnani.ai/api/TTS/tts-inference) · [OpenAI Audio API](https://developers.openai.com/api/reference/typescript/resources/audio)

- Click the microphone beside **Send**, grant browser permission, and speak. Click it again to transcribe the recording into your draft. The recording stops at 45 seconds. Review the text before sending it.
- Turn on **Read replies aloud** in the top bar to hear new, completed replies from the selected provider in a synthetic voice. The waveform animates while Studio prepares or plays audio. Turn the toggle off to stop playback.

Voice checks send empty requests to verify endpoint access. The speech provider receives your microphone recording only when you use dictation. Read aloud sends the reply text to the same selected provider when you enable it. Audio stays in memory during recording and playback.

## Choose a model and provider

Use **Session** to choose the provider and model for a conversation. Open **Manage providers → Add provider** to register DeepSeek, OpenAI, Anthropic, or an OpenAI-compatible endpoint.

1. Enter the API base URL, default model ID, and name of the credential environment variable. Store the value in `.env` or your process environment, then restart Studio.
2. For OpenRouter, choose **OpenAI-compatible** and use `https://openrouter.ai/api/v1`. For a local server, enter its loopback URL, such as `http://127.0.0.1:11434/v1`. Leave the credential variable blank if the endpoint accepts unauthenticated requests.
3. Return to **Session**. Use **Discover models** where the API supports it, or enter a model ID. Click **Test selected model** and save the session.

Automatic fallback starts disabled. You can authorize up to five alternative models and order them in **Session**. A rate limit or outage can trigger a fallback before the first output or tool request. The fallback provider can receive the conversation and selected context. The chat records which route answered, and automatic fallback stops after output or tool activity starts.

## Review or edit a local repository

Enter the absolute project folder path in **Session**. Install Git if you want to inspect repository diffs. Choose the preset that matches the work.

| Preset | What it can do |
| --- | --- |
| **Chat** | Answer prompts and use selected skills, attachments, and approved MCP tools. |
| **Read-only Review** | List, read, and search workspace files and inspect Git diffs. |
| **Coding** | Use the inspection tools, propose file edits or new files, and ask to run commands or tests. Selected MCP tools are available with approval. |

In **Coding**, review the proposed patch before applying it. For a command, the approval card shows the executable, arguments, and working directory. Accept or deny each request in chat. Approved commands run with your operating system permissions. Stop generation to cancel an in-progress reply or tool action. Review any completed actions in the transcript and the repo’s diff.

## Use skills

Fresh clones include 45 bundled skills drawn from the author’s skill collection. Open **Skills** beside the composer and look for **Bundled** in the source column. Each skill is a folder with `SKILL.md` instructions and any relevant supporting files. [Bundled catalog and licenses](skills/README.md)

![Bar chart of the bundled skills, grouped by collection](docs/images/skill-collections.svg)

Search by name, filter by category, or expand a description with **Read more**. **Suggested for prompt** ranks skills locally using their names, descriptions, and categories. Check the skills whose instructions you want the model to receive.

- **Next prompt** applies your selection when you send and then clears it. The sent prompt shows the attached skills.
- **This chat** keeps your selection enabled for later messages in the chat.
- **Edit categories** lets you assign more than one category to a skill. Use the pencil in its row.
- **Import or link skills** lets you drop a `SKILL.md` or folder into Studio, or link an absolute folder path to load skills in place.
- Run `npm run skills:copy` to copy installed Agent, Claude, and Codex skills into the local skill library. Identical copies share an entry. Distinct versions remain selectable.

You can type `/skill-name` at the start of a prompt. Slash commands check the workspace’s `.agents/skills` first, followed by its `skills` folder, imports, linked folders, copied skills, the user’s `~/.agents/skills`, and the bundled library. Use the source column to pick a specific version. Set `EVON_USER_SKILLS_DIR` to use another user library. Connect any MCP servers or install any apps a skill depends on.

## Read PDFs and Word documents

Install Python 3.10–3.14 and run the document setup from the repo root. In Windows PowerShell, use `npm.cmd run documents:setup`.

```bash
npm run documents:setup
```

The command installs MarkItDown’s PDF and DOCX support in `.venv`. Set `EVON_PYTHON` in `.env` if you want to use a different Python interpreter. Legacy binary Word (`.doc`) extraction uses Word Extractor, installed through `npm ci`. [Microsoft MarkItDown](https://github.com/microsoft/markitdown) · [Word Extractor](https://github.com/morungos/node-word-extractor)

Drag a PDF, Word document, or supported UTF-8 text file directly onto the message box. Open **Files** to browse uploads, attach a file already in the library, or import a folder. The composer shows the attached filenames before you send.

Studio stores originals in the local library. On send, it extracts document text locally and includes it in the prompt to the selected model. For an image-only PDF, run optical character recognition (OCR) first and attach the copy with a text layer. Remove a file from the composer when you’ve finished using it in the chat.

| Attachment limit | Amount |
| --- | --- |
| PDF, DOCX, or DOC file | 12 MB per file |
| Other imported file | 2 MB per file |
| Supported UTF-8 text attachment | 64 KB per file |
| Single import | 100 files and 24 MB total |
| Files selected for a chat | 8 |
| Combined text from selected skills and files | 80,000 characters |

## Connect MCP tools

Open **Harness → MCP servers** to add a server. MCP lets a compatible service expose tools the model can request during a chat.

| Transport | Setup |
| --- | --- |
| **Local command (stdio)** | Enter an executable, one argument per line, and an optional working directory. Add environment variable names for any credentials the process needs. |
| **Streamable HTTP** | Enter the server’s MCP endpoint. Use HTTPS for remote endpoints or HTTP on localhost. For bearer authentication, enter the token’s environment variable name. |

For a local JavaScript MCP server, enter `node` as the executable and its absolute `.mjs` path as the first argument. Adding or testing a local server launches its configured command.

Use **Test**, **Enable**, **Disable**, and **Remove** to manage connections. Open **Discovered tools** to inspect the tool list. In **Chat** or **Coding**, select the server for the current chat and use the approval card to accept or deny calls. When a connector is unavailable, the chat can continue with its other tools.

![An MCP approval card shows the echo tool’s text argument, with Deny and Run tool buttons](docs/images/mcp-approval.webp)

*The local echo example shows the exact argument Studio will send if you approve the call.*

### Test MCP locally

Run `npm run test:mcp` to check stdio and authenticated Streamable HTTP with local test servers. The tests use synthetic data and run without API keys.

For a browser smoke test, open **Harness → MCP servers**, choose **Local command (stdio)**, and name it **Local echo**. Use `node` as the executable and the absolute path to `test/fixtures/mcp-echo.mjs` as its first argument. Click **Add & connect**, then **Test**. **Discovered tools** should show `echo`. Select the server for the chat, ask the model to echo `hello from W-harness`, then approve the tool call. Connection and discovery need no model key. The chat step uses your selected model.

### Test with Awwwards

Awwwards MCP runs as a local stdio process and exposes design-reference searches. Studio discovers its tools when you connect. When your selected model requests a tool, Studio shows the arguments for approval, sends the approved request to Awwwards MCP, and feeds the result back to the model. [Awwwards MCP setup and profiles](https://github.com/INSANE0777/Awwwards-mcp)

Install the tested version from the repo root. The install goes into the ignored local harness library.

```bash
npm install --prefix .evon-harness/awwwards awwwards-mcp@1.22.0
```

1. Add `AWWWARDS_MCP_PROFILE=core` to the project's `.env` and restart Studio so it loads the variable.
2. In **Harness → MCP servers**, choose **Local command (stdio)** and name the server **Awwwards**. Enter `node` under **Executable**. Enter the absolute path to `.evon-harness/awwwards/node_modules/awwwards-mcp/dist/cli.js` under **Arguments, one per line**. Enter `AWWWARDS_MCP_PROFILE` under **Environment variable names**.
3. Click **Add & connect**, then **Test**. The tested core profile lists 14 tools, including `search_sites`, under **Discovered tools**.
4. Select **Awwwards** for a chat. Ask, “Use Awwwards `search_sites` to find three Site of the Day winners. Set `award` to `sotd`, `count` to `3`, and `responseMode` to `compact`.” Click **Run tool**, then expand **Arguments and result** to see the titles and links.

In the live test, the full profile exposed 42 tools and exceeded the tested Gnani plan's 20-tool limit. With the core profile, Evon requested the tool and the approved search returned three entries. Gnani rate-limited the follow-up that would have written the final reply. The same flow completed with the real Awwwards server and a local test model.

## Local data and permissions

Evon Studio listens on `127.0.0.1`. Keys come from the local environment, and the saved provider configuration uses credential variable names. Prompts, selected skill instructions, extracted document text, and tool results can travel to your configured model provider. MCP calls can send arguments to their configured server.

| Data | Location |
| --- | --- |
| Windows chat database | `%LOCALAPPDATA%\EvonStudio\history.sqlite` |
| macOS chat database | `~/Library/Application Support/EvonStudio/history.sqlite` |
| Linux chat database | `$XDG_DATA_HOME/evon-studio/history.sqlite`, with `~/.local/share` as the default data directory |
| Skill copies, file imports, linked folders, and provider and MCP settings | `.evon-harness/` in the project by default |
| Selected files, skills, and MCP servers, plus generation preferences and pause state | The current browser profile |

Set `EVON_DB_PATH` to use a different database, including when you want separate histories for multiple clones under one operating system account. Use `EVON_HARNESS_DIR` to relocate the harness library and `PORT` to change the local port. To back up the transcript, stop Studio and copy the database and any accompanying `-wal` file. Git ignores `.env`, the default harness library, databases, installed dependencies, and build output.

## Troubleshoot setup and replies

Use the message in the chat or connection panel to locate the step that failed.

| What you see | What to check |
| --- | --- |
| **Set up API** or a Gnani credential error | Put your key in `.env` and restart Studio. The key needs access to the LLM API. Use **Test Gnani** under **Manage providers**. |
| Model discovery fails | Enter the model ID manually and use **Test selected model**. Check the base URL and credential variable name. |
| A reply reaches its output limit | Raise **Max output tokens** in **Settings** or leave it blank for the provider default. Reasoning can use part of the output budget. |
| PDF or DOCX extraction fails | Run `npm run documents:setup`. Check that the document opens and has readable text. Try a smaller copy if the extracted text exceeds the attachment limit. |
| An MCP tool is missing | Enable and test the server, check **Discovered tools**, and select the server for your chat. Use **Chat** or **Coding** for the call. |

## Appearance and mascot

The interface follows [the design guide](design.md) with an off-white background, faint animated rangoli, and typography for Indic scripts. The composer changes shade on focus. The Gnani mascot perches above its left edge, and its G appears in the sidebar, reply avatars, and browser tab.

The mascot reacts to typing, generation, tool approval, and successful replies. It sleeps after three minutes of inactivity. **Pause background animation** pauses the background and mascot, and the interface honors the system’s reduced-motion setting.

Open **Settings → Mascot preview** to see all eight expressions and try the jump demo. The standalone SVGs and original Gnani logo downloads are in `public/mascot/`. Run `npm run mascot:svg` to regenerate the app icon and expressions from the shared geometry.

## Develop and share the source

Share the GitHub repository so each person can clone it, configure their own providers, and add their own skills and MCP servers. Run `npm run check` to check JavaScript syntax and build the application.

### Contribute on GitHub

Public pull requests are welcome. Keep each PR focused and describe the user-facing change and how you tested it. For broad changes, an issue can help contributors agree on scope. Use synthetic files and prompts in tests and screenshots. Keep API keys, local databases, and imported files out of commits.

From a fresh clone, run `npm ci`, `npm run check`, and `npm test` before opening a PR. GitHub Actions runs the same checks on pushes and pull requests on Windows and Ubuntu with Node.js 22. With Actions enabled on your fork, you can check the run under **Actions → Verify** before opening a PR. Open the failed step to see the build error or test assertion. [GitHub Actions workflow triggers](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)

`npm run check` checks JavaScript syntax and builds the app. `npm test` covers MCP discovery, approval and denial, HTTP session cleanup, provider rate limits, chat streaming, and reopening saved SQLite history. The tests use local fixtures and require no API keys. Use [the Awwwards smoke test](#test-with-awwwards) when you want to check the live integration.

## Repository map

![Wharness repository map connecting the browser app, local runtime, bundled skills, and automated tests](docs/images/repository-map.svg)

| Folder | What it contains |
| --- | --- |
| `src/` | React chat interface, composer, settings, skills table, voice controls, and mascot rendering. |
| `server/` | Express routes, chat streaming, SQLite history, model providers, document handling, workspace tools, and MCP approvals. |
| `shared/` | File formats, attachment limits, and private-file rules used by the browser and server. |
| [`skills/`](skills/README.md) | Bundled Agent Skills grouped by upstream project, with supporting files, licenses, and pinned source revisions. |
| `scripts/` | Source checks, document setup and extraction, skill copying, and mascot asset generation. |
| `test/` | Regression tests and local provider and MCP fixtures. |
| `.github/workflows/` | GitHub Actions checks for pushes and pull requests. |
| `public/` | Browser assets, including fonts, mascot SVGs, the welcome image, and motion scripts. |
| `mascot/` | Standalone mascot preview entry point. |
| `art/` | Source sketch for the rangoli artwork. |
| `docs/images/` | README screenshots, Anatomy illustration, and charts. |

Local setup can create `.evon-harness/` for imports and settings, `.venv/` for document tools, `node_modules/` for dependencies, and `dist/` for the built app. Git ignores these folders.

Evon Studio uses React, Vite, Express, SQLite, and the AI SDK. The workspace and tool approval design drew on DeepSeek Harness. Samarkan’s original distribution includes Titivillus Foundry’s terms in `public/fonts/samarkan/`. The official logo assets in the mascot library are credited to Gnani. [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) · [Gnani AI](https://www.gnani.ai/)
