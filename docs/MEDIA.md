# Media

Asianature serves previews at `/api/v1/resources/:code/media/:mediaId`. NestJS verifies that the resource is published and references the asset. Objects stay private in GCS and responses use `no-store`. Upload identity-obscured previews with identifying metadata removed. Redaction and consent verification are admin responsibilities. Edits and media changes return published posts to draft.

The catalog permits JPEG, PNG and WebP up to 25 MiB and MP4 up to 500 MiB. Set ingress body limits and upload timeouts accordingly. Apply resource and contact-message indexes before deploying with MongoDB automatic indexing disabled.

The flow is browser → authenticated server stream → private GCS. Multipart limits bound upload bytes; the service verifies allowed MIME plus actual magic bytes for PNG, JPEG, WebP, PDF and MP4, and rejects active content/SVG. The original filename is metadata only and never participates in an object key. Reads authorize an opaque media ID and proxy bytes with `Accept-Ranges`, validated single ranges, `206`/`Content-Range`, private cache headers and stream backpressure.

Delete first marks the owned record `deletion_pending`, then performs a generation-aware object delete. A failure enqueues an idempotent BullMQ cleanup job with exponential retries and reports whether scheduling succeeded. Repeated DELETE requests may safely retry a pending deletion. Object keys never contain user filenames and are never returned to the browser.
