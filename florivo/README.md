# SpekiAndi

Called Florivo until 2026-12-24. The folder, the address and the server names keep the old word so that links, sign-in and records go on working.

Chat and calendar in one app. What is written in the chat is stored by the `florivo-chat-v1` server function in `hl_timeline_item`, and the calendar reads the same table.

- No build step. The service worker always asks the network first, so all files come from one release.
- `vendor/supabase.js` is `@supabase/supabase-js` 2.121.0 (`dist/umd`), copied so that the app does not depend on a CDN.
- Needs server version 0.6.0 or later (HealthLab repository, `deployment/candidates/florivo-chat-v28`, with its `install.sql`).
- The older app in `florivo-chat/` is separate and unchanged.
- Chrome counts this address as part of the older dashboard at the site root when that one is installed (its scope is the whole site), and then offers to open the dashboard instead of installing SpekiAndi. Install SpekiAndi first, or remove the dashboard's icon before.
