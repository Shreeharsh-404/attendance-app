import { load, save } from "./store.js";
import { todayDateStr, parseTimetable } from "./logic.js";

const AI_PROMPT = `I am attaching my college class timetable (image, PDF or text).
Convert it into the exact format below and reply with ONLY the formatted
text inside one code block. No explanation.

FORMAT
Line 1: TIMETABLE_V1
Then one line per slot, fields separated by " | ":
DAY | START-END | SUBJECT | TYPE | UNITS
For a free period use: DAY | START-END | FREE

RULES
1. DAY is one of MON, TUE, WED, THU, FRI, SAT, SUN. Include SAT or SUN
   only if the timetable has classes on those days.
2. Times use the 24-hour format HH:MM-HH:MM (example: 14:00-16:00).
3. SUBJECT is a short name. Spell it exactly the same every time it
   appears. Do not add "Lab" to the subject name; use TYPE instead.
4. TYPE is "class" for theory and "lab" for lab or practical sessions.
5. UNITS is how many class periods the slot covers. A normal single
   period is 1. If periods have different lengths, treat the shortest
   regular period as 1. A back-to-back double period or a 2-hour lab is 2.
6. If the same lab or class continues over consecutive periods, merge
   them into ONE line and set UNITS accordingly.
7. Mark empty periods as FREE. Leave out lunch and tea breaks completely.
8. Sort lines by day (MON first), then by start time.

EXAMPLE
TIMETABLE_V1
MON | 09:00-10:00 | DSA | class | 1
MON | 10:00-11:00 | FREE
MON | 14:00-16:00 | DSA | lab | 2`;

const TABS = {
  today: {
    eyebrow: "Daily Log",
    title: "Today",
    cardTitle: "Today's classes",
    body: "Your classes and attendance stamps will appear here."
  },
  timetable: {
    eyebrow: "Weekly Grid",
    title: "Timetable",
    cardTitle: "Class schedule",
    body: "Your weekly timetable and working days will appear here."
  },
  stats: {
    eyebrow: "Overview",
    title: "Stats",
    cardTitle: "Attendance summary",
    body: "Your overall ring, subject cards, and projections will appear here."
  },
  settings: {
    eyebrow: "Preferences",
    title: "Settings",
    cardTitle: "App settings",
    body: "Target percentage, holidays, and backup options will appear here."
  }
};

let state = load();
let activeTab = "today";
let showImport = false;
let importDraftText = "";

const screenEl = document.getElementById("screen");
const tabButtons = Array.from(document.querySelectorAll(".tab-btn"));

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function copyTextFallback(text) {
  const helper = document.createElement("textarea");
  helper.value = text;
  helper.setAttribute("readonly", "");
  helper.style.position = "fixed";
  helper.style.opacity = "0";
  document.body.appendChild(helper);
  helper.select();
  document.execCommand("copy");
  document.body.removeChild(helper);
}

function renderImportResults(containerEl, confirmBtn, parsed) {
  const { slots, errors, warnings } = parsed;
  confirmBtn.disabled = errors.length > 0 || slots.length === 0;

  let errorsHtml = "";
  if (errors.length > 0) {
    errorsHtml = `
      <div style="margin-top: 12px;">
        <p style="margin: 0 0 6px; font-weight: 600; color: var(--risk);">
          Errors (${errors.length}) — fix before confirming:
        </p>
        <ul style="margin: 0; padding-left: 18px; color: var(--risk); font-size: 14px;">
          ${errors
            .map(
              (err) =>
                `<li style="margin-bottom: 4px;">Line ${err.line}: ${escapeHtml(err.message)}</li>`
            )
            .join("")}
        </ul>
      </div>
    `;
  }

  let warningsHtml = "";
  if (warnings.length > 0) {
    warningsHtml = `
      <div style="margin-top: 12px;">
        <p style="margin: 0 0 6px; font-weight: 600; color: #B45309;">
          Warnings (${warnings.length}):
        </p>
        <ul style="margin: 0; padding-left: 18px; color: #B45309; font-size: 14px;">
          ${warnings
            .map(
              (w) =>
                `<li style="margin-bottom: 4px;">Line ${w.line}: ${escapeHtml(w.message)}</li>`
            )
            .join("")}
        </ul>
      </div>
    `;
  }

  let previewHtml = "";
  if (slots.length === 0) {
    previewHtml = `
      <p class="muted" style="margin: 12px 0 0; font-size: 14px;">
        Paste your Format X timetable above to see a preview.
      </p>
    `;
  } else {
    previewHtml = `
      <div style="margin-top: 16px; overflow-x: auto;">
        <p style="margin: 0 0 8px; font-weight: 600; font-size: 14px;">
          Preview (${slots.length} slot${slots.length === 1 ? "" : "s"})
        </p>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <thead>
            <tr style="border-bottom: 2px solid var(--line); text-align: left;">
              <th style="padding: 6px 4px;">Day</th>
              <th style="padding: 6px 4px;">Time</th>
              <th style="padding: 6px 4px;">Subject</th>
              <th style="padding: 6px 4px;">Type</th>
              <th style="padding: 6px 4px; text-align: right;">Units</th>
            </tr>
          </thead>
          <tbody>
            ${slots
              .map(
                (slot) => `
              <tr style="border-bottom: 1px solid var(--line); ${
                slot.free ? "color: var(--muted);" : ""
              }">
                <td style="padding: 6px 4px; font-weight: 600;">${escapeHtml(slot.day)}</td>
                <td class="num" style="padding: 6px 4px; white-space: nowrap;">${escapeHtml(
                  slot.start
                )}-${escapeHtml(slot.end)}</td>
                <td style="padding: 6px 4px;">${escapeHtml(slot.subject)}</td>
                <td style="padding: 6px 4px;">${escapeHtml(slot.type)}</td>
                <td class="num" style="padding: 6px 4px; text-align: right;">${slot.units}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  containerEl.innerHTML = errorsHtml + warningsHtml + previewHtml;
}

function renderImportScreen() {
  screenEl.innerHTML = `
    <header class="screen-header">
      <p class="eyebrow">Timetable Setup</p>
      <h1 class="screen-title">Import Timetable</h1>
    </header>
    <section class="card">
      <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px;">
        <button id="back-btn" type="button" style="min-height: 44px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--line); background: var(--paper); color: var(--ink); font: inherit; font-weight: 600; cursor: pointer;">
          Back
        </button>
        <button id="copy-prompt-btn" type="button" style="min-height: 44px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--accent); background: transparent; color: var(--accent); font: inherit; font-weight: 600; cursor: pointer;">
          Copy AI prompt
        </button>
      </div>
      <p id="copy-status" class="muted" style="margin: 0 0 8px; font-size: 13px; min-height: 18px;"></p>
      <label for="timetable-input" style="display: block; font-weight: 600; font-size: 14px; margin-bottom: 6px;">
        Paste Format X text
      </label>
      <textarea
        id="timetable-input"
        rows="8"
        placeholder="TIMETABLE_V1&#10;MON | 09:00-10:00 | DSA | class | 1"
        style="width: 100%; box-sizing: border-box; padding: 10px; border-radius: 12px; border: 1px solid var(--line); background: var(--paper); color: var(--ink); font-family: ui-monospace, monospace; font-size: 13px; resize: vertical;"
      >${escapeHtml(importDraftText)}</textarea>
      <div id="import-feedback"></div>
      <div style="margin-top: 16px;">
        <button id="confirm-import-btn" type="button" disabled style="width: 100%; min-height: 44px; padding: 0 20px; border-radius: 999px; border: none; background: var(--accent); color: #FFFFFF; font: inherit; font-weight: 600; cursor: pointer;">
          Confirm import
        </button>
      </div>
    </section>
  `;

  const backBtn = document.getElementById("back-btn");
  const copyBtn = document.getElementById("copy-prompt-btn");
  const copyStatusEl = document.getElementById("copy-status");
  const textarea = document.getElementById("timetable-input");
  const feedbackEl = document.getElementById("import-feedback");
  const confirmBtn = document.getElementById("confirm-import-btn");

  let latestParsed = parseTimetable(textarea.value);
  renderImportResults(feedbackEl, confirmBtn, latestParsed);
  confirmBtn.style.opacity = confirmBtn.disabled ? "0.45" : "1";

  backBtn.addEventListener("click", () => {
    showImport = false;
    renderScreen();
  });

  copyBtn.addEventListener("click", async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(AI_PROMPT);
      } else {
        copyTextFallback(AI_PROMPT);
      }
      copyStatusEl.textContent = "AI prompt copied. Paste it into any AI with your timetable.";
    } catch {
      copyTextFallback(AI_PROMPT);
      copyStatusEl.textContent = "AI prompt copied.";
    }
  });

  textarea.addEventListener("input", () => {
    importDraftText = textarea.value;
    latestParsed = parseTimetable(importDraftText);
    renderImportResults(feedbackEl, confirmBtn, latestParsed);
    confirmBtn.style.opacity = confirmBtn.disabled ? "0.45" : "1";
  });

  confirmBtn.addEventListener("click", () => {
    if (latestParsed.errors.length > 0 || latestParsed.slots.length === 0) {
      return;
    }
    state.timetableVersions = [
      {
        effectiveFrom: todayDateStr(),
        slots: latestParsed.slots
      }
    ];
    save(state);
    showImport = false;
    renderScreen();
  });
}

function renderTimetableTab() {
  const versions = Array.isArray(state.timetableVersions) ? state.timetableVersions : [];
  const latest = versions[versions.length - 1];
  const slotCount = latest && Array.isArray(latest.slots) ? latest.slots.length : 0;

  const summaryHtml = latest
    ? `<p class="muted" style="margin: 0 0 12px;">
         Saved timetable has <strong style="color: var(--ink);">${slotCount}</strong> slot${
           slotCount === 1 ? "" : "s"
         } (effective from <span class="num">${escapeHtml(latest.effectiveFrom)}</span>).
       </p>`
    : `<p class="muted" style="margin: 0 0 12px;">No timetable imported yet.</p>`;

  screenEl.innerHTML = `
    <header class="screen-header">
      <p class="eyebrow">${TABS.timetable.eyebrow}</p>
      <h1 class="screen-title">${TABS.timetable.title}</h1>
    </header>
    <section class="card">
      <h2 class="card-title">${TABS.timetable.cardTitle}</h2>
      ${summaryHtml}
      <button id="open-import-btn" type="button" style="min-height: 44px; padding: 0 20px; border-radius: 999px; border: none; background: var(--accent); color: #FFFFFF; font: inherit; font-weight: 600; cursor: pointer;">
        Import timetable
      </button>
    </section>
  `;

  document.getElementById("open-import-btn").addEventListener("click", () => {
    showImport = true;
    renderScreen();
  });
}

function renderScreen() {
  for (const btn of tabButtons) {
    const isCurrent = btn.dataset.tab === activeTab;
    btn.setAttribute("aria-pressed", String(isCurrent));
  }

  if (activeTab === "timetable") {
    if (showImport) {
      renderImportScreen();
    } else {
      renderTimetableTab();
    }
    return;
  }

  const tab = TABS[activeTab] || TABS.today;
  const today = todayDateStr();
  const targetPct = state.settings?.targetPct ?? state.target ?? 75;

  screenEl.innerHTML = `
    <header class="screen-header">
      <p class="eyebrow">${tab.eyebrow}</p>
      <h1 class="screen-title">${tab.title}</h1>
    </header>
    <section class="card">
      <h2 class="card-title">${tab.cardTitle}</h2>
      <p class="muted">${tab.body}</p>
      <p class="muted num" style="margin-top: 8px; font-size: 13px;">
        Local date: ${today} · Target: ${targetPct}%
      </p>
    </section>
  `;
}

for (const btn of tabButtons) {
  btn.addEventListener("click", () => {
    const nextTab = btn.dataset.tab;
    if (!nextTab || !TABS[nextTab]) return;
    activeTab = nextTab;
    showImport = false;
    renderScreen();
  });
}

// Persist initial defaults if storage is empty so "attendance-v1" is ready.
save(state);
renderScreen();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  });
}