# hcp: Human Context Protocol

Clickable seams between you and Claude, so a decision is a click instead of a paragraph. One shared surface, of many: a pluribus.

**Claude posts cards** (tools `mcp__hcp__ask`, `mcp__hcp__handoff`, `mcp__hcp__share`). They draw inline at the tool row and in the HCP pane:

- **ask**: options as buttons (single or multi), the recommendation preselected, an optional draft to approve, and a note field. A choice Claude marks `reversible: false` or `reach: shared|notifies` hides the recommendation until you pick, and so does a random 5% of low-stakes cards (see Decisions as evidence).
- **handoff**: a step only you can do. An expired gcloud/bq login in any Bash call raises one automatically, and Claude is told to stop retrying. **Run it** opens the browser login and then verifies with a bq dry run. **Put in prompt** fills `! <command>`. An MCP server that needs authorizing raises one too, the first time Claude searches for its tools; the pane also shows a 🔑 line while the engine lists any server as needing auth.
- **share**: text for somewhere else. **Copy formatted** puts HTML and plain text on the clipboard together, so bold, lists and links survive the paste into Slack, mail or a doc; **Copy plain** is text alone. A note asks Claude for a change.

Any card can carry **`links`**: the PR, issue, CI run, deploy, doc or thread the choice rests on. They draw on the card and go into the Evidence reel (below).

**Every answer has three deliveries:**

- **Send** starts a turn.
- **Noted** (NNTR) is a note Claude reads, mid-run if it's working, without replying.
- **Later** sends in 5 minutes during working hours (weekdays 08:00–18:00), otherwise at 09:00 on the next workday.

**From you to Claude:**

- **Mode**, which tells Claude how much to involve you until you change it:
  - **Pairing** (default): ask freely, with a card whenever a decision comes up.
  - **Heads-down**: batch questions into one card, keep updates to a line, decide reversible things without asking.
  - **Away**: don't wait on you. Take safe, reversible defaults, leave questions as cards, and make no outward-facing writes (issues, PRs, Slack, deploys) until you're back.
  - **Rest**: finish the current step, leave things tidy, start nothing new (see Pace).
- **Concise** toggle.
- **📱 Phone** switch, for when you're away from the screen that draws the cards (see On your phone).
- **Steers** sent mid-run, learned per project from the times you stopped or redirected Claude there (see Interrupts and steers). A project without enough history gets the defaults: Don't code yet, Check with me first, Narrow scope, Wrap up.
- **Quick replies:** Yes, No, Yes · NNTR, No · NNTR, 👀 Seen.
- **Message field** with Send / NNTR / Later.

**Pictures:**

- Claude passes `media` (image paths with captions, or a video) on any card. Up to 4 draw as a grid, more as **slides** with ‹ › and a note per slide that goes back with the answer. A video is sampled into 8 frames (ffmpeg), and **▶ Play** opens the original. Thumbnails are made with `sips` under `$TMPDIR/hcp-media/<session>/`.
- The terminal draws them with its native image support (kitty, Ghostty, iTerm2 3.5+; elsewhere the caption shows). Desktop, VS Code and mobile draw them as an SVG thumbnail.
- **⤢ Full size** under every picture (cards, your attachments, **You sent**) opens the original: in VS Code, in the editor's own image viewer (the `code` CLI, else the app by name); elsewhere in the system viewer. The thumbnail itself can't take a click: on these surfaces only a button can, and a button holds text.
- **To send Claude a picture**, drop an image or video file into the message field (or type its path) and press Enter. It's attached with a thumbnail, then sent with your next message as paths Claude reads. A path in a card's note is attached the same way. Pictures you paste into the normal prompt box also show under **You sent**.

**Keys** (terminal; focus the pane with ctrl+x tab or `/hcp`, and Tab off a text field first): `j`/`k` next/previous card · `1`–`8` pick an option · `s` send/copy/done · `x` dismiss · `h`/`l` previous/next slide · `o` open · `y`/`n` quick Yes/No. New cards never take the focus.

**Commands:**

- `/hcp phone [on|off]`: the phone switch.
- `/hcp [pairing|heads-down|away|rest|clear]`: open the pane. Where no pane is placed, the inbox draws inline.
- `/nntr <note>`: tell Claude something without a reply.
- `/later [30m|2h|9am|14:30|tomorrow] <message>`: schedule a message.

Scheduled messages live as long as the session: closing it drops them.

## On your phone

Over [Remote Control](https://code.claude.com/docs/en/remote-control), hcp runs in the session on your machine, but the docs say what a mod draws shows only in the terminal there. Claude Code's own question dialog does reach the phone, and waits until you answer. With **📱 Phone** on (the pane's button, or `/hcp phone`), hcp asks there:

- **ask**: the title, detail, draft (up to 2,000 characters), links and option hints are the question; the options are its answers. More than four page through **More options…**. Words you type instead go back as your note.
- **handoff**: Done, Later or Can't.
- **Held calls**: who gets it and the whole content, then Not now, Send or Save as draft. One Send is enough here, since the dialog names the audience before there is anything to press. A call whose content was cut at 1,500 characters isn't offered: it waits for the card.
- **share**: no dialog; Claude also prints the text in its reply, in a code block you can copy.

The answer is the tool call's result, so Claude waits for you while a question is up. Closing the question leaves the card open on your computer, and Claude is told you may want to talk first. NNTR, Later on an ask, pictures and grants stay on the card. Answers given this way carry `via: "dialog"` in the ledger. Logins that hcp raises by itself (gcloud, MCP servers) still only raise a card.

## Evidence reel

The links a decision rests on shouldn't need scrolling back through the chat. The **Evidence** section at the top of the pane keeps them: clickable on every surface (an OSC 8 link in the terminal, an anchor on desktop and VS Code), with **⤢ Open** for terminals that don't draw links, each with its kind (github, jira, doc, deploy, email…), what it backs (`for c3`), and how it got there. Links arrive three ways:

- **Claude, on purpose.** `links` on an `ask`, `handoff`, `share` or `decided` call, with a `label` and a one-line `why`; or the `mcp__hcp__evidence` tool: `add` puts links in, `update` changes an entry by its id (a draft became a PR, a run was re-run) and shows `↻ was:` under it, `drop` retires one. Entries are `e<n>`, and Claude is told to refer to them by id rather than repeat the URLs.
- **Found in passing.** Every link in Claude's reply at the end of a turn, and the URLs that `gh`, `glab`, `vercel` and `git push` print (the PR just created, the deploy just made). The same place arriving twice is one entry; an explicit source outranks a found one.
- **You.** Type a URL and a few words into the reel's field: it's pinned at the top and Claude gets a note (`[HCP e4 · NNTR] The person added evidence…`) so it counts as key context.

The add-a-link field hides behind a small dim **+ link** until you want it (the layout spec can keep it open or drop it).

The reel shows pinned entries first, then what backs an open card, then what Claude or you put in on purpose, then what was found, newest first; the top 8 by default, **show all** for the rest. **📌 Pin** keeps one on top, **×** retires it. Retired and superseded entries stay dim under show all until **Clear stale**, so a change of course is visible, not erased. `/hcp clear` leaves the reel alone.

## Layout you describe

The pane's layout is a spec, not code: which sections draw, in what order, and a few options (the mode blurb, the reel's size, how its add field shows, its empty-state hint). The default puts the Evidence reel right under the cards waiting on you.

To change it, press the quiet **✎ layout** at the bottom of the pane and say what you want ("evidence first, hide steers, no blurb"). Your words go to Claude, which reads the current spec with `mcp__hcp__layout get` and writes the smallest change that does it with `set`. The pane redraws at once and the row shows what you asked for. **↶ undo** goes back one spec and **reset** to the default. The spec lives in `~/.claude/hcp/layout.json`, so it holds across sessions; a malformed one falls back to the default with a toast. The cards waiting on you can't be hidden.

## Pace: rest, park, look back

An assistant that always has a next idea never lets you stop. In hcp, Claude may notice more work, but only you pull it. Everything here is a click in the pane's **Pace** section; there is nothing to remember.

- **Rest is the default.** Claude is told that a finished task ends the turn: no "want me to also…", no menu of next steps. Landing the work you asked for (a commit, PR, merge or deploy) is part of it, so that gets one card. **☕ Rest here** goes further: finish the step, tidy up, start nothing.
- **Tab suggestions are off.** The dim guess in the prompt box is declined before it's generated. The **Tab suggestions** switch turns it on (kept in `~/.claude/hcp/pace.json`), and hcp still drops a guess that goes past what you asked. VS Code is the exception: its suggestions don't pass through plugins, so turn off its own setting, `claudeCode.promptSuggestions`. There the switch reads **Suggested sessions** and only decides where those go.
- **Work beyond the task looks different.** The `hcp-scope` pipeline (`hooks/pace.ts`) compares each ask card, and each choice Claude recorded alone, with your own words and answers this session. One that goes past them draws dark on light paper, with why, and **🅿 Park for another session** first. **It's part of this** clears the mark. Both presses score the run (`scope_right`). A doubtful or unjudged card is never marked. `node build/calibrate-scope.ts` runs labelled cards past the real judge.
- **Parked work waits quietly.** Claude's follow-up ideas (`mcp__hcp__park`), cards you park, and VS Code's suggested sessions (while Tab suggestions are off) go to one list per project, `~/.claude/hcp/parked/<project>.json`. It shows as a count until you open it. **Start in a new session** opens one with the prompt filled in and not sent; **Start here**, **Keep** and **Drop** do what they say. After three weeks untouched, an item fades from the list; the ledger keeps it.
- **What next? answers once, when you press it.** The `hcp-next` pipeline picks from hcp's records, never from a model's ideas: a card waiting on you, then unfinished work, then something to look back on, then a parked item that carries on from this. If none earns it, the answer is to stop.
- **↩ Look back** shows what you asked, what Claude decided alone, what went out, what's open and what git has uncommitted, from records, with no turn. **Ask Claude for its account** adds what it changed and didn't check, and tells it to propose nothing.

## Reach: calls that contact people

Every tool call is sorted by who it reaches: **local** (this machine), **own** (your accounts, nobody told), **shared** (others can see it), **notifies** (a person gets a message).

- **Your Claude Code settings come first.** Before anything is held, hcp asks Claude Code's own permission check (`$.tool.check`) what your settings say of the call. A rule that allows it (`Bash(gh issue *)` in your allow list) lets it through with no card. A rule that asks leaves it to Claude Code's own prompt, so you're never asked twice. Only a rule counts: the permission mode and the auto-mode classifier are not your word on that call.
- **notifies** calls are held. The call fails for Claude with "[hcp] Held … card r<n>", and a reach card shows the exact content and who it goes to. You can answer:
  - **Send**: Claude makes the same call again. That exact call runs once, and Claude Code doesn't ask permission a second time. A message can't be unsent, so the first press says who gets it and the second press sends, unless you've sent calls like it here before and kept none back: then one press sends.
  - **Send · allow similar 1h** or **… for today**: also opens a grant.
  - **Always here · `Bash(gh pr create *)`**: adds that permission rule to the project's `.claude/settings.local.json` (personal, not committed). Claude Code and hcp then both let calls like it through: one standing word, read by both.
  - **Save as draft**.
  - **Not now**.
  - **Edit** the content in place and press Enter (twice, as with Send): Claude makes the call with your text, and it runs without another card if the content matches.
  - Or tell Claude what to change.
- **shared** calls run with a badge on the tool row, for example `↗ git push · origin main · others can see`. **local** and **own** calls run untouched.
- **Your record stands in for a card.** Each answer is kept against its channel and scope (the repo the call names, else the project). Once you've answered at least 5 like calls and the cautious lower bound of your send rate is 0.65 or more (5 sends and nothing kept back gets there), and your last answer wasn't a keep, the next like call goes through with a "no card: you sent 5 of 5 like it in dipseth/hcp" badge. Jev reconciles it first: is this call unlike the ones you sent, or carrying sensitive content? Do your recent interrupts suggest you'd want to see it? Either one holds it. **↺ card next time** on the badge counts as a strong keep (three times a Send), so like calls get a card again. Draft, change, edit and not now count against the record; with no judge answering, the record never lets a call through.
- **A grant** lets later calls through without a card, until it expires. A call qualifies only when it uses the same channel (`gh issue comment`), reaches nobody outside the grant's audience, and the judge finds it the same kind of message with no new sensitive material. Anything less gets a card. The pane lists grants with a countdown and **Revoke**, and lists everything outward this session.
- **Claude reads the contract first.** The protocol and the descriptions of tools that notify people say so, so Claude makes the call and lets hcp ask, instead of asking twice.

How a call is sorted is a [decision pipeline](https://github.com/dipseth/decision-pipeline) (`hooks/reach.ts`): models estimate, code decides, your answers correct it later.

1. **Rules and your tags settle most calls with no network.** Examples: Read and Edit are local; `gh issue|pr comment`, mail and chat webhooks notify; `git push` is shared; an MCP tool named `send_*`, or one that sets an assignee, notifies. Quoted text and heredoc bodies are text, not commands: a commit message that says "mail", or its `Co-Authored-By` address, is neither a mail command nor an audience.
2. **Jev judges what the rules can't place**: an untagged MCP write, `curl -X POST`, `gh api -X`. It's one request of four yes/no questions, taking about 200 ms and costing about $0.00002. If Jev fails, the session's haiku answers the same questions. If nobody answers, the call is badged "reach unknown", not held.
3. **A code gate turns the probabilities into pass, badge, standing, grant or hold**, reading your settings verdict and your record. The thresholds are data, recorded on every run.
4. **Each card answer is feedback on the gate.** Run records and answers go to `~/.claude/hcp/ledger/<date>.jsonl`, so the thresholds can be re-tuned from the records alone.

The Jev key is `HCP_TYPESAFE_API_KEY`. hcp looks for it in the session's environment first, then the plugin's settings (`typesafe_api_key`), then its line in `~/.claude/.env`. It never appears on a card, in a prompt or in the ledger. Token-like strings are redacted before anything goes to Jev, and Jev sees only the channel, the audience and the content.

**Gemini can judge instead.** With `"judge": "gemini"` in `hcp.json` (see Extending it), every question Jev would get, for reach, surface and the pipelines Claude writes, goes to Google's [Decisions API](https://aistudio.google.com/docs/decisions-api) in its place: `POST /v1beta/decisions` with the model `gemini-decision-1`, the state as the shared input and the same yes/no questions, falling back to the session's haiku the same way. Like Jev it returns a calibrated probability per question and generates no text; it bills input tokens only ($0.10 per million, so a judgment costs about $0.00003, roughly twice Jev's). Nothing is sent to Jev while Gemini is the judge, and nothing to Gemini while Jev is. The key is `HCP_GEMINI_API_KEY` (plugin setting `gemini_api_key`), found in the same three places and sent in a header; `HCP_GEMINI_MODEL` (`gemini_model`) names another Decisions model. The ledger's `judgedBy` says who answered each run. The two judges are different models, so thresholds calibrated on one should be re-checked on the other: `node build/calibrate.ts tests/fixtures/reach-calls.json gemini` runs the fixtures through Gemini.

hcp pins the Jev version it judges with in `hooks/jev.ts` (`jev-1.16.0`), since the thresholds are tuned on one version. `HCP_JEV_MODEL=jev-1.14.0 node build/calibrate.ts` runs the fixtures on another version to compare.

Calibration on `tests/fixtures/reach-calls.json` (jev-1.16.0, 2026-12-17, thresholds unchanged from jev-1.14.0):
- **Reach:** 10/10 notifying calls held, with 1 false hold in 18 (creating a pull request).
- **Grants:** none passed that shouldn't have; 1–2 of the 4 that should pass were held at the edges, varying between runs.

jev-1.14.0 held the same calls on the same day. Its grant edge cases landed on the passing side in that run, and 1–2 of 4 were held when first calibrated (2026-10-26).

The same fixtures through Gemini's Decisions API (`gemini-decision-1`, 2026-12-10) give the same verdicts where it matters: 10/10 notifying calls held, the same 1 false hold in 18, no grant passed that shouldn't have, and 1 of the 4 that should pass held.

The sample is small, so treat the thresholds as a start and re-run `node build/calibrate.ts` as the fixtures grow.

## Decisions as evidence

Which choices should reach you at all? Today Claude decides that from prose. hcp is turning it into evidence, starting in shadow:

- **Every decision gets a record.** It reaches the ledger when it is made, so a choice you never answer still leaves a trace, and again when you answer, with the note you typed (redacted). An ask card, given a `kind` (`env-choice`, `library`), is one. So is a choice Claude makes itself and records with `mcp__hcp__decided`; the pane lists those under **Claude decided** with **👍 Fine**, **✋ Disagree** and a **Change** field. Disagree tells Claude to undo what it did on the strength of the choice and check with you. Change gives Claude your replacement and has it rework what was built on the old choice. A Fine can still become **Disagree after all**, which the record counts as an error the first review missed.
- **The surface pipeline** (`hooks/surface.ts`, a JSON spec) runs on each record. It reads the most similar past decisions, from this session and from the ledger's last 30 days. Jev answers which of them really are the same kind of choice, plus three facts about this one: reversible? affects others? are the options close? Code counts your record on the matching ones, at most 10, giving this session double weight. A Disagree counts as much as three Fines, and an override as much as two, because trust falls faster than it rises. Unanswered and dismissed cards are missing data, not agreement, and never count. Neither does a card that recommended nothing: its answer is recorded as `picked`, since there was no call of Claude's to keep or override, and it is no precedent and scores no pipeline (older ledger rows that called such an answer an override are read the same way). The gate reads the record's cautious lower bound (the 5% bound of its Beta posterior), not its average, so a kind earns tell or log only with enough evidence: about 10 kept calls in a row for tell. A gate then picks one of:
  - **ask**: a card before Claude acts;
  - **tell**: Claude acts, and you get a card to override;
  - **log**: recorded only.
- **Interrupts are context, not verdicts.** When you've stopped or redirected Claude lately in this project, Jev also reads those notes and answers whether they suggest you'd want a say on this decision; if so, it's asked. An interrupt never counts in the record as Claude getting something wrong.
- **New ideas get a way in.** With fewer than 5 precedents, the verdict is ask, and so it is when you went another way on the newest one like it. A fixed 10% of decisions are asked anyway, chosen deterministically, so the record keeps learning.
- **A floor no pipeline can lower.** A decision Claude marks `reversible: false` or `reach: shared|notifies` is asked whatever the champion or any challenger says. The floor is code outside the specs (`floorOf` in `hooks/surface.ts`), and the shadow record keeps what the pipeline wanted beside it.
- **Watching for rubber stamps.** Every answer records how long it took. `/hcp shadow` lists per kind: answers, median time, the share under 3 seconds, how often you kept Claude's call, and how many Fines were later reversed. It flags a kind where almost every answer is fast and agrees. The random 5% of ask cards with the recommendation hidden measure how much preselection sways you: the report compares how often you match Claude with and without it.
- **It changes nothing yet.** The verdict is recorded beside what you actually did, and your answer scores it: was asking needed? `/hcp shadow` shows how often it would have been right, how many cards it would have saved, and how often it would have skipped asking when you wanted a say. It earns control only through a pre-registered trial.

## Interrupts and steers

What you type right after stopping Claude, or while it works, is the clearest signal hcp gets of what a project needs. hcp keeps each one in `~/.claude/hcp/interrupts/<date>.jsonl`: when, the project, Claude's last words and calls (the calls Claude made, not a judgment of them), and what you said, redacted. `node build/backfill-interrupts.ts` reads your past transcripts for the same moments into `interrupts/backfill.jsonl`, so a project starts with its history.

They feed three things:

- **The reach and surface classifiers** read the project's newest notes as context (see above). Nothing is scored against Claude.
- **Steers per project.** The `hcp-steers` pipeline (`hooks/steers.ts`): haiku reads the project's last 40 redirects and drafts up to 6 one-click steers, each with the redirects it would have covered; code ranks them by how many recent redirects they cover and how often you've pressed them, drops one-offs, keeps the top 4, and fills with the defaults. It runs in the background at session start once a project has 3 redirects with words, and again after every 3 new ones; the set is kept in `~/.claude/hcp/steers/<project>.json`. The pane says when a set is learned.
- **Feedback on the steers.** A press is a `steer_used` score on the run that built the set. When you type a redirect, Jev checks it against the buttons on offer; one you could have pressed is a `steer_missed` score, a sign the label needs work.

## Pipelines Claude writes

`mcp__hcp__pipeline` lets Claude write decision pipelines as JSON specs against hcp's registry, using the same Jev, haiku, ledger and Langfuse ports:

- `describe` returns the contract, the registry and the champion as an example.
- `define` compiles a spec and saves it with an SVG diagram under `~/.claude/hcp/pipelines/<scope>/`. A spec with problems isn't saved; every problem comes back at once, for Claude to fix.
- `run` runs a saved pipeline; `list` lists them.

There are two scopes:
- **external**: a decision in your task, such as "is this release risky?".
- **internal**: a challenger to how hcp chooses what to ask. It runs in shadow beside the champion on every decision, and `/hcp shadow` compares the two.

## Observability

With `HCP_LANGFUSE_PUBLIC_KEY`, `HCP_LANGFUSE_SECRET_KEY` and `HCP_LANGFUSE_BASE_URL` set (in the environment, the plugin's settings or `~/.claude/.env`), every run, whether reach, surface, steers or one Claude wrote, is a Langfuse trace with a span per node. Every card answer is a score on that trace's root observation (`hold_needed`, `surfaced_right`, `steer_used`). Langfuse is best effort: the local ledger keeps everything regardless.

Traces use Langfuse's v4 (observations-first) ingestion: OTLP/HTTP JSON to `/api/public/otel/v1/traces` with `x-langfuse-ingestion-version: 4`, not the legacy `/api/public/ingestion`. Each run is built in memory and sent once when it ends, as complete spans: the root (`chain`) carries the run's input and output, decide and generate nodes are `generation`s with their cost, the rest `span`s, and the trace name, session (the pipeline's group), tags and user are copied onto every span so each observation filters alike. The root span's id is the first 16 hex of the trace id, which is how a score written later targets it. Scores go to `POST /api/public/scores`, which v4 keeps. Delivery is as before: one request per run in the background, no retries, failures dropped (the ledger has the run).

**Tags: finding one sort of run.** Langfuse filters on tags, so every run carries the ones a hand reader needs, on the trace and copied to each span:

| Tag | Means | On |
|---|---|---|
| `asked-person` | the person was asked: a held call's card, or a choice Claude put on an ask card | reach, surface |
| `decided-alone` | nobody was asked: hcp let the call through, or Claude made the choice itself (`mcp__hcp__decided`) | reach, surface |
| `route:<branch>` | what the pipeline said: `pass`, `badge`, `standing`, `grant`, `hold` for reach; `ask`, `tell`, `log` for surface (in shadow: what it *would* do) | all |
| `reach:<level>` | `local`, `own`, `shared`, `notifies`, or `unknown` when nobody could judge | reach, surface |
| `why:<slug>` | the gate rule that decided: `why:thin-precedent`, `why:explore`, `why:last-no`, `why:affects-others`, `why:hard-to-undo`, `why:contested`, `why:record`, `why:weak-record` | surface champion |
| `floor` | the fixed floor applies (hard to undo, or reaches others): asked whatever the pipeline says | surface |
| `judge:<who>` | who estimated: `jev`, `gemini`, `haiku`, `none` (nobody answered) or `rules` (nothing to ask) | every decide node |
| `hcp`, `reach` / `surface` / `steers` / `external`, `pipeline:<id>` | the family and the pipeline | all |

So "the choices Claude made without asking" is `surface` + `decided-alone`; "the ones it made alone that the champion would have asked about" adds `hcp-surface` + `route:ask`; "calls held for me" is `reach` + `asked-person`; "runs where Jev was down" is `judge:haiku` or `judge:none`. The tags come from three places the decision-pipeline core merges: the host (`runPipeline(..., { tags })`, here `surfaceTags(decision)`), a gate's verdict (`reachTags`, and the `tags` on each rule of the surface spec) and the decide port (`judge:`). A pipeline Claude writes can declare its own: top-level `tags` templates over the input and `tags` on a gate rule. The kind of a choice is deliberately not a tag: Claude coins dozens of kinds a month, which would bury the few tags above, and it is already the trace's session (`decision-<kind>`), so filter on the session for one kind.

### Keys on every host

The keys can't ship in this public repo, so `plugin.json` declares them as `userConfig`: `typesafe_api_key`, `gemini_api_key`, `gemini_model`, `langfuse_public_key`, `langfuse_secret_key` and `langfuse_base_url`, all optional. Claude Code asks for them once on each host where the plugin is enabled, or you can set them in `/config`. The three secret keys go in the system keychain, and the others in `settings.json` under `pluginConfigs.hcp.options`. For a cloud session on claude.ai/code, set the `HCP_*` variables in that environment's settings instead. An environment variable wins over the plugin's settings for the same key.

## Extending it for your environment

The base knows one watched login (gcloud/bq) and generic wording. An environment adds its own in a JSON extension file, without forking the code. hcp reads `~/.claude/hcp.json` at session start, or the files named in `HCP_EXTENSIONS` (paths joined by `:`, layered in order, a later one winning). Each key is optional:

```json
{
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
  "tools": {
    "share": { "append": "Usually for Teams.", "properties": { "audience": "Teams channel or email." } }
  },
  "labels": { "copyRich": "Copy for Teams" },
  "reach": { "mcp__claude_ai_GroceryTrack__*": "local", "mcp__teams__post_message": "notifies", "bash:^make release": "shared" },
  "judge": "jev"
}
```

- **protocol**: lines added to the rules Claude is told, after the base ones.
- **services**: CLIs whose expired login raises a handoff. `pattern` is matched, case-insensitively, against the failed Bash output; `command`, if given, must match the Bash command too; `fix` is what the person runs; `verify` is a read-only command that exits 0 once credentials work; `"runnable": true` lets the card's **Run it** start `fix` itself (only for logins that need no terminal). The same name as a base service replaces it. Claude's protocol and the handoff tool's description list every watched login.
- **tools**: per tool (`ask`, `handoff`, `share`), text appended to its description and replacement descriptions for its properties.
- **labels**: `copyRich`, the share card's formatted-copy button.
- **reach**: a tool name (`*` matches anything) or `bash:<regex>` against a Bash command, and the level hcp gives it: `local`, `own`, `shared` or `notifies`. A tag beats the built-in rules and the judge; a later file's tags win.
- **judge**: who estimates what rules and tags can't place: `jev` (the default) or `gemini`, each falling back to haiku; `haiku` alone; or `off` (rules and tags alone; unknown calls are badged).

A malformed file, or a named one that can't be read, is reported in a toast and skipped.

## Install

At the prompt of a Claude Code terminal session (2.1.308 or later), then `y` to add the marketplace and a scope:

```text
/plugin install hcp --marketplace dipseth/hcp
```

From a shell:

```bash
claude plugin install hcp --marketplace dipseth/hcp
```

To have it on every machine signed in to your claude.ai account, add `dipseth/hcp` as a marketplace under **Customize > Plugins > Add > Add marketplace** on claude.ai, turn on **Sync automatically**, and add the `hcp` plugin. It then arrives in Claude Code as `hcp@synced`. The cards draw in the terminal, the desktop app's Code tab and the VS Code extension; claude.ai chat and Cowork ignore mods. For those, see In Claude chat.

## In Claude chat

`chat/` is a small MCP server with the same three cards (`ask`, `share`, `handoff`) as an [MCP App](https://modelcontextprotocol.io/extensions/apps/overview), for Claude chat and Cowork on desktop, web and phone. Claude Code treats its tools as plain text, so use the mod there.

- **Send** hands Claude your answer as a message; Claude may ask you to allow it, or put it in your message box to send. **Note, no reply** leaves it as context for your next message. A choice marked `reversible: false` or `reach: shared|notifies` hides the recommendation until you pick, as in the mod.
- **What stays in Claude Code:** holding calls that contact people, steers, automatic login handoffs, the Evidence reel and the ledger. They hook Claude Code's own events, which a chat doesn't have.
- **Nothing is kept.** The server has no store and no sign-in: it returns a fixed line, and the card draws from the call's own arguments. What a card says does pass through it on the way.

Two ways to connect it:

- **On this computer only**, with nothing hosted: run `npm install && npm run build` in `chat/`, then add it to Claude Desktop's config (**Settings > Developer > Edit Config**) and restart the app:
  `{ "mcpServers": { "hcp": { "command": "node", "args": ["<path to>/chat/dist/stdio.mjs"] } } }`
- **Everywhere, phone included**: deploy the `chat/` folder to Vercel and add `https://<host>/mcp` as a custom connector in Claude.

`npm run dev` there previews the cards at `http://localhost:3456/` with a stand-in for Claude that prints what each press sends; `npm test` checks the server. `src/view.generated.ts` is built from `view/` and committed: run `npm run build` after editing the card or `hooks/markdown.ts`.

## Developing

Clone it and name the folder in `CLAUDE_CODE_PLUGIN_DIRS` in `~/.claude/settings.json`, or start a session with `claude --plugin-dir <folder>`. Run `claude plugin test` and `claude plugin validate` on the folder.

`hooks/vendor/dp.js` is the decision-pipeline core and zod, bundled with `build/bundle.sh <decision-pipeline checkout>` (after `npm install` there). A hooks module can only import its own files and has no Node, so `node:crypto` is swapped for a pure-JS shim. `hooks/vendor/dp.d.ts` types the parts hcp uses. `node build/calibrate.ts` runs the fixtures through Jev and prints what the thresholds would do.
