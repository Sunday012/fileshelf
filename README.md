# File Shelf on Vercel

Standalone file sharing with a public, no-login shelf and an owner-only dashboard. Files are private by default. Publishing enables a file's link; taking it private blocks new requests to that same link. It cannot recall copies that were already downloaded.

## Set up the database and owner

1. Use a dedicated Supabase project. In its SQL Editor, run [supabase/001_fileshelf.sql](supabase/001_fileshelf.sql) once. This creates the metadata table and a private Storage bucket named `fileshelf`. Do not add anonymous bucket policies.
2. In **Authentication → Users → Add user**, create or select the email/password user who will own File Shelf. Confirm the email, and copy that user's **User UID**. Use a strong password and do not put it in environment variables or the repo. The app does not offer public registration. If the project is dedicated to File Shelf, disable public sign-ups in Auth settings.
3. Import this repository into Vercel as a **Next.js** project. For a separate test project, configure the `vercel-supabase` branch first; keep the previous hosted app live while you verify this one. Use Node.js 22 or newer.

## Environment variables

Copy the names from [.env.example](.env.example). In Vercel project settings, set these for the environment you are deploying:

| Name | Value |
|---|---|
| `SUPABASE_URL` | The Supabase project URL, e.g. `https://<ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | The Supabase publishable key from the project API Keys page |
| `SUPABASE_SECRET_KEY` | The server-only Supabase secret key; mark it sensitive |
| `FILE_SHELF_OWNER_ID` | The Supabase Auth User UID of the sole owner |

Do not prefix the secret with `NEXT_PUBLIC_`. For local development you can put the same values in an untracked `.env.local`. Do not put secrets in a GitHub issue, commit, or chat. For Vercel, make sure Deployment Protection does not require a Vercel login for the public production URL.

```sh
npm ci
npm test
npm run build
npm run dev
```

## Verify before switching links

- In a signed-out browser, open `/` and confirm the shelf is accessible without an account.
- In `/manage`, sign in as the owner. Upload a harmless test file larger than 6 MB (up to 25 MB), and confirm it shows as private. The browser sends bytes directly to Supabase Storage using signed resumable uploads, not through Vercel Functions.
- Publish and download from a separate signed-out window, then make the file private and confirm that same download link stops working. Existing downloads cannot be recalled.
- The current Sites-hosted files **do not auto-migrate**. If it contains any uploads, re-upload only the files you intend to carry over. The new app starts with an empty shelf and its own links.

The server validates Supabase identity and authorizes only the configured user ID. It checks metadata before every download and streams the attachment without sending the storage signing URL to the visitor. Service credentials never enter the browser bundle.
