// Impact Logger — Slack front-end on Vercel (fast enough for Slack's 3s modal limit)
//
// Handles: Slack signature verification, the 📊 reaction (→ button), the button
// (→ opens the modal FAST), and modal submit (→ hands the payload to the existing
// Apps Script, which appends the row to the sheet and posts the "✅ Logged" reply).
//
// Env vars (set in Vercel Project Settings → Environment Variables):
//   SLACK_SIGNING_SECRET   Slack app → Basic Information → Signing Secret
//   SLACK_BOT_TOKEN        xoxb-... (same bot token as before)
//   CHANNEL_ID             YOUR_CHANNEL_ID
//   APPS_SCRIPT_URL        https://script.google.com/macros/s/AKfy…/exec?secret=YOUR_URL_SECRET
import crypto from "crypto";
import { waitUntil } from "@vercel/functions";

export const config = { api: { bodyParser: false } };

// ---- Field options (mirror of the Apps Script dropdowns) -------------------
const TOPICS = ["Michigan", "Metro Detroit", "Detroit", "Air quality",
  "Community voices", "Data centers", "Drinking water", "Health", "PFAs",
  "Dashboards", "Solutions story", "Accountability story", "Service journalism story"];

const DIMENSIONS = {
  "Individual": ["Increased awareness", "Seeking more information", "Action taken",
    "Change in attitude/opinion", "Increased trust"],
  "Network/Community": ["New relationships formed", "Existing relationships strengthened",
    "Collective action taken", "Informing community agendas"],
  "Institutional": ["Public official responds", "Government investigation",
    "Change in government policy/regulation", "Change in corporate/private policy/regulation"],
  "Media": ["Republication", "Citation / mention", "Data use",
    "Outlets adopt Planet Detroit framing or language", "Staff interviewed as expert",
    "Planet Detroit leads coverage"],
  "Organizational": ["Award", "Speaking engagement - industry (like ONA, SEJ, etc)",
    "Content milestone", "Funder feedback", "New grant",
    "Professional development / fellowship"]
};

function rawBody(req) {
  return new Promise((resolve) => {
    let d = "";
    req.on("data", (c) => (d += c));
    req.on("end", () => resolve(d));
  });
}

function verify(req, body) {
  const ts = req.headers["x-slack-request-timestamp"];
  const sig = req.headers["x-slack-signature"];
  if (!ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false; // replay guard
  const base = `v0:${ts}:${body}`;
  const mine = "v0=" + crypto.createHmac("sha256", process.env.SLACK_SIGNING_SECRET)
    .update(base).digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(mine), Buffer.from(sig));
  } catch { return false; }
}

async function slack(method, payload) {
  const r = await fetch("https://slack.com/api/" + method, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      Authorization: "Bearer " + process.env.SLACK_BOT_TOKEN,
    },
    body: JSON.stringify(payload),
  });
  return r.json();
}

// ---- Block Kit builders (block_ids match what the Apps Script expects) ------
function staticSelect(id, label, options) {
  return {
    type: "input", optional: true, block_id: id,
    label: { type: "plain_text", text: label },
    element: {
      type: "static_select", action_id: id,
      placeholder: { type: "plain_text", text: "Choose…" },
      options: options.map((o) => ({ text: { type: "plain_text", text: o }, value: o })),
    },
  };
}
function textInput(id, label, optional, multiline) {
  return {
    type: "input", optional: !!optional, block_id: id,
    label: { type: "plain_text", text: label },
    element: { type: "plain_text_input", action_id: id, multiline: !!multiline },
  };
}
function buildModal(valueJson) {
  const dimBlocks = Object.keys(DIMENSIONS).map((d) => staticSelect("dim::" + d, d, DIMENSIONS[d]));
  return {
    type: "modal", callback_id: "impact_modal", private_metadata: valueJson,
    title: { type: "plain_text", text: "Log an Impact" },
    submit: { type: "plain_text", text: "Log it" },
    close: { type: "plain_text", text: "Cancel" },
    blocks: [
      { type: "context", elements: [{ type: "mrkdwn",
        text: "Logging the message you reacted 📊 to. Fill what applies — most fields are optional." }] },
      textInput("description", "Description of impact", false, true),
      { type: "input", optional: true, block_id: "date",
        label: { type: "plain_text", text: "When did it happen?" },
        element: { type: "datepicker", action_id: "date" } },
      textInput("staff", "Staff member(s)", true, false),
      textInput("story_link", "Story link", true, false),
      textInput("impact_link", "Link to impact", true, false),
      { type: "input", optional: true, block_id: "topic",
        label: { type: "plain_text", text: "Topic(s)" },
        element: { type: "multi_static_select", action_id: "topic",
          placeholder: { type: "plain_text", text: "Choose…" },
          options: TOPICS.map((t) => ({ text: { type: "plain_text", text: t }, value: t })) } },
      { type: "divider" },
      { type: "context", elements: [{ type: "mrkdwn",
        text: "*Impact type* — pick a sub-type under any dimension that fits (all optional):" }] },
      ...dimBlocks,
      { type: "divider" },
      textInput("grant", "Relevant grant", true, false),
      textInput("partners", "Related partners", true, false),
      textInput("notes", "Notes", true, true),
    ],
  };
}

async function postButton(channel, ts) {
  const value = JSON.stringify({ channel, ts });
  await slack("chat.postMessage", {
    channel,
    thread_ts: ts,
    text: "Log this impact to the tracker?",
    blocks: [{
      type: "actions",
      elements: [{
        type: "button", style: "primary",
        text: { type: "plain_text", text: "📝 Log this impact", emoji: true },
        action_id: "log_impact", value,
      }],
    }],
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") { res.status(200).send("Impact Logger (Vercel) is running ✅"); return; }

  const body = await rawBody(req);
  if (!verify(req, body)) { res.status(401).send("bad signature"); return; }

  const ct = req.headers["content-type"] || "";

  // Events API (application/json)
  if (ct.includes("application/json")) {
    const data = JSON.parse(body);
    if (data.type === "url_verification") { res.status(200).send(data.challenge); return; }
    if (data.type === "event_callback") {
      const ev = data.event;
      // Auto-post the "Log this impact" button on each NEW top-level message
      // in the channel. Skip bot messages, edits/joins (subtype), and thread replies.
      if (ev && ev.type === "message" && ev.channel === process.env.CHANNEL_ID &&
          !ev.subtype && !ev.bot_id && !ev.thread_ts) {
        waitUntil(postButton(ev.channel, ev.ts));   // ack immediately, post button after
      }
      res.status(200).send("");
      return;
    }
    res.status(200).send(""); return;
  }

  // Interactivity (application/x-www-form-urlencoded, payload=…)
  const payloadStr = new URLSearchParams(body).get("payload");
  const payload = JSON.parse(payloadStr);

  // Message shortcut ("⋯ More actions → Log impact") — opens the modal directly.
  if (payload.type === "message_action" && payload.callback_id === "log_impact") {
    const value = JSON.stringify({ channel: payload.channel.id, ts: payload.message.ts });
    await slack("views.open", { trigger_id: payload.trigger_id, view: buildModal(value) });
    res.status(200).send("");
    return;
  }

  // (Legacy) the 📊-reaction button — kept harmless in case it's still around.
  if (payload.type === "block_actions" && payload.actions?.[0]?.action_id === "log_impact") {
    await slack("views.open", { trigger_id: payload.trigger_id, view: buildModal(payload.actions[0].value) });
    res.status(200).send("");
    return;
  }

  if (payload.type === "view_submission") {
    // Close the modal instantly; hand the write off to the existing Apps Script.
    waitUntil(fetch(process.env.APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "payload=" + encodeURIComponent(payloadStr),
    }));
    res.status(200).send("");
    return;
  }

  res.status(200).send("");
}
