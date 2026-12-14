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

## Vercel preparation (unverified against live storage)

The local Vite demo continues to use SQLite. The separate Vercel function in `api/wedding.js` requires only a connected **private** Blob store. The wedding variables below are optional overrides. Keep cloud testing on fictional data until the store, hosting limits, authentication and cleanup have been verified.

Use the project's server-side environment variables, never a VITE_ prefix.

- Connect the store with Vercel OIDC and BLOB_STORE_ID. The handler also accepts BLOB_READ_WRITE_TOKEN_STORE_ID for a connection with a custom prefix. Revoke exposed static credentials in Vercel.
- WEDDING_HOST is the exact hostname, without scheme or path.
- WEDDING_START defaults to midnight IST on 14 December 2026. Override with an ISO timestamp including timezone. The site accepts requests for seven days starting then. Changing the start also changes the record namespace.
- By default a random key is created once in the private store. For independent key storage set WEDDING_SECRET before first use to a unique random secret of at least 32 characters. Keep it stable and private. Losing it prevents recovery of the encrypted records.
- WEDDING_GUEST_CODE and WEDDING_ADMIN_CODE override the built-in server-side password hashes. Never use the demo admin password for real IDs. Restrict staff access before going live. Sessions are signed and last an hour. Logout removes the local cookie. Login throttling is per function instance.

Each guest uses one private encrypted object, with a combined upload limit of 2 MB. The desk reads the encrypted metadata from a listing. Access closes at the cutoff. The storage lifetime rounds the remaining time up to whole days, so deletion can lag the cutoff. Verify removal separately. No copy of the local database is uploaded.

Budget at least 1,200 advanced operations for 400 adults (existence checks, writes and expiry settings), plus one lead lookup per additional family member. Refreshes, retries, uncached document lookups and other team usage consume additional quota. Check remaining usage before opening. Do not run load tests against the live store.

Run `node --test scripts/test-wedding-blob.mjs` to test the adapter with an in-memory substitute.
