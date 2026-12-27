-- Package D1 (feedback round 1): "Accept and check later", and near misses
-- set aside (staging dry run shown to the owner first).
--
-- Two new columns on sites, both empty on every existing row. Nothing here
-- changes a stored value, a result or a request hash. The Sites list's saved
-- counts go stale once (LIST_VERSION 4 does that anyway) and refresh when a
-- site is next opened or saved.
--
-- Who may do what: as for the rest of the row. Table grants and RLS already
-- cover new columns: members who can read the site read them (Viewers too, so
-- neither holds a sale or an address), Admins and the site's owner write them.

alter table public.sites
  -- {"<To resolve item id>": {"basis", "label", "note", "by", "at"}}
  -- basis: a hash of the value when it was accepted. A different value now
  -- means the item is open again.
  add column check_later         jsonb  not null default '{}'::jsonb,
  -- Hashed property keys, never addresses: a near miss comes from research,
  -- which Viewers can't read.
  add column ignored_near_misses text[] not null default '{}';

alter table public.sites
  add constraint sites_check_later_shape check (
    jsonb_typeof(check_later) = 'object'
    and pg_column_size(check_later) <= 65536
  ),
  add constraint sites_ignored_near_misses_size check (
    cardinality(ignored_near_misses) <= 200
    and array_position(ignored_near_misses, null) is null
  );

comment on column public.sites.check_later is
  'Values accepted for now, to confirm in due diligence (Package D1): {item id: {basis, label, note, by, at}}. Never a deal-breaker, failed test, blank, undecided difference or duplicate. Viewers can read it: no names or sales. See docs/data-model.md.';
comment on column public.sites.ignored_near_misses is
  'Research near misses a person set aside (Package D1), as hashed property keys. Restorable. See docs/data-model.md.';
