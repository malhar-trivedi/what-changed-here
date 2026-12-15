-- One row per registry row matched to a building, with the tenant fields of the bundle contract
-- (docs/bundle-contract.md). Needs mission, reg_building, reg_place and places from 02_join.sql.
--   name:   dba_name; if blank or N/A the owner name; if that is blank too, '(unnamed)'
--   status: closed_unknown when administratively closed (end is then null), closed when the row
--           has an end date on or before the as-of date, else open
CREATE OR REPLACE TABLE tenants AS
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
  rp.place_gers_id
FROM mission m
JOIN reg_building rb USING (uniqueid)
LEFT JOIN reg_place rp USING (uniqueid)
LEFT JOIN places p ON p.id = rp.place_gers_id;
