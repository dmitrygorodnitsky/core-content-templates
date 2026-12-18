# ServiceWand sales funnel

The dashboard uses four website lead form types, the form's `MARKETING_LEAD` metadata and meetings linked by `metadata.originLeadFormId`. Only a `SERVICEWAND_SALES_DEMO` meeting in `COMPLETED` counts as held. Canceling a meeting leaves the lead available for another demo.

## Configure the calendar

1. Export the current settings. Import [the demo workflow](demo-workflow.json) under `SERVICEWAND` without granting permissions. Check the scheduled, completed and canceled states and both transitions.
2. On production, also import [the calendar workflows](calendar-workflows.json) under the same owner. Each has a single active state and no hooks. Dedicated project and task types keep sales demos separate from support cases. The development profile uses the existing general project and task types.
3. Pass an authorized Core client with `list`, `call`, `m`, `ref` and `eq` to [configureSales](configure.mjs). Run `configureSales(api, {production:true})` and review the proposed creations. Confirm the organization, workflow owners and existing references before applying with `{production:true, apply:true}`. The script lookup uses SYSTEM and the script owner is SERVICEWAND. No IDs are copied between environments.
4. Repeat the dry run and expect an empty `changes` array. Verify that `SW_SALES_DEMO_CALENDAR` belongs to `SW_SALES_DEMOS` and the only allowed task type in that production project is `SW_DEMO_CALENDAR_TASK`. Verify that the lead script exposes only `record(formId, action, reason)`.

## Enable and verify

In the ServiceWand app set `UI_CONFIG.marketingAnalytics.mode` to `CRM`. Keep `websiteOnly: true` for older clients. Real → Funnel requires the SERVICEWAND organization and form read access. Check that the lead and meeting links open for a sales user, and that canceled demos are excluded from held demos. Confirm that Real makes no subscription, invoice or order requests.

To hide the CRM funnel, set the mode to `WEBSITE`. Keep lead history and appointments intact. Run `node --test configure.test.mjs` here for offline provisioning tests.

A repeat run also checks the script capabilities, the sole exposed function and the order, Java types and required flags of its parameters. A mismatch stops the run before writes. Review the existing script configuration before retrying.
