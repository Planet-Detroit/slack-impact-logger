# Slack Impact Logger

Log structured "impacts" (wins, republications, mentions, awards, feedback…) straight
from a Slack channel into a Google Sheet — via a native Slack **modal**, no spreadsheet
wrangling and no Google Form.

Built by [Planet Detroit](https://planetdetroit.org), a nonprofit environmental newsroom,
to track journalism impact. Generic enough to reuse for any team that logs things from Slack.

## How it works

1. Someone posts a message in your channel.
2. The bot auto-replies with a **📝 Log this impact** button.
3. Clicking it opens a **Slack modal** with structured fields (description, date, people,
   links, tags, and category dropdowns).
4. On submit, a fully-populated row is appended to your Google Sheet and the bot posts a
   **✅ Logged** reply in the thread.

## Architecture

One small serverless function, nothing to babysit:

```
Slack  ──events / interactivity──▶  Vercel function (api/slack.js)
                                      • verifies Slack signatures
                                      • posts the button on new messages
                                      • opens the modal (fast — Slack allows 3s)
                                      • de-duplicates, then writes the row ▼
                                    Google Sheet  (Sheets API, service account)
```

The function does everything: receives Slack events, opens the modal, prevents duplicate
rows, writes directly to the sheet via a Google **service account**, and posts the ✅
confirmation. If a write ever fails it posts a ⚠️ reply so an impact is never lost silently.

## Reliability features

- **No silent losses** — the modal closes instantly, but if the sheet write throws, the bot
  posts a ⚠️ "didn't save, try again" reply in the thread.
- **No duplicates** — one Slack message maps to one row. The message timestamp is embedded
  in the stored permalink; a second submit for the same message is a no-op.

## Files

| File | Role |
|---|---|
| `vercel/api/slack.js` | The whole backend — Slack front-end + Sheets writer |
| `vercel/package.json` | Dependencies |
| `slack-app-manifest.yaml` | Slack app configuration (scopes, bot user) |
| `SETUP.md` | Step-by-step setup guide |

## Setup

See **[SETUP.md](./SETUP.md)**. In short:

1. Create a Google Sheet with an `Impacts` tab + header row.
2. Create a Google **service account**, download its JSON key, and share the sheet with its
   email as **Editor**.
3. Create the Slack app from `slack-app-manifest.yaml`, install it, grab the bot token + signing secret.
4. Deploy `vercel/` to Vercel and set its environment variables (Slack secrets, sheet ID, service-account JSON).
5. Point the Slack app's Event Subscriptions + Interactivity at your Vercel URL, and invite the bot to your channel.

## Customizing the fields

The modal's fields, dropdown options, and the written row all live in `vercel/api/slack.js`
(`TOPICS`, `DIMENSIONS`, and the `row` array in `logImpact`). Keep the `row` order in sync
with your sheet's header row.

## License

MIT — see [LICENSE](./LICENSE).
