-- Apply after 002. Run as one DO statement in the dedicated File Shelf database.
DO $migration$
BEGIN
  ALTER TABLE public.fileshelf_files ADD COLUMN IF NOT EXISTS owner_id text;
  CREATE INDEX IF NOT EXISTS fileshelf_owned_created_idx
    ON public.fileshelf_files(owner_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS public.fileshelf_uploaders (
    email text PRIMARY KEY CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
    account_id text UNIQUE,
    active boolean NOT NULL DEFAULT true,
    added_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS public.fileshelf_guard (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton)
  );
  INSERT INTO public.fileshelf_guard DEFAULT VALUES ON CONFLICT DO NOTHING;
  REVOKE ALL ON public.fileshelf_uploaders, public.fileshelf_guard FROM PUBLIC;
  CREATE OR REPLACE FUNCTION public.fileshelf_reserve(o_id uuid, o_name text, o_size integer, o_owner text)
  RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, public AS $body$
  BEGIN
    PERFORM singleton FROM public.fileshelf_guard FOR UPDATE;
    IF (SELECT count(*) FROM public.fileshelf_files) >= 250 THEN RETURN false; END IF;
    IF o_owner IS NOT NULL THEN
      PERFORM 1 FROM public.fileshelf_uploaders WHERE active AND account_id=o_owner FOR SHARE;
      IF NOT FOUND THEN RETURN false; END IF;
      IF (SELECT count(*) FROM public.fileshelf_files WHERE owner_id=o_owner) >= 20 THEN RETURN false; END IF;
    END IF;
    INSERT INTO public.fileshelf_files(id,name,size,owner_id) VALUES(o_id,o_name,o_size,o_owner);
    RETURN true;
  END;
  $body$;
  REVOKE ALL ON FUNCTION public.fileshelf_reserve(uuid,text,integer,text) FROM PUBLIC;
END;
$migration$;
