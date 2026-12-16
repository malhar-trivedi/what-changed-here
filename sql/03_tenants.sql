-- One row per registry row matched to a building, with the tenant fields of the bundle contract
-- (docs/bundle-contract.md). Needs scope, reg_building, reg_place and places from 02_join.sql.
--   name:   dba_name; if blank or N/A the owner name; if that is blank too, '(unnamed)'
--   status: closed_unknown when administratively closed (end is then null), closed when the row
--           has an end date on or before the as-of date, else open
--   type:   display label, first available of (contract section "Type"):
--             1. the linked place's basic_category, underscores to spaces, first letter upper-case
--             2. lic_code_description unless blank or 'Multiple', lower-cased then first letter
--                upper-case
--             3. the NAICS sector name of the first two digits of self_reported_naics_code, when
--                the code is all digits and those two digits are a real sector
--             4. null
--   neighborhood: the registry neighborhoods_analysis_boundaries value of the row, as written; the
--                 bundle gives each building the one most of its tenants hold (scripts/layout.py)
--   place_status: the linked place's operating_status when it is open or permanently_closed;
--                 null for any other value (Overture also has temporarily_closed) and when
--                 the row is not linked
--   storefront:   false when a non-storefront signal holds, unless an override applies (contract
--                 section "Storefront"). Signals: self_reported_naics_code starts with 531; the
--                 registry address contains '#' or one of the words apt, unit, ste, suite, fl,
--                 floor, rm, room; the registry dba_name begins with a digit. Overrides:
--                 business_corridor is not blank; the row is linked to a place (reg_place only
--                 holds links that passed the place link checks).
CREATE OR REPLACE TABLE tenants AS
WITH sectors(prefix, sector) AS (VALUES
  ('11', 'Agriculture, forestry and fishing'),
  ('21', 'Mining and oil and gas'),
  ('22', 'Utilities'),
  ('23', 'Construction'),
  ('31', 'Manufacturing'), ('32', 'Manufacturing'), ('33', 'Manufacturing'),
  ('42', 'Wholesale trade'),
  ('44', 'Retail trade'), ('45', 'Retail trade'),
  ('48', 'Transportation and warehousing'), ('49', 'Transportation and warehousing'),
  ('51', 'Information'),
  ('52', 'Finance and insurance'),
  ('53', 'Real estate and rental'),
  ('54', 'Professional, scientific and technical services'),
  ('55', 'Management of companies'),
  ('56', 'Administrative and support services'),
  ('61', 'Educational services'),
  ('62', 'Health care and social assistance'),
  ('71', 'Arts, entertainment and recreation'),
  ('72', 'Accommodation and food services'),
  ('81', 'Other services'),
  ('92', 'Public administration')
),
base AS (
  SELECT
    m.uniqueid,
    rb.building_gers_id,
    COALESCE(
      CASE WHEN upper(trim(m.dba_name)) NOT IN ('', 'N/A') THEN m.dba_name END,
      CASE WHEN upper(trim(m.ownership_name)) NOT IN ('', 'N/A') THEN m.ownership_name END,
      '(unnamed)'
    ) AS name,
    COALESCE(CASE WHEN upper(trim(m.address)) NOT IN ('', 'N/A') THEN m.address END, '') AS address,
    year(m.start_date) AS start_year,
    CASE WHEN NOT m.admin_closed THEN year(m.end_date) END AS end_year,
    CASE WHEN m.admin_closed THEN 'closed_unknown'
         WHEN m.end_date IS NOT NULL THEN 'closed'
         ELSE 'open' END AS status,
    p.basic_category AS category,
    m.hood AS neighborhood,
    rp.place_gers_id,
    CASE WHEN p.operating_status IN ('open', 'permanently_closed') THEN p.operating_status END
      AS place_status,
    nullif(trim(m.corridor), '') IS NOT NULL OR rp.place_gers_id IS NOT NULL AS storefront_override,
    COALESCE(left(nullif(trim(m.naics), ''), 3) = '531', false)
      OR COALESCE(regexp_matches(m.address,
                                 '(?i)(#|\b(apt|unit|ste|suite|fl|floor|rm|room)\b)'), false)
      OR COALESCE(regexp_matches(trim(m.dba_name), '^[0-9]'), false) AS storefront_signal,
    -- the three candidate labels before their first letter is capitalised (null when unusable)
    replace(nullif(trim(p.basic_category), ''), '_', ' ') AS category_text,
    CASE WHEN lower(trim(m.lic_desc)) NOT IN ('', 'multiple') THEN lower(trim(m.lic_desc)) END
      AS license_text,
    nullif(trim(m.naics), '') AS naics_code
  FROM scope m
  JOIN reg_building rb USING (uniqueid)
  LEFT JOIN reg_place rp USING (uniqueid)
  LEFT JOIN places p ON p.id = rp.place_gers_id
)
SELECT
  b.uniqueid, b.building_gers_id, b.name, b.address, b.start_year, b.end_year, b.status,
  b.category,
  COALESCE(
    upper(left(b.category_text, 1)) || substr(b.category_text, 2),
    upper(left(b.license_text, 1)) || substr(b.license_text, 2),
    s.sector
  ) AS type,
  b.place_gers_id,
  b.place_status,
  b.neighborhood,
  b.storefront_override OR NOT b.storefront_signal AS storefront
FROM base b
LEFT JOIN sectors s
  ON regexp_full_match(b.naics_code, '[0-9]{2,}') AND s.prefix = left(b.naics_code, 2);

ALTER TABLE tenants ALTER COLUMN storefront SET NOT NULL;
