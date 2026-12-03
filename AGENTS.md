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
- Offline uses vite-plugin-pwa (generateSW, NetworkFirst navigations) registered only from `src/app/lib/registerOfflineWorker.ts` with preview guards, so the app opens with no internet. Capture the browser install event once in App before login and keep the install control in authenticated layouts, 
- The migrated app lives in `src/app/` and is rendered client-only from `src/routes/index.tsx`; keep its original code structure so future syncs with the old repo stay easy.
- Firebase imports point to `src/app/shims/*` (Firestore/Auth/Storage APIs over Lovable Cloud); data lives in `public.app_docs` keyed by Firestore-style paths, with access rules in `public.app_can` ported from firestore.rules.
- Migrated accounts keep their original Firebase UID through `public.legacy_uid_map`; `public.app_uid()` returns it so old paths keep working.
- The original Express `/api/*` endpoints run unchanged via `src/lib/legacy-api/` behind the `src/routes/api/$.ts` catch-all route.
- Receipt submission and manual review use authenticated legacy API handlers and one service-role-only transactional database function; subscription dates, temporary access and commissions must never be derived from client approval flags.
- Receipt review uses focused list/viewer components and selects submitted pending proofs before newer empty plan attempts; data-URL attachments become revocable browser Blob URLs so images and PDFs remain inspectable.
- Temporary access uses separate plan and expiry fields, leaving purchased subscription dates untouched until approval; all access checks must evaluate the temporary deadline as well as paid access.
- The device's local database holds one account at a time: sign-in wipes local data belonging to another phone (or demo data) and background re-auth only uses the active session's phone, because stale local data was being pushed into the wrong cloud account.
- The database guard discards non-admin profile writes whose phone differs from the signed-in account and rejects demo shop data, as a server-side backstop for the rule above.

- AI receipt checks live in `src/lib/legacy-api/ai-receipt-check.server.ts` (pure `compareReceipt` rule + gateway extraction); AI never calls the approve action, only extends temporary access and creates locked pending commissions.
