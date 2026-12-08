# Intake loop: Stage 0 report

Status: draft for Santiago's review, 2026-12-05. Report only. No code, schema or flow has been changed.
Branch: `feat/intake-loop-s0`. Base: `origin/main` at `2978129`, fetched before writing (the clone was not behind).

Scope: close the loop from capture to action by extending what exists. Target lifecycle: Captured, Triaged, Registered, Matured, Proposed, Pushed, then Closed with an outcome, Parked with a revisit date, or Rejected with a reason. Rejected and Parked items stay as a suppression list so a routine never proposes them again.

How to read this report. Every finding cites `file:line` as of the base commit. "Assumption" marks something I inferred; "I do not know" marks something I could not establish from the repository. All examples are invented (`Avery Placeholder`, `example.com`). Where a pointer to the owner's decision records is needed, it says "the owner's private EA registry".

Contents: 1 What exists and what is missing. 2 Task standard and proposal contract v2. 3 Lifecycle mapping. 4 Suppression and dedupe. 5 Ingest design (F5). 6 Contact rule and CRM candidates. 7 Funnel read model. 8 Sizes and order. 9 Decisions requested.

---

## 1. What exists and what is missing

### 1.1 Exists

| Piece | Where |
| --- | --- |
| Intake triage states `New, Proposed, Accepted, Rejected, Converted` | `src/schema/choices.ts:49` |
| Tasks status `Proposed` (shown as "Suggested") | `src/schema/choices.ts:21`, `src/ui/nav.ts:48` |
| Proposed types: task, CRM interaction, intel, application opportunity, answer bank update, hub knowledge note, discard | `src/schema/choices.ts:50` |
| Intake source choices, including `routine` and `app request` | `src/schema/choices.ts:48` |
| Intake columns `Raw`, `RawSource`, `ReceivedAt`, `TriageState` (indexed, default `New`), `ProposedType`, `ProposalJson`, `Rationale`, `ResultListName`, `ResultItemId`, `IntelSummary`, `MessageId` (indexed) | `src/schema/lists.ts:105-113` |
| `Tasks.LooksDone` boolean, with no writer anywhere in `src/` | `src/schema/lists.ts:101`, `src/domain/types.ts:53` |
| Per-item proposal parser (`ProposalSchema`, `proposalFor`) reading `Intake.ProposalJson` | `src/domain/triage.ts:7-25` |
| Acceptance rules (`resolveAcceptance`) | `src/domain/triage.ts:36-54` |
| Triage page with Accept and Reject | `src/ui/TriagePage.tsx:46-71` |
| Open-items filter for Triage | `src/ui/nav.ts:51` |
| Reference routine export `buildRoutineExport` (tasks, milestones, people as id, title, owner; intake `New` only; restricted removed) | `src/reminders/rules.ts:117-126` |
| F4 export flow, as a design only | `docs/flows/F4-routine-export.md` |
| v1 proposals contract | `docs/flows/proposal.schema.json` |
| Routine access rule: read the latest export, write one proposals file per run | `docs/flows/routines.md:6-11` |
| Document-library reads through Graph under the existing `Sites.Selected` scope (library lookup, text read) | `src/engineering/graphfs.ts:32-49`, `:118`; scopes at `src/graph/client.ts:3-7` |
| Precedent for creating Intake rows at `Proposed` (the Trello curated import) | `src/domain/imports.ts:120-122` |
| Only a founder closes a task, with `ClosedBy` | `src/domain/closeTask.ts:25-29` |
| CRM duplicate check on create (exact normalized email, then name in same organization) | `src/crm/service.ts:211-229`, `src/crm/model/dedupe.ts:45-56` |
| SHA-256 through `crypto.subtle` already used in the browser | `src/engineering/ReviewPage.tsx:23` |

### 1.2 Does any code ingest `routine/proposals` today?

No. I searched `src/` for `proposals`, `routine/` and `ProposalJson`. The only readers of drive content are the Engineering workspace (`src/engineering/graphfs.ts`) and a developer spike (`src/dev/graphSpike.ts`); neither touches `routine/`. The documents agree: `docs/flows/routines.md:16-17` ("Proposals files are not yet ingested automatically"), `docs/flows/README.md:13` (F5 "not yet written"), `docs/PLAN-v2.md:425` (F5 belongs to phase B). `ProposalJson` is read today only when something else wrote it: the Trello import (`src/domain/imports.ts:121`).

The F4 export is also a design only. `buildRoutineExport` exists as a tested reference (`src/reminders/rules.ts:117`), but no flow writes `export-<date>.json`; the activation list does not include building F4 (`docs/ACTIVATION.md:9-20`). I do not know whether Santiago has built it in the tenant; the repository cannot show that.

### 1.3 Missing for the target lifecycle

1. **No lifecycle beyond five states.** Triaged, Registered, Matured, Parked and Pushed do not exist (`choices.ts:49`).
2. **No Category, Domain, RevisitDate, ReasonNote, dedupe key or state timestamp** on Intake (`lists.ts:105-113`). Tasks has no Domain either (`lists.ts:83-104`).
3. **Reject stores no reason** and sets nothing else: `update('Intake', id, { TriageState: 'Rejected' })` at `src/ui/TriagePage.tsx:70`. There is no Park action.
4. **No suppression.** Nothing prevents a routine from proposing a rejected URL again. `TRIAGE_OPEN_FILTER` (`src/ui/nav.ts:51`) only hides Accepted, Rejected and Converted from view.
5. **Acceptance writes legacy statuses.** `resolveAcceptance` creates tasks at `Inbox` or `Next` (`src/domain/triage.ts:41-43`), which the v2 board reads as Backlog and This week only after migration (`docs/SPEC.md:14`). It also puts links into `Description` (`triage.ts:43`) although `Tasks.Links` is the links column (`src/domain/types.ts:38`).
6. **The v1 contract cannot express a find that has no Intake row.** `intakeId` is required (`docs/flows/proposal.schema.json:12`), there is no version field, and `additionalProperties: false` (`:24`, `:28`) rejects every new field.
7. **F4 exports only `TriageState eq 'New'` intake** (`docs/flows/F4-routine-export.md:7`, `src/reminders/rules.ts:124`). A routine therefore cannot see what has been rejected or parked.
8. **Test support for the drive is built for another library.** `tests/support/fakeDrive.ts` is an in-memory document library, but it is fixed to the Engineering library name (`tests/support/fakeDrive.ts:11`) and is not wired into the list mock `tests/support/fakeGraph.ts`. S3 can reuse it with `library` set to the site's Documents library, and needs a folder listing for `routine/proposals`; whether it already supports nested folder children is for S3 to check.
9. **F5 itself and the "Looks done?" writer** are unwritten (`docs/flows/README.md:13`, `docs/PLAN-v2.md:425`).
10. **The public template names a private repository** in an HTML comment (`.github/pull_request_template.md:9`). CLAUDE.md rule 5 asks us not to. Not changed here; flagged for Santiago.

---

## 2. Task standard and proposal contract v2

### 2.1 The standard mapped to existing columns

| Task standard element | Existing column | Notes |
| --- | --- | --- |
| Verb-first title | `Tasks.Title` | Enforced by the proposal validator and shown as a hint in the UI; SharePoint cannot enforce grammar. |
| Outcome and definition of done | `Tasks.Description` (note) | Two labelled lines, `Outcome:` and `Done when:`. `Tasks.OutcomeNote` stays the closing note written when a founder closes the task (`src/domain/closeTask.ts:25`), so the two never collide. |
| Owner | `Tasks.Owner` | A proposal may suggest an owner; only founders assign (`docs/SPEC.md:65`). |
| Due date | `Tasks.DueDate` (indexed) | |
| Revisit date | none on Tasks | Belongs to Parked intake items, so it is added on Intake only (section 3). |
| Source reference | `Tasks.Links` (note, JSON) and `Tasks.Source` | Source kind goes to `Source`; the URL or message handle goes to `Links`. |
| Two or three lines of context | `Tasks.Description` | A third labelled line, `Context:`, capped at 3 lines by the validator. |
| First next action | `Tasks.Checklist` (note, JSON) | The first checklist item. |
| Dependencies | `Tasks.BlockedByIds` (`;12;45;`) | Task ids only. |
| Waiting-for | `Tasks.WaitingOn`, `WaitingFor`, `WaitingOnPersonId`, `WaitingOnOrgId`, `CheckAgain` | All exist (`lists.ts:98`). `WaitingExpected` is superseded by `CheckAgain` (`docs/PLAN-v2.md:172`). |
| Domain | none | New column (section 3). |
| Priority | `Tasks.Priority` | |
| Priority reason | none | New column `PriorityReason`. |
| Size | `Tasks.EstimateMinutes` (and `Effort` choice) | |
| CRM person | `Tasks.Person` (lookup to CRM People) | Lookup columns are capped at four per list (`lists.ts:152`); Tasks already has four. |
| CRM organizations | `Tasks.OrgIds` (`;id;`) | |
| Confidence | none | New column `Confidence`. |
| Firewall flag | `Tasks.Sensitivity` | Only `normal` or `restricted`. It protects records from digests and exports (`src/reminders/rules.ts:18`); it is not a domain firewall. |
| Link back to the intake row | none | New column `IntakeId`, so Closed can be derived. |

### 2.2 Fields with no column

`Domain`, `PriorityReason`, `Confidence`, `IntakeId` (Tasks); `Category`, `Domain`, `RevisitDate`, `ReasonNote`, `DedupeKey`, `StateChangedAt`, `ProposalId`, `ProposalFile` (Intake); `EmailKeys` (CRM People). Section 3.3 lists them with types and indexes.

### 2.3 `proposal.schema.json` version 2

Design goals: one proposal can describe an item with or without an Intake row; every task-standard field is carried; the domain firewall is expressed in the schema itself, so a routine that writes a Vector Control or JHU find cannot put content in the file; v1 files keep working.

Proposed file (to be added in S1 as `docs/flows/proposal.schema.json`, with the current file frozen as `proposal.v1.schema.json`):

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Proposals written by a Claude routine, version 2",
  "type": "object",
  "required": ["schemaVersion", "generated", "proposals"],
  "additionalProperties": false,
  "properties": {
    "schemaVersion": { "const": 2 },
    "generated": { "type": "string", "format": "date-time" },
    "routine": { "type": "string", "maxLength": 60 },
    "exportFile": { "type": "string", "maxLength": 80 },
    "proposals": { "type": "array", "maxItems": 200, "items": { "$ref": "#/$defs/proposal" } }
  },
  "$defs": {
    "proposal": {
      "oneOf": [
        { "$ref": "#/$defs/fullProposal" },
        { "$ref": "#/$defs/stubProposal" }
      ]
    },
    "stubProposal": {
      "description": "Vector Control and JHU items: a stub only. No title, text, link, name or address.",
      "type": "object",
      "required": ["proposalId", "domain", "date", "handle"],
      "additionalProperties": false,
      "properties": {
        "proposalId": { "type": "string", "maxLength": 80 },
        "domain": { "enum": ["Vector Control", "JHU"] },
        "date": { "type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$" },
        "handle": { "type": "string", "maxLength": 40, "pattern": "^[A-Za-z0-9._-]+$" }
      }
    },
    "fullProposal": {
      "type": "object",
      "required": ["proposalId", "type", "category", "domain", "title", "rationale"],
      "additionalProperties": false,
      "properties": {
        "proposalId": { "type": "string", "maxLength": 80 },
        "intakeId": { "type": "integer" },
        "type": { "enum": ["task", "CRM interaction", "CRM candidate", "intel", "application opportunity", "answer bank update", "hub knowledge note", "looks done", "discard"] },
        "category": { "enum": ["application", "contact", "tool or plugin", "task", "not yet accounted for"] },
        "domain": { "const": "BlueHealer" },
        "title": { "type": "string", "maxLength": 200 },
        "outcome": { "type": "string", "maxLength": 300 },
        "doneWhen": { "type": "string", "maxLength": 300 },
        "context": { "type": "array", "maxItems": 3, "items": { "type": "string", "maxLength": 200 } },
        "firstAction": { "type": "string", "maxLength": 200 },
        "owner": { "enum": ["Santiago", "Jay", "Both", "Unassigned"] },
        "due": { "type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$" },
        "revisitDate": { "type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$" },
        "links": { "type": "array", "maxItems": 10, "items": { "type": "string", "maxLength": 500 } },
        "sourceRef": { "type": "string", "maxLength": 200 },
        "blockedBy": { "type": "array", "items": { "type": "integer" } },
        "waitingFor": {
          "type": "object", "additionalProperties": false,
          "required": ["who", "checkAgain"],
          "properties": {
            "who": { "type": "string", "maxLength": 120 },
            "event": { "type": "string", "maxLength": 255 },
            "checkAgain": { "type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$" }
          }
        },
        "priority": { "enum": ["P0", "P1", "P2", "P3"] },
        "priorityReason": { "type": "string", "maxLength": 200 },
        "estimateMinutes": { "type": "integer", "minimum": 5, "maximum": 2400 },
        "personId": { "type": "integer" },
        "orgIds": { "type": "array", "items": { "type": "integer" } },
        "confidence": { "enum": ["low", "medium", "high"] },
        "sensitivity": { "enum": ["normal", "restricted"] },
        "contributionType": { "enum": ["Milestone", "Key result", "Application", "Fundraising follow-up", "Relationship", "Operations"] },
        "labels": { "type": "array", "items": { "type": "string" } },
        "dedupeKey": { "type": "string", "pattern": "^[ueno]:[0-9a-f]{32}$" },
        "candidate": {
          "description": "Only for type CRM candidate. The address stays in this object and is never copied to Title or Raw.",
          "type": "object", "additionalProperties": false,
          "required": ["name", "email", "firstSeen", "messageCount"],
          "properties": {
            "name": { "type": "string", "maxLength": 120 },
            "email": { "type": "string", "maxLength": 254 },
            "orgDomain": { "type": "string", "maxLength": 120 },
            "firstSeen": { "type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$" },
            "messageCount": { "type": "integer", "minimum": 1 }
          }
        },
        "taskId": { "type": "integer", "description": "Only for type looks done." },
        "rationale": { "type": "string", "maxLength": 300 }
      }
    }
  }
}
```

Rules the zod validator in S1 adds on top of the JSON Schema (JSON Schema cannot say these cleanly):

1. `type` `CRM candidate` requires `candidate`; `looks done` requires `taskId`; neither field is allowed on other types.
2. `type` `task` requires `outcome`, `doneWhen`, `firstAction` to count as Matured (section 3.2); missing ones are allowed and leave the item at Registered.
3. Verb-first title: the first word must be in a short built-in English verb list or the item stays at Registered with a hint (assumption: the list is the one planned for quick add, `docs/PLAN-v2.md:253`).
4. The deal-data guard (`src/domain/guards.ts:4`) runs on every free-text field, as the store already does for other lists (`src/graph/store.ts:9`).
5. Personal items never appear in a file. If one does, the validator counts and drops it with no other action (the schema's `domain` enums already reject it).

Note on the stub: the request says a stub carries "domain, date, handle in track". I read "handle" as a short neutral identifier that points to the item in the owner's own track folder, so the app can show "a Vector Control item on 2026-12-05, handle X" and nothing else. That is an assumption; please confirm (decision 6).

### 2.4 Compatibility with v1 files

1. Freeze today's file as `docs/flows/proposal.v1.schema.json`. It is not edited.
2. Ingest dispatches on `schemaVersion`. Absent means v1.
3. A v1 proposal maps to v2 as: `proposalId = "<fileName>#<intakeId>"`; `domain = BlueHealer` (assumption: F4 exports only app records, which hold BlueHealer content by rule, `docs/SPEC.md:49`); `category` derived from `type` (task becomes `task`, CRM interaction becomes `contact`, application opportunity becomes `application`, everything else `not yet accounted for`); all other new fields empty.
4. v1 files never carry stubs and never create Intake rows (they require `intakeId`).
5. The routine prompt in `docs/flows/routines.md:14` moves to v2 only when S3 ships; until then routines keep writing v1. A file that fails both versions is recorded as invalid and skipped (section 5).
6. Cost: one more JSON Schema file, one zod union, and tests with a v1 fixture and a v2 fixture.

---

## 3. Lifecycle mapping

### 3.1 Recommendation in one line

Extend `TRIAGE_STATE` by appending `Triaged`, `Registered`, `Matured` and `Parked`, and derive Closed from the linked task. Do not add a second lifecycle field.

### 3.2 Mapping table

| Lifecycle step | Where it lives | How it is set | Who sets it |
| --- | --- | --- | --- |
| Captured | `Intake.TriageState = New` | F1, share sheet, quick add, request button, imports (`docs/flows/F1-intake.md:17`, `src/domain/imports.ts:82`) | Existing paths |
| Triaged | `TriageState = Triaged` | Category and Domain known | Ingest (S3), from a pure function `maturity()` |
| Registered | `TriageState = Registered` | `DedupeKey` computed, not suppressed, not a duplicate of an open item | Ingest |
| Matured | `TriageState = Matured` | Task standard complete (outcome, done when, first action, owner suggestion, size) | Ingest |
| Proposed | `TriageState = Proposed` | Item is ready for a founder decision and appears in Triage | Ingest |
| Pushed | `TriageState = Accepted` (or `Converted` for a hub note), plus `ResultListName` and `ResultItemId` | Founder presses Accept; the task is created at `Backlog` | Founder, in the app |
| Closed (outcome) | Derived, no write: the linked task has `Status = Done` and `OutcomeNote` | `closeTask` already records `CompletedAt` and `ClosedBy` | Founder |
| Parked (revisit date) | `TriageState = Parked`, `RevisitDate` | Founder presses Park | Founder |
| Rejected (reason) | `TriageState = Rejected`, `ReasonNote` | Founder presses Reject | Founder |

Tasks side: Tasks `Status = Proposed` (`choices.ts:21`) stays for non-intake suggestions and for the "Suggested" chip; intake pushes create tasks at `Backlog`, because the founder has already accepted. This also removes the legacy `Inbox` and `Next` writes (`src/domain/triage.ts:41-43`).

Why extend `TRIAGE_STATE` rather than add a field:

1. One indexed column already carries the state (`src/schema/lists.ts:107`), and every consumer filters on it: Triage (`src/ui/nav.ts:51`), the export (`docs/flows/F4-routine-export.md:7`), flows (rule 7, `docs/flows/README.md:22`, one filter column per query).
2. Provisioning appends choices to an existing column without touching existing rows (`src/provision/provision.ts:66-70`, `:107`).
3. The cost is that two consumers need an update: `TRIAGE_OPEN_FILTER` (`nav.ts:51`) must hide `Parked` until the revisit date, and `triageStateLabel` (`nav.ts:49`) gains labels.
4. Alternative (a second `Lifecycle` field): cleaner semantics, but two sources of truth for state, a second index, and a migration of every consumer. Not recommended.

Maturity states are set by software from the data, never by a founder, so they are cheap to recompute and to correct. If you prefer the founders to see only "Captured, Proposed, Pushed, Parked, Rejected", the three maturity values can be hidden in the UI without a schema change.

### 3.3 Minimum additions

| List | Column | Type | Indexed | Notes |
| --- | --- | --- | --- | --- |
| Intake | `Category` | choice: application, contact, tool or plugin, task, not yet accounted for | no | Blank reads as "not yet accounted for". |
| Intake | `Domain` | choice: BlueHealer, Vector Control, JHU | yes | `personal` is deliberately not a choice: personal items never enter the app. Blank reads as BlueHealer (assumption, see 3.4). |
| Intake | `RevisitDate` | date | yes | Required when `TriageState = Parked`. |
| Intake | `ReasonNote` | text, 255 | no | Required when `Rejected`. Plain text; deal-data guard applies. |
| Intake | `DedupeKey` | text | yes | Section 4. |
| Intake | `StateChangedAt` | datetime | no | Funnel (section 7) and "stuck over 7 days". |
| Intake | `ProposalId` | text | yes | De-duplication of proposals (section 5). |
| Intake | `ProposalFile` | text, 80 | no | Which file supplied the proposal, for audit. |
| Intake | `RawSource` | choice, add `routine find` | no | Existing column (`choices.ts:48`); append only. |
| Intake | `ProposedType` | choice, add `CRM candidate`, `looks done` | no | Existing (`choices.ts:50`); append only. |
| Intake | `TriageState` | choice, add `Triaged`, `Registered`, `Matured`, `Parked` | existing | Append only. |
| Tasks | `Domain` | choice | no | Always BlueHealer in practice (Vector Control and JHU keep stubs only); kept so the rule is checkable. |
| Tasks | `PriorityReason` | text, 200 | no | |
| Tasks | `Confidence` | choice: low, medium, high | no | |
| Tasks | `IntakeId` | number | no | Lets Closed be derived without a lookup column. |
| Tasks | `Kind` | choice, add `Outreach` | no | Section 6. Existing column (`choices.ts:22`). |
| CRM People | `EmailKeys` | note | no | App-written, never typed. Section 4. |

Index budget. Intake today indexes `ReceivedAt`, `TriageState`, `MessageId`, plus the common `Owner`, `Sensitivity`, `ExtId` (`lists.ts:34-42`, `:106-109`): six. This adds `Domain`, `RevisitDate`, `DedupeKey`, `ProposalId`: ten. The documented per-list limit is not on the pages cited in `docs/PLAN-v2.md:380`; that plan marks the commonly cited figure of 20 as provisional, and I do not know it either. Ten is within that figure. Tasks gains no indexed column.

### 3.4 Migration safety

1. Provisioning only adds columns and appends choices. It never edits an existing column default: the schema comment says so (`src/schema/lists.ts:85`), and `planProvision` computes only `missingColumns` and `missingChoices` (`src/provision/provision.ts:62-70`). `TriageState` keeps its default `New`.
2. No existing choice is removed, renamed or reordered, so every existing row stays valid and every existing filter keeps its meaning.
3. New columns are blank on old rows. Readers treat blank `Domain` as BlueHealer and blank `Category` as "not yet accounted for". This is an assumption to confirm: it is safe only because the app today holds BlueHealer content by rule (`docs/SPEC.md:49`). No back-fill write is needed, which also satisfies "automated writes may create and update blanks but never overwrite".
4. Code deployed before provisioning must not write a column that is not there. The store already has `hasColumn` for this purpose (`docs/PLAN-v2.md:128`); S2 and S3 use it.
5. Dry run first on the Admin page, as for every earlier schema change (`docs/ACTIVATION.md:11-12`). Claude never runs the apply.
6. Rollback: columns are additive and can stay unused; no data is moved.

---

## 4. Suppression and dedupe

### 4.1 Keys

A key is computed from a normalized value, never stored as the value itself.

| Item | Normalization | Reuses |
| --- | --- | --- |
| Web link | lowercase host, drop `www.`, drop fragment, drop `utm_*`, `fbclid`, `gclid`, drop trailing slash; for profile pages keep host plus the handle path only | new pure function; domain part reuses `normalizeDomain` (`src/crm/model/dedupe.ts:21`) |
| Person by email | trim, lowercase, placeholder patterns refused | `normalizeEmail` (`dedupe.ts:4`) |
| Person without email | normalized name plus organization domain | `normalizeName` (`dedupe.ts:13`), `normalizeDomain` |
| Organization | normalized domain, else normalized name | same |

Key format: `<prefix>:<32 hex>`, prefix `u` (url), `e` (email), `n` (name and organization), `o` (organization); the hex is the first 32 characters of `SHA-256(salt + "|" + normalized value)`. The schema pattern in section 2.3 matches this.

### 4.2 The conflict

The F4 export deliberately excludes email: people are exported as id, title, owner only, and the test checks that no address appears (`docs/flows/F4-routine-export.md:9`, `:18`). But the correspondent scan (section 6.2) must not propose people who are already in CRM People, which means the routine must be able to match a sender against known people. Either the routine sees something derived from addresses, or the app does the filtering.

### 4.3 Options

| | Option | Privacy | Correctness | Cost and effort | Verdict |
| --- | --- | --- | --- | --- | --- |
| a | Put emails in the export | Worst: contact data copied into a file that the connector can read broadly (`docs/flows/routines.md:6-8`); breaks the F4 rule | Exact | Trivial | Reject |
| b | Unsalted hash of the normalized email | Weak: anyone can hash a list of addresses and compare; guessable inputs | Exact | Small | Reject |
| c | Salted hash of the normalized email, stored in a new CRM People column and put in the export | Pseudonymous. The salt travels in the file, so this defeats reading and precomputed tables, not a determined person who has both the file and a candidate list. No raw address in the file | Exact for exact addresses; aliases need extra keys | Medium: the app computes keys because Power Automate has no SHA-256 action (I do not know of one in the standard connector set; to verify when building F4) | Recommended |
| d | No keys in the export; the routine writes candidate addresses into its proposals and the app filters at ingest | Addresses are written into the proposals folder, but only for people who are not yet known, and never into the export | Exact, done by the app | Medium: noisier files; the routine proposes things the app then drops | Fallback if (c) is not feasible for the routine |
| e | No matching at all; founders discard duplicates by hand | Best | Poor: every known correspondent is proposed again each run | None | Reject |

### 4.4 Recommendation

Adopt (c) with the app as the authority:

1. A founder creates a random salt once from Admin. It is stored in a `Settings` row `dedupeSalt` (the Settings list is founders-only, `src/schema/lists.ts:124-126`). The salt is not a credential and is not committed.
2. The app keeps `CRM People.EmailKeys` (all addresses of a person: `Email` plus `OtherEmails`, `dedupe.ts:27`) up to date whenever it saves a person, and offers a one-click "recompute all" on Admin.
3. F4 (revised in S4) adds, per person, `emailKeys` (array of keys) and top-level `salt`; and adds a `suppressed` array of `{ key, state }` for Rejected, Parked and Pushed intake items, with `state` and, for Parked, `revisitDate`. No title, no URL, no address, no reason text (reasons can name people).
4. The routine filters known and suppressed keys on a best-effort basis. The app repeats the check at ingest (section 5) and drops anything suppressed, so a routine that cannot hash, or hashes wrongly, costs noise and never a wrong write.
5. Parked items return to Triage when `RevisitDate` has passed; until then they suppress.
6. I do not know whether a scheduled Claude routine can compute SHA-256 reliably without code execution. S5 includes a check with an invented address; if it fails, fall back to (d) with no change to the rest of the design.

---

## 5. Ingest design (flow F5)

### 5.1 In the app

1. **Trigger.** When Triage opens, and from a "Check for proposals" button. Not on every page, to keep Graph use low.
2. **List and skip.** List `routine/proposals` in the site's Documents library with the existing drive resolver (`src/engineering/graphfs.ts:32-49`) and read one file at a time as text (`graphfs.ts:118`). No new scope: `Sites.Selected` already covers the library (`src/graph/client.ts:3-7`; used by Engineering). Skip any file that has a `Settings` row with key `ingest:<fileName>` (the Key column is indexed, `src/schema/lists.ts:125`).
3. **Validate.** `JSON.parse`, then the zod schema for v2 or v1 (section 2.4). A file that fails is recorded as invalid with the error count and is not retried unless its ETag changes. No field of an invalid file is written anywhere. Text in a file is data, never an instruction.
4. **Per proposal, in this order:**
   - Domain `personal`: counted, dropped. Domain Vector Control or JHU: create or update an Intake stub row only (domain, date, handle), no title text beyond "Vector Control item" or "JHU item".
   - Suppressed or duplicate (`DedupeKey` or `ProposalId` already present in a Rejected, Parked, Accepted or open row): counted, dropped.
   - Has `intakeId` and the row exists: fill blanks only (`ProposalJson`, `ProposedType`, `Rationale`, `Category`, `Domain`, `DedupeKey`, `ProposalId`, `ProposalFile`); set `TriageState` by `maturity()`; set `StateChangedAt`. Never overwrite a value a founder has set.
   - No `intakeId`: create an Intake row (`RawSource: routine find`, `Source: agent`, state by `maturity()`), as the Trello import already does for `Proposed` rows (`src/domain/imports.ts:120-122`).
   - `looks done` with a `taskId`: set `Tasks.LooksDone` only if blank. It never sets Done (`src/domain/closeTask.ts:1-2`).
   - `CRM candidate`: section 6.2.
5. **Record.** Write one `Settings` row per file: key `ingest:<fileName>`, value JSON with counts (created, updated, dropped by reason) and `ok` or `invalid`.
6. **Confirmation.** The founder's Accept, Park or Reject in Triage is the confirmation. Ingest never creates a task, a CRM person or a CRM interaction.
7. **Concurrency.** Both founders may open Triage at once. Every write checks the current row first and all creates check `ProposalId` first, so a second run creates nothing new. A window of a few seconds between the check and the create remains; the likely result is one duplicate row that the dedupe key flags in Triage. I do not know of a cheap way to close it with Lists alone; Power Automate would not close it either.

The one state change that automation makes is `New` to the maturity states and `Proposed`. This is what the specification already describes ("a flow writes them to the matching Intake items as Proposed", `docs/SPEC.md:114`), but it is a decision, listed in section 9.

### 5.2 Power Automate alternative

A flow on a schedule would list the folder, parse JSON and create or update items.

| | In the app (recommended) | Power Automate flow |
| --- | --- | --- |
| Runs when the app is closed | No: proposals wait until a founder opens Triage | Yes |
| Validation | zod, shared with the UI, tested in CI | "Parse JSON" with a hand-pasted schema; error handling by hand |
| Dedupe and suppression logic | A pure function with unit tests | Expressions in flow steps; hard to test; Power Automate has no hash action |
| Founder-only access | The signed-in founder's own token | A connection owned by one account |
| Cost and licensing | None | Standard connectors on Business Basic are still unconfirmed (`docs/PLAN-v2.md:385`, smoke test 4) |
| Matches existing practice | Imports and provisioning already run in the app | F1, F2 and F6 run as flows |

Recommendation: in the app. The 18:00 routine writes at night and the founders open Triage the next day, so "waits until opened" costs nothing in practice. If Santiago later wants unattended ingest, the same pure functions can be ported to a flow without changing the file contract.

### 5.3 What must change in `triage.ts` and the UI

`src/domain/triage.ts`:

1. Move the proposal schema to a new `src/domain/proposal.ts` (v1 and v2 zod, mapper from v1) so ingest and Triage share it. `ProposalSchema` (`triage.ts:7-17`) becomes a re-export.
2. `proposalFor` (`triage.ts:20-25`) reads v2 fields from `ProposalJson`.
3. `resolveAcceptance` (`triage.ts:36-54`): create tasks at `Backlog`; write `Links` as JSON instead of `Description` (`triage.ts:43`); build `Description` from outcome, done when and context; seed `Checklist` from `firstAction`; carry `Domain`, `PriorityReason`, `Confidence`, `EstimateMinutes`, `BlockedByIds`, waiting fields, `IntakeId`; drop the `Inbox`/`Next` branch.
4. Add pure `resolveReject(reason)` and `resolvePark(revisitDate)` returning the Intake fields to write, including `StateChangedAt`.
5. Add `maturity(proposal)` returning the target `TriageState` and the list of missing items.

`src/ui/TriagePage.tsx`:

1. Reject asks for a reason (`TriagePage.tsx:68-71` today writes none); add Park with a date picker.
2. Show category, domain and confidence as chips; show a short maturity checklist ("Missing: first action").
3. Domain stubs render as one line with no body, and offer only Park or Reject.
4. A status line after "Check for proposals": files read, items created, updated, dropped.
5. `nav.ts:49-51`: labels for the new states, and `TRIAGE_OPEN_FILTER` extended to hide `Parked` until `RevisitDate` has passed. Because OData cannot compare a date column to "today" without a literal, the filter is built with today's date.

---

## 6. Contact rule and CRM candidates

### 6.1 A contact find becomes an outreach task

Rule: a find in category `contact` is pushed as an outreach task, not as a CRM person. The CRM person (or organization) is created, as a draft, when that task is closed as done, and the contact is logged as an interaction.

Design:

1. Accepting a `contact` proposal creates a task with `Kind = Outreach` (new choice, `choices.ts:22`), title "Reach out to Avery Placeholder about ...", and the candidate's name and organization held in `Description`. No email address is copied into the task: tasks are exported (`src/reminders/rules.ts:121`) and must stay free of contact data. The address stays in the intake row's `ProposalJson` until the person is created.
2. When a founder closes an `Outreach` task through `closeTask` (`src/domain/closeTask.ts:25`), the close dialog offers "Add Avery Placeholder to CRM". The founder confirms, which opens a prefilled, unsaved person form.
3. "Draft" here means a prefilled form that the founder completes and saves, because CRM People requires Organization, RelationshipType and Owner (`src/crm/schema.ts:45-47`) and the proposal cannot know them with certainty. This is my interpretation; decision 4 asks you to confirm.
4. Saving goes through `CrmService.addPerson`, which already runs the duplicate check by normalized email and by name within an organization and returns duplicates instead of writing (`src/crm/service.ts:211-229`, `src/crm/model/dedupe.ts:45-56`). On a duplicate the founder links to the existing person instead.
5. The interaction is logged with `CrmService.logContact`, as Triage already does for an accepted interaction (`src/ui/TriagePage.tsx:53`).
6. If the task is closed without choosing to add the person, nothing is created. Nothing is sent: any outreach message is an Outlook draft that a founder sends by hand, as the app never sends mail (`README.md:11`).

### 6.2 CRM candidates from correspondence

Email-derived candidates arrive as a new `ProposedType` `CRM candidate` (section 3.3). The routine's correspondent scan covers inbox and sent mail and excludes spam and junk; the routine prompt in `docs/flows/routines.md` gets a second section in S4 describing it. The routine is read-only for mail: it never sends, and it never reads folders other than inbox and sent.

Flow:

1. The routine writes a `CRM candidate` proposal with a `candidate` object (name, address, optional organization domain, first-seen date, message count). It first drops senders whose `emailKey` is in the export's `people[].emailKeys` or in `suppressed` (best effort, section 4.4).
2. Ingest recomputes the key, drops known or suppressed candidates, and otherwise creates an Intake row of `Category = contact`, `Title = "Possible new contact"` (the name goes in `ProposalJson` only, so F4 never exports it, `src/reminders/rules.ts:124`), at state `Proposed`.
3. In Triage the founder sees the name, the organization domain and the message count. Accept creates an outreach task (section 6.1) or, for someone already in contact, goes straight to the prefilled person form. Reject records a reason and suppresses the key; Park sets a revisit date.
4. Restricted: a candidate from a restricted thread is `sensitivity: restricted` and never exported.
5. Volume control: the routine proposes at most 10 candidates per run (assumption; a validator cap, `maxItems`, can enforce any number).

### 6.3 Master-record rule

One CRM People row per human. Rules the code already supports and S6 must not weaken:

1. All addresses of a person live on that row: `Email` and `OtherEmails` (`src/crm/model/dedupe.ts:27-33`), and `EmailKeys` is derived from them.
2. Tasks, intake rows and interactions link by id (`Tasks.Person`, `WaitingOnPersonId`, `ResultItemId`); they never copy name, address or phone.
3. A second record for the same person is resolved with the existing merge and undo-merge (`src/crm/schema.ts:84-91`), not by editing the new row.
4. Ingest and the person form both stop at a duplicate: exact normalized email, or same normalized name in the same organization (`dedupe.ts:45-56`). A name-only match with no organization is not blocked (this is current behavior); S6 shows it as a "possible match" chip. To confirm: whether to block it (decision list does not include it; I recommend the chip).

---

## 7. Funnel read model for the Friday wrap-up

A pure function, `funnel(intake, tasks, weekStart, now)` in a new `src/domain/funnel.ts`. It reads rows and returns counts only. No titles, no text. Restricted rows are counted (a count discloses nothing) but never listed.

| Measure | Definition |
| --- | --- |
| In | Intake rows with `ReceivedAt` in the week |
| Registered | Rows whose state reached Registered or later in the week (by `StateChangedAt`) |
| Matured | Same for Matured |
| Pushed | State `Accepted` or `Converted` set in the week |
| Closed | Linked tasks (`Tasks.IntakeId`) with `CompletedAt` in the week (`src/schema/lists.ts:93`) |
| Parked | State `Parked` set in the week |
| Rejected | State `Rejected` set in the week |
| Stuck over 7 days | Rows in `New`, `Triaged`, `Registered`, `Matured` or `Proposed` with `StateChangedAt` (or `ReceivedAt` if blank) older than 7 days |
| Median age | Median days since `ReceivedAt` over open rows (not Pushed, Parked, Rejected) |

Caveats. "Reached Registered in the week" needs a timestamp per transition; `StateChangedAt` stores only the latest. For the first version the counts use the current state and its timestamp ("currently Registered and changed this week"), which undercounts items that moved on within the week. A per-transition history would need a log list or reading SharePoint version history; not recommended for a first version. I do not know whether that undercount matters to the founders; S7 states it on screen.

Placement. The weekly review screen (R18, `docs/PLAN-v2.md:52`) is not built, and no `src/ui/review` exists. S7 therefore adds a one-line strip at the top of Triage and exports the function for the review screen to reuse.

---

## 8. Sizes and recommended order

Relative sizes: S (a day or less of focused work), M (a few days), L (about a week). These are my assumptions, not measurements.

| Stage | Content | Size | Assumptions |
| --- | --- | --- | --- |
| S1 | Proposal contract v2, v1 freeze, zod, tests and fixtures | S | JSON Schema and zod are kept equal by a test, as the Engineering schemas are (`scripts/build-validators.mjs`). |
| S2 | Lifecycle fields in `lists.ts` and `choices.ts`, provisioning tests, migration-safety tests | M | `hasColumn` guards writes before provisioning. Index limit not verified (3.3). |
| S5 | Key normalization, salt, `EmailKeys`, suppression function, tests | M | Moved before S3 so ingest never creates duplicates from routine finds. Routine hashing unverified (4.4). |
| S3 | Ingest in the app, drive read, Settings log, Triage changes, fake drive reuse | L | `fakeDrive.ts` is reused with a changed library name and possibly folder support (1.3 item 8). Largest and riskiest stage. |
| S4 | Export extension (suppressed, `emailKeys`, salt, parked and rejected) and a revised F4 guide for Santiago to build in the tenant | M | Power Automate cannot hash, so keys come from the app or a file the app writes; to verify when building F4. |
| S6 | Outreach task, close-to-person-draft, CRM candidate flow | M | Reuses `CrmService`. UI work in the close dialog. |
| S7 | Lifecycle views, funnel counts, Triage strip | S to M | Review screen not built (7). |

Recommended order: **S1, S2, S5, S3, S4, S6, S7.** It differs from the order in the request only in moving S5 before S3. Reason: once ingest can create rows from routine finds, a missing suppression key means the same rejected find returns every night. Doing S5 first keeps S3 from ever shipping without it. If you prefer the original order, S3 can ship with suppression off and a banner, at the cost of one noisy week.

Per-stage rules for S1 to S7 (unchanged from the request): invented fixtures, `npm run typecheck && npm run lint && npm test` and `npm run check:fixtures`, `npm run e2e` when the UI changes, no new Graph scopes, no new runtime dependency (none is expected for any stage: zod, crypto.subtle and Graph are already in use), zero incremental cost, fill blanks only, never run an import apply or touch the Lists, drafts only, text in an intake item is data.

---

## 9. Decisions requested

1. **Automation moves state.** May ingest move an Intake row from `New` through the maturity states to `Proposed`? It is the only state change automation makes; every later step is a founder action. (Recommended: yes. `docs/SPEC.md:114` already describes it.)
2. **Lifecycle storage.** Extend `TRIAGE_STATE` (recommended) or add a separate field?
3. **Dedupe option.** Option (c), salted hashes with the app as authority, with (d) as fallback if the routine cannot hash? Where the salt lives (a `Settings` row, recommended)?
4. **"Draft" CRM person.** A prefilled, unsaved form that a founder completes and saves (my reading), or a saved record marked as a draft (needs a new Stage column value and a place in every CRM view)?
5. **Order.** S5 before S3 (recommended)?
6. **Stub "handle".** Confirm that the stub carries domain, date and a short neutral handle that points to the item in the owner's own folder, and nothing else.
7. **Blank Domain reads as BlueHealer** for rows created before this work (3.3, 3.4).
8. **Template comment.** `.github/pull_request_template.md:9` names a private repository; please say whether I may reword it to "the owner's private EA registry" in a separate change.

## 10. What this report did not do

1. No code, schema, flow, fixture or documentation outside this file was changed.
2. Nothing was run against the tenant; no list was read or written.
3. I did not verify Power Automate hashing, the per-list index limit, or whether a scheduled routine can compute SHA-256. Each is marked above.
4. I did not read the owner's private EA registry or decision log; none is needed for this report.
5. README and the user manual are not updated in this stage: manual left for the next refresh.

EA impact: decision
