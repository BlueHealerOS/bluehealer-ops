# F4: routine export (version 2)

Purpose: give the 18:00 triage routine and the morning brief a small file to read, so routines never need to read the lists. Restricted records are excluded. Version 2 (intake loop S4) adds what a routine needs to avoid proposing what is already known or already decided: salted keys of known people and a list of suppressed finds. The file shape is `export.v2.schema.json`; the reference implementation is `buildRoutineExport` in `src/reminders/rules.ts`, and its tests (`tests/routineExport.test.ts`) describe the expected output. Where this guide and the code differ, the code wins.

Version 1 files had no `schemaVersion`. A routine that reads version 1 keeps working: every version 1 field is still there with the same meaning, and `people[]` and `intake[]` only gained fields.

Trigger: Recurrence, daily at 17:45, time zone Eastern, plus a fuller export on Fridays at 14:45.

## What the flow never does
- It never computes a key. Power Automate has no SHA-256 action that I know of (I do not know for certain; confirm when building). The app computes the keys and stores them in the lists; the flow only copies them. This is why the flow needs no hashing.
- It never copies an address, a reason, a note or a URL into the file.
- It never writes anything but the one export file.

## Steps
1. SharePoint "Get items" on Intake, filter `TriageState eq 'New'`. Then two more "Get items" on Intake, one for `TriageState eq 'Triaged'` and one for `TriageState eq 'Registered'` (one filter column per query, rule 7 in `README.md`). Keep id, Title, Raw, TriageState, Category, Domain, Sensitivity, ReminderOptIn. Columns Category and Domain exist after the S2 changes are applied; until then leave them out and the file carries the defaults.
2. "Get items" on Intake for the finds that suppress: one query each for `TriageState eq 'Rejected'`, `'Parked'`, `'Accepted'` and `'Converted'`. Keep DedupeKey, TriageState, RevisitDate, Sensitivity, ReminderOptIn only. Skip a row whose DedupeKey is empty.
3. "Get items" on Tasks, filter `Status ne 'Done' and Status ne 'Dropped'`. Keep id, Title, Owner, Status, DueDate only.
4. "Get items" on Milestones, keep id, Title, Owner only. Then "Get items" on **CRM People**, keep id, Title, Owner, Sensitivity and **EmailKeys** only (filled by Admin, Update person keys, and by the app whenever it checks a contact candidate) (never Email, never OtherEmails, never anything else from the record). Both are the founders-only site's lists.
5. "Get items" on Settings, filter `Key eq 'dedupeSalt'`, keep ValueJson. The salt is a hexadecimal string. The row is created once from Admin, Dedupe keys, Create salt (it can never be replaced). If there is no such row yet, use null.
6. For each collection, "Filter array": remove rows where Sensitivity is `restricted` and ReminderOptIn is not true. **CRM People is different**: it has no ReminderOptIn column and writes `Normal` and `Restricted`, so remove every row whose Sensitivity is `Restricted`, with no exception.
7. For intake, also remove every row whose Domain is not empty and not `BlueHealer`. Rows of Vector Control and JHU hold no content, but they are never exported.
8. For suppressed finds, drop a Parked row whose RevisitDate is today or earlier (it is back in Triage). Map TriageState to `state`: Rejected stays Rejected, Parked stays Parked (with `revisitDate` as yyyy-MM-dd), and Accepted and Converted both become `Pushed`. Remove duplicate keys.
9. "Compose" a JSON object that matches `export.v2.schema.json`:
   ```json
   { "schemaVersion": 2, "generated": "<ISO time>", "salt": null, "tasks": [], "milestones": [],
     "people": [{ "id": 1, "title": "", "owner": "", "emailKeys": [] }],
     "intake": [{ "id": 1, "title": "", "raw": "", "state": "New", "category": "not yet accounted for", "domain": "BlueHealer" }],
     "suppressed": [{ "key": "u:<32 hex>", "state": "Rejected" }] }
   ```
   `emailKeys` is the EmailKeys text split on spaces, keeping only items that look like `e:` followed by 32 hex characters. If `salt` is null, write an empty `emailKeys` for everyone.
10. SharePoint "Create file" in `Documents/routine`, name `export-<yyyy-MM-dd>.json`. If the file exists, use "Update file".

## Test
Use invented records only.
1. Run manually with a restricted task in the list. The file does not contain its title. The Intake item from F1 appears with state `New`.
2. Run it with a Restricted person in CRM People: the file does not contain their name, and no email address appears anywhere in it. Put a string that is not a key into that person's EmailKeys by hand: it does not appear.
3. Reject one intake item that has a DedupeKey, with a reason that contains a name: the file lists the key with state `Rejected` and neither the title nor the reason.
4. Park one with a revisit date next week: it appears as `Parked` with that date. Set the date to today: it no longer appears.
5. Add one row with Domain `JHU`: it appears nowhere in the file.
6. Validate the file against `export.v2.schema.json` with any JSON Schema validator.

## Hashing, if the flow had to do it
It does not have to. If a later change moves key computation out of the app, record that as a decision first: the keys are only as private as their salt, and the salt travels in this file.

CRM cutover: this guide used to read the Phase 1 People list. Change step 4 on the day the hub import is applied to the CRM lists. Before that day CRM People is empty, so the file would list no people. The routines need no edit.
