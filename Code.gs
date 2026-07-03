/**
 * Impacts-Kudos → Impact Tracker  (Google Apps Script backend)
 * ------------------------------------------------------------------
 * One script does everything:
 *   • Receives Slack events (a 📊 reaction) and interactivity (button, modal submit)
 *   • Opens a guided modal in Slack
 *   • Appends a fully-populated row to the "Impacts" tab of the tracker sheet
 *   • Posts a "✅ Logged" threaded reply (visible confirmation + duplicate guard)
 *
 * Auth note: Apps Script doPost() cannot read request headers, so we can't verify
 * Slack's signature. Instead the Web App URL carries a shared ?secret=... that only
 * you and Slack know, and we double-check the Slack team_id. Good enough for a
 * low-risk internal tool.
 *
 * SETUP (see SETUP.md): set these Script Properties (Project Settings → Script properties):
 *   BOT_TOKEN   xoxb-...   (Slack bot token)
 *   URL_SECRET  <random>   (also appended to the Web App URL you give Slack)
 *   SHEET_ID    YOUR_SHEET_ID
 *   CHANNEL_ID  YOUR_CHANNEL_ID
 *   SHEET_TAB   Impacts        (optional, defaults to "Impacts")
 *   TEAM_ID     <your Slack team id>   (optional extra check)
 */

// ---- Field options (single source of truth for the dropdowns) --------------
var TOPICS = ["Michigan", "Metro Detroit", "Detroit", "Air quality",
  "Community voices", "Data centers", "Drinking water", "Health", "PFAs",
  "Dashboards", "Solutions story", "Accountability story", "Service journalism story"];

var DIMENSIONS = {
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

// Column order of the "Impacts" tab (must match the sheet header exactly).
var COLUMNS = ["Logged at", "Logged by", "Description of impact", "Date impact happened",
  "Staff member(s)", "Story link", "Link to impact", "Topic", "Individual",
  "Network/Community", "Institutional", "Media", "Organizational", "Relevant grant",
  "Related partners", "Notes", "Slack message link", "Source", "Review?"];

function prop(k, dflt) {
  var v = PropertiesService.getScriptProperties().getProperty(k);
  return (v === null || v === undefined || v === "") ? dflt : v;
}

// ---- Slack Web API helper --------------------------------------------------
function slack(method, payload) {
  var res = UrlFetchApp.fetch("https://slack.com/api/" + method, {
    method: "post",
    contentType: "application/json; charset=utf-8",
    headers: { Authorization: "Bearer " + prop("BOT_TOKEN") },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  return JSON.parse(res.getContentText());
}

// ---- Health check (open the /exec URL in a browser to see this) ------------
function doGet(e) {
  return ContentService.createTextOutput("Impact Logger is running ✅");
}

// ---- Entry point -----------------------------------------------------------
function doPost(e) {
  // Parse a JSON body if present (Slack Events API sends application/json).
  var body = null;
  if (e.postData && e.postData.contents) {
    try { body = JSON.parse(e.postData.contents); } catch (err) { body = null; }
  }

  // 1) Slack URL-verification handshake — answer FIRST, before any secret check,
  //    so verifying the endpoint can never be blocked by a secret mismatch.
  if (body && body.type === "url_verification") {
    return ContentService.createTextOutput(body.challenge);
  }

  // 2) Shared-secret gate for all real traffic (secret rides in the URL query string).
  if (prop("URL_SECRET") && e.parameter.secret !== prop("URL_SECRET")) {
    return ContentService.createTextOutput("unauthorized");
  }

  // 3) Interactivity (button clicks, modal submits) — form-encoded payload=...
  if (e.parameter && e.parameter.payload) {
    return handleInteractivity(JSON.parse(e.parameter.payload));
  }

  // 4) Events API callbacks (the 📊 reaction).
  if (body && body.type === "event_callback") {
    var teamOk = !prop("TEAM_ID") || body.team_id === prop("TEAM_ID");
    var ev = body.event;
    if (teamOk && ev && ev.type === "reaction_added" &&
        ev.reaction === "bar_chart" && ev.item && ev.item.type === "message" &&
        ev.item.channel === prop("CHANNEL_ID")) {
      handleReaction(ev);
    }
  }
  return ContentService.createTextOutput(""); // 200 ack
}

// ---- 📊 reaction → post the "Log this impact" button -----------------------
function handleReaction(ev) {
  var key = ev.item.channel + ":" + ev.item.ts;
  var cache = CacheService.getScriptCache();
  if (cache.get(key)) return;              // already offered a button for this message
  cache.put(key, "1", 21600);              // 6h guard against duplicate buttons

  var value = JSON.stringify({ channel: ev.item.channel, ts: ev.item.ts });
  slack("chat.postMessage", {
    channel: ev.item.channel,
    thread_ts: ev.item.ts,
    text: "Log this impact to the tracker?",
    blocks: [{
      type: "actions",
      elements: [{
        type: "button",
        style: "primary",
        text: { type: "plain_text", text: "📝 Log this impact", emoji: true },
        action_id: "log_impact",
        value: value
      }]
    }]
  });
}

// ---- Route interactivity ---------------------------------------------------
function handleInteractivity(payload) {
  if (payload.type === "block_actions" &&
      payload.actions && payload.actions[0].action_id === "log_impact") {
    openModal(payload.trigger_id, payload.actions[0].value);
    return ContentService.createTextOutput("");
  }
  if (payload.type === "view_submission") {
    return handleSubmit(payload);
  }
  return ContentService.createTextOutput("");
}

// ---- Build + open the modal ------------------------------------------------
function staticSelect(actionId, label, options, optional) {
  return {
    type: "input", optional: !!optional, block_id: actionId,
    label: { type: "plain_text", text: label },
    element: {
      type: "static_select", action_id: actionId,
      placeholder: { type: "plain_text", text: "Choose…" },
      options: options.map(function (o) {
        return { text: { type: "plain_text", text: o }, value: o };
      })
    }
  };
}

function textInput(actionId, label, optional, multiline) {
  return {
    type: "input", optional: !!optional, block_id: actionId,
    label: { type: "plain_text", text: label },
    element: { type: "plain_text_input", action_id: actionId, multiline: !!multiline }
  };
}

function openModal(triggerId, valueJson) {
  var ref = JSON.parse(valueJson);
  var dimBlocks = Object.keys(DIMENSIONS).map(function (dim) {
    return staticSelect("dim::" + dim, dim, DIMENSIONS[dim], true);
  });

  var view = {
    type: "modal",
    callback_id: "impact_modal",
    private_metadata: valueJson,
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
          options: TOPICS.map(function (t) {
            return { text: { type: "plain_text", text: t }, value: t }; }) } },
      { type: "divider" },
      { type: "context", elements: [{ type: "mrkdwn",
        text: "*Impact type* — pick a sub-type under any dimension that fits (all optional):" }] }
    ].concat(dimBlocks).concat([
      { type: "divider" },
      textInput("grant", "Relevant grant", true, false),
      textInput("partners", "Related partners", true, false),
      textInput("notes", "Notes", true, true)
    ])
  };

  slack("views.open", { trigger_id: triggerId, view: view });
}

// ---- Modal submit → append row + confirm -----------------------------------
function handleSubmit(payload) {
  var v = payload.view.state.values;
  var ref = JSON.parse(payload.view.private_metadata);

  function txt(b) { return (v[b] && v[b][b] && v[b][b].value) ? v[b][b].value.trim() : ""; }
  function date(b) { return (v[b] && v[b][b] && v[b][b].selected_date) ? v[b][b].selected_date : ""; }
  function sel(b) { return (v[b] && v[b][b] && v[b][b].selected_option) ? v[b][b].selected_option.value : ""; }
  function multi(b) {
    if (!v[b] || !v[b][b] || !v[b][b].selected_options) return "";
    return v[b][b].selected_options.map(function (o) { return o.value; }).join(", ");
  }

  var permalink = "";
  var pl = slack("chat.getPermalink", { channel: ref.channel, message_ts: ref.ts });
  if (pl.ok) permalink = pl.permalink;

  var row = {
    "Logged at": Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "M/d/yyyy H:mm:ss"),
    "Logged by": (payload.user && (payload.user.name || payload.user.username)) || "",
    "Description of impact": txt("description"),
    "Date impact happened": date("date"),
    "Staff member(s)": txt("staff"),
    "Story link": txt("story_link"),
    "Link to impact": txt("impact_link"),
    "Topic": multi("topic"),
    "Individual": sel("dim::Individual"),
    "Network/Community": sel("dim::Network/Community"),
    "Institutional": sel("dim::Institutional"),
    "Media": sel("dim::Media"),
    "Organizational": sel("dim::Organizational"),
    "Relevant grant": txt("grant"),
    "Related partners": txt("partners"),
    "Notes": txt("notes"),
    "Slack message link": permalink,
    "Source": "slack-modal",
    "Review?": ""
  };

  var sheet = SpreadsheetApp.openById(prop("SHEET_ID"))
    .getSheetByName(prop("SHEET_TAB", "Impacts"));
  sheet.appendRow(COLUMNS.map(function (c) { return row[c]; }));

  // Confirm in-thread (this reply is also the "already logged" marker).
  var by = row["Logged by"] ? " by " + row["Logged by"] : "";
  slack("chat.postMessage", {
    channel: ref.channel,
    thread_ts: ref.ts,
    text: "✅ Logged to the Impact Tracker" + by + "."
  });

  return ContentService.createTextOutput("");  // empty 200 closes the modal
}
