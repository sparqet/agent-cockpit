<div align="center">

# Agent Cockpit

**A wall of small live windows, one per AI coding agent.**<br>
See each one move forward, talk to it, enlarge it with a click.

![The wall: two features with their agents side by side, then the sessions that await you, those at work and those at rest](docs/wall.jpg)

</div>

Running several agents at once means switching between windows to find out which one is done and which
one is stuck. Agent Cockpit puts them all on one local page, the ones that need you first.

- **Catch up.** One button, with the number of sessions that await you. It shows them one after the other,
  each with its question and its ready answers. Press <kbd>1</kbd>, <kbd>2</kbd> or <kbd>3</kbd> to answer, write
  or dictate something else, or press <kbd>→</kbd> to skip: the next one comes. An answer chosen that way leaves
  after five seconds, so <kbd>Cmd</kbd>+<kbd>Z</kbd> takes it back.
- **Dozens of sessions on one screen.** <kbd>C</kbd> gives each session one line: its state, its name, and what it
  awaits from you. Those at rest fold away by themselves.
- **Side by side.** Up to four discussions on one screen, each with its message box. <kbd>B</kbd> opens them, or
  the button of a feature opens those of its sessions; <kbd>Alt</kbd> and a digit go from one to the other.
- **Anything in a few letters.** <kbd>Cmd</kbd>+<kbd>K</kbd> goes to a session, writes to it from where you are, puts it
  away or off, starts an agent, or does what the buttons of the page do.
- **One glance per window.** What the work is for, where it stands, what is awaited, and what you have to do, in
  the agent's own words. No invented percentage.
- **Answers ready to send.** The agent's proposed replies wait in the box: <kbd>Tab</kbd> takes one,
  <kbd>Tab</kbd> again the next, <kbd>Enter</kbd> sends it.
- **You see that it was received.** Once your message leaves, the window says so and the agent's own mark moves,
  as in its application, until the agent starts. In the enlarged window a line under the conversation says what
  the agent is doing and for how long.
- **Nothing you write is lost.** What you started writing is the same in the small window and in the enlarged
  one, and survives a reload. In an empty box, <kbd>↑</kbd> brings back the messages you sent.
- **From one session to the next.** <kbd>Alt</kbd>+<kbd>↓</kbd> and <kbd>Alt</kbd>+<kbd>↑</kbd> go from an
  enlarged session to its neighbour on the wall. Each answer and each block of code has its copy button.
- **You decide what is finished.** An agent that stops running is ready for more; it leaves the wall when you
  press **Finished**, and **Undo** brings it back if that was a slip. Stopping an agent asks twice.
- **It tells you what goes on.** A service that stops answering is named in the top bar, the tab shows a dot
  when a session awaits you, and what you ask for either happens or says why it did not.
- **Your managers first.** When a Claude session gives work to Capy threads, or opens other sessions in Claude
  Desktop, they are listed in its window, the ones that await you first. The window stays under way until they
  finish, and awaits you when one of them does. Click one to read it and answer it; its enlarged window names the
  session that opened it.
- **Each window has its place.** Nothing that happens in a window moves it: the latest session comes first, until
  you drag a window by its title to where you want it. The window you read or write in stays where it is, even
  when its agent starts or stops, and for a minute and a half after you sent it a message. A window that does
  change group glides there.
- **Windows of the size you want.** Drag the corner of a window: wider, taller, smaller. A small one keeps the
  subject and what you have to do; a large one shows the discussion beside the summary, or under it.
  Double-click the corner to give the window back its own size.
- **One frame per feature.** Drop a window on another one to put both under a feature, or drag it into a feature,
  or onto **New feature**. Its sessions stay side by side under a large name. Click the name to change it.
  A feature goes away with its last session, or at once with its folder button, which leaves its sessions on the wall.
- **Steer a whole feature.** Its **+** starts an agent already filed in it, its eye shows it alone on the wall,
  and one message can go to several of its agents: each receives it, those at work once they have finished.
- **Prepare what comes next.** While an agent works, write the next message and press
  <kbd>Cmd</kbd>+<kbd>Enter</kbd>: it leaves by itself once the agent has finished. If the agent asks you
  something first, the message waits. One that could not leave stays there and says why.
- **Later.** The clock puts a session aside for an hour, until tomorrow, or until another one stops. It leaves
  **Your turn**, then comes back by itself.
- **What is new.** A dot marks the windows that moved since you last looked, and a line in the discussion shows
  where you had stopped reading.
- **Answers made to be skimmed.** Titles and stressed words stand out, a long block of text is cut between two
  sentences, and its first sentence is in bold when its author stressed nothing. Not a word is added, removed or
  moved, and no model is called.
- **Claude's cloud sessions too.** They show on the wall like the others, with a small cloud: where they stand,
  their questions and the answers prepared for them, their discussion, and a box to write to them.
- **Names you choose.** The pencil renames a session. A Claude session is renamed with Claude's own command, so
  Claude Desktop shows the new name too; it calls no model. Other agents' sessions are renamed in the cockpit.
- **Filters that add up.** Pick one or several agents, one or several projects. Fold what you do not need.
- **Follow several discussions at once.** Send a message from a small window and it shows the discussion in
  place of its summary: your message, then what the agent says and does, as it comes. Answer from there.
  **Summary** puts the summary back; the discussion icon of a window shows its discussion without sending.
- **Your voice, without leaving the page.** The microphone of every window, whatever its agent, uses Claude
  Code's own dictation: click it, speak, click again, and your words are written in the box. Nothing leaves
  until you press <kbd>Enter</kbd>. <kbd>Esc</kbd> forgets what you were saying.
- **All your sessions beside the one you read.** An enlarged session has the wall as a list on its left: one
  click shows another. Long runs of actions are folded into one line, so that you read what the agent said.
- **Enlarge.** Click a window: it grows from its place and shows the whole conversation, or the agent's real
  terminal. A new answer is written out as it would be in Claude. One thin line unfolds the summary shown on the
  wall, and asks for a fresh one.
- **Any agent.** Claude, Codex, Gemini, Amp, OpenCode, Copilot, Cursor, Capy, or any command you add.
- **No extra cost.** Watching reads local files: no model is called. Only the card Claude writes for its window,
  if you turn it on, uses a few tokens.
- **Your subscription only.** Claude never starts from here with a billed API key.

<div align="center">

![Catching up: one session that awaits you, its summary unfolded, two answers ready to send](docs/review.jpg)

_**Catch up** shows the sessions that await you one after the other. The summary is unfolded here, with the answers ready to send._

![The compact wall: one line per session, with its state, its name and what it awaits](docs/compact.jpg)

_The compact view: one line per session, those at rest folded._

![Three discussions side by side, each with its message box](docs/side-by-side.jpg)

_Three discussions side by side, each with what it asks and its own message box._

![An enlarged window: conversation with a table, steps and sub-agents](docs/focus.jpg)

_An enlarged window: the whole conversation, the steps and the sub-agents at work._

</div>

The pictures show an invented workspace. `npm run demo` opens it on your computer, without reading anything real.

## Install

You need macOS, [Node.js](https://nodejs.org) 22.18 or later, and at least one agent.

```bash
git clone https://github.com/sparqet/agent-cockpit.git
cd agent-cockpit
npm install
npm start
```

`npm start` opens the page in your browser. To start it from Spotlight or the Dock instead:

```bash
npm run build && npm run install-app
```

This adds **Agent Cockpit** to `~/Applications`. The app runs this folder, so keep it where it is.

To update, run this in the folder. A cockpit that already runs is replaced, unless one of its agents is at work:

```bash
git pull && npm install && npm start
```

The first time, press **Connect Claude**: Claude Code opens its own sign-in page. The cockpit never sees
your password or your tokens.

## What works with each agent

|                                | Claude Code | Codex                 | Capy                | Other agents |
| ------------------------------ | ----------- | --------------------- | ------------------- | ------------ |
| Existing sessions appear alone | ✅          | ✅                    | ✅                  | –            |
| Live activity                  | ✅          | ✅                    | ✅ every 45 seconds | ✅ screen    |
| Steps done and left            | ✅          | ✅                    | its own sub-agents  | –            |
| Knows when it needs you        | ✅          | errors only           | ✅                  | –            |
| Start from the cockpit         | ✅          | ✅                    | ✅ in a project     | ✅           |
| Send from the small window     | ✅          | ✅ when it is stopped | ✅                  | –            |
| Summary with the four marks    | ✅          | –                     | ✅ once asked       | –            |
| Its real terminal              | ✅          | ✅                    | –                   | ✅           |
| Dictation with Claude's voice  | ✅          | ✅ when it is stopped | ✅                  | –            |

"Other agents" show their terminal screen in the small window and are answered in the enlarged one.

### One session, seen in two places

A message always goes into the session itself. The cockpit never makes a copy, because two programs writing the
same conversation lose messages.

- **Sessions that Claude Desktop knows:** the cockpit writes your message there and presses **Send**, as you
  would, while you stay on your page. Your keyboard and your clipboard are not used. It sends only when Claude
  shows that very session and its box holds exactly your message, then shows again the session that was open. If
  you left a draft there, nothing is touched. Claude comes to the front for a moment only when it was closed, or
  when the session is not in the list on its left.
- **Sessions waiting for a permission or an answer there:** press **Open** and answer in Claude Desktop.
- **Sessions held by another terminal:** the window shows their progress; answer in that terminal.
- **Claude sessions that nobody holds:** the cockpit resumes them in one of its own terminals.
- **Capy threads:** the message goes to the thread through Capy's own service. Capy reads it once its work
  under way is over. **New agent** opens a new thread in one of your Capy projects, on Capy's credits.

The first point needs macOS and its **Accessibility** permission, for the app that started the cockpit: your
terminal, or Agent Cockpit itself. macOS asks for it at the first message. It lets that app control others, so
you can remove it at any time in System Settings. Claude Desktop documents no way to receive a message from
outside: if a release changes its window, the cockpit says that nothing was sent.

To write from Claude in the sessions that run in the cockpit, turn on **Also write from Claude** in the
settings, or press **turn on sharing** under a conversation. They then use Claude Code's
[Remote Control](https://code.claude.com/docs/en/remote-control): they are open to Claude Desktop, claude.ai and
the mobile app too, and Anthropic keeps their transcript on its servers. It is off by default.

### Where the texts come from

The cockpit calls no model and makes nothing up. The best text for a window is one Claude writes for it. Press
**Turn on** when the cockpit offers it, and Claude starts its answers with a card, written for someone who has
forgotten everything about the work:

> - 📍 In the online shop, let customers be refunded for part of an order instead of all of it.
> - ✅ Partial refunds work and are tested, but customers do not have them yet: the update is not online.
> - ⏳ Paul is checking the text of the e-mail that customers will receive.
> - 👉 Tell me if I can put the update online: the shop stays open meanwhile.

The window shows that card with the same marks. It is always the latest one: Claude writes it again with each
answer, and after each step of a long piece of work, so there is nothing to refresh. The conversation in the cockpit leaves it out, so that you
do not read it twice; Claude Desktop shows all that Claude writes, the card included. A session with something
for you to do goes to **Your turn**, and is counted on **Catch up**.

Capy has no setting of that kind. **Ask for the summary** on a Capy thread sends the request with the way to
write the card, and asks Capy to start its next answers in that thread with it too. So one request is enough
for a thread, as long as Capy keeps to it.

**Ask for the summary** asks a session that has none yet to write it: one you have not written to since the
setting was turned on. When an answer came without its card, a thin line says that the card tells an earlier
state and offers to ask for a fresh one. Each counts as a message. When several resting sessions have no card, the cockpit offers to ask
them all, after telling you how many messages that sends; sessions at work are left alone.

This adds a [hook](https://code.claude.com/docs/en/hooks) to your Claude Code settings, which joins the request to
each message you send; the same switch in the settings removes it. It costs about 700 tokens per message on your
plan. Scripts that run Claude do not get it.

Without a card, a window shows your request, then what the agent announced while it works, or the summary or the
first sentences of its answer.

When Claude ends its turn with a question and buttons, the same buttons are in the window: one click sends the
answer. The message Claude Code suggests next is shown in grey: press Tab to take it. For sessions that run in Claude Desktop, press **Turn on** when the cockpit offers it: this adds a
[hook](https://code.claude.com/docs/en/hooks) to your Claude Code settings that hands over each suggestion, and
the same switch removes it. Suggestions count slightly toward your plan, as in any Claude Code window.

### Limits

- **A message that nothing follows** stops being shown as starting after five minutes. For Capy, which wakes up
  slowly, the cockpit reads the thread every 12 seconds during that time instead of every 45.
- **Not from the cockpit yet:** stopping a session that runs in Claude Desktop, answering its permission
  requests, and attaching a file or an image to a message. Press **Open in Claude** for these.
- **Claude cloud sessions** (claude.ai/code) are read from copies, for the projects you used on this computer in the
  last two weeks. The cockpit lists them every five minutes and has Claude Code bring a copy of their conversation
  (`claude --teleport`, the way Anthropic documents): every two minutes for one at work, every 20 seconds to a
  minute for one you read, and only while the page is open. It calls no model and leaves the cloud session alone. Claude Code would switch your folder to the branch of that session: macOS forbids it to write in your projects during the copy. An answer therefore appears once written, not word by word, and what Claude summed
  up in the cloud when its context was full is missing. Your messages go to the cloud session itself
  (`claude --cloud`). Of two sessions of a project with the same name, only the latest is shown.
- **Prepared messages** leave only while the cockpit runs.
- **Voice** needs Claude Code signed in with a Claude subscription, and the microphone permission for the app
  that started the cockpit: your terminal, or Agent Cockpit itself. The words appear when you stop, not while
  you speak, and the first use takes a few seconds: Claude Code starts.
- **Titles and end-of-turn states** come from files internal to Claude Desktop. If a release changes them, the
  cockpit falls back to what Claude Code reports.
- **Agents started here stop with the cockpit.** Closing the page is fine. Their conversations are kept and
  can be resumed.

## Settings

`~/.agent-cockpit/config.json`, read at start:

| Key        | Meaning                                                                       |
| ---------- | ----------------------------------------------------------------------------- |
| `port`     | Local port, 4400 by default                                                   |
| `sharing`  | `true` to write in the Claude sessions of the cockpit from Claude too         |
| `language` | Dictation language, such as `"fr"`; the system language by default            |
| `agents`   | Your own agents: `[{ "id": "aider", "name": "Aider", "command": ["aider"] }]` |
| `capy`     | Command of a Capy MCP server, or `null` to leave Capy out                     |
| `cloud`    | `false` to leave Claude's cloud sessions out                                  |
| `updates`  | `false` to stop asking the repository whether a newer commit exists           |

Claude Code dictates in the language it answers in. When you have not chosen one, the cockpit sets it for its
own windows; your Claude settings are not modified.

To dictate, the cockpit keeps one Claude Code that only listens: no tool, no connected server, and nothing is
ever sent to it, so no model is called. The cockpit holds its dictation key, then takes the words from its
prompt with Claude Code's own shortcut that opens a prompt in a text editor. Your audio goes to Anthropic for
transcription, as with any Claude Code dictation, which
[uses neither messages nor tokens](https://code.claude.com/docs/en/voice-dictation). That Claude Code is not
shown on the wall and stops after ten minutes without use.

Shortcuts: <kbd>Cmd</kbd>+<kbd>K</kbd> anything, <kbd>C</kbd> compact view, <kbd>B</kbd> side by side, <kbd>Tab</kbd> ready answer, <kbd>N</kbd> new agent, <kbd>/</kbd> search, <kbd>Esc</kbd> close,
<kbd>Alt</kbd>+<kbd>M</kbd> microphone, <kbd>Alt</kbd>+<kbd>↑</kbd> <kbd>↓</kbd> previous and next session,
<kbd>J</kbd> <kbd>K</kbd> or the arrows from a window to the next, then <kbd>Enter</kbd> to enlarge it,
<kbd>R</kbd> to write in it, <kbd>P</kbd> to pin it, <kbd>T</kbd> when it is finished, <kbd>L</kbd> to put it off, <kbd>?</kbd> all of them. The
settings menu shows the commit the cockpit runs, and the top bar tells when a newer one exists.

## Privacy and safety

- The server listens on `127.0.0.1` only, and requires a secret link that the launcher opens for you.
- Requests from other sites are refused.
- A few times a day, `git ls-remote` asks the repository this folder was cloned from whether a newer commit
  exists, to tell you that an update is there. Nothing about you or your sessions is sent, nothing is downloaded,
  and `"updates": false` turns it off.
- API keys, tokens and passwords are masked in conversations. Terminals show what the agent shows.
- The copies of your Claude cloud sessions stay in `~/.agent-cockpit/cloud`, readable by you alone. `"cloud": false`
  stops them; delete that folder to remove them.
- Agents' files are read, never written, except your Claude Code settings if you turn on the card
  Claude writes for its window, or the suggestions of Claude Desktop. To uninstall, turn both off, then delete this folder, `~/.agent-cockpit` and the
  app if you added it.
- Agents run with your own settings and permissions, as in a terminal.

## How it works

```mermaid
flowchart LR
  files["Conversation files<br>Claude, Codex"] --> sources
  live["claude agents --json"] --> sources
  capy["Capy MCP server"] --> sources
  sources["Sources<br>read only"] --> hub["Hub"]
  terminals["Terminals<br>agents started here"] <--> hub
  hub <--> page["Local page"]
```

- **Sources** (`src/server/sources`) turn each agent's own records into one common shape. File events drive
  them, and each file is read only from where the last read stopped.
- **Terminals** (`src/server/terminals.ts`) run the agents' unmodified programs, so each keeps its features.
- **The hub** (`src/server/hub.ts`) merges both and sends the page what changed.

To support another agent's history, add a source. To run one, add a command.

## Development

```bash
npm run dev:server   # server
npm run dev          # interface with live reload, on port 4401
npm run demo         # the cockpit on an invented workspace
npm run check        # types, lint, format, tests
```

Tests use a stand-in for Claude Code: they need no account and no network.

Agent Cockpit is an independent project. It is not affiliated with, or endorsed by, Anthropic, OpenAI, Capy or
any other maker of the agents it shows. Names and logos belong to their owners. Most logos come from
[Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT).
