# File Shelf on Vercel with Neon

Invite-only file sharing with public downloads. Uploads start private. Publish a file to list it and enable its link; making it private blocks new requests to that link. Uploaded bytes live in a **private Vercel Blob store**. Neon stores file metadata and supplies email sign-in.

## Set up and deploy

1. Create or select a dedicated **Neon** database. Run [neon/001_fileshelf.sql](neon/001_fileshelf.sql) and then [neon/002_raise_upload_limit.sql](neon/002_raise_upload_limit.sql) in the SQL Editor on that branch. Then apply [neon/003_invited_uploaders.sql](neon/003_invited_uploaders.sql). Set `DATABASE_URL` to its pooled connection string.
2. Enable **Neon Auth** on that branch and allow email sign-in with one-time codes for existing accounts. Create the owner user in that branch's Auth console, then set `FILE_SHELF_OWNER_ID` to the user's ID and `FILE_SHELF_OWNER_EMAIL` to that user's email. Keep email sign-ups disabled. Create each invitee as a regular user in the dedicated Neon console before allowing their email in File Shelf. File Shelf sends codes only to the owner and approved emails and binds each uploader to their verified Neon account. Add the deployed app's origin to your Neon Auth trusted domains. Set the Auth URL and generate the cookie secret locally (for example, `openssl rand -base64 32`).
3. Import **this branch** into Vercel as a **Next.js** project and use Node.js 22 or newer. Create and connect a **Private** Blob store under the project's Storage settings. It supplies `BLOB_READ_WRITE_TOKEN`. Do not connect a Public Blob store.
4. Fill the environment variables listed in [.env.example](.env.example) in the Vercel project and redeploy. Set database credentials, cookie secret, and Blob token as sensitive. Do not commit them or add a `NEXT_PUBLIC_` prefix. To serve public downloads, use a production URL that does not require Vercel Deployment Protection sign-in.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Neon pooled Postgres URL |
| `NEON_AUTH_BASE_URL` | Base URL of Neon Auth on that database branch |
| `NEON_AUTH_COOKIE_SECRET` | Secure random secret for the signed session cache, at least 32 characters |
| `FILE_SHELF_OWNER_ID` | Exact Neon Auth user ID permitted to manage files |
| `FILE_SHELF_OWNER_EMAIL` | Owner email allowed to request a sign-in code |
| `BLOB_READ_WRITE_TOKEN` | Server-side token from the private Vercel Blob store |

## Build and test

```sh
npm ci
npm test
npm run build
npm run dev
```

The tests run with simulated identity/storage. The acceptance test on your deployed URL is: sign in at `/manage`, select or drag in two test files (include one above 6 MB, each up to 50 MB), upload them, confirm both are private, publish one, then download it from a signed-out browser. Make the file private and confirm that same link stops working. Existing downloads cannot be recalled.

The browser queues up to 20 files at a time, checks each file separately, and continues after individual failures. You can retry failed files without retrying successful ones. Uploads travel directly from the browser to private Blob using a short-lived token limited to the reserved file. The app checks the stored file size before finalizing it. Downloads recheck the visibility record and proxy the private stream rather than exposing a storage link.

The older Sites-hosted File Shelf stays independent. Its uploaded files and links do **not** move automatically.

## Install File Shelf

Open the public URL in a compatible browser and choose **Install app**. On iPhone use Safari’s **Share → Add to Home Screen**. The PWA opens the public shelf in its own window. It needs internet to browse or download current files. It does not cache files, visibility data, or private areas.

## Invite uploaders
Only the configured owner can add and revoke uploader access. Create the person as a regular user in the dedicated Neon Auth project (do not enable public registration), then add their email in **Manage files → Invite uploaders** and share the sign-in link yourself. File Shelf does not send invitation email; Neon sends a code when the recipient requests one. Uploaders manage only their own files, and can have up to 20 files, including incomplete uploads. The shelf has 250 slots total. Revocation blocks private file access and management but does not unpublish existing public files. Existing files stay under the original owner's account.
