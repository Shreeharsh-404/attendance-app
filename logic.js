// Pure functions only (dates, parsing, attendance math). No DOM access here.

const VALID_DAYS = new Set(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]);
const VALID_TYPES = new Set(["class", "lab"]);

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