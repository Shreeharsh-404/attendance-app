import { load, save } from "./store.js";
import {
  todayDateStr,
  addDays,
  formatTodayHeader,
  recordKey,
  getScheduleForDate,
  getEffectiveUnitStatus,
  getSubjectColorMap,
  countsFor,
  formatPct,
  isAtOrAboveTarget,
  getSubjectGroups,
  parseTimetable
} from "./logic.js";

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

const STATUS_LIST = ["P", "A", "OD", "C"];
const STATUS_NAMES = {
  P: "Present",
  A: "Absent",
  OD: "OD",
  C: "Cancelled"
};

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
let selectedDate = todayDateStr();
let showImport = false;
let importDraftText = "";

// UI-only transient state for the Today screen
const splitExpandedKeys = new Set();
const openNoteKeys = new Set();
let justStampedIds = new Set();
let snackbarState = null;
let snackbarTimer = null;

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

function cloneRecord(record) {
  if (!record) return null;
  return {
    units: Array.isArray(record.units) ? record.units.slice() : [],
    note: record.note || "",
    auto: Boolean(record.auto)
  };
}

function getSlotUnitStatuses(dateStr, slot) {
  const result = [];
  for (let i = 0; i < slot.units; i++) {
    result.push(getEffectiveUnitStatus(state, dateStr, slot, i));
  }
  return result;
}

function getUniformStatus(unitStatuses) {
  if (unitStatuses.length === 0) return null;
  const first = unitStatuses[0].status;
  if (!first) return null;
  for (let i = 1; i < unitStatuses.length; i++) {
    if (unitStatuses[i].status !== first) return null;
  }
  return first;
}

function hasMixedUnitStatuses(unitStatuses) {
  if (unitStatuses.length <= 1) return false;
  const first = unitStatuses[0].status;
  for (let i = 1; i < unitStatuses.length; i++) {
    if (unitStatuses[i].status !== first) return true;
  }
  return false;
}

function saveSlotRecord(key, units, note, auto) {
  const allUnmarked = units.every((u) => u === null);
  const cleanNote = note || "";
  if (allUnmarked && !cleanNote) {
    delete state.records[key];
  } else {
    state.records[key] = {
      units,
      note: cleanNote,
      auto: Boolean(auto)
    };
  }
  save(state);
}

function toggleSlotMergedStatus(dateStr, slot, targetStatus) {
  const key = recordKey(dateStr, slot.id);
  const existing = state.records[key];
  const unitStatuses = getSlotUnitStatuses(dateStr, slot);
  const uniform = getUniformStatus(unitStatuses);
  const nextVal = uniform === targetStatus ? null : targetStatus;
  const nextUnits = Array(slot.units).fill(nextVal);

  saveSlotRecord(key, nextUnits, existing?.note || "", false);
  if (nextVal) {
    justStampedIds = new Set([`${slot.id}|all|${targetStatus}`]);
  }
}

function toggleSlotSingleUnitStatus(dateStr, slot, unitIndex, targetStatus) {
  const key = recordKey(dateStr, slot.id);
  const existing = state.records[key];
  const unitStatuses = getSlotUnitStatuses(dateStr, slot);
  const nextUnits = unitStatuses.map((u) => u.status);
  const current = nextUnits[unitIndex];
  const nextVal = current === targetStatus ? null : targetStatus;
  nextUnits[unitIndex] = nextVal;

  saveSlotRecord(key, nextUnits, existing?.note || "", false);
  if (nextVal) {
    justStampedIds = new Set([`${slot.id}|${unitIndex}|${targetStatus}`]);
  }
}

function getWholeDayUniformStatus(dateStr, classSlots) {
  if (classSlots.length === 0) return null;
  let common = null;
  for (const slot of classSlots) {
    const unitStatuses = getSlotUnitStatuses(dateStr, slot);
    const slotUniform = getUniformStatus(unitStatuses);
    if (!slotUniform) return null;
    if (common === null) {
      common = slotUniform;
    } else if (common !== slotUniform) {
      return null;
    }
  }
  return common;
}

function clearSnackbar() {
  if (snackbarTimer) {
    clearTimeout(snackbarTimer);
    snackbarTimer = null;
  }
  snackbarState = null;
  const existingBar = document.getElementById("undo-snackbar");
  if (existingBar) {
    existingBar.remove();
  }
}

function showUndoSnackbar(message, snapshots) {
  clearSnackbar();
  snackbarState = { message, snapshots };

  const bar = document.createElement("div");
  bar.id = "undo-snackbar";
  bar.className = "snackbar";
  bar.setAttribute("role", "status");
  bar.innerHTML = `
    <span class="snackbar-msg">${escapeHtml(message)}</span>
    <button id="undo-whole-day-btn" type="button" class="snackbar-undo-btn">Undo</button>
  `;
  document.body.appendChild(bar);

  document.getElementById("undo-whole-day-btn").addEventListener("click", () => {
    if (!snackbarState) return;
    for (const snap of snackbarState.snapshots) {
      if (snap.prev) {
        state.records[snap.key] = snap.prev;
      } else {
        delete state.records[snap.key];
      }
    }
    save(state);
    clearSnackbar();
    renderScreen();
  });

  snackbarTimer = setTimeout(() => {
    clearSnackbar();
  }, 5000);
}

function applyWholeDayStatus(dateStr, classSlots, targetStatus) {
  if (classSlots.length === 0) return;

  const snapshots = classSlots.map((slot) => {
    const key = recordKey(dateStr, slot.id);
    return { key, prev: cloneRecord(state.records[key]) };
  });

  const currentUniform = getWholeDayUniformStatus(dateStr, classSlots);
  const nextVal = currentUniform === targetStatus ? null : targetStatus;

  const stampIds = new Set();
  for (const slot of classSlots) {
    const key = recordKey(dateStr, slot.id);
    const existing = state.records[key];
    const nextUnits = Array(slot.units).fill(nextVal);
    saveSlotRecord(key, nextUnits, existing?.note || "", false);
    if (nextVal) {
      stampIds.add(`wholeday|${targetStatus}`);
      stampIds.add(`${slot.id}|all|${targetStatus}`);
      for (let i = 0; i < slot.units; i++) {
        stampIds.add(`${slot.id}|${i}|${targetStatus}`);
      }
    }
  }
  justStampedIds = stampIds;

  renderScreen();
  const msg = nextVal
    ? `Marked whole day as ${STATUS_NAMES[nextVal]}`
    : "Cleared whole day attendance";
  showUndoSnackbar(msg, snapshots);
}

function renderStampButtons(slotId, scope, currentStatus, isAuto, labelPrefix) {
  return STATUS_LIST.map((code) => {
    const isSelected = currentStatus === code;
    const autoClass = isSelected && isAuto && code === "P" ? "is-auto" : "";
    const animKey = `${slotId}|${scope}|${code}`;
    const animClass = justStampedIds.has(animKey) ? "just-stamped" : "";
    return `
      <button
        type="button"
        class="stamp ${isSelected ? "is-selected" : ""} ${autoClass} ${animClass}"
        data-status="${code}"
        data-slot-id="${escapeHtml(slotId)}"
        data-scope="${escapeHtml(String(scope))}"
        aria-pressed="${isSelected ? "true" : "false"}"
        aria-label="${escapeHtml(labelPrefix)} ${STATUS_NAMES[code]}"
      >${code}</button>
    `;
  }).join("");
}

function renderTodayTab() {
  const today = todayDateStr();
  const header = formatTodayHeader(selectedDate);
  const schedule = getScheduleForDate(state, selectedDate);
  const colorMap = getSubjectColorMap(state);

  const headerHtml = `
    <header class="today-header">
      <div class="today-nav-row">
        <button id="prev-day-btn" type="button" class="day-arrow-btn" aria-label="Previous day">‹</button>
        <div class="today-heading">
          <p class="today-weekday">${escapeHtml(header.weekday)}</p>
          <h1 class="today-date-title num">${escapeHtml(header.dateLabel)}</h1>
        </div>
        <button id="next-day-btn" type="button" class="day-arrow-btn" aria-label="Next day">›</button>
      </div>
      <div class="today-picker-row">
        <input
          id="today-date-picker"
          type="date"
          class="date-picker-input"
          value="${escapeHtml(selectedDate)}"
          aria-label="Choose date"
        >
        ${
          selectedDate !== today
            ? `<button id="jump-today-btn" type="button" class="pill-btn jump-today-btn">Today</button>`
            : ""
        }
      </div>
    </header>
  `;

  let bodyHtml = "";

  if (schedule.status === "holiday") {
    bodyHtml = `
      <section class="card">
        <h2 class="card-title">Holiday</h2>
        <p class="muted">Weekend — no classes scheduled.</p>
      </section>
    `;
  } else if (schedule.status === "no-timetable") {
    if (schedule.label === "before-start") {
      bodyHtml = `
        <section class="card">
          <p class="muted">No timetable active for this date yet.</p>
        </section>
      `;
    } else {
      bodyHtml = `
        <section class="card">
          <p class="muted" style="margin-bottom: 12px;">No timetable yet — import one to start marking attendance.</p>
          <button id="go-timetable-btn" type="button" class="pill-btn pill-btn--accent">Go to Timetable</button>
        </section>
      `;
    }
  } else if (schedule.slots.length === 0) {
    bodyHtml = `
      <section class="card">
        <p class="muted">No classes scheduled for this day.</p>
      </section>
    `;
  } else {
    const classSlots = schedule.slots.filter((slot) => !slot.free);
    let wholeDayHtml = "";

    if (classSlots.length > 0) {
      const wholeDayUniform = getWholeDayUniformStatus(selectedDate, classSlots);
      const showWholeDayNote = wholeDayUniform === "A" || wholeDayUniform === "OD";
      const firstNote =
        state.records[recordKey(selectedDate, classSlots[0].id)]?.note || "";
      const allSameNote = classSlots.every(
        (slot) => (state.records[recordKey(selectedDate, slot.id)]?.note || "") === firstNote
      );
      const wholeDayNoteVal = allSameNote ? firstNote : "";

      wholeDayHtml = `
        <section class="card whole-day-card">
          <div class="whole-day-row">
            <span class="whole-day-label">Mark whole day</span>
            <div class="stamp-row">
              ${STATUS_LIST.map((code) => {
                const isSelected = wholeDayUniform === code;
                const animClass = justStampedIds.has(`wholeday|${code}`)
                  ? "just-stamped"
                  : "";
                return `
                  <button
                    type="button"
                    class="stamp whole-day-stamp ${isSelected ? "is-selected" : ""} ${animClass}"
                    data-status="${code}"
                    aria-pressed="${isSelected ? "true" : "false"}"
                    aria-label="Mark whole day ${STATUS_NAMES[code]}"
                  >${code}</button>
                `;
              }).join("")}
            </div>
          </div>
          ${
            showWholeDayNote
              ? `
            <div class="note-row">
              <input
                id="whole-day-note-input"
                type="text"
                class="note-input"
                value="${escapeHtml(wholeDayNoteVal)}"
                placeholder="Note for all classes (optional)"
                aria-label="Note for all classes"
              >
            </div>
          `
              : ""
          }
        </section>
      `;
    }

    const cardsHtml = schedule.slots
      .map((slot) => {
        if (slot.free) {
          return `
            <section class="card class-card--free">
              <div class="class-meta">
                <span class="num">${escapeHtml(slot.start)}–${escapeHtml(slot.end)}</span>
                <span>Free period</span>
              </div>
            </section>
          `;
        }

        const key = recordKey(selectedDate, slot.id);
        const record = state.records[key];
        const noteText = record?.note || "";
        const unitStatuses = getSlotUnitStatuses(selectedDate, slot);
        const uniformStatus = getUniformStatus(unitStatuses);
        const uniformAuto =
          uniformStatus && unitStatuses.every((u) => u.auto) ? true : false;
        const mixed = hasMixedUnitStatuses(unitStatuses);
        const isSplit = slot.units > 1 && (splitExpandedKeys.has(key) || mixed);
        const needsNote = unitStatuses.some(
          (u) => u.status === "A" || u.status === "OD"
        );
        const showNoteField = needsNote || noteText.length > 0 || openNoteKeys.has(key);

        const colors = colorMap.get(slot.subject) || {
          stripe: "#4B3FD8",
          tint: "#FFFFFF"
        };

        const splitToggleHtml =
          slot.units > 1
            ? `
            <button
              type="button"
              class="split-btn"
              data-split-key="${escapeHtml(key)}"
              aria-pressed="${isSplit ? "true" : "false"}"
              ${mixed ? 'disabled title="Units have different statuses"' : ""}
            >${isSplit ? "Combined" : "Split"}</button>
          `
            : "";

        let stampsHtml = "";
        if (isSplit) {
          stampsHtml = `
            <div class="split-list">
              ${unitStatuses
                .map(
                  (u, idx) => `
                <div class="split-unit-row">
                  <span class="split-unit-label num">Hour ${idx + 1}</span>
                  <div class="stamp-row">
                    ${renderStampButtons(
                      slot.id,
                      idx,
                      u.status,
                      u.auto,
                      `Mark ${slot.subject} Hour ${idx + 1}`
                    )}
                  </div>
                </div>
              `
                )
                .join("")}
            </div>
          `;
        } else {
          stampsHtml = `
            <div class="stamp-row">
              ${renderStampButtons(
                slot.id,
                "all",
                uniformStatus,
                uniformAuto,
                `Mark ${slot.subject}`
              )}
            </div>
          `;
        }

        const noteHtml = showNoteField
          ? `
          <div class="note-row">
            <input
              type="text"
              class="note-input class-note-input"
              data-slot-id="${escapeHtml(slot.id)}"
              value="${escapeHtml(noteText)}"
              placeholder="Add note (optional)"
              aria-label="Note for ${escapeHtml(slot.subject)}"
            >
          </div>
        `
          : `
          <button
            type="button"
            class="note-toggle-btn"
            data-open-note-key="${escapeHtml(key)}"
          >+ Add note</button>
        `;

        return `
          <section
            class="card class-card"
            style="--stripe-color: ${colors.stripe}; --card-tint: ${colors.tint};"
          >
            <div class="class-top">
              <div class="class-meta">
                <span class="num">${escapeHtml(slot.start)}–${escapeHtml(slot.end)}</span>
                <span class="type-badge">${escapeHtml(slot.type)}</span>
                <span class="num">${slot.units} unit${slot.units === 1 ? "" : "s"}</span>
              </div>
              ${splitToggleHtml}
            </div>
            <h2 class="class-subject">${escapeHtml(slot.subject)}</h2>
            ${stampsHtml}
            ${noteHtml}
          </section>
        `;
      })
      .join("");

    bodyHtml = wholeDayHtml + cardsHtml;
  }

  screenEl.innerHTML = headerHtml + bodyHtml;
  justStampedIds = new Set();

  // Wire header date controls
  document.getElementById("prev-day-btn").addEventListener("click", () => {
    clearSnackbar();
    selectedDate = addDays(selectedDate, -1);
    renderScreen();
  });

  document.getElementById("next-day-btn").addEventListener("click", () => {
    clearSnackbar();
    selectedDate = addDays(selectedDate, 1);
    renderScreen();
  });

  document.getElementById("today-date-picker").addEventListener("change", (e) => {
    if (!e.target.value) return;
    clearSnackbar();
    selectedDate = e.target.value;
    renderScreen();
  });

  const jumpTodayBtn = document.getElementById("jump-today-btn");
  if (jumpTodayBtn) {
    jumpTodayBtn.addEventListener("click", () => {
      clearSnackbar();
      selectedDate = todayDateStr();
      renderScreen();
    });
  }

  const goTimetableBtn = document.getElementById("go-timetable-btn");
  if (goTimetableBtn) {
    goTimetableBtn.addEventListener("click", () => {
      activeTab = "timetable";
      renderScreen();
    });
  }

  if (schedule.status !== "classes") return;

  const slotById = new Map(schedule.slots.map((s) => [s.id, s]));
  const classSlots = schedule.slots.filter((s) => !s.free);

  // Wire whole-day stamps
  for (const btn of screenEl.querySelectorAll(".whole-day-stamp")) {
    btn.addEventListener("click", () => {
      applyWholeDayStatus(selectedDate, classSlots, btn.dataset.status);
    });
  }

  // Wire whole-day note input (updates all class notes in place)
  const wholeDayNoteInput = document.getElementById("whole-day-note-input");
  if (wholeDayNoteInput) {
    wholeDayNoteInput.addEventListener("input", (e) => {
      const nextNote = e.target.value;
      for (const slot of classSlots) {
        const key = recordKey(selectedDate, slot.id);
        const existing = state.records[key];
        const units = existing?.units
          ? existing.units.slice()
          : Array(slot.units).fill(null);
        saveSlotRecord(key, units, nextNote, Boolean(existing?.auto));
      }
      for (const input of screenEl.querySelectorAll(".class-note-input")) {
        input.value = nextNote;
      }
    });
  }

  // Wire per-class / per-unit stamps
  for (const btn of screenEl.querySelectorAll(".stamp:not(.whole-day-stamp)")) {
    btn.addEventListener("click", () => {
      const slot = slotById.get(btn.dataset.slotId);
      if (!slot || slot.free) return;
      const scope = btn.dataset.scope;
      const targetStatus = btn.dataset.status;

      if (scope === "all") {
        toggleSlotMergedStatus(selectedDate, slot, targetStatus);
      } else {
        toggleSlotSingleUnitStatus(selectedDate, slot, Number(scope), targetStatus);
      }
      renderScreen();
    });
  }

  // Wire Split toggles
  for (const btn of screenEl.querySelectorAll(".split-btn")) {
    btn.addEventListener("click", () => {
      const key = btn.dataset.splitKey;
      if (splitExpandedKeys.has(key)) {
        splitExpandedKeys.delete(key);
      } else {
        splitExpandedKeys.add(key);
      }
      renderScreen();
    });
  }

  // Wire "+ Add note" buttons
  for (const btn of screenEl.querySelectorAll(".note-toggle-btn")) {
    btn.addEventListener("click", () => {
      const key = btn.dataset.openNoteKey;
      openNoteKeys.add(key);
      renderScreen();
      const slotId = key.split("|")[1];
      const input = screenEl.querySelector(`.class-note-input[data-slot-id="${slotId}"]`);
      if (input) input.focus();
    });
  }

  // Wire class note inputs (save without re-rendering so typing stays smooth)
  for (const input of screenEl.querySelectorAll(".class-note-input")) {
    input.addEventListener("input", (e) => {
      const slot = slotById.get(input.dataset.slotId);
      if (!slot) return;
      const key = recordKey(selectedDate, slot.id);
      const existing = state.records[key];
      const units = existing?.units
        ? existing.units.slice()
        : Array(slot.units).fill(null);
      saveSlotRecord(key, units, e.target.value, Boolean(existing?.auto));
    });
  }
}

function getStatusTone(attended, taken, targetPct) {
  if (taken <= 0) {
    return {
      toneClass: "is-neutral",
      badgeText: "No classes",
      ringColor: "var(--muted)"
    };
  }
  const safe = isAtOrAboveTarget(attended, taken, targetPct);
  return {
    toneClass: safe ? "is-safe" : "is-risk",
    badgeText: safe ? "✓ Safe" : "! Below",
    ringColor: safe ? "var(--safe)" : "var(--risk)"
  };
}

function renderStatsTab() {
  const targetPct = Number(state.settings?.targetPct ?? state.target ?? 75);
  const groups = getSubjectGroups(state);

  const headerHtml = `
    <header class="screen-header">
      <p class="eyebrow">${TABS.stats.eyebrow}</p>
      <h1 class="screen-title">${TABS.stats.title}</h1>
    </header>
  `;

  if (groups.length === 0) {
    screenEl.innerHTML = `
      ${headerHtml}
      <section class="card">
        <p class="muted" style="margin-bottom: 12px;">No timetable yet — import one to see your attendance stats.</p>
        <button id="stats-go-timetable-btn" type="button" class="pill-btn pill-btn--accent">Go to Timetable</button>
      </section>
    `;
    document.getElementById("stats-go-timetable-btn").addEventListener("click", () => {
      activeTab = "timetable";
      renderScreen();
    });
    return;
  }

  const overall = countsFor(state);
  const overallPct = formatPct(overall.attended, overall.taken);
  const overallTone = getStatusTone(overall.attended, overall.taken, targetPct);
  const overallStatusLabel =
    overall.taken <= 0
      ? "No classes taken yet"
      : isAtOrAboveTarget(overall.attended, overall.taken, targetPct)
      ? `✓ On track (≥ ${targetPct}%)`
      : `! Below ${targetPct}%`;

  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const ratio =
    overall.taken > 0
      ? Math.min(1, Math.max(0, overall.attended / overall.taken))
      : 0;
  const targetOffset = circumference * (1 - ratio);

  const overallCardHtml = `
    <section class="card stats-overall-card">
      <div class="stats-overall-layout">
        <div
          class="ring-wrap"
          style="--ring-circumference: ${circumference.toFixed(2)}; --ring-offset: ${targetOffset.toFixed(2)};"
        >
          <svg class="ring-svg" viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
            <circle class="ring-track" cx="60" cy="60" r="${radius}"></circle>
            <circle
              class="ring-progress"
              cx="60"
              cy="60"
              r="${radius}"
              stroke="${overallTone.ringColor}"
            ></circle>
          </svg>
          <div class="ring-center">
            <span class="ring-pct num ${overallTone.toneClass}">${escapeHtml(overallPct)}</span>
            <span class="ring-caption">Overall</span>
          </div>
        </div>
        <div class="stats-overall-details">
          <span class="status-pill ${overallTone.toneClass}">${escapeHtml(overallStatusLabel)}</span>
          <p class="stats-big-count num">
            <strong>${overall.attended}</strong> / ${overall.taken} units attended
          </p>
          <p class="stats-sub-counts num">
            OD: ${overall.od} · Cancelled: ${overall.cancelled}
          </p>
          <p class="stats-target-note num">Target: ${targetPct}%</p>
        </div>
      </div>
    </section>
  `;

  const colorMap = getSubjectColorMap(state);
  const groupCardsHtml = groups
    .map((group) => {
      const colors = colorMap.get(group.subject) || {
        stripe: "#4B3FD8",
        tint: "#FFFFFF"
      };
      const combined = countsFor(state, { subject: group.subject });
      const combinedPct = formatPct(combined.attended, combined.taken);
      const tone = getStatusTone(combined.attended, combined.taken, targetPct);
      const hasSplit = group.hasClass && group.hasLab;
      const titleLabel = hasSplit
        ? `${group.subject} (combined)`
        : group.subject;

      let splitHtml = "";
      if (hasSplit) {
        const cls = countsFor(state, { subject: group.subject, type: "class" });
        const lab = countsFor(state, { subject: group.subject, type: "lab" });
        const clsTone = getStatusTone(cls.attended, cls.taken, targetPct);
        const labTone = getStatusTone(lab.attended, lab.taken, targetPct);

        splitHtml = `
          <div class="stats-split-list">
            <div class="stats-split-row">
              <span class="stats-split-name">${escapeHtml(group.subject)} class</span>
              <span class="stats-split-nums num">
                <span class="muted">${cls.attended}/${cls.taken}</span>
                <strong class="stats-split-pct ${clsTone.toneClass}">${escapeHtml(
                  formatPct(cls.attended, cls.taken)
                )}</strong>
              </span>
            </div>
            <div class="stats-split-row">
              <span class="stats-split-name">${escapeHtml(group.subject)} lab</span>
              <span class="stats-split-nums num">
                <span class="muted">${lab.attended}/${lab.taken}</span>
                <strong class="stats-split-pct ${labTone.toneClass}">${escapeHtml(
                  formatPct(lab.attended, lab.taken)
                )}</strong>
              </span>
            </div>
          </div>
        `;
      }

      return `
        <section
          class="card stats-subject-card"
          style="--stripe-color: ${colors.stripe}; --card-tint: ${colors.tint};"
        >
          <div class="stats-subject-top">
            <h2 class="stats-subject-name">${escapeHtml(titleLabel)}</h2>
            <div class="stats-subject-right">
              <span class="stats-subject-pct num ${tone.toneClass}">${escapeHtml(combinedPct)}</span>
              <span class="status-pill status-pill--small ${tone.toneClass}">${escapeHtml(
                tone.badgeText
              )}</span>
            </div>
          </div>
          <p class="stats-subject-meta num">
            ${combined.attended} / ${combined.taken} units · OD: ${combined.od} · Cancelled: ${combined.cancelled}
          </p>
          ${splitHtml}
        </section>
      `;
    })
    .join("");

  screenEl.innerHTML = headerHtml + overallCardHtml + groupCardsHtml;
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

  if (activeTab === "today") {
    renderTodayTab();
    return;
  }

  if (activeTab === "timetable") {
    if (showImport) {
      renderImportScreen();
    } else {
      renderTimetableTab();
    }
    return;
  }

  if (activeTab === "stats") {
    renderStatsTab();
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
    clearSnackbar();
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