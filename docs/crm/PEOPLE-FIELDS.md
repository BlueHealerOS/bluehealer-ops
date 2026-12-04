---
type: specification
owner: santiago
status: for review; extends docs/crm/CONTEXT.md (v2). Where this file conflicts with CONTEXT.md section 4, this file wins (D34).
date: 2026-12-03
decision: D34
---
# CRM person card: full field set and build plan (D34)

## 1. What exists today (verified in the repository)
- All four CRM stages are built: model (`src/crm/model/`), Graph and fixture repositories (`src/crm/graph/`), service (`src/crm/service.ts`), UI (`src/crm/ui/`), export, import (`src/crm/import/`), fixtures (`fixtures/crm/`), unit tests (`tests/crm/`) and end-to-end tests (`e2e/crm*.spec.ts`).
- List schemas live in `src/crm/schema.ts`; `npm run crm:schemas` regenerates `docs/crm/lists/`. The Admin provisioning dry run and apply are idempotent, add missing columns, and already support a lookup to the same list.
- `CrmPerson.name` is the built-in `Title`. People have 10 user columns plus 4 system fields. Add person takes one name box.
- I do not know whether provisioning, the live smoke test or the hub import has been run on the real site. The plan works either way: new columns arrive through the idempotent provisioning update, which Santiago runs.

## 2. Decision D34
The CRM People list carries the full person card as columns on one list. This amends D16 (field cap) and absorbs D30 (introduced by) into this build. Entry stays light for everyone (four typed fields), and thoroughness is tracked for contacts with Importance 4 or 5. Trade-off accepted: one wide list (41 user columns), simple to build and query, with a heavier form that progressive entry softens.

## 3. CRM People columns (internal names, no spaces)
The built-in `Title` stays the stored display name. It is computed by the app when name parts exist (GoesBy if set, otherwise FirstName plus LastName); for records without name parts, such as hub imports, it stays as it is. FirstName and LastName are required in the Add person form for new people only. They are not required columns in SharePoint, so imported records and the hub import keep working.

Identity (8)
| Column | Type | Max | Note |
| Honorific | text | 20 | Dr., Prof. |
| FirstName | text | 80 | |
| MiddleName | text | 80 | |
| LastName | text | 120 | Allows two surnames; never split further |
| Suffix | text | 20 | Jr., III |
| GoesBy | text | 80 | Name used in greetings |
| Degrees | text | 60 | For example "MD, PhD" |
| AlmaMater | text | 120 | |

Work (3)
| Column | Type | Max | Note |
| Organization | lookup (exists) | | Current company |
| JobTitle | text | 120 | |
| AlsoAffiliated | note | 500 | One per line, "Organization (role)": former, advisor, board, alum |

Contact (8)
| Column | Type | Max | Note |
| Email | text (exists) | | Primary, lowercased |
| OtherEmails | note | 500 | One per line |
| WorkPhone | text | 40 | |
| PersonalPhone | text | 40 | |
| WhatsApp | text | 40 | |
| PreferredChannel | choice | | work email, other email, work phone, personal phone, WhatsApp, LinkedIn |
| LinkedIn | text, 255 | | A web address (http or https), checked by the app. Was planned as a hyperlink column; Graph refused to create that type, so it is plain text |
| ProfileLinks | note | 500 | One per line |

Context (15)
| Column | Type | Max | Note |
| ShortBio | note | 500 | Professional, public facts only |
| Notes | note | | Durable facts only; dated events belong in Interactions; deal-data guard applies |
| MutualConnections | lookup, multiple, to CRM People | | Same-list lookup |
| MutualConnectionsNote | note | 500 | One line per connection, "Name: short note" |
| Birthday | text | 10 | MM-DD or YYYY-MM-DD, validated by the app; never used in ranking |
| Source | note | 300 | How, when and through whom we met |
| Location | text | 120 | |
| TimeZone | choice | | America/New_York, America/Chicago, America/Denver, America/Los_Angeles, America/Bogota, America/Toronto, Europe/London, Europe/Madrid, Europe/Paris, Asia/Tokyo, other |
| PreferredLanguage | choice | | English, Spanish, other |
| LastVerified | date | | Last time title, company and email were confirmed |
| Assistant | text | 200 | Name and email |
| Specialty | multichoice | | Starter values: orthopedics, vascular surgery, regulatory, reimbursement, quality, engineering, clinical research, finance, legal, other; founders edit the list |
| NewsletterStatus | choice, default "not subscribed" | | not subscribed, subscribed, unsubscribed |
| MailingAddress | note | 300 | |
| PersonalContext | text | 200 | Interests only; no family, health or financial detail |

NewsletterStatus: "unsubscribed" means the person asked to stop and must never be added to a mailing again; "not subscribed" means no choice has been made yet; "subscribed" means the person is on the newsletter. The app only records the status and sends nothing. Broadcast interactions and the check-in clock rules (D29) are unchanged.

Unchanged: RelationshipType, Owner, Importance, Comfort, AgreedCheckIn, Stage, Sensitivity and the system fields. Count: 41 user columns (8 identity, 3 work, 8 contact, 15 context, 7 existing), plus the computed Title.

CRM Organizations: add `ParentOrganization` (lookup to CRM Organizations, same-list). Set once for acquisitions or ownership, so people at a child organization appear on the parent organization's page. Fixture example: "Example Sensors Ltd" is a child of "Example Device Co".

Excluded on purpose: expectation or exchange fields for physicians (D31), photos from profiles, family, health or financial detail.

## 4. Code changes
- `src/crm/schema.ts`: the columns above, with `max` on text and note columns; extend the Organizations list; add the value lists `NEWSLETTER_STATUSES`, `PREFERRED_CHANNELS`, `TIME_ZONES`, `LANGUAGES`, `SPECIALTIES`. Regenerate `docs/crm/lists/`.
- `src/crm/model/types.ts` and `src/crm/graph/mappers.ts`: new optional fields on `CrmPerson` and `CrmOrg`; lookups map through `...LookupId` like the existing ones, with `MutualConnectionsLookupId` handled as a list as `PeopleLookupId` is. The schema test that checks the schema against the model must pass.
- `src/crm/model/names.ts` (new, pure): `displayName(parts)`, `greeting(person, 'formal' | 'first')`, `splitName(text)` used only to suggest a split in the form.
- `src/crm/model/dedupe.ts`: normalize and compare Email and every line of OtherEmails in either direction; name match uses FirstName, LastName and GoesBy when present, otherwise Title; a person is never a duplicate of itself through MutualConnections.
- `src/crm/model/completeness.ts` (new, pure): for Importance 4 or 5, count of 7 core fields filled (Email, JobTitle, PreferredChannel, Source, ShortBio, Location, LastVerified), and staleness (LastVerified empty or older than 365 days). Settings in `config/crm-ranking.json` (`completeness: { minImportance, coreFields, staleDays }`) with a version bump and changelog entry. Ranking is not touched.
- `src/crm/model/merge.ts`: survivorship for new fields: keep the kept record's value, fill blanks from the other record, union Emails (the other record's Email goes into OtherEmails), union MutualConnections and AlsoAffiliated lines, and for NewsletterStatus keep the stricter value (unsubscribed wins over subscribed, which wins over not subscribed). Undo restores from the snapshot as before.
- `src/crm/service.ts`: `NewPerson` and `PersonPatch` carry the new fields with validation (email format for each OtherEmails line, phone length, birthday format, lengths, choices); `Title` computed from parts; the deal-data guard covers Notes, Source, ShortBio, AlsoAffiliated, MutualConnectionsNote and PersonalContext. Deleting a person first removes that person from other people's MutualConnections. Deleting an organization that is a parent clears the link on its children. Check what the existing delete paths do and extend them.
- `src/crm/ui/`: Add person keeps the four required fields visible (First name, Last name, Organization, Relationship type; Owner and Stage default) and puts the rest under "More" in four groups (Identity, Work, Contact, Context). A single name box may suggest a split, shown for confirmation, never silent. Profile shows groups in this order: Identity, Work, Contact, Context, Relationship, Interactions. Edit sheets cover every column. People search covers GoesBy, OtherEmails and Title, and the People table can filter by NewsletterStatus. The organization page lists child organizations and their people. Needs attention gets "Profile gaps" (Importance 4 or 5 with fewer than 7 of 7) and "Verify" (stale or empty LastVerified). Neither appears in Today and neither sends reminders (C5).
- `src/crm/export.ts` and `ExportView.tsx`: `personExport` includes every new field. People CSV adds the new columns, including NewsletterStatus. A new option `includePersonal` (default off, tick "Include personal fields" next to "Include restricted") controls PersonalPhone, OtherEmails, Birthday, MailingAddress and PersonalContext in the weekly CSV.
- `src/crm/import/`: unchanged behaviour; new columns stay empty; no name splitting is guessed. Update `docs/crm/import-mapping.md` only to say so.
- `fixtures/crm/`: extend `people.json` and `organizations.json` with invented values: a two-surname name, a GoesBy that differs from the first name, OtherEmails, mutual connections with notes, a child and parent organization, each NewsletterStatus value, and a person with exactly 3 of 7 core fields. `expected-today.json` must not change.
- Docs: `docs/crm/CONTEXT.md` section 4 points to this file; `docs/crm/lists/` regenerated; `docs/crm/provisioning-checklist.md` and `docs/crm/live-smoke-test.md` get the new steps in section 6.

## 5. Pull requests (each stops for Santiago's review and merge)
1. `feat/crm-people-1`: schema, model, mappers, names, dedupe, completeness, merge, service, fixtures, unit tests. No UI.
2. `feat/crm-people-2`: UI (add, edit, profile, people search and filter, organization page) with fixture-mode screenshots at 1440 px and 390 px and the Add person recording at 390 px.
3. `feat/crm-people-3`: Needs attention lists, export and CSV, delete and merge paths, docs, e2e evidence.

## 6. Live steps for Santiago (Claude Code never runs these)
1. After PR 1 merges: Admin, Lists, dry run, then Apply (adds columns), then dry run again (expect "Everything is up to date"). Paste back counts only.
2. Smoke test additions, with invented people only:
   - A5: MutualConnections accepts a list of person ids (same-list lookup) and the app shows the names.
   - A6: ParentOrganization links two invented organizations and the child's people appear on the parent page.
   - A7: a person with every column filled saves without a size error (SharePoint row-size limit; I recall 8,000 bytes per row but have not verified it, so Claude Code must check Microsoft's documentation in PR 1 and report the count of text columns).
   - A8: deleting a person who is another person's mutual connection succeeds and the link disappears.
3. Fallback if A5 or A6 fails: switch the column to the ids-in-text pattern already used elsewhere in the app (`;12;45;`), in a small follow-up PR.

## 7. Acceptance (evidence in the pull requests)
1. A person with two emails is flagged as a duplicate when either address matches another record's Email or OtherEmails.
2. Add person at 390 px takes under 60 seconds with the four required fields only (recording, fixture mode).
3. A fixture person with 3 core fields shows "3 of 7" and appears in Profile gaps; a person with Importance 3 never does.
4. Export one person includes the personal fields; the weekly People CSV omits them unless the tick is set; restricted rules still apply.
5. The parent and child fixture organizations: the parent page lists the child's people.
6. Merge keeps both emails, unions mutual connections and applies the NewsletterStatus rule; Undo merge restores both records exactly.
7. Display name rules: GoesBy shown when set; hub-imported records without parts keep their Title; the two-surname fixture displays and sorts correctly.
8. NewsletterStatus defaults to "not subscribed" on a new person, is editable, filterable and exported, and a person marked unsubscribed is never presented as subscribable anywhere in the UI.
9. `expected-today.json` unchanged; typecheck, lint, unit tests, e2e, `check:fixtures` and CI guards pass; the network and storage panels in fixture mode show nothing new.

## 8. Risks and open points
- Row size and column limits at 41 columns (A7): unverified; PR 1 reports before anything is provisioned.
- Same-list lookups (A5, A6): the provisioner supports them; SharePoint behaviour is unverified until the live test.
- Q9: the seven core fields and the 365-day staleness are proposals; Santiago confirms or changes them in the review of PR 1.
- Personal fields are personal data: export-one and delete-one cover them, and the weekly CSV omits them by default.
