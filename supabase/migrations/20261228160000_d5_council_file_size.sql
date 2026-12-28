-- Package D5c: council documents can be up to 50 MB (owner, 28 Dec 2026).
--
-- A council can publish its whole DCP as one PDF: Bayside's is 34.9 MB. 50 MB
-- is also the most Supabase's free plan takes in one file. Council documents
-- only: files on a site keep their 20 MB limit, in their own table and bucket.
-- No row changes, and nothing on a site reads either of these.

alter table public.council_documents drop constraint council_documents_size_bytes_check;
alter table public.council_documents add constraint council_documents_size_bytes_check check (size_bytes > 0 and size_bytes <= 52428800);

update storage.buckets set file_size_limit = 52428800 where id = 'council-documents';
