# How hcp decides

Each judgment in hcp is a [decision pipeline](https://github.com/dipseth/decision-pipeline): a model estimates, code decides, and your answers correct it later. The judge answers yes/no questions with a probability. A gate in code applies the thresholds. Every run and answer goes to `~/.claude/hcp/ledger/<date>-<writer>.jsonl` (each running hcp writes its own file, so sessions never undo each other's rows), so thresholds can be re-tuned from the records.

| Pipeline | Decides | In | Your feedback |
|---|---|---|---|
| `hcp-reach` | Does this call contact someone, and does it need a card? | `hooks/reach.ts`, `hooks/hears.ts` | Your answer on the card (`hold_needed`) |
| `hcp-settled` | Has an earlier answer already settled this card? | `hooks/told.ts` | Fine, or Ask me (`settled_right`) |
| `hcp-told` | Is this message a repeat of something lasting? | `hooks/told.ts` | Forget (`told_right`) |
| `hcp-scope` | Does this card go past what you asked? | `hooks/pace.ts` | Park, or "part of this" (`scope_right`) |
| `hcp-next` | What next, if anything? | `hooks/pace.ts` | Taken or closed (`next_taken`) |
| `hcp-steers` | Which steer buttons fit this project? | `hooks/steers.ts` | Presses and misses (`steer_used`, `steer_missed`) |
| `hcp-surface` | Should this choice be asked, told or only logged? **In shadow: it changes nothing** | `hooks/surface.ts` | How you answered (`surfaced_right`) |

When nobody can judge, each one does what it would have done without the pipeline: a card is shown, a message isn't kept, a call of unknown reach gets a badge.

## Reach

1. **Rules and your tags** settle most calls with no network. Quoted text and heredoc bodies are text, not commands.
2. **GitHub** says who would hear a `gh issue` or `gh pr` call: watchers, people on the thread, assignees, reviewers, code owners and anyone it mentions. This applies only to your own repos, and only when the repo, number and body can be read from the command. Anything else is held.
3. **The judge** places what's left (an untagged MCP write, `curl -X POST`, `gh api -X`), in about 200 ms for about $0.00002.
4. **The gate** picks pass, badge, standing, grant or hold. It reads your permission rules, the cards you just answered, live grants, and your record on like calls in that repo. A record counts from 5 answers, when the cautious lower bound of its send rate is at least 0.65 and your last answer wasn't to keep one back.

## Asking

- **Settled** compares a card with up to 8 of your answers in the project from the last 30 days, and with what you've told Claude. It needs a matching answer (0.8), a question about how things should be done (0.85), and nothing that depends on how things stand now (under 0.5). Shared or irreversible choices skip it and are always asked.
- **Told** compares each message under 300 characters with the closest ones kept. A repeat within 10 minutes is the same moment and doesn't count. Something said once is dropped after 120 days.

## Surface, in shadow

It runs on every decision and is scored against what you did. `/hcp shadow` reports the result, along with how fast you answer and whether you match Claude as often when its recommendation is hidden (a random 5% of low-stakes cards).

It asks when it has fewer than 5 like decisions, when you went another way on the last one, when others are affected, and on a random 10%. A Disagree counts as three Fines, an override as two. A card with no recommendation, or no answer, doesn't count. A choice marked hard to undo or reaching others is asked whatever any pipeline says.

### By area

The champion matches a decision with past ones by Claude's `kind` slug, and Claude coins a new slug almost every time: 100 over 218 decisions, 75 of them used once. So it nearly always finds too little precedent, and asks.

`hcp-surface-areas` is hcp's own challenger. The judge files each decision under one of 21 kinds in 8 families ([`hooks/areas.ts`](../hooks/areas.ts)) without seeing the slug:

| Family | Kinds |
|---|---|
| `design` | approach, tooling, behavior, look, policy |
| `plan` | scope, next |
| `land` | commit, merge, issue |
| `ship` | deploy, release |
| `operate` | config, data, device, install |
| `send` | message, invite |
| `report` | check, detail: a fact only you can tell, so it is always asked and never scored |
| `life` | choice |

- **The family holds the record.** It counts every answer in the family, not the ten nearest.
- **The kind can only push toward asking:** when you went another way on the last one, or kept under 60% of at least 3.
- **Unsure is allowed.** With no kind at 0.5, a family at 0.6 is enough. Below that it fits no area, and is asked.

Replayed over 105 answered choices the floor doesn't cover (2026-12-31), where the champion asked every time:

| Judge | Cards it would skip | Right on |
|---|---|---|
| Jev | 17 | 15 |
| Gemini | 13 | 10 |

You kept Claude's call on 78% of those 105 anyway, so this doesn't show that it picks well, only that it can now decide. An area alone didn't predict an answer better than your overall rate. `/hcp shadow` keeps the score, and lists your record by area.

`node build/backfill-areas.ts both` files past decisions into `~/.claude/hcp/areas.json`, keeping only what Jev and Gemini agree on. It sends each decision's title and options to both; name one judge to use only that one.

### How areas grow

Each decision gets two readings: the judge's, and a second one. When either is unsure of the family, or they name different ones, it is a **poor fit**. It is asked as usual, counts in no record, and joins a pile.

1. **Look.** Ten new poor fits start one, in the background and only in pairing mode. `/hcp areas look` starts one now. It reads the newest 300 decisions in the whole ledger.
2. **Suggest.** decision-pipeline's question loop runs for two rounds: Claude (sonnet) writes yes/no questions that each name a missing kind, the judge answers them for every decision, and the worst misses go back to Claude.
3. **Test.** The loop is good at ideas and poor at judging them, so each of the best is put in the tree and everything is filed again, four at most per look. To pass:
   - both readings put at least 8 decisions there, from at least 3 sessions
   - they agree on at least 70% of what either puts there
   - there are at least 5 fewer poor fits
   - none of the invented cases ([`hooks/area-cases.ts`](../hooks/area-cases.ts)) leaves its family
4. **Ask.** What passes comes to you on a card. It goes under the family most of its decisions came from, or becomes its own family when none supplied over half. Write `family/kind` in the note to rename it. Claude isn't told.
5. **File again.** Your answer changes the tree in `~/.claude/hcp/areas-local.json`, files every past decision under it, and restarts the shadow score.

What falls short but drew at least 3 decisions waits, and the nearest two are tested again next time. A kind you turn down isn't suggested again. A look also offers to fold two kinds together when the readings swap them on 30% of their choices (5 at least), and to drop one you added that got under 3 choices in 90 days. `/hcp areas` shows the tree, the pile and what is waiting.

The pass marks were set by hand before the first test and haven't been tuned. On 2026-12-31, over 218 decisions with 43 poor fits, nothing passed. The nearest was `troubleshoot`: 7 decisions of the 8, and 64% agreement of the 70%. Every look so far has suggested some form of it, but how many decisions it draws depends on the wording (1 to 7).

**The second reading** is the same judge with the options in reverse, so nothing goes anywhere new. It is a weak check. Set `"secondJudge": "gemini"` (or `"jev"`) in `hcp.json` for a real one: each decision's title and options then go to that service too.

`node build/look-areas.ts both` runs a look from the command line and saves nothing.

## Pipelines Claude writes

`mcp__hcp__pipeline` takes JSON specs: `describe` returns the contract and an example, `define` compiles and saves one or returns every problem, `run` and `list` do what they say, and `trace` shows why a past decision was judged as it was. An **external** pipeline serves your task. An **internal** one challenges `hcp-surface` and runs beside it in shadow.

## Calibration

The Jev version is pinned in `hooks/jev.ts`, since thresholds are tuned on one version. The scripts run labelled cases through the real judge:

| Script | Result on jev-1.16.0, 2026-12-30 |
|---|---|
| `node build/calibrate.ts` | Reach: 10 of 10 notifying calls held, 1 false hold in 18. Grants: none passed that shouldn't, none wrongly held. |
| `node build/calibrate-told.ts` | Cards: 0 of 16 wrong. Repeats: none wrongly joined, 1–2 of 4 missed. |
| `node build/calibrate-scope.ts` | 14 cards: none wrongly marked, none missed. |
| `node build/calibrate-areas.ts` | 42 invented choices, on both judges: every family right; right kind 40 (Jev) and 41 (Gemini). On 218 real ones the two chose the same kind for 84% and the same family for 89%. |

- The samples are small. Treat the thresholds as a start.
- **Gemini** (`gemini-decision-1`), on the same thresholds: the same verdicts on calls that notify people (2026-12-10); no card wrongly skipped, 1 of 7 asked again, and no repeat wrongly joined, 2 of 4 missed (2026-12-30). Add `gemini` after the fixture path to run it: `node build/calibrate-told.ts tests/fixtures/told.json gemini`. The scope cases haven't been run on it.
- `HCP_JEV_MODEL=<version> node build/calibrate.ts` compares another Jev version.
- `node build/backfill-interrupts.ts` seeds a machine's history from past transcripts.

## Langfuse

With the three `HCP_LANGFUSE_*` variables set, each run is a trace with a span per node (OTLP to `/api/public/otel/v1/traces`, ingestion version 4), and each answer is a score on its root observation. Runs are sent once, in the background, with no retries. The ledger has everything regardless.

**Reading one back:** `mcp__hcp__pipeline` with `action: "trace"` and a decision (`c3`) or trace id returns the trace's page and what each node said. Each `hcp-surface-areas` run also lists the newest answers it leaned on under `like`, with their trace ids, so you can follow a verdict back to what it came from. Langfuse drops traces at the end of your project's retention; after that, the answer comes from the ledger.

| Tag | Means |
|---|---|
| `asked-person`, `decided-alone` | Whether you were asked |
| `route:<branch>` | What the pipeline said |
| `reach:<level>` | Who it reaches, or `unknown` |
| `why:<slug>` | The surface rule that decided |
| `floor` | Asked whatever the pipeline says |
| `judge:<who>` | `jev`, `gemini`, `haiku`, `none`, or `rules` when there was nothing to ask |
| `reach`, `surface`, `steers`, `scope`, `next`, `told`, `settled`, `external`, `pipeline:<id>` | The pipeline |

"Calls held for me" is `reach` + `asked-person`. "Runs where Jev was down" is `judge:haiku` or `judge:none`. A choice's kind is the trace's session (`decision-<kind>`), not a tag.

## The vendored core

`hooks/vendor/dp.js` is the decision-pipeline core and zod, bundled with `build/bundle.sh <decision-pipeline checkout>` after `npm install` there. A hooks module can only import its own files and has no Node, so `node:crypto` is a pure-JS shim.
