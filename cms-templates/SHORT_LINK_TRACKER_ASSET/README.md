# Short-link tracker MediaAsset

Import `../SHORT_LINK_TRACKER_ASSET.zip` using the existing media import operation.
The script belongs to `VERTICAL_LANGUAGE_JTE`, alongside the forms processing script.
Its stable ID is `f684c195-36fd-5e51-a478-8e7430630a78`; repeated imports update it.
The canonical source is `../../js/short-link-tracker.js`. Import the ZIP before use.

```html
<script src="/core/api/media-asset/f684c195-36fd-5e51-a478-8e7430630a78/get"></script>
<script>
ShortLinkTracker.start({url: 'https://servicewand.com/r/PAGE_HOME', page: true});
// Before replacing the old creative, finalize it and start the new ad's own link:
async function changeAd() {
  await ShortLinkTracker.rotate(document.getElementById('banner'),
    'https://servicewand.com/r/AD_SUMMER_TOP');
}
</script>
```

Choose the persistent `LINK_TRACKING` ImpressionType. On each ShortLink, bind
EVENT_KIND to `kind`, SEQUENCE to `seq`, MEASUREMENT_STATE to `measurement`,
VISIBILITY_RATIO to `ratio`, and any desired browser/geolocation attributes to
distinct parameter names. The server returns only declared query bindings.
Fixed attributes cannot be supplied by the browser.

For pages, the SDK reads the redirect's cid when its sl link code matches. A direct
visit or rotated ad asks the backend for a fresh UUID v7. JavaScript generates only
observation retry keys; each retry keeps the same eventId and cumulative periodMs.
Initialization is not retried automatically because a lost response might already
have created an exposure. No cookies are used.

Timing uses performance.now. A hidden document and an ad below the visibility
threshold do not accrue time. Defaults are 50% visibility and a 15-second
checkpoint; ShortLink metadata can set visibilityRatio in (0,1] and checkpointMs
from 1000 to 300000. Call stop/rotate before removing a creative. The interval also
detects removed elements. Browser shutdown may lose final observations; reports
must retain UNKNOWN/INCOMPLETE/COMPLETE coverage and never assume dwell time.
Geolocation is used only when browser permission is already granted.

Run `node --test test/js/short-link-tracker.test.cjs` from the repository root.
