# Open Finances

In **Settings → Open Finances**, choose the metrics to share and check the
preview before making the page public. Anyone with the link can see the
published metrics. Turn off embedding to prevent other sites from framing
the page. To stop sharing entirely, turn off the public page.

The title and description save independently when you leave each field.
While a save is pending, the field is locked. If it fails, the preview keeps
your draft and the field offers **Retry**. Retry before leaving settings.
Unsaved drafts live only in the open form.

## What gets cached

The public page and its metadata share a single lookup per request through
React `cache()`. Each new request checks whether the page is enabled and
which metrics may be shown. The signed-in preview can include hidden values
and must stay separate from the public response.

An isolated production build on Next.js 16.5.3 compared this behavior with
wrapping the entire payload in `use cache` keyed by owner, with the default
lifetime and no explicit invalidation. Chromium loaded owner A twice, B
once, then A again, again after hiding the balance, and once more after
disabling the page. The test used the page, metadata and metric filtering
with synthetic records. Counts refer to function calls, not SQL statements.

| Strategy | Settings reads | Aggregate calls | After hiding the balance | After disabling the page |
| --- | ---: | ---: | --- | --- |
| Per request | 6 | 5 | Balance removed | Page unavailable |
| Across requests | 2 | 2 | Balance still visible | Page and balance still visible |

Neither variant mixed owners. The shared cache kept the revoked balance in
both the HTML and the rendered page. Keep the public payload request-scoped.
For future caching changes, repeat the visibility checks on fresh requests,
including the metadata and the raw response.
