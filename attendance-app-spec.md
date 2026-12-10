# Attendance Tracker: Product Spec (v1)

A very small, offline-first web app (PWA) to track class attendance. It works on a phone (main target) and on a laptop. No login in v1. All data stays on the device, with a backup file for safety.

**Design rules**
- Minimal: 4 screens, 1 setup wizard, no extras.
- Every action should take 1 or 2 taps.
- The app never guesses silently. Anything automatic is labelled.

---

## 1. Core concepts

| Term | Meaning |
|---|---|
| **Slot** | One entry in the timetable (day, time range, subject, type, units). |
| **Unit** | The smallest countable class. A normal period is 1 unit. A 2-hour lab block is 2 units by default. All percentages are counted in units. |
| **Type** | `class` (theory) or `lab`. |
| **Group** | A subject plus its lab, e.g. DSA + DSA Lab. Shown as one card with a split. |
| **Status** | Present (P), Absent (A), OD, Cancelled (C), or Unmarked. |

### How each status is counted

| Status | Counts as "taken" | Counts as "attended" |
|---|---|---|
| Present | Yes | Yes |
| Absent | Yes | No |
| OD | No (excluded) | No |
| Cancelled | No (excluded) | No |
| Unmarked | No (still pending) | No |

**Percentage = attended ÷ taken × 100**, shown with **2 decimal places** (e.g. 78.43%).
- Comparisons with the target use exact integer math, not the rounded number, so 74.996% is never shown as "75.00%, safe".
- If taken = 0, show "—".

---

## 2. Screens

### 2.1 First-run setup (once)
1. Paste timetable text (Format X, see section 4). The app shows a **preview** and any errors.
2. Pick the **semester start date**. Stats and auto-present only count from this date.
3. Optionally pick the **last teaching day** (can be added later).
4. Set the **target percentage** (default 75).
5. Done, and the app opens on Today.

### 2.2 Today (home)
- Header: the date, with `‹ ›` arrows and a date picker to view or edit **any other day**, including past days.
- A list of that day's classes (time, subject, type, units). Free periods are shown greyed out and cannot be marked.
- **Per class:** 4 buttons: `P` `A` `OD` `C`. Tap again to clear.
- **Multi-unit blocks** (e.g. a 2-hour lab) have one set of buttons that marks all units together. A small **Split** toggle lets the user mark each hour separately (e.g. Hour 1 present, Hour 2 absent).
- **Mark whole day:** one row with P / A / OD / C that applies to every class that day. It shows an **Undo** snackbar for a few seconds afterwards.
- **Note field** on each class (shown when the status is A or OD, optional otherwise). When the whole day is marked A or OD, one note is copied to all of that day's classes.
- **Change this class (today only):** swap the subject for this date (see 3.5).
- **Mark this day as holiday:** a quick link that adds today to extra holidays.
- Weekends show "Holiday". If the date is flagged as a working day, it shows that day's classes (see 3.4).

### 2.3 Timetable
- **Visual weekly grid:** columns are days (Mon to Fri, plus Sat or Sun when they are working days). Rows are time slots. Each subject has its own colour. Blocks that span several units are drawn taller.
- A small status dot on each cell shows that week's attendance (P / A / OD / C / unmarked), so it also works as a weekly overview. `‹ ›` arrows move between weeks.
- Substituted classes show the new subject with a small "changed" marker.
- Tapping a cell opens that day's class in Today.
- **Edit timetable** button (see 3.6) and **Re-import** button (paste a new Format X text).
- **Working Saturday / Sunday:** a control to add a working day for a specific date (see 3.4).

### 2.4 Stats
- **Overall card:** the overall percentage, taken and attended counts.
- **One card per group/subject:**
  - Percentage, attended / taken, and counts of OD and Cancelled.
  - Colour: green at or above the target, red below.
  - **Right-now advice line** (see 3.7).
  - For groups with a lab, a combined number on top and a split below. Example:
    `DSA (combined) 85.00%`, `DSA class 82.00%`, `DSA lab 90.00%`.
- **Projection panel** (see 3.7) for the bunk and attend calculator.

### 2.5 Settings
- Target percentage.
- Auto-present: on/off and time (default 5:00 PM).
- Semester start date and last teaching day.
- Extra holidays (list, add, delete).
- Backup: **Export** and **Import**.
- Danger zone: reset all data (with a confirmation).

---

## 3. Features in detail

### 3.1 Timetable import (Format X)
- The user pastes text into a box. The app reads it line by line, shows a **preview table**, and lists errors with line numbers. Nothing is saved until the user taps Confirm.
- A **Copy AI prompt** button copies the ready-made prompt (section 4) so the user can paste it into any AI together with their timetable image, PDF or text.
- The parser is forgiving: it ignores blank lines, lines starting with `#`, code-fence lines (```` ``` ````), and any chatter before `TIMETABLE_V1`. Day names and types are case-insensitive, and extra spaces are trimmed.
- Validation: unknown day, bad time, end earlier than start, units not a whole number between 1 and 6, and overlapping slots on the same day. Overlaps are warnings, not blockers.
- If a `lab` slot's subject ends with " Lab" (e.g. `DSA Lab`), the app strips it and groups it under `DSA`.
- Importing over an existing timetable asks the same question as editing (see 3.6).

### 3.2 Marking attendance
- Statuses: Present, Absent, OD, Cancelled. A marked class can be changed or cleared at any time, including for past dates.
- Marking works per class, per unit (via Split), or for the whole day.
- Cancelled and OD never count in the total. Cancelled is for classes that were not held. OD is for classes the student missed with approved leave.

### 3.3 Auto-present (works without opening the app)
- Setting: on/off and a time. The default is on at **5:00 PM**.
- **How it works:** auto-present is not a background job. It is a **rule applied whenever attendance is calculated or displayed**. Any unit on a working day that is still **Unmarked** and whose cutoff time (that day, at the set time) has passed counts as **Present**. Holidays and Free periods are never touched. Marks of A, OD or C always win over the rule.
- **Result:** the user never needs to open the app at 5 PM, or on any particular day. Whenever the app is opened, every percentage is already correct, exactly as if it had run on time. Nothing is "caught up" and nothing is missed, even after weeks of not opening it.
- **What the user sees:** such classes show as "Present (auto)" in a lighter style on Today. Tapping any status stores the user's real choice and replaces the automatic one. Nothing is written to storage for automatic presents.
- **Changing the time or turning auto-present off:** the app asks "Keep the past auto-present classes as Present?". Yes saves them as real Present marks (tagged `auto`). No leaves them Unmarked.
- **Limit:** things that must literally happen at 5 PM while the app is closed (a notification, or a stored mark appearing at that moment) need a server or a native app, see section 8. They are not needed for correct numbers.

### 3.4 Holidays and working days
- **Saturday and Sunday are holidays by default.**
- **Working Saturday (or Sunday):** the user picks a date and chooses either:
  - "Follow [weekday]'s timetable" (e.g. Saturday follows Monday), or
  - "Custom" (opens the slot editor for that date only).
  Once enabled, the day behaves like any other: it appears in Today and counts in stats and projections.
- **Extra holidays:** a single date or a date range, with an optional label (e.g. "Diwali", "Exam break"). Holiday dates are removed from the timetable, from stats, from auto-present and from projections.
- Adding a holiday on a day that already has marked attendance asks for confirmation. The marks are kept but ignored while the date is a holiday.

### 3.5 Change a class for one day (substitution)
- On Today, tap **Change this class** and pick or type a subject, optionally changing type and units for that date.
- Example: Math instead of English on 9:00 to 10:00. The attendance for that slot now counts toward **Math**, and the weekly timetable is not changed.
- A free period can be changed into a class the same way.
- Undoing it (Revert) restores the original subject. Existing attendance marks on that slot are kept and follow the subject.

### 3.6 Edit the timetable (permanent changes)
- **Editor:** add a slot, delete a slot, or edit its day, start time, end time, subject, type (class or lab) and **units** (this is how class or lab length is modified; the default is the value from the import).
- On **Save**, the app **asks every time**:
  - **"From today onward"**: past days keep the old timetable and the change applies from today. (Internally this creates a new timetable version with an effective date.)
  - **"Whole semester (rewrite past days)"**: the change also applies to past days.
    - Slots that were only edited keep their old marks, now under the new subject or units.
    - Slots that were deleted lose their marks. The dialog shows how many marks will be removed before the user confirms.
    - If units were reduced, extra per-unit marks are dropped (shown in the same warning).
- Re-importing a new Format X text goes through the same dialog.

### 3.7 Target percentage, bunk and attend advice

**Setting:** one global target (default 75%).

**Notation:** `a` = attended units, `t` = taken units, `P` = target percent (integer, e.g. 75), `R` = remaining units.

**A. Right-now advice (shown on every card)**
- If the current percentage is at or above the target: "You can miss the next **k** classes in a row" where `k = floor((100a − P·t) / P)`.
- If below the target: "Attend the next **x** classes in a row to reach P%" where `x = ceil((P·t − 100a) / (100 − P))`. If P = 100, then "Not reachable".

**B. Projection panel (Stats screen)**
The user picks **Overall** or a specific subject/group, and one of two modes:
1. **Until last teaching day X.** The app counts the remaining units automatically: every unit from today (unmarked ones) up to and including X, following the timetable, skipping holidays and Free periods, and including working Saturdays or Sundays the user has already added. The app also shows R.
2. **If N classes remain.** The user types N manually.

For both modes the app calculates:
- `b = floor(a + R − (P/100)·(t + R))`, using integer math: `b = floor((100a + 100R − P·(t+R)) / 100)`.
- If `b < 0`: **"Target not reachable"**. The best possible final percentage is shown: `(a + R) / (t + R)`.
- Otherwise: "You can miss up to **min(b, R)** of the **R** remaining classes" and "You must attend at least **R − min(b, R)**".
- Also shown: the final percentage if everything remaining is attended, and if everything remaining is missed.

**Assumptions the app states on screen:** projections assume all remaining classes are actually held and counted (none cancelled or OD). A short note says so under the result.

**Scope in v1:** advice runs on each card as shown (combined group, or standalone subject) and on Overall. Targets for lab parts alone are not calculated.

### 3.8 Backup
- **Export:** downloads one JSON file (`attendance-backup-YYYY-MM-DD.json`) with everything: settings, timetable versions, overrides, holidays, records.
- **Import:** pick a backup file, see a summary (dates, number of records), then confirm. Import **replaces** the current data.
- A gentle reminder appears after 14 days without an export.
- Why this matters: browser data can be cleared, and some phones remove stored data for sites unused for a long time. Backup is the safety net until sync is added.

---

## 4. Format X and the AI prompt

### 4.1 Format X

```
TIMETABLE_V1
DAY | START-END | SUBJECT | TYPE | UNITS
DAY | START-END | FREE
```

- `DAY`: MON, TUE, WED, THU, FRI, SAT, SUN.
- `START-END`: 24-hour `HH:MM-HH:MM`.
- `SUBJECT`: short name, written identically every time it appears.
- `TYPE`: `class` or `lab`.
- `UNITS`: whole number, how many class periods the slot lasts.
- `FREE` lines have only 3 fields.

**Example**

```
TIMETABLE_V1
MON | 09:00-10:00 | DSA | class | 1
MON | 10:00-11:00 | Maths | class | 1
MON | 11:00-12:00 | FREE
MON | 14:00-16:00 | DSA | lab | 2
TUE | 09:00-10:00 | English | class | 1
TUE | 10:00-11:00 | Physics | class | 1
```

### 4.2 Prompt text (shown in the app behind "Copy AI prompt")

```
I am attaching my college class timetable (image, PDF or text).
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
MON | 14:00-16:00 | DSA | lab | 2
```

---

## 5. Data model (stored on the device)

All data is stored as a single JSON object in the browser (`localStorage`), saved after every change. The amount of data is small, so nothing heavier is needed.

```
{
  "settings": {
    "targetPct": 75,
    "autoPresent": { "enabled": true, "time": "17:00" },
    "semesterStart": "2026-07-20",
    "lastTeachingDay": "2026-12-18"
  },
  "timetableVersions": [
    {
      "effectiveFrom": "2026-07-20",
      "slots": [
        { "id": "s1", "day": "MON", "start": "09:00", "end": "10:00",
          "subject": "DSA", "type": "class", "units": 1, "free": false }
      ]
    }
  ],
  "workingDays": {
    "2026-08-22": { "follow": "MON" }
  },
  "holidays": [
    { "from": "2026-10-20", "to": "2026-10-22", "label": "Festival" }
  ],
  "substitutions": {
    "2026-09-03|s1": { "subject": "Maths", "type": "class" }
  },
  "records": {
    "2026-09-03|s1": {
      "units": ["P"],
      "note": "",
      "auto": false
    }
  }
}
```

- A **record's** `units` array has one entry per unit: `"P"`, `"A"`, `"OD"`, `"C"` or `null` (unmarked). A 2-unit block has 2 entries.
- A working day with custom slots stores them as `{ "slots": [ ... ] }` instead of `follow`.
- The timetable for any date is the version with the latest `effectiveFrom` on or before that date, then adjusted by working-day and substitution entries.

---

## 6. Technical plan (kept simple)

- **One web app:** a single `index.html` (HTML, CSS and JavaScript together) plus a small `manifest.json` and `service-worker.js` so it can be installed and used offline.
- **No backend, no database server, no login in v1.**
- **Hosting:** a PWA must be served over https to be installable on a phone. Free options are GitHub Pages or Netlify. Opening the file directly from the phone storage will not give "Add to Home Screen".
- **Install:** open the link on the phone, then use "Add to Home Screen". On a laptop, open the same link.
- **Dates:** store all dates as `YYYY-MM-DD` strings (local time) to avoid timezone bugs.
- **Safe to test:** the app has a "load sample timetable" option in Settings for testing, which is removed or hidden later.

---

## 7. Build order (each step is testable on its own)

1. **Parser:** paste Format X, show the preview and errors. Test with the example and with 3 deliberately broken inputs.
2. **Today screen:** list classes for a date, mark P / A / OD / C, notes, Split, mark-whole-day with Undo.
3. **Stats:** percentages (2 decimals), group cards (DSA + lab split), overall.
4. **Holidays and working days:** weekends, extra holidays, working Saturday.
5. **Substitution (one day) and the timetable editor** with the "ask every time" dialog and versioning.
6. **Weekly visual grid.**
7. **Auto-present** (a rule applied in the calculations, no background job).
8. **Target advice and projection panel.**
9. **Backup export and import, setup wizard, polish.**

**Tip for building with an AI:** give it this whole file, ask for one step at a time, and test after each step before moving on. Because you know C++, the data model and the formulas in 3.7 will look familiar (structs, arrays, loops, integer math).

---

## 8. Out of scope for v1 (possible later)

- Login and sync across devices (e.g. Supabase or Firebase). The data model above is already JSON, so it can be uploaded later.
- Notifications at 5 PM, or marks stored at exactly 5 PM while the app is closed (needs a native app wrapper, or a server together with login and sync).
- Extra or makeup classes that are not in the timetable.
- Different target per subject, and separate targets for lab parts.
- Multiple semesters, graphs, calendar heat-map, dark mode, sharing.

---

## 9. Assumptions to confirm

1. Cancelled classes are excluded from the total, just like OD.
2. Auto-present is a rule (unmarked classes past the cutoff count as Present), so it applies to all days since the semester start, even if the app was not opened.
3. A holiday added on a day with existing marks keeps the marks but ignores them.
4. Projections assume no future class will be cancelled or OD.
5. The target applies to the combined group (DSA + lab), not to the lab alone.
