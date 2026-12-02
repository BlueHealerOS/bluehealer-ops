# Graph spike: Engineering Bundles library

Status: method complete, results pending. Every finding below is labelled U (unverified) until the spike has been run with a signed-in founder account and the JSON report has been reviewed. Labels: V verified by a test or call, D derived from code or documentation, U unverified.

## Purpose
Establish how the signed-in user's delegated token behaves against the document library "Engineering Bundles" on the BlueHealerOps site, before the Engineering tab depends on it. The spike changes nothing user-facing and adds no scope: the scopes stay `User.Read` and `Sites.Selected`.

## How to run
1. Run `VITE_GRAPH_SPIKE=1 npm run dev` and open `http://localhost:5173/bluehealer-ops/#/dev/graph-spike`.
2. Sign in as a founder, press "Run spike", wait for the step list to finish.
3. Press "Copy report" and send the JSON to the maintainer. The panel is compiled out of every build made without `VITE_GRAPH_SPIKE=1` (D: a CI step checks that the production bundle holds no spike code).
4. The spike writes only under `workspace/_spike/` and deletes it afterwards. If the cleanup step reports an error, delete that folder by hand.

## What it tests
Each step records the HTTP status, the Graph error code, selected response headers, the list of headers the browser lets the page read, and the time taken.
- Site and library: resolve the site, list its drives, pick the drive named "Engineering Bundles" by name (no drive id is stored in the repository), and attempt to read the app's role from the site permissions endpoint.
- Reads: list the library root; read `workspace/state.json` and `bundles/slice16/graph.json` through `/content` with the Authorization header; note whether the response was redirected and to which host; collect any Content Security Policy violation events.
- Conditional writes under `workspace/_spike/`: create with `If-None-Match: *` (expect 201), repeat (expect 412), update with the correct `If-Match` eTag (expect 200), update with the stale eTag (expect 412), and the `conflictBehavior=fail` alternative on an existing file.
- Sizes: a 1,048,576 byte text file and a 300 KiB random binary file, each read back and compared (length, SHA-256).
- Delta: `/drives/{id}/root/delta` to a deltaLink, one more change, then the saved deltaLink; whether items carry `parentReference.path`.
- Throttling: a bounded burst of 30 small reads, looking for 429 and a readable `Retry-After`.
- Cleanup: delete the test files and folder, then list `workspace/` to confirm.

## Role
The app is granted `owner` on the site (D: stated by the owner; `docs/SETUP.md` step 4). Whether `write` is enough is U: it needs the grant to be changed and the spike run again, which is a tenant change reserved for the owner. The spike makes no role change.

## Findings so far
- D: `GET .../content` is documented to answer with a redirect to a pre-authenticated download URL on a SharePoint host. The page's `connect-src` allows only this origin, `graph.microsoft.com` and `login.microsoftonline.com`. A browser checks a redirect target against the policy, so this read may be blocked. Status: U. If the report shows a violation, the exact directive and blocked host are to be reported to the owner. Neither a policy change nor an unauthenticated download link is used as a workaround.
- D: delta responses are documented not to include `parentReference.path`. The app would then map item ids to paths from folder listings. Status: U until the report states `itemsWithParentPath`.
- D: a simple PUT is documented to accept up to 250 MB, so upload sessions are not needed for bundle files. Status: U for the 1 MiB and 300 KiB cases until reported.
- U: `If-None-Match: *` is honoured on a drive item PUT.
- U: `ETag` and `Retry-After` response headers are readable by the page (cross-origin exposure).
- U: a 429 occurs under the 30 request burst. If none is seen, 429 handling stays covered by unit tests with a fake fetch only.
- V: the client extension used by the spike (`GraphClient.raw`, raw bodies, text and binary responses, per-request retry limit) behaves as specified in `tests/clientRaw.test.ts`, and existing client tests are unchanged.

## Results
Pending. This section is filled from the report, one line per step, with V labels only for what the report shows.

## Open questions
- Which role does the app need at minimum (U).
- Whether review items stay in each bundle's `review/` folder or move to an app-owned folder in cloud mode.
