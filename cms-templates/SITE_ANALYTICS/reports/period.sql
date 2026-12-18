-- Only bound report parameters. The active tenant is supplied by Core RPT.
WITH bounds AS (
 SELECT organization_id AS org,
        coalesce(nullif(trim($P{FROM_DATE}), '')::date,(now() AT TIME ZONE 'UTC')::date - 29) AS lo,
        coalesce(nullif(trim($P{TO_DATE}), '')::date,(now() AT TIME ZONE 'UTC')::date) + 1 AS hi
 FROM organization WHERE organization_id=$P{ORGANIZATION_ID} AND code='SERVICEWAND'
), period AS (
 SELECT * FROM bounds WHERE hi>lo
),
