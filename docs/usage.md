# Using Wharness

[Quick start](../README.md#run-locally) ? [Chat](#chat-and-resume-your-work) ? [Runs](#inspect-a-reply) ? [Coding](#review-or-edit-a-local-repository) ? [MCP](#connect-mcp-tools) ? [Evals](#compare-models-with-evals) ? [Troubleshooting](#troubleshoot-setup-and-replies)

## How a turn works

![Isometric Wharness workstation with a prompt terminal, local history drawers, a context tray, an approval switch, and tool ports](images/wharness-anatomy.svg)

1. **Terminal and tray.** Write a prompt and select files or skills. Studio prepares that context locally, along with the relevant chat history.
2. **Provider.** Studio sends the prepared request to the model you selected in **Session**. The reply streams into the chat.
3. **Approval switch and ports.** When the model requests a file write, shell command, or MCP call, Studio shows what it wants to do. The approved tool’s result goes back to the model.
4. **History drawers.** Studio saves conversations and tool activity in local SQLite so you can reopen the chat after a restart.

## Chat and resume your work

Use **New chat** to start fresh, or pick a starter prompt for translation, writing, explanations, or code-switching. You can write in English, an Indian language, or a mix. Desktop and mobile layouts share the same composer.

- Replies stream into the chat. Use **Stop generation** to retain partial output. Open **Model reasoning** and **Reply details** to see reasoning, token counts, and timing when available.
- The model generates a short topic title from the first prompt after the turn finishes. To save that request, turn off **Let the model write chat titles** in **Settings** and the title comes from your prompt. Rename it from the chat menu. A red title marks a chat whose latest turn ended without answer text.
- Use **Find a chat**, `Ctrl+K`, or `⌘+K` to search saved titles. Open a chat’s **…** menu to rename it, export the visible transcript as Markdown, or delete it.
- Edit an earlier prompt to replace the messages that follow it. Use **Regenerate reply** to retry the latest prompt with its attached skills. Use **Fork from here** on any reply to copy the chat up to that point into a new chat.
- When a reply hits its output limit before any tool ran, use **Retry with N output tokens** under it. When it uses up its tool steps, use **Continue**.
- Set temperature, maximum output tokens, maximum tool steps, and system instructions in **Settings**. Blank numeric fields use provider defaults, and tool steps default to 12.
- A reply stops after 3 minutes without model or tool activity, not counting time spent waiting for your approval.
- Copy replies or individual code blocks. Use **Jump to latest message** to return to the end of a long chat.

Chat history includes messages, partial replies, tool records, and session settings. Open an existing chat to continue with its saved workspace and model.

### How chat context works

Studio rebuilds context for each turn from the saved transcript. It sends the conversation as-is until its text crosses the default history budget of 52,000 characters. This is a character threshold. The selected provider applies its own model token limits.

For longer chats, Studio keeps the newest turns and asks the selected model to summarize earlier work into a checkpoint. The summary tracks the original task, constraints, decisions, tool actions, test results, and unfinished work. If summarization fails, Studio falls back to excerpts. SQLite retains the full transcript.

Studio adds your current system instructions, selected skills, and the extracted text of selected files to the request. Skill and file text share a separate 80,000-character limit. Use `EVON_CONTEXT_CHARS` to adjust the history threshold. Editing or regenerating a turn invalidates any affected checkpoint.

## Inspect a reply

Open **Runs** in the top bar to see what each reply did: the provider and model that answered, the provider’s request IDs, and the context Studio sent (history and summary, system instructions, skills, files, and the tools offered). A timeline lists each model step with its tokens and finish reason, each retry, and each tool call with its approval and result. Every reply ends in one state: Completed, Stopped, Hit output limit, Hit step limit, Empty reply, Timed out, or Failed. Copy a request ID when you report a problem to the provider.

To share a problem, choose **Export diagnostics** from the chat’s **…** menu. The JSON file includes run records and replaces known environment credentials and full workspace and home paths. Prompts, replies, model reasoning, and tool arguments and results are opt-in. Run records can still contain filenames and labels. Review the export before sharing it.

### Gnani requests and limits

Studio defaults to one active Gnani request per key. Replies, title requests, context summaries, and read-aloud requests share the queue. Voice capability probes are separate. Your reply goes first, and background work waits for a short quiet gap. If your plan allows more parallel requests, set `EVON_GNANI_CONCURRENCY`.

When a provider still returns a rate limit (HTTP 429), Studio shows a notice and retries twice. It waits for the provider’s `Retry-After` value, up to 10 seconds, or for 2 and then 5 seconds. A spent quota, such as a daily limit, returns HTTP 402 or a quota message. Studio reports the exhausted quota. An opted-in provider fallback may apply before output or tool activity.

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

In **Coding**, review the proposed patch before applying it. One edit can change several places in a file. For a command, the approval card shows the executable, arguments, and working directory, and what the runner enforces. Accept or deny each request in chat. An approval you leave unanswered expires after 10 minutes. Stop generation to cancel an in-progress reply or tool action. Review any completed actions in the transcript and the repo’s diff.

- **Runner limits.** Approved commands run with your operating system permissions. Studio runs them in the workspace with a minimal environment that leaves out your API keys. It stops them after 60 seconds and keeps 32 KB of output. Commands have the operating system permissions of the Studio process, including its file and network access.
- **Always allow.** Tick the box on an approval card to allow that exact command, or that MCP tool, for the rest of the chat. File edits always ask. Clear the rules from the chat’s **…** menu.
- **Revert edit.** After Studio applies an edit, **Revert edit** on the tool card restores the file, or removes it if the edit created it. Studio refuses if the file has changed since.
- **Isolated worktree.** In **Session**, **Use an isolated Git worktree** creates a new branch in a separate folder under `.evon-harness/worktrees/` and points the session at it with the **Coding** preset. Save the session to work there. The separate checkout starts from the current commit. Uncommitted changes stay in the original checkout.
- **Project instructions.** Studio adds an `AGENTS.md` file at the workspace root to every turn, up to 24,000 characters.

## Use skills

Fresh clones include 45 bundled skills drawn from the author’s skill collection. Open **Skills** beside the composer and look for **Bundled** in the source column. Each skill is a folder with `SKILL.md` instructions and any relevant supporting files. [Bundled catalog and licenses](../skills/README.md)

![Bar chart of the bundled skills, grouped by collection](images/skill-collections.svg)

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

![An MCP approval card shows the echo tool’s text argument, with Deny and Run tool buttons](images/mcp-approval.webp)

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

In the live test, the full profile exposed 42 tools and exceeded the tested Gnani plan's 20-tool limit. With the core profile, Evon requested the tool and the approved search returned three entries. Gnani rate-limited the follow-up that would have written the final reply. The same flow completed with the real Awwwards server and a local test model. That live test predates the request queue and tool-search changes. Current automated coverage uses local MCP fixtures.

When a chat has more tools than the provider accepts, Studio keeps its workspace tools and replaces the MCP tools with a `find_tools` tool. The model searches the MCP tools by name and description, and Studio switches on the matches that fit. The limit is 20 tools for Gnani and 64 for other providers. Change them with `EVON_GNANI_TOOL_LIMIT` and `EVON_TOOL_LIMIT`.

## Compare models with evals

Choose **Evals** in the sidebar to send the same prompts to up to four models with the same settings. Studio marks each reply **Correct**, **Wrong**, **Blank**, **Format mismatch**, or **Error**, and totals them per model and per variant, such as Gurmukhi against Romanized Punjabi. Open a cell to see the reply, the reasons, the timing and token count, and the request IDs. **Export results** downloads the scored run as JSON.

Each case is one request per model, sent one at a time. The dialog shows the request count before you run, and Gnani requests use your key’s quota. Two suites ship in `evals/`: `punjabi-scripts`, with 8 cases, and `hindi-hinglish`, with 6.

Run the same suites from a terminal. Name each target as a provider ID or name, then a model. `--dry-run` prints the request count and sends nothing.

```bash
npm run eval -- --list
npm run eval -- punjabi-scripts --target gnani:evon-v3.5 --dry-run
npm run eval -- punjabi-scripts --target gnani:evon-v3.5 --cases water-gurmukhi,water-romanized
```

`--json` prints the same event stream the dialog reads. The dialog and the command line both save reports in `.evon-harness/evals/`.

To add a suite, put a JSON file in `evals/` with a `name`, optional `description` and `settings` (`temperature`, `maxOutputTokens`), and 1 to 200 `cases`. Each case has an `id`, a `prompt`, an optional `variant`, and an `expect` object. A blank reply is **Blank**. A reply that fails a format check is **Format mismatch**. A reply in the right format that fails an answer check is **Wrong**.

| Check | Kind | Passes when the reply |
| --- | --- | --- |
| `script`, `scriptShare` | Format | Is mostly in that script, such as `gurmukhi`, `devanagari`, or `latin`. At least 60% of letters by default. |
| `maxWords`, `maxLines` | Format | Has no more words or non-empty lines. |
| `pattern`, `json` | Format | Matches the regular expression, or parses as JSON. |
| `anyOf`, `allOf`, `noneOf` | Answer | Contains one of, all of, or none of the strings, ignoring case. |
| `answerPattern` | Answer | Matches the regular expression, ignoring case. |

## Local data and permissions

Evon Studio listens on `127.0.0.1`. Keys come from the local environment, and the saved provider configuration uses credential variable names. Prompts, selected skill instructions, extracted document text, and tool results can travel to your configured model provider. MCP calls can send arguments to their configured server.

| Data | Location |
| --- | --- |
| Windows chat database | `%LOCALAPPDATA%\EvonStudio\history.sqlite` |
| macOS chat database | `~/Library/Application Support/EvonStudio/history.sqlite` |
| Linux chat database | `$XDG_DATA_HOME/evon-studio/history.sqlite`, with `~/.local/share` as the default data directory |
| Skill copies, file imports, linked folders, and provider and MCP settings | `.evon-harness/` in the project by default |
| Eval reports and isolated worktrees | `.evon-harness/evals/` and `.evon-harness/worktrees/` |
| Selected files, skills, and MCP servers, plus generation preferences and pause state | The current browser profile |

Set `EVON_DB_PATH` to use a different database, including when you want separate histories for multiple clones under one operating system account. Use `EVON_HARNESS_DIR` to relocate the harness library and `PORT` to change the local port. To back up the transcript, stop Studio and copy the database and any accompanying `-wal` file. Git ignores `.env`, the default harness library, databases, installed dependencies, and build output.

## Troubleshoot setup and replies

Use the message in the chat or connection panel to locate the step that failed.

| What you see | What to check |
| --- | --- |
| **Set up API** or a Gnani credential error | Put your key in `.env` and restart Studio. The key needs access to the LLM API. Use **Test Gnani** under **Manage providers**. |
| Model discovery fails | Enter the model ID manually and use **Test selected model**. Check the base URL and credential variable name. |
| A reply reaches its output limit | Use **Retry with N output tokens** under the reply, or raise **Max output tokens** in **Settings**. Reasoning can use part of the output budget. |
| A reply hits its step limit | Use **Continue**, or raise **Max tool steps** in **Settings** (2 to 40). |
| Gnani is busy or returns a rate limit | Studio retries twice. If it still fails, another app or tab may be using the same key. Turn off model-written titles to save requests. |
| The quota is used up | The key’s daily or plan quota is spent. Wait for it to reset or choose another provider. |
| A reply stops after 3 minutes | The model or a tool went silent. Check the last step in **Runs** and the provider’s status, then regenerate. |
| PDF or DOCX extraction fails | Run `npm run documents:setup`. Check that the document opens and has readable text. Try a smaller copy if the extracted text exceeds the attachment limit. |
| An MCP tool is missing | Enable and test the server, check **Discovered tools**, and select the server for your chat. Use **Chat** or **Coding** for the call. |

## Appearance and mascot

The interface follows [the design guide](../design.md) with an off-white background, faint animated rangoli, and typography for Indic scripts. The composer changes shade on focus. The Gnani mascot perches above its left edge, and its G appears in the sidebar, reply avatars, and browser tab.

The mascot reacts to typing, generation, tool approval, and successful replies. It sleeps after three minutes of inactivity. **Pause background animation** pauses the background and mascot, and the interface honors the system’s reduced-motion setting.

Open **Settings → Mascot preview** to see all eight expressions and try the jump demo. The standalone SVGs and original Gnani logo downloads are in `public/mascot/`. Run `npm run mascot:svg` to regenerate the app icon and expressions from the shared geometry.
