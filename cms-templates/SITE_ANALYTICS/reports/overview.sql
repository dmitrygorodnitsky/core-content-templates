-- ServiceWand / Marketing Analytics / Overview. Bound values only.
-- Scope is deliberately fixed in SQL as well as on the report definition.
WITH args AS (
 SELECT organization_id AS org,
        coalesce(nullif(trim($P{FROM_DATE}), '')::date, (now() AT TIME ZONE 'UTC')::date - 29) AS lo,
        coalesce(nullif(trim($P{TO_DATE}), '')::date, (now() AT TIME ZONE 'UTC')::date) + 1 AS hi,
        coalesce(nullif(trim($P{CAMPAIGN_ID}), ''),'*') AS campaign,
        upper(trim($P{DETAILS})) IN ('Y','OVERVIEW') AS details,
        upper(trim($P{DETAILS}))='OVERVIEW' AS dashboard
 FROM organization
 WHERE code='SERVICEWAND' AND organization_id=$P{ORGANIZATION_ID}
), campaigns AS (
 SELECT c.marketing_campaign_id::text AS campaign, c.code
 FROM marketing_campaign c JOIN args a ON a.org=c.organization_id
), filters AS (
 SELECT a.*, a.campaign='*' OR EXISTS (
   SELECT 1 FROM campaigns c WHERE c.campaign=a.campaign AND c.code='SERVICEWAND_SITE_TRAFFIC'
 ) AS all_campaigns
 FROM args a WHERE a.hi>a.lo
), raw_events AS (
 -- Project over the previous and current window, as DataView does before filtering visits.
 SELECT i.impression_id AS id, date_trunc('milliseconds',i.observed) AS at_time,
        i.correlation_id::text AS cid, i.event_id::text AS event_key,
        t.code AS kind, l.code AS link, l.campaign_id::text AS link_campaign,
        i.attributes AS attrs, nullif(i.attributes->>'VISIT_ID','') AS vid,
        nullif(i.attributes->>'PAGE_VIEW_ID','') AS pid,
        coalesce(lower(i.attributes->>'IS_AUTOMATED')='true',false) AS automated,
        (t.code='LINK_CLICK' OR (t.code='LINK_TRACKING' AND i.attributes->>'EVENT_KIND'='REDIRECT')) AS redirect
 FROM filters a JOIN short_link l ON l.organization_id=a.org
 JOIN impression i ON i.short_link_id=l.short_link_id
 JOIN impression_type t ON t.impression_type_id=i.impression_type_id
 WHERE i.observed>=a.lo-(a.hi-a.lo) AND i.observed<a.hi
), events AS (
 SELECT r.* FROM raw_events r
 WHERE NOT r.automated AND NOT EXISTS (
   SELECT 1 FROM raw_events b WHERE b.automated AND b.redirect AND b.cid=r.cid
 )
), starts AS (
 SELECT DISTINCT ON (vid) vid, at_time, cid, attrs
 FROM events WHERE kind='VISIT_STARTED' AND vid IS NOT NULL
 ORDER BY vid,at_time,id
), visits AS (
 SELECT s.vid,s.at_time,s.cid,s.attrs->>'ENTRY_PAGE' AS landing,
        s.attrs->>'SOURCE' AS source,s.attrs->>'MEDIUM' AS medium,nullif(s.attrs->>'VISITOR_ID','') AS visitor,
        coalesce(c.campaign,'') AS campaign
 FROM starts s LEFT JOIN campaigns c ON c.campaign=s.attrs->>'CAMPAIGN_KEY'
    AND c.code<>'SERVICEWAND_SITE_TRAFFIC'
), selected AS (
 SELECT v.* FROM visits v CROSS JOIN filters a
 WHERE (a.dashboard OR v.at_time>=a.lo) AND (a.all_campaigns OR v.campaign=a.campaign)
), page_owner AS (
 SELECT DISTINCT ON (pid) pid,vid FROM events
 WHERE kind='PAGE_VIEW' AND pid IS NOT NULL AND vid IS NOT NULL
 ORDER BY pid,at_time DESC,id DESC
), pages AS (
 SELECT DISTINCT ON (coalesce(e.pid,e.event_key,e.id::text))
        coalesce(e.vid,p.vid) AS vid
 FROM events e LEFT JOIN page_owner p ON p.pid=e.pid
 JOIN visits v ON v.vid=coalesce(e.vid,p.vid)
 WHERE e.kind='PAGE_VIEW'
 ORDER BY coalesce(e.pid,e.event_key,e.id::text),e.at_time,e.id
), redirects AS (
 SELECT cid,min(link) AS link,min(link_campaign) AS campaign,min(at_time) AS at_time
 FROM events WHERE redirect AND cid IS NOT NULL
 GROUP BY cid HAVING count(DISTINCT (link,link_campaign))=1
), form_goals AS (
 SELECT DISTINCT attrs->>'RESULT_KEY' AS result_key
 FROM raw_events WHERE kind='GOAL_COMPLETED' AND attrs->>'RESULT_TYPE'='Form'
), forms AS (
 SELECT f.form_id, ft.code AS form_type,date_trunc('milliseconds',f.created) AS created,
        f.attributes->(f.type_id::text) AS fields,
        CASE WHEN f.metadata#>>'{MARKETING_LEAD,qualifiedAt}' ~ '^[0-9]{1,15}$'
          THEN (f.metadata#>>'{MARKETING_LEAD,qualifiedAt}')::bigint END AS qualified_at
 FROM filters a JOIN form f ON f.organization_id=a.org
 JOIN form_type ft ON ft.form_type_id=f.type_id
 WHERE ft.code IN ('SNOW_REMOVAL_REQUEST_DEMO','REQUEST_DEMO_FORM_TYPE',
                   'FIELD_SERVICE_EARLY_ACCESS','GENERAL_PARTNERS_FORM')
 AND ((f.created>=a.lo-(a.hi-a.lo) AND f.created<a.hi) OR EXISTS (
   SELECT 1 FROM form_goals g WHERE g.result_key=f.form_id::text
 ))
), leads AS (
 -- A stored form linked to this visit counts even when the browser lost the success event.
 SELECT v.vid,v.campaign,f.form_id,f.form_type,f.created,
        CASE WHEN f.qualified_at BETWEEN extract(epoch FROM f.created)*1000 AND extract(epoch FROM now())*1000
             THEN f.qualified_at END AS qualified_at,
        first_touch.link AS first_link, last_touch.link AS last_link
 FROM selected v JOIN forms f ON f.fields#>>'{SW_VISIT_ID,value}'=v.vid AND f.created>=v.at_time
 LEFT JOIN redirects first_touch ON first_touch.cid=v.cid AND first_touch.campaign=v.campaign
    AND first_touch.at_time<=v.at_time
 LEFT JOIN redirects last_touch ON last_touch.cid=f.fields#>>'{SW_CID,value}' AND last_touch.campaign=v.campaign
    AND last_touch.link=f.fields#>>'{SW_LINK_CODE,value}' AND last_touch.at_time<=f.created
    AND EXISTS (SELECT 1 FROM events e WHERE e.cid=last_touch.cid AND e.vid=v.vid
      AND e.at_time<=f.created AND e.kind IN ('PAGE_VIEW','VISIT_STARTED','GOAL_COMPLETED'))
 WHERE coalesce(nullif(f.fields#>>'{SW_CAMPAIGN_KEY,value}',''),v.campaign)=v.campaign
), meetings AS (
 SELECT l.form_id, ap.appointment_id, min(ws.code) AS status
 FROM filters a JOIN appointment ap ON ap.organization_id=a.org
 JOIN appointment_type t ON t.appointment_type_id=ap.type_id AND t.code='SERVICEWAND_SALES_DEMO'
 JOIN task k ON k.task_id=ap.task_id AND k.code='SW_SALES_DEMO_CALENDAR' AND k.organization_id=a.org
 JOIN leads l ON l.form_id::text=ap.metadata->>'originLeadFormId'
 JOIN appointment_state_mapping sm ON sm.appointment_id=ap.appointment_id
 JOIN workflow_state ws ON ws.workflow_state_id=sm.workflow_state_id
 WHERE extract(epoch FROM ap.created)*1000>=l.qualified_at
   AND extract(epoch FROM ap.scheduled_start)*1000>=l.qualified_at
 GROUP BY l.form_id,ap.appointment_id HAVING count(*)=1
), outcomes AS (
 SELECT l.*, EXISTS(SELECT 1 FROM meetings m WHERE m.form_id=l.form_id AND m.status='COMPLETED') AS held
 FROM leads l
), current_leads AS (
 SELECT o.* FROM outcomes o JOIN selected v USING (vid) CROSS JOIN filters a WHERE v.at_time>=a.lo
), totals AS (
 SELECT (SELECT count(*) FROM selected v CROSS JOIN filters a WHERE v.at_time>=a.lo) AS visits,
        (SELECT count(*) FROM pages JOIN selected v USING(vid) CROSS JOIN filters a WHERE v.at_time>=a.lo) AS views,
        count(*) AS leads,count(DISTINCT vid) AS converted,
        (SELECT nullif(count(DISTINCT visitor),0) FROM selected v CROSS JOIN filters a WHERE v.at_time>=a.lo) AS visitors,
        count(qualified_at) AS qualified,count(*) FILTER (WHERE held) AS held
 FROM current_leads
), interactions AS (
 SELECT coalesce(e.vid,p.vid) AS vid,bool_or(e.attrs->>'STAGE'='START') AS started,
        bool_or(e.attrs->>'STAGE'='SUBMIT') AS submitted
 FROM events e LEFT JOIN page_owner p ON p.pid=e.pid
 WHERE e.kind='FORM_INTERACTION'
 GROUP BY 1
), dimensions AS (
 -- Match project.ts safe labels. Restrict leading spreadsheet operators in exported text.
 SELECT v.vid,v.campaign,v.at_time,v.at_time::date AS visit_day,
        CASE WHEN v.landing ~ '^[[:alnum:]_./ -]{1,100}$' THEN CASE WHEN v.landing ~ '^ *-' THEN '~'||v.landing ELSE v.landing END ELSE '' END AS landing,
        CASE WHEN v.source ~ '^[[:alnum:]_./ -]{1,100}$' THEN CASE WHEN v.source ~ '^ *-' THEN '~'||v.source ELSE v.source END ELSE '' END AS source,
        CASE WHEN v.medium ~ '^[[:alnum:]_./ -]{1,100}$' THEN CASE WHEN v.medium ~ '^ *-' THEN '~'||v.medium ELSE v.medium END ELSE '' END AS medium
 FROM selected v CROSS JOIN filters a WHERE a.dashboard
), buckets AS (
 -- Aggregate each child set before joining. Two views and two forms are not four leads.
 SELECT d.visit_day,d.campaign,d.landing,CASE WHEN d.medium='none' THEN d.source ELSE d.medium END AS channel,
        count(*) AS visits,coalesce(sum(p.views),0) AS views,coalesce(sum(l.forms),0) AS leads,
        count(l.vid) AS converted,count(*) FILTER (WHERE i.started) AS starts,
        count(*) FILTER (WHERE i.submitted) AS submits,min(d.at_time) AS first_seen
 FROM dimensions d
 LEFT JOIN (SELECT vid,count(*) AS views FROM pages GROUP BY vid) p USING(vid)
 LEFT JOIN (SELECT vid,count(*) AS forms FROM outcomes GROUP BY vid) l USING(vid)
 LEFT JOIN interactions i USING(vid)
 GROUP BY 1,2,3,4
), form_events AS (
 -- Match project.ts diagnostics over both periods before campaign and channel filters.
 SELECT e.id,e.at_time,e.attrs->>'RESULT_KEY' AS result_key,e.attrs->>'GOAL_CODE' AS goal,
        CASE WHEN ((l.form_type='SNOW_REMOVAL_REQUEST_DEMO' AND e.attrs->>'GOAL_CODE' IN ('SALES_REQUESTED','DEMO_REQUESTED')) OR
   (l.form_type='REQUEST_DEMO_FORM_TYPE' AND e.attrs->>'GOAL_CODE'='DEMO_REQUESTED') OR
   (l.form_type='GENERAL_PARTNERS_FORM' AND e.attrs->>'GOAL_CODE'='PARTNER_REQUESTED') OR
   (l.form_type='FIELD_SERVICE_EARLY_ACCESS' AND e.attrs->>'GOAL_CODE'='EARLY_ACCESS_REQUESTED')) THEN l.form_id END AS form_id
 FROM events e LEFT JOIN page_owner p ON p.pid=e.pid
 JOIN visits v ON v.vid=coalesce(e.vid,p.vid)
 LEFT JOIN leads l ON l.vid=e.vid AND l.form_id::text=e.attrs->>'RESULT_KEY'
 WHERE e.kind='GOAL_COMPLETED' AND e.attrs->>'RESULT_TYPE'='Form'
), saved_goals AS (
 SELECT DISTINCT ON (form_id) form_id,at_time,id,goal FROM form_events WHERE form_id IS NOT NULL
 ORDER BY form_id,at_time,id
), diagnostics AS (
 SELECT (SELECT count(*) FROM form_events e LEFT JOIN saved_goals g ON e.result_key=g.form_id::text
         WHERE e.form_id IS NULL AND (g.id IS NULL OR (e.at_time,e.id)<(g.at_time,g.id))) AS unverified,
        (SELECT count(*) FROM events e LEFT JOIN page_owner p ON p.pid=e.pid
         LEFT JOIN visits v ON v.vid=coalesce(e.vid,p.vid)
         WHERE v.vid IS NULL AND e.kind NOT IN
          ('LINK_CLICK','LINK_TRACKING','AD_VISIBLE','EMAIL_ACCEPTED','EMAIL_IMAGE_LOADED','LOGO_LOADED')) AS missing_visits
), results AS (
 SELECT 'TOTAL' AS row_kind,visits::text,page_views::text,leads::text,converted::text,
        coalesce(round(100.0*converted/nullif(visits,0),1)::text,'') AS conversion_pct,
        coalesce(visitors::text,'') AS visitors,qualified::text,held::text,
        '' AS form_id,'' AS form_type,'' AS campaign_id,'' AS first_link,'' AS last_link,
        '' AS visit_day,'' AS landing,'' AS channel,'' AS starts,'' AS submits,
        '' AS source,'' AS form_time,'' AS goal,
        CASE WHEN dashboard THEN unverified::text END AS unverified,
        CASE WHEN dashboard THEN missing_visits::text END AS missing_visits,
        NULL::timestamp AS first_seen
 FROM (SELECT totals.*,views AS page_views FROM totals) s CROSS JOIN filters CROSS JOIN diagnostics
 UNION ALL
 SELECT 'FORM','','','','','','', (qualified_at IS NOT NULL)::int::text, held::int::text,
        o.form_id::text,form_type,o.campaign,
        CASE WHEN first_link ~ '^[a-zA-Z0-9_.-]+$' THEN CASE WHEN first_link LIKE '-%' THEN '~'||first_link ELSE first_link END ELSE '' END,
        CASE WHEN last_link ~ '^[a-zA-Z0-9_.-]+$' THEN CASE WHEN last_link LIKE '-%' THEN '~'||last_link ELSE last_link END ELSE '' END,
        d.visit_day::text,d.landing,CASE WHEN d.medium='none' THEN d.source ELSE d.medium END,'','',
        d.source,(extract(epoch FROM coalesce(g.at_time,o.created))*1000)::bigint::text,coalesce(g.goal,''),'','',NULL
 FROM current_leads o CROSS JOIN filters a LEFT JOIN dimensions d ON d.vid=o.vid
 LEFT JOIN saved_goals g ON g.form_id=o.form_id WHERE a.details
 UNION ALL
 SELECT 'BUCKET',visits::text,views::text,leads::text,converted::text,'','','','','','',campaign,'','',
        visit_day::text,landing,channel,starts::text,submits::text,'','','','','',first_seen
 FROM buckets
)
-- Preserve the first-seen order used by the dashboard when counts tie.
SELECT row_kind,visits,page_views,leads,converted,conversion_pct,visitors,qualified,held,
       form_id,form_type,campaign_id,first_link,last_link,visit_day,landing,channel,starts,
       submits,source,form_time,goal,unverified,missing_visits
FROM results ORDER BY row_kind DESC,nullif(form_id,'')::bigint,first_seen,campaign_id,landing,channel
