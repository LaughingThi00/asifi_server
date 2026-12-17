# Project Decisions

## Status

Confirmed by: product owner
Confirmed on: 2026-12-13
Open blockers: operator legal identity, production jurisdiction, canonical domain, and public support address must be supplied before production launch

## Project

- Product name: Asianature.
- Audience: international B2C visitors browsing previews of consenting adult Asian models.
- Primary country: international; the production operator must document its legal jurisdiction before launch.
- Currency: none. The application does not quote prices or accept payments.

## UI and voice

- Mobile-first, spacious, white-only visual direction with black and neutral gray type.
- No gradients, decorative borders, dark mode, ornamental animation, or card-heavy SaaS styling.
- Copy is short, factual, safety-conscious, and avoids sexualized or coercive language.

## Language and routing

- Vietnamese is the only launch language and the default locale.
- URLs are not locale-prefixed.
- Public routes cover the resource index, resource detail, contact, terms, privacy, and safety confirmation.

## Auth and organizations

- Public catalog browsing is anonymous after an 18+ safety confirmation.
- Admin operations use the existing email/password authentication and permission model.
- Public signup, OAuth, organizations, invitations, passkeys, and 2FA are disabled for this product scope.

## Payments and entitlements

- Pay2S, Paddle, subscriptions, one-time checkout, credits, plans, entitlements, and action pricing are disabled.
- Visitors may contact the administrator about a resource. The platform does not broker sexual services or process a purchase.

## Media and PWA

- Supported publishable media: JPEG, PNG, WebP, and MP4.
- Default upload limits: 25 MB per image and 500 MB per video.
- Uploads are admin-only. GCS remains private and every browser read uses an application media ID through the server proxy. Object keys and direct GCS URLs are never returned.
- Public previews obscure identity. Publishing requires an administrator attestation that every depicted person is at least 18, consented, and that the operator has distribution rights.
- PWA installation, offline content caching, and Web Push are disabled. In-app admin notifications remain enabled.

## Marketing, SEO, analytics, and legal

- Public SEO is enabled for published catalog and resource detail pages, with sitemap and visible-content metadata.
- Admin, auth, contact submission, draft, and private media surfaces are noindex.
- Google Analytics and product analytics are disabled by default. Sentry remains optional with existing redaction rules.
- Entry requires confirmation of age 18+ and acceptance of the safety rules. Acceptance is stored in a short-lived, HttpOnly cookie and legal acceptance can be logged when a user identity exists.
- Prohibited content and activity include minors, non-consensual content, prostitution or sexual-service brokerage, human trafficking, fraud, coercion, exploitation, and any unlawful activity.
- Operator identity, controlling jurisdiction, canonical domain, and public support address are deferred to the product owner and block production launch, not local implementation.

## Admin and product features

- Resources use a unique opaque public ID plus a human-readable code such as `ASN-000001`, title, excerpt, type, tags, preview media, publication state, consent attestation, and timestamps.
- Public discovery supports search, type/tag filters, and URL-backed pagination with 24 items per page.
- Contact messages contain contact details, optional resource code, and a concise message. Submission queues admin email and creates an in-app admin notification.
- Admin modules include dashboard counts, resource CRUD and publication, media management, pending/resolved messages, notifications, and existing audit visibility.
- Admin high-impact mutations require existing permissions and produce audit events.

## Deployment and external setup

- NestJS, MongoDB, Redis, private GCS, and server-side mail remain the runtime topology.
- Runtime provider credentials use the allowlisted encrypted Config Manager. Only bootstrap configuration such as database/Redis URLs and the master encryption key remains directly in environment variables.
- Production requires HTTPS, exact CORS/cookie/CSRF alignment, private MongoDB/Redis/GCS access, a mail sender, and Turnstile for public message submission.

## Disabled base features

- Public signup and account product pages.
- Google OAuth and organizations.
- Plans, billing, payments, entitlements, credits, and action pricing.
- Pricing, feature, FAQ, and SaaS dashboard marketing routes.
- Installable PWA, offline caching, Web Push, and dark theme.

## Deferred decisions

- Product owner: supply the production domain and public support/contact values before launch.
- Product owner/legal counsel: supply the operator identity, applicable jurisdiction, retention policy, and final legal text before launch.
- Infrastructure owner: choose concrete GCS bucket, SMTP provider, Redis/Mongo hosts, and secret-manager values outside source control.
