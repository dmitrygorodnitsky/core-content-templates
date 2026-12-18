# ServiceWand website analytics

The CMS integration records public website interactions and links confirmed demo, partner and early access requests to their visit. It uses existing Core Ads and CMS APIs. No code runs on import.

## Production scope

- `production.mjs` defines the public routes, including the blog article template. The live tracker checks both the origin and the page code. Checkout and subscription pages are excluded from this route list.
- `configure.mjs` resolves local IDs and verifies the event types, the technical campaign `SERVICEWAND_SITE_TRAFFIC` and its nine event links. The device options cover both the browser's lowercase values and Core's uppercase values.
- `publish.mjs` binds the four lead forms to their local form types, adds hidden attribution fields and applies the tracker and goal settings. `rules.mjs` limits CMS rules to known interaction goals.
- In the ServiceWand app, `UI_CONFIG.marketingAnalytics.websiteOnly` limits Real reports to the website and forms. The technical campaign opens the report with all campaigns selected.

## Email attribution

Use the application's `emailLinkSetup.campaignType` to resolve the email campaign type.
Check the code across the deployment and confirm visibility in the target organization.
The pure `emailCampaignType` helper returns a definition only for a missing type.
Pass the owner and tracking type resolved in that environment. Set `visible` only after confirming a shared type can be used there. Save only a returned definition, then read the type back and call the helper again. A successful repeat returns null. No distribution or workflow is created.

For a CRM dashboard, configure `marketingAnalytics.access.email` with the permissions required to read distribution data. Keep the existing mode. See [the email tracking handoff](email-backend.md) for message identity, delivery and recipient eligibility checks.

1. For Account recipients, apply `recipientCatalog` from `email-attribution.mjs` to the JSON content of `DISTRIBUTION_PLACEHOLDERS`. Back up the current content first. The additional placeholder is available for the EMAIL channel only. Use it only with public, URL-safe account codes.
2. In an email campaign, open **Short Links** and create a link to a published form page or enter a URL. The campaign editor sets `LINK_TRACKING`, `EVENT_KIND=REDIRECT`, `MEDIUM=email` and the source from `emailLinkSetup.utmSource` (default `servicewand`). Core adds `utm_campaign`, `utm_medium` and `utm_source` on redirect. You can use a clean destination URL.
3. Give each mailing a distinct content code and optionally use `utm_term` for the call to action. Each tag accepts up to 64 ASCII letters, digits, underscores or hyphens.
4. Choose **Copy email template link** and paste the full URL into the email template. By default it ends in `?ref=${recipient.ref}`. Preview the rendered link with a synthetic Account before sending.

The copied link uses the parameter bound to `ACCOUNT_CODE`. For example, a binding of `recipient` produces `?recipient=${recipient.ref}`. For an existing link, check its source and apply `recipientBindings(link)` to its `queryParameters` if needed. This keeps any existing binding and defaults to `ref` when absent. Keep account codes out of the destination URL.

Within an active visit, an internal link with just `utm_content` or `utm_term` updates that field and keeps the original click, campaign and visit. A change of source, medium or campaign starts a new visit.

The redirect records the reference. Join its correlation ID to the visit, goal and submitted form (`SW_CID`). The landing page and form do not need the reference. The first page records the visit's initial `TERM`. Later views, goals and the form's hidden `SW_TERM` follow the latest placement. A forwarded email still points to the original account. Treat the reference as an attribution hint only. It cannot verify the visitor's identity or identify a specific send attempt.

## Verification and release

Run `node --test *.test.mjs sales/*.test.mjs` in this directory with Node 22. The tests use in-memory fixtures.

An authorized release operator supplies the Core client (`list`, `call`, `m`, `ref`, `eq`) to `configure` and `publish`. Use `{production:true}` explicitly for both functions. The default profile targets the development pilot. Run without `apply` first and review the organization, form workflows and proposed changes. Export the existing configuration and CMS objects before writing. Run `configure` before `publish`, passing `apply:true` and a backup callback to each. Repeat the read-only checks to verify that no further changes are proposed.

Use `?sw_analytics=preview` for local inspection without posting events and `?sw_analytics=off` to opt out for the tab. Live tracking respects Do Not Track and Global Privacy Control. For an authorized live check, compare event IDs with the Impression journal and match the initial event by visit ID. HTTP 202 only confirms acceptance. Intercept form submission in browser tests to avoid creating leads.

To suspend collection, set `SW_MODE=OFF` for the configured pages and blog article template. Restore the matching saved templates, page settings and app configuration for a rollback. Keep the event history and submitted forms.

When testing browser history, follow placement A to the form, open placement B in the same tab, then return to the cached form. Its submission must keep the original visit for the same campaign and use B as its last touch. Repeat with tracking disabled in the tab and verify that the cached page sends no events or attribution fields.

See [CRM setup](sales/README.md) and [report compatibility](reports/README.md) for the corresponding sales and dashboard configuration.
