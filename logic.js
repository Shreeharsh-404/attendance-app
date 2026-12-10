// Pure functions only (dates, parsing, attendance math). No DOM access here.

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