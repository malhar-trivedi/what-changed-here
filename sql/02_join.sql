-- Building and place matching (feasibility.sql Steps 3 to 5), same thresholds.
-- Parameters: $buildings_parquet, $places_parquet, and $xmin, $ymin, $xmax, $ymax (the bounding
-- box of the area, scripts/areas.py). Needs the registry table from 01_registry.sql.
-- Distances in the matching are in degrees, as in the feasibility run; dist_m is the same
-- distance in meters (UTM zone 10N), kept for bridge.csv.
CREATE OR REPLACE TABLE buildings AS
SELECT id, geometry AS geom FROM read_parquet($buildings_parquet);

CREATE OR REPLACE TABLE places AS
SELECT id, names.primary AS name, confidence, operating_status, basic_category,
       addresses[1].freeform AS address, geometry AS geom
FROM read_parquet($places_parquet);

-- The registry rows inside the area.
CREATE OR REPLACE TABLE scope AS
SELECT * FROM registry
WHERE ST_Within(geom, ST_MakeEnvelope($xmin, $ymin, $xmax, $ymax));

-- Nearest building within 0.00015 degrees (about 15 m). Ties are broken by building id.
CREATE OR REPLACE TABLE reg_building AS
WITH nearest AS (
  SELECT uniqueid, building_gers_id, dist FROM (
    SELECT m.uniqueid, b.id AS building_gers_id, ST_Distance(b.geom, m.geom) AS dist,
           row_number() OVER (
             PARTITION BY m.uniqueid ORDER BY ST_Distance(b.geom, m.geom), b.id
           ) AS rn
    FROM scope m JOIN buildings b ON ST_DWithin(b.geom, m.geom, 0.00015)
  ) WHERE rn = 1
)
SELECT n.uniqueid, n.building_gers_id, n.dist,
       CASE WHEN n.dist = 0 THEN 0.0
            ELSE ST_Distance(ST_Transform(b.geom, 'EPSG:4326', 'EPSG:32610', true),
                             ST_Transform(m.geom, 'EPSG:4326', 'EPSG:32610', true))
       END AS dist_m,
       CASE WHEN n.dist = 0 THEN 'building_inside' ELSE 'building_nearest_15m' END AS match_method
FROM nearest n
JOIN buildings b ON b.id = n.building_gers_id
JOIN scope m USING (uniqueid);

-- Place link for open rows only: places within 0.0008 degrees, best Jaro-Winkler score wins, ties
-- are broken by place id. Place link checks (docs/bundle-contract.md): a candidate counts only
-- when its score is at least 0.95, or at least 0.85 and the registry address and the place's
-- first address agree (addresses_agree, registered by scripts/join.py). A row left with no
-- passing candidate has no row here, as if it had never matched a place. address_agrees is kept
-- for every linked row, for bridge.csv.
CREATE OR REPLACE TABLE reg_place AS
WITH candidates AS (
  SELECT m.uniqueid, m.dba_name, p.id AS place_gers_id, p.name AS place_name,
         jaro_winkler_similarity(lower(m.dba_name), lower(p.name)) AS score,
         m.address AS registry_address, p.address AS place_address
  FROM scope m JOIN places p ON ST_DWithin(m.geom, p.geom, 0.0008)
  WHERE m.end_date IS NULL AND NOT m.admin_closed
),
checked AS (
  SELECT *, addresses_agree(registry_address, place_address) AS address_agrees
  FROM candidates
  WHERE score >= 0.85
)
SELECT uniqueid, place_gers_id, dba_name, place_name, score, address_agrees FROM (
  SELECT *, row_number() OVER (
           PARTITION BY uniqueid ORDER BY score DESC NULLS LAST, place_gers_id
         ) AS rn
  FROM checked
  WHERE score >= 0.95 OR address_agrees
) WHERE rn = 1;
