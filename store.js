const STORAGE_KEY = "attendance-v1";

function createDefaultState() {
  return {
    version: 1,
    setupDone: false,
    semesterStart: "",
    lastTeachingDay: "",
    target: 75,
    autoPresent: {
      enabled: false,
      time: "17:00"
    },
    timetable: null,
    records: {},
    holidays: [],
    workingDays: {},
    substitutions: {}
  };
}

export function load() {
  const defaults = createDefaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return defaults;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return defaults;
    }

    const holidays = Array.isArray(parsed.holidays)
      ? parsed.holidays
      : Array.isArray(parsed.extraHolidays)
      ? parsed.extraHolidays
      : [];

    const workingDays =
      parsed.workingDays &&
      typeof parsed.workingDays === "object" &&
      !Array.isArray(parsed.workingDays)
        ? parsed.workingDays
        : {};

    return {
      ...defaults,
      ...parsed,
      autoPresent: {
        ...defaults.autoPresent,
        ...(parsed.autoPresent || {})
      },
      records:
        parsed.records && typeof parsed.records === "object"
          ? parsed.records
          : {},
      holidays,
      workingDays,
      substitutions:
        parsed.substitutions && typeof parsed.substitutions === "object"
          ? parsed.substitutions
          : {}
    };
  } catch (err) {
    return defaults;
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