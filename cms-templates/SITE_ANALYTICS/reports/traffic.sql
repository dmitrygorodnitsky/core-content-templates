-- columns: kind id at_ms type_code link_id link_code campaign declared cid event_key visit page_view visitor source medium landing device browser os country region page section element depth click exposure send_key message_id event_kind result_type result_key goal form_code stage action calculator
-- Only the attribution keys required to match the reports leave the database.
-- The client passes the inclusive dates for both windows.
raw_events AS (
 SELECT i.impression_id AS id,i.observed AS at_time,t.code AS kind,
        l.short_link_id AS link_id,l.code AS link_code,l.campaign_id::text AS campaign,
        i.correlation_id::text AS cid,i.event_id::text AS event_key,i.attributes AS a,
        coalesce(lower(i.attributes->>'IS_AUTOMATED')='true',false) AS automated
 FROM period p JOIN short_link l ON l.organization_id=p.org
 JOIN impression i ON i.short_link_id=l.short_link_id AND i.observed>=p.lo AND i.observed<p.hi
 JOIN impression_type t ON t.impression_type_id=i.impression_type_id
), events AS (
 SELECT r.* FROM raw_events r
 WHERE NOT automated AND NOT EXISTS (
   SELECT 1 FROM raw_events bot WHERE bot.automated AND bot.cid=r.cid AND bot.cid<>''
   AND (bot.kind='LINK_CLICK' OR (bot.kind='LINK_TRACKING' AND bot.a->>'EVENT_KIND'='REDIRECT'))
 )
), forms AS (
 SELECT f.form_id, f.created, ft.code, f.attributes->(f.type_id::text) AS a
 FROM period p JOIN form f ON f.organization_id=p.org JOIN form_type ft ON ft.form_type_id=f.type_id
 WHERE ft.code IN ('SNOW_REMOVAL_REQUEST_DEMO','FIELD_SERVICE_EARLY_ACCESS','REQUEST_DEMO_FORM_TYPE','GENERAL_PARTNERS_FORM')
 AND ((f.created>=p.lo AND f.created<p.hi) OR EXISTS (
   SELECT 1 FROM events e WHERE e.kind='GOAL_COMPLETED' AND e.a->>'RESULT_TYPE'='Form'
   AND e.a->>'RESULT_KEY'=f.form_id::text
 ))
), facts AS (
 SELECT 'EVENT',id,floor(extract(epoch FROM at_time)*1000)::bigint,kind,link_id,link_code,campaign,a->>'CAMPAIGN_KEY',
        md5(nullif(cid,'')),md5(nullif(event_key,'')),md5(nullif(a->>'VISIT_ID','')),
        md5(nullif(a->>'PAGE_VIEW_ID','')),md5(nullif(a->>'VISITOR_ID','')),
        a->>'SOURCE',a->>'MEDIUM',a->>'ENTRY_PAGE',a->>'DEVICE_TYPE',a->>'BROWSER_FAMILY',a->>'OS_FAMILY',
        a->>'COUNTRY_CODE',a->>'REGION_CODE',a->>'PAGE_CODE',a->>'SECTION_CODE',a->>'ELEMENT_CODE',a->>'DEPTH_PERCENT',
        md5(nullif(a->>'CLICK_ID','')),md5(nullif(a->>'EXPOSURE_ID','')),md5(nullif(a->>'SEND_KEY','')),
        a->>'DISTRIBUTION_RUN_MESSAGE_ID',a->>'EVENT_KIND',a->>'RESULT_TYPE',
        CASE WHEN a->>'RESULT_TYPE'='Form' THEN a->>'RESULT_KEY' ELSE md5(nullif(a->>'RESULT_KEY','')) END,
        a->>'GOAL_CODE',a->>'FORM_CODE',a->>'STAGE',a->>'ACTION',a->>'CALCULATOR_CODE'
 FROM events
 UNION ALL
 SELECT 'FORM',form_id,floor(extract(epoch FROM created)*1000)::bigint,code,NULL,a#>>'{SW_LINK_CODE,value}',
        NULL,a#>>'{SW_CAMPAIGN_KEY,value}',md5(nullif(a#>>'{SW_CID,value}','')),NULL,md5(a#>>'{SW_VISIT_ID,value}'),
        NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL
 FROM forms WHERE nullif(a#>>'{SW_VISIT_ID,value}','') IS NOT NULL
)
