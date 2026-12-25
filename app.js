import {
  load,
  save,
  resetAllData,
  createBackupObject,
  parseBackupJson,
  restoreBackupState
} from "./store.js";
import {
  todayDateStr,
  addDays,
  daysBetween,
  formatTodayHeader,
  formatShortDateLabel,
  getDayCode,
  getMondayOfWeek,
  formatWeekRangeLabel,
  getWeekGridModel,
  parseDateLocal,
  recordKey,
  removeDateFromHolidays,
  restoreHolidayDate,
  getScheduleForDate,
  getEffectiveUnitStatus,
  getSubjectRecords,
  getMarkedDatesInRange,
  getSubjectColorMap,
  countsFor,
  formatPct,
  isAtOrAboveTarget,
  adviceNow,
  projection,
  countRemainingUnits,
  getSubjectGroups,
  parseTimetable,
  getLatestTimetableVersion,
  sortTimetableSlots,
  getNextSlotId,
  getSlotOverlapWarning,
  reconcileImportedSlots,
  analyzeTimetableRewrite,
  applyTimetableFromToday,
  applyTimetableWholeSemester,
  SAMPLE_TIMETABLE_TEXT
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

const THEME_STORAGE_KEY = "attendance-theme";
const SUBJECT_COLOR_VARS = [
  "var(--sub-1)",
  "var(--sub-2)",
  "var(--sub-3)",
  "var(--sub-4)",
  "var(--sub-5)",
  "var(--sub-6)",
  "var(--sub-7)",
  "var(--sub-8)"
];

const STATUS_LIST = ["P", "A", "OD", "C"];
const STATUS_NAMES = {
  P: "Present",
  A: "Absent",
  OD: "OD",
  C: "Cancelled"
};

const DETAIL_FILTERS = [
  { id: "ALL", label: "All" },
  { id: "P", label: "Present" },
  { id: "A", label: "Absent" },
  { id: "OD", label: "OD" },
  { id: "C", label: "Cancelled" },
  { id: "UNMARKED", label: "Not marked" }
];

const ALL_DAYS = [
  { code: "MON", name: "Monday" },
  { code: "TUE", name: "Tuesday" },
  { code: "WED", name: "Wednesday" },
  { code: "THU", name: "Thursday" },
  { code: "FRI", name: "Friday" },
  { code: "SAT", name: "Saturday" },
  { code: "SUN", name: "Sunday" }
];
const ALL_DAY_MAP = Object.fromEntries(ALL_DAYS.map((d) => [d.code, d.name]));

const WEEKDAY_OPTIONS = ALL_DAYS.slice(0, 5);
const WEEKDAY_MAP = Object.fromEntries(
  WEEKDAY_OPTIONS.map((item) => [item.code, item.name])
);

const TABS = {
  today: {
    eyebrow: "Daily Log",
    title: "Today"
  },
  timetable: {
    eyebrow: "Weekly Grid",
    title: "Timetable",
    cardTitle: "Manage timetable"
  },
  stats: {
    eyebrow: "Overview",
    title: "Stats"
  },
  settings: {
    eyebrow: "Preferences",
    title: "Settings"
  }
};

let state = load();
let activeTab = "today";
let selectedDate = todayDateStr();
let timetableWeekStart = getMondayOfWeek(todayDateStr());
let showImport = false;
let importDraftText = "";

// UI-only transient state for First-run Setup Wizard (Spec 2.1)
let setupStep = 1; // 1..4
let setupTimetableText = "";
let setupCopyStatus = "";
let setupSemesterStart = todayDateStr();
let setupLastTeachingDay = "";
let setupTargetDraft = "75";
let setupError = "";
let setupPendingBackup = null;
let setupBackupError = "";

// UI-only transient state for Today
const splitExpandedKeys = new Set();
const openNoteKeys = new Set();
let justStampedIds = new Set();
let snackbarState = null;
let snackbarTimer = null;
let showMarkHolidayForm = false;
let todayHolidayLabelDraft = "";
let showWorkingDayPicker = false;
let workingDayFollowDraft = "MON";
const weekdayWorkingUndo = new Map();

// UI-only transient state for Today > Change this class (substitution)
let editingSubKey = null;
let subDraftSubject = "";
let subDraftType = "class";
let subDraftUnits = "1";
let subFormError = "";
let subCloseTimer = null;

// UI-only transient state for Stats > Projection & Subject Detail
let projScope = "OVERALL";
let projMode = "until-date"; // "until-date" | "manual-n"
let projDateDraft = null;
let projManualNDraft = "10";
let detailSubject = null;
let detailFilter = "ALL";

// UI-only transient state for Settings
let settingsTargetDraft = null;
let settingsTargetError = "";
let settingsStatusMsg = "";
let pendingBackup = null;
let backupImportError = "";
let backupStatusMsg = "";
let showResetConfirm = false;
let reminderDismissedSession = false;

// UI-only transient state for Timetable > Working Saturday/Sunday & Extra holidays
let showWorkingDaysSection = false;
let showHolidaysSection = false;
let holidayFormFrom = "";
let holidayFormTo = "";
let holidayFormLabel = "";
let holidayFormError = "";
let wdDraftDate = "";
let wdDraftMode = "follow";
let wdDraftFollow = "MON";
let wdDraftSlots = [];
let wdSlotStart = "09:00";
let wdSlotEnd = "10:00";
let wdSlotType = "class";
let wdSlotSubject = "";
let wdSlotUnits = "1";
let wdFormError = "";

// UI-only transient state for Timetable Editor & Save Dialog
let showEditor = false;
let editorDraftSlots = [];
let editorDirty = false;
let editorDayFilter = "ALL";
let editorFormMode = null; // null | "add" | "edit"
let editorEditingSlotId = null;
let editorSlotDay = "MON";
let editorSlotStart = "09:00";
let editorSlotEnd = "10:00";
let editorSlotType = "class";
let editorSlotSubject = "";
let editorSlotUnits = "1";
let editorFormError = "";
let editorSaveDialog = null;

const screenEl = document.getElementById("screen");
const tabBarEl = document.getElementById("tab-bar");
const tabButtons = Array.from(document.querySelectorAll(".tab-btn"));

const systemDarkQuery = window.matchMedia
  ? window.matchMedia("(prefers-color-scheme: dark)")
  : null;

function normalizeThemeChoice(val) {
  return val === "light" || val === "dark" || val === "auto" ? val : "auto";
}

function getThemeChoice() {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "auto") {
      return stored;
    }
  } catch {}
  return normalizeThemeChoice(state.theme);
}

function applyTheme(choice) {
  const valid = normalizeThemeChoice(choice);
  const resolved =
    valid === "auto"
      ? systemDarkQuery && systemDarkQuery.matches
        ? "dark"
        : "light"
      : valid;

  document.documentElement.setAttribute("data-theme", resolved);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", resolved === "dark" ? "#0F1A1D" : "#0F8B8D");
  }
}

function setThemeChoice(choice) {
  const valid = normalizeThemeChoice(choice);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, valid);
  } catch {}
  state.theme = valid;
  save(state);
  applyTheme(valid);
}

function syncThemeFromState() {
  const valid = normalizeThemeChoice(state.theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, valid);
  } catch {}
  applyTheme(valid);
}

if (systemDarkQuery) {
  const onSystemThemeChange = () => {
    if (getThemeChoice() === "auto") {
      applyTheme("auto");
    }
  };
  if (systemDarkQuery.addEventListener) {
    systemDarkQuery.addEventListener("change", onSystemThemeChange);
  } else if (systemDarkQuery.addListener) {
    systemDarkQuery.addListener(onSystemThemeChange);
  }
}

function animateScreenTransition() {
  if (!screenEl) return;
  screenEl.classList.remove("is-entering", "is-detail-entering");
  void screenEl.offsetWidth;
  screenEl.classList.add("is-entering");
}

function animateDetailTransition() {
  if (!screenEl) return;
  screenEl.classList.remove("is-entering", "is-detail-entering");
  void screenEl.offsetWidth;
  screenEl.classList.add("is-detail-entering");
}

function buildThemeSubjectMap(rawColorMap) {
  const mapped = new Map();
  let idx = 0;
  for (const subject of rawColorMap.keys()) {
    mapped.set(subject, SUBJECT_COLOR_VARS[idx % SUBJECT_COLOR_VARS.length]);
    idx++;
  }
  return mapped;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getTargetPct() {
  return Number(state.target ?? state.settings?.targetPct ?? 75);
}

function resetTransientUiState() {
  splitExpandedKeys.clear();
  openNoteKeys.clear();
  justStampedIds = new Set();
  clearSnackbar();
  clearSubstitutionDraft();
  showMarkHolidayForm = false;
  todayHolidayLabelDraft = "";
  showWorkingDayPicker = false;
  workingDayFollowDraft = "MON";
  weekdayWorkingUndo.clear();
  showWorkingDaysSection = false;
  showHolidaysSection = false;
  showImport = false;
  importDraftText = "";
  showEditor = false;
  editorSaveDialog = null;
  closeEditorSlotForm();
  pendingBackup = null;
  backupImportError = "";
  backupStatusMsg = "";
  showResetConfirm = false;
  settingsTargetDraft = null;
  settingsTargetError = "";
  settingsStatusMsg = "";
  projDateDraft = null;
  projScope = "OVERALL";
  detailSubject = null;
  detailFilter = "ALL";
}

function ensureHolidaysArray() {
  if (!Array.isArray(state.holidays)) {
    state.holidays = Array.isArray(state.extraHolidays)
      ? state.extraHolidays.slice()
      : [];
  }
  return state.holidays;
}

function ensureWorkingDaysMap() {
  if (
    !state.workingDays ||
    typeof state.workingDays !== "object" ||
    Array.isArray(state.workingDays)
  ) {
    state.workingDays = {};
  }
  return state.workingDays;
}

function ensureSubstitutionsMap() {
  if (
    !state.substitutions ||
    typeof state.substitutions !== "object" ||
    Array.isArray(state.substitutions)
  ) {
    state.substitutions = {};
  }
  return state.substitutions;
}

function clearSubstitutionDraft() {
  if (subCloseTimer) {
    clearTimeout(subCloseTimer);
    subCloseTimer = null;
  }
  editingSubKey = null;
  subDraftSubject = "";
  subDraftType = "class";
  subDraftUnits = "1";
  subFormError = "";
}

function closeEditorSlotForm() {
  editorFormMode = null;
  editorEditingSlotId = null;
  editorFormError = "";
}

function openTimetableEditor() {
  const latest = getLatestTimetableVersion(state);
  editorDraftSlots = latest
    ? sortTimetableSlots(latest.slots).map((s) => ({ ...s }))
    : [];
  editorDirty = false;
  editorDayFilter = "ALL";
  closeEditorSlotForm();
  editorSaveDialog = null;
  showImport = false;
  showEditor = true;
}

function openTimetableSaveDialog(slots, source) {
  const cleanSlots = sortTimetableSlots(slots).map((s) => ({ ...s }));
  const impact = analyzeTimetableRewrite(state, cleanSlots);
  editorSaveDialog = {
    source,
    slots: cleanSlots,
    scope: "from-today",
    impact
  };
}

function confirmHolidayOverExistingMarks(from, to) {
  const markedDates = getMarkedDatesInRange(state, from, to);
  if (markedDates.length === 0) return true;

  const msg =
    markedDates.length === 1
      ? `Attendance is already marked on ${markedDates[0]}. Mark it as a holiday anyway? Existing marks will be kept but ignored while it is a holiday.`
      : `Attendance is already marked on ${markedDates.length} days (${markedDates[0]} to ${
          markedDates[markedDates.length - 1]
        }). Add this holiday anyway? Existing marks will be kept but ignored while these dates are holidays.`;

  return window.confirm(msg);
}

function addExtraHolidayWithConfirm(from, to, label) {
  if (!confirmHolidayOverExistingMarks(from, to)) {
    return false;
  }
  const holidays = ensureHolidaysArray();
  holidays.push({
    from,
    to: to || from,
    label: String(label || "").trim()
  });
  save(state);
  return true;
}

function formatDateReadable(dateStr) {
  if (!dateStr) return "Not set";
  const h = formatTodayHeader(dateStr);
  return h.dateLabel || dateStr;
}

function formatHolidayRangeText(holiday) {
  const from = holiday.from;
  const to = holiday.to || holiday.from;
  if (from === to) {
    return formatDateReadable(from);
  }
  return `${formatDateReadable(from)} – ${formatDateReadable(to)}`;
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

function exportBackupFile() {
  const today = todayDateStr();
  const payload = createBackupObject({
    ...state,
    theme: getThemeChoice(),
    lastExportDate: today
  });
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const filename = `attendance-backup-${today}.json`;

  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  state.lastExportDate = today;
  save(state);
  reminderDismissedSession = true;
  backupStatusMsg = `Backup downloaded (${filename}).`;
}

function getBackupReminderInfo() {
  if (!state.setupDone || reminderDismissedSession) return null;

  const today = todayDateStr();
  const baseline =
    state.lastExportDate || state.createdDate || state.semesterStart || "";
  if (!baseline || !parseDateLocal(baseline)) return null;

  const days = daysBetween(baseline, today);
  if (days < 14) return null;

  const text = state.lastExportDate
    ? `It has been ${days} days since your last backup. Export a copy to keep your attendance safe.`
    : `You have not exported a backup yet (${days} days since setup). Export a copy to keep your data safe.`;

  return { days, text };
}

function renderBackupReminderBannerHtml() {
  const info = getBackupReminderInfo();
  if (!info) return "";

  return `
    <section class="card reminder-card" role="region" aria-label="Backup reminder">
      <div class="reminder-body">
        <p class="reminder-title">Time for a quick backup</p>
        <p class="reminder-text">${escapeHtml(info.text)}</p>
      </div>
      <div class="btn-row" style="margin-top: 10px;">
        <button id="reminder-export-btn" type="button" class="pill-btn pill-btn--accent btn-sm">
          Export backup
        </button>
        <button id="reminder-later-btn" type="button" class="pill-btn btn-sm">
          Remind later
        </button>
      </div>
    </section>
  `;
}

function wireBackupReminderBanner() {
  const exportBtn = document.getElementById("reminder-export-btn");
  if (exportBtn) {
    exportBtn.addEventListener("click", () => {
      exportBackupFile();
      renderScreen();
    });
  }

  const laterBtn = document.getElementById("reminder-later-btn");
  if (laterBtn) {
    laterBtn.addEventListener("click", () => {
      reminderDismissedSession = true;
      renderScreen();
    });
  }
}

function renderBackupSummaryBoxHtml(summary, confirmBtnId, cancelBtnId) {
  const recordsRange =
    summary.earliestRecordDate && summary.latestRecordDate
      ? summary.earliestRecordDate === summary.latestRecordDate
        ? formatDateReadable(summary.earliestRecordDate)
        : `${formatDateReadable(summary.earliestRecordDate)} – ${formatDateReadable(
            summary.latestRecordDate
          )}`
      : "None";

  return `
    <div class="backup-summary-box">
      <p class="backup-summary-heading">Backup summary</p>
      <dl class="backup-summary-grid num">
        <dt>Exported</dt>
        <dd>${escapeHtml(summary.exportedAt ? formatDateReadable(summary.exportedAt) : "Unknown")}</dd>
        <dt>Records</dt>
        <dd>${summary.recordCount} class entries (${summary.markedUnitCount} units)</dd>
        <dt>Record dates</dt>
        <dd>${escapeHtml(recordsRange)}</dd>
        <dt>Timetable</dt>
        <dd>${summary.slotCount} slots (${summary.versionCount} version${
          summary.versionCount === 1 ? "" : "s"
        })</dd>
        <dt>Semester start</dt>
        <dd>${escapeHtml(summary.semesterStart ? formatDateReadable(summary.semesterStart) : "Not set")}</dd>
        <dt>Target</dt>
        <dd>${summary.target}%</dd>
        <dt>Overrides</dt>
        <dd>${summary.holidayCount} holidays · ${summary.workingDayCount} working days · ${
          summary.substitutionCount
        } changes</dd>
      </dl>
      <p class="backup-replace-note">
        Restoring this backup will replace all current data on this device.
      </p>
      <div class="btn-row">
        <button id="${confirmBtnId}" type="button" class="pill-btn pill-btn--accent btn-sm">
          Confirm &amp; replace data
        </button>
        <button id="${cancelBtnId}" type="button" class="pill-btn btn-sm">
          Cancel
        </button>
      </div>
    </div>
  `;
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

function renderSubstitutionEditor(slot, subjectChoices) {
  const cleanDraft = subDraftSubject.trim();
  const chipsHtml =
    subjectChoices.length > 0
      ? `
        <div class="sub-chip-row" role="group" aria-label="Existing subjects">
          ${subjectChoices
            .map((subj) => {
              const pressed = subj === cleanDraft;
              return `
                <button
                  type="button"
                  class="sub-chip-btn"
                  data-subject="${escapeHtml(subj)}"
                  aria-pressed="${pressed ? "true" : "false"}"
                >${escapeHtml(subj)}</button>
              `;
            })
            .join("")}
        </div>
      `
      : "";

  return `
    <div class="sub-editor">
      <p class="field-label" style="margin-bottom: 6px;">
        Change ${escapeHtml(slot.start)}–${escapeHtml(slot.end)} for this date only
      </p>
      ${chipsHtml}
      <div class="field-group">
        <label class="field-label" for="sub-subject-input">Subject</label>
        <input
          id="sub-subject-input"
          type="text"
          class="text-input"
          value="${escapeHtml(subDraftSubject)}"
          placeholder="Pick above or type a subject"
        >
      </div>
      <div class="form-grid-2 field-group">
        <div>
          <label class="field-label" for="sub-type-select">Type</label>
          <select id="sub-type-select" class="select-input">
            <option value="class" ${subDraftType === "class" ? "selected" : ""}>Class</option>
            <option value="lab" ${subDraftType === "lab" ? "selected" : ""}>Lab</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="sub-units-input">Units</label>
          <input
            id="sub-units-input"
            type="number"
            min="1"
            max="6"
            class="text-input num"
            value="${escapeHtml(subDraftUnits)}"
          >
        </div>
      </div>
      ${subFormError ? `<p class="form-error">${escapeHtml(subFormError)}</p>` : ""}
      <div class="btn-row">
        <button
          id="save-sub-btn"
          type="button"
          class="pill-btn pill-btn--accent btn-sm"
          data-slot-id="${escapeHtml(slot.id)}"
        >Save change</button>
        <button id="cancel-sub-btn" type="button" class="pill-btn btn-sm">Cancel</button>
      </div>
    </div>
  `;
}

function renderSetupWizard() {
  const stepLabels = ["Timetable", "Start date", "Last day", "Target"];
  const progressHtml = `
    <ol class="wizard-steps" aria-label="Setup steps">
      ${stepLabels
        .map((label, idx) => {
          const num = idx + 1;
          const stateClass =
            num === setupStep
              ? "is-current"
              : num < setupStep
              ? "is-done"
              : "";
          return `
            <li class="wizard-step ${stateClass}">
              <span class="wizard-step-dot num">${num < setupStep ? "✓" : num}</span>
              <span class="wizard-step-label">${escapeHtml(label)}</span>
            </li>
          `;
        })
        .join("")}
    </ol>
  `;

  let stepCardHtml = "";

  if (setupStep === 1) {
    stepCardHtml = `
      <section class="card">
        <h2 class="card-title">1. Paste your timetable</h2>
        <p class="muted" style="font-size: 14px; margin-bottom: 12px;">
          Copy the AI prompt for any image or PDF, or load a sample timetable to try the app right away.
        </p>
        <div class="btn-row" style="margin-bottom: 10px;">
          <button id="setup-copy-prompt-btn" type="button" class="pill-btn btn-sm">
            Copy AI prompt
          </button>
          <button id="setup-sample-btn" type="button" class="pill-btn btn-sm">
            Load sample timetable
          </button>
        </div>
        ${
          setupCopyStatus
            ? `<p class="muted" style="font-size: 13px; margin-bottom: 8px;">${escapeHtml(
                setupCopyStatus
              )}</p>`
            : ""
        }
        <div class="field-group">
          <label class="field-label" for="setup-tt-input">Format X timetable</label>
          <textarea
            id="setup-tt-input"
            rows="7"
            class="code-textarea"
            placeholder="TIMETABLE_V1&#10;MON | 09:00-10:00 | DSA | class | 1"
          >${escapeHtml(setupTimetableText)}</textarea>
        </div>
        <div id="setup-tt-feedback"></div>
        <div class="wizard-actions">
          <button
            id="setup-next-1-btn"
            type="button"
            class="pill-btn pill-btn--accent"
            style="width: 100%;"
            disabled
          >Next: Semester start date</button>
        </div>
      </section>

      <section class="card">
        <h2 class="card-title">Already have a backup?</h2>
        <p class="muted" style="font-size: 14px; margin-bottom: 12px;">
          Restore a saved JSON backup file instead of starting from scratch.
        </p>
        <label class="pill-btn btn-sm file-pill-label" for="setup-backup-input">
          Choose backup file
        </label>
        <input
          id="setup-backup-input"
          type="file"
          accept=".json,application/json"
          class="visually-hidden-file"
        >
        ${
          setupBackupError
            ? `<p class="form-error" style="margin-top: 10px;">${escapeHtml(setupBackupError)}</p>`
            : ""
        }
        ${
          setupPendingBackup
            ? renderBackupSummaryBoxHtml(
                setupPendingBackup.summary,
                "setup-confirm-restore-btn",
                "setup-cancel-restore-btn"
              )
            : ""
        }
      </section>
    `;
  } else if (setupStep === 2) {
    stepCardHtml = `
      <section class="card">
        <h2 class="card-title">2. Semester start date</h2>
        <p class="muted" style="font-size: 14px; margin-bottom: 12px;">
          Stats and auto-present only count classes from this date onward.
        </p>
        <div class="field-group">
          <label class="field-label" for="setup-sem-start">Start date</label>
          <input
            id="setup-sem-start"
            type="date"
            class="text-input num"
            value="${escapeHtml(setupSemesterStart)}"
          >
        </div>
        ${setupError ? `<p class="form-error">${escapeHtml(setupError)}</p>` : ""}
        <div class="wizard-actions-split">
          <button id="setup-back-2-btn" type="button" class="pill-btn">Back</button>
          <button id="setup-next-2-btn" type="button" class="pill-btn pill-btn--accent">
            Next: Last day
          </button>
        </div>
      </section>
    `;
  } else if (setupStep === 3) {
    stepCardHtml = `
      <section class="card">
        <h2 class="card-title">3. Last teaching day (optional)</h2>
        <p class="muted" style="font-size: 14px; margin-bottom: 12px;">
          Used for semester-end projections. You can skip this now and add it later in Stats or Settings.
        </p>
        <div class="field-group">
          <label class="field-label" for="setup-last-day">Last teaching day</label>
          <input
            id="setup-last-day"
            type="date"
            class="text-input num"
            value="${escapeHtml(setupLastTeachingDay)}"
          >
        </div>
        ${setupError ? `<p class="form-error">${escapeHtml(setupError)}</p>` : ""}
        <div class="wizard-actions-split">
          <button id="setup-back-3-btn" type="button" class="pill-btn">Back</button>
          <button id="setup-next-3-btn" type="button" class="pill-btn pill-btn--accent">
            ${setupLastTeachingDay ? "Next: Target %" : "Skip for now"}
          </button>
        </div>
      </section>
    `;
  } else {
    const parsedPreview = parseTimetable(setupTimetableText);
    stepCardHtml = `
      <section class="card">
        <h2 class="card-title">4. Target attendance percentage</h2>
        <p class="muted" style="font-size: 14px; margin-bottom: 12px;">
          Set the minimum percentage you want to maintain (usually 75%).
        </p>
        <div class="field-group">
          <label class="field-label" for="setup-target-input">Target percentage (%)</label>
          <input
            id="setup-target-input"
            type="number"
            min="1"
            max="100"
            step="1"
            class="text-input num"
            value="${escapeHtml(setupTargetDraft)}"
          >
        </div>
        <div class="setup-summary-box num">
          <p><strong>Timetable:</strong> ${parsedPreview.slots.length} slots</p>
          <p><strong>Semester start:</strong> ${escapeHtml(
            formatDateReadable(setupSemesterStart)
          )}</p>
          <p><strong>Last teaching day:</strong> ${escapeHtml(
            setupLastTeachingDay ? formatDateReadable(setupLastTeachingDay) : "Not set"
          )}</p>
        </div>
        ${setupError ? `<p class="form-error">${escapeHtml(setupError)}</p>` : ""}
        <div class="wizard-actions-split">
          <button id="setup-back-4-btn" type="button" class="pill-btn">Back</button>
          <button id="setup-finish-btn" type="button" class="pill-btn pill-btn--accent">
            Done &amp; open Today
          </button>
        </div>
      </section>
    `;
  }

  screenEl.innerHTML = `
    <header class="screen-header">
      <p class="eyebrow">Welcome</p>
      <h1 class="screen-title">Set up your semester</h1>
    </header>
    ${progressHtml}
    ${stepCardHtml}
  `;

  if (setupStep === 1) {
    const textarea = document.getElementById("setup-tt-input");
    const feedbackEl = document.getElementById("setup-tt-feedback");
    const nextBtn = document.getElementById("setup-next-1-btn");

    let latestParsed = parseTimetable(textarea.value);
    renderImportResults(feedbackEl, nextBtn, latestParsed);

    textarea.addEventListener("input", () => {
      setupTimetableText = textarea.value;
      latestParsed = parseTimetable(setupTimetableText);
      renderImportResults(feedbackEl, nextBtn, latestParsed);
    });

    document.getElementById("setup-copy-prompt-btn").addEventListener("click", async () => {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(AI_PROMPT);
        } else {
          copyTextFallback(AI_PROMPT);
        }
        setupCopyStatus = "AI prompt copied. Paste it into any AI with your timetable.";
      } catch {
        copyTextFallback(AI_PROMPT);
        setupCopyStatus = "AI prompt copied.";
      }
      renderScreen();
    });

    document.getElementById("setup-sample-btn").addEventListener("click", () => {
      setupTimetableText = SAMPLE_TIMETABLE_TEXT;
      setupCopyStatus = "Loaded sample 5-day college timetable.";
      renderScreen();
    });

    nextBtn.addEventListener("click", () => {
      if (latestParsed.errors.length > 0 || latestParsed.slots.length === 0) return;
      setupError = "";
      setupStep = 2;
      animateScreenTransition();
      renderScreen();
    });

    const backupFileInput = document.getElementById("setup-backup-input");
    backupFileInput.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const result = parseBackupJson(text);
        if (!result.valid) {
          setupPendingBackup = null;
          setupBackupError = result.error;
        } else {
          setupPendingBackup = result;
          setupBackupError = "";
        }
      } catch {
        setupPendingBackup = null;
        setupBackupError = "Could not read the selected file.";
      }
      renderScreen();
    });

    const confirmRestoreBtn = document.getElementById("setup-confirm-restore-btn");
    if (confirmRestoreBtn && setupPendingBackup) {
      confirmRestoreBtn.addEventListener("click", () => {
        state = restoreBackupState(setupPendingBackup.state);
        syncThemeFromState();
        setupPendingBackup = null;
        setupBackupError = "";
        resetTransientUiState();
        activeTab = "today";
        selectedDate = todayDateStr();
        timetableWeekStart = getMondayOfWeek(selectedDate);
        animateScreenTransition();
        renderScreen();
      });
    }

    const cancelRestoreBtn = document.getElementById("setup-cancel-restore-btn");
    if (cancelRestoreBtn) {
      cancelRestoreBtn.addEventListener("click", () => {
        setupPendingBackup = null;
        setupBackupError = "";
        renderScreen();
      });
    }
    return;
  }

  if (setupStep === 2) {
    const startInput = document.getElementById("setup-sem-start");
    startInput.addEventListener("change", (e) => {
      setupSemesterStart = e.target.value;
      setupError = "";
    });

    document.getElementById("setup-back-2-btn").addEventListener("click", () => {
      setupError = "";
      setupStep = 1;
      animateScreenTransition();
      renderScreen();
    });

    document.getElementById("setup-next-2-btn").addEventListener("click", () => {
      if (!setupSemesterStart || !parseDateLocal(setupSemesterStart)) {
        setupError = "Please pick a valid semester start date.";
        renderScreen();
        return;
      }
      setupError = "";
      setupStep = 3;
      animateScreenTransition();
      renderScreen();
    });
    return;
  }

  if (setupStep === 3) {
    const lastInput = document.getElementById("setup-last-day");
    lastInput.addEventListener("change", (e) => {
      setupLastTeachingDay = e.target.value;
      setupError = "";
      const nextBtn = document.getElementById("setup-next-3-btn");
      if (nextBtn) {
        nextBtn.textContent = setupLastTeachingDay ? "Next: Target %" : "Skip for now";
      }
    });

    document.getElementById("setup-back-3-btn").addEventListener("click", () => {
      setupError = "";
      setupStep = 2;
      animateScreenTransition();
      renderScreen();
    });

    document.getElementById("setup-next-3-btn").addEventListener("click", () => {
      if (setupLastTeachingDay) {
        if (!parseDateLocal(setupLastTeachingDay)) {
          setupError = "Please pick a valid date or leave it blank.";
          renderScreen();
          return;
        }
        if (setupLastTeachingDay < setupSemesterStart) {
          setupError = "Last teaching day cannot be earlier than semester start.";
          renderScreen();
          return;
        }
      }
      setupError = "";
      setupStep = 4;
      animateScreenTransition();
      renderScreen();
    });
    return;
  }

  const targetInput = document.getElementById("setup-target-input");
  targetInput.addEventListener("input", (e) => {
    setupTargetDraft = e.target.value;
    setupError = "";
  });

  document.getElementById("setup-back-4-btn").addEventListener("click", () => {
    setupError = "";
    setupStep = 3;
    animateScreenTransition();
    renderScreen();
  });

  document.getElementById("setup-finish-btn").addEventListener("click", () => {
    const trimmed = String(setupTargetDraft || "").trim();
    if (!/^\d+$/.test(trimmed)) {
      setupError = "Target percentage must be a whole number between 1 and 100.";
      renderScreen();
      return;
    }
    const targetVal = Number(trimmed);
    if (targetVal < 1 || targetVal > 100) {
      setupError = "Target percentage must be between 1 and 100.";
      renderScreen();
      return;
    }

    const parsed = parseTimetable(setupTimetableText);
    if (parsed.errors.length > 0 || parsed.slots.length === 0) {
      setupError = "Please go back to Step 1 and fix your timetable.";
      renderScreen();
      return;
    }

    const effectiveFrom = setupSemesterStart || todayDateStr();
    state = {
      ...state,
      theme: getThemeChoice(),
      setupDone: true,
      createdDate: state.createdDate || todayDateStr(),
      semesterStart: setupSemesterStart,
      lastTeachingDay: setupLastTeachingDay,
      target: targetVal,
      timetableVersions: [
        {
          effectiveFrom,
          slots: sortTimetableSlots(parsed.slots)
        }
      ]
    };
    save(state);

    setupStep = 1;
    setupError = "";
    setupCopyStatus = "";
    activeTab = "today";
    selectedDate = todayDateStr();
    timetableWeekStart = getMondayOfWeek(selectedDate);
    animateScreenTransition();
    renderScreen();
  });
}

function renderTodayTab() {
  const today = todayDateStr();
  const header = formatTodayHeader(selectedDate);
  const schedule = getScheduleForDate(state, selectedDate);
  const colorMap = buildThemeSubjectMap(getSubjectColorMap(state));
  const subjectChoices = getSubjectGroups(state).map((g) => g.subject);
  const dayCode = schedule.dayCode || getDayCode(selectedDate);
  const isWeekend = dayCode === "SAT" || dayCode === "SUN";
  const isMarkedWorking =
    Boolean(schedule.isWorkingDay) || weekdayWorkingUndo.has(selectedDate);

  const workingBadgeHtml = schedule.isWorkingDay
    ? `
      <div class="today-actions-row">
        <span class="working-day-pill">
          Working ${escapeHtml(header.weekday)} · ${escapeHtml(schedule.label)}
        </span>
      </div>
    `
    : "";

  let dayActionLinkHtml = "";
  if (schedule.status !== "holiday") {
    if (isMarkedWorking) {
      dayActionLinkHtml = `
        <div class="today-actions-row">
          <button id="back-to-holiday-btn" type="button" class="text-link-btn">
            Back to holiday
          </button>
        </div>
      `;
    } else {
      dayActionLinkHtml = `
        <div class="today-actions-row" id="mark-holiday-trigger-row" ${
          showMarkHolidayForm ? "hidden" : ""
        }>
          <button id="open-mark-holiday-btn" type="button" class="text-link-btn">
            Mark this day as holiday
          </button>
        </div>
      `;
    }
  }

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
      ${workingBadgeHtml}
      ${dayActionLinkHtml}
    </header>
  `;

  const inlineHolidayFormHtml =
    schedule.status !== "holiday" && !isMarkedWorking
      ? `
        <div
          id="today-holiday-collapsible"
          class="collapsible ${showMarkHolidayForm ? "is-open" : ""}"
        >
          <div class="collapsible-inner">
            <section class="card">
              <h2 class="card-title">Mark ${escapeHtml(header.dateLabel)} as holiday</h2>
              <div class="field-group">
                <label class="field-label" for="today-holiday-label">Label (optional)</label>
                <input
                  id="today-holiday-label"
                  type="text"
                  class="text-input"
                  value="${escapeHtml(todayHolidayLabelDraft)}"
                  placeholder="e.g. Diwali, Rain holiday"
                >
              </div>
              <div class="btn-row">
                <button id="confirm-today-holiday-btn" type="button" class="pill-btn pill-btn--accent">
                  Mark holiday
                </button>
                <button id="cancel-today-holiday-btn" type="button" class="pill-btn">
                  Cancel
                </button>
              </div>
            </section>
          </div>
        </div>
      `
      : "";

  let bodyHtml = "";

  if (schedule.status === "holiday") {
    const weekendPickerHtml = isWeekend
      ? `
        <div
          id="today-working-collapsible"
          class="collapsible ${showWorkingDayPicker ? "is-open" : ""}"
        >
          <div class="collapsible-inner">
            <div class="today-working-picker">
              <div class="field-group">
                <label class="field-label" for="today-working-follow-select">
                  Follow which weekday's timetable?
                </label>
                <select id="today-working-follow-select" class="select-input">
                  ${WEEKDAY_OPTIONS.map(
                    (w) => `
                    <option value="${w.code}" ${
                      workingDayFollowDraft === w.code ? "selected" : ""
                    }>${w.name}</option>
                  `
                  ).join("")}
                </select>
              </div>
              <div class="btn-row">
                <button
                  id="today-confirm-working-btn"
                  type="button"
                  class="pill-btn pill-btn--accent btn-sm"
                >Confirm working day</button>
                <button id="today-cancel-working-btn" type="button" class="pill-btn btn-sm">
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      `
      : "";

    if (schedule.holidayReason === "extra") {
      const rangeNote =
        schedule.holidayRange && schedule.holidayRange.to > schedule.holidayRange.from
          ? ` (${formatDateReadable(schedule.holidayRange.from)} – ${formatDateReadable(
              schedule.holidayRange.to
            )})`
          : "";

      const primaryActionHtml = isWeekend
        ? `
          <button
            id="today-open-working-picker-btn"
            type="button"
            class="pill-btn pill-btn--accent btn-sm"
            ${showWorkingDayPicker ? "hidden" : ""}
          >Mark as working day</button>
        `
        : `
          <button
            id="today-mark-working-btn"
            type="button"
            class="pill-btn pill-btn--accent btn-sm"
          >Mark as working day</button>
        `;

      bodyHtml = `
        <section class="card">
          <h2 class="card-title">${escapeHtml(schedule.label || "Holiday")}</h2>
          <p class="muted">Extra holiday${escapeHtml(rangeNote)} — enjoy your day off.</p>
          <div class="btn-row" style="margin-top: 12px;">
            ${primaryActionHtml}
            <button id="manage-holidays-btn" type="button" class="text-link-btn">
              Manage in Settings
            </button>
          </div>
          ${weekendPickerHtml}
        </section>
      `;
    } else {
      bodyHtml = `
        <section class="card">
          <h2 class="card-title">Weekend</h2>
          <p class="muted">No classes scheduled.</p>
          <div class="btn-row" style="margin-top: 12px;">
            <button
              id="today-open-working-picker-btn"
              type="button"
              class="pill-btn pill-btn--accent btn-sm"
              ${showWorkingDayPicker ? "hidden" : ""}
            >Mark as working day</button>
          </div>
          ${weekendPickerHtml}
        </section>
      `;
    }
  } else if (schedule.status === "no-timetable") {
    if (schedule.label === "before-start") {
      bodyHtml = `
        <section class="card">
          <p class="muted">Your timetable starts after this date.</p>
        </section>
      `;
    } else {
      bodyHtml = `
        <section class="card">
          <p class="muted" style="margin-bottom: 12px;">No timetable yet — add one to start stamping attendance.</p>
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
        const key = recordKey(selectedDate, slot.id);
        const isEditingSub = editingSubKey === key;
        const subCollapsibleHtml = `
          <div class="collapsible ${isEditingSub ? "is-open" : ""}" data-sub-collapsible="${escapeHtml(key)}">
            <div class="collapsible-inner">
              ${isEditingSub ? renderSubstitutionEditor(slot, subjectChoices) : ""}
            </div>
          </div>
        `;

        if (slot.free) {
          return `
            <section class="card class-card--free">
              <div class="free-card-row">
                <div class="class-meta">
                  <span class="num">${escapeHtml(slot.start)}–${escapeHtml(slot.end)}</span>
                  <span>Free period</span>
                </div>
                <button
                  type="button"
                  class="text-link-btn change-class-btn"
                  data-sub-key="${escapeHtml(key)}"
                  data-slot-id="${escapeHtml(slot.id)}"
                >Change this class</button>
              </div>
              ${subCollapsibleHtml}
            </section>
          `;
        }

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

        const stripeVar = colorMap.get(slot.subject) || "var(--accent)";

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

        const noteInputHtml = showNoteField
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
          : "";

        const addNoteLinkHtml = !showNoteField
          ? `
            <button
              type="button"
              class="note-toggle-btn"
              data-open-note-key="${escapeHtml(key)}"
            >+ Add note</button>
          `
          : "";

        const revertBtnHtml = slot.substituted
          ? `
            <button
              type="button"
              class="pill-btn btn-sm revert-sub-btn"
              data-sub-key="${escapeHtml(key)}"
            >Revert</button>
          `
          : "";

        return `
          <section
            class="card class-card"
            style="--stripe-color: ${stripeVar};"
          >
            <div class="class-top">
              <div class="class-meta">
                <span class="num">${escapeHtml(slot.start)}–${escapeHtml(slot.end)}</span>
                <span class="type-badge">${escapeHtml(slot.type)}</span>
                <span class="num">${slot.units} unit${slot.units === 1 ? "" : "s"}</span>
                ${slot.substituted ? `<span class="changed-badge">Changed</span>` : ""}
              </div>
              ${splitToggleHtml}
            </div>
            <h2 class="class-subject">${escapeHtml(slot.subject)}</h2>
            ${
              slot.substituted
                ? `<p class="sub-origin-note">Originally: ${escapeHtml(slot.originalSubject)}</p>`
                : ""
            }
            ${stampsHtml}
            ${
              uniformAuto && !isSplit
                ? `<p class="auto-hint">Present (auto) — tap any stamp to override</p>`
                : ""
            }
            ${noteInputHtml}
            <div class="class-card-footer">
              ${addNoteLinkHtml}
              <button
                type="button"
                class="text-link-btn change-class-btn"
                data-sub-key="${escapeHtml(key)}"
                data-slot-id="${escapeHtml(slot.id)}"
              >Change this class</button>
              ${revertBtnHtml}
            </div>
            ${subCollapsibleHtml}
          </section>
        `;
      })
      .join("");

    bodyHtml = wholeDayHtml + cardsHtml;
  }

  screenEl.innerHTML =
    renderBackupReminderBannerHtml() + headerHtml + inlineHolidayFormHtml + bodyHtml;
  justStampedIds = new Set();
  wireBackupReminderBanner();

  // Wire header date controls
  document.getElementById("prev-day-btn").addEventListener("click", () => {
    clearSnackbar();
    clearSubstitutionDraft();
    showMarkHolidayForm = false;
    todayHolidayLabelDraft = "";
    showWorkingDayPicker = false;
    selectedDate = addDays(selectedDate, -1);
    renderScreen();
  });

  document.getElementById("next-day-btn").addEventListener("click", () => {
    clearSnackbar();
    clearSubstitutionDraft();
    showMarkHolidayForm = false;
    todayHolidayLabelDraft = "";
    showWorkingDayPicker = false;
    selectedDate = addDays(selectedDate, 1);
    renderScreen();
  });

  document.getElementById("today-date-picker").addEventListener("change", (e) => {
    if (!e.target.value) return;
    clearSnackbar();
    clearSubstitutionDraft();
    showMarkHolidayForm = false;
    todayHolidayLabelDraft = "";
    showWorkingDayPicker = false;
    selectedDate = e.target.value;
    renderScreen();
  });

  const jumpTodayBtn = document.getElementById("jump-today-btn");
  if (jumpTodayBtn) {
    jumpTodayBtn.addEventListener("click", () => {
      clearSnackbar();
      clearSubstitutionDraft();
      showMarkHolidayForm = false;
      todayHolidayLabelDraft = "";
      showWorkingDayPicker = false;
      selectedDate = todayDateStr();
      renderScreen();
    });
  }

  // Wire "Back to holiday" undo link
  const backToHolidayBtn = document.getElementById("back-to-holiday-btn");
  if (backToHolidayBtn) {
    backToHolidayBtn.addEventListener("click", () => {
      clearSnackbar();
      clearSubstitutionDraft();
      showMarkHolidayForm = false;
      showWorkingDayPicker = false;

      if (isWeekend) {
        const map = ensureWorkingDaysMap();
        delete map[selectedDate];
      }
      if (weekdayWorkingUndo.has(selectedDate)) {
        const undo = weekdayWorkingUndo.get(selectedDate);
        state.holidays = restoreHolidayDate(
          ensureHolidaysArray(),
          selectedDate,
          undo?.label || ""
        );
        weekdayWorkingUndo.delete(selectedDate);
      }

      save(state);
      renderScreen();
    });
  }

  // Wire "Mark this day as holiday" flow with smooth open/close
  const openMarkHolidayBtn = document.getElementById("open-mark-holiday-btn");
  const holidayCollapsible = document.getElementById("today-holiday-collapsible");
  const holidayTriggerRow = document.getElementById("mark-holiday-trigger-row");

  if (openMarkHolidayBtn && holidayCollapsible) {
    openMarkHolidayBtn.addEventListener("click", () => {
      clearSubstitutionDraft();
      showMarkHolidayForm = true;
      todayHolidayLabelDraft = "";
      if (holidayTriggerRow) holidayTriggerRow.hidden = true;
      holidayCollapsible.classList.add("is-open");
      const input = document.getElementById("today-holiday-label");
      if (input) {
        input.value = "";
        input.focus();
      }
    });
  }

  const holidayLabelInput = document.getElementById("today-holiday-label");
  if (holidayLabelInput) {
    holidayLabelInput.addEventListener("input", (e) => {
      todayHolidayLabelDraft = e.target.value;
    });
  }

  const cancelTodayHolidayBtn = document.getElementById("cancel-today-holiday-btn");
  if (cancelTodayHolidayBtn && holidayCollapsible) {
    cancelTodayHolidayBtn.addEventListener("click", () => {
      showMarkHolidayForm = false;
      todayHolidayLabelDraft = "";
      holidayCollapsible.classList.remove("is-open");
      if (holidayTriggerRow) holidayTriggerRow.hidden = false;
    });
  }

  const confirmTodayHolidayBtn = document.getElementById("confirm-today-holiday-btn");
  if (confirmTodayHolidayBtn) {
    confirmTodayHolidayBtn.addEventListener("click", () => {
      const added = addExtraHolidayWithConfirm(
        selectedDate,
        selectedDate,
        todayHolidayLabelDraft
      );
      if (!added) return;
      clearSnackbar();
      clearSubstitutionDraft();
      showMarkHolidayForm = false;
      todayHolidayLabelDraft = "";
      weekdayWorkingUndo.delete(selectedDate);
      renderScreen();
    });
  }

  // Wire "Mark as working day" on weekday extra holiday (splits range if needed)
  const markWorkingWeekdayBtn = document.getElementById("today-mark-working-btn");
  if (markWorkingWeekdayBtn) {
    markWorkingWeekdayBtn.addEventListener("click", () => {
      clearSnackbar();
      clearSubstitutionDraft();
      const { holidays, removedLabel } = removeDateFromHolidays(
        ensureHolidaysArray(),
        selectedDate
      );
      state.holidays = holidays;
      weekdayWorkingUndo.set(selectedDate, { label: removedLabel });
      save(state);
      renderScreen();
    });
  }

  // Wire "Mark as working day" weekend picker
  const openWorkingPickerBtn = document.getElementById("today-open-working-picker-btn");
  const workingCollapsible = document.getElementById("today-working-collapsible");
  if (openWorkingPickerBtn && workingCollapsible) {
    openWorkingPickerBtn.addEventListener("click", () => {
      showWorkingDayPicker = true;
      openWorkingPickerBtn.hidden = true;
      workingCollapsible.classList.add("is-open");
    });
  }

  const workingFollowSelect = document.getElementById("today-working-follow-select");
  if (workingFollowSelect) {
    workingFollowSelect.addEventListener("change", (e) => {
      workingDayFollowDraft = e.target.value || "MON";
    });
  }

  const cancelWorkingBtn = document.getElementById("today-cancel-working-btn");
  if (cancelWorkingBtn && workingCollapsible) {
    cancelWorkingBtn.addEventListener("click", () => {
      showWorkingDayPicker = false;
      workingCollapsible.classList.remove("is-open");
      if (openWorkingPickerBtn) openWorkingPickerBtn.hidden = false;
    });
  }

  const confirmWorkingBtn = document.getElementById("today-confirm-working-btn");
  if (confirmWorkingBtn) {
    confirmWorkingBtn.addEventListener("click", () => {
      clearSnackbar();
      clearSubstitutionDraft();
      if (schedule.holidayReason === "extra") {
        const { holidays, removedLabel } = removeDateFromHolidays(
          ensureHolidaysArray(),
          selectedDate
        );
        state.holidays = holidays;
        weekdayWorkingUndo.set(selectedDate, { label: removedLabel });
      }
      const map = ensureWorkingDaysMap();
      map[selectedDate] = { follow: workingDayFollowDraft || "MON" };
      save(state);
      showWorkingDayPicker = false;
      renderScreen();
    });
  }

  const manageHolidaysBtn = document.getElementById("manage-holidays-btn");
  if (manageHolidaysBtn) {
    manageHolidaysBtn.addEventListener("click", () => {
      activeTab = "settings";
      animateScreenTransition();
      renderScreen();
    });
  }

  const goTimetableBtn = document.getElementById("go-timetable-btn");
  if (goTimetableBtn) {
    goTimetableBtn.addEventListener("click", () => {
      activeTab = "timetable";
      animateScreenTransition();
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

  // Wire whole-day note input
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

  // Wire class note inputs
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

  function closeSubstitutionSmoothly(key) {
    const wrapper = screenEl.querySelector(`[data-sub-collapsible="${CSS.escape(key)}"]`);
    if (wrapper) {
      wrapper.classList.remove("is-open");
      if (subCloseTimer) clearTimeout(subCloseTimer);
      subCloseTimer = setTimeout(() => {
        clearSubstitutionDraft();
        renderScreen();
      }, 180);
    } else {
      clearSubstitutionDraft();
      renderScreen();
    }
  }

  // Wire "Change this class" triggers
  for (const btn of screenEl.querySelectorAll(".change-class-btn")) {
    btn.addEventListener("click", () => {
      const key = btn.dataset.subKey;
      const slot = slotById.get(btn.dataset.slotId);
      if (!slot) return;

      if (editingSubKey === key) {
        closeSubstitutionSmoothly(key);
        return;
      }

      if (subCloseTimer) {
        clearTimeout(subCloseTimer);
        subCloseTimer = null;
      }

      editingSubKey = key;
      subDraftSubject = slot.free ? "" : slot.subject;
      subDraftType = slot.type === "lab" ? "lab" : "class";
      subDraftUnits = String(slot.units > 0 ? slot.units : 1);
      subFormError = "";
      renderScreen();

      const wrapper = screenEl.querySelector(`[data-sub-collapsible="${CSS.escape(key)}"]`);
      if (wrapper) {
        wrapper.classList.remove("is-open");
        void wrapper.offsetWidth;
        wrapper.classList.add("is-open");
      }

      const input = document.getElementById("sub-subject-input");
      if (input) input.focus();
    });
  }

  // Wire Revert buttons
  for (const btn of screenEl.querySelectorAll(".revert-sub-btn")) {
    btn.addEventListener("click", () => {
      const key = btn.dataset.subKey;
      const subs = ensureSubstitutionsMap();
      delete subs[key];
      if (editingSubKey === key) {
        clearSubstitutionDraft();
      }
      save(state);
      renderScreen();
    });
  }

  // Wire active substitution editor controls
  const subSubjectInput = document.getElementById("sub-subject-input");
  const subTypeSelect = document.getElementById("sub-type-select");
  const subUnitsInput = document.getElementById("sub-units-input");
  const saveSubBtn = document.getElementById("save-sub-btn");
  const cancelSubBtn = document.getElementById("cancel-sub-btn");

  const syncChipPressedStates = () => {
    const clean = subDraftSubject.trim();
    for (const chip of screenEl.querySelectorAll(".sub-chip-btn")) {
      chip.setAttribute("aria-pressed", chip.dataset.subject === clean ? "true" : "false");
    }
  };

  for (const chip of screenEl.querySelectorAll(".sub-chip-btn")) {
    chip.addEventListener("click", () => {
      subDraftSubject = chip.dataset.subject || "";
      subFormError = "";
      if (subSubjectInput) {
        subSubjectInput.value = subDraftSubject;
      }
      syncChipPressedStates();
    });
  }

  if (subSubjectInput) {
    subSubjectInput.addEventListener("input", (e) => {
      subDraftSubject = e.target.value;
      subFormError = "";
      syncChipPressedStates();
    });
  }

  if (subTypeSelect) {
    subTypeSelect.addEventListener("change", (e) => {
      subDraftType = e.target.value === "lab" ? "lab" : "class";
    });
  }

  if (subUnitsInput) {
    subUnitsInput.addEventListener("input", (e) => {
      subDraftUnits = e.target.value;
      subFormError = "";
    });
  }

  if (cancelSubBtn && editingSubKey) {
    cancelSubBtn.addEventListener("click", () => {
      closeSubstitutionSmoothly(editingSubKey);
    });
  }

  if (saveSubBtn) {
    saveSubBtn.addEventListener("click", () => {
      const slot = slotById.get(saveSubBtn.dataset.slotId);
      if (!slot) return;

      const cleanSubject = subDraftSubject.trim();
      if (!cleanSubject) {
        subFormError = "Please pick or type a subject name.";
        renderScreen();
        return;
      }

      const unitsNum = Number(subDraftUnits);
      if (!Number.isInteger(unitsNum) || unitsNum < 1 || unitsNum > 6) {
        subFormError = "Units must be a whole number from 1 to 6.";
        renderScreen();
        return;
      }

      const cleanType = subDraftType === "lab" ? "lab" : "class";
      const key = recordKey(selectedDate, slot.id);
      const subs = ensureSubstitutionsMap();

      const origWasFree = slot.substituted ? slot.originalFree : Boolean(slot.free);
      const origSubject = slot.substituted ? slot.originalSubject : slot.subject;
      const origType = slot.substituted ? slot.originalType : slot.type;
      const origUnits = slot.substituted ? slot.originalUnits : slot.units;

      if (
        !origWasFree &&
        cleanSubject === origSubject &&
        cleanType === origType &&
        unitsNum === origUnits
      ) {
        delete subs[key];
      } else {
        subs[key] = {
          subject: cleanSubject,
          type: cleanType,
          units: unitsNum
        };
      }

      save(state);
      clearSubstitutionDraft();
      renderScreen();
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

function getAdviceToneClass(advice) {
  if (!advice || advice.status === "empty") return "is-neutral";
  return advice.status === "above" ? "is-safe" : "is-risk";
}

function buildProjectionResultHtml(targetPct) {
  const today = todayDateStr();
  const filter = projScope === "OVERALL" ? {} : { subject: projScope };
  const current = countsFor(state, filter);

  if (projMode === "until-date") {
    if (!projDateDraft) {
      return `
        <div class="proj-result-box">
          <p class="muted" style="font-size: 14px;">
            Pick your last teaching day above to count remaining classes.
          </p>
        </div>
      `;
    }

    if (!parseDateLocal(projDateDraft)) {
      return `
        <div class="proj-result-box">
          <p class="form-error" style="margin: 0;">Please choose a valid date.</p>
        </div>
      `;
    }

    const remaining = countRemainingUnits(state, projDateDraft, filter, today);
    const pastNote =
      projDateDraft < today
        ? "Selected date is in the past — "
        : `Remaining unmarked classes up to ${formatDateReadable(projDateDraft)}: `;

    const res = projection(current.attended, current.taken, remaining, targetPct);
    const summaryLine = `
      <p class="proj-r-line num">
        ${escapeHtml(pastNote)}<strong>R = ${res.remaining}</strong>
      </p>
    `;

    return renderProjectionOutcomeHtml(current, res, summaryLine);
  }

  const trimmedN = String(projManualNDraft || "").trim();
  if (!trimmedN) {
    return `
      <div class="proj-result-box">
        <p class="muted" style="font-size: 14px;">
          Type how many classes remain to calculate your projection.
        </p>
      </div>
    `;
  }

  if (!/^\d+$/.test(trimmedN)) {
    return `
      <div class="proj-result-box">
        <p class="form-error" style="margin: 0;">Enter a whole number of classes (0 or more).</p>
      </div>
    `;
  }

  const remaining = Number(trimmedN);
  const res = projection(current.attended, current.taken, remaining, targetPct);
  const summaryLine = `
    <p class="proj-r-line num">
      Current: <strong>${current.attended}/${current.taken}</strong> · Remaining: <strong>R = ${res.remaining}</strong>
    </p>
  `;

  return renderProjectionOutcomeHtml(current, res, summaryLine);
}

function renderProjectionOutcomeHtml(current, res, summaryLine) {
  if (current.taken <= 0 && res.remaining <= 0) {
    return `
      <div class="proj-result-box">
        ${summaryLine}
        <p class="muted" style="font-size: 14px; margin-top: 6px;">
          No taken or remaining classes to project yet.
        </p>
        <p class="proj-assumption">
          Assumes all remaining classes are held and counted (none cancelled or OD).
        </p>
      </div>
    `;
  }

  const unitWord = res.remaining === 1 ? "class" : "classes";
  let headlineHtml = "";

  if (!res.reachable) {
    headlineHtml = `
      <p class="proj-headline is-risk">Target not reachable</p>
      <p class="proj-detail num">
        Best possible final percentage: <strong>${escapeHtml(res.bestPct)}</strong>
        (${current.attended + res.remaining}/${current.taken + res.remaining})
      </p>
    `;
  } else {
    headlineHtml = `
      <p class="proj-headline is-safe num">
        You can miss up to <strong>${res.canMiss}</strong> of the <strong>${res.remaining}</strong> remaining ${unitWord}
      </p>
      <p class="proj-detail num">
        You must attend at least <strong>${res.mustAttend}</strong>
      </p>
    `;
  }

  return `
    <div class="proj-result-box">
      ${summaryLine}
      ${headlineHtml}
      <div class="proj-bounds num">
        <span>If all attended: <strong>${escapeHtml(res.bestPct)}</strong></span>
        <span>If all missed: <strong>${escapeHtml(res.worstPct)}</strong></span>
      </div>
      <p class="proj-assumption">
        Assumes all remaining classes are held and counted (none cancelled or OD).
      </p>
    </div>
  `;
}

function renderDetailStatusBadge(record) {
  if (record.status === "P") {
    const label = record.auto ? "P · Present (auto)" : "P · Present";
    return `<span class="detail-status-badge is-p ${record.auto ? "is-auto" : ""}">${escapeHtml(
      label
    )}</span>`;
  }
  if (record.status === "A") {
    return `<span class="detail-status-badge is-a">A · Absent</span>`;
  }
  if (record.status === "OD") {
    return `<span class="detail-status-badge is-od">OD</span>`;
  }
  if (record.status === "C") {
    return `<span class="detail-status-badge is-c">C · Cancelled</span>`;
  }
  return `<span class="detail-status-badge is-unmarked">— · Not marked</span>`;
}

function renderSubjectDetailPage(subject, groups) {
  const targetPct = getTargetPct();
  const group = groups.find((g) => g.subject === subject);
  const colorMap = buildThemeSubjectMap(getSubjectColorMap(state));
  const stripeVar = colorMap.get(subject) || "var(--accent)";

  const combined = countsFor(state, { subject });
  const combinedPct = formatPct(combined.attended, combined.taken);
  const tone = getStatusTone(combined.attended, combined.taken, targetPct);
  const advice = adviceNow(combined.attended, combined.taken, targetPct);
  const adviceTone = getAdviceToneClass(advice);

  let splitSummaryHtml = "";
  if (group && group.hasClass && group.hasLab) {
    const cls = countsFor(state, { subject, type: "class" });
    const lab = countsFor(state, { subject, type: "lab" });
    splitSummaryHtml = `
      <p class="detail-split-summary num">
        Class: <strong>${escapeHtml(formatPct(cls.attended, cls.taken))}</strong> (${cls.attended}/${cls.taken})
        · Lab: <strong>${escapeHtml(formatPct(lab.attended, lab.taken))}</strong> (${lab.attended}/${lab.taken})
      </p>
    `;
  }

  const allRecords = getSubjectRecords(state, subject);
  const filterCounts = {
    ALL: allRecords.length,
    P: allRecords.filter((r) => r.status === "P").length,
    A: allRecords.filter((r) => r.status === "A").length,
    OD: allRecords.filter((r) => r.status === "OD").length,
    C: allRecords.filter((r) => r.status === "C").length,
    UNMARKED: allRecords.filter((r) => r.status === null).length
  };

  const visibleRecords = allRecords.filter((r) => {
    if (detailFilter === "ALL") return true;
    if (detailFilter === "UNMARKED") return r.status === null;
    return r.status === detailFilter;
  });

  const emptyMessages = {
    ALL: "No classes recorded for this subject yet.",
    P: "No present classes recorded yet.",
    A: "No absences recorded — keep it up!",
    OD: "No OD classes recorded.",
    C: "No cancelled classes recorded.",
    UNMARKED: "All past classes are marked!"
  };

  const headerCardHtml = `
    <div class="detail-top-bar">
      <button id="detail-back-btn" type="button" class="pill-btn btn-sm">
        ← Stats
      </button>
    </div>
    <section
      class="card detail-header-card"
      style="--stripe-color: ${stripeVar};"
    >
      <div class="detail-header-top">
        <h1 class="detail-subject-title">${escapeHtml(subject)}</h1>
        <div class="stats-subject-right">
          <span class="stats-subject-pct num ${tone.toneClass}">${escapeHtml(combinedPct)}</span>
          <span class="status-pill status-pill--small ${tone.toneClass}">${escapeHtml(
            tone.badgeText
          )}</span>
        </div>
      </div>
      <p class="stats-subject-meta num">
        ${combined.attended} / ${combined.taken} units attended · OD: ${combined.od} · Cancelled: ${combined.cancelled}
      </p>
      <p class="stats-advice num ${adviceTone}">${escapeHtml(advice.text)}</p>
      ${splitSummaryHtml}
    </section>
  `;

  const filterChipsHtml = `
    <div class="detail-filter-row" role="group" aria-label="Filter records">
      ${DETAIL_FILTERS.map((f) => {
        const isPressed = detailFilter === f.id;
        return `
          <button
            type="button"
            class="filter-chip-btn"
            data-filter="${f.id}"
            aria-pressed="${isPressed ? "true" : "false"}"
          >
            <span>${escapeHtml(f.label)}</span>
            <span class="filter-chip-count num">${filterCounts[f.id]}</span>
          </button>
        `;
      }).join("")}
    </div>
  `;

  let listHtml = "";
  if (visibleRecords.length === 0) {
    listHtml = `
      <section class="card">
        <p class="muted">${escapeHtml(emptyMessages[detailFilter] || "No matching records.")}</p>
      </section>
    `;
  } else {
    listHtml = `
      <div class="detail-record-list">
        ${visibleRecords
          .map((rec) => {
            const typeBadgeHtml =
              rec.type === "lab"
                ? `<span class="lab-tag">Lab</span>`
                : `<span class="class-tag">Class</span>`;
            const unitMetaHtml =
              rec.splitUnit !== null
                ? `<span class="num">Hour ${rec.splitUnit}/${rec.totalUnits}</span>`
                : rec.units > 1
                ? `<span class="num">${rec.units} units</span>`
                : "";
            const changedHtml = rec.substituted
              ? `<span class="changed-badge">Changed</span>`
              : "";
            const noteHtml = rec.note
              ? `<p class="detail-record-note">Note: ${escapeHtml(rec.note)}</p>`
              : "";

            return `
              <article class="card detail-record-card">
                <div class="detail-record-main">
                  <div class="detail-record-left">
                    <p class="detail-record-date num">${escapeHtml(
                      formatShortDateLabel(rec.dateStr)
                    )}</p>
                    <div class="detail-record-meta">
                      <span class="num">${escapeHtml(rec.start)}–${escapeHtml(rec.end)}</span>
                      ${typeBadgeHtml}
                      ${unitMetaHtml}
                      ${changedHtml}
                    </div>
                  </div>
                  ${renderDetailStatusBadge(rec)}
                </div>
                ${noteHtml}
              </article>
            `;
          })
          .join("")}
      </div>
    `;
  }

  screenEl.innerHTML =
    renderBackupReminderBannerHtml() + headerCardHtml + filterChipsHtml + listHtml;
  wireBackupReminderBanner();

  document.getElementById("detail-back-btn").addEventListener("click", () => {
    detailSubject = null;
    detailFilter = "ALL";
    window.scrollTo(0, 0);
    animateScreenTransition();
    renderScreen();
  });

  for (const chip of screenEl.querySelectorAll(".filter-chip-btn")) {
    chip.addEventListener("click", () => {
      detailFilter = chip.dataset.filter || "ALL";
      renderScreen();
    });
  }
}

function renderStatsTab() {
  const targetPct = getTargetPct();
  const groups = getSubjectGroups(state);

  if (detailSubject) {
    if (groups.some((g) => g.subject === detailSubject)) {
      renderSubjectDetailPage(detailSubject, groups);
      return;
    }
    detailSubject = null;
    detailFilter = "ALL";
  }

  if (projDateDraft === null) {
    projDateDraft = state.lastTeachingDay || state.settings?.lastTeachingDay || "";
  }
  if (
    projScope !== "OVERALL" &&
    !groups.some((g) => g.subject === projScope)
  ) {
    projScope = "OVERALL";
  }

  const headerHtml = `
    <header class="screen-header">
      <p class="eyebrow">${TABS.stats.eyebrow}</p>
      <h1 class="screen-title">${TABS.stats.title}</h1>
    </header>
  `;

  if (groups.length === 0) {
    screenEl.innerHTML = `
      ${renderBackupReminderBannerHtml()}
      ${headerHtml}
      <section class="card">
        <p class="muted" style="margin-bottom: 12px;">No timetable yet — add one to see your attendance stats.</p>
        <button id="stats-go-timetable-btn" type="button" class="pill-btn pill-btn--accent">Go to Timetable</button>
      </section>
    `;
    wireBackupReminderBanner();
    document.getElementById("stats-go-timetable-btn").addEventListener("click", () => {
      activeTab = "timetable";
      animateScreenTransition();
      renderScreen();
    });
    return;
  }

  const overall = countsFor(state);
  const overallPct = formatPct(overall.attended, overall.taken);
  const overallTone = getStatusTone(overall.attended, overall.taken, targetPct);
  const overallAdvice = adviceNow(overall.attended, overall.taken, targetPct);
  const overallAdviceTone = getAdviceToneClass(overallAdvice);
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
          <p class="stats-advice num ${overallAdviceTone}">${escapeHtml(overallAdvice.text)}</p>
        </div>
      </div>
    </section>
  `;

  const colorMap = buildThemeSubjectMap(getSubjectColorMap(state));
  const groupCardsHtml = groups
    .map((group) => {
      const stripeVar = colorMap.get(group.subject) || "var(--accent)";
      const combined = countsFor(state, { subject: group.subject });
      const combinedPct = formatPct(combined.attended, combined.taken);
      const tone = getStatusTone(combined.attended, combined.taken, targetPct);
      const advice = adviceNow(combined.attended, combined.taken, targetPct);
      const adviceTone = getAdviceToneClass(advice);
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
        <button
          type="button"
          class="card stats-subject-card stats-subject-btn"
          data-subject="${escapeHtml(group.subject)}"
          style="--stripe-color: ${stripeVar};"
          aria-label="View details for ${escapeHtml(group.subject)}"
        >
          <div class="stats-subject-top">
            <div class="stats-subject-name-wrap">
              <h2 class="stats-subject-name">${escapeHtml(titleLabel)}</h2>
              <span class="stats-subject-chevron" aria-hidden="true">›</span>
            </div>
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
          <p class="stats-advice num ${adviceTone}">${escapeHtml(advice.text)}</p>
          ${splitHtml}
        </button>
      `;
    })
    .join("");

  const scopeOptionsHtml = `
    <option value="OVERALL" ${projScope === "OVERALL" ? "selected" : ""}>Overall</option>
    ${groups
      .map((g) => {
        const label = g.hasClass && g.hasLab ? `${g.subject} (combined)` : g.subject;
        return `<option value="${escapeHtml(g.subject)}" ${
          projScope === g.subject ? "selected" : ""
        }>${escapeHtml(label)}</option>`;
      })
      .join("")}
  `;

  const modeInputHtml =
    projMode === "until-date"
      ? `
        <div class="field-group">
          <label class="field-label" for="proj-date-input">Last teaching day</label>
          <input
            id="proj-date-input"
            type="date"
            class="text-input num"
            value="${escapeHtml(projDateDraft)}"
          >
        </div>
      `
      : `
        <div class="field-group">
          <label class="field-label" for="proj-n-input">Remaining classes (N)</label>
          <input
            id="proj-n-input"
            type="number"
            min="0"
            max="500"
            step="1"
            class="text-input num"
            value="${escapeHtml(projManualNDraft)}"
            placeholder="e.g. 20"
          >
        </div>
      `;

  const projectionCardHtml = `
    <section class="card projection-card">
      <h2 class="card-title">Projection</h2>
      <p class="muted" style="font-size: 14px; margin-bottom: 12px;">
        See how many upcoming classes you can miss or must attend to hit ${targetPct}%.
      </p>

      <div class="field-group">
        <label class="field-label" for="proj-scope-select">Calculate for</label>
        <select id="proj-scope-select" class="select-input">
          ${scopeOptionsHtml}
        </select>
      </div>

      <div class="segmented-row" role="group" aria-label="Projection mode">
        <button
          id="proj-mode-date-btn"
          type="button"
          class="seg-btn"
          aria-pressed="${projMode === "until-date" ? "true" : "false"}"
        >Until last day</button>
        <button
          id="proj-mode-n-btn"
          type="button"
          class="seg-btn"
          aria-pressed="${projMode === "manual-n" ? "true" : "false"}"
        >If N remain</button>
      </div>

      ${modeInputHtml}

      <div id="proj-result-area">
        ${buildProjectionResultHtml(targetPct)}
      </div>
    </section>
  `;

  screenEl.innerHTML =
    renderBackupReminderBannerHtml() +
    headerHtml +
    overallCardHtml +
    groupCardsHtml +
    projectionCardHtml;
  wireBackupReminderBanner();

  for (const btn of screenEl.querySelectorAll(".stats-subject-btn")) {
    btn.addEventListener("click", () => {
      const subject = btn.dataset.subject;
      if (!subject) return;
      detailSubject = subject;
      detailFilter = "ALL";
      window.scrollTo(0, 0);
      animateDetailTransition();
      renderScreen();
    });
  }

  const scopeSelect = document.getElementById("proj-scope-select");
  if (scopeSelect) {
    scopeSelect.addEventListener("change", (e) => {
      projScope = e.target.value || "OVERALL";
      const resultArea = document.getElementById("proj-result-area");
      if (resultArea) {
        resultArea.innerHTML = buildProjectionResultHtml(targetPct);
      }
    });
  }

  const modeDateBtn = document.getElementById("proj-mode-date-btn");
  if (modeDateBtn) {
    modeDateBtn.addEventListener("click", () => {
      projMode = "until-date";
      renderScreen();
    });
  }

  const modeNBtn = document.getElementById("proj-mode-n-btn");
  if (modeNBtn) {
    modeNBtn.addEventListener("click", () => {
      projMode = "manual-n";
      renderScreen();
    });
  }

  const projDateInput = document.getElementById("proj-date-input");
  if (projDateInput) {
    projDateInput.addEventListener("change", (e) => {
      projDateDraft = e.target.value || "";
      state.lastTeachingDay = projDateDraft;
      save(state);
      const resultArea = document.getElementById("proj-result-area");
      if (resultArea) {
        resultArea.innerHTML = buildProjectionResultHtml(targetPct);
      }
    });
  }

  const projNInput = document.getElementById("proj-n-input");
  if (projNInput) {
    projNInput.addEventListener("input", (e) => {
      projManualNDraft = e.target.value;
      const resultArea = document.getElementById("proj-result-area");
      if (resultArea) {
        resultArea.innerHTML = buildProjectionResultHtml(targetPct);
      }
    });
  }
}

function renderSaveDialogHtml() {
  if (!editorSaveDialog) return "";

  const { scope, impact } = editorSaveDialog;
  const todayReadable = formatDateReadable(todayDateStr());
  const totalRemoved = impact.totalRemovedMarks;

  const breakdownParts = [];
  if (impact.deletedSlotMarks > 0) {
    breakdownParts.push(`${impact.deletedSlotMarks} from deleted slots`);
  }
  if (impact.reducedUnitMarks > 0) {
    breakdownParts.push(`${impact.reducedUnitMarks} from reduced units`);
  }
  const breakdownText =
    breakdownParts.length > 0 ? ` (${breakdownParts.join(", ")})` : "";

  const removalNoteHtml =
    totalRemoved > 0
      ? `
        <div class="dialog-warning-box num">
          <strong>${totalRemoved} saved mark${
          totalRemoved === 1 ? "" : "s"
        } will be removed</strong>${escapeHtml(breakdownText)}.
        </div>
      `
      : `
        <p class="dialog-safe-note">
          0 saved marks will be removed. Edited slots keep their marks.
        </p>
      `;

  const confirmLabel =
    scope === "whole-semester" && totalRemoved > 0
      ? `Confirm & remove ${totalRemoved} mark${totalRemoved === 1 ? "" : "s"}`
      : "Confirm save";

  return `
    <div id="save-dialog-backdrop" class="dialog-backdrop">
      <section
        class="card dialog-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-dialog-title"
      >
        <h2 id="save-dialog-title" class="card-title">How should this change apply?</h2>
        <p class="muted" style="font-size: 14px; margin-bottom: 12px;">
          Choose whether to start a new version today or rewrite the whole semester.
        </p>

        <div class="dialog-choice-list">
          <button
            id="dialog-choice-from-today"
            type="button"
            class="dialog-choice-btn"
            aria-pressed="${scope === "from-today" ? "true" : "false"}"
          >
            <span class="dialog-choice-title">From today onward</span>
            <span class="dialog-choice-desc">
              Past days keep the old timetable. New schedule applies from ${escapeHtml(
                todayReadable
              )}.
            </span>
          </button>

          <button
            id="dialog-choice-whole"
            type="button"
            class="dialog-choice-btn"
            aria-pressed="${scope === "whole-semester" ? "true" : "false"}"
          >
            <span class="dialog-choice-title">Whole semester (rewrite past days)</span>
            <span class="dialog-choice-desc">
              Updates past days too. Slots that were only edited keep their marks.
            </span>
            ${removalNoteHtml}
          </button>
        </div>

        <div class="btn-row" style="justify-content: flex-end; margin-top: 16px;">
          <button id="dialog-cancel-btn" type="button" class="pill-btn">Cancel</button>
          <button
            id="dialog-confirm-btn"
            type="button"
            class="pill-btn ${
              scope === "whole-semester" && totalRemoved > 0
                ? "btn-danger-fill"
                : "pill-btn--accent"
            }"
          >${escapeHtml(confirmLabel)}</button>
        </div>
      </section>
    </div>
  `;
}

function wireSaveDialogEvents() {
  if (!editorSaveDialog) return;

  const backdrop = document.getElementById("save-dialog-backdrop");
  const fromTodayBtn = document.getElementById("dialog-choice-from-today");
  const wholeBtn = document.getElementById("dialog-choice-whole");
  const cancelBtn = document.getElementById("dialog-cancel-btn");
  const confirmBtn = document.getElementById("dialog-confirm-btn");

  if (backdrop) {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        editorSaveDialog = null;
        renderScreen();
      }
    });
  }

  if (fromTodayBtn) {
    fromTodayBtn.addEventListener("click", () => {
      editorSaveDialog.scope = "from-today";
      renderScreen();
    });
  }

  if (wholeBtn) {
    wholeBtn.addEventListener("click", () => {
      editorSaveDialog.scope = "whole-semester";
      renderScreen();
    });
  }

  if (cancelBtn) {
    cancelBtn.addEventListener("click", () => {
      editorSaveDialog = null;
      renderScreen();
    });
  }

  if (confirmBtn) {
    confirmBtn.addEventListener("click", () => {
      const { slots, scope, source } = editorSaveDialog;
      const today = todayDateStr();
      if (scope === "whole-semester") {
        state = applyTimetableWholeSemester(state, slots, today);
      } else {
        state = applyTimetableFromToday(state, slots, today);
      }
      state.setupDone = true;
      save(state);
      editorSaveDialog = null;
      if (source === "import") {
        showImport = false;
      } else {
        showEditor = false;
        editorDirty = false;
        closeEditorSlotForm();
      }
      animateScreenTransition();
      renderScreen();
    });
  }
}

function renderImportResults(containerEl, confirmBtn, parsed) {
  const { slots, errors, warnings } = parsed;
  confirmBtn.disabled = errors.length > 0 || slots.length === 0;
  confirmBtn.style.opacity = confirmBtn.disabled ? "0.45" : "1";

  let errorsHtml = "";
  if (errors.length > 0) {
    errorsHtml = `
      <div style="margin-top: 12px;">
        <p style="margin: 0 0 6px; font-weight: 600; color: var(--risk);">
          Errors (${errors.length}) — fix before continuing:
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
        <p class="import-warning-heading">
          Warnings (${warnings.length}):
        </p>
        <ul class="import-warning-list">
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
        <table class="preview-table">
          <thead>
            <tr>
              <th>Day</th>
              <th>Time</th>
              <th>Subject</th>
              <th>Type</th>
              <th style="text-align: right;">Units</th>
            </tr>
          </thead>
          <tbody>
            ${slots
              .map(
                (slot) => `
              <tr class="${slot.free ? "is-free" : ""}">
                <td style="font-weight: 600;">${escapeHtml(slot.day)}</td>
                <td class="num" style="white-space: nowrap;">${escapeHtml(
                  slot.start
                )}-${escapeHtml(slot.end)}</td>
                <td>${escapeHtml(slot.subject)}</td>
                <td>${escapeHtml(slot.type)}</td>
                <td class="num" style="text-align: right;">${slot.units}</td>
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
      <div class="btn-row" style="margin-bottom: 12px;">
        <button id="back-btn" type="button" class="pill-btn btn-sm">Back</button>
        <button id="copy-prompt-btn" type="button" class="pill-btn btn-sm">Copy AI prompt</button>
        <button id="import-sample-btn" type="button" class="pill-btn btn-sm">Load sample</button>
      </div>
      <p id="copy-status" class="muted" style="margin: 0 0 8px; font-size: 13px; min-height: 18px;"></p>
      <label for="timetable-input" class="field-label">Paste Format X text</label>
      <textarea
        id="timetable-input"
        rows="8"
        class="code-textarea"
        placeholder="TIMETABLE_V1&#10;MON | 09:00-10:00 | DSA | class | 1"
      >${escapeHtml(importDraftText)}</textarea>
      <div id="import-feedback"></div>
      <div style="margin-top: 16px;">
        <button
          id="confirm-import-btn"
          type="button"
          class="pill-btn pill-btn--accent"
          style="width: 100%;"
          disabled
        >Confirm import</button>
      </div>
    </section>
    ${renderSaveDialogHtml()}
  `;

  const backBtn = document.getElementById("back-btn");
  const copyBtn = document.getElementById("copy-prompt-btn");
  const sampleBtn = document.getElementById("import-sample-btn");
  const copyStatusEl = document.getElementById("copy-status");
  const textarea = document.getElementById("timetable-input");
  const feedbackEl = document.getElementById("import-feedback");
  const confirmBtn = document.getElementById("confirm-import-btn");

  let latestParsed = parseTimetable(textarea.value);
  renderImportResults(feedbackEl, confirmBtn, latestParsed);

  backBtn.addEventListener("click", () => {
    editorSaveDialog = null;
    showImport = false;
    animateScreenTransition();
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

  sampleBtn.addEventListener("click", () => {
    importDraftText = SAMPLE_TIMETABLE_TEXT;
    textarea.value = importDraftText;
    latestParsed = parseTimetable(importDraftText);
    renderImportResults(feedbackEl, confirmBtn, latestParsed);
    copyStatusEl.textContent = "Sample timetable filled in below.";
  });

  textarea.addEventListener("input", () => {
    importDraftText = textarea.value;
    latestParsed = parseTimetable(importDraftText);
    renderImportResults(feedbackEl, confirmBtn, latestParsed);
  });

  confirmBtn.addEventListener("click", () => {
    if (latestParsed.errors.length > 0 || latestParsed.slots.length === 0) {
      return;
    }
    const latest = getLatestTimetableVersion(state);
    const reconciled = reconcileImportedSlots(
      state,
      latest ? latest.slots : [],
      latestParsed.slots
    );
    openTimetableSaveDialog(reconciled, "import");
    renderScreen();
  });

  wireSaveDialogEvents();
}

function renderEditorSlotFormHtml(subjectSuggestions) {
  const isAdd = editorFormMode === "add";
  const candidate = {
    day: editorSlotDay,
    start: editorSlotStart,
    end: editorSlotEnd,
    free: editorSlotType === "free"
  };
  const overlapWarning =
    editorSlotStart && editorSlotEnd && editorSlotEnd > editorSlotStart
      ? getSlotOverlapWarning(editorDraftSlots, candidate, editorEditingSlotId)
      : "";

  const datalistHtml =
    subjectSuggestions.length > 0
      ? `
        <datalist id="editor-subject-suggestions">
          ${subjectSuggestions
            .map((subj) => `<option value="${escapeHtml(subj)}">`)
            .join("")}
        </datalist>
      `
      : "";

  return `
    <section class="card editor-form-card">
      <h2 class="card-title">${isAdd ? "Add slot" : "Edit slot"}</h2>
      <div class="field-group">
        <label class="field-label" for="ed-slot-day">Day</label>
        <select id="ed-slot-day" class="select-input">
          ${ALL_DAYS.map(
            (d) => `
            <option value="${d.code}" ${editorSlotDay === d.code ? "selected" : ""}>
              ${d.name} (${d.code})
            </option>
          `
          ).join("")}
        </select>
      </div>

      <div class="form-grid-2 field-group">
        <div>
          <label class="field-label" for="ed-slot-start">Start time</label>
          <input
            id="ed-slot-start"
            type="time"
            class="text-input num"
            value="${escapeHtml(editorSlotStart)}"
          >
        </div>
        <div>
          <label class="field-label" for="ed-slot-end">End time</label>
          <input
            id="ed-slot-end"
            type="time"
            class="text-input num"
            value="${escapeHtml(editorSlotEnd)}"
          >
        </div>
      </div>

      <div class="form-grid-2 field-group">
        <div>
          <label class="field-label" for="ed-slot-type">Type</label>
          <select id="ed-slot-type" class="select-input">
            <option value="class" ${editorSlotType === "class" ? "selected" : ""}>Class</option>
            <option value="lab" ${editorSlotType === "lab" ? "selected" : ""}>Lab</option>
            <option value="free" ${editorSlotType === "free" ? "selected" : ""}>Free period</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="ed-slot-units">Units</label>
          <input
            id="ed-slot-units"
            type="number"
            min="1"
            max="6"
            class="text-input num"
            value="${escapeHtml(editorSlotUnits)}"
            ${editorSlotType === "free" ? "disabled" : ""}
          >
        </div>
      </div>

      ${
        editorSlotType !== "free"
          ? `
            <div class="field-group">
              <label class="field-label" for="ed-slot-subject">Subject</label>
              <input
                id="ed-slot-subject"
                type="text"
                class="text-input"
                list="editor-subject-suggestions"
                placeholder="e.g. DSA"
                value="${escapeHtml(editorSlotSubject)}"
              >
              ${datalistHtml}
            </div>
          `
          : ""
      }

      ${
        overlapWarning
          ? `<p class="form-warning">${escapeHtml(overlapWarning)}</p>`
          : ""
      }
      ${
        editorFormError
          ? `<p class="form-error">${escapeHtml(editorFormError)}</p>`
          : ""
      }

      <div class="btn-row">
        <button id="ed-apply-slot-btn" type="button" class="pill-btn pill-btn--accent btn-sm">
          ${isAdd ? "Add to draft" : "Update slot"}
        </button>
        <button id="ed-cancel-slot-btn" type="button" class="pill-btn btn-sm">Cancel</button>
      </div>
    </section>
  `;
}

function renderTimetableEditorScreen() {
  const sortedDraft = sortTimetableSlots(editorDraftSlots);
  const rawDraftColorMap = getSubjectColorMap({
    timetableVersions: [{ effectiveFrom: "0000-01-01", slots: sortedDraft }]
  });
  const draftColorMap = buildThemeSubjectMap(rawDraftColorMap);
  const subjectSuggestions = Array.from(rawDraftColorMap.keys());

  const visibleSlots =
    editorDayFilter === "ALL"
      ? sortedDraft
      : sortedDraft.filter((s) => s.day === editorDayFilter);

  const dayFilterHtml = `
    <div class="day-filter-row" role="group" aria-label="Filter by day">
      <button
        type="button"
        class="day-filter-btn"
        data-day="ALL"
        aria-pressed="${editorDayFilter === "ALL" ? "true" : "false"}"
      >All</button>
      ${ALL_DAYS.map(
        (d) => `
        <button
          type="button"
          class="day-filter-btn"
          data-day="${d.code}"
          aria-pressed="${editorDayFilter === d.code ? "true" : "false"}"
        >${d.code}</button>
      `
      ).join("")}
    </div>
  `;

  let slotsListHtml = "";
  if (visibleSlots.length === 0) {
    slotsListHtml = `
      <section class="card">
        <p class="muted">
          ${
            sortedDraft.length === 0
              ? "No slots yet — tap + Add slot to create your timetable."
              : `No slots on ${ALL_DAY_MAP[editorDayFilter] || editorDayFilter}.`
          }
        </p>
      </section>
    `;
  } else {
    const groups = new Map();
    for (const slot of visibleSlots) {
      if (!groups.has(slot.day)) groups.set(slot.day, []);
      groups.get(slot.day).push(slot);
    }

    slotsListHtml = Array.from(groups.entries())
      .map(([dayCode, daySlots]) => {
        const cards = daySlots
          .map((slot) => {
            if (editorFormMode === "edit" && editorEditingSlotId === slot.id) {
              return renderEditorSlotFormHtml(subjectSuggestions);
            }

            if (slot.free) {
              return `
                <section class="card class-card--free tt-editor-card">
                  <div class="tt-editor-row">
                    <div class="tt-editor-info">
                      <div class="class-meta">
                        <span class="num">${escapeHtml(slot.start)}–${escapeHtml(slot.end)}</span>
                        <span>Free period</span>
                      </div>
                    </div>
                    <div class="item-actions">
                      <button
                        type="button"
                        class="pill-btn btn-sm ed-edit-btn"
                        data-slot-id="${escapeHtml(slot.id)}"
                      >Edit</button>
                      <button
                        type="button"
                        class="pill-btn btn-sm btn-danger-outline ed-delete-btn"
                        data-slot-id="${escapeHtml(slot.id)}"
                      >Delete</button>
                    </div>
                  </div>
                </section>
              `;
            }

            const stripeVar = draftColorMap.get(slot.subject) || "var(--accent)";

            return `
              <section
                class="card class-card tt-editor-card"
                style="--stripe-color: ${stripeVar};"
              >
                <div class="tt-editor-row">
                  <div class="tt-editor-info">
                    <div class="class-meta">
                      <span class="num">${escapeHtml(slot.start)}–${escapeHtml(slot.end)}</span>
                      <span class="type-badge">${escapeHtml(slot.type)}</span>
                      <span class="num">${slot.units} unit${slot.units === 1 ? "" : "s"}</span>
                    </div>
                    <h3 class="tt-slot-subject">${escapeHtml(slot.subject)}</h3>
                  </div>
                  <div class="item-actions">
                    <button
                      type="button"
                      class="pill-btn btn-sm ed-edit-btn"
                      data-slot-id="${escapeHtml(slot.id)}"
                    >Edit</button>
                    <button
                      type="button"
                      class="pill-btn btn-sm btn-danger-outline ed-delete-btn"
                      data-slot-id="${escapeHtml(slot.id)}"
                    >Delete</button>
                  </div>
                </div>
              </section>
            `;
          })
          .join("");

        return `
          <div class="tt-day-section">
            <h2 class="tt-day-heading">${escapeHtml(ALL_DAY_MAP[dayCode] || dayCode)}</h2>
            ${cards}
          </div>
        `;
      })
      .join("");
  }

  const saveDisabled = sortedDraft.length === 0 || editorFormMode !== null;

  screenEl.innerHTML = `
    <header class="screen-header">
      <p class="eyebrow">Timetable Setup</p>
      <h1 class="screen-title">Edit Timetable</h1>
    </header>

    <section class="card editor-toolbar">
      <div class="btn-row" style="justify-content: space-between;">
        <button id="ed-back-btn" type="button" class="pill-btn btn-sm">Back</button>
        <div class="btn-row">
          <button id="ed-add-btn" type="button" class="pill-btn btn-sm">+ Add slot</button>
          <button
            id="ed-save-btn"
            type="button"
            class="pill-btn pill-btn--accent btn-sm"
            ${saveDisabled ? "disabled" : ""}
          >Save timetable</button>
        </div>
      </div>
      <p class="muted num" style="font-size: 13px; margin-top: 8px;">
        ${sortedDraft.length} slot${sortedDraft.length === 1 ? "" : "s"}${
          editorDirty ? " · Unsaved edits" : ""
        }${editorFormMode ? " · Finish or cancel the open slot first" : ""}
      </p>
    </section>

    ${editorFormMode === "add" ? renderEditorSlotFormHtml(subjectSuggestions) : ""}
    ${dayFilterHtml}
    ${slotsListHtml}

    ${
      sortedDraft.length > 0
        ? `
          <div style="margin-top: 8px;">
            <button
              id="ed-save-bottom-btn"
              type="button"
              class="pill-btn pill-btn--accent"
              style="width: 100%;"
              ${saveDisabled ? "disabled" : ""}
            >Save timetable</button>
          </div>
        `
        : ""
    }

    ${renderSaveDialogHtml()}
  `;

  document.getElementById("ed-back-btn").addEventListener("click", () => {
    if (editorDirty) {
      const ok = window.confirm("Discard unsaved timetable changes?");
      if (!ok) return;
    }
    editorSaveDialog = null;
    closeEditorSlotForm();
    showEditor = false;
    editorDirty = false;
    animateScreenTransition();
    renderScreen();
  });

  document.getElementById("ed-add-btn").addEventListener("click", () => {
    editorFormMode = "add";
    editorEditingSlotId = null;
    editorSlotDay = editorDayFilter !== "ALL" ? editorDayFilter : "MON";
    editorSlotStart = "09:00";
    editorSlotEnd = "10:00";
    editorSlotType = "class";
    editorSlotSubject = "";
    editorSlotUnits = "1";
    editorFormError = "";
    renderScreen();
    const subjectEl = document.getElementById("ed-slot-subject");
    if (subjectEl) subjectEl.focus();
  });

  const handleSaveClick = () => {
    if (saveDisabled) return;
    openTimetableSaveDialog(sortedDraft, "editor");
    renderScreen();
  };

  document.getElementById("ed-save-btn").addEventListener("click", handleSaveClick);
  const saveBottomBtn = document.getElementById("ed-save-bottom-btn");
  if (saveBottomBtn) {
    saveBottomBtn.addEventListener("click", handleSaveClick);
  }

  for (const btn of screenEl.querySelectorAll(".day-filter-btn")) {
    btn.addEventListener("click", () => {
      editorDayFilter = btn.dataset.day || "ALL";
      renderScreen();
    });
  }

  for (const btn of screenEl.querySelectorAll(".ed-edit-btn")) {
    btn.addEventListener("click", () => {
      const slot = editorDraftSlots.find((s) => s.id === btn.dataset.slotId);
      if (!slot) return;
      editorFormMode = "edit";
      editorEditingSlotId = slot.id;
      editorSlotDay = slot.day;
      editorSlotStart = slot.start;
      editorSlotEnd = slot.end;
      editorSlotType = slot.free ? "free" : slot.type === "lab" ? "lab" : "class";
      editorSlotSubject = slot.free ? "" : slot.subject;
      editorSlotUnits = String(slot.units > 0 ? slot.units : 1);
      editorFormError = "";
      renderScreen();
    });
  }

  for (const btn of screenEl.querySelectorAll(".ed-delete-btn")) {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.slotId;
      editorDraftSlots = editorDraftSlots.filter((s) => s.id !== targetId);
      if (editorEditingSlotId === targetId) {
        closeEditorSlotForm();
      }
      editorDirty = true;
      renderScreen();
    });
  }

  if (editorFormMode) {
    const dayEl = document.getElementById("ed-slot-day");
    const startEl = document.getElementById("ed-slot-start");
    const endEl = document.getElementById("ed-slot-end");
    const typeEl = document.getElementById("ed-slot-type");
    const unitsEl = document.getElementById("ed-slot-units");
    const subjectEl = document.getElementById("ed-slot-subject");
    const applyBtn = document.getElementById("ed-apply-slot-btn");
    const cancelBtn = document.getElementById("ed-cancel-slot-btn");

    if (dayEl) {
      dayEl.addEventListener("change", (e) => {
        editorSlotDay = e.target.value;
        editorFormError = "";
        renderScreen();
      });
    }
    if (startEl) {
      startEl.addEventListener("change", (e) => {
        editorSlotStart = e.target.value;
        editorFormError = "";
        renderScreen();
      });
    }
    if (endEl) {
      endEl.addEventListener("change", (e) => {
        editorSlotEnd = e.target.value;
        editorFormError = "";
        renderScreen();
      });
    }
    if (typeEl) {
      typeEl.addEventListener("change", (e) => {
        editorSlotType = e.target.value;
        if (editorSlotType !== "free" && (!editorSlotUnits || Number(editorSlotUnits) < 1)) {
          editorSlotUnits = "1";
        }
        editorFormError = "";
        renderScreen();
      });
    }
    if (unitsEl) {
      unitsEl.addEventListener("input", (e) => {
        editorSlotUnits = e.target.value;
        editorFormError = "";
      });
    }
    if (subjectEl) {
      subjectEl.addEventListener("input", (e) => {
        editorSlotSubject = e.target.value;
        editorFormError = "";
      });
    }
    if (cancelBtn) {
      cancelBtn.addEventListener("click", () => {
        closeEditorSlotForm();
        renderScreen();
      });
    }
    if (applyBtn) {
      applyBtn.addEventListener("click", () => {
        editorFormError = "";
        if (!editorSlotStart || !editorSlotEnd || editorSlotEnd <= editorSlotStart) {
          editorFormError = "End time must be after start time.";
          renderScreen();
          return;
        }

        const isFree = editorSlotType === "free";
        const subject = isFree ? "FREE" : editorSlotSubject.trim();
        if (!isFree && !subject) {
          editorFormError = "Please enter a subject name.";
          renderScreen();
          return;
        }

        let units = 0;
        if (!isFree) {
          units = Number(editorSlotUnits);
          if (!Number.isInteger(units) || units < 1 || units > 6) {
            editorFormError = "Units must be a whole number from 1 to 6.";
            renderScreen();
            return;
          }
        }

        const nextSlot = {
          id:
            editorFormMode === "edit" && editorEditingSlotId
              ? editorEditingSlotId
              : getNextSlotId(state, editorDraftSlots),
          day: editorSlotDay,
          start: editorSlotStart,
          end: editorSlotEnd,
          subject,
          type: isFree ? "free" : editorSlotType,
          units,
          free: isFree
        };

        if (editorFormMode === "edit" && editorEditingSlotId) {
          editorDraftSlots = editorDraftSlots.map((s) =>
            s.id === editorEditingSlotId ? nextSlot : s
          );
        } else {
          editorDraftSlots.push(nextSlot);
        }

        editorDraftSlots = sortTimetableSlots(editorDraftSlots);
        editorDirty = true;
        closeEditorSlotForm();
        renderScreen();
      });
    }
  }

  wireSaveDialogEvents();
}

function getNextCustomSlotId(slots) {
  let maxNum = 0;
  for (const s of slots) {
    const match = /^c(\d+)$/.exec(String(s.id || ""));
    if (match) {
      maxNum = Math.max(maxNum, Number(match[1]));
    }
  }
  return `c${maxNum + 1}`;
}

function renderWeekAttendanceBadge(attendance) {
  if (!attendance || attendance.kind === "free") return "";

  if (attendance.kind === "uniform") {
    const code = attendance.status;
    const autoClass = attendance.auto && code === "P" ? "is-auto" : "";
    return `
      <span class="week-status-badge is-${code.toLowerCase()} ${autoClass}">
        <span class="week-status-dot" aria-hidden="true"></span>
        <span>${code}</span>
      </span>
    `;
  }

  if (attendance.kind === "mixed") {
    return `
      <span class="week-status-badge is-mixed">
        <span class="week-status-dot" aria-hidden="true"></span>
        <span>Mix</span>
      </span>
    `;
  }

  return `
    <span class="week-status-badge is-unmarked">
      <span class="week-status-dot" aria-hidden="true"></span>
      <span>—</span>
    </span>
  `;
}

function describeWeekAttendanceLabel(attendance) {
  if (!attendance || attendance.kind === "free") return "Free period";
  if (attendance.kind === "uniform") {
    const name = STATUS_NAMES[attendance.status] || attendance.status;
    return attendance.auto && attendance.status === "P" ? `${name} (auto)` : name;
  }
  if (attendance.kind === "mixed") return "Mixed units";
  return "Unmarked";
}

function renderWeekGridHtml(grid, colorMap, today, hasAnyTimetable) {
  if (!grid.hasAnySlots) {
    const emptyMsg = hasAnyTimetable
      ? "No classes scheduled this week."
      : "No timetable yet — create or import one below to see your weekly grid.";
    return `<p class="muted" style="font-size: 14px;">${emptyMsg}</p>`;
  }

  const colCount = grid.columns.length;
  const gridTemplateColumns = `38px repeat(${colCount}, minmax(46px, 1fr))`;
  const gridTemplateRows = `auto ${grid.rows.map((r) => `${r.heightPx}px`).join(" ")}`;

  const headersHtml = `
    <div class="week-corner" style="grid-column: 1; grid-row: 1;"></div>
    ${grid.columns
      .map((col, colIdx) => {
        const isToday = col.dateStr === today;
        const isHoliday = col.schedule.status === "holiday";
        return `
          <div
            class="week-col-head ${isToday ? "week-col-head--today" : ""} ${
              isHoliday ? "week-col-head--holiday" : ""
            }"
            style="grid-column: ${colIdx + 2}; grid-row: 1;"
          >
            <span class="week-col-day">${escapeHtml(col.dayCode)}</span>
            <span class="week-col-num num">${escapeHtml(String(col.dayNumber))}</span>
          </div>
        `;
      })
      .join("")}
  `;

  const rowMarkersHtml = grid.rows
    .map((row, rowIdx) => {
      const gridRow = rowIdx + 2;
      const labelHtml = row.hasContent
        ? `<div class="week-time-label num" style="grid-column: 1; grid-row: ${gridRow};">${escapeHtml(
            row.start
          )}</div>`
        : "";
      const bandHtml = `<div class="week-grid-band" style="grid-column: 2 / ${
        colCount + 2
      }; grid-row: ${gridRow};"></div>`;
      return labelHtml + bandHtml;
    })
    .join("");

  const totalEndRow = grid.rows.length + 2;

  const columnsHtml = grid.columns
    .map((col, colIdx) => {
      const gridCol = colIdx + 2;

      if (col.schedule.status === "holiday") {
        return `
          <div
            class="week-holiday-col"
            style="grid-column: ${gridCol}; grid-row: 2 / ${totalEndRow};"
          >
            ${escapeHtml(col.schedule.label || "Holiday")}
          </div>
        `;
      }

      return col.cells
        .map((cell) => {
          const slot = cell.slot;
          const overlapClass = cell.overlapsPrev ? "week-cell--overlap" : "";

          if (slot.free) {
            return `
              <button
                type="button"
                class="week-cell week-cell--free ${overlapClass}"
                data-date="${escapeHtml(col.dateStr)}"
                style="grid-column: ${gridCol}; grid-row: ${cell.startRow} / ${cell.endRow};"
                aria-label="${escapeHtml(col.dayCode)} ${escapeHtml(slot.start)} to ${escapeHtml(
                  slot.end
                )} Free period, open in Today"
              >
                <span class="week-cell-time num">${escapeHtml(slot.start)}–${escapeHtml(
                  slot.end
                )}</span>
                <span class="week-cell-subj">Free</span>
              </button>
            `;
          }

          const stripeVar = colorMap.get(slot.subject) || "var(--accent)";
          const statusLabel = describeWeekAttendanceLabel(cell.attendance);
          const changedLabel = slot.substituted ? ", changed" : "";

          return `
            <button
              type="button"
              class="week-cell ${overlapClass}"
              data-date="${escapeHtml(col.dateStr)}"
              style="grid-column: ${gridCol}; grid-row: ${cell.startRow} / ${
                cell.endRow
              }; --stripe-color: ${stripeVar};"
              aria-label="${escapeHtml(col.dayCode)} ${escapeHtml(slot.start)} to ${escapeHtml(
                slot.end
              )} ${escapeHtml(slot.subject)} ${escapeHtml(slot.type)}${changedLabel}, ${escapeHtml(
                statusLabel
              )}, open in Today"
            >
              <div class="week-cell-top">
                <span class="week-cell-time num">${escapeHtml(slot.start)}–${escapeHtml(
                  slot.end
                )}</span>
                <span class="week-cell-subj">${escapeHtml(slot.subject)}</span>
                ${
                  slot.type === "lab"
                    ? `<span class="week-cell-submeta">Lab</span>`
                    : ""
                }
                ${
                  slot.substituted
                    ? `<span class="week-cell-changed">Changed</span>`
                    : ""
                }
              </div>
              ${renderWeekAttendanceBadge(cell.attendance)}
            </button>
          `;
        })
        .join("");
    })
    .join("");

  return `
    <div class="week-grid-scroll">
      <div
        class="week-grid"
        style="grid-template-columns: ${gridTemplateColumns}; grid-template-rows: ${gridTemplateRows};"
      >
        ${headersHtml}
        ${rowMarkersHtml}
        ${columnsHtml}
      </div>
    </div>
    <p class="week-grid-hint">Tap any class to open that day in Today.</p>
  `;
}

function renderTimetableTab() {
  const today = todayDateStr();
  const currentMonday = getMondayOfWeek(today);
  const grid = getWeekGridModel(state, timetableWeekStart);
  const weekRangeLabel = formatWeekRangeLabel(grid.monday, grid.lastDate);
  const latest = getLatestTimetableVersion(state);
  const colorMap = buildThemeSubjectMap(getSubjectColorMap(state));

  const workingDays = ensureWorkingDaysMap();
  const workingEntries = Object.keys(workingDays)
    .sort()
    .map((dateStr) => ({ dateStr, entry: workingDays[dateStr] }));

  const draftDateDay = wdDraftDate ? getDayCode(wdDraftDate) : "";
  const draftDateHint = wdDraftDate
    ? draftDateDay === "SAT" || draftDateDay === "SUN"
      ? `${formatTodayHeader(wdDraftDate).weekday}, ${formatDateReadable(wdDraftDate)}`
      : "Pick a Saturday or Sunday — weekdays already follow your timetable."
    : "";

  const modeSectionHtml =
    wdDraftMode === "follow"
      ? `
        <div class="field-group">
          <label class="field-label" for="wd-follow-select">Follow which weekday's timetable?</label>
          <select id="wd-follow-select" class="select-input">
            ${WEEKDAY_OPTIONS.map(
              (w) => `
              <option value="${w.code}" ${wdDraftFollow === w.code ? "selected" : ""}>
                ${w.name}
              </option>
            `
            ).join("")}
          </select>
        </div>
      `
      : `
        <div class="custom-editor-box">
          <p class="field-label" style="margin-bottom: 8px;">Custom slots for this date</p>
          ${
            wdDraftSlots.length > 0
              ? `
                <div class="custom-slot-list">
                  ${wdDraftSlots
                    .map(
                      (slot, idx) => `
                      <div class="custom-slot-row">
                        <div>
                          <strong class="num">${escapeHtml(slot.start)}–${escapeHtml(slot.end)}</strong>
                          ${
                            slot.free
                              ? `<span class="muted"> · Free period</span>`
                              : ` · ${escapeHtml(slot.subject)} (${escapeHtml(slot.type)}, ${
                                  slot.units
                                }u)`
                          }
                        </div>
                        <button
                          type="button"
                          class="pill-btn btn-sm btn-danger-outline wd-remove-slot-btn"
                          data-slot-index="${idx}"
                        >Remove</button>
                      </div>
                    `
                    )
                    .join("")}
                </div>
              `
              : `<p class="muted" style="font-size: 13px; margin-bottom: 10px;">No custom slots added yet.</p>`
          }
          <div class="form-grid-2 field-group">
            <div>
              <label class="field-label" for="wd-slot-start">Start</label>
              <input id="wd-slot-start" type="time" class="text-input num" value="${escapeHtml(
                wdSlotStart
              )}">
            </div>
            <div>
              <label class="field-label" for="wd-slot-end">End</label>
              <input id="wd-slot-end" type="time" class="text-input num" value="${escapeHtml(
                wdSlotEnd
              )}">
            </div>
          </div>
          <div class="form-grid-2 field-group">
            <div>
              <label class="field-label" for="wd-slot-type">Type</label>
              <select id="wd-slot-type" class="select-input">
                <option value="class" ${wdSlotType === "class" ? "selected" : ""}>Class</option>
                <option value="lab" ${wdSlotType === "lab" ? "selected" : ""}>Lab</option>
                <option value="free" ${wdSlotType === "free" ? "selected" : ""}>Free period</option>
              </select>
            </div>
            <div>
              <label class="field-label" for="wd-slot-units">Units</label>
              <input
                id="wd-slot-units"
                type="number"
                min="1"
                max="6"
                class="text-input num"
                value="${escapeHtml(wdSlotUnits)}"
                ${wdSlotType === "free" ? "disabled" : ""}
              >
            </div>
          </div>
          ${
            wdSlotType !== "free"
              ? `
                <div class="field-group">
                  <label class="field-label" for="wd-slot-subject">Subject</label>
                  <input
                    id="wd-slot-subject"
                    type="text"
                    class="text-input"
                    placeholder="e.g. DSA"
                    value="${escapeHtml(wdSlotSubject)}"
                  >
                </div>
              `
              : ""
          }
          <button id="wd-add-slot-btn" type="button" class="pill-btn btn-sm">+ Add slot</button>
        </div>
      `;

  const savedWorkingHtml =
    workingEntries.length === 0
      ? `<p class="muted" style="margin-top: 12px; font-size: 14px;">No working Saturdays or Sundays added yet.</p>`
      : `
        <div class="item-list">
          ${workingEntries
            .map(({ dateStr, entry }) => {
              const header = formatTodayHeader(dateStr);
              const desc = Array.isArray(entry.slots)
                ? `Custom (${entry.slots.length} slot${entry.slots.length === 1 ? "" : "s"})`
                : `Follows ${WEEKDAY_MAP[entry.follow] || entry.follow}'s timetable`;
              const sched = getScheduleForDate(state, dateStr);
              const holidayOverrideNote =
                sched.status === "holiday" && sched.holidayReason === "extra"
                  ? ` · Overridden by holiday (${sched.label})`
                  : "";
              return `
                <div class="item-row">
                  <div class="item-info">
                    <p class="item-title num">${escapeHtml(header.weekday)}, ${escapeHtml(
                      header.dateLabel
                    )}</p>
                    <p class="item-sub">${escapeHtml(desc + holidayOverrideNote)}</p>
                  </div>
                  <div class="item-actions">
                    <button
                      type="button"
                      class="pill-btn btn-sm wd-edit-btn"
                      data-date="${escapeHtml(dateStr)}"
                    >Edit</button>
                    <button
                      type="button"
                      class="pill-btn btn-sm btn-danger-outline wd-delete-btn"
                      data-date="${escapeHtml(dateStr)}"
                    >Remove</button>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
      `;

  const holidays = ensureHolidaysArray();
  const sortedHolidays = holidays
    .map((holiday, index) => ({ holiday, index }))
    .filter((item) => item.holiday && item.holiday.from)
    .sort((a, b) => a.holiday.from.localeCompare(b.holiday.from));

  const holidaysListHtml =
    sortedHolidays.length === 0
      ? `<p class="muted" style="margin-top: 12px; font-size: 14px;">No extra holidays added yet.</p>`
      : `
        <div class="item-list">
          ${sortedHolidays
            .map(
              ({ holiday, index }) => `
              <div class="item-row">
                <div class="item-info">
                  <p class="item-title">${escapeHtml(holiday.label || "Holiday")}</p>
                  <p class="item-sub num">${escapeHtml(formatHolidayRangeText(holiday))}</p>
                </div>
                <div class="item-actions">
                  <button
                    type="button"
                    class="pill-btn btn-sm btn-danger-outline delete-holiday-btn"
                    data-holiday-index="${index}"
                  >Delete</button>
                </div>
              </div>
            `
            )
            .join("")}
        </div>
      `;

  screenEl.innerHTML = `
    ${renderBackupReminderBannerHtml()}
    <header class="screen-header">
      <p class="eyebrow">${TABS.timetable.eyebrow}</p>
      <h1 class="screen-title">${TABS.timetable.title}</h1>
    </header>

    <section class="card">
      <div class="week-nav-row">
        <button id="prev-week-btn" type="button" class="day-arrow-btn" aria-label="Previous week">‹</button>
        <div class="week-nav-center">
          <h2 class="week-range-title num">${escapeHtml(weekRangeLabel)}</h2>
        </div>
        <button id="next-week-btn" type="button" class="day-arrow-btn" aria-label="Next week">›</button>
      </div>
      ${
        grid.monday !== currentMonday
          ? `
            <div class="week-this-row">
              <button id="jump-this-week-btn" type="button" class="pill-btn jump-today-btn">
                This week
              </button>
            </div>
          `
          : ""
      }
      ${renderWeekGridHtml(grid, colorMap, today, Boolean(latest))}
    </section>

    <section class="card manage-tt-card">
      <div class="manage-tt-row">
        <span class="manage-tt-title">${TABS.timetable.cardTitle}</span>
        <div class="manage-tt-actions">
          <button id="open-editor-btn" type="button" class="pill-btn pill-btn--accent btn-sm">
            Edit
          </button>
          <button id="open-import-btn" type="button" class="pill-btn btn-sm">
            Import
          </button>
        </div>
      </div>
    </section>

    <section class="card collapse-card">
      <button
        id="wd-collapse-toggle"
        type="button"
        class="collapse-toggle-btn"
        aria-expanded="${showWorkingDaysSection ? "true" : "false"}"
        aria-controls="wd-collapsible"
      >
        <span class="collapse-title-group">
          <span class="collapse-title">Working Saturday / Sunday</span>
          ${
            workingEntries.length > 0
              ? `<span class="collapse-count num">${workingEntries.length}</span>`
              : ""
          }
        </span>
        <span class="collapse-arrow" aria-hidden="true">›</span>
      </button>
      <div
        id="wd-collapsible"
        class="collapsible ${showWorkingDaysSection ? "is-open" : ""}"
      >
        <div class="collapsible-inner">
          <div class="collapse-body">
            <p class="muted" style="margin-bottom: 12px; font-size: 14px;">
              Enable a weekend date by following a weekday's timetable or setting custom slots.
            </p>

            <div class="field-group">
              <label class="field-label" for="wd-date">Saturday or Sunday date</label>
              <input id="wd-date" type="date" class="text-input num" value="${escapeHtml(
                wdDraftDate
              )}">
              ${
                draftDateHint
                  ? `<p class="item-sub" style="margin-top: 4px;">${escapeHtml(draftDateHint)}</p>`
                  : ""
              }
            </div>

            <div class="segmented-row" role="group" aria-label="Working day mode">
              <button
                id="wd-mode-follow-btn"
                type="button"
                class="seg-btn"
                aria-pressed="${wdDraftMode === "follow" ? "true" : "false"}"
              >Follow weekday</button>
              <button
                id="wd-mode-custom-btn"
                type="button"
                class="seg-btn"
                aria-pressed="${wdDraftMode === "custom" ? "true" : "false"}"
              >Custom slots</button>
            </div>

            ${modeSectionHtml}

            ${wdFormError ? `<p class="form-error">${escapeHtml(wdFormError)}</p>` : ""}

            <button id="wd-save-btn" type="button" class="pill-btn pill-btn--accent">
              Save working day
            </button>

            ${savedWorkingHtml}
          </div>
        </div>
      </div>
    </section>

    <section class="card collapse-card">
      <button
        id="holidays-collapse-toggle"
        type="button"
        class="collapse-toggle-btn"
        aria-expanded="${showHolidaysSection ? "true" : "false"}"
        aria-controls="holidays-collapsible"
      >
        <span class="collapse-title-group">
          <span class="collapse-title">Extra holidays</span>
          ${
            sortedHolidays.length > 0
              ? `<span class="collapse-count num">${sortedHolidays.length}</span>`
              : ""
          }
        </span>
        <span class="collapse-arrow" aria-hidden="true">›</span>
      </button>
      <div
        id="holidays-collapsible"
        class="collapsible ${showHolidaysSection ? "is-open" : ""}"
      >
        <div class="collapsible-inner">
          <div class="collapse-body">
            <p class="muted" style="margin-bottom: 12px; font-size: 14px;">
              Add a single date or a date range. Holiday dates are excluded from classes and stats.
            </p>

            <div class="form-grid-2 field-group">
              <div>
                <label class="field-label" for="holiday-from">From date</label>
                <input
                  id="holiday-from"
                  type="date"
                  class="text-input num"
                  value="${escapeHtml(holidayFormFrom)}"
                >
              </div>
              <div>
                <label class="field-label" for="holiday-to">To date (optional)</label>
                <input
                  id="holiday-to"
                  type="date"
                  class="text-input num"
                  value="${escapeHtml(holidayFormTo)}"
                >
              </div>
            </div>

            <div class="field-group">
              <label class="field-label" for="holiday-label">Label (optional)</label>
              <input
                id="holiday-label"
                type="text"
                class="text-input"
                placeholder="e.g. Diwali, Exam break"
                value="${escapeHtml(holidayFormLabel)}"
              >
            </div>

            ${holidayFormError ? `<p class="form-error">${escapeHtml(holidayFormError)}</p>` : ""}

            <button id="add-holiday-btn" type="button" class="pill-btn pill-btn--accent">
              Add holiday
            </button>

            ${holidaysListHtml}
          </div>
        </div>
      </div>
    </section>
  `;
  wireBackupReminderBanner();

  document.getElementById("prev-week-btn").addEventListener("click", () => {
    timetableWeekStart = addDays(grid.monday, -7);
    renderScreen();
  });

  document.getElementById("next-week-btn").addEventListener("click", () => {
    timetableWeekStart = addDays(grid.monday, 7);
    renderScreen();
  });

  const jumpWeekBtn = document.getElementById("jump-this-week-btn");
  if (jumpWeekBtn) {
    jumpWeekBtn.addEventListener("click", () => {
      timetableWeekStart = getMondayOfWeek(todayDateStr());
      renderScreen();
    });
  }

  for (const cellBtn of screenEl.querySelectorAll(".week-cell")) {
    cellBtn.addEventListener("click", () => {
      const dateStr = cellBtn.dataset.date;
      if (!dateStr) return;
      clearSnackbar();
      clearSubstitutionDraft();
      showMarkHolidayForm = false;
      todayHolidayLabelDraft = "";
      showWorkingDayPicker = false;
      selectedDate = dateStr;
      activeTab = "today";
      animateScreenTransition();
      renderScreen();
    });
  }

  document.getElementById("open-editor-btn").addEventListener("click", () => {
    openTimetableEditor();
    animateScreenTransition();
    renderScreen();
  });

  document.getElementById("open-import-btn").addEventListener("click", () => {
    showEditor = false;
    editorSaveDialog = null;
    showImport = true;
    animateScreenTransition();
    renderScreen();
  });

  const wdToggleBtn = document.getElementById("wd-collapse-toggle");
  const wdCollapsible = document.getElementById("wd-collapsible");
  if (wdToggleBtn && wdCollapsible) {
    wdToggleBtn.addEventListener("click", () => {
      showWorkingDaysSection = !showWorkingDaysSection;
      wdToggleBtn.setAttribute("aria-expanded", String(showWorkingDaysSection));
      wdCollapsible.classList.toggle("is-open", showWorkingDaysSection);
    });
  }

  const holidaysToggleBtn = document.getElementById("holidays-collapse-toggle");
  const holidaysCollapsible = document.getElementById("holidays-collapsible");
  if (holidaysToggleBtn && holidaysCollapsible) {
    holidaysToggleBtn.addEventListener("click", () => {
      showHolidaysSection = !showHolidaysSection;
      holidaysToggleBtn.setAttribute("aria-expanded", String(showHolidaysSection));
      holidaysCollapsible.classList.toggle("is-open", showHolidaysSection);
    });
  }

  document.getElementById("wd-date").addEventListener("change", (e) => {
    wdDraftDate = e.target.value;
    wdFormError = "";
    renderScreen();
  });

  document.getElementById("wd-mode-follow-btn").addEventListener("click", () => {
    wdDraftMode = "follow";
    wdFormError = "";
    renderScreen();
  });

  document.getElementById("wd-mode-custom-btn").addEventListener("click", () => {
    wdDraftMode = "custom";
    wdFormError = "";
    renderScreen();
  });

  const followSelect = document.getElementById("wd-follow-select");
  if (followSelect) {
    followSelect.addEventListener("change", (e) => {
      wdDraftFollow = e.target.value;
    });
  }

  const slotStartEl = document.getElementById("wd-slot-start");
  if (slotStartEl) {
    slotStartEl.addEventListener("change", (e) => {
      wdSlotStart = e.target.value;
    });
  }

  const slotEndEl = document.getElementById("wd-slot-end");
  if (slotEndEl) {
    slotEndEl.addEventListener("change", (e) => {
      wdSlotEnd = e.target.value;
    });
  }

  const slotTypeEl = document.getElementById("wd-slot-type");
  if (slotTypeEl) {
    slotTypeEl.addEventListener("change", (e) => {
      wdSlotType = e.target.value;
      renderScreen();
    });
  }

  const slotUnitsEl = document.getElementById("wd-slot-units");
  if (slotUnitsEl) {
    slotUnitsEl.addEventListener("input", (e) => {
      wdSlotUnits = e.target.value;
    });
  }

  const slotSubjectEl = document.getElementById("wd-slot-subject");
  if (slotSubjectEl) {
    slotSubjectEl.addEventListener("input", (e) => {
      wdSlotSubject = e.target.value;
    });
  }

  const addSlotBtn = document.getElementById("wd-add-slot-btn");
  if (addSlotBtn) {
    addSlotBtn.addEventListener("click", () => {
      wdFormError = "";
      if (!wdSlotStart || !wdSlotEnd || wdSlotEnd <= wdSlotStart) {
        wdFormError = "End time must be after start time.";
        renderScreen();
        return;
      }

      const isFree = wdSlotType === "free";
      const subject = isFree ? "FREE" : wdSlotSubject.trim();
      if (!isFree && !subject) {
        wdFormError = "Please enter a subject name.";
        renderScreen();
        return;
      }

      let units = 0;
      if (!isFree) {
        units = Number(wdSlotUnits);
        if (!Number.isInteger(units) || units < 1 || units > 6) {
          wdFormError = "Units must be a whole number from 1 to 6.";
          renderScreen();
          return;
        }
      }

      const dayCode = getDayCode(wdDraftDate) || "SAT";
      wdDraftSlots.push({
        id: getNextCustomSlotId(wdDraftSlots),
        day: dayCode,
        start: wdSlotStart,
        end: wdSlotEnd,
        subject,
        type: isFree ? "free" : wdSlotType,
        units,
        free: isFree
      });
      wdDraftSlots.sort((a, b) => a.start.localeCompare(b.start));
      wdSlotSubject = "";
      renderScreen();
    });
  }

  for (const btn of screenEl.querySelectorAll(".wd-remove-slot-btn")) {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.slotIndex);
      if (Number.isInteger(idx) && idx >= 0 && idx < wdDraftSlots.length) {
        wdDraftSlots.splice(idx, 1);
        renderScreen();
      }
    });
  }

  document.getElementById("wd-save-btn").addEventListener("click", () => {
    wdFormError = "";
    if (!wdDraftDate || !parseDateLocal(wdDraftDate)) {
      wdFormError = "Please pick a valid date.";
      renderScreen();
      return;
    }

    const dayCode = getDayCode(wdDraftDate);
    if (dayCode !== "SAT" && dayCode !== "SUN") {
      wdFormError = "Only Saturday or Sunday dates can be added as working weekend days.";
      renderScreen();
      return;
    }

    const map = ensureWorkingDaysMap();
    if (wdDraftMode === "follow") {
      map[wdDraftDate] = { follow: wdDraftFollow };
    } else {
      if (wdDraftSlots.length === 0) {
        wdFormError = "Add at least one custom slot before saving.";
        renderScreen();
        return;
      }
      map[wdDraftDate] = {
        slots: wdDraftSlots
          .map((s) => ({ ...s, day: dayCode }))
          .sort((a, b) => a.start.localeCompare(b.start))
      };
    }

    save(state);
    wdDraftDate = "";
    wdDraftSlots = [];
    wdFormError = "";
    renderScreen();
  });

  for (const btn of screenEl.querySelectorAll(".wd-edit-btn")) {
    btn.addEventListener("click", () => {
      const dateStr = btn.dataset.date;
      const entry = ensureWorkingDaysMap()[dateStr];
      if (!entry) return;
      wdDraftDate = dateStr;
      wdFormError = "";
      if (Array.isArray(entry.slots)) {
        wdDraftMode = "custom";
        wdDraftSlots = entry.slots.map((s) => ({ ...s }));
      } else {
        wdDraftMode = "follow";
        wdDraftFollow = entry.follow || "MON";
        wdDraftSlots = [];
      }
      renderScreen();
    });
  }

  for (const btn of screenEl.querySelectorAll(".wd-delete-btn")) {
    btn.addEventListener("click", () => {
      const dateStr = btn.dataset.date;
      const map = ensureWorkingDaysMap();
      delete map[dateStr];
      save(state);
      renderScreen();
    });
  }

  document.getElementById("holiday-from").addEventListener("change", (e) => {
    holidayFormFrom = e.target.value;
    holidayFormError = "";
  });

  document.getElementById("holiday-to").addEventListener("change", (e) => {
    holidayFormTo = e.target.value;
    holidayFormError = "";
  });

  document.getElementById("holiday-label").addEventListener("input", (e) => {
    holidayFormLabel = e.target.value;
  });

  document.getElementById("add-holiday-btn").addEventListener("click", () => {
    holidayFormError = "";
    const from = holidayFormFrom.trim();
    const to = holidayFormTo.trim() || from;

    if (!from || !parseDateLocal(from)) {
      holidayFormError = "Please select a valid start date.";
      renderScreen();
      return;
    }

    if (!parseDateLocal(to)) {
      holidayFormError = "Please select a valid end date.";
      renderScreen();
      return;
    }

    if (to < from) {
      holidayFormError = "End date cannot be earlier than start date.";
      renderScreen();
      return;
    }

    const added = addExtraHolidayWithConfirm(from, to, holidayFormLabel);
    if (!added) return;

    holidayFormFrom = "";
    holidayFormTo = "";
    holidayFormLabel = "";
    holidayFormError = "";
    renderScreen();
  });

  for (const btn of screenEl.querySelectorAll(".delete-holiday-btn")) {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.holidayIndex);
      const list = ensureHolidaysArray();
      if (Number.isInteger(idx) && idx >= 0 && idx < list.length) {
        list.splice(idx, 1);
        save(state);
        renderScreen();
      }
    });
  }
}

function renderSettingsTab() {
  const themeChoice = getThemeChoice();
  const targetPct = getTargetPct();
  if (settingsTargetDraft === null) {
    settingsTargetDraft = String(targetPct);
  }

  const autoEnabled = Boolean(state.autoPresent?.enabled);
  const autoTime = state.autoPresent?.time || "17:00";
  const semStart = state.semesterStart || "";
  const lastDay = state.lastTeachingDay || "";

  const lastExportLabel = state.lastExportDate
    ? `Last exported: ${formatDateReadable(state.lastExportDate)}`
    : "Never exported yet";

  screenEl.innerHTML = `
    ${renderBackupReminderBannerHtml()}
    <header class="screen-header">
      <p class="eyebrow">${TABS.settings.eyebrow}</p>
      <h1 class="screen-title">${TABS.settings.title}</h1>
    </header>

    <section class="card">
      <h2 class="card-title">Theme</h2>
      <div class="theme-switch-row" role="group" aria-label="Theme">
        <button
          type="button"
          class="seg-btn theme-choice-btn"
          data-theme-choice="light"
          aria-pressed="${themeChoice === "light" ? "true" : "false"}"
        >Light</button>
        <button
          type="button"
          class="seg-btn theme-choice-btn"
          data-theme-choice="dark"
          aria-pressed="${themeChoice === "dark" ? "true" : "false"}"
        >Dark</button>
        <button
          type="button"
          class="seg-btn theme-choice-btn"
          data-theme-choice="auto"
          aria-pressed="${themeChoice === "auto" ? "true" : "false"}"
        >Auto</button>
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Attendance goals &amp; semester</h2>

      <div class="field-group">
        <label class="field-label" for="settings-target-input">Target percentage (%)</label>
        <input
          id="settings-target-input"
          type="number"
          min="1"
          max="100"
          step="1"
          class="text-input num"
          value="${escapeHtml(settingsTargetDraft)}"
        >
        ${
          settingsTargetError
            ? `<p class="form-error" style="margin-top: 6px; margin-bottom: 0;">${escapeHtml(
                settingsTargetError
              )}</p>`
            : ""
        }
      </div>

      <div class="form-grid-2 field-group">
        <div>
          <label class="field-label" for="settings-sem-start">Semester start date</label>
          <input
            id="settings-sem-start"
            type="date"
            class="text-input num"
            value="${escapeHtml(semStart)}"
          >
        </div>
        <div>
          <label class="field-label" for="settings-last-day">Last teaching day</label>
          <input
            id="settings-last-day"
            type="date"
            class="text-input num"
            value="${escapeHtml(lastDay)}"
          >
        </div>
      </div>
      <p class="muted" style="font-size: 13px;">
        Stats and auto-present only count classes from the semester start date onward.
      </p>
    </section>

    <section class="card">
      <h2 class="card-title">Auto-present</h2>
      <div class="switch-row">
        <div class="switch-info">
          <span class="switch-title">Mark unmarked classes Present</span>
          <span class="switch-sub">
            Applies to past days and today after the cutoff time. Explicit stamps always win.
          </span>
        </div>
        <button
          id="settings-auto-toggle"
          type="button"
          role="switch"
          class="switch-btn"
          aria-checked="${autoEnabled ? "true" : "false"}"
          aria-label="Auto-present"
        >
          <span class="switch-knob"></span>
        </button>
      </div>
      <div class="field-group" style="margin-top: 12px; margin-bottom: 0;">
        <label class="field-label" for="settings-auto-time">Cutoff time</label>
        <input
          id="settings-auto-time"
          type="time"
          class="text-input num"
          value="${escapeHtml(autoTime)}"
          ${autoEnabled ? "" : "disabled"}
        >
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Backup</h2>
      <p class="muted" style="font-size: 14px; margin-bottom: 6px;">
        Export a single JSON file with your settings, timetable, holidays, overrides, and records.
      </p>
      <p class="muted num" style="font-size: 13px; margin-bottom: 12px;">
        ${escapeHtml(lastExportLabel)}
      </p>
      <div class="btn-row">
        <button id="export-backup-btn" type="button" class="pill-btn pill-btn--accent btn-sm">
          Export backup
        </button>
        <label class="pill-btn btn-sm file-pill-label" for="import-backup-input">
          Import backup
        </label>
        <input
          id="import-backup-input"
          type="file"
          accept=".json,application/json"
          class="visually-hidden-file"
        >
      </div>
      ${
        backupStatusMsg
          ? `<p class="status-note-safe" style="margin-top: 10px;">${escapeHtml(backupStatusMsg)}</p>`
          : ""
      }
      ${
        backupImportError
          ? `<p class="form-error" style="margin-top: 10px; margin-bottom: 0;">${escapeHtml(
              backupImportError
            )}</p>`
          : ""
      }
      ${
        pendingBackup
          ? renderBackupSummaryBoxHtml(
              pendingBackup.summary,
              "confirm-import-backup-btn",
              "cancel-import-backup-btn"
            )
          : ""
      }
    </section>

    <section class="card">
      <h2 class="card-title">Try with sample timetable</h2>
      <p class="muted" style="font-size: 14px; margin-bottom: 12px;">
        Load a 5-day college timetable (DSA, Maths, OS, DBMS, English) to explore all screens.
      </p>
      <button id="load-sample-btn" type="button" class="pill-btn btn-sm">
        Load sample timetable
      </button>
      ${
        settingsStatusMsg
          ? `<p class="status-note-safe" style="margin-top: 10px;">${escapeHtml(
              settingsStatusMsg
            )}</p>`
          : ""
      }
    </section>

    <section class="card danger-card">
      <h2 class="card-title danger-title">Reset</h2>
      <p class="muted" style="font-size: 14px; margin-bottom: 12px;">
        Erase all saved timetables, attendance stamps, holidays, and settings from this device.
      </p>
      <button
        id="open-reset-btn"
        type="button"
        class="pill-btn btn-sm btn-danger-outline"
        ${showResetConfirm ? "hidden" : ""}
      >
        Reset all data
      </button>
      <div
        id="danger-confirm-collapsible"
        class="collapsible ${showResetConfirm ? "is-open" : ""}"
      >
        <div class="collapsible-inner">
          <div class="danger-confirm-box">
            <p class="danger-confirm-text">
              Are you sure? Everything will be permanently erased and the setup wizard will open.
            </p>
            <div class="btn-row">
              <button id="confirm-reset-btn" type="button" class="pill-btn btn-sm btn-danger-fill">
                Yes, reset everything
              </button>
              <button id="cancel-reset-btn" type="button" class="pill-btn btn-sm">
                Cancel
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
  wireBackupReminderBanner();

  for (const btn of screenEl.querySelectorAll(".theme-choice-btn")) {
    btn.addEventListener("click", () => {
      const nextChoice = btn.dataset.themeChoice;
      setThemeChoice(nextChoice);
      for (const other of screenEl.querySelectorAll(".theme-choice-btn")) {
        other.setAttribute(
          "aria-pressed",
          other.dataset.themeChoice === nextChoice ? "true" : "false"
        );
      }
    });
  }

  const targetInput = document.getElementById("settings-target-input");
  targetInput.addEventListener("input", (e) => {
    settingsTargetDraft = e.target.value;
    const trimmed = String(settingsTargetDraft).trim();
    if (!/^\d+$/.test(trimmed)) {
      settingsTargetError = "Enter a whole number from 1 to 100.";
      return;
    }
    const num = Number(trimmed);
    if (num < 1 || num > 100) {
      settingsTargetError = "Target percentage must be between 1 and 100.";
      return;
    }
    settingsTargetError = "";
    state.target = num;
    save(state);
  });

  targetInput.addEventListener("blur", () => {
    if (settingsTargetError) {
      renderScreen();
    }
  });

  document.getElementById("settings-sem-start").addEventListener("change", (e) => {
    const val = e.target.value || "";
    state.semesterStart = parseDateLocal(val) ? val : "";
    save(state);
    renderScreen();
  });

  document.getElementById("settings-last-day").addEventListener("change", (e) => {
    const val = e.target.value || "";
    state.lastTeachingDay = parseDateLocal(val) ? val : "";
    projDateDraft = state.lastTeachingDay;
    save(state);
    renderScreen();
  });

  document.getElementById("settings-auto-toggle").addEventListener("click", () => {
    state.autoPresent = {
      enabled: !state.autoPresent?.enabled,
      time: state.autoPresent?.time || "17:00"
    };
    save(state);
    renderScreen();
  });

  document.getElementById("settings-auto-time").addEventListener("change", (e) => {
    const val = e.target.value || "17:00";
    state.autoPresent = {
      enabled: Boolean(state.autoPresent?.enabled),
      time: val
    };
    save(state);
  });

  document.getElementById("export-backup-btn").addEventListener("click", () => {
    exportBackupFile();
    renderScreen();
  });

  document.getElementById("import-backup-input").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    backupStatusMsg = "";
    try {
      const text = await file.text();
      const result = parseBackupJson(text);
      if (!result.valid) {
        pendingBackup = null;
        backupImportError = result.error;
      } else {
        pendingBackup = result;
        backupImportError = "";
      }
    } catch {
      pendingBackup = null;
      backupImportError = "Could not read the selected file.";
    }
    renderScreen();
  });

  const confirmBackupBtn = document.getElementById("confirm-import-backup-btn");
  if (confirmBackupBtn && pendingBackup) {
    confirmBackupBtn.addEventListener("click", () => {
      state = restoreBackupState(pendingBackup.state);
      syncThemeFromState();
      resetTransientUiState();
      backupStatusMsg = "Backup restored. All data updated.";
      selectedDate = todayDateStr();
      timetableWeekStart = getMondayOfWeek(selectedDate);
      renderScreen();
    });
  }

  const cancelBackupBtn = document.getElementById("cancel-import-backup-btn");
  if (cancelBackupBtn) {
    cancelBackupBtn.addEventListener("click", () => {
      pendingBackup = null;
      backupImportError = "";
      renderScreen();
    });
  }

  document.getElementById("load-sample-btn").addEventListener("click", () => {
    const hasExisting =
      (Array.isArray(state.timetableVersions) && state.timetableVersions.length > 0) ||
      Object.keys(state.records || {}).length > 0;
    if (hasExisting) {
      const ok = window.confirm(
        "Replace your current timetable with the sample timetable? Marks on matching days/times may be removed."
      );
      if (!ok) return;
    }

    const parsed = parseTimetable(SAMPLE_TIMETABLE_TEXT);
    const today = todayDateStr();
    if (!state.semesterStart) {
      state.semesterStart = today;
    }
    state = applyTimetableWholeSemester(state, parsed.slots, state.semesterStart || today);
    state.setupDone = true;
    save(state);
    settingsStatusMsg = "Sample timetable loaded. Open Today or Timetable to try it.";
    renderScreen();
  });

  const openResetBtn = document.getElementById("open-reset-btn");
  const resetCollapsible = document.getElementById("danger-confirm-collapsible");
  if (openResetBtn && resetCollapsible) {
    openResetBtn.addEventListener("click", () => {
      showResetConfirm = true;
      openResetBtn.hidden = true;
      resetCollapsible.classList.add("is-open");
    });
  }

  const cancelResetBtn = document.getElementById("cancel-reset-btn");
  if (cancelResetBtn && resetCollapsible && openResetBtn) {
    cancelResetBtn.addEventListener("click", () => {
      showResetConfirm = false;
      resetCollapsible.classList.remove("is-open");
      openResetBtn.hidden = false;
    });
  }

  const confirmResetBtn = document.getElementById("confirm-reset-btn");
  if (confirmResetBtn) {
    confirmResetBtn.addEventListener("click", () => {
      state = resetAllData();
      setThemeChoice("auto");
      resetTransientUiState();
      setupStep = 1;
      setupTimetableText = "";
      setupCopyStatus = "";
      setupSemesterStart = todayDateStr();
      setupLastTeachingDay = "";
      setupTargetDraft = "75";
      setupError = "";
      setupPendingBackup = null;
      setupBackupError = "";
      activeTab = "today";
      selectedDate = todayDateStr();
      timetableWeekStart = getMondayOfWeek(selectedDate);
      animateScreenTransition();
      renderScreen();
    });
  }
}

function renderScreen() {
  const isSetup = !state.setupDone;
  if (tabBarEl) {
    tabBarEl.hidden = isSetup;
  }
  document.body.classList.toggle("is-setup", isSetup);

  if (isSetup) {
    renderSetupWizard();
    return;
  }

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
    } else if (showEditor) {
      renderTimetableEditorScreen();
    } else {
      renderTimetableTab();
    }
    return;
  }

  if (activeTab === "stats") {
    renderStatsTab();
    return;
  }

  renderSettingsTab();
}

for (const btn of tabButtons) {
  btn.addEventListener("click", () => {
    const nextTab = btn.dataset.tab;
    if (!nextTab || !TABS[nextTab]) return;
    clearSnackbar();
    clearSubstitutionDraft();
    activeTab = nextTab;
    detailSubject = null;
    detailFilter = "ALL";
    showImport = false;
    showEditor = false;
    editorSaveDialog = null;
    showMarkHolidayForm = false;
    showWorkingDayPicker = false;
    showWorkingDaysSection = false;
    showHolidaysSection = false;
    showResetConfirm = false;
    settingsStatusMsg = "";
    backupStatusMsg = "";
    animateScreenTransition();
    renderScreen();
  });
}

// Apply saved theme and persist initial defaults if storage is empty.
applyTheme(getThemeChoice());
save(state);
renderScreen();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  });
}