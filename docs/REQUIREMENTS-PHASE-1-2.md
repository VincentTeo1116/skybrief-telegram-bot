# SkyBrief: requirements for Phase 1 (dependability) and Phase 2 (monsoon)

Draft for the owner's approval, 8 Dec 2026. **Nothing here is built yet.** Priority: Must / Should / Could.

## Rules for every item

* New features are **off by default**, except where they only make the system safer (R1, R2, R3, R4, R9).
* The visible part of the daily report does **not** get longer.
* All wording in English, Bahasa Melayu and Chinese.
* A failure never looks like good news. If something can't be checked, the bot says so or shows nothing; it never says "no rain" without data.
* Stays within Cloudflare's free plan. Every item gets tests and a row in `docs/FALLBACKS.md`.

---

## Phase 1: dependability

### R1. Health address for an outside monitor (Must)

The admin alerts run on the same timer as the reports. If the timer stops, nothing tells you.

| | |
|---|---|
| Behaviour | `GET /health` answers **200** when the timer ran within the last 5 minutes, otherwise **503** |
| Answer | Only `{"ok": true/false, "lastRunSecondsAgo": n}`. No user counts, names or errors |
| Cost | One database read, remembered for 30 seconds so it can't be used to burn the quota |
| Your part | Point a free uptime-monitoring service of your choice at it, alerting you by email |
| Accept when | Timer stopped in a test → 503; running → 200; the answer contains nothing else |
| If it breaks | Database unreachable → 503 |

### R2. Tell the admin about reports that never arrived (Must)

| | |
|---|---|
| Behaviour | The bot already retries a failed report for 2 hours. When it gives up, admins get **one** summary message ("3 morning reports could not be delivered") |
| Excludes | People who blocked the bot (already switched off automatically) |
| Accept when | A forced delivery failure produces exactly one admin message, and none when everything is delivered |

### R3. Browser tests run on GitHub before deploying (Must)

| | |
|---|---|
| Behaviour | Every push runs type check, unit tests, bot end-to-end test and dashboard browser tests. Any failure stops the deploy |
| Accept when | A deliberately broken dashboard on a test branch fails the run; the normal code passes three times in a row (no random failures) |
| Cost | Deploys take roughly 10 minutes instead of 2–3 |

### R4. Database backup and restore (Should)

**Your repository is public**, so a plain database copy must never be stored on GitHub: it holds names, Telegram IDs and home locations.

| | |
|---|---|
| Behaviour | Weekly export, **encrypted so that only you can open it**, kept 90 days. GitHub holds only the locking key; the unlocking key stays with you |
| Also | Written steps for Cloudflare's built-in 7-day restore |
| Accept when | One backup is restored into a throwaway local database and the user rows match |
| Depends on | Question 1 below |

---

## Phase 2: monsoon season

### R5. Commute rain check (Must)

| | |
|---|---|
| Set it | `/commute 17:30` in the chat, `/commute off`, or the app's Settings. Default days: Monday to Friday |
| Behaviour | 45 minutes before that time, check the two hours from your leaving time. Message **only if** rain is likely (the same level as rain alerts), a thunderstorm is forecast, or it is already raining |
| Message | Short, e.g. "Leaving at 5:30? Rain is likely around 5 PM (80%). Take an umbrella." with the dashboard button |
| Limits | At most one a day. Follows the language, clock and timezone of your city |
| If data fails | Retry until 15 minutes before you leave, then say "I couldn't check the rain". Silence must always mean "checked, and dry" |
| Accept when | Sent for rain, not sent for dry, once only, never on unselected days, failure message tested |
| Note | Uses the hourly forecast, so it is "around 5 PM", not to the minute |

### R6. Official MetMalaysia district forecast (Should)

| | |
|---|---|
| Source | `api.data.gov.my/weather/forecast`, MET Malaysia, licence CC BY 4.0. 7 days with morning, afternoon, night, low and high |
| Shown | Under **More details** in the report, and as a card in the dashboard, labelled "MET Malaysia (official)" beside our own forecast. The two are never blended |
| Who | Places in Malaysia whose district or town matches one in the official list. No confident match → not shown |
| Translation | The official text is Malay. A fixed table translates the known phrases; an unknown phrase is shown in Malay as written, never guessed |
| Limits | The service allows **4 requests a minute**, shared with the warnings feed. So: one district at a time, stored in the database for 6 hours, never fetched per message |
| If data fails | A copy up to 24 hours old is shown with its date; older than that, the block disappears |
| Accept when | Correct district for the 10 city shortcuts; unknown phrase and outage paths tested |

### R7. Flood information link (Should)

| | |
|---|---|
| Behaviour | Heavy-rain and flood-type warnings (chat and app) get a **Flood information** button opening Public InfoBanjir (`publicinfobanjir.water.gov.my`) |
| Not included | Reading river levels. I found no official documented feed, and a wrong or stale flood reading is dangerous |
| Accept when | The button appears on rain warnings only, and not on hot-weather warnings |

---

## Also required

### R8. Usage and limits (Could)
`/status` shows commute checks sent and official-forecast fetches or failures today.

### R9. Public repository tidy-up (Must, mostly your action)
`docs/SECURITY-ASSESSMENT.md` is publicly readable and lists weaknesses that may still be open. Either make the repository **private**, or finish its owner actions (separate `SETUP_KEY`, new webhook secret, rate limiting) and confirm them.

## Not in these phases
Fuel prices, public holidays, reminders, prayer times, group chats, transport, and picture reports.

## Questions before I build

1. **Backups (R4):** (a) encrypted weekly copy on GitHub *(recommended)*, (b) make the repository private and keep encrypted copies there, or (c) rely on Cloudflare's 7-day restore only.
2. **Repository (R9):** make it private? *(recommended; your deploys keep working)*
3. **Commute (R5):** are "45 minutes before" and "Monday to Friday" right?
4. **Order:** R1, R2, R5, R7, R3, R6, R4 *(recommended: the quick safety and monsoon items first)*, or strictly Phase 1 then Phase 2?

## Known risks
* I have not tested whether the 4-requests-a-minute limit affects Cloudflare's shared addresses more than a home connection.
* MetMalaysia may change its wording; unknown phrases then appear in Malay until the table is updated.
