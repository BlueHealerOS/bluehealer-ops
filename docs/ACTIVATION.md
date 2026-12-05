# Activation: Tasks, CRM and the Engineering model view on the real site

Owner: Santiago. Claude Code never signs in, never provisions, migrates, seeds or imports against the real site, and never handles a token. Each step below is run by Santiago, who pastes back counts and status codes only, never record content. Outcomes are recorded here without data, ids or names.

Stop on any 403, 412 or unexpected count.

## Order
| # | Step | Where | Expect | Paste back |
| --- | --- | --- | --- | --- |
| 1 | Run activation check | Admin | CRM lists and core lists shown; Wrong lookups column empty | counts per list, any wrong-lookup column names |
| 2 | Dry run, then Apply | Admin, Lists | changes listed, then applied | number of changes, any error code |
| 3 | Dry run again | Admin, Lists | "Everything is up to date" | the sentence or the change count |
| 4 | Versioning on every list | Microsoft Lists, List settings | version history on | yes or no per list |
| 5 | CRM live smoke test | [crm/live-smoke-test.md](crm/live-smoke-test.md) | all nine steps pass | step number of any failure |
| 6 | Smoke tests | [SETUP.md](SETUP.md) step 9 | five results | pass or fail each |
| 7 | Workstreams | Admin | names chosen by the founders | count |
| 8 | Move cards to the new board | Admin | only if Tasks already holds cards; download the report first | rows counted |
| 9 | Seed end-of-February milestones | Admin | 6, then 0 on a second press | the two numbers |
| 10 | Hub import | Admin, Hub export | counts, report downloaded, code typed | the counts and the created totals; second choice shows 0 new |
| 11 | Trello import | Admin | raw export or curated dataset (decide here; the curated one adds restricted-row handling and staging rows) | the dry-run counts |

Intake loop S2 (lifecycle columns): after it merges, step 2 shows 17 additions on a site provisioned before it: 13 columns (Intake 8, Tasks 4, CRM People 1) and 4 sets of appended choices (Intake TriageState, ProposedType and RawSource, Tasks Kind). Nothing is removed, no default changes, and existing rows are untouched. Run the dry run first and apply as usual; Claude never runs the apply. Nothing writes the new columns until a later stage.

Intake loop S5 (dedupe keys), after step 2: on Admin, press "Create salt" once (it can never be replaced, so do it only when you are ready to keep it), then "Update person keys". Both are founder actions in the app; Claude does not run them. The first creates one Settings row `dedupeSalt`; the second writes `EmailKeys` on CRM People rows that have an address, adding keys and never removing any. Until the salt exists, contact candidates from routines wait and the export carries no keys.

Intake loop S6 (outreach): needs the Tasks `Kind` choice `Outreach` from the S2 apply. Without it the task is still created but not marked as outreach, so closing it offers no person form.

Step 2 caveat: an existing Tasks or Programs list with a lookup to an older People or Organizations list is reported by step 1 and not changed by step 2. Decide with Santiago before continuing.

## Engineering model view from the cloud
1. Library "Engineering Bundles": the EA seeds the real model bundle under `bundles/<name>/` and checks counts, bytes and SHA-256 against the build report.
2. Large file check (before the real bundle): Santiago copies an invented GLB of several MB to `workspace/_spike/` in the library, opens it through the dev spike, notes the time and any 429, then deletes it.
3. Acceptance: open the bundle from the cloud with no local folder. Confirm the part tree, the measure tool and pins work, and that the Model file picker lists every GLB. A bundle that lists only STEP files shows "STEP preview not available; GLB needed". STEP in the browser stays deferred (occt-import-js is LGPL-2.1; licence review first).

## What Claude (the EA) may do in the Lists once live
Same pattern as the library: the EA proposes through Intake items or the `routine/proposals` folder; founders apply; only a founder marks Done. The Microsoft 365 connector can technically read more than this, so the rule is policy, not a technical block.

## Outcomes (fill in without data)
- Activation check: not yet run.
- Provisioning: not yet run.
- Smoke tests: not yet run.
- Imports: not yet run.
- Model view acceptance: not yet run.
