# Leaderboard options

Butter has no server. This note covers what a daily leaderboard would need. Nothing here is built. Prices and limits were checked in December 2026 and should be checked again before choosing.

## The hard part is trust, not storage

Scores are worked out in the player's browser, so anyone can send any number. Three levels of defence:

1. **Plausibility checks.** Send the touchdown values (sink rate, offset, distance, crab, bounce, tail) and let the server run the scoring formula itself. Cheap, and stops the laziest cheating. Someone can still invent good values.
2. **Re-fly the inputs.** The simulation is deterministic: fixed 240 Hz steps, wind drawn from the date. Send the control inputs instead of the score and let the server fly them. Inventing a landing then means actually flying one, by hand or by script. It needs an input recorder in the game, and a tolerance, because browsers may round `sin` and `atan2` differently. A flight is about 20,000 steps, which took roughly 0.3 to 0.5 seconds of processor time on the development machine. That is far over the 10 ms a free Cloudflare Worker gets.
3. **Friends only.** Share a group code. Social pressure does the work, and nobody needs a global list.

A script that flies perfectly can beat all of these. Treat a global top ten as entertainment.

## Options

| | Free allowance | Paid step | Notes |
|---|---|---|---|
| Cloudflare Workers with D1 | 100,000 requests and 100,000 rows written a day, 5 million rows read a day, 5 GB | $5 a month | Queries fail once a daily limit is hit. A percentile must come from a small histogram table, not from scanning every score. |
| Supabase | 500 MB database, 50,000 monthly users | $25 a month | Postgres with row-level security. Check the current rule on pausing idle free projects. |
| Firebase Firestore | 50,000 reads and 20,000 writes a day, 1 GiB | Pay per use | Each leaderboard row shown costs a read, so cache the list. |

With one submission and one leaderboard view per player, the Cloudflare free tier covers tens of thousands of players a day.

## Privacy and abuse

- Use a random device ID and a nickname. No email address, no account. The device ID already exists in local storage.
- Nicknames need a length limit, a word filter and a way to remove one. That is a continuing job for whoever runs it.
- Rate-limit by device and by IP address, and do not store the IP address.
- Keep assisted, realistic and expert on separate lists.
- Accept a day's scores only while that date exists somewhere in the world (UTC+14 to UTC-12).
- A privacy note becomes necessary as soon as anything is stored on a server.

## Recommendation

Start with **"better than 83% of pilots today"** rather than a ranked list: one Cloudflare Worker, one histogram table per day and mode, plausibility checks, no names. It gives the daily comparison people want, has no moderation work, and makes cheating nearly pointless. Add friend groups next. Leave a named global list until there is a reason to run the re-fly check on a paid plan.

The game needs little preparation: results already carry the date, mode and touchdown values, and saved records are kept per device and can be merged.

Sources: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [Supabase pricing](https://supabase.com/pricing), [Firestore quotas](https://firebase.google.com/docs/firestore/quotas).
