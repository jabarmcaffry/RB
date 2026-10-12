# Rebur

A clean, search-first discussion prototype built with React and TypeScript using
React Router Framework Mode. All app data stays in the current browser's localStorage.

## Run locally

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. Use the same browser and port to retain your data.

```sh
npm run build
npm test
npm run preview
```

React Router owns the development server, route configuration, generated route
types, document shell, navigation, and production build. Its framework plugin
uses Vite as an internal build tool; this is not a standalone Vite or Next.js
app. Use Node.js 22.22 or newer (Netlify uses Node.js 24).

The app uses Framework Mode's SPA rendering strategy (`ssr: false`) because its
profiles and contributions currently live in browser storage. The root route
renders a loading screen at build time, then hydrates the discussion app in the
browser. The existing URLs and storage keys are preserved.

## Deploy to Render

Use a Node Web Service with these commands:

- Build: `npm ci --include=dev && npm run build`
- Start: `npm run production` (or `npm start`)

The production server serves the prebuilt `build/client` directory on
`0.0.0.0` using Render's `PORT` environment variable (defaults to 3000 locally).
SPA URLs such as profiles and posts fall back to `index.html`.

## Deploy to Netlify

Connect Netlify to this repository's `main` branch. The checked-in
`netlify.toml` runs the tests, generated route type checks, and React Router
production build with Node.js 24, publishes `build/client`, and serves the app for direct links to search,
profiles, and posts. Existing static assets are served normally.

The configuration in this repository takes precedence over Netlify's UI build
settings. This app uses `package-lock.json` and npm; it does not include the
engine/editor CI pipeline. If deployment logs mention engine or renderer
checks, confirm the Netlify site's connected repository, branch, and base
directory before retrying the deployment. The base directory should be the
repository root.

## Included

- Body-text search using an inverted index and BM25 relevance scoring, plus username search (`@alex`). New and edited posts are indexed immediately; deleted posts disappear. Topics do not influence results.
- Search and a combined For You feed. Guests and new profiles default to Search; profiles can choose a default page in Settings.
- Surprise me runs a random search drawn from visible post bodies, including new posts without categories.
- Body-only posting and editing, without title or topic fields. Results display the body directly.
- Local profiles, biographies, following directly from results, likes, bookmarks, replies, edits and deletion.
- Notifications when another local profile replies or someone followed posts.
- Blocking, local reports, export, and a confirmed reset.
- Author-only [post analytics and boost previews](docs/creator-tools.md), including source/query breakdowns and a sponsored-placement preview flow. Payments are not connected.
- A [Settings page](docs/settings.md) with profile controls, light/dark/device themes, reading size, reduced motion, feed preferences, video loading, simple personalized recommendations, in-app notification controls, blocked people, data export, and confirmed local profile deletion.
- Persistent drafts, signup that keeps the current composer open, and a full-width mobile search row.
- Clearly identified sample conversations and sample profiles.

## Prototype boundaries

Local profiles are not authenticated accounts. Anyone using the same browser can switch profiles. Data is neither shared between devices nor synchronized with other users. Browser storage is not suitable for confidential information. Search ranks query coverage, BM25 word relevance and exact phrases, refined by small bounded opening, freshness and collective engagement signals. For You blends personal interests, followed people, collective feedback and qualified discovery. See [ranking v2](docs/ranking.md) and its [research and evaluation plan](docs/ranking-research.md). Search does not use follower counts or personal follows; feed ranking does use follows. These heuristics still need human evaluation. It searches posts stored in this browser, not the web, and does not use an embedding service or AI. Reports do not reach a moderator. There are no production moderation, recovery, rate-limiting, licensing, or backend services. Public crawling requires a later server-rendered deployment.

The Settings dialog can export browser data as JSON; it is an archival export, not an in-app restore workflow. Reset affects only Rebur's own storage keys. If stored data is unreadable, the app preserves it rather than overwriting it. Sample content is fictional demonstration content.

The interface uses system fonts without external font requests. All application state uses browser storage; no analytics are included.

## Structure

- `src/App.tsx`: screens and user interactions.
- `src/root.tsx`: framework document shell, loading UI, and error boundary.
- `src/routes.ts`: framework index and deep-link routes sharing the discussion app.
- `react-router.config.ts`: Framework Mode configuration and SPA rendering strategy.
- `src/model.ts`: data model, sample content and storage handling.
- `src/search.ts`: body-text index, relevance scoring and random discovery candidates.
- `src/navigation.ts`: canonical profile and post URLs.
- `src/styles.css`: responsive visual design.
- `src/model.test.ts`: search, persistence and deletion checks.
- `src/routes.test.ts`: regression checks for the root and existing deep links.

The next backend step can replace the storage layer with the planned Cloudflare API and Neon database while preserving the interface.
