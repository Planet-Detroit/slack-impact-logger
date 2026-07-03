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

Two small pieces, both on free tiers, nothing to babysit:

```
Slack  ──events/interactivity──▶  Vercel function (api/slack.js)
                                    • verifies Slack signatures
                                    • posts the button on new messages
                                    • opens the modal (fast — Slack allows 3s)
                                    • on submit, forwards to ▼
                                  Google Apps Script (Code.gs)
                                    • appends the row to the Sheet (native access)
                                    • posts the ✅ confirmation reply
```

**Why two pieces?** Google Apps Script can natively write to your Sheet with zero cloud
setup, but it's too slow to open a Slack modal within Slack's hard 3-second limit. So a
tiny Vercel function fronts the fast, interactive Slack parts and hands the row-write off
to Apps Script. No Google Cloud service account required.

## Files

| File | Role |
|---|---|
| `Code.gs` | Google Apps Script — the Sheet writer + ✅ reply |
| `vercel/api/slack.js` | Vercel function — the Slack front-end (events, modal, submit) |
| `vercel/package.json` | Vercel function dependencies |
| `slack-app-manifest.yaml` | Slack app configuration (scopes, bot user) |
| `SETUP.md` | Step-by-step setup guide |

## Setup

See **[SETUP.md](./SETUP.md)** for the full walkthrough. In short:

1. Create a Google Sheet with an `Impacts` tab + header row.
2. Paste `Code.gs` into the Sheet's Apps Script editor, set Script Properties, deploy as a Web App.
3. Create the Slack app from `slack-app-manifest.yaml`, install it, grab the bot token + signing secret.
4. Deploy `vercel/` to Vercel and set its environment variables.
5. Point the Slack app's Event Subscriptions + Interactivity at your Vercel URL, and invite the bot to your channel.

## Customizing the fields

The modal's fields and dropdown options live at the top of both `Code.gs` (`DIMENSIONS`,
`TOPICS`, `COLUMNS`) and `vercel/api/slack.js` (`DIMENSIONS`, `TOPICS`). Keep the two in
sync, and make sure `COLUMNS` in `Code.gs` matches your Sheet's header row exactly.

## License

MIT — see [LICENSE](./LICENSE).
