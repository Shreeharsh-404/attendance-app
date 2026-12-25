// Pure functions only (dates, parsing, attendance math). No DOM access here.

const VALID_DAYS = new Set(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]);
const VALID_TYPES = new Set(["class", "lab"]);
const WEEKDAY_CODES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const DAY_ORDER = { MON: 0, TUE: 1, WED: 2, THU: 3, FRI: 4, SAT: 5, SUN: 6 };
const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
];
const WEEKDAY_SHORT_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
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

export const SAMPLE_TIMETABLE_TEXT = `TIMETABLE_V1
MON | 09:00-10:00 | DSA | class | 1
MON | 10:00-11:00 | Maths | class | 1
MON | 11:00-12:00 | FREE
MON | 14:00-16:00 | DSA | lab | 2
TUE | 09:00-10:00 | DBMS | class | 1
TUE | 10:00-11:00 | OS | class | 1
TUE | 11:00-12:00 | Maths | class | 1
WED | 09:00-10:00 | DSA | class | 1
WED | 10:00-11:00 | OS | class | 1
WED | 14:00-16:00 | DBMS | lab | 2
THU | 09:00-10:00 | Maths | class | 1
THU | 10:00-11:00 | DBMS | class | 1
THU | 11:00-12:00 | FREE
FRI | 09:00-10:00 | OS | class | 1
FRI | 10:00-11:00 | DSA | class | 1
FRI | 11:00-12:00 | English | class | 1`;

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

export function currentTimeHHMM() {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, "0");
  const m = String(now.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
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

/**
 * Returns the exact number of calendar days from fromDateStr to toDateStr.
 * Uses UTC timestamps of local calendar parts so daylight-saving changes never skew the count.
 */
export function daysBetween(fromDateStr, toDateStr) {
  const a = parseDateLocal(fromDateStr);
  const b = parseDateLocal(toDateStr);
  if (!a || !b) return 0;
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86400000);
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

export function getMondayOfWeek(dateStr) {
  const date = parseDateLocal(dateStr);
  if (!date) return todayDateStr();
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(dateStr, diff);
}

export function formatWeekRangeLabel(startDateStr, endDateStr) {
  const start = parseDateLocal(startDateStr);
  const end = parseDateLocal(endDateStr);
  if (!start || !end) return `${startDateStr} – ${endDateStr}`;

  const sDay = start.getDate();
  const eDay = end.getDate();
  const sMonth = MONTH_SHORT_NAMES[start.getMonth()];
  const eMonth = MONTH_SHORT_NAMES[end.getMonth()];
  const sYear = start.getFullYear();
  const eYear = end.getFullYear();

  if (sYear === eYear && sMonth === eMonth) {
    return `${sDay} – ${eDay} ${eMonth} ${eYear}`;
  }
  if (sYear === eYear) {
    return `${sDay} ${sMonth} – ${eDay} ${eMonth} ${eYear}`;
  }
  return `${sDay} ${sMonth} ${sYear} – ${eDay} ${eMonth} ${eYear}`;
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

/**
 * Formats a local "YYYY-MM-DD" string as e.g. "Mon, 12 Jan".
 */
export function formatShortDateLabel(dateStr) {
  const date = parseDateLocal(dateStr);
  if (!date) return String(dateStr || "");
  const dayName = WEEKDAY_SHORT_NAMES[date.getDay()];
  const monthName = MONTH_SHORT_NAMES[date.getMonth()];
  return `${dayName}, ${date.getDate()} ${monthName}`;
}

export function recordKey(dateStr, slotId) {
  return `${dateStr}|${slotId}`;
}

function getHolidaysList(state) {
  if (Array.isArray(state?.holidays)) return state.holidays;
  if (Array.isArray(state?.extraHolidays)) return state.extraHolidays;
  return [];
}

/**
 * Removes dateStr from the extra holidays list, splitting any multi-day range
 * into before/after ranges so only dateStr is removed.
 * Returns { holidays, removedLabel }.
 */
export function removeDateFromHolidays(holidays, dateStr) {
  if (!Array.isArray(holidays) || !parseDateLocal(dateStr)) {
    return {
      holidays: Array.isArray(holidays) ? holidays.slice() : [],
      removedLabel: ""
    };
  }

  const next = [];
  let removedLabel = "";
  let found = false;

  for (const h of holidays) {
    if (!h || !h.from) continue;
    const from = h.from;
    const to = h.to || h.from;

    if (dateStr < from || dateStr > to) {
      next.push({ from, to, label: h.label || "" });
      continue;
    }

    if (!found) {
      found = true;
      removedLabel = h.label || "";
    }

    if (from < dateStr) {
      next.push({
        from,
        to: addDays(dateStr, -1),
        label: h.label || ""
      });
    }
    if (dateStr < to) {
      next.push({
        from: addDays(dateStr, 1),
        to,
        label: h.label || ""
      });
    }
  }

  return { holidays: next, removedLabel };
}

/**
 * Restores dateStr as an extra holiday with label, merging adjacent ranges
 * that share the exact same label.
 */
export function restoreHolidayDate(holidays, dateStr, label = "") {
  if (!parseDateLocal(dateStr)) {
    return Array.isArray(holidays) ? holidays.slice() : [];
  }

  const cleanLabel = String(label || "");
  const list = Array.isArray(holidays)
    ? holidays
        .filter((h) => h && h.from)
        .map((h) => ({
          from: h.from,
          to: h.to || h.from,
          label: String(h.label || "")
        }))
    : [];

  if (list.some((h) => h.from <= dateStr && dateStr <= h.to)) {
    return list;
  }

  list.push({ from: dateStr, to: dateStr, label: cleanLabel });
  list.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));

  const merged = [];
  for (const item of list) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.label === item.label &&
      addDays(prev.to, 1) >= item.from
    ) {
      if (item.to > prev.to) {
        prev.to = item.to;
      }
    } else {
      merged.push(item);
    }
  }

  return merged;
}

function getWorkingDayEntry(state, dateStr) {
  const wd = state?.workingDays;
  if (!wd || typeof wd !== "object" || Array.isArray(wd)) return null;
  return wd[dateStr] || null;
}

function getSemesterStart(state) {
  const raw = state?.semesterStart || state?.settings?.semesterStart || "";
  return parseDateLocal(raw) ? raw : "";
}

function getLastTeachingDay(state) {
  const raw = state?.lastTeachingDay || state?.settings?.lastTeachingDay || "";
  return parseDateLocal(raw) ? raw : "";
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
      originalSubject: slot.free ? "Free" : slot.subject,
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
        label: "Custom",
        isWorkingDay: true,
        custom: true,
        dayCode,
        slots: applySubstitutions(state, dateStr, sortedCustom)
      };
    }

    const followCode = String(wd.follow || "").toUpperCase();
    if (VALID_DAYS.has(followCode)) {
      targetDayCode = followCode;
      workingLabel = `Copies ${followCode}`;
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
 * Handles explicit stamps and the auto-present rule (from semesterStart up to
 * today after the configured cutoff time).
 * Returns { status: "P"|"A"|"OD"|"C"|null, auto: boolean }.
 */
export function getEffectiveUnitStatus(
  state,
  dateStr,
  slot,
  unitIndex,
  todayStr = todayDateStr(),
  nowHHMM = currentTimeHHMM()
) {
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

  const autoCfg = state?.autoPresent;
  if (autoCfg && autoCfg.enabled) {
    const semStart = getSemesterStart(state);
    const lastDay = getLastTeachingDay(state);
    const cutoff = /^\d{2}:\d{2}$/.test(String(autoCfg.time || ""))
      ? autoCfg.time
      : "17:00";

    const afterStart = !semStart || dateStr >= semStart;
    const withinEnd = !lastDay || dateStr <= lastDay;
    const reachedAutoTime =
      dateStr < todayStr || (dateStr === todayStr && nowHHMM >= cutoff);

    if (afterStart && withinEnd && reachedAutoTime) {
      return { status: "P", auto: true };
    }
  }

  return { status: null, auto: false };
}

/**
 * Returns chronological (newest first) read-only attendance records for one subject
 * across both class and lab slots, using getScheduleForDate and getEffectiveUnitStatus.
 * Includes past working-day unmarked classes (status: null), skipping holidays and future days.
 */
export function getSubjectRecords(
  state,
  subject,
  todayStr = todayDateStr(),
  nowHHMM = currentTimeHHMM()
) {
  const cleanSubject = String(subject || "");
  if (!cleanSubject) return [];

  const semStart = getSemesterStart(state);
  const lastDay = getLastTeachingDay(state);
  const endScan = lastDay && lastDay < todayStr ? lastDay : todayStr;

  const dates = new Set();
  const records = state?.records;
  if (records && typeof records === "object") {
    for (const key of Object.keys(records)) {
      const sep = key.indexOf("|");
      if (sep <= 0) continue;
      const dateStr = key.slice(0, sep);
      if (!parseDateLocal(dateStr)) continue;
      if (semStart && dateStr < semStart) continue;
      dates.add(dateStr);
    }
  }

  let startScan = semStart;
  if (!startScan) {
    const versions = Array.isArray(state?.timetableVersions)
      ? state.timetableVersions
      : [];
    for (const v of versions) {
      if (v && parseDateLocal(v.effectiveFrom)) {
        if (!startScan || v.effectiveFrom < startScan) {
          startScan = v.effectiveFrom;
        }
      }
    }
  }

  const workingDays = state?.workingDays;
  if (workingDays && typeof workingDays === "object" && !Array.isArray(workingDays)) {
    for (const dateStr of Object.keys(workingDays)) {
      if (!parseDateLocal(dateStr)) continue;
      if (semStart && dateStr < semStart) continue;
      if (dateStr <= endScan) {
        dates.add(dateStr);
      }
    }
  }

  if (startScan && startScan <= endScan) {
    let cur = startScan;
    let guard = 0;
    while (cur <= endScan && guard < 1000) {
      guard += 1;
      dates.add(cur);
      cur = addDays(cur, 1);
    }
  }

  const sortedDates = Array.from(dates).sort((a, b) => b.localeCompare(a));
  const list = [];

  for (const dateStr of sortedDates) {
    const schedule = getScheduleForDate(state, dateStr);
    if (schedule.status !== "classes") continue;

    const slotsDesc = schedule.slots
      .slice()
      .sort((a, b) => b.start.localeCompare(a.start));

    for (const slot of slotsDesc) {
      if (slot.free || slot.subject !== cleanSubject) continue;

      const key = recordKey(dateStr, slot.id);
      const note = String(state?.records?.[key]?.note || "").trim();
      const unitCount = Math.max(1, Number(slot.units) || 1);
      const unitStatuses = [];

      for (let i = 0; i < unitCount; i++) {
        unitStatuses.push(
          getEffectiveUnitStatus(state, dateStr, slot, i, todayStr, nowHHMM)
        );
      }

      const firstStatus = unitStatuses[0].status;
      const allSame = unitStatuses.every((u) => u.status === firstStatus);
      const isPastOrEndedToday =
        dateStr < todayStr || (dateStr === todayStr && slot.end <= nowHHMM);
      const withinEnd = !lastDay || dateStr <= lastDay;

      if (allSame) {
        if (firstStatus !== null) {
          list.push({
            dateStr,
            slotId: slot.id,
            start: slot.start,
            end: slot.end,
            type: slot.type,
            units: unitCount,
            status: firstStatus,
            auto: unitStatuses.every((u) => u.auto),
            substituted: Boolean(slot.substituted),
            note,
            splitUnit: null,
            totalUnits: unitCount
          });
        } else if (isPastOrEndedToday && withinEnd) {
          list.push({
            dateStr,
            slotId: slot.id,
            start: slot.start,
            end: slot.end,
            type: slot.type,
            units: unitCount,
            status: null,
            auto: false,
            substituted: Boolean(slot.substituted),
            note,
            splitUnit: null,
            totalUnits: unitCount
          });
        }
      } else {
        for (let i = 0; i < unitCount; i++) {
          const u = unitStatuses[i];
          if (u.status !== null || (isPastOrEndedToday && withinEnd)) {
            list.push({
              dateStr,
              slotId: slot.id,
              start: slot.start,
              end: slot.end,
              type: slot.type,
              units: 1,
              status: u.status,
              auto: u.auto,
              substituted: Boolean(slot.substituted),
              note,
              splitUnit: i + 1,
              totalUnits: unitCount
            });
          }
        }
      }
    }
  }

  return list;
}

function minutesFromHHMM(hhmm) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ""));
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

function minutesToHHMM(totalMin) {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function summarizeSlotAttendance(state, dateStr, slot) {
  if (slot.free) {
    return { kind: "free", status: null, auto: false, units: [] };
  }

  const unitCount = Math.max(1, Number(slot.units) || 1);
  const units = [];
  for (let i = 0; i < unitCount; i++) {
    units.push(getEffectiveUnitStatus(state, dateStr, slot, i));
  }

  const firstStatus = units[0].status;
  const allSame = units.every((u) => u.status === firstStatus);

  if (allSame && firstStatus) {
    return {
      kind: "uniform",
      status: firstStatus,
      auto: units.every((u) => u.auto),
      units
    };
  }

  if (allSame && !firstStatus) {
    return { kind: "unmarked", status: null, auto: false, units };
  }

  return { kind: "mixed", status: null, auto: false, units };
}

/**
 * Builds the weekly visual timetable grid model for the week starting on weekStartStr.
 * Uses getScheduleForDate and getEffectiveUnitStatus as the single sources of truth.
 */
export function getWeekGridModel(state, weekStartStr) {
  const monday = getMondayOfWeek(weekStartStr);
  const columns = [];

  for (let offset = 0; offset < 7; offset++) {
    const dateStr = addDays(monday, offset);
    const dayCode = getDayCode(dateStr);
    const dateObj = parseDateLocal(dateStr);
    const dayNumber = dateObj ? dateObj.getDate() : "";
    const schedule = getScheduleForDate(state, dateStr);

    const isWeekend = dayCode === "SAT" || dayCode === "SUN";
    const includeDay =
      !isWeekend ||
      schedule.isWorkingDay ||
      schedule.status === "classes" ||
      Boolean(state?.workingDays?.[dateStr]);

    if (!includeDay) continue;

    columns.push({
      dateStr,
      dayCode,
      dayNumber,
      isWorkingWeekend: isWeekend,
      schedule,
      cells: []
    });
  }

  const boundarySet = new Set();
  let minSlotDuration = Infinity;

  for (const col of columns) {
    if (col.schedule.status !== "classes") continue;
    for (const slot of col.schedule.slots) {
      const startMin = minutesFromHHMM(slot.start);
      const endMin = minutesFromHHMM(slot.end);
      if (startMin === null || endMin === null || endMin <= startMin) continue;
      boundarySet.add(startMin);
      boundarySet.add(endMin);
      minSlotDuration = Math.min(minSlotDuration, endMin - startMin);
    }
  }

  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);
  const lastDate =
    columns.length > 0 ? columns[columns.length - 1].dateStr : addDays(monday, 4);

  if (boundaries.length < 2) {
    return {
      monday,
      lastDate,
      columns,
      rows: [],
      hasAnySlots: false
    };
  }

  const baseDuration =
    Number.isFinite(minSlotDuration) && minSlotDuration >= 15 ? minSlotDuration : 60;

  const boundaryIndex = new Map();
  boundaries.forEach((b, idx) => boundaryIndex.set(b, idx));

  const rows = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const startMin = boundaries[i];
    const endMin = boundaries[i + 1];
    let hasContent = false;

    for (const col of columns) {
      if (col.schedule.status !== "classes") continue;
      for (const slot of col.schedule.slots) {
        const sMin = minutesFromHHMM(slot.start);
        const eMin = minutesFromHHMM(slot.end);
        if (sMin !== null && eMin !== null && sMin < endMin && eMin > startMin) {
          hasContent = true;
          break;
        }
      }
      if (hasContent) break;
    }

    const duration = endMin - startMin;
    const heightPx = hasContent
      ? Math.max(56, Math.round((duration / baseDuration) * 60))
      : 14;

    rows.push({
      startMin,
      endMin,
      start: minutesToHHMM(startMin),
      end: minutesToHHMM(endMin),
      hasContent,
      heightPx
    });
  }

  for (const col of columns) {
    if (col.schedule.status !== "classes") continue;

    const placedIntervals = [];
    for (const slot of col.schedule.slots) {
      const startMin = minutesFromHHMM(slot.start);
      const endMin = minutesFromHHMM(slot.end);
      if (startMin === null || endMin === null || endMin <= startMin) continue;

      const startIdx = boundaryIndex.get(startMin);
      const endIdx = boundaryIndex.get(endMin);
      if (startIdx === undefined || endIdx === undefined || endIdx <= startIdx) {
        continue;
      }

      const overlapsPrev = placedIntervals.some(
        (prev) => startMin < prev.endMin && prev.startMin < endMin
      );
      placedIntervals.push({ startMin, endMin });

      col.cells.push({
        slot,
        startRow: startIdx + 2,
        endRow: endIdx + 2,
        overlapsPrev,
        attendance: summarizeSlotAttendance(state, col.dateStr, slot)
      });
    }
  }

  return {
    monday,
    lastDate,
    columns,
    rows,
    hasAnySlots: true
  };
}

/**
 * Counts attendance units across all recorded dates (plus auto-present dates
 * when enabled) using getScheduleForDate and getEffectiveUnitStatus.
 * Respects semesterStart when set, and automatically excludes holidays.
 * filter can contain { subject, type }.
 * Returns { taken, attended, od, cancelled }.
 */
export function countsFor(state, filter = {}) {
  let taken = 0;
  let attended = 0;
  let od = 0;
  let cancelled = 0;

  const semStart = getSemesterStart(state);
  const lastDay = getLastTeachingDay(state);
  const today = todayDateStr();
  const nowHHMM = currentTimeHHMM();

  const subjectFilter = filter?.subject || "";
  const typeFilter = filter?.type || "";

  const dates = new Set();
  const records = state?.records;
  if (records && typeof records === "object") {
    for (const key of Object.keys(records)) {
      const sep = key.indexOf("|");
      if (sep <= 0) continue;
      const dateStr = key.slice(0, sep);
      if (!parseDateLocal(dateStr)) continue;
      if (semStart && dateStr < semStart) continue;
      dates.add(dateStr);
    }
  }

  if (state?.autoPresent?.enabled) {
    let startScan = semStart;
    if (!startScan) {
      const versions = Array.isArray(state?.timetableVersions)
        ? state.timetableVersions
        : [];
      for (const v of versions) {
        if (v && parseDateLocal(v.effectiveFrom)) {
          if (!startScan || v.effectiveFrom < startScan) {
            startScan = v.effectiveFrom;
          }
        }
      }
    }
    const endScan = lastDay && lastDay < today ? lastDay : today;
    if (startScan && startScan <= endScan) {
      let cur = startScan;
      let guard = 0;
      while (cur <= endScan && guard < 1000) {
        guard += 1;
        dates.add(cur);
        cur = addDays(cur, 1);
      }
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
        const { status } = getEffectiveUnitStatus(
          state,
          dateStr,
          slot,
          i,
          today,
          nowHHMM
        );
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

function floorDiv(num, den) {
  const rem = ((num % den) + den) % den;
  return (num - rem) / den;
}

function ceilDiv(num, den) {
  return floorDiv(num + den - 1, den);
}

/**
 * Right-now bunk or attend advice using exact integer formulas.
 * a = attended units, t = taken units, P = integer target percent.
 */
export function adviceNow(a, t, P) {
  const attended = Math.max(0, Math.floor(Number(a) || 0));
  const taken = Math.max(0, Math.floor(Number(t) || 0));
  const target = Math.min(100, Math.max(0, Math.floor(Number(P) || 0)));

  if (taken <= 0) {
    return {
      status: "empty",
      reachable: true,
      canMiss: 0,
      mustAttend: 0,
      text: "No classes yet."
    };
  }

  if (isAtOrAboveTarget(attended, taken, target)) {
    if (target <= 0) {
      return {
        status: "above",
        reachable: true,
        canMiss: null,
        mustAttend: 0,
        text: "Target met."
      };
    }
    const k = floorDiv(100 * attended - target * taken, target);
    const unitWord = k === 1 ? "class" : "classes";
    return {
      status: "above",
      reachable: true,
      canMiss: k,
      mustAttend: 0,
      text: `You can miss ${k} ${unitWord} in a row`
    };
  }

  if (target >= 100) {
    return {
      status: "below",
      reachable: false,
      canMiss: 0,
      mustAttend: null,
      text: `Can't reach ${target}%`
    };
  }

  const x = ceilDiv(target * taken - 100 * attended, 100 - target);
  const unitWord = x === 1 ? "class" : "classes";
  return {
    status: "below",
    reachable: true,
    canMiss: 0,
    mustAttend: x,
    text: `Attend next ${x} ${unitWord} for ${target}%`
  };
}

/**
 * Projects attendance over R remaining units against target P using integer math.
 */
export function projection(a, t, R, P) {
  const attended = Math.max(0, Math.floor(Number(a) || 0));
  const taken = Math.max(0, Math.floor(Number(t) || 0));
  const remaining = Math.max(0, Math.floor(Number(R) || 0));
  const target = Math.min(100, Math.max(0, Math.floor(Number(P) || 0)));

  const totalAfter = taken + remaining;
  const b = floorDiv(100 * attended + 100 * remaining - target * totalAfter, 100);
  const bestPct = formatPct(attended + remaining, totalAfter);
  const worstPct = formatPct(attended, totalAfter);

  if (b < 0) {
    return {
      reachable: false,
      remaining,
      b,
      canMiss: 0,
      mustAttend: remaining,
      bestPct,
      worstPct
    };
  }

  const canMiss = Math.min(b, remaining);
  const mustAttend = remaining - canMiss;
  return {
    reachable: true,
    remaining,
    b,
    canMiss,
    mustAttend,
    bestPct,
    worstPct
  };
}

/**
 * Counts unmarked scheduled units from fromDateStr (default today) up to and
 * including untilDateStr, following getScheduleForDate and getEffectiveUnitStatus.
 */
export function countRemainingUnits(
  state,
  untilDateStr,
  filter = {},
  fromDateStr = todayDateStr()
) {
  if (!parseDateLocal(fromDateStr) || !parseDateLocal(untilDateStr)) {
    return 0;
  }
  if (untilDateStr < fromDateStr) {
    return 0;
  }

  const semStart = getSemesterStart(state);
  const effectiveFrom = semStart && semStart > fromDateStr ? semStart : fromDateStr;
  if (untilDateStr < effectiveFrom) {
    return 0;
  }

  const today = todayDateStr();
  const nowHHMM = currentTimeHHMM();
  const subjectFilter = filter?.subject || "";
  const typeFilter = filter?.type || "";

  let remaining = 0;
  let cur = effectiveFrom;
  let guard = 0;

  while (cur <= untilDateStr && guard < 1000) {
    guard += 1;
    const schedule = getScheduleForDate(state, cur);
    if (schedule.status === "classes") {
      for (const slot of schedule.slots) {
        if (slot.free) continue;
        if (subjectFilter && slot.subject !== subjectFilter) continue;
        if (typeFilter && slot.type !== typeFilter) continue;

        for (let i = 0; i < slot.units; i++) {
          const { status } = getEffectiveUnitStatus(
            state,
            cur,
            slot,
            i,
            today,
            nowHHMM
          );
          if (status === null) {
            remaining += 1;
          }
        }
      }
    }
    cur = addDays(cur, 1);
  }

  return remaining;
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
    return {
      error: `Fix time "${text}" — use HH:MM-HH:MM (like 09:00-10:00).`
    };
  }

  const startH = Number(match[1]);
  const startM = Number(match[2]);
  const endH = Number(match[3]);
  const endM = Number(match[4]);

  if (startH > 23 || startM > 59 || endH > 23 || endM > 59) {
    return {
      error: `Time "${text}" is not valid. Use 24-hour time (00:00-23:59).`
    };
  }

  const startMin = startH * 60 + startM;
  const endMin = endH * 60 + endM;

  if (endMin < startMin) {
    return { error: `End time in "${text}" must be after start time.` };
  }
  if (endMin === startMin) {
    return { error: `End time in "${text}" must be after start time.` };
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
        message: "Line is missing parts. Use: DAY | START-END | SUBJECT | TYPE | UNITS (or FREE)."
      });
      continue;
    }

    let lineHasError = false;

    const day = parts[0].toUpperCase();
    if (!VALID_DAYS.has(day)) {
      errors.push({
        line: lineNum,
        message: `Unknown day "${parts[0]}". Use MON, TUE, WED, THU, FRI, SAT, or SUN.`
      });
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
        message: "Use 5 parts (DAY | START-END | SUBJECT | TYPE | UNITS) or 3 for FREE."
      });
      lineHasError = true;
    } else {
      subject = parts[2];
      if (!subject) {
        errors.push({ line: lineNum, message: "Add a subject name." });
        lineHasError = true;
      }

      type = parts[3].toLowerCase();
      if (!VALID_TYPES.has(type)) {
        errors.push({
          line: lineNum,
          message: `Unknown type "${parts[3]}". Use "class" or "lab".`
        });
        lineHasError = true;
      }

      if (!/^\d+$/.test(parts[4])) {
        errors.push({
          line: lineNum,
          message: `Units must be 1 to 6 (got "${parts[4]}").`
        });
        lineHasError = true;
      } else {
        units = Number(parts[4]);
        if (units < 1 || units > 6) {
          errors.push({
            line: lineNum,
            message: `Units must be 1 to 6 (got "${parts[4]}").`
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
          message: `Same time as ${prev.slot.start}-${prev.slot.end} (${prev.slot.subject}) on ${day}.`
        });
      }
    }
    existingForDay.push({ slot, startMin: time.startMin, endMin: time.endMin });
    slotsByDay.set(day, existingForDay);

    slots.push(slot);
  }

  return { slots, errors, warnings };
}

/**
 * Returns the timetable version with the latest effectiveFrom date, or null.
 */
export function getLatestTimetableVersion(state) {
  const versions = Array.isArray(state?.timetableVersions)
    ? state.timetableVersions
    : [];
  let latest = null;
  for (const v of versions) {
    if (!v || !v.effectiveFrom || !Array.isArray(v.slots)) continue;
    if (!latest || v.effectiveFrom >= latest.effectiveFrom) {
      latest = v;
    }
  }
  return latest;
}

export function sortTimetableSlots(slots) {
  return (Array.isArray(slots) ? slots : []).slice().sort((a, b) => {
    const dayDiff = (DAY_ORDER[a.day] ?? 99) - (DAY_ORDER[b.day] ?? 99);
    if (dayDiff !== 0) return dayDiff;
    return String(a.start || "").localeCompare(String(b.start || ""));
  });
}

function getMaxSlotNumber(state, extraSlots = []) {
  let maxNum = 0;
  const checkId = (id) => {
    const match = /^s(\d+)$/.exec(String(id || ""));
    if (match) {
      maxNum = Math.max(maxNum, Number(match[1]));
    }
  };

  const versions = Array.isArray(state?.timetableVersions)
    ? state.timetableVersions
    : [];
  for (const v of versions) {
    if (!v || !Array.isArray(v.slots)) continue;
    for (const s of v.slots) checkId(s?.id);
  }

  for (const s of extraSlots) checkId(s?.id);

  const records = state?.records;
  if (records && typeof records === "object") {
    for (const key of Object.keys(records)) {
      const sep = key.indexOf("|");
      if (sep > 0) checkId(key.slice(sep + 1));
    }
  }

  const subs = state?.substitutions;
  if (subs && typeof subs === "object") {
    for (const key of Object.keys(subs)) {
      const sep = key.indexOf("|");
      if (sep > 0) checkId(key.slice(sep + 1));
    }
  }

  return maxNum;
}

/**
 * Generates a fresh slot ID ("s<N>") that never collides with existing or past slots.
 */
export function getNextSlotId(state, extraSlots = []) {
  return `s${getMaxSlotNumber(state, extraSlots) + 1}`;
}

/**
 * Returns an overlap warning string if candidateSlot overlaps another slot on the same day.
 */
export function getSlotOverlapWarning(slots, candidateSlot, ignoreSlotId = null) {
  if (!candidateSlot || !candidateSlot.day || !candidateSlot.start || !candidateSlot.end) {
    return "";
  }
  for (const other of slots) {
    if (!other || other.id === ignoreSlotId) continue;
    if (other.day !== candidateSlot.day) continue;
    if (candidateSlot.start < other.end && other.start < candidateSlot.end) {
      const label = other.free ? "Free" : other.subject;
      return `Same time as ${other.start}–${other.end} (${label}) on ${other.day}.`;
    }
  }
  return "";
}

/**
 * Preserves existing slot IDs when re-importing Format X text so edited/kept
 * slots keep their marks under "Whole semester", while new slots get fresh IDs.
 */
export function reconcileImportedSlots(state, existingSlots, importedSlots) {
  const existing = Array.isArray(existingSlots) ? existingSlots : [];
  const incoming = Array.isArray(importedSlots) ? importedSlots : [];
  const usedExisting = new Set();
  const matchedIds = Array(incoming.length).fill(null);

  const runPass = (predicate) => {
    for (let i = 0; i < incoming.length; i++) {
      if (matchedIds[i]) continue;
      const imp = incoming[i];
      for (let j = 0; j < existing.length; j++) {
        if (usedExisting.has(j)) continue;
        const ex = existing[j];
        if (predicate(ex, imp)) {
          matchedIds[i] = ex.id;
          usedExisting.add(j);
          break;
        }
      }
    }
  };

  runPass(
    (ex, imp) =>
      ex.day === imp.day &&
      ex.start === imp.start &&
      ex.end === imp.end &&
      ex.subject === imp.subject &&
      ex.type === imp.type &&
      Boolean(ex.free) === Boolean(imp.free)
  );

  runPass(
    (ex, imp) =>
      ex.day === imp.day &&
      ex.start === imp.start &&
      ex.end === imp.end &&
      ex.subject === imp.subject
  );

  runPass(
    (ex, imp) =>
      !ex.free &&
      !imp.free &&
      ex.day === imp.day &&
      ex.subject === imp.subject &&
      ex.type === imp.type
  );

  runPass(
    (ex, imp) =>
      ex.day === imp.day && ex.start === imp.start && ex.end === imp.end
  );

  let nextNum = getMaxSlotNumber(state, existing) + 1;
  return incoming.map((imp, idx) => {
    const id = matchedIds[idx] || `s${nextNum++}`;
    return {
      ...imp,
      id
    };
  });
}

function isMarkedUnitValue(val) {
  return val === "P" || val === "A" || val === "OD" || val === "C";
}

function getEffectiveWeekdayForTimetable(state, dateStr) {
  const dayCode = getDayCode(dateStr);
  if (!dayCode) return "";

  if (dayCode === "SAT" || dayCode === "SUN") {
    const wd = getWorkingDayEntry(state, dateStr);
    if (!wd || Array.isArray(wd.slots)) return "";
    const follow = String(wd.follow || "").toUpperCase();
    return VALID_DAYS.has(follow) ? follow : "";
  }

  return dayCode;
}

/**
 * Calculates how many saved marks would be removed if newSlots replaces the
 * timetable for the whole semester (deleted slots, moved-day slots, slots
 * converted to FREE, or reduced unit counts).
 */
export function analyzeTimetableRewrite(state, newSlots) {
  const newSlotById = new Map(
    (Array.isArray(newSlots) ? newSlots : []).map((s) => [s.id, s])
  );

  let deletedSlotMarks = 0;
  let reducedUnitMarks = 0;
  const keysToDelete = [];
  const keysToTrim = [];
  const subKeysToDelete = [];
  const subKeySet = new Set();

  const records = state?.records;
  const subs = state?.substitutions;
  const scheduleCache = new Map();

  const getCachedSchedule = (dateStr) => {
    if (!scheduleCache.has(dateStr)) {
      scheduleCache.set(dateStr, getScheduleForDate(state, dateStr));
    }
    return scheduleCache.get(dateStr);
  };

  if (records && typeof records === "object") {
    for (const [key, rec] of Object.entries(records)) {
      const sep = key.indexOf("|");
      if (sep <= 0) continue;
      const dateStr = key.slice(0, sep);
      const slotId = key.slice(sep + 1);
      if (!parseDateLocal(dateStr)) continue;

      const wd = getWorkingDayEntry(state, dateStr);
      if (wd && Array.isArray(wd.slots) && wd.slots.some((s) => s.id === slotId)) {
        continue;
      }

      const targetDayCode = getEffectiveWeekdayForTimetable(state, dateStr);
      const oldSchedule = getCachedSchedule(dateStr);
      const isActiveClassSlot =
        oldSchedule.status === "classes" &&
        !oldSchedule.custom &&
        oldSchedule.slots.some((s) => s.id === slotId && !s.free);

      const newSlot = newSlotById.get(slotId);
      const sub = subs && typeof subs === "object" ? subs[key] : null;
      const hasValidSub = Boolean(sub && String(sub.subject || "").trim());
      const unitsArr = Array.isArray(rec?.units) ? rec.units : [];

      if (!newSlot || !targetDayCode || newSlot.day !== targetDayCode) {
        keysToDelete.push(key);
        if (sub && !subKeySet.has(key)) {
          subKeySet.add(key);
          subKeysToDelete.push(key);
        }
        if (isActiveClassSlot) {
          deletedSlotMarks += unitsArr.filter(isMarkedUnitValue).length;
        }
        continue;
      }

      if (newSlot.free && !hasValidSub) {
        keysToDelete.push(key);
        if (isActiveClassSlot) {
          deletedSlotMarks += unitsArr.filter(isMarkedUnitValue).length;
        }
        continue;
      }

      let effUnits = newSlot.units;
      if (hasValidSub) {
        const parsedSubUnits = Number(sub.units);
        effUnits =
          Number.isInteger(parsedSubUnits) && parsedSubUnits >= 1 && parsedSubUnits <= 6
            ? parsedSubUnits
            : newSlot.units > 0
            ? newSlot.units
            : 1;
      }

      if (unitsArr.length > effUnits) {
        if (isActiveClassSlot) {
          for (let i = effUnits; i < unitsArr.length; i++) {
            if (isMarkedUnitValue(unitsArr[i])) {
              reducedUnitMarks += 1;
            }
          }
        }
        keysToTrim.push({
          key,
          nextUnits: unitsArr.slice(0, effUnits)
        });
      }
    }
  }

  if (subs && typeof subs === "object") {
    for (const key of Object.keys(subs)) {
      if (subKeySet.has(key)) continue;
      const sep = key.indexOf("|");
      if (sep <= 0) continue;
      const dateStr = key.slice(0, sep);
      const slotId = key.slice(sep + 1);
      if (!parseDateLocal(dateStr)) continue;

      const wd = getWorkingDayEntry(state, dateStr);
      if (wd && Array.isArray(wd.slots) && wd.slots.some((s) => s.id === slotId)) {
        continue;
      }

      const targetDayCode = getEffectiveWeekdayForTimetable(state, dateStr);
      const newSlot = newSlotById.get(slotId);
      if (!newSlot || !targetDayCode || newSlot.day !== targetDayCode) {
        subKeySet.add(key);
        subKeysToDelete.push(key);
      }
    }
  }

  return {
    deletedSlotMarks,
    reducedUnitMarks,
    totalRemovedMarks: deletedSlotMarks + reducedUnitMarks,
    keysToDelete,
    keysToTrim,
    subKeysToDelete
  };
}

/**
 * Applies newSlots starting from todayStr onward, keeping past timetable versions intact.
 */
export function applyTimetableFromToday(state, newSlots, todayStr = todayDateStr()) {
  const existing = Array.isArray(state?.timetableVersions)
    ? state.timetableVersions.filter((v) => v && v.effectiveFrom && Array.isArray(v.slots))
    : [];

  const nextVersions = existing
    .filter((v) => v.effectiveFrom !== todayStr)
    .map((v) => ({
      effectiveFrom: v.effectiveFrom,
      slots: v.slots.map((s) => ({ ...s }))
    }));

  nextVersions.push({
    effectiveFrom: todayStr,
    slots: sortTimetableSlots(newSlots).map((s) => ({ ...s }))
  });

  nextVersions.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));

  return {
    ...state,
    timetableVersions: nextVersions
  };
}

function getWholeSemesterEffectiveFrom(state, todayStr) {
  const candidates = [];
  if (parseDateLocal(todayStr)) candidates.push(todayStr);

  const semStart = state?.settings?.semesterStart || state?.semesterStart || "";
  if (parseDateLocal(semStart)) candidates.push(semStart);

  const versions = Array.isArray(state?.timetableVersions)
    ? state.timetableVersions
    : [];
  for (const v of versions) {
    if (v && parseDateLocal(v.effectiveFrom)) {
      candidates.push(v.effectiveFrom);
    }
  }

  const records = state?.records;
  if (records && typeof records === "object") {
    for (const key of Object.keys(records)) {
      const sep = key.indexOf("|");
      if (sep > 0) {
        const d = key.slice(0, sep);
        if (parseDateLocal(d)) candidates.push(d);
      }
    }
  }

  candidates.sort();
  return candidates[0] || todayStr;
}

/**
 * Rewrites the timetable for the whole semester, trimming/removing affected marks
 * and keeping marks on edited slots.
 */
export function applyTimetableWholeSemester(state, newSlots, todayStr = todayDateStr()) {
  const impact = analyzeTimetableRewrite(state, newSlots);
  const nextRecords = { ...(state?.records || {}) };
  const nextSubs = { ...(state?.substitutions || {}) };

  for (const key of impact.keysToDelete) {
    delete nextRecords[key];
  }

  for (const { key, nextUnits } of impact.keysToTrim) {
    const existing = nextRecords[key];
    if (!existing) continue;
    const allUnmarked = nextUnits.every((u) => u === null);
    const cleanNote = existing.note || "";
    if (allUnmarked && !cleanNote) {
      delete nextRecords[key];
    } else {
      nextRecords[key] = {
        ...existing,
        units: nextUnits
      };
    }
  }

  for (const key of impact.subKeysToDelete) {
    delete nextSubs[key];
  }

  const effectiveFrom = getWholeSemesterEffectiveFrom(state, todayStr);

  return {
    ...state,
    timetableVersions: [
      {
        effectiveFrom,
        slots: sortTimetableSlots(newSlots).map((s) => ({ ...s }))
      }
    ],
    records: nextRecords,
    substitutions: nextSubs
  };
}