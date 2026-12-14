-- Apply after 003, as a single SQL statement. Registration is closed until explicitly enabled.
DO $migration$
BEGIN
  ALTER TABLE public.fileshelf_guard ADD COLUMN IF NOT EXISTS public_signup boolean NOT NULL DEFAULT false;
  CREATE TABLE IF NOT EXISTS public.fileshelf_shelves (
    account_id text PRIMARY KEY, public_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS public.fileshelf_code_requests (
    address_hash text NOT NULL, requested_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS fileshelf_code_requests_at ON public.fileshelf_code_requests(requested_at);
  REVOKE ALL ON public.fileshelf_shelves, public.fileshelf_code_requests FROM PUBLIC;
  INSERT INTO public.fileshelf_shelves(account_id,active)
    SELECT account_id,active FROM public.fileshelf_uploaders WHERE account_id IS NOT NULL ON CONFLICT DO NOTHING;

  CREATE OR REPLACE FUNCTION public.fileshelf_rate_code(o_hash text)
  RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,public AS $body$
  BEGIN
    IF NOT (SELECT public_signup FROM public.fileshelf_guard WHERE singleton) THEN RETURN false; END IF;
    PERFORM pg_advisory_xact_lock(231845, 2337);
    DELETE FROM public.fileshelf_code_requests WHERE requested_at < now()-interval '1 day';
    IF (SELECT count(*) FROM public.fileshelf_code_requests WHERE requested_at >= now()-interval '1 hour') >= 20
       OR (SELECT count(*) FROM public.fileshelf_code_requests WHERE address_hash=o_hash) >= 4
       OR EXISTS(SELECT 1 FROM public.fileshelf_code_requests WHERE address_hash=o_hash AND requested_at >= now()-interval '1 minute')
    THEN RETURN false; END IF;
    INSERT INTO public.fileshelf_code_requests(address_hash) VALUES(o_hash);
    RETURN true;
  END;
  $body$;
  REVOKE ALL ON FUNCTION public.fileshelf_rate_code(text) FROM PUBLIC;

  CREATE OR REPLACE FUNCTION public.fileshelf_reserve(o_id uuid, o_name text, o_size integer, o_owner text)
  RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,public AS $body$
  BEGIN
    PERFORM singleton FROM public.fileshelf_guard FOR UPDATE;
    IF (SELECT count(*) FROM public.fileshelf_files) >= 250
       OR (SELECT coalesce(sum(size),0) FROM public.fileshelf_files) + o_size > 786432000
    THEN RETURN false; END IF;
    IF o_owner IS NOT NULL THEN
      PERFORM 1 FROM public.fileshelf_shelves WHERE account_id=o_owner AND active FOR SHARE;
      IF NOT FOUND THEN RETURN false; END IF;
      IF (SELECT count(*) FROM public.fileshelf_files WHERE owner_id=o_owner) >= 20
         OR (SELECT coalesce(sum(size),0) FROM public.fileshelf_files WHERE owner_id=o_owner) + o_size > 104857600
      THEN RETURN false; END IF;
    END IF;
    INSERT INTO public.fileshelf_files(id,name,size,owner_id) VALUES(o_id,o_name,o_size,o_owner);
    RETURN true;
  END;
  $body$;
  REVOKE ALL ON FUNCTION public.fileshelf_reserve(uuid,text,integer,text) FROM PUBLIC;
END;
$migration$;
