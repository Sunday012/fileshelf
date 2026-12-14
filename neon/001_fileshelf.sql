-- Run in the intended Neon database and branch.
CREATE TABLE IF NOT EXISTS fileshelf_files (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 180),
  size integer NOT NULL CHECK (size BETWEEN 1 AND 26214400),
  created_at timestamptz NOT NULL DEFAULT now(),
  ready boolean NOT NULL DEFAULT false,
  is_public boolean NOT NULL DEFAULT false,
  CHECK (ready OR NOT is_public)
);
CREATE INDEX IF NOT EXISTS fileshelf_public_created_idx
ON fileshelf_files (created_at DESC) WHERE ready AND is_public;
REVOKE ALL ON fileshelf_files FROM PUBLIC;
