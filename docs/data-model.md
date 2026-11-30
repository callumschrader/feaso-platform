# Feasibility Platform — Data Model (v1)

Database: Supabase Postgres (Sydney). All tables have `id uuid pk default gen_random_uuid()`, `created_at timestamptz default now()` and `updated_at timestamptz`. Every table except `organisations` carries `org_id`, and row-level security (RLS) restricts every row to members of that org.

Ask before changing this schema. Changes go through migrations in `/supabase/migrations`.

## Tables

### organisations
| Column | Type | Notes |
| --- | --- | --- |
| name | text | e.g. "JAC Projects" |
| logo_path | text | Supabase Storage path |
| defaults | jsonb | Organisation defaults (see "Defaults" below) |
| monthly_spend_cap_aud | numeric | Default 100 (Claude API) |

### memberships
| Column | Type | Notes |
| --- | --- | --- |
| org_id | uuid fk organisations | |
| user_id | uuid fk auth.users | |
| role | text check in ('admin','analyst','viewer') | |
| display_name | text | |
Unique (org_id, user_id).

### sites
| Column | Type | Notes |
| --- | --- | --- |
| org_id | uuid | |
| created_by | uuid fk auth.users | |
| name | text | |
| address | text | |
| lat, lng | double precision | from geocoding |
| lot_dp | text | e.g. "Lot 15 DP 13843" |
| council | text | e.g. "Canterbury-Bankstown LEP 2023 / DCP 2023" |
| site_area_m2 | numeric | |
| frontage_m | numeric | |
| zone | text | e.g. "R2 Low Density" |
| permissibility | text check in ('Permitted','Prohibited','Check') | |
| pathway | text | DA / CDC / Housing SEPP LMR |
| controls | jsonb | `{minLot, minFront, maxFSR, maxHt, minSub, sitePerDwelling}`, each with `{value, source, accepted}` |
| checks | jsonb | `{"<item>": {"s": status, "n": note}}`, using the checklist items from the current tool |
| status | text check in ('screening','full','offer','acquired','not_proceeding') | pipeline |
| research_status | text check in ('none','requested','running','done','failed') | |
| visibility | text check in ('private','organisation') | default private |
| active_scenario_id | uuid | |

### scenarios
| Column | Type | Notes |
| --- | --- | --- |
| org_id, site_id | uuid | |
| name | text | e.g. "Duplex – sell both" |
| dev_type | text check in ('duplex','townhouses') | extendable |
| mode | text check in ('quick','full') | |
| product | jsonb | type-specific selectors (see calc-spec) |
| inputs | jsonb | all engine inputs (see calc-spec, "Inputs") |
| results | jsonb | last computed outputs (cached; recomputed on read) |
| lender_terms_id | uuid null | |

### research_runs
| Column | Type | Notes |
| --- | --- | --- |
| org_id, site_id | uuid | |
| run_by | uuid | |
| started_at, finished_at | timestamptz | |
| step_planning | jsonb | Planning Portal results + layer sources |
| step_claude | jsonb | structured output per research-brief.md |
| step_sales | jsonb | adapter results |
| model | text | |
| searches | int | |
| cost_aud | numeric | |
| status | text | ok / partial / failed |
| error | text | |

### sales_evidence
| Column | Type | Notes |
| --- | --- | --- |
| org_id, site_id | uuid | |
| address | text | |
| sold_date | date | |
| price | numeric | |
| land_m2, gfa_m2 | numeric null | |
| beds, baths, cars | int null | |
| adjustment_pct | numeric default 0 | |
| source | text | 'manual','paste','csv','claude','domain' |
| source_url | text null | |
| licensed | boolean default false | true = hide from public links |
| included | boolean default true | |
Unique (site_id, address, sold_date).

### lender_terms
| Column | Type | Notes |
| --- | --- | --- |
| org_id | uuid | |
| site_id | uuid null | null = organisation-wide |
| lender | text | |
| facility_limit | numeric | |
| lcr_pct, lvr_pct, interest_rate_pct, establishment_fee_pct, line_fee_pct | numeric | |
| term_months | int | |
| presales_required, equity_required | text | |
| conditions | jsonb | string array |
| file_path | text | Storage path of the uploaded document |

### reports
| Column | Type | Notes |
| --- | --- | --- |
| org_id, site_id, scenario_id | uuid | |
| version | int | |
| snapshot | jsonb | frozen inputs + results + research at publish |
| pdf_path, docx_path, xlsx_path | text | |
| published | boolean | |
| public_token | text null | random, for share links |
| public_expires_at | timestamptz null | |

### audit_log
| Column | Type | Notes |
| --- | --- | --- |
| org_id, user_id | uuid | |
| action | text | create / update / publish / export / delete / research / share |
| entity, entity_id | text, uuid | |
| detail | jsonb | |

### api_spend (view or table)
Monthly totals per organisation from `research_runs.cost_aud` plus document extraction calls. Used to enforce the cap.

## Row-level security (summary)
- **Read:** a member of `org_id` can read sites where `visibility = 'organisation'` OR `created_by = auth.uid()`. Admins read all sites in the org. The same rule applies to child tables through `site_id`.
- **Write:** Analysts and Admins write their own sites; Admins write any site in the org. Viewers write nothing.
- **Public links:** served by a server route that checks `public_token` and `public_expires_at` using the service role. Never exposed through RLS.

## Defaults (organisations.defaults)
```json
{
  "buildRates": {"duplex": {"Standard": 3500, "Premium": 4200, "Luxury": 5200},
                 "townhouses": {"Standard": 3400, "Premium": 4100, "Luxury": 5000}},
  "typeAdj": {"Attached side-by-side": 1.0, "Detached side-by-side": 1.06, "Front & back": 1.08},
  "programme": {"approve": 3, "build": 10, "sell": 2},
  "prelimsPct": 6, "hbcfPct": 1.2, "lslPct": 0.25, "contingencyPct": 7.5,
  "lvrPct": 70, "ratePct": 8.5, "estabPct": 1.0, "targetMarginPct": 20,
  "agentPct": 2.0, "marketing": 25000, "saleLegalPerDwelling": 3500,
  "dutyTable": "NSW-2026-27"
}
```
The townhouse build rates are placeholders for Callum to confirm.

## Migration from the current tool
A one-off script reads the JSON export of each current site and creates one `sites` row plus one `scenarios` row (dev_type 'duplex'). Field mapping:
- `siteArea` → `site_area_m2`
- `frontage` → `frontage_m`
- `minLot/minFront/maxFSR/maxHt/minSub` → `controls` (accepted: true, source: 'imported')
- `checks` → `checks`
- `comps` → `sales_evidence` (source 'manual')
- `research` → `research_runs.step_claude` (status ok)
- `product` → `scenarios.product`
- all other numeric fields → `scenarios.inputs`
