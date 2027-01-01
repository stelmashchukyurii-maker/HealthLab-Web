# SpekiAndi

Called Florivo until 2026-12-24. The folder, the address and the server names keep the old word so that links, sign-in and records go on working.

Chat and calendar in one app. What is written in the chat is stored by the `florivo-chat-v1` server function in `hl_timeline_item`, and the calendar reads the same table.

- No build step. The service worker always asks the network first, so all files come from one release.
- `vendor/supabase.js` is `@supabase/supabase-js` 2.121.0 (`dist/umd`), copied so that the app does not depend on a CDN.
- Needs server version 0.8.0 or later (HealthLab repository, `deployment/candidates/florivo-chat-v30`, with its `install.sql`).
- The small button at the top of the chat opens the charts (`charts.js`, drawn by `chart.js`). They read `garmin_morning_night_v1`, `garmin_series_v1` and `hl_signal_day_v1` as the signed-in owner. Links to other chart pages come from the private table `hl_chart_page_v1`, never from this public repository.
- The charts have two ways of looking, kept in `localStorage` (`views.js`): «Просто» gives a conclusion in words, the sleep stages as bars beside the share Garmin calls ideal (REM 21–31 %, deep 16–33 %, light 30–64 %, the same in every answer checked) and numbers beside the usual level (middle half of the last 30 nights), each opened by a touch to 7 and 30 days and a sentence on what it means; «Докладно» gives one time axis with a button for each signal. Garmin's key sends stages as totals, so they are not on the axis.
- The «Сон» tab (`sleep.js`) shows every sleep of a day from `hl_sleep_v1`, counted hourly by our own algorithm from WHOOP, over pulse and movement. A row runs from 15:00 to 15:00.
- `sensors.js` adds rows from the gadgets to the calendar: each sleep (`hl_sleep_v1`) on its day of waking and one line about the night (`garmin_morning_night_v1`). They are only read, never stored in `hl_timeline_item`. HealthLab's morning questions (`journal`, read under the policy `healthlab_web_select_own`) make one row on the day they are about, the day before the morning. The person's own sleep entry with a start and an end replaces the gadget's row it overlaps.
- `dayPulse.js` loads the WHOOP pulse and movement of the open day. From them it adds to each meal the calm pulse before and after it (median of still, awake minutes: 1 hour before, 2 hours after), and one line about hand movement.
- `tense.js` adds the tense stretches of the open day (still hand, pulse at least 27 above the night), by the same rule as the notifications (`hl_still_pulse_v1`).
- The strip at the top of the chat (`timer.js`) counts from the newest meal in `hl_timeline_item`, fills with colour for 4 hours with a mark at each, then only the time since the meal stays until the next one (24 hours at most).
- The bell at the top of the chat turns on the day's notifications (`push.js`, shown by `sw.js`): a tense stretch, or WHOOP gone silent. Server part: HealthLab repository, `deployment/candidates/hl-day-alert-v1`.
- The older app in `florivo-chat/` is separate and unchanged.
- Chrome counts this address as part of the older dashboard at the site root when that one is installed (its scope is the whole site), and then offers to open the dashboard instead of installing SpekiAndi. Install SpekiAndi first, or remove the dashboard's icon before.
- Rule for every screen: show only what helps to improve something, in words a newcomer understands. Findings about one person never go into this public code.
