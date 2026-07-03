# Setup guide

One-time setup. Roughly 20–30 minutes. You'll set up two things — a Google Apps Script
(writes rows to your Sheet) and a Vercel function (the fast Slack front-end) — plus a
Slack app that points at them.

## 0. Prerequisites
- A Google account + a Google Sheet you own
- A Slack workspace where you can install an app (free plan is fine)
- A [Vercel](https://vercel.com) account + the [Vercel CLI](https://vercel.com/docs/cli)

---

## 1. The Google Sheet
Create a sheet, add a tab named **`Impacts`**, and put this header row in row 1
(order matters — it must match `COLUMNS` in `Code.gs`):

```
Logged at | Logged by | Description of impact | Date impact happened | Staff member(s) | Story link | Link to impact | Topic | Individual | Network/Community | Institutional | Media | Organizational | Relevant grant | Related partners | Notes | Slack message link | Source | Review?
```

Note the **Sheet ID** from its URL (`/spreadsheets/d/<SHEET_ID>/edit`).

## 2. The Apps Script writer
1. In the Sheet: **Extensions → Apps Script**. Delete the sample code, paste all of **`Code.gs`**, Save.
2. **⚙️ Project Settings → Script Properties** — add:
   | Property | Value |
   |---|---|
   | `BOT_TOKEN` | your Slack bot token (`xoxb-…`, from step 3) |
   | `URL_SECRET` | any random string you make up |
   | `SHEET_ID` | your Sheet ID |
   | `CHANNEL_ID` | your Slack channel ID (`C…`) |
   | `SHEET_TAB` | `Impacts` |
3. **Deploy → New deployment → Web app**, *Execute as: Me*, *Who has access: Anyone* → **Deploy** → authorize.
4. Copy the Web app URL (ends in `/exec`). Your **Apps Script write URL** is that URL + `?secret=YOUR_URL_SECRET`.
   > ⚠️ When you change `Code.gs`, redeploy a **New version** (Manage deployments → edit → New version), or the live URL keeps serving the old code.

## 3. The Slack app
1. [api.slack.com/apps](https://api.slack.com/apps) → **Create New App → From a manifest** → paste **`slack-app-manifest.yaml`**.
2. **Install App → Install to Workspace**; copy the **Bot User OAuth Token** (`xoxb-…`).
3. **Basic Information → Signing Secret** — copy it.
4. Invite the bot to your channel: `/invite @<app name>`.

## 4. The Vercel front-end
From the `vercel/` folder:
```sh
vercel --prod        # deploy; note the resulting URL, e.g. https://your-app.vercel.app
```
Set these environment variables (Vercel dashboard → Settings → Environment Variables, or `vercel env add`):
| Var | Value |
|---|---|
| `SLACK_SIGNING_SECRET` | from step 3 |
| `SLACK_BOT_TOKEN` | the `xoxb-…` token |
| `CHANNEL_ID` | your channel ID |
| `APPS_SCRIPT_URL` | the Apps Script write URL from step 2 (with `?secret=…`) |

Redeploy after setting env vars so they take effect. Your **Slack endpoint** is `https://your-app.vercel.app/api/slack`.

## 5. Wire Slack to Vercel
In your Slack app:
1. **Event Subscriptions** → enable → **Request URL** = your Slack endpoint (waits for ✓ Verified).
   Under **Subscribe to bot events**, add **`message.groups`** (private channel) or **`message.channels`** (public).
2. **Interactivity & Shortcuts** → enable → **Request URL** = the same Slack endpoint.
3. Reinstall the app if prompted.

## 6. Test
Post a message in your channel → the **📝 Log this impact** button should appear → click it →
fill the modal → **Log it** → confirm a new row in the Sheet and a **✅ Logged** reply.

---

### Troubleshooting
- **Slack URL won't verify:** the endpoint is unreachable or the signing secret is wrong. Open `https://your-app.vercel.app/api/slack` in a browser — it should say "running".
- **Button appears but the modal times out:** almost always the Vercel env vars aren't set / it wasn't redeployed after setting them.
- **Modal submits but no row appears:** check `APPS_SCRIPT_URL` (incl. `?secret=`), that the tab is named `Impacts`, and that the header row matches `COLUMNS`.
