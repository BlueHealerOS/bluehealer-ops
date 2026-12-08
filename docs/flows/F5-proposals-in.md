# F5 Proposals in (in-app ingest)

F5 is not a Power Automate flow. It runs inside the app, in the signed-in founder's browser, when the Triage page opens or when "Check for proposals" is pressed. It reads proposals files that a routine left on SharePoint and turns them into Intake rows for a founder to decide. Code: `src/ingest/run.ts` (reading and writing), `src/domain/ingest.ts` (the pure plan), `src/domain/maturity.ts` (how far a proposal has matured).

## What it reads
- Only the folder `routine/proposals` of the documents library, and only files named `proposals-<timestamp>.json`. The library is assumed to be called "Documents"; if the tenant names it otherwise, say so and the constant is changed.
- Files conform to `proposal.v2.schema.json`. A version 1 file is converted on the way in. Anything else is recorded as not valid.
- At most 20 files per run, oldest first. The rest wait for the next check.

## What it writes
- New rows in the Intake list (state Triaged, Registered or Proposed), and blanks on an Intake row that a proposal targets by `intakeId`. It never overwrites a value and never moves a row out of a founder's decision.
- A "Looks done?" flag on an open task for a `looks done` proposal. It never closes a task.
- One Settings row per file, with the key `ingest:<file name>`, so a file is processed once. An invalid file is tried again only when it is replaced.
- Nothing else. It never writes to the library, never sends mail, and creates no task: a task exists only after a founder accepts.

## What it leaves out
- Items for the personal domain are counted and discarded.
- Vector Control and JHU items arrive as stubs (domain, date, handle) and show as one line with Park or Reject only.
- A proposal whose key matches a row that was rejected, parked, accepted or converted is not created again. An open duplicate is not created twice.
- A CRM candidate is stored and shown. Accepting it creates an outreach task (Kind Outreach, with the name and organization domain, never the address). Closing that task offers a prefilled, unsaved person form; the contact is logged when a founder saves it. Nothing is sent.

## If the list changes are not applied
The run checks that the new Intake columns exist. If not, it writes nothing and says which column is missing; the administrator applies the dry run on the Admin page as usual.

## Test
1. Put an invented proposals file in `routine/proposals`, for example one task with all fields.
2. Open Triage: the status line reads "Proposals checked: 1 new." and the card appears with its category, domain and any "Still needed" list.
3. Press "Check for proposals" again: "No new proposals."
4. Reject it with a reason, then replace the file with one that has a new `proposalId` and the same `dedupeKey`: nothing is created.
