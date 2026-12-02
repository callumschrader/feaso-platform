-- Phase 3a / 5: monthly API spend per organisation (approved addition 3d).
--
-- For now this covers research runs only. Document-extraction cost (lender
-- term sheets) gets a home when that feature is built.
--
-- security_invoker = true: the view applies the caller's RLS on research_runs,
-- so it never reveals another organisation's spend. Because Analysts cannot
-- see other people's private sites, ENFORCING the cap must happen server-side
-- with the secret key, which sees every run in the org.

create view public.api_spend
with (security_invoker = true)
as
select
  r.org_id,
  date_trunc('month', r.started_at at time zone 'Australia/Sydney')::date as month,
  sum(r.cost_aud) as cost_aud,
  count(*)::int   as runs
from public.research_runs r
group by r.org_id, date_trunc('month', r.started_at at time zone 'Australia/Sydney');

revoke all on public.api_spend from anon;
revoke insert, update, delete, truncate, references, trigger on public.api_spend from authenticated;
