# File Shelf

A small, owner-managed file sharing app. Uploads start private. Publish a file to list it on the public shelf and share its download link. Making it private removes it from the shelf and disables that link for visitors; it cannot recall copies already downloaded.

- Owner dashboard: upload, publish, make private, copy public links, and delete.
- Public shelf: search and download, no account required.
- Up to 25 MB per file. Uploaded files are served as attachments, not embedded on the site.

## Build and test

Use Node.js 22.13+ (the test suite uses the built-in SQLite module). No npm dependencies.

```sh
npm run build
npm test
```

The test suite checks owner-only management, private-by-default uploads, public downloads, revocation, and upload limits. It runs against an in-memory database and a test bucket.

## Hosting

The app is a Cloudflare Worker designed to run **behind OpenAI Sites authentication**. The Worker entry point is `dist/server/index.js`. Bind D1 as `DB` and R2 as `FILES`, apply `drizzle/0000_files.sql`, and set `OWNER_EMAIL` as a server-side environment variable. For a new OpenAI Sites project, supply your own untracked `.openai/hosting.json` with its `project_id` and the two bindings. Do not expose the Worker directly: its owner authorization relies on identity headers set and protected by the Sites gateway. GitHub Pages alone cannot run this app.

Uploaded files, runtime secrets, and the active deployment's hosting configuration are not stored in this repository.
