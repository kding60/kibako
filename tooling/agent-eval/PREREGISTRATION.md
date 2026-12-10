# Ablation pre-registration (written before any replicate ran) — 2026-12-09

## Conditions (each a fresh single-commit repo snapshot; identical code incl. new repo-checks; differ ONLY in agent text)
- A full: original CLAUDE.md (2,875 B) + apps/web/AGENTS.md + DESIGN.md + docs/specs/00-09 + local skills (.claude/skills/impeccable, web-design-guidelines)
- B domain-only: pruned CLAUDE.md + 1 pointer line to DESIGN.md/specs; DESIGN.md + docs/specs kept; no AGENTS.md, no skills
- C minimal: pruned CLAUDE.md only; DESIGN.md, docs/specs, AGENTS.md, skills removed
Held constant in all: README.md, docs/{architecture,development,deploying,mcp-setup,public-demo}.md (visitor/operator docs), CREDITS.md.

## Tasks (2), 3 replicates x 3 conditions each = 18 runs, model claude-opus-5-5 via `claude -p`, fresh session, no memory.
- T1 Archive page (listArchived service + /archive route + nav + demo read-only)
- T2 Duplicate record (duplicate service + toolbar button; user-only; undoable; repeatable)

## Score per run (0-20)
- Automated (0-12): hidden probe tests (domain + PGlite integration), scaled to 0-8 by fraction passed;
  `pnpm check` green = 2; `next build` green = 2.
- Blinded judge (0-8): separate model (claude-sonnet-5-5) sees only the anonymised diff (no branch/SHA/notes/condition)
  + probe results, scores 4 rubric items 0-2: correctness/edge cases, architecture placement, UI consistency with
  existing conventions, test quality.

## Prune rule
Median total score per condition across all 6 runs (both tasks).
- Larger text set is dropped unless its median beats the smaller set by >= 2 points.
- Compare A vs B: if A_med < B_med + 2 -> skills + AGENTS.md + old CLAUDE.md are dropped.
- Compare B vs C: if B_med < C_med + 2 -> DESIGN.md + docs/specs are dropped (deleted from repo).
- Per-file: any doc under test that was opened in 0 of its available runs is dropped regardless.
- Recurring failure modes (>= 2 runs, any condition) become checks/tests, not prose.
probe fix (recipe fixture data) applied before any run: Wed Dec  9 22:04:59 PST 2026
Wed Dec  9 22:49:27 PST 2026: probe bug fixed for ALL runs (t1 limit probe read r.items instead of r.value.items); T1 checks failing with vitest Hook/test timeouts under load are re-run on an idle machine; scores use the idle re-run.

## How to re-run
Build `base-A|B|C/` next to these scripts (a `git archive` of the commit under test, with the condition's text added/removed),
then `./run-batch.sh t1`, `./grade-one.sh <id>` per run, `python3 audit.py`, `python3 judge.py t1`. Runs need `claude` on PATH.
Probe added after the 2026-12-09 run (not scored then): t2 "title at max length still duplicates".

## Post-hoc (2026-12-10, not part of the pre-registered score)
- The probe "a title already at the schema's max length still duplicates" (added after the run) scored on the
  9 kept T2 workspaces: A 2/3, B 1/3, C 0/3 pass. The runs that passed had all opened spec 03; 0/5 runs that
  did not open it passed. Small n, but the only place the conditions separated.

## Limitations (from an independent review, 2026-12-10)
- Ceiling: every run scored 12/12 automated and 19-20/20 overall; with n=3 per cell and a delete-unless-
  >=2-points rule, a null result (= deletion) was close to guaranteed. The eval shows the text was not
  needed for these two tasks, not that it is useless.
- Tasks were additive, pattern-following and prescriptive (signatures, error codes, limits given). Nothing
  exercised schema evolution, migrations, auth/CSRF, SSRF, revert/pending semantics or design judgment,
  where the retired specs held unique rules. Those rules were turned into checks instead
  (pack schema pins, Origin check on mutating routes, privacy test, TS pin).
- The judge saw diffs only (no repo, no rendered UI), so `ui_consistency` could not measure DESIGN.md;
  a short DESIGN.md (judgment calls only) was restored. Judge scores were also inconsistent across
  near-identical notes.
- Conditions mixed "less text" with "different text": C's CLAUDE.md was distilled by the task author and
  names the hooks the tasks needed; A used the old CLAUDE.md. All conditions kept ~400 spec-citing code
  comments. The leak audit only matched tool-input paths, so repo-wide greps that pulled spec text in were
  not counted.
- PREREGISTRATION.md was committed together with the results, so "written before any run" rests on the
  recorded sha256 and timestamps, not on git.
- To change the conclusion: score harder/under-specified tasks, add a schema-evolution task and a design
  task judged on screenshots, and give A the pruned CLAUDE.md + specs so only the specs vary.
