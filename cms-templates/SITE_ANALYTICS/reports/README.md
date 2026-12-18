# Marketing overview on dev-1

Open [Marketing overview](https://dev-1.servicewand.com/core/apps/service-wand/index.html/screens/reports/37/edit) in SERVICEWAND. Choose **Run → CSV**. Leave the organization parameter at its default. Core supplies the active organization. The pilot uses the existing BUSINESS_REPORTS type and ADMIN role, with zero cache TTL. On dev-1 the [Real Overview](https://dev-1.servicewand.com/core/apps/service-wand/index.html/marketing/analytics?source=real) uses this report for SERVICEWAND administrators with report and form read access. Existing dashboard permissions still apply. Other roles, other organizations and Demo keep their existing sources. See the detail reports below for the other Real tabs.

| Parameter | Meaning |
| --- | --- |
| FROM_DATE, TO_DATE | Inclusive UTC dates in YYYY-MM-DD. Leave both blank for the last 30 days including today. |
| CAMPAIGN_ID | Numeric ID. A blank, an asterisk or the ID of SERVICEWAND_SITE_TRAFFIC selects all visits. |
| DETAILS | N returns one TOTAL row. Y appends one FORM row per attributed lead. OVERVIEW adds the dashboard columns and BUCKET rows. |

The Overview cohort is defined by the visit start. Conversion is 100 × visits with at least one linked form / visits. A saved form can confirm a lead even when the browser lost the success event. The previous window participates in deduplication, as in the dashboard. Blank visitors means no visitor IDs were observed. Blank conversion means there were no visits.

For FORM rows use form_id to open the existing forms editor under the user's permissions. First and last links require a unique redirect in the campaign. The final link must also match the saved form and have been observed on that visit by submission time. No personal fields or raw visit identifiers are exported.

Qualified and held count outcomes for the attributed forms. A held demo requires a completed meeting in the sales calendar after qualification, counted once per form. The full CRM Funnel uses form creation dates and can also include leads without an attributed visit, so those totals can differ.

## Dashboard integration

Set `UI_CONFIG.marketingAnalytics.overviewCsv` to true in SERVICE-WAND / DEFAULT only after the report is available. To return to the original source, remove the flag or set it to false. Leave report roles unchanged.

The dashboard requests `GET /core-rpt/run/code/MARKETING_OVERVIEW.csv` with `DETAILS=OVERVIEW`, both inclusive dates, `CAMPAIGN_ID=*` and `force_generate=true`. The current organization comes from the authenticated request. Standard N and Y exports keep their 14 columns. OVERVIEW uses 24 columns, with numeric, date and restricted code values only.

- TOTAL contains current-period counts and the unverified form result and missing visit counts across both windows before filters.
- BUCKET groups visits by UTC day, campaign, landing page and channel over both windows. It counts visits with a form start, submit attempt or conversion once per stage. The UI sums the filtered counts and recomputes percentages.
- FORM contains current-period lead IDs, attribution and event times. It uses the visit day for grouping even when the form was submitted later.

The campaign picker also reads the campaign catalog. Opening Leads uses the CSV records. Opening a visit timeline or individual impression details loads the underlying records through the existing APIs on demand. A malformed CSV shows a retry action. Refresh after a mismatch between the report and the live records.

## Packaging and validation

Run `python3 build.py /tmp/MarketingOverview.zip` here. Upload the ZIP to the existing MARKETING_OVERVIEW report. Keep its dev-1 data source, owner and role restrictions. The archive contains only a manifest and JRXML. Do not copy connection settings or organization IDs between environments.

Compare Real → Overview with the TOTAL row for identical dates and campaign, then match the Leads drawer to the FORM IDs and both link codes. Check a day with no visits and the technical campaign. SQL runs under the report data source. Before widening access, verify row visibility for each role against the native Form and Appointment APIs.

## Detail reports on dev-1

`UI_CONFIG.marketingAnalytics.detailCsv` controls the seven other Real tabs in SERVICE-WAND / DEFAULT. It is independent of `overviewCsv`. Only SERVICEWAND administrators with report and form access use the new source. Keep all existing dashboard and entity permissions. The reports are scoped to SERVICEWAND in SQL and restricted to ADMIN in Core RPT. Review row visibility separately before opening them to other roles.

| Core report | Consumers | Contents and time window |
| --- | --- | --- |
| [MARKETING_TRAFFIC](https://dev-1.servicewand.com/core/apps/service-wand/index.html/screens/reports/39/edit) | Acquisition, Campaigns, Website, Forms & conversions, Audience, Funnel and Subscriptions | Current and preceding windows. Filtered event fields, links and saved lead references. The dashboard shares one dataset across tabs, uses the existing deduplication and attribution rules and reads campaign labels and cost settings from the campaign catalog. |
| [MARKETING_FUNNEL](https://dev-1.servicewand.com/core/apps/service-wand/index.html/screens/reports/40/edit) | Funnel | Lead creation cohort, demo appointments, SMTP messages and their events. Meetings and mail outcomes can happen after the selected dates. |
| [MARKETING_SUBSCRIPTIONS](https://dev-1.servicewand.com/core/apps/service-wand/index.html/screens/reports/38/edit) | Subscriptions and Funnel | Checkout creation cohort, source lead, matched account, order, invoice and onboarding references. Funnel requests the full history when payment access allows it, then filters receipts by payment date. |

The detail reports return CSV rows for drill-down. The client computes chart totals and percentages. For a selected date range use inclusive `FROM_DATE` and `TO_DATE` in UTC. The first COUNT row declares how many ROW records follow. A zero count is a valid result. A broken header, duplicate identity or incomplete response is an error. Jasper quotes CSV text. A leading tilde escapes spreadsheet operators and literal tildes. Visit, visitor, click and send identifiers used for joins are hashed consistently across datasets. Treat these values as pseudonymous internal data.

The invoice service still supplies calculated payment fields. The ledger, routing visibility and card loading use their native APIs. Full Funnel uses the native path when the combined report lacks permission or the scope is CRM only, so raw keys never get joined against hashes. A missing visible routing run remains an unknown activation. No report schedules or writes business records.

Build with `python3 -B datasets.py /tmp/servicewand-marketing-reports`. Update the reports by code, preserving the owner, ADMIN role, zero TTL and the existing dev-1 data source. Enable the flag after verifying the exports. Disable only `detailCsv` to roll the seven tabs back. After another application deployment check both flags and the frontend version.

For acceptance compare each tab with its native version for the same dates, first unfiltered, then with email and a single campaign. Check an empty date, the previous period, launch links from the detail drawers, and compare the Funnel payments and email panels. A failed read must never trigger a marketing action or a payment.

### Handoff to core-ui

| Item | Value |
| --- | --- |
| Parent task and target | Real marketing analytics on dev-1, December 18, 2026 |
| From / to | SITE_ANALYTICS reports → core-ui `src/pages/MarketingAnalytics` |
| Blocking dependency | Deploy compatible report definitions before turning on either UI flag. Keep the report data source and the administrator restriction in Core. |
| Inputs / outputs | The three SQL column declarations must match `datasetCsv.ts`. Preserve the same hashed join keys in all three exports. The UI returns the existing dashboard views and entity links. |
| Acceptance | Check the same UTC window in both sources. Match per-campaign and per-channel totals, first and last touch, linked entity IDs and previous period. Missing routing data stays unavailable. |
| Owner / backup | Report configuration and frontend maintainers respectively. No individual assignees specified. |
| Evidence | Companion UI branch `codex/marketing-overview-csv`. Run `node_modules/.bin/vitest run src/pages/MarketingAnalytics` from core-ui and rebuild the archives as above. |
| Follow-up | Traffic still returns one row per eligible event. Check report size and generation time before extending the date range or audience. |

## Attribution across reporting windows

Use MARKETING_OVERVIEW 0.4.2 and MARKETING_TRAFFIC 1.1.0 with the companion dashboard. Overview prefixes leading minus signs in exported dimensions and link codes with `~`. Decode that prefix before filtering or opening the native timeline. This preserves UTM values such as `-email`.

With the optional `VISIT_KEYS` parameter empty, Traffic keeps the selected UTC dates. For an older source form the dashboard can request a comma-separated batch of up to 100 hashed visit IDs from the existing CSV results. This lookup searches the same organization across dates for the matching visit, page and goal events and their redirects. Keep those rows separate from the selected period's totals. Only credit a short link when its redirect matches the visit and precedes submission. A matching campaign on a long UTM link needs no short-link code.
