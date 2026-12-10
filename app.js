import { load, save } from "./store.js";
import { todayDateStr } from "./logic.js";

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

const screenEl = document.getElementById("screen");
const tabButtons = Array.from(document.querySelectorAll(".tab-btn"));

function renderScreen() {
  const tab = TABS[activeTab] || TABS.today;
  const today = todayDateStr();

  screenEl.innerHTML = `
    <header class="screen-header">
      <p class="eyebrow">${tab.eyebrow}</p>
      <h1 class="screen-title">${tab.title}</h1>
    </header>
    <section class="card">
      <h2 class="card-title">${tab.cardTitle}</h2>
      <p class="muted">${tab.body}</p>
      <p class="muted num" style="margin-top: 8px; font-size: 13px;">
        Local date: ${today} · Target: ${state.target}%
      </p>
    </section>
  `;

  for (const btn of tabButtons) {
    const isCurrent = btn.dataset.tab === activeTab;
    btn.setAttribute("aria-pressed", String(isCurrent));
  }
}

for (const btn of tabButtons) {
  btn.addEventListener("click", () => {
    const nextTab = btn.dataset.tab;
    if (!nextTab || !TABS[nextTab]) return;
    activeTab = nextTab;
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