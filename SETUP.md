# Setup guide

One-time setup, ~20–30 minutes. You'll set up a Google service account (so Vercel can write
to your sheet), a Slack app, and a Vercel deployment that ties them together.

## 0. Prerequisites
- A Google account + a Google Sheet you own, and a Google Cloud project
- A Slack workspace where you can install an app (free plan is fine)
- A [Vercel](https://vercel.com) account + the [Vercel CLI](https://vercel.com/docs/cli)

---

## 1. The Google Sheet
Create a sheet, add a tab named **`Impacts`**, and put this header row in row 1
(order matters — it must match the `row` array in `vercel/api/slack.js`):

```
Logged at | Logged by | Description of impact | Date impact happened | Staff member(s) | Story link | Link to impact | Topic | Individual | Network/Community | Institutional | Media | Organizational | Relevant grant | Related partners | Notes | Slack message link | Source | Review?
```

Note the **Sheet ID** from its URL (`/spreadsheets/d/<SHEET_ID>/edit`).

## 2. The Google service account (so Vercel can write)
1. In [Google Cloud Console](https://console.cloud.google.com): enable the **Google Sheets API**.
2. **IAM & Admin → Service Accounts → Create** a service account.
3. On that account, **Keys → Add key → JSON** — download the key file.
4. **Share your sheet** with the service account's email (`…@….iam.gserviceaccount.com`) as **Editor**.

You'll paste the whole JSON key into the `GOOGLE_SA_JSON` env var in step 4.

## 3. The Slack app
1. [api.slack.com/apps](https://api.slack.com/apps) → **Create New App → From a manifest** → paste **`slack-app-manifest.yaml`**.
2. **Install App → Install to Workspace**; copy the **Bot User OAuth Token** (`xoxb-…`).
3. **Basic Information → Signing Secret** — copy it.
4. Invite the bot to your channel: `/invite @<app name>`.

## 4. Deploy to Vercel
From the `vercel/` folder:
```sh
vercel --prod        # deploy; note the URL, e.g. https://your-app.vercel.app
```
Set these environment variables (Vercel dashboard → Settings → Environment Variables, or `vercel env add`):
| Var | Value |
|---|---|
| `SLACK_SIGNING_SECRET` | from step 3 |
| `SLACK_BOT_TOKEN` | the `xoxb-…` token |
| `CHANNEL_ID` | your Slack channel ID (`C…`) |
| `SHEET_ID` | your Sheet ID from step 1 |
| `SHEET_TAB` | `Impacts` |
| `GOOGLE_SA_JSON` | the **entire** service-account JSON key from step 2 (one line) |

Redeploy after setting env vars so they take effect. Your **Slack endpoint** is `https://your-app.vercel.app/api/slack`.

## 5. Wire Slack to Vercel
In your Slack app:
1. **Event Subscriptions** → enable → **Request URL** = your Slack endpoint (wait for ✓ Verified).
   Under **Subscribe to bot events**, add **`message.groups`** (private channel) or **`message.channels`** (public).
2. **Interactivity & Shortcuts** → enable → **Request URL** = the same Slack endpoint.
3. Reinstall the app if prompted.

## 6. Test
Post a message in your channel → the **📝 Log this impact** button should appear → click it →
fill the modal → **Log it** → confirm a new row in the Sheet and a **✅ Logged** reply.
Click the button again on the same message — it should **not** create a duplicate.

---

### Troubleshooting
- **Slack URL won't verify:** the endpoint is unreachable or the signing secret is wrong. Open `https://your-app.vercel.app/api/slack` in a browser — it should say "running".
- **Button appears but the modal times out:** the Vercel env vars aren't set, or it wasn't redeployed after setting them.
- **⚠️ "didn't save" reply:** the service account can't write — confirm the sheet is shared with it as **Editor**, and that `SHEET_ID` / `SHEET_TAB` are correct and the header row matches.
