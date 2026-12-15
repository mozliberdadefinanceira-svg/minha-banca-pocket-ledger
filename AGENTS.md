<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Minha Banca migration
- Offline uses generated Workbox workers with an atomically precached root shell, revision-scoped NetworkFirst navigation keys (one per page path, so /demo never overwrites the start page) and delayed activation; keep `clientsClaim` disabled because Workbox 7.4's unawaited claim rejects during Chromium activation and discards the worker. The sole guarded registrar stays in `src/app/lib/registerOfflineWorker.ts` so previews never cache the app. The worker's output folder comes from the client build's own outDir via `integration.configureOptions` (never a fixed path: Lovable publishes `dist/client`, the owner's Cloudflare Pages build publishes `dist` with its server bundle in `dist/_worker.js`); `NON_PUBLIC_BUILD_FILES` keeps host-only files out of the precache because one 404 aborts the whole install, both autoUpdate flags are forced off in `beforeBuildServiceWorker`, and the last-resort offline screen is embedded in the worker so no host redirect matters; `src/test/offline-worker-build.test.ts` checks every built public folder. The app's own same-origin frames (sales-page demos) must leave the worker alone, never unregister it. The registrar's reserve start page uses `shellCacheKey` (the worker's key) and registers with `updateViaCache: "none"` since a Cloudflare zone can rewrite cache headers. Fonts are bundled from `src/assets/fonts`, never loaded from another site. Manifest shortcuts are resolved by `resolveShortcutAction` in `src/app/lib/appNavigation.ts`. Capture installation before login and keep its control in authenticated layouts.
- The migrated app lives in `src/app/` and is rendered client-only from `src/routes/index.tsx`; keep its original code structure so future syncs with the old repo stay easy.
- Firebase imports point to `src/app/shims/*` (Firestore/Auth/Storage APIs over Lovable Cloud); data lives in `public.app_docs` keyed by Firestore-style paths, with access rules in `public.app_can` ported from firestore.rules.
- Migrated accounts keep their original Firebase UID through `public.legacy_uid_map`; `public.app_uid()` returns it so old paths keep working.
- The original Express `/api/*` endpoints run unchanged via `src/lib/legacy-api/` behind the `src/routes/api/$.ts` catch-all route.
- Receipt submission and manual review use authenticated legacy API handlers and one service-role-only transactional database function; subscription dates, temporary access and commissions must never be derived from client approval flags.
- Receipt review uses focused list/viewer components and selects submitted pending proofs before newer empty plan attempts; data-URL attachments become revocable browser Blob URLs so images and PDFs remain inspectable.
- Temporary access uses separate plan and expiry fields, leaving purchased subscription dates untouched until approval; all access checks must evaluate the temporary deadline as well as paid access.
- The active local database holds one account at a time; login must never be refused for pending work. Before switching, try an online push, then atomically archive any unsent account data by phone and restore it only when its owner returns; demo data is freely removable.
- The database guard discards non-admin profile writes whose phone differs from the signed-in account and rejects demo shop data, as a server-side backstop for the rule above.

- AI receipt checks live in `src/lib/legacy-api/ai-receipt-check.server.ts` (pure `compareReceipt` rule + gateway extraction); AI never calls the approve action, only extends temporary access and creates locked pending commissions.

- Restore the saved local session before cloud auth refresh; canonical lookup failures never create mappings or substitute auth IDs, preventing migrated accounts from syncing to wrong paths.
- Bound browser fetches (including bodies) and shim calls; document caches use account-scoped IndexedDB, and existing Dexie records back offline reads.
- Enforce salted PBKDF2 local PIN verifiers at the Dexie write boundary and strip plaintext from session storage; only ephemeral entered PINs may drive password reauthentication, so profile sync never exports local credentials.
