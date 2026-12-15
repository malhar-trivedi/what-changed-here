-- Registry cleanup (feasibility.sql Step 1).
-- Parameters: $registry_csv (path to registry.csv), $as_of (the registry download date).
-- Same filters and date rules as the feasibility run, with $as_of in place of current_date so
-- the output does not depend on the day the pipeline is run. ownership_name is kept for the
-- name fallback in 03_tenants.sql; naics and lic_desc (lic_code_description) for its type;
-- corridor (business_corridor) for its storefront flag.
CREATE OR REPLACE TABLE registry AS
SELECT
  uniqueid, ownership_name, dba_name, full_business_address AS address, business_zip AS zip,
  neighborhoods_analysis_boundaries AS hood, self_reported_naics_code AS naics,
  lic_code_description AS lic_desc, business_corridor AS corridor,
  administratively_closed IS NOT NULL AS admin_closed,
  CASE WHEN CAST(location_start_date AS DATE) BETWEEN DATE '1900-01-01' AND CAST($as_of AS DATE)
       THEN CAST(location_start_date AS DATE) END AS start_date,
  CASE WHEN CAST(location_end_date AS DATE) <= CAST($as_of AS DATE)
       THEN CAST(location_end_date AS DATE) END AS end_date,
  ST_GeomFromText(location) AS geom
FROM read_csv($registry_csv, all_varchar = true)
WHERE location IS NOT NULL AND neighborhoods_analysis_boundaries IS NOT NULL;
