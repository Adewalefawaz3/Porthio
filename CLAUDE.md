# Porthio: notes for Claude Code

Porthio is a browser-first campus group chat + event tickets app.
- Frontend: Vite + React + TypeScript (static SPA). `npm run build` outputs `dist/`.
- Backend: Supabase. The whole database is `supabase/schema.sql` (run ONCE on a fresh project).
- Paystack edge functions are in `supabase/functions/` (deploy with `--no-verify-jwt`).
- Hosting: Cloudflare Workers static assets (`wrangler.jsonc`, SPA fallback). Deploy command: `npx wrangler deploy`. Do not add a `_redirects` file (Workers reject `/* /index.html 200`).
- Communities vs groups: a COMMUNITY (`communities` table) is a bigger space with members, admins and several ROOMS. A room is a row in `groups` with `community_id` set (`room_access` open/private, `auto_join`, `posting`). Groups with no `community_id` are standalone chats. Community admins are admins of every room. Explore lists public communities only.
- README.md is the human setup guide. Follow it for any setup or deploy task.

Rules
- Never write secret keys (service_role, Paystack secret, DB password) into files, commits or chat. The owner enters them himself.
- Only the Supabase URL and anon/publishable key go into VITE_ env vars.
- Ask before anything that costs money, deletes data, or changes a live project's database.
- schema.sql is for a NEW project only. For changes to a live database, write a new file in `supabase/migrations/` instead of editing schema.sql.
- Keep the design tokens in `src/styles.css`: dark by default (light optional), brand orange #FF5A1F with the `--grad` orange gradient, Poppins for headings, Inter for text. Logo files: `public/logo-mark.png`, icons `public/icon-*.png`.
