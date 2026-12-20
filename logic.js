// Pure functions only (dates, parsing, attendance math). No DOM access here.

const VALID_DAYS = new Set(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]);
const VALID_TYPES = new Set(["class", "lab"]);
const WEEKDAY_CODES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
];
const MONTH_SHORT_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec"
];

export const SUBJECT_HIGHLIGHT_COLORS = [
  { stripe: "#FFD966", tint: "rgba(255, 217, 102, 0.20)" },
  { stripe: "#9FE0C5", tint: "rgba(159, 224, 197, 0.22)" },
  { stripe: "#FFB8A8", tint: "rgba(255, 184, 168, 0.22)" },
  { stripe: "#B9C8FF", tint: "rgba(185, 200, 255, 0.22)" },
  { stripe: "#E6C2FF", tint: "rgba(230, 194, 255, 0.22)" },
  { stripe: "#FFC98A", tint: "rgba(255, 201, 138, 0.22)" },
  { stripe: "#A8E3F0", tint: "rgba(168, 227, 240, 0.22)" },
  { stripe: "#D5E8A0", tint: "rgba(213, 232, 160, 0.22)" }
];

/**
 * Formats a Date object as a local "YYYY-MM-DD" string.
 * Never uses toISOString() so local calendar dates never shift across timezones.
 */
export function formatDateLocal(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayDateStr() {
  return formatDateLocal(new Date());
}

/**
 * Parses a local "YYYY-MM-DD" string into a Date at local midnight, or null if invalid.
 */
export function parseDateLocal(dateStr) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ""));
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }

  return date;
}

export function addDays(dateStr, delta) {
  const date = parseDateLocal(dateStr);
  if (!date) return dateStr;
  date.setDate(date.getDate() + delta);
  return formatDateLocal(date);
}

export function getDayCode(dateStr) {
  const date = parseDateLocal(dateStr);
  if (!date) return "";
  return WEEKDAY_CODES[date.getDay()];
}

export function formatTodayHeader(dateStr) {
  const date = parseDateLocal(dateStr);
  if (!date) {
    return { weekday: "", dateLabel: String(dateStr || "") };
  }
  const weekday = WEEKDAY_NAMES[date.getDay()];
  const dateLabel = `${date.getDate()} ${MONTH_SHORT_NAMES[date.getMonth()]} ${date.getFullYear()}`;
  return { weekday, dateLabel };
}

export function recordKey(dateStr, slotId) {
  return `${dateStr}|${slotId}`;
}

function getHolidaysList(state) {
  if (Array.isArray(state?.holidays)) return state.holidays;
  if (Array.isArray(state?.extraHolidays)) return state.extraHolidays;
  return [];
}

function getWorkingDayEntry(state, dateStr) {
  const wd = state?.workingDays;
  if (!wd || typeof wd !== "object" || Array.isArray(wd)) return null;
  return wd[dateStr] || null;
}

function applySubstitutions(state, dateStr, slots) {
  const subs = state?.substitutions;
  if (!subs || typeof subs !== "object" || Array.isArray(subs)) {
    return slots;
  }

  return slots.map((slot) => {
    const sub = subs[recordKey(dateStr, slot.id)];
    if (!sub || !sub.subject) return slot;

    const cleanSubject = String(sub.subject).trim();
    if (!cleanSubject) return slot;

    const nextType = sub.type === "lab" ? "lab" : "class";
    const parsedUnits = Number(sub.units);
    const fallbackUnits = slot.units > 0 ? slot.units : 1;
    const nextUnits =
      Number.isInteger(parsedUnits) && parsedUnits >= 1 && parsedUnits <= 6
        ? parsedUnits
        : fallbackUnits;

    return {
      ...slot,
      subject: cleanSubject,
      type: nextType,
      units: nextUnits,
      free: false,
      substituted: true,
      originalSubject: slot.free ? "Free period" : slot.subject,
      originalFree: Boolean(slot.free),
      originalType: slot.type,
      originalUnits: slot.units
    };
  });
}

/**
 * Single source of truth for what classes appear on dateStr.
 * Handles extra holidays (single date or range), working Saturdays/Sundays
 * (following a weekday or custom slots), and per-date class substitutions.
 */
export function getScheduleForDate(state, dateStr) {
  const dayCode = getDayCode(dateStr);
  if (!dayCode) {
    return { status: "invalid", label: "", dayCode: "", slots: [] };
  }

  const holidays = getHolidaysList(state);
  for (let i = 0; i < holidays.length; i++) {
    const h = holidays[i];
    if (!h || !h.from) continue;
    const to = h.to || h.from;
    if (h.from <= dateStr && dateStr <= to) {
      return {
        status: "holiday",
        label: h.label || "Holiday",
        holidayReason: "extra",
        holidayIndex: i,
        holidayRange: { from: h.from, to },
        dayCode,
        slots: []
      };
    }
  }

  let targetDayCode = dayCode;
  let isWorkingDay = false;
  let workingLabel = "";

  if (dayCode === "SAT" || dayCode === "SUN") {
    const wd = getWorkingDayEntry(state, dateStr);
    if (!wd) {
      return {
        status: "holiday",
        label: "Weekend",
        holidayReason: "weekend",
        dayCode,
        slots: []
      };
    }

    isWorkingDay = true;
    if (Array.isArray(wd.slots)) {
      const sortedCustom = wd.slots
        .slice()
        .sort((a, b) => a.start.localeCompare(b.start));
      return {
        status: "classes",
        label: "Custom schedule",
        isWorkingDay: true,
        custom: true,
        dayCode,
        slots: applySubstitutions(state, dateStr, sortedCustom)
      };
    }

    const followCode = String(wd.follow || "").toUpperCase();
    if (VALID_DAYS.has(followCode)) {
      targetDayCode = followCode;
      workingLabel = `Following ${followCode}`;
    } else {
      return {
        status: "holiday",
        label: "Weekend",
        holidayReason: "weekend",
        dayCode,
        slots: []
      };
    }
  }

  const versions = Array.isArray(state?.timetableVersions)
    ? state.timetableVersions
    : [];
  if (versions.length === 0) {
    return {
      status: "no-timetable",
      label: "none",
      isWorkingDay,
      dayCode,
      slots: []
    };
  }

  let activeVersion = null;
  for (const version of versions) {
    if (!version || !version.effectiveFrom || !Array.isArray(version.slots)) {
      continue;
    }
    if (version.effectiveFrom <= dateStr) {
      if (!activeVersion || version.effectiveFrom >= activeVersion.effectiveFrom) {
        activeVersion = version;
      }
    }
  }

  if (!activeVersion) {
    return {
      status: "no-timetable",
      label: "before-start",
      isWorkingDay,
      dayCode,
      slots: []
    };
  }

  const slots = activeVersion.slots
    .filter((slot) => slot.day === targetDayCode)
    .slice()
    .sort((a, b) => a.start.localeCompare(b.start));

  return {
    status: "classes",
    label: workingLabel,
    isWorkingDay,
    dayCode,
    slots: applySubstitutions(state, dateStr, slots)
  };
}

/**
 * Returns sorted dates within [fromDate, toDate] that currently have active classes
 * and at least one marked attendance unit ("P", "A", "OD", or "C").
 */
export function getMarkedDatesInRange(state, fromDate, toDate) {
  const from = String(fromDate || "");
  const to = String(toDate || fromDate || "");
  if (!parseDateLocal(from) || !parseDateLocal(to) || to < from) {
    return [];
  }

  const records = state?.records;
  if (!records || typeof records !== "object") {
    return [];
  }

  const candidateDates = new Set();
  for (const [key, rec] of Object.entries(records)) {
    const sep = key.indexOf("|");
    if (sep <= 0) continue;
    const dateStr = key.slice(0, sep);
    if (dateStr < from || dateStr > to) continue;
    if (!parseDateLocal(dateStr)) continue;

    if (
      rec &&
      Array.isArray(rec.units) &&
      rec.units.some((u) => u === "P" || u === "A" || u === "OD" || u === "C")
    ) {
      candidateDates.add(dateStr);
    }
  }

  const marked = [];
  for (const dateStr of Array.from(candidateDates).sort()) {
    const schedule = getScheduleForDate(state, dateStr);
    if (schedule.status !== "classes") continue;

    const hasMarkForSchedule = schedule.slots.some((slot) => {
      if (slot.free) return false;
      const rec = records[recordKey(dateStr, slot.id)];
      return (
        rec &&
        Array.isArray(rec.units) &&
        rec.units.some((u) => u === "P" || u === "A" || u === "OD" || u === "C")
      );
    });

    if (hasMarkForSchedule) {
      marked.push(dateStr);
    }
  }

  return marked;
}

/**
 * Single source of truth for the effective status of one unit on dateStr.
 * Returns { status: "P"|"A"|"OD"|"C"|null, auto: boolean }.
 */
export function getEffectiveUnitStatus(state, dateStr, slot, unitIndex) {
  if (!slot || slot.free) {
    return { status: null, auto: false };
  }

  const key = recordKey(dateStr, slot.id);
  const record = state?.records?.[key];
  const raw =
    record && Array.isArray(record.units) ? record.units[unitIndex] ?? null : null;

  if (raw === "P" || raw === "A" || raw === "OD" || raw === "C") {
    return { status: raw, auto: Boolean(record.auto) };
  }

  return { status: null, auto: false };
}

/**
 * Counts attendance units across all recorded dates using getScheduleForDate
 * and getEffectiveUnitStatus. Holiday dates are excluded automatically.
 * filter can contain { subject, type }.
 * Returns { taken, attended, od, cancelled }.
 */
export function countsFor(state, filter = {}) {
  let taken = 0;
  let attended = 0;
  let od = 0;
  let cancelled = 0;

  const records = state?.records;
  if (!records || typeof records !== "object") {
    return { taken, attended, od, cancelled };
  }

  const subjectFilter = filter?.subject || "";
  const typeFilter = filter?.type || "";

  const dates = new Set();
  for (const key of Object.keys(records)) {
    const sep = key.indexOf("|");
    if (sep <= 0) continue;
    const dateStr = key.slice(0, sep);
    if (parseDateLocal(dateStr)) {
      dates.add(dateStr);
    }
  }

  for (const dateStr of dates) {
    const schedule = getScheduleForDate(state, dateStr);
    if (schedule.status !== "classes") continue;

    for (const slot of schedule.slots) {
      if (slot.free) continue;
      if (subjectFilter && slot.subject !== subjectFilter) continue;
      if (typeFilter && slot.type !== typeFilter) continue;

      for (let i = 0; i < slot.units; i++) {
        const { status } = getEffectiveUnitStatus(state, dateStr, slot, i);
        if (status === "P") {
          taken += 1;
          attended += 1;
        } else if (status === "A") {
          taken += 1;
        } else if (status === "OD") {
          od += 1;
        } else if (status === "C") {
          cancelled += 1;
        }
      }
    }
  }

  return { taken, attended, od, cancelled };
}

/**
 * Formats attendance percentage to 2 decimal places, or "—" if taken = 0.
 */
export function formatPct(attended, taken) {
  if (!taken || taken <= 0) {
    return "—";
  }
  return `${((attended * 100) / taken).toFixed(2)}%`;
}

/**
 * Exact integer comparison against target percentage (never uses rounded display).
 */
export function isAtOrAboveTarget(attended, taken, targetPct) {
  return 100 * attended >= targetPct * taken;
}

function collectAllSlots(state) {
  const all = [];
  const versions = Array.isArray(state?.timetableVersions)
    ? state.timetableVersions
    : [];

  for (const version of versions) {
    if (!version || !Array.isArray(version.slots)) continue;
    for (const slot of version.slots) {
      all.push(slot);
    }
  }

  const workingDays = state?.workingDays;
  if (workingDays && typeof workingDays === "object" && !Array.isArray(workingDays)) {
    for (const dateStr of Object.keys(workingDays).sort()) {
      const wd = workingDays[dateStr];
      if (!wd || !Array.isArray(wd.slots)) continue;
      for (const slot of wd.slots) {
        all.push(slot);
      }
    }
  }

  const substitutions = state?.substitutions;
  if (substitutions && typeof substitutions === "object" && !Array.isArray(substitutions)) {
    const subDates = new Set();
    for (const key of Object.keys(substitutions)) {
      const sep = key.indexOf("|");
      if (sep <= 0) continue;
      const dateStr = key.slice(0, sep);
      if (parseDateLocal(dateStr)) {
        subDates.add(dateStr);
      }
    }
    for (const dateStr of Array.from(subDates).sort()) {
      const schedule = getScheduleForDate(state, dateStr);
      if (schedule.status !== "classes") continue;
      for (const slot of schedule.slots) {
        if (slot.substituted) {
          all.push(slot);
        }
      }
    }
  }

  return all;
}

/**
 * Returns unique subject groups in order of appearance across timetable versions,
 * custom working days, and active substitutions.
 */
export function getSubjectGroups(state) {
  const map = new Map();
  for (const slot of collectAllSlots(state)) {
    if (slot.free || !slot.subject) continue;
    let group = map.get(slot.subject);
    if (!group) {
      group = { subject: slot.subject, hasClass: false, hasLab: false };
      map.set(slot.subject, group);
    }
    if (slot.type === "class") {
      group.hasClass = true;
    } else if (slot.type === "lab") {
      group.hasLab = true;
    }
  }

  return Array.from(map.values());
}

/**
 * Assigns highlighter colours to subjects in order of appearance.
 */
export function getSubjectColorMap(state) {
  const map = new Map();
  let colorIdx = 0;

  for (const slot of collectAllSlots(state)) {
    if (slot.free || !slot.subject) continue;
    if (!map.has(slot.subject)) {
      map.set(
        slot.subject,
        SUBJECT_HIGHLIGHT_COLORS[colorIdx % SUBJECT_HIGHLIGHT_COLORS.length]
      );
      colorIdx++;
    }
  }

  return map;
}

function parseTimeRange(text) {
  const match = /^(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})$/.exec(text);
  if (!match) {
    return { error: `Bad time "${text}" (expected HH:MM-HH:MM)` };
  }

  const startH = Number(match[1]);
  const startM = Number(match[2]);
  const endH = Number(match[3]);
  const endM = Number(match[4]);

  if (startH > 23 || startM > 59 || endH > 23 || endM > 59) {
    return { error: `Invalid clock time "${text}"` };
  }

  const startMin = startH * 60 + startM;
  const endMin = endH * 60 + endM;

  if (endMin < startMin) {
    return { error: `End time is earlier than start time in "${text}"` };
  }
  if (endMin === startMin) {
    return { error: `End time must be after start time in "${text}"` };
  }

  const start = `${match[1]}:${match[2]}`;
  const end = `${match[3]}:${match[4]}`;
  return { start, end, startMin, endMin };
}

/**
 * Parses Format X timetable text into slots, blocking errors, and overlap warnings.
 * Returns { slots, errors: [{ line, message }], warnings: [{ line, message }] }.
 */
export function parseTimetable(text) {
  const slots = [];
  const errors = [];
  const warnings = [];

  if (!text || !String(text).trim()) {
    return { slots, errors, warnings };
  }

  const rawLines = String(text).split(/\r?\n/);

  // Ignore any chatter lines before TIMETABLE_V1 if the header is present.
  let startIndex = 0;
  const headerIndex = rawLines.findIndex(
    (line) => line.trim().toUpperCase() === "TIMETABLE_V1"
  );
  if (headerIndex !== -1) {
    startIndex = headerIndex + 1;
  }

  const slotsByDay = new Map();

  for (let i = startIndex; i < rawLines.length; i++) {
    const lineNum = i + 1;
    const trimmed = rawLines[i].trim();

    if (!trimmed) continue;
    if (trimmed.startsWith("#")) continue;
    if (trimmed.startsWith("```")) continue;

    const parts = trimmed.split("|").map((part) => part.trim());
    if (parts.length < 3) {
      errors.push({
        line: lineNum,
        message: "Too few fields (expected DAY | START-END | SUBJECT | TYPE | UNITS or FREE)"
      });
      continue;
    }

    let lineHasError = false;

    const day = parts[0].toUpperCase();
    if (!VALID_DAYS.has(day)) {
      errors.push({ line: lineNum, message: `Unknown day "${parts[0]}"` });
      lineHasError = true;
    }

    const time = parseTimeRange(parts[1]);
    if (time.error) {
      errors.push({ line: lineNum, message: time.error });
      lineHasError = true;
    }

    const isFree = parts.length === 3 && parts[2].toUpperCase() === "FREE";

    let subject = "";
    let type = "free";
    let units = 0;

    if (isFree) {
      subject = "FREE";
    } else if (parts.length !== 5) {
      errors.push({
        line: lineNum,
        message: "Expected 5 fields: DAY | START-END | SUBJECT | TYPE | UNITS (or 3 fields for FREE)"
      });
      lineHasError = true;
    } else {
      subject = parts[2];
      if (!subject) {
        errors.push({ line: lineNum, message: "Subject cannot be empty" });
        lineHasError = true;
      }

      type = parts[3].toLowerCase();
      if (!VALID_TYPES.has(type)) {
        errors.push({
          line: lineNum,
          message: `Unknown type "${parts[3]}" (expected "class" or "lab")`
        });
        lineHasError = true;
      }

      if (!/^\d+$/.test(parts[4])) {
        errors.push({
          line: lineNum,
          message: `Units must be a whole number between 1 and 6 (got "${parts[4]}")`
        });
        lineHasError = true;
      } else {
        units = Number(parts[4]);
        if (units < 1 || units > 6) {
          errors.push({
            line: lineNum,
            message: `Units must be a whole number between 1 and 6 (got "${parts[4]}")`
          });
          lineHasError = true;
        }
      }

      if (!lineHasError && type === "lab" && /\s+lab$/i.test(subject)) {
        subject = subject.replace(/\s+lab$/i, "").trim();
      }
    }

    if (lineHasError) continue;

    const slot = {
      id: `s${slots.length + 1}`,
      day,
      start: time.start,
      end: time.end,
      subject,
      type,
      units,
      free: isFree
    };

    const existingForDay = slotsByDay.get(day) || [];
    for (const prev of existingForDay) {
      if (time.startMin < prev.endMin && prev.startMin < time.endMin) {
        warnings.push({
          line: lineNum,
          message: `Overlaps with ${prev.slot.start}-${prev.slot.end} (${prev.slot.subject}) on ${day}`
        });
      }
    }
    existingForDay.push({ slot, startMin: time.startMin, endMin: time.endMin });
    slotsByDay.set(day, existingForDay);

    slots.push(slot);
  }

  return { slots, errors, warnings };
}