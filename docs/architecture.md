# Architecture and module boundaries

This guide describes the current repository structure and where new code belongs. Keep ownership clear: product capabilities own product behavior, HTTP modules translate requests, and provider adapters speak external protocols.

## Dependency direction

The browser and server are separate runtime boundaries. Browser code must not import `server/`, Node-only packages, or server secrets. Shared browser-safe models may be used in both environments only when they have no runtime-specific dependencies.

The server dependency direction is:

```text
server.mjs / HTTP handlers -> server/features -> domain rules and app-facing infrastructure
                                                       |
                                                       v
                                              server/third-party adapters
```

`server.mjs` composes the Node application and routes requests. `server/http/` translates transport details and invokes backend capabilities. `server/features/` owns product workflows, policy, and feature-specific persistence operations. `server/infrastructure/` contains app-facing integration facades. `server/third-party/` contains code that speaks a vendor API, protocol, or SDK.

Keep provider names, SDK types, credentials, wire formats, and provider-specific error handling at the adapter boundary. Product decisions remain in Rebur-owned code. An adapter returns a result; feature policy decides what that result means. Preserve authorization, fail-closed behavior, audit ordering, retention, and upload lifecycle in app-owned modules.

On the browser side, `src/app/` owns route composition and app startup. `src/features/` owns feature UI and behavior. `src/domain/` holds browser-safe product models and pure rules. `src/shared/` holds reusable browser utilities, shared state, text helpers, routing, and UI primitives. Avoid importing a feature's internals from unrelated features when a shared contract or app-level composition point is more appropriate.

## Current repository map

```text
src/
  app/                 React Router app, route composition, entry points, global styles
  domain/              browser-safe models, contracts, and pure product rules
  features/            account, admin, composer, discovery, media, social, and other slices
  shared/              browser, routing, runtime, security, state, storage, text, and UI helpers
  types/               shared TypeScript declarations

server/
  features/             backend product capabilities and use cases, including media
  http/public-api/      public API request handlers
  infrastructure/       app-facing database, email, storage, moderation, push, and geo facades
  third-party/          vendor-specific adapters grouped by capability
  migrations/           schema migrations and canonical manifest
  test-support/         shared integration-test support

scripts/
  database/             migration and database operations
  workers/              background worker entry points

public/                 static files served by the app; not API handlers
server.mjs              Node app composition and host/API routing
```

Feature tests and styles live near the code they cover. Tests may import HTTP handlers when they are testing end-to-end request behavior. Production feature modules should depend on feature services and infrastructure facades, not on HTTP handlers.

The root `public/` directory contains static files. Public API handlers live under `server/http/public-api/`. These names describe different runtime responsibilities and must not be merged into a single folder.

## Provider adapter boundaries

The current provider implementations are grouped by capability:

```text
server/third-party/
  challenge/cloudflare-turnstile.mjs
  database/neon-adapter.mjs
  database/pg-migration-adapter.mjs
  email/resend.mjs
  geolocation/db-ip.mjs
  geolocation/maxmind-reader.mjs
  moderation/openai-adapter.mjs
  push/web-push.mjs
  storage/r2-s3.mjs
```

Application code should use the corresponding facade in `server/infrastructure/`, such as `database.mjs`, `email.mjs`, `object-storage.mjs`, `moderation.mjs`, `push.mjs`, `geolocation.mjs`, or `challenge-verification.mjs`. Keep vendor request/response translation in the adapter and keep product policy and app-level configuration at the facade or feature boundary.

To replace a provider, identify the app-facing contract and the facade that consumes it. Implement the same behavior for the new provider under the matching `server/third-party/<capability>/` area. Update adapter selection/configuration at the integration boundary and its focused tests. Keep feature call sites and public API payloads independent of provider-specific types. Add or update contract tests to cover success, provider failure, and unavailable configuration before removing the old adapter.

## Naming and ownership

Use capability names that make ownership visible, such as `server/features/auth/` or `src/features/discovery/`. Give files names that describe their responsibility. Avoid broad catch-all folders such as `misc` and `common`, and avoid duplicating the parent directory name in filenames when it adds no meaning.

Keep each module focused on one cohesive responsibility. Put a cross-feature helper in `src/shared/` or an app-owned backend boundary only when it is genuinely shared. Keep route parsing and response construction in HTTP handlers; do not make a route module the home for reusable feature services.

Keep migrations in the ordered manifest. Do not change migration history or move database schema behavior into vendor adapters. Operational scripts may compose application services but should not become another home for product rules.

## Checks for structural changes

After moving or splitting a module, update its imports and run the focused tests. For integration changes, run:

```sh
npm run typecheck
npm test
npm run build
```

Review browser/server import boundaries, provider imports, migration order, HTTP payloads, and generated or ignored files. Preserve local/live mode behavior, route and state continuity, authorization, moderation policy, audit ordering, private media retention, upload resume, and push permissions.
