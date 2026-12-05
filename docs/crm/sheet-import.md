# Sheet import

Status: complete. The planner is `src/crm/import/sheet.ts`, the CSV reader `sheetCsv.ts`, the writer `sheetApply.ts`, and the screen is on the Admin page under Seed and one-time imports. Column definitions: [PEOPLE-FIELDS.md](PEOPLE-FIELDS.md). The same idea as the hub import ([import-mapping.md](import-mapping.md)): a dry run produces a report and a confirmation code, and only then is anything written.

## How to run it
1. Fill the template workbook (People and Organizations sheets). Keep it in a founders-only library, never in this repository.
2. Save each sheet as CSV UTF-8 (Excel: Save As, CSV UTF-8, once per sheet).
3. Admin, Seed and one-time imports, CRM sheet import: choose the People file, optionally the Organizations file, press Run dry run.
4. Read the counts and download the report (it names people, so it is saved only to your device). Type the confirmation code and press Import now.
5. Choose the files again: it should show nothing new.

## The rule for every automated write
Automation creates new records and fills blanks. It never overwrites a value that is already set. A founder changes an existing value by hand in the app, which can always overwrite.

- A blank cell in the sheet never erases a stored value.
- A different non-blank cell never replaces a stored value. The field name is listed in the report as "kept (differs)", and the value is not printed.
- List columns (OtherEmails, AlsoAffiliated, ProfileLinks, Specialty) only gain new lines or values. Nothing is removed.
- NewsletterStatus: a stored choice is never changed. The default "not subscribed" means no choice was made yet, so it may be filled.
- Tags are a union (ignoring case): new tags are added and none is removed. LastContactDate, LastContactType, NextAction, NextActionDate, Country, HubPath and the Current* columns are filled only when blank. EmailStatus is filled only when blank and only for the Email the sheet row carries (the same address, or an Email being filled by this row).
- Stage, Owner, RelationshipType, Sensitivity, Importance, Comfort, AgreedCheckIn and Organization are never changed on an existing person.
- The stored name (Title) is built from the name parts. If filling FirstName, LastName or GoesBy on an existing person would change the stored name, those parts are not filled and the name is listed as kept.

## Input
Two CSV files, one per sheet, read in the browser (`rowsFromCsv`): the first row is the header, header matching ignores case and spaces, a byte order mark and empty rows are ignored, and columns that are not template columns are ignored with a warning (the Admin screen lists them, and the report counts nothing from them). Only the two files you choose are read, so extra sheets in the workbook, such as a Review sheet with provenance, are never imported when you save only the People and Organizations sheets. A file without Key (People) or Name (Organizations) is refused. The template is generated from `src/crm/schema.ts`, so the headers equal the column names. The template (`node scripts/crm/write-import-template.mjs <folder outside the repository>`) has the 52 user columns after Key, the D35 columns last. `Key` is the only extra People column; `Name` and `Confirmed` are the extra Organizations columns.

## Identity and matching
1. `Key` is stored as `SourceId = sheet:<key>`. A stored person with that SourceId is the same person.
2. Otherwise `HubPath`: a stored person whose HubPath, or whose SourceId (the hub import stores the hub path there), equals the cell. More than one match, a person imported under another key, or an email that points to a different person is a conflict. The same value is never written to both SourceId and HubPath: a HubPath cell may not start with `sheet:`, and a person who already holds the path in SourceId does not get it again in HubPath.
3. Otherwise an exact normalized match on Email or any line of OtherEmails. More than one match, or a match that belongs to another key, is a conflict. An Email whose EmailStatus is `Role address` (a shared mailbox) is never used as a key, on the sheet or in the Lists, so two people may share it.
4. Otherwise the same normalized name in the same organization is a conflict, never an automatic merge. Nothing is written for a conflict.
5. Keys starting with `example-` and empty rows are ignored. A duplicate or badly formed key makes the row invalid.

## Organizations
- Only rows with `Confirmed = Y` are created. Others, and organizations named by people but not listed, appear under "Organizations to confirm".
- A person whose organization is not confirmed or not listed is skipped and listed. Nobody is placed in Independent by this import.
- ParentOrganization is set only for a confirmed row whose organization has no parent yet.

## Mutual connections (second pass)
MutualConnections holds keys separated by semicolons. The planner returns links between sheet keys and existing people. The apply step creates them after every person exists. Keys that are not found, and a key pointing to the same person, are listed and never guessed. Links that already exist are not repeated.

## Validation
Required for a new person: Key, Organization, RelationshipType, Owner, FirstName, LastName. A row whose Tags contain `BlueHealer team` does not need a RelationshipType and is stored with the relationship type `BlueHealer team`; team people are never ranked or reminded (D35). Choices come from `src/crm/schema.ts`. Importance and Comfort are whole numbers from 1 to 5. Dates are `YYYY-MM-DD`; LastContactDate and NextActionDate must be real, full dates, so a partial date is invalid and stays blank in the sheet (LastContactDate may not be in the future). LastContactType and EmailStatus come from the lists on the template's Lists sheet; EmailStatus needs an Email on the same row. Tags are separated by semicolons or line breaks, each up to 60 characters. Birthday is `MM-DD` or `YYYY-MM-DD`. Email, OtherEmails and LinkedIn are format-checked, text maximums come from the schema, and the deal-data guard covers Notes, Source, ShortBio, AlsoAffiliated, MutualConnectionsNote and PersonalContext. The service validates again when the apply step writes.

## Apply
`applySheetPlan` checks the typed code, then plans again against the Lists as they are at that moment. If that plan differs from the one that was read, nothing is written. It then writes through the same service the screens use, so every value is validated again: organizations and parent links, then new people, then blank fills, then mutual connections. A row that fails is reported and the rest continue. Mutual connections are added as typed on the sheet: a link typed on one row is not mirrored onto the other person, and existing links are never removed.

## Report
`renderSheetReport` lists counts, organizations to confirm, mutual keys not found, and one row per record with status, reason, and field names filled or kept. It contains no cell values. It names people, so it is written only to a folder outside this repository (or the gitignored `imports/` folder), never to the console. The confirmation code is the first 16 hex characters of the SHA-256 of the plan.

## Tests
`tests/crm/sheetImport.test.ts` (planner), `tests/crm/sheetApply.test.ts` (CSV reader and apply, on the fixture and Graph repositories) and `e2e/sheetImport.spec.ts` (screen), with invented values only.
