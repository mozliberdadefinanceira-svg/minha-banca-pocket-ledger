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
- The migrated app lives in `src/app/` and is rendered client-only from `src/routes/index.tsx`; keep its original code structure so future syncs with the old repo stay easy.
- Firebase imports point to `src/app/shims/*` (Firestore/Auth/Storage APIs over Lovable Cloud); data lives in `public.app_docs` keyed by Firestore-style paths, with access rules in `public.app_can` ported from firestore.rules.
- Migrated accounts keep their original Firebase UID through `public.legacy_uid_map`; `public.app_uid()` returns it so old paths keep working.
- The original Express `/api/*` endpoints run unchanged via `src/lib/legacy-api/` behind the `src/routes/api/$.ts` catch-all route.
- Receipt submission and manual review use authenticated legacy API handlers and one service-role-only transactional database function; subscription dates, temporary access and commissions must never be derived from client approval flags.
- Temporary access uses separate plan and expiry fields, leaving purchased subscription dates untouched until approval; all access checks must evaluate the temporary deadline as well as paid access.
