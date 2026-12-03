# Graph spike: Engineering Bundles library

Status: two runs complete (development server, then a production build with the Content Security Policy active), and the deployed app now reads from the library. The policy verdict is in: file reads needed one more allowed connection host, which was added in a separate change and is deployed. Labels: V verified by a test or call, D derived from code or documentation, U unverified.

## Purpose
Establish how the signed-in user's delegated token behaves against the document library "Engineering Bundles" on the BlueHealerOps site, before the Engineering tab depends on it. The spike changes nothing user-facing and adds no scope: the scopes stay `User.Read` and `Sites.Selected`.

## How to run
1. For the policy-accurate run, build and serve locally: `VITE_GRAPH_SPIKE=1 npm run build`, then `npx vite preview --port 5173 --strictPort`. (The Content Security Policy is added to built pages only, so `npm run dev` does not enforce it.) Open `http://localhost:5173/bluehealer-ops/#/dev/graph-spike`. Port 5173 must be free, because only that local address is registered for sign-in.
2. Sign in as a founder, press "Run spike", wait for the step list to finish.
3. Press "Copy report" and send the JSON to the maintainer. The panel is compiled out of every build made without `VITE_GRAPH_SPIKE=1` (D: a CI step checks that the production bundle holds no spike code).
4. The spike writes only under `workspace/_spike/` and deletes it afterwards. If the cleanup step reports an error, delete that folder by hand.

## What it tests
Each step records the HTTP status, the Graph error code, selected response headers, the list of headers the browser lets the page read, and the time taken.
- Site and library: resolve the site, list its drives, pick the drive named "Engineering Bundles" by name (no drive id is stored in the repository), and attempt to read the app's role from the site permissions endpoint.
- Reads: list the library root; read `workspace/state.json` and `bundles/slice16/graph.json` through `/content` with the Authorization header; note whether the response was redirected and to which host; collect any Content Security Policy violation events.
- Conditional writes under `workspace/_spike/`: on `dup.txt`, create with `If-None-Match: *`, repeat it (412 only if honoured) and then repeat with `conflictBehavior=fail` (expect 409); on `a.txt`, create with `conflictBehavior=fail`, update with the current `If-Match` eTag (expect 200), update with the stale eTag (expect 412), update with the new eTag (expect 200).
- Sizes: a 1,048,576 byte text file and a 300 KiB random binary file, each read back and compared (length, SHA-256).
- Delta: `/drives/{id}/root/delta` to a deltaLink, one more change, then the saved deltaLink; whether items carry `parentReference.path`.
- Throttling: a bounded burst of 30 small reads, looking for 429 and a readable `Retry-After`.
- Cleanup: delete the test files and folder, then list `workspace/` to confirm.

## Role
The app is granted `owner` on the site (D: stated by the owner; `docs/SETUP.md` step 4). Everything below worked under `owner`. Whether `write` is enough is U: it needs the grant to be changed and the spike run again, which is a tenant change reserved for the owner. The spike makes no role change. The permissions endpoint answered 200; the second run records the granted role names.

## Results of the first run (development server, role `owner`)
- V: site resolution, drive listing by name, site permissions read, and root listing return 200. The library root holds `bundles`, `inbox`, `workspace` and `_README.md`.
- V: `GET .../root:/{path}:/content` with the Authorization header returns 200 after a redirect to `bluehealer.sharepoint.com`. `ETag` and `Content-Type` are readable by the page. `workspace/state.json` has `rev` 1; `bundles/slice16/graph.json` has 96 nodes, 124 edges and 19 gaps.
- V: `If-None-Match: *` is not honoured on a drive item PUT. The repeated create returned 200 and replaced the file. It must not be used as a create guard.
- V: `?@microsoft.graph.conflictBehavior=fail` on an existing file returns 409 with error code `nameAlreadyExists`. This is the create guard.
- V: a stale `If-Match` returns 412 with error code `notAllowed` (not `preconditionFailed`), so callers key on the status.
- V: the PUT response body carries the new `eTag`.
- V: a 1,048,576 byte text file and a 300 KiB binary file are written and read back intact (length, SHA-256). Simple PUT is therefore enough at these sizes.
- V: writes of the 1 MiB and 300 KiB files took about 25 s and 34 s; small writes took 0.4 to 1 s; reads took 0.7 to 2 s.
- V: root delta returned one page of 117 items, 116 of them with `parentReference.path`, and a deltaLink. After a change, the saved deltaLink returned the changed file and its parent folders, with paths and the modifier's display name. (D: documentation says the path may be absent, so a fallback by item id is kept.)
- V: 30 reads in a burst produced no 429. The rising latency in the report comes from the client's limit of 4 concurrent requests, not from throttling. 429 behaviour in production stays U.
- V: cleanup removed every test file and the `_spike` folder (204 for each; `workspace/` held one item afterwards).

## Results of the second run (production build, policy active)
- V: all four `/content` reads (the two bundle files, the 1 MiB file, the binary file) failed with a network error, and the page recorded four `connect-src` violations. Every other Graph call on the same origin succeeded, so the block is the redirect to the SharePoint download host (D: inferred, since the violation names the original Graph address, and the first run saw the redirect go to `bluehealer.sharepoint.com`). Under the policy as it was, the deployed app could not read files from the library.
- Decision: the owner chose to allow exactly `https://bluehealer.sharepoint.com` for connections only (separate change, merged by the owner). No wildcard, no other directive, no scope change, no unauthenticated link.
- V: conditional writes behave as follows. `If-None-Match: *` is ignored again (the repeat create returned 200). `conflictBehavior=fail` on an existing file returns 409. A create returns 201. An update with the current `If-Match` returns 200 (this positive case is now verified), a stale `If-Match` returns 412, and an update with the new eTag returns 200.
- V: the granted role for the app on the site is `fullcontrol`, read from the permissions endpoint. `docs/SETUP.md` step 4 starts with `owner`, so the two differ. Whether `write` is enough remains U, and lowering the grant is a tenant change reserved for the owner.
- V: writes were fast in this run (1 MiB in 3.7 s, 300 KiB in 2.1 s), so the long times in the first run reflected the network, not the service.
- V: delta, the 30-read burst (no 429) and cleanup matched the first run.

## Result in the deployed app
- V (reported and confirmed by the owner, 2026-12-03): after the change that allows the company SharePoint host was deployed, the Engineering tab opens a bundle from the library with no local folder connected, and the graph shows. The tab shows its source ("Source: Company library") next to the bundle title. The owner confirmed the counts for the first bundle: 96 items, 124 links and 19 gaps, matching the bundle's graph file as read in the spike.

## Still not established, with the chosen handling
- U: whether the role `write` is enough. Recommendation: keep `fullcontrol` until a deliberate test, then lower it. The test is a tenant change reserved for the owner: set the app's grant on the site to `write` (update the existing grant, do not add a second one), run the spike on a production build and the Engineering tab (read, create a review item, update it, reload), and revert to the previous role if any step returns 403. Least privilege is the reason to do it; nothing in the app needs more than reading and writing files in one library.
- U: whether `Retry-After` is readable by the page, and how the service behaves under real throttling (no 429 appeared in a 30-read burst). Handling accepted: no code change. `GraphFS` retries once and honours `Retry-After` when the header is readable, and otherwise surfaces the error, which the tab shows as a failed load or a failed save; nothing is overwritten either way (covered by unit tests with a fake client). Revisit if a 429 is ever seen in use: capture the status, the error code and the response headers, and add the observed behaviour here.
- D: `docs/SETUP.md` step 4 starts with `owner`, while the grant read back as `fullcontrol`; the step now says so.

## Open questions
- Decided: review items stay in each bundle's `review/` folder in cloud mode, with the revision check and the eTag guard.
