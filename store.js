import { todayDateStr, parseDateLocal } from "./logic.js";

const STORAGE_KEY = "attendance-v1";

export function createDefaultState() {
  return {
    version: 1,
    setupDone: false,
    createdDate: todayDateStr(),
    lastExportDate: "",
    semesterStart: "",
    lastTeachingDay: "",
    target: 75,
    autoPresent: {
      enabled: false,
      time: "17:00"
    },
    timetableVersions: [],
    records: {},
    holidays: [],
    workingDays: {},
    substitutions: {}
  };
}

function clampTarget(val, fallback = 75) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(100, Math.max(1, Math.round(num)));
}

function normalizeState(raw) {
  const defaults = createDefaultState();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return defaults;
  }

  const legacySettings =
    raw.settings && typeof raw.settings === "object" ? raw.settings : {};

  const holidays = Array.isArray(raw.holidays)
    ? raw.holidays
    : Array.isArray(raw.extraHolidays)
    ? raw.extraHolidays
    : [];

  const workingDays =
    raw.workingDays &&
    typeof raw.workingDays === "object" &&
    !Array.isArray(raw.workingDays)
      ? raw.workingDays
      : {};

  const substitutions =
    raw.substitutions &&
    typeof raw.substitutions === "object" &&
    !Array.isArray(raw.substitutions)
      ? raw.substitutions
      : {};

  const records =
    raw.records && typeof raw.records === "object" && !Array.isArray(raw.records)
      ? raw.records
      : {};

  const timetableVersions = Array.isArray(raw.timetableVersions)
    ? raw.timetableVersions.filter(
        (v) => v && typeof v === "object" && v.effectiveFrom && Array.isArray(v.slots)
      )
    : [];

  const semesterStart = String(
    raw.semesterStart || legacySettings.semesterStart || ""
  );
  const lastTeachingDay = String(
    raw.lastTeachingDay || legacySettings.lastTeachingDay || ""
  );
  const target = clampTarget(raw.target ?? legacySettings.targetPct, 75);

  const rawAuto = raw.autoPresent || legacySettings.autoPresent || {};
  const autoTime = /^\d{2}:\d{2}$/.test(String(rawAuto.time || ""))
    ? rawAuto.time
    : "17:00";

  const setupDone =
    typeof raw.setupDone === "boolean"
      ? raw.setupDone
      : timetableVersions.length > 0;

  const lastExportDate = parseDateLocal(raw.lastExportDate)
    ? raw.lastExportDate
    : "";

  const createdDate = parseDateLocal(raw.createdDate)
    ? raw.createdDate
    : parseDateLocal(semesterStart)
    ? semesterStart
    : defaults.createdDate;

  return {
    version: 1,
    setupDone,
    createdDate,
    lastExportDate,
    semesterStart: parseDateLocal(semesterStart) ? semesterStart : "",
    lastTeachingDay: parseDateLocal(lastTeachingDay) ? lastTeachingDay : "",
    target,
    autoPresent: {
      enabled: Boolean(rawAuto.enabled),
      time: autoTime
    },
    timetableVersions,
    records,
    holidays,
    workingDays,
    substitutions
  };
}

export function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createDefaultState();
    }
    const parsed = JSON.parse(raw);
    return normalizeState(parsed);
  } catch (err) {
    return createDefaultState();
  }
}

export function save(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (err) {
    return false;
  }
}

export function resetAllData() {
  const fresh = createDefaultState();
  save(fresh);
  return fresh;
}

export function createBackupObject(state) {
  const clean = normalizeState(state);
  return {
    app: "attendance-tracker",
    backupVersion: 1,
    exportedAt: todayDateStr(),
    state: clean
  };
}

export function parseBackupJson(jsonText) {
  if (!jsonText || !String(jsonText).trim()) {
    return { valid: false, error: "This file is empty. Pick a backup .json file." };
  }

  let parsed;
  try {
    parsed = JSON.parse(String(jsonText));
  } catch (err) {
    return {
      valid: false,
      error: "Could not read this file. Pick a backup .json file."
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      valid: false,
      error: "Not a valid backup file. Pick a backup .json file."
    };
  }

  let candidateState = null;
  let exportedAt = "";

  if (parsed.app === "attendance-tracker" && parsed.state && typeof parsed.state === "object") {
    candidateState = parsed.state;
    exportedAt = parseDateLocal(parsed.exportedAt) ? parsed.exportedAt : "";
  } else if (
    Array.isArray(parsed.timetableVersions) ||
    (parsed.records && typeof parsed.records === "object")
  ) {
    candidateState = parsed;
  } else {
    return {
      valid: false,
      error: "Not an Attendance Tracker backup. Pick a backup .json file."
    };
  }

  const normalized = normalizeState(candidateState);
  if (
    normalized.timetableVersions.length === 0 &&
    Object.keys(normalized.records).length === 0 &&
    normalized.holidays.length === 0 &&
    Object.keys(normalized.workingDays).length === 0 &&
    !normalized.setupDone
  ) {
    return {
      valid: false,
      error: "This backup has no saved data."
    };
  }

  const latestVersion = normalized.timetableVersions
    .slice()
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
    .pop();

  let recordCount = 0;
  let markedUnitCount = 0;
  let earliestRecordDate = "";
  let latestRecordDate = "";

  for (const [key, rec] of Object.entries(normalized.records)) {
    if (!rec || typeof rec !== "object") continue;
    const units = Array.isArray(rec.units) ? rec.units : [];
    const markedInRec = units.filter(
      (u) => u === "P" || u === "A" || u === "OD" || u === "C"
    ).length;
    const hasNote = Boolean(String(rec.note || "").trim());
    if (markedInRec === 0 && !hasNote) continue;

    recordCount += 1;
    markedUnitCount += markedInRec;

    const sep = key.indexOf("|");
    if (sep > 0) {
      const dateStr = key.slice(0, sep);
      if (parseDateLocal(dateStr)) {
        if (!earliestRecordDate || dateStr < earliestRecordDate) {
          earliestRecordDate = dateStr;
        }
        if (!latestRecordDate || dateStr > latestRecordDate) {
          latestRecordDate = dateStr;
        }
      }
    }
  }

  return {
    valid: true,
    state: normalized,
    summary: {
      exportedAt,
      semesterStart: normalized.semesterStart,
      lastTeachingDay: normalized.lastTeachingDay,
      target: normalized.target,
      versionCount: normalized.timetableVersions.length,
      slotCount: latestVersion ? latestVersion.slots.length : 0,
      recordCount,
      markedUnitCount,
      earliestRecordDate,
      latestRecordDate,
      holidayCount: normalized.holidays.length,
      workingDayCount: Object.keys(normalized.workingDays).length,
      substitutionCount: Object.keys(normalized.substitutions).length
    }
  };
}

export function restoreBackupState(nextState) {
  const normalized = normalizeState(nextState);
  if (
    normalized.timetableVersions.length > 0 ||
    Object.keys(normalized.records).length > 0
  ) {
    normalized.setupDone = true;
  }
  save(normalized);
  return normalized;
}