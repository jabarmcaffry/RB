# Rebur

A clean, search-first discussion prototype built with React, TypeScript, and Vite. All app data stays in the current browser's localStorage.

## Run locally

```sh
npm install
npm run dev
```

Open the local address printed by Vite. Use the same browser and port to retain your data.

```sh
npm run build
npm test
```

## Deploy to Netlify

Connect Netlify to this repository's `main` branch. The checked-in
`netlify.toml` runs the tests and the TypeScript/Vite production build with
Node.js 22, publishes `dist`, and serves the app for direct links to search,
profiles, and posts. Existing static assets are served normally.

The configuration in this repository takes precedence over Netlify's UI build
settings. This app uses `package-lock.json` and npm; it does not include the
engine/editor CI pipeline. If deployment logs mention engine or renderer
checks, confirm the Netlify site's connected repository, branch, and base
directory before retrying the deployment. The base directory should be the
repository root.

## Included

- Body-text search using an inverted index and BM25 relevance scoring, plus username search (`@alex`). New and edited posts are indexed immediately; deleted posts disappear. Topics do not influence results.
- For You, Search, and Following tabs. Guests and new profiles default to Search; profiles can choose a default tab in Settings.
- For You, Search, and Following tabs. Guests and new profiles default to Search; profiles can choose a default tab in Settings.
- Surprise me runs a random search drawn from visible post bodies, including new posts without categories.
- Body-only posting and editing, without title or topic fields. Results display the body directly.
- Local profiles, biographies, following directly from results, likes, bookmarks, replies, edits and deletion.
- Notifications when another local profile replies or someone followed posts.
- Blocking, local reports, export, and a confirmed reset.
- Persistent drafts, signup that keeps the current composer open, and a full-width mobile search row.
- Clearly identified sample conversations and sample profiles.

## Prototype boundaries

Local profiles are not authenticated accounts. Anyone using the same browser can switch profiles. Data is neither shared between devices nor synchronized with other users. Browser storage is not suitable for confidential information. Search ranks query coverage, BM25 word relevance and exact phrases, using newer creation dates to break ties. Likes and follows do not affect ranking. It searches posts stored in this browser, not the web, and does not use an embedding service or AI. Reports do not reach a moderator. There are no production moderation, recovery, rate-limiting, licensing, or backend services. Public crawling requires a later server-rendered deployment.

The Settings dialog can export browser data as JSON; it is an archival export, not an in-app restore workflow. Reset affects only Rebur's own storage keys. If stored data is unreadable, the app preserves it rather than overwriting it. Sample content is fictional demonstration content.

The interface uses system fonts without external font requests. All application state uses browser storage; no analytics are included.

## Structure

- `src/App.tsx`: screens and user interactions.
- `src/model.ts`: data model, sample content and storage handling.
- `src/search.ts`: body-text index, relevance scoring and random discovery candidates.
- `src/navigation.ts`: canonical profile and post URLs.
- `src/styles.css`: responsive visual design.
- `src/model.test.ts`: search, persistence and deletion checks.

The next backend step can replace the storage layer with the planned Cloudflare API and Neon database while preserving the interface.
