-- columns: kind id at_ms parent_id visit declared cid link_code qualified lost reason status run_id campaign link_id
-- Keep the sales cohort independent of tracking coverage. Include meetings after
-- the reporting period, as in the CRM view. Never export contact information.
leads AS (
 SELECT f.form_id AS id,f.created,f.attributes->(f.type_id::text) AS a,
        f.metadata->'MARKETING_LEAD' AS progress
 FROM period p JOIN form f ON f.organization_id=p.org AND f.created>=p.lo AND f.created<p.hi
 JOIN form_type ft ON ft.form_type_id=f.type_id
 WHERE ft.code IN ('SNOW_REMOVAL_REQUEST_DEMO','FIELD_SERVICE_EARLY_ACCESS','REQUEST_DEMO_FORM_TYPE','GENERAL_PARTNERS_FORM')
), meetings AS (
 SELECT ap.appointment_id AS id,ap.scheduled_start,ap.created,l.id AS parent_id,min(ws.code) AS status
 FROM period p JOIN appointment ap ON ap.organization_id=p.org
 JOIN appointment_type t ON t.appointment_type_id=ap.type_id AND t.code='SERVICEWAND_SALES_DEMO'
 JOIN task k ON k.task_id=ap.task_id AND k.code='SW_SALES_DEMO_CALENDAR' AND k.organization_id=p.org
 JOIN leads l ON to_jsonb(l.id)=ap.metadata->'originLeadFormId'
 JOIN appointment_state_mapping sm ON sm.appointment_id=ap.appointment_id
 JOIN workflow_state ws ON ws.workflow_state_id=sm.workflow_state_id
 WHERE extract(epoch FROM ap.created)*1000 >= CASE WHEN l.progress->>'qualifiedAt' ~ '^[0-9]{1,15}$' THEN (l.progress->>'qualifiedAt')::bigint END
 GROUP BY ap.appointment_id,l.id HAVING count(*)=1
), messages AS (
 SELECT m.distribution_run_message_id AS id,m.created,m.logo_correlation_id,m.logo_short_link_id,
        m.run_id,d.campaign_id,dest.attributes,dest.distribution_destination_id AS destination
 FROM period p JOIN distribution_run_message m ON m.organization_id=p.org AND m.created>=p.lo AND m.created<p.hi
 LEFT JOIN distribution_run r ON r.distribution_run_id=m.run_id AND r.organization_id=p.org
 LEFT JOIN distribution d ON d.distribution_id=r.distribution_id AND d.organization_id=p.org
 LEFT JOIN distribution_destination dest ON dest.distribution_destination_id=m.destination_id AND dest.organization_id=p.org
), email AS (
 SELECT * FROM messages WHERE destination IS NOT NULL AND
 EXISTS (SELECT 1 FROM jsonb_each(attributes) a WHERE a.value#>>'{PLATFORM_CODE,value}'='SMTP') AND
 EXISTS (SELECT 1 FROM jsonb_each(attributes) a WHERE a.value#>>'{CONTACT_ENTRY_TYPE,value}'='EMAIL')
), facts AS (
 SELECT 'LEAD',id,floor(extract(epoch FROM created)*1000)::bigint,NULL::bigint,
        md5(nullif(a#>>'{SW_VISIT_ID,value}','')),a#>>'{SW_CAMPAIGN_KEY,value}',md5(nullif(a#>>'{SW_CID,value}','')),a#>>'{SW_LINK_CODE,value}',
        CASE WHEN jsonb_typeof(progress->'qualifiedAt')='number' THEN progress->>'qualifiedAt' END,
        CASE WHEN jsonb_typeof(progress->'lostAt')='number' THEN progress->>'lostAt' END,
        progress->>'reason',NULL::text,NULL::bigint,NULL::bigint,NULL::bigint
 FROM leads
 UNION ALL
 SELECT 'MEETING',id,floor(extract(epoch FROM scheduled_start)*1000)::bigint,parent_id,
        NULL,NULL,NULL,NULL,NULL,NULL,NULL,status,NULL,NULL,NULL FROM meetings
 UNION ALL
 SELECT 'MESSAGE',id,floor(extract(epoch FROM created)*1000)::bigint,NULL,NULL,NULL,
        md5(nullif(logo_correlation_id::text,'')),NULL,NULL,NULL,NULL,NULL,run_id,campaign_id,logo_short_link_id FROM email
 UNION ALL
 SELECT 'MAIL_EVENT',e.distribution_run_message_event_id,floor(extract(epoch FROM e.event_at)*1000)::bigint,
        e.message_id,NULL,NULL,NULL,NULL,NULL,NULL,NULL,e.event_type::text,NULL,NULL,NULL
 FROM period p JOIN distribution_run_message_event e ON e.organization_id=p.org JOIN email m ON m.id=e.message_id
 UNION ALL
 SELECT 'MISSING_DESTINATION',id,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL FROM messages WHERE destination IS NULL
)
