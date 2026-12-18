# Email analytics in Core Ads

## Link an email click to one message

A shared short link carries campaign tags and a public account reference. The reference can recur across mailings. The dashboard can already join a redirect to a visit and form through the server-issued correlation ID (`cid`).

Please expose an opaque per-message reference in the email renderer, or decorate tracked CTA URLs at render time. Bind it to the message, campaign and organization. On redirect, validate the reference server-side, write the resolved `DISTRIBUTION_RUN_MESSAGE_ID` on the existing `LINK_TRACKING` impression with `EVENT_KIND=REDIRECT`, and preserve the ordinary redirect and `cid` behavior. Keep the message reference out of the landing URL. Do not trust a raw message ID supplied in the query string.

Keep existing short links working. A missing, invalid or mismatched reference must leave the click unattributed at message level. The alternative supported by the dashboard is a `SEND_KEY` matched to one `EMAIL_ACCEPTED` event carrying the same campaign and message ID.

Test two messages for one account in the same campaign with the same CTA. Click B only. Expect one clicked message, one visit and a lead linked to B. Check a forwarded link, an ordinary untagged link and a logo preload separately. A forward can still refer to the original message and does not identify the visitor.

## Finish recipient filtering before enabling live runs

On dev-1 the account rule evaluated the whole account. Denying one contact also removed the valid sibling. Duplicate addresses across accounts survived planning. Provide address-level eligibility with access to the candidate contact and normalized address before queue submission. Honor opt-outs, reject malformed addresses and deduplicate by organization, campaign and normalized email across accounts and runs. Keep other valid addresses. Allow a retry after a confirmed pre-queue failure. Expose aggregate skip reasons without logging addresses.

Test one opted-out and one eligible address on the same account, a malformed address, a case variant on a second account and a repeat run. Expect one eligible message in the first run, none in the repeat and a new eligibility check in another campaign.

## Verify image and delivery signals

Configure `ads.public-base-url` for each environment. The dev-1 value is `https://dev-1.servicewand.com/core-ads`. Verify that two rendered messages have distinct `tracking.logoUrl` values. HEAD and preview should produce zero impressions. Repeated GETs should produce one `EMAIL_IMAGE_LOADED` per message. A proxy can load the image without a human opening the email.

Confirm whether the transport provides delivery and bounce events linked to the message. Keep `PROCESSED` for queue acceptance. Record `DELIVERED` only on positive confirmation and `FAILED` for a confirmed failure. If the transport provides no confirmation, leave delivery unknown. Test with a mail sink or simulated provider callbacks.

## Release boundary

The analytics UI and website instrumentation can be deployed independently. The dev-1 approval workflow accepts LOG destinations only. Configure the production approval workflow and eligible SMTP destinations separately before launching a real campaign. Analytics deployment must not trigger a send.
