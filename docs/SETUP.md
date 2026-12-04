# Phase 0 setup (Santiago, tenant administrator)

These steps are manual and are done once. Nothing here is automated, because they change tenant settings. Items marked "to verify" were not confirmed against current Microsoft documentation and are settled by the smoke test at the end.

Tenant plan: Microsoft 365 Business Basic. There is no Entra ID P1, so no Conditional Access.

## 1. Confirm multi-factor authentication
Entra admin center, Overview, Properties, Manage security defaults. Security defaults should be on. If they are off, enable per-user MFA for both founders. The app relies on Microsoft 365 for MFA and adds none of its own.

## 2. Create the founders-only site
1. SharePoint admin center, Active sites, Create, Team site. Choose the option without a Microsoft 365 group if it is offered. Name it `BlueHealerOps`, so the address is `https://bluehealer.sharepoint.com/sites/BlueHealerOps`.
2. Owners: Santiago and Jay only. No members, no visitors, no guests.
3. Turn external sharing off for this site (Policies, Sharing, Only people in your organization).
4. Do not break inheritance on any list. Access comes from the site itself, so the two owners are the only people who can open it.

## 3. Register the app in Entra
1. Entra admin center, App registrations, New registration. Name `BlueHealer Ops`. Supported account types: this organization only.
2. Authentication, Add a platform, Single-page application. Redirect URIs: `https://bluehealeros.github.io/bluehealer-ops/` and `http://localhost:5173/bluehealer-ops/`. Do not enable implicit grant. Do not create a client secret.
3. API permissions, Microsoft Graph, Delegated: `User.Read`, `Sites.Selected`, `Mail.ReadWrite`, `Calendars.Read`. Grant admin consent. Do not add `Mail.Send` or `Sites.ReadWrite.All`.
4. Enterprise applications, BlueHealer Ops, Properties: set "Assignment required" to Yes, then assign Santiago and Jay only (to verify that this is available on Business Basic).
5. Note the Directory (tenant) ID and the Application (client) ID. They are identifiers, not secrets.

## 4. Grant the app access to the site only
`Sites.Selected` gives the app nothing until a site grant exists.
1. In Graph Explorer, sign in and consent to `Sites.FullControl.All` for yourself (temporary).
2. `GET https://graph.microsoft.com/v1.0/sites/bluehealer.sharepoint.com:/sites/BlueHealerOps` and copy the `id`.
3. `POST https://graph.microsoft.com/v1.0/sites/{id}/permissions` with this body (replace the client ID):
   ```json
   { "roles": ["owner"], "grantedToIdentities": [{ "application": { "id": "<client id>", "displayName": "BlueHealer Ops" } }] }
   ```
   Provisioning needs to create lists and columns. Whether `write` is enough is to verify (step 9). Start with `owner`. A later run of the Graph spike (see `docs/engineering/graph-spike.md`) read the granted role back as `fullcontrol` for the app on the site; lowering it to `write` is U until the spike is run again after the change.
4. `GET .../sites/{id}/permissions` to confirm the grant.
5. Remove the Graph Explorer consent for `Sites.FullControl.All`.

## 4a. Engineering Bundles library (optional until the Engineering tab is used)
1. On the BlueHealerOps site, a document library named exactly `Engineering Bundles` holds `bundles/<name>/`, `workspace/` and `inbox/` folders and a readme. The app finds the library by name; no drive id is stored in the repository. The grant in step 4 covers it, so no further scope is needed.
2. Bundle files stay in the library, never in this repository (only the invented fixture under `fixtures/`).
3. Ownership rules in the library readme: one writing party per file; review items carry `rev`, and the tab refuses to overwrite a changed file; logs are append-only; each direction of hand-off has its own inbox folder. Follow that readme if it differs from this summary.
4. The Content Security Policy allows exactly the company SharePoint host for connections, because a file read is redirected to it. If the tenant host ever changes, update `connect-src` in `vite.config.ts` and the test that pins it.
5. Model view from the cloud: a bundle whose `manifest.json` lists `models/*.glb` (kind `model`) opens in the Engineering tab with no local folder. The tab reads each GLB through Graph as a plain content read and checks its SHA-256 against the manifest. `graph.json` is optional when a model is listed; a bundle with no model still reports a missing graph. When several GLB files are listed, a "Model file" picker appears. A bundle that lists only STEP files shows "STEP preview not available; GLB needed". Keep each GLB under 16 MB. If a model cannot be read, the tab says whether access was denied (403), the file is missing, or the library is busy, and a busy library is retried up to three times first.
6. Local folder mode stays available as an optional development and offline mode (Engineering tab, Settings). The Graph spike (`VITE_GRAPH_SPIKE=1`, see `docs/engineering/graph-spike.md`) is a development tool and is not part of a normal build.

## 5. Intake mailbox
1. Exchange admin center, Shared mailboxes, add one named `intake` in your domain. A shared mailbox needs no license under 50 GB (to verify).
2. Full Access and Send As: none needed. Full Access for Santiago and Jay only.
3. In Outlook on the web for that mailbox, create the folders `Processed` and `Ignored`.

## 6. Folders for routines
In the BlueHealerOps site, Documents library, create `routine` and inside it `proposals`.

## 7. GitHub
1. Settings, Pages, Source: GitHub Actions.
2. Settings, Branches: protect `main` (pull request required, status checks required, no direct pushes).
3. Open a pull request that sets `config/tenant.json` to the real tenant ID, client ID and site path. Identifiers only.

## 8. Provision the lists
Sign in to the deployed app as Santiago and open Admin. First press Run activation check: it reads the site and lists without writing anything and shows, for every list, whether it exists, how many columns or choices are missing, whether a lookup points at the wrong list, and how many items it holds. Contacts live only in the four CRM lists (`CRM Organizations`, `CRM People`, `CRM Interactions`, `CRM Merge Log`); Admin creates them first because Tasks and Programs look them up. Then press Dry run, review, then Apply. Run it a second time: it must report that everything is up to date. Then, in Microsoft Lists, open each list, List settings, Versioning settings, and confirm item version history is on (Graph cannot read this, so the check panel cannot show it). The full ordered activation sequence, with what to paste back, is in [ACTIVATION.md](ACTIVATION.md).

## 9. Smoke tests that settle the open items
1. Role: after provisioning succeeds with `owner`, change the grant to `write` (delete and re-create it) and press Dry run. If reading and writing items still work, keep `write`. If list creation is the only thing that fails, keep `write` and use `owner` only when the schema changes.
2. Non-founder: sign in with any other account in the tenant. The app must show "Access denied".
3. Date handling: create a task with a due date and confirm the same date shows in Microsoft Lists.
4. Snooze: snooze a reminder, reload, and confirm it stays hidden (this exercises the date filter on ReminderLog).
5. Sign-in return: sign in on the deployed site and confirm you land on the app, not a blank page (the sign-in response arrives in the URL fragment and the app also uses fragment routes; to verify).

## 10. Power Automate and routines
Build the flows from `docs/flows/`. Update the Claude routine prompts from `docs/flows/routines.md`. Known gap: your Claude Microsoft 365 connector already holds `Sites.Read.All`, so the rule that routines read only the export file is a policy, not a technical block.
