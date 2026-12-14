# Kritika & Palash · Local check-in demo

Use fictional guests and the **Use sample file** button. Keep real IDs out of this demo. The two shared passwords are for testing. Anyone with the management password on this computer can view every submission.

## Run locally

Use Node 24 with the portfolio dependencies installed. Run `npm run dev -- --host 127.0.0.1 --port 5196 --strictPort` from the portfolio repo. The app also works with `npm run build` followed by `npm run preview` at the local address Vite prints.

- [Guest check-in](http://127.0.0.1:5196/weddingentry) lets one person register a group of adults. Each step saves one adult and their own ID. Later guests can share the first arrival or choose their own. Select 18, 19 or 20 December 2026 and a three-hour range in Indian Standard Time. Pick a 15-minute option or enter an exact time within that range. Attach one or two files. The browser converts photos to JPEG before submission.
- [Hospitality desk](http://127.0.0.1:5196/weddingportal) lists arrivals, with search, date filters, sorting, photo previews and document downloads. Searching any name shows the entire party, including partially registered groups. The list refreshes when the tab becomes visible or you click Refresh.

The two roles use separate one-hour server sessions. Stopping Vite signs users out. Both local routes use a separate HTML entry point. The Vite middleware supplies the server and the route rewrites during development and preview. Publishing the static build alone cannot operate the portals.

## Storage and expiry

The first local API request opens a seven-day window. Entries and files are stored together in a SQLite database at `<os.tmpdir()>/atlas-wedding-<uid>/demo.sqlite`, outside the portfolio. The temporary directory may be cleared by the OS. The database holds sample data in plaintext.

The server closes access and purges the records after seven days. If stopped at the cutoff, it purges on the next API request. The expiry marker remains. Copies saved through Download ID are outside that cleanup.

## Verify

With the guest and management passwords in the shell environment as `WEDDING_GUEST_CODE` and `WEDDING_ADMIN_CODE`, run `node --test scripts/test-wedding.mjs`. The test uses a separate temporary database and a loopback HTTP server. It submits 400 fictional guests in batches of 40 with the invitation image as a test file, checks access by role, retries, downloads, restart persistence and expiry, then removes its test data.

## Before any public launch

Choose a launch time and a private production storage service, restrict ID access to authorized staff, and verify scheduled deletion independently of site traffic. Test the live hosting limits with representative uploads. The local test measures only the local server.

## Parallel traffic test

Set WEDDING_BURST=1 for 400 parallel requests per phase. Logins start in waves of 40 spaced 25 ms apart, then all uploads start together. Add COLD=1 to open all 400 connections at once. The test uses the same bounded network retry helper as the form and reports retry counts and elapsed times. This exercises the local API, not public hosting or mobile networks.

## Vercel deployment (private Vercel Blob)

The local Vite demo continues to use SQLite. The Vercel function in `api/wedding.js` uses **private Vercel Blob storage** directly (matching the simple private Blob pattern used in Bhabhi / Tulla).

Connect a **private** Vercel Blob store to this project in Vercel (**Storage → Connect Store → Production**), then redeploy:

- Standard `BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID` (Vercel OIDC) works automatically, as do custom-prefixed Vercel Blob variables (`*_READ_WRITE_TOKEN` / `*_STORE_ID`).
- Guest records are stored directly as private JSON objects at `wedding-2026/<expires>/entries/<id>.json` and ID uploads at `wedding-2026/<expires>/files/<id>-0` (and `-1`) with `access: 'private'` and `ttlDays` set to the remaining registration window.
- Optional server-side environment overrides (never use a `VITE_` prefix):
  - `WEDDING_HOST` — exact hostname, without scheme or path.
  - `WEDDING_START` — defaults to midnight IST on 14 December 2026 (`2026-12-14T00:00:00+05:30`). The portal accepts requests for seven days starting then.
  - `WEDDING_SECRET` — optional custom HMAC session signing secret (otherwise derived deterministically from the connected store credentials).
  - `WEDDING_GUEST_CODE` and `WEDDING_ADMIN_CODE` — override the built-in server-side password hashes.

Run `node --test scripts/test-wedding-blob.mjs` to verify the private Blob adapter locally.
