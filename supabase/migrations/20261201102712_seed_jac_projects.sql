-- Phase 3a / 6: the launch organisation.
-- A migration rather than seed.sql because the CLI runs seed.sql only against
-- a local database. Fixed id so scripts and docs can refer to it. Idempotent.
-- Townhouse build rates are placeholders for Callum to confirm.

insert into public.organisations (id, name, defaults, monthly_spend_cap_aud)
values (
  'a1ac0000-0000-4000-8000-000000000001',
  'JAC Projects',
  '{
    "buildRates": {"duplex": {"Standard": 3500, "Premium": 4200, "Luxury": 5200},
                   "townhouses": {"Standard": 3400, "Premium": 4100, "Luxury": 5000}},
    "typeAdj": {"Attached side-by-side": 1.0, "Detached side-by-side": 1.06, "Front & back": 1.08},
    "programme": {"approve": 3, "build": 10, "sell": 2},
    "prelimsPct": 6, "hbcfPct": 1.2, "lslPct": 0.25, "contingencyPct": 7.5,
    "lvrPct": 70, "ratePct": 8.5, "estabPct": 1.0, "targetMarginPct": 20,
    "agentPct": 2.0, "marketing": 25000, "saleLegalPerDwelling": 3500,
    "dutyTable": "NSW-2026-27"
  }'::jsonb,
  100
)
on conflict (id) do nothing;
