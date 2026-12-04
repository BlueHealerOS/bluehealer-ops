# Sheet import: planner (Stage 1 of 2)

Status: planner only (`src/crm/import/sheet.ts`). It reads nothing from disk, writes nothing, and has no screen yet. File reading, the Admin screen and the apply step come in the second pull request. Column definitions: [PEOPLE-FIELDS.md](PEOPLE-FIELDS.md). The same idea as the hub import ([import-mapping.md](import-mapping.md)): a dry run produces a report and a confirmation code, and only then is anything written.

## The rule for every automated write
Automation creates new records and fills blanks. It never overwrites a value that is already set. A founder changes an existing value by hand in the app, which can always overwrite.

- A blank cell in the sheet never erases a stored value.
- A different non-blank cell never replaces a stored value. The field name is listed in the report as "kept (differs)", and the value is not printed.
- List columns (OtherEmails, AlsoAffiliated, ProfileLinks, Specialty) only gain new lines or values. Nothing is removed.
- NewsletterStatus: a stored choice is never changed. The default "not subscribed" means no choice was made yet, so it may be filled.
- Stage, Owner, RelationshipType, Sensitivity, Importance, Comfort, AgreedCheckIn and Organization are never changed on an existing person.

## Input
Two parsed sheets (the template's People and Organizations sheets): header text to trimmed cell text. The template is generated from `src/crm/schema.ts`, so the headers equal the column names. `Key` is the only extra column.

## Identity and matching
1. `Key` is stored as `SourceId = sheet:<key>`. A stored person with that SourceId is the same person.
2. Otherwise an exact normalized match on Email or any line of OtherEmails. More than one match, or a match that belongs to another key, is a conflict.
3. Otherwise the same normalized name in the same organization is a conflict, never an automatic merge. Nothing is written for a conflict.
4. Keys starting with `example-` and empty rows are ignored. A duplicate or badly formed key makes the row invalid.

## Organizations
- Only rows with `Confirmed = Y` are created. Others, and organizations named by people but not listed, appear under "Organizations to confirm".
- A person whose organization is not confirmed or not listed is skipped and listed. Nobody is placed in Independent by this import.
- ParentOrganization is set only for a confirmed row whose organization has no parent yet.

## Mutual connections (second pass)
MutualConnections holds keys separated by semicolons. The planner returns links between sheet keys and existing people. The apply step creates them after every person exists. Keys that are not found, and a key pointing to the same person, are listed and never guessed. Links that already exist are not repeated.

## Validation
Required for a new person: Key, Organization, RelationshipType, Owner, FirstName, LastName. Choices come from `src/crm/schema.ts`. Importance and Comfort are whole numbers from 1 to 5. Dates are `YYYY-MM-DD`. Birthday is `MM-DD` or `YYYY-MM-DD`. Email, OtherEmails and LinkedIn are format-checked, text maximums come from the schema, and the deal-data guard covers Notes, Source, ShortBio, AlsoAffiliated, MutualConnectionsNote and PersonalContext. The service validates again when the apply step writes.

## Report
`renderSheetReport` lists counts, organizations to confirm, mutual keys not found, and one row per record with status, reason, and field names filled or kept. It contains no cell values. It names people, so it is written only to a folder outside this repository (or the gitignored `imports/` folder), never to the console. The confirmation code is the first 16 hex characters of the SHA-256 of the plan.

## Tests
`tests/crm/sheetImport.test.ts`, with invented values only.
