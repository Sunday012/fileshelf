-- Run after 001 on the intended File Shelf database. The size cap is 50 MiB.
ALTER TABLE public.fileshelf_files
  DROP CONSTRAINT fileshelf_files_size_check,
  ADD CONSTRAINT fileshelf_files_size_check CHECK (size BETWEEN 1 AND 52428800);
