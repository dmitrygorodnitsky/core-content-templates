-- columns: id at_ms states origin lead_id source_time visit declared cid link_code account_id order_ref order_id order_states invoice_ref invoice_id provider onboarding verified
-- Resolve authoritative references in both directions. The UI still uses the
-- invoice service for calculated balances and actual payment records.
checkouts AS (
 SELECT f.form_id AS id,f.organization_id AS org,f.created,
        f.metadata#>'{PLAN_SUBSCRIPTION,purchase}' AS purchase,
        f.metadata#>'{PLAN_SUBSCRIPTION,originLeadFormId}' AS origin,
        f.attributes->(f.type_id::text) AS attrs
 FROM period p JOIN form f ON f.organization_id=p.org AND f.created>=p.lo AND f.created<p.hi
 JOIN form_type ft ON ft.form_type_id=f.type_id AND ft.code='PLAN_SUBSCRIPTION'
), linked AS (
 SELECT c.*,l.form_id AS lead_id,CASE WHEN c.origin IS NULL OR c.origin='null'::jsonb THEN c.created ELSE l.created END AS source_time,
        CASE WHEN c.origin IS NULL OR c.origin='null'::jsonb THEN c.attrs ELSE l.attributes->(l.type_id::text) END AS a,
        b.account_id,o.order_id,i.invoice_id,o.metadata->'PLAN_SUBSCRIPTION_ONBOARDING' AS setup
 FROM checkouts c
 LEFT JOIN form l ON l.organization_id=c.org AND to_jsonb(l.form_id)=c.origin AND l.created<=c.created AND l.type_id IN
  (SELECT form_type_id FROM form_type WHERE code IN ('SNOW_REMOVAL_REQUEST_DEMO','FIELD_SERVICE_EARLY_ACCESS','REQUEST_DEMO_FORM_TYPE','GENERAL_PARTNERS_FORM'))
 LEFT JOIN account b ON b.organization_id=c.org AND to_jsonb(b.account_id)=c.purchase->'accountId'
   AND b.metadata#>'{PLAN_SUBSCRIPTION,sourceFormId}'=to_jsonb(c.id)
 LEFT JOIN orders o ON o.organization_id=c.org AND to_jsonb(o.order_id)=c.purchase->'orderId' AND o.account_id=b.account_id
   AND o.metadata#>'{PLAN_SUBSCRIPTION,sourceFormId}'=to_jsonb(c.id)
   AND o.type_id IN (SELECT order_type_id FROM order_type WHERE code='SERVICEWAND_SUBSCRIPTION')
 LEFT JOIN invoice i ON i.organization_id=c.org AND to_jsonb(i.invoice_id)=c.purchase->'invoiceId' AND i.order_id=o.order_id
   AND i.metadata#>'{PLAN_SUBSCRIPTION,sourceFormId}'=to_jsonb(c.id)
), facts AS (
 SELECT id,floor(extract(epoch FROM created)*1000)::bigint,
   (SELECT string_agg(ws.code,'|' ORDER BY ws.code) FROM form_state_mapping sm JOIN workflow_state ws USING(workflow_state_id) WHERE sm.form_id=l.id),
   (origin IS NOT NULL AND origin<>'null'::jsonb)::int,lead_id,floor(extract(epoch FROM source_time)*1000)::bigint,
   md5(nullif(a#>>'{SW_VISIT_ID,value}','')),a#>>'{SW_CAMPAIGN_KEY,value}',md5(nullif(a#>>'{SW_CID,value}','')),a#>>'{SW_LINK_CODE,value}',
   account_id,(nullif(purchase->>'orderId','') IS NOT NULL)::int,order_id,
   (SELECT string_agg(ws.code,'|' ORDER BY ws.code) FROM order_state_mapping sm JOIN workflow_state ws USING(workflow_state_id) WHERE sm.order_id=l.order_id),
   (nullif(purchase->>'invoiceId','') IS NOT NULL)::int,invoice_id,
   CASE WHEN jsonb_typeof(setup#>'{records,organization}')='number' THEN setup#>>'{records,organization}' END,setup->>'status',
   coalesce(setup->'graphVerified'='true'::jsonb
     AND setup#>'{plan,source,sourceFormId}'=to_jsonb(id) AND setup#>'{plan,source,accountId}'=to_jsonb(account_id)
     AND setup#>'{plan,source,orderId}'=to_jsonb(order_id) AND setup#>'{plan,source,invoiceId}'=to_jsonb(invoice_id),false)::int
 FROM linked l
)
