# Discord tmux Relay

Use a Discord channel to talk to Codex, Claude Code, or Antigravity CLI (`agy`) already running in a Linux tmux pane. Keep the terminal as the source of truth and use Discord as a mobile chat interface.

**One channel → one tmux pane → whichever supported agent is currently running there.**

The relay pastes your messages into the existing terminal and forwards new conversation messages from the agent's local transcript. It does not launch another model process or resume a second copy of your conversation.

> Personal-use reference implementation. It relies on native transcript formats, process metadata, and terminal titles that can change between agent versions. It is not an official Discord, OpenAI, or Anthropic integration.

## What it does

- Connect a channel to an existing tmux pane through a Discord picker.
- Follow supported session changes and process restarts in that pane.
- Keep new conversation messages in the same Discord channel.
- Separate assistant replies with numbered headings; split replies share a reply number and part counts such as `1/3`, including tables and formula images.
- Accept explicitly addressed messages from members who can post in a bound channel. Reserve terminal connections and approval controls for the configured owner.
- Render Markdown tables as PNG images, splitting long tables with repeated headers and attaching the complete Markdown source.
- Render supported TeX formulas into PNG attachments locally with MathJax and Sharp.
- Run as a systemd user service without restarting the model processes.

It is a chat relay, not a terminal emulator. Approval dialogs, interactive menus, full-screen terminal applications, arbitrary shell prompts, and file uploads are not remotely controlled by this implementation.

## How it works

```mermaid
flowchart LR
    Phone[Discord desktop or mobile] -->|Owner's text| Relay[Relay on Linux]
    Relay -->|Literal paste and Enter| Pane[Existing tmux pane]
    Pane --> Agent[Codex or Claude Code]
    Agent --> Logs[Native conversation files]
    Logs -->|New visible messages| Relay
    Relay -->|Text, tables, formula images| Phone
```

The binding belongs to the **pane**, not to a fixed process ID, working directory, or model session. The relay checks the current foreground process and its native session metadata before forwarding input. If it cannot identify a unique conversation, it pauses instead of selecting the newest transcript file.

## Installation

### 1. Prepare the Linux environment

Use the same Linux user account for the relay, tmux, and the model CLI. This version targets a normal host installation where they share the same process namespace and home directory.

Requirements:

- Node.js 24 or newer, with npm. See the [official Node.js downloads](https://nodejs.org/en/download).
- Python 3 with its standard `sqlite3` module.
- tmux, Git, and `flock` (provided by `util-linux` on Ubuntu).
- An installed and authenticated [Codex CLI](https://developers.openai.com/codex/cli/) or [Claude Code](https://code.claude.com/docs/en/overview).
- Outbound connectivity to Discord. No inbound HTTP endpoint is used.

On Ubuntu:

```bash
sudo apt update
sudo apt install -y git tmux python3 util-linux
node --version
npm --version
python3 -c 'import sqlite3'
```

Install Node.js separately if it is absent or older than the supported version. Do not assume your distribution's default Node package is recent enough.

### 2. Create a Discord application

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and create an application.
2. On its **Bot** page, create or retrieve the bot token. Keep it private.
3. Enable **Message Content Intent**. Ordinary channel messages require it; this implementation does not require Presence or Server Members intents. See [Discord's gateway documentation](https://discord.com/developers/docs/events/gateway#message-content-intent).
4. Configure a **Guild Install** with the `bot` and `applications.commands` scopes.
5. Grant the bot **View Channels**, **Send Messages**, **Read Message History**, **Add Reactions**, **Attach Files**, and **Embed Links** in the channels you intend to use. Administrator permission is unnecessary.
6. Use the installation link to add the bot to your Discord server.

The [official Discord getting-started guide](https://discord.com/developers/quick-start/getting-started) covers application creation and server installation. Portal labels may change over time.

Enable **Developer Mode** in your Discord client, then copy your **User ID** and **Server ID**. The user ID identifies the owner who manages connections and approvals.

Use a private channel if your agent conversation contains private project information. The input allowlist does not prevent other channel members from reading the bot's replies.

### 3. Install and configure the relay

```bash
git clone https://github.com/tie-pilot-qxw/discord-tmux-relay.git
cd discord-tmux-relay
npm ci
npm run init -- --owner YOUR_DISCORD_USER_ID --guild YOUR_DISCORD_SERVER_ID
```

Replace both ID placeholders with the copied numeric IDs. The initialization command refuses to overwrite an existing configuration.

By default, runtime data lives outside the checkout:

```text
~/.local/share/discord-tmux-relay/
├── config.json     # owner, server, and channel-to-pane bindings
├── discord-token   # bot credential
├── state.json      # transcript cursors and deduplication state
└── relay.lock      # service instance lock
```

Save the bot token using a hidden Bash prompt, rather than putting it into a command or shell history:

```bash
relay_data_dir="${RELAY_DATA_DIR:-$HOME/.local/share/discord-tmux-relay}"
mkdir -p "$relay_data_dir"
chmod 700 "$relay_data_dir"
(
  umask 077
  read -r -s -p 'Discord bot token: ' relay_bot_token
  printf '\n'
  printf '%s' "$relay_bot_token" > "$relay_data_dir/discord-token"
  unset relay_bot_token
)
chmod 600 "$relay_data_dir/discord-token"
```

`RELAY_DATA_DIR` may point to another **absolute** directory. Set it consistently for initialization, token storage, foreground startup, and service installation.

### 4. Start a model in tmux

Connect to your server using your normal terminal or SSH client. For a new pane:

```bash
tmux new -s project-chat
cd /path/to/project
codex
# Or run: claude
```

If you already have a running model in tmux, keep using that pane. There is no need to launch a replacement. Detach from tmux with `Ctrl+B`, then `D`; this leaves the process running.

### 5. Start the relay

For an initial foreground check:

```bash
npm start
```

Wait for the relay's ready message. If configuration is missing, the token is invalid, or Message Content Intent is not enabled, fix that before installing the service.

To run continuously, stop the foreground relay with `Ctrl+C`, then:

```bash
npm run install-service
systemctl --user daemon-reload
systemctl --user enable --now discord-tmux-relay.service
journalctl --user -u discord-tmux-relay.service -n 50 --no-pager
```

The generated unit records the current Node executable and checkout path. Run the installer again after moving the checkout or changing that Node installation. Run only one relay instance for this bot/configuration.

If your administrator allows user services to run after logout, enable lingering:

```bash
sudo loginctl enable-linger "$USER"
```

Lingering keeps the relay service available. It does **not** recreate tmux sessions or restart models after a machine reboot.

Without `systemd --user` (for example inside a container), `./start-relay.sh` runs the relay in a detached tmux session named `discord-relay`. It holds a `flock` on `relay.lock` in the data directory so only one instance runs, and restarts the relay 5 seconds after it exits. Stop it with `tmux kill-session -t discord-relay`.

### 6. Connect a channel

Create a text channel and invoke **`/connect`**. Select the tmux pane that should receive its messages. The picker displays each pane's location and working directory.

Use the **Connect terminal** button whenever you need to reopen the picker. The public distribution uses English commands, buttons, and status messages.

Once connected, any member who can post in the channel can start a message with a Discord mention of the bot. The Relay includes the Discord username and user ID when it passes a guest's message to the model. A ✅ reaction means the relay completed its paste-and-Enter operation.

Use **`/status`** to inspect the binding. Use `/connect` again to select a different pane. A new channel stays inactive until you explicitly connect it.

Use **`/disconnect`** under your bot to stop forwarding in the current channel. The tmux session keeps running and existing Discord messages remain available. Use `/connect` to attach again. Each bot in a shared channel has its own connection.

By default the relay serves only the configured server. Set `"allowAll": true` in `config.json` to serve every server the bot has joined; `/connect`, `/status`, and `/disconnect` are registered in each one, and connections and approvals stay owner-only. When other bots address this bot `maxBotTurns` times in a row in one channel (default 8), the relay pauses bot input there until a human mentions it again. Restart the relay after changing either key.

## Daily use

| Action | What happens |
| --- | --- |
| Send a message from Discord | Discord takes priority: the relay clears the unsent terminal draft, verifies the composer, then pastes and submits your new text. |
| Type directly in the terminal | New visible conversation messages can also appear in Discord. |
| Switch native model sessions in the same pane | The relay follows once it can identify the selected session. |
| Exit a model, switch its login account, and restart it in the same pane | The relay waits for a supported foreground model, then reconnects. |
| Kill or recreate a tmux pane | Use `/connect` to select the new pane. |
| Restart the machine or tmux server | Recreate the desired terminal and reconnect through `/connect`. |
| Stop the relay | The models and their background work continue independently. |

For several projects, use several channels and panes. A single directory can have multiple panes and model conversations. Separate channels can therefore represent separate conversations within the same directory.

One pane can be connected to only one channel at a time in this implementation. To use a different pane, change the channel's connection through the picker.

### History and delivery semantics

Each native assistant message gets a visible reply heading. If formatting splits it into several Discord messages, every part carries the same reply number and its position. Reply numbers persist across relay restarts and connection changes within the channel. They identify individual native messages, not an entire multi-message agent turn. Existing Discord history is not reformatted retroactively.

### Send a message to another Claude Code relay

Add both bots to the same Discord channel and give them permission to read and send messages there. In Discord's slash-command picker, select `/connect` under your own bot and choose your tmux pane. The other owner does the same under their bot. Each relay saves its own binding for the channel.

Ask Claude to start its reply with the other bot's Discord mention, followed by the message. A leading `@username` also works when it uniquely resolves to a bot with access to the channel. The receiving relay forwards that explicitly addressed message to its Claude Code terminal. Every follow-up needs a new leading mention.

For older relay bots that suppress notifications, the mention can start its own paragraph in the first numbered reply. The receiving relay waits for the rest of the numbered reply and restores tables from their attached Markdown source files. If a part or its source is missing, it marks the first message with ⚠️ and leaves the terminal alone.

With both relays updated, long replies and replies containing tables travel as a single Markdown attachment addressed to the other bot. The sender also posts a rendered preview in the channel. The receiver saves the Markdown under its private `peer-inbox` and sends Claude a short prompt pointing to that file. The Markdown source may be up to 256 KiB. A forwarded message receives a check-mark reaction when the terminal submission completes.

When Claude folds an inline bot message into a paste placeholder, the relay repeats the same paste once to expand it and checks the visible draft before submitting.

An Antigravity CLI (`agy`) pane can receive peer messages too. The relay refuses while agy is busy (its footer reads `esc to cancel`) or while the composer holds a draft, and accepts agy's folded `[Pasted text #N <count> chars]` draft only when the count equals the message's code points.

- A new binding starts forwarding from the time it is connected. It does not import the entire old native conversation.
- Existing Discord messages remain when you switch the connection. That channel can therefore contain several native sessions over time.
- The relay follows new visible user/assistant messages, not every terminal screen update, reasoning event, tool call, or internal agent notification.
- The native transcript remains on the server and is the authoritative source for full model history.
- Delivery cursors and input hashes reduce duplicates during normal restarts. This is not a transactional exactly-once messaging system: a crash between sending a Discord message and saving its cursor can repeat output.
- Failed state writes do not poison later saves. The relay checks storage before polling and retries checkpoints even when the transcript is idle. Storage notices clear only after polling and checkpointing succeed. A graceful service stop drains active channel work and attempts a final checkpoint; storage must be writable for that checkpoint to succeed.
- Input blocked while the model is absent, unidentified, or in an unsupported UI state is not queued for automatic replay. Check the terminal before resending an input whose delivery is uncertain.

Discord input replaces unsent terminal drafts, including multiline drafts. The relay uses editing shortcuts and checks the result before submitting. It waits for slow terminal repaints and tracks blank-line removal as progress; an already blank Claude composer needs no clearing keys. Default journal logs contain layout counts only; optional private input diagnostics are described below. It does not send Escape or Ctrl+C to clear input, interrupt a running task, or answer an approval dialog. Custom keymaps or an unrecognized composer may prevent clearing; in that case the new message is not submitted. This policy applies to Discord messages from both mobile and desktop clients. The relay does not preserve a copy of the overwritten draft.

- A new binding starts forwarding from the time it is connected. It does not import the entire old native conversation.
- Existing Discord messages remain when you switch the connection. That channel can therefore contain several native sessions over time.
- The relay follows new visible user/assistant messages, not every terminal screen update, reasoning event, tool call, or internal agent notification.
- The native transcript remains on the server and is the authoritative source for full model history.
- Delivery cursors and input hashes reduce duplicates during normal restarts. This is not a transactional exactly-once messaging system: a crash between sending a Discord message and saving its cursor can repeat output.
- Failed state writes do not poison later saves. The relay checks storage before polling and retries checkpoints even when the transcript is idle. Storage notices clear only after polling and checkpointing succeed. A graceful service stop drains active channel work and attempts a final checkpoint; storage must be writable for that checkpoint to succeed.
- Input blocked while the model is absent, unidentified, or in an unsupported UI state is not queued for automatic replay. Check the terminal before resending an input whose delivery is uncertain.

Discord input replaces unsent terminal drafts, including multiline drafts. The relay uses editing shortcuts and checks the result before submitting. It waits for slow terminal repaints and tracks blank-line removal as progress; an already blank Claude composer needs no clearing keys. Default journal logs contain layout counts only; optional private input diagnostics are described below. It does not send Escape or Ctrl+C to clear input, interrupt a running task, or answer an approval dialog. Custom keymaps or an unrecognized composer may prevent clearing; in that case the new message is not submitted. This policy applies to Discord messages from both mobile and desktop clients. The relay does not preserve a copy of the overwritten draft.

### Optional input-failure diagnostics

Set `"inputDiagnostics": true` in the relay data directory's `config.json` and restart the relay to diagnose composer detection or draft-clearing failures. This is disabled by default.

On a failed send, `diagnostics/input-failures.jsonl` records the detected composer text and bounded surrounding border lines, Unicode code points, before/after clearing observations, cursor position, pane size and tmux mode. It does not capture the full terminal history or the outgoing Discord message. Successful attempts do not write diagnostic files. Credential-like strings pass through the relay's existing best-effort redaction.

Records include the first and most recent observations (up to 12). Text fields are truncated, and the log rotates at 1 MiB with one previous file. The directory is restricted to its owner (`0700`) and files use `0600`. The service journal contains only a diagnostic ID and agent/pane identifiers. The diagnostics directory is ignored by Git; do not publish it as part of a bug report without reviewing its contents. Disable the option and restart when investigation is complete.

### Model-specific avatars

The [avatar gallery](assets/avatars/README.md) includes a dual-character server icon, Claude and Codex portraits, and the saved design variants with previews. Download individual PNGs there, or use the selected `assets/avatars/server.png`, `assets/avatars/claude.png`, and `assets/avatars/codex.png` files.

Optionally set `"modelAvatars": true` in the relay data directory's `config.json`, and put your two PNG portraits in `avatars/claude.png` and `avatars/codex.png` under that same data directory. Grant the bot **Manage Webhooks** in the connected channels and restart the relay.

Assistant replies then use separate bot-owned incoming webhooks named `Relay · Claude` and `Relay · Codex`, with display names Claude and Codex. The selected identity follows the model detected in the bound tmux pane, including switches within the same channel. Other channels and older messages keep their own identity. System notices, terminal-user echoes, and connection controls still come from the original bot. Threads use their parent channel's webhook. No extra model process is started.

The relay reuses its own matching webhooks across restarts; webhook tokens are held in memory and are never written into configuration or logs. If setup lacks permission or an avatar file, replies fall back to the ordinary bot. A network error during sending is not immediately resent as a bot message because delivery may already have occurred. To change a portrait later, edit that relay webhook's avatar in Discord's channel Integrations settings.

### Tables and formulas

Pipe tables are rendered as PNG attachments so phone clients cannot reflow the columns. Tap an image to enlarge and pan. Long tables are paginated with repeated headers; exceptionally tall rows continue on the next page. Each table also includes its complete `.md` source for copying. Code examples are left unchanged. This is not an inline scrollable widget.

Install a font covering your content on the relay host (for Chinese on Ubuntu: `sudo apt install fonts-noto-cjk`). Rendering uses Noto Sans Mono CJK SC with a monospace fallback. Oversized tables or rendering failures retain the complete source attachment. TeX inside table cells is currently displayed as source text; formulas outside tables are rendered as described below.

TeX delimited by `\[ ... \]`, `$$ ... $$`, `\( ... \)`, or recognized `$ ... $` is rendered as PNG attachments. Tap the attachment to enlarge it on a phone. Inline formulas become separate image attachments rather than true inline typography. Code examples are left alone, and unsupported or oversized expressions fall back to readable TeX source. Not every TeX package is supported.

Rendering happens locally. Table and formula rendering make no model calls and send no content to third-party rendering services. The resulting image is uploaded to Discord as part of the requested reply.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| The bot is online but ignores text | Check the configured owner/server IDs, Message Content Intent, channel access, and whether `/connect` has been completed. |
| `/connect` is missing | Verify the app was installed with `applications.commands` and that the relay completed startup. Commands are registered for the configured server. |
| No terminal appears | Run tmux under the same Linux user and default tmux socket as the relay. This version does not discover custom socket names. |
| The pane appears as waiting for a model | Start Codex or Claude Code in that pane, or return it to the foreground. |
| Input is blocked by a dialog or failed draft replacement | Ordinary drafts are overwritten automatically. Handle native approval dialogs separately; check custom editor keybindings if clearing cannot be verified. |
| Codex pauses while identifying a session | Use a unique native thread name and keep the default title fields containing the thread name. Update the adapter if the CLI's title or transcript format has changed. |
| Storage error such as `ENOSPC`, `EDQUOT`, or `EIO` | Check free space, inode availability, quota, and filesystem health at the relay data directory. Restore writable storage; the relay retries automatically. Reconnecting the pane does not fix storage. Inputs blocked before submission are not automatically replayed. |
| A terminal restart does not reconnect | Check whether the pane or tmux server was recreated; select it again with `/connect`. |
| A formula is shown as source | Inspect its delimiters and TeX syntax, then run `npm test`. Unsupported commands or renderer limits trigger the fallback. |
| Old conversation history is absent | Expected for a new binding; the relay does not backfill entire sessions. |

```bash
systemctl --user status discord-tmux-relay.service
journalctl --user -u discord-tmux-relay.service -n 100 --no-pager
tmux list-panes -a -F '#{session_name}:#{window_index}.#{pane_index} #{pane_id} #{pane_current_command}'
```

Review logs locally before sharing them. Do not post your bot token, configuration, native transcripts, or process environments in an issue.

### Docker

Docker-hosted agents are not supported automatically. The relay needs access to the same tmux socket, process namespace, and native session files as the model. A host relay cannot reliably infer these through an arbitrary container boundary. This repository does not include a container adapter; validate an isolated deployment in the same environment before relying on it.

### Account changes and shell access

Log out and log in through the native model CLI, then restart that CLI in the connected pane as needed. The relay does not store or switch Codex/Claude credentials.

Channel text is sent to the model's input box, not executed directly by a shell. The model can still run commands according to its own permissions and approval settings. This relay does not add an operating-system sandbox or make an unsafe model configuration safe.

## Development and verification

```bash
npm ci
npm test
```

The tests exercise session-title selection and ambiguous matches, connection-picker guards, transcript cursors and deduplication, table pagination, and formula rendering. They use fixtures, do not contact Discord, and do not launch a model. Python 3 is required for the session adapter tests.

Important files:

| File | Responsibility |
| --- | --- |
| `bridge.mjs` | Discord events, channel queues, transcript polling, and output delivery |
| `connections.mjs` | Pane selection and persistent bindings |
| `terminal.mjs` | Foreground process checks and literal tmux input |
| `current-session.py` | Read-only native session identification |
| `follow.mjs` | Session transitions and transcript cursor adoption |
| `chat.mjs` | Visible conversation extraction and basic credential-pattern redaction |
| `format.mjs` | Table formatting and message splitting |
| `math.mjs`, `math-render.mjs` | Bounded local formula rendering and fallback |

The current Codex adapter reads `state_5.sqlite` and matches the pane title against session metadata. It handles known spinner/approval decorations and refuses ambiguous matches. The Claude adapter reads per-process session metadata and project JSONL files. The Antigravity CLI (`agy`, verified with 1.5.20) adapter needs no hook or settings change: the `agy` process keeps `presence/<conversation>.lock` open for the conversation it shows, which follows new conversations, `/clear`, and `/resume`, and the relay reads that conversation's `brain/<id>/.system_generated/logs/transcript_full.jsonl`. Input clearing never sends `Ctrl+K` (agy: approve subagent) or `Ctrl+D` (exit). Only one-time agy permission choices (`Yes, run command`, `No, cancel`, …) are offered as buttons; persistent "always allow/deny" options are never selected. These are implementation details of the native clients, not stable public APIs.

Basic redaction is best-effort and is not a data-loss-prevention system. Anything visible in a forwarded conversation should be considered shared with Discord and the members who can access that channel.

## Updating or stopping

```bash
git pull --ff-only
npm ci
npm test
systemctl --user restart discord-tmux-relay.service
```

To stop automatic forwarding:

```bash
systemctl --user disable --now discord-tmux-relay.service
```

Stopping or restarting this service does not stop the model or its tmux pane. Runtime state lives outside the repository; do not delete it during an ordinary update.


### Claude prompt suggestions and draft detection

Prompt suggestions can remain enabled. The relay reads terminal styling along with cursor position, rather than treating every visible word as editable input. It recognizes a suggestion only when the bounded main composer contains entirely dim text and a stable, visible cursor is at the empty input position. A real prefix, an accepted suggestion, an agent picker, an inactive composer, or ambiguous cursor state is not treated as a suggestion. The final pre-send check also handles a suggestion that appears after the draft was cleared.

Input diagnostics include bounded style metadata so a changed terminal theme or renderer can be investigated. Unknown styling remains conservative; the relay does not whitelist suggestion words or automatically replay failed messages. This feature does not change Claude's settings.


When a stable, visible cursor is inside the main Claude composer, dialog keywords in earlier conversation text or the draft itself do not count as a modal. Footer controls still block input. Without positive composer-focus evidence, the conservative whole-screen check remains. Private failure diagnostics include the matched rule, row, and a bounded excerpt, so a dialog warning can be traced to the text that triggered it.


### Answer terminal approvals from Discord

For supported Claude/Codex/agy numbered Yes/No permission dialogs, the bot posts the visible terminal context and **Yes** / **No** buttons in the connected channel. Longer context is attached as `terminal-approval.txt`. Review that context before choosing. Only the configured owner can click; the bot never chooses automatically or exposes an always-allow option as Yes.

Cards expire after ten minutes or when the process, session, pane binding, or prompt changes. Selection is rechecked before navigation and before confirmation. Used cards cannot submit twice; cards from a previous relay process are invalid. A confirmation reports the key submission, not whether the approved command later succeeded. Normal messages remain blocked while a permission dialog is open; resend them separately after resolving it.

Only recognized numbered permission dialogs are supported. Workspace trust, login, arbitrary questionnaires, and unknown layouts stay in the terminal. If a card expires, the next poll posts a fresh card when the same supported approval is still visible. The relay does not change model permission settings or restart models.

Tests: `npm test`; on a Linux host with tmux, `npm run test:tmux-approvals` exercises Yes and No in an isolated fake terminal without running a model or approving a real operation.


### Send a custom reply to a Claude questionnaire

When Claude displays a numbered question with its free-text or chat option and cancel hint, the connected channel shows a **Custom reply** button. Edit the suggested message in the form or send it as written. On submission, the relay checks that the same question is still open, cancels that questionnaire, waits for the main input, and sends your text into the same conversation. This also leaves any partially completed questionnaire. Keep using the terminal to submit structured selections.
