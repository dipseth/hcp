# hcp: Human Context Protocol

Clickable cards between you and Claude Code, so a decision is a click instead of a paragraph. Claude asks freely, remembers what you've already told it, and holds messages to other people for your OK.

## Install

In a Claude Code terminal session (2.1.308 or later):

```text
/plugin install hcp --marketplace dipseth/hcp
```

From a shell: `claude plugin install hcp --marketplace dipseth/hcp`.

For every machine on your claude.ai account, add `dipseth/hcp` under **Customize > Plugins > Add > Add marketplace**, turn on **Sync automatically**, and add `hcp`.

Cards draw in the terminal, the desktop app's Code tab and VS Code. For claude.ai chat and Cowork, see [In Claude chat](#in-claude-chat).

hcp asks a small model yes/no questions as you work, so a Jev or Gemini key is worth adding (see [Keys and privacy](#keys-and-privacy)). Without one, the session's haiku answers.

## Cards

- **Ask**: options as buttons, with Claude's recommendation preselected, an optional draft, pictures and links. It can say what Claude is doing until you answer, so a question doesn't stall the work.
- **Handoff**: a step only you can do. An expired gcloud login or an MCP server that needs authorizing raises one by itself.
- **Share**: text for somewhere else. **Copy formatted** keeps bold, lists and links in Slack, mail or a doc.
- **Held call**: a message about to reach someone, with its exact content (see [Contact](#contact)).

Answer with **Send** (starts a turn), **Noted** (Claude reads it without replying) or **Later** (in 5 minutes during working hours, else 09:00 the next workday). **Send · don't ask me this again** keeps the answer for that project.

A choice that is hard to undo or reaches others always waits for you, and shows Claude's recommendation only after you pick.

## The pane

Open it with `/hcp`.

- **Mode**: **Pairing** (ask freely), **Heads-down** (one batched card, nothing reversible), **Away** (don't wait on you, send nothing out) or **Rest** (finish the step, start nothing).
- **Claude decided**: choices Claude made alone, with **Fine**, **Disagree** and **Change**.
- **Evidence**: the links decisions rest on: PRs, issues, runs, docs. Pin them or add your own.
- **Steers**: one-click corrections for the current run, learned from the times you stopped or redirected Claude in this project.
- **Reply**: quick answers and a message field. Drop an image or video on the field to send it.
- **✎ layout**: say how the pane should look, and Claude rearranges it.

| Command | Does |
|---|---|
| `/hcp [pairing\|heads-down\|away\|rest]` | Open the pane, or set the mode |
| `/hcp phone [on\|off]` | Also ask through Claude Code's question dialog, which reaches your phone over [Remote Control](https://code.claude.com/docs/en/remote-control) |
| `/hcp shadow` | Report on which choices needed asking |
| `/hcp clear` | Clear answered cards |
| `/nntr <note>` | Tell Claude something without a reply |
| `/later [30m\|2h\|9am\|tomorrow] <message>` | Send a message later, while the session is open |

Terminal keys, with the pane focused: `j`/`k` card, `1`–`8` option, `s` send, `x` dismiss, `h`/`l` slide, `o` open, `y`/`n` quick reply.

## Asking, without repeating

Claude is told to ask for your opinion whenever it could improve the work. What hcp cuts is repetition:

- **Say it twice and it sticks.** The second time you type a lasting fact or preference ("we can ssh to the Pi as admin"), later sessions in that project start with it, in your own words. Said in two projects, it applies to all of them.
- **Answered once is answered.** A card that an earlier answer in the project already settles goes back to Claude with that answer. You see "Not asked again: … → your answer", with **Ask me** to be asked after all. Anything shared, final, about right now, or in doubt is still asked.

The pane lists what it kept under 💡, each with **Forget**. It lives in `~/.claude/hcp/told.json`.

## Contact

Every tool call is sorted by who it reaches:

| Level | Meaning | What happens |
|---|---|---|
| **local**, **own** | This machine, or your own accounts | Runs |
| **shared** | Others could see it, such as `git push` | Runs, with a badge |
| **notifies** | A person gets a message | Held on a card until you approve it |

A call that would notify people goes through without a card when:

- **Nobody would be told.** For `gh issue` and `gh pr`, hcp asks GitHub who watches the repo and who is on the thread. Dry runs, test addresses (`example.com`) and your own addresses don't count either. Merges, releases and anything it can't read stay held. It can't see chat integrations or webhooks on a repo.
- **You just said yes to it** on an ask card. That covers the matching call once; a changed message or a new recipient is held.
- **Your Claude Code permission rules allow it.** A rule that asks leaves it to Claude Code's own prompt.
- **You allowed similar calls** from a card, for an hour or the day.
- **You've always sent calls like it here**: at least 5, none kept back, and this one looks no different. **↺ card next time** undoes that.

On a held call you can **Send**, allow similar ones, **Always here** (adds a permission rule to the project), **Save as draft**, **Edit** it in place, or say what to change. The first time, Send takes two presses, since a message can't be unsent.

## Pace

Claude may notice more work, but only you start it.

- A finished task ends the turn, with no "want me to also…". Landing the work (commit, PR, merge, deploy) gets one card.
- A card that goes past what you asked draws dark on light paper, with **Park for another session** first.
- **Parked** work waits as a quiet count. Claude's own ideas fade after three weeks; what you parked stays until you start or drop it.
- **What next?** answers once, when you press it, and often says to stop. **Look back** shows what you asked, what Claude decided alone, what went out and what's uncommitted.
- Tab suggestions are off until you turn them on. In VS Code, use its own setting, `claudeCode.promptSuggestions`.

## Keys and privacy

All keys are optional. Set them in the environment, in the plugin's settings (`/config`), or in `~/.claude/.env`; the first one found wins.

| Variable | For |
|---|---|
| `HCP_TYPESAFE_API_KEY` | Jev, the default judge |
| `HCP_GEMINI_API_KEY`, `HCP_GEMINI_MODEL` | Gemini's [Decisions API](https://aistudio.google.com/docs/decisions-api), with `"judge": "gemini"` |
| `HCP_LANGFUSE_PUBLIC_KEY`, `HCP_LANGFUSE_SECRET_KEY`, `HCP_LANGFUSE_BASE_URL` | Traces and scores in Langfuse |

- **What the judge sees:** outgoing calls the rules can't place, card titles, options and answers, and short messages you type. Token-like strings are redacted, and a message that seems to hold a password is never sent for the repeat check. The judge you didn't choose gets nothing.
- **First session:** hcp also reads back through the redirects it already saved, to find what you've said twice.
- **To send nothing to a judge:** set `"judge": "off"`. Rules still apply, and hcp stops learning from repeats.
- **What's kept:** hcp's records stay on your machine, under `~/.claude/hcp/`.

## Extending it

hcp reads `~/.claude/hcp.json` at session start, or the files in `HCP_EXTENSIONS` (joined by `:`, later ones win). Every key is optional:

```json
{
  "me": ["you@example.org"],
  "judge": "jev",
  "reach": { "mcp__groceries__*": "local", "mcp__teams__post_message": "notifies", "bash:^make release": "shared" },
  "protocol": ["- Share text usually goes to Teams; name no customers."],
  "services": {
    "glab": {
      "label": "glab (GitLab)",
      "fix": "glab auth login",
      "verify": ["glab", "auth", "status"],
      "command": "\\bglab\\b",
      "pattern": "glab auth login|not logged in|\\b401\\b"
    }
  },
  "tools": { "share": { "append": "Usually for Teams.", "properties": { "audience": "Teams channel or email." } } },
  "labels": { "copyRich": "Copy for Teams" }
}
```

- **me**: your own email addresses. A message to these alone isn't held.
- **judge**: `jev`, `gemini`, `haiku` or `off`. The first two fall back to haiku.
- **secondJudge**: `jev` or `gemini`, asked beside the judge when hcp files a choice by [area](docs/pipelines.md#how-areas-grow). Each choice's title and options then go to it too. Unset, the judge reads twice.
- **reach**: a tool name (`*` matches anything) or `bash:<regex>`, and its level. It beats the built-in rules and the judge.
- **protocol**: lines added to what Claude is told.
- **services**: logins whose failure raises a handoff. `pattern` matches the failed output, and `verify` is a read-only command that passes once the login works. `"runnable": true` lets the card start `fix` itself.
- **tools**, **labels**: wording on the tools and the copy button.

A malformed file is reported in a toast and skipped.

## In Claude chat

`chat/` is a small MCP server with the ask, share and handoff cards as an [MCP App](https://modelcontextprotocol.io/extensions/apps/overview), for Claude chat and Cowork. It stores nothing. Holding calls, steers, evidence and learning need Claude Code.

- **This computer only:** run `npm install && npm run build` in `chat/`, then add this under **Settings > Developer > Edit Config** in Claude Desktop:
  `{ "mcpServers": { "hcp": { "command": "node", "args": ["<path to>/chat/dist/stdio.mjs"] } } }`
- **Everywhere, phone included:** deploy `chat/` to Vercel and add `https://<host>/mcp` as a custom connector.

`npm run dev` previews the cards at `http://localhost:3456/`, and `npm test` checks the server. After editing `view/` or `hooks/markdown.ts`, run `npm run build` and commit `src/view.generated.ts`.

## Developing

Name the clone in `CLAUDE_CODE_PLUGIN_DIRS` in `~/.claude/settings.json`, or run `claude --plugin-dir <folder>`. Before a change lands, run `sh build/check.sh`: types, tests and manifest for the plugin and for `chat/`. CI runs the same on every pull request, with the newest Claude Code.

How hcp decides, how well it does, and what it logs: [docs/pipelines.md](docs/pipelines.md).
