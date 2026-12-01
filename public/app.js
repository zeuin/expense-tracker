// ===== Small helpers =====
const months = [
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
  "Dec",
];
const longMonths = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const presets = ["Food", "Transport", "School", "Bills", "Shopping", "Other"];

// 12345 cents -> '₱123.45'
function money(cents) {
  return (
    "₱" +
    (cents / 100).toLocaleString("en-PH", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

// '2026-11-30' -> 'Nov 30, 2026'
function niceDate(text) {
  const parts = text.split("-");
  return months[parts[1] - 1] + " " + Number(parts[2]) + ", " + parts[0];
}

// '2026-11' -> 'Nov 2026'
function niceMonth(text) {
  const parts = text.split("-");
  return months[parts[1] - 1] + " " + parts[0];
}

// '2026-11-01' -> 'November 2026'
function longMonth(text) {
  const parts = text.split("-");
  return longMonths[parts[1] - 1] + " " + parts[0];
}

// a Date -> '2026-11-30' (using the computer's own calendar day)
function ymd(date) {
  return (
    date.getFullYear() +
    "-" +
    String(date.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(date.getDate()).padStart(2, "0")
  );
}

// Talks to the server. Always gives back { ok, data }, even if the server is down.
async function api(url, method, body) {
  try {
    const res = await fetch(url, {
      method: method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { ok: res.ok, data: await res.json() };
  } catch (err) {
    return { ok: false, data: { error: "Could not reach the server" } };
  }
}

// ===== Page state =====
let period = "month"; // 'month', 'last', 'all' or 'custom'
let expenses = []; // every expense that matches the filters
let reports = {
  total_cents: 0,
  count: 0,
  first_date: null,
  last_date: null,
  category: [],
  daily: [],
  monthly: [],
};
let journalPage = 1;
let journalSize = 5;
let tab = "category"; // 'category', 'daily' or 'monthly'
let reportSize = 5;
const reportPage = { category: 1, daily: 1, monthly: 1 };
let chartHidden = false;
let chart = null;
let latest = 0; // counts requests so an old answer can't overwrite a newer one

const startInput = document.querySelector("#start");
const endInput = document.querySelector("#end");
const filterError = document.querySelector("#filter-error");
const searchInput = document.querySelector("#search");
const categoryFilter = document.querySelector("#category-filter");

// ===== Theme =====
const themeButton = document.querySelector("#theme-btn");

function showTheme() {
  themeButton.textContent =
    document.documentElement.dataset.theme === "dark" ? "Dark" : "Light";
}

themeButton.addEventListener("click", function () {
  const next =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("theme", next);
  showTheme();
  drawChart();
});

// ===== Period (This month / Last month / All time / Custom) =====
function periodDates() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  if (period === "month")
    return {
      start: ymd(new Date(year, month, 1)),
      end: ymd(new Date(year, month + 1, 0)),
    };
  if (period === "last")
    return {
      start: ymd(new Date(year, month - 1, 1)),
      end: ymd(new Date(year, month, 0)),
    };
  if (period === "all") return { start: "", end: "" };
  return { start: startInput.value, end: endInput.value };
}

function periodLabel() {
  const range = periodDates();
  if (period === "month" || period === "last") return longMonth(range.start);
  if (period === "custom") {
    if (range.start && range.end)
      return niceDate(range.start) + " – " + niceDate(range.end);
    if (range.start) return "From " + niceDate(range.start);
    if (range.end) return "Up to " + niceDate(range.end);
    return "All time";
  }
  // all time: show the months the data covers
  if (!reports.first_date) return "All time";
  const first = reports.first_date.slice(0, 7);
  const last = reports.last_date.slice(0, 7);
  if (first === last) return longMonth(first + "-01");
  if (first.slice(0, 4) === last.slice(0, 4)) {
    return (
      months[first.slice(5) - 1] +
      "–" +
      months[last.slice(5) - 1] +
      " " +
      last.slice(0, 4)
    );
  }
  return niceMonth(first) + " – " + niceMonth(last);
}

function showPeriodTabs() {
  for (const button of document.querySelectorAll("#period-tabs button")) {
    button.classList.toggle("active", button.dataset.period === period);
  }
  // the date row shows only for "Custom range"
  document.querySelector("#custom-range").hidden = period !== "custom";
  // the other tabs fill the date boxes, so Custom range starts from them
  if (period !== "custom") {
    const range = periodDates();
    startInput.value = range.start;
    endInput.value = range.end;
    endInput.min = range.start;
  }
}

for (const button of document.querySelectorAll("#period-tabs button")) {
  button.addEventListener("click", function () {
    period = button.dataset.period;
    showPeriodTabs();
    loadAll();
  });
}

document.querySelector("#apply").addEventListener("click", function () {
  period = "custom";
  showPeriodTabs();
  loadAll();
});

document.querySelector("#clear-dates").addEventListener("click", function () {
  period = "all";
  showPeriodTabs();
  loadAll();
});

// the End date can't be earlier than the Start date
startInput.addEventListener("change", function () {
  endInput.min = startInput.value;
});

// ===== Loading data =====
async function loadAll() {
  const range = periodDates();
  if (range.start && range.end && range.start > range.end) {
    filterError.textContent = "Start date must not be after end date";
    return;
  }
  filterError.textContent = "";

  const params = new URLSearchParams({
    start: range.start,
    end: range.end,
    q: searchInput.value.trim(),
    category: categoryFilter.value,
  });
  const mine = ++latest;
  const list = await api("/api/expenses?" + params, "GET");
  const report = await api("/api/reports?" + params, "GET");
  if (mine !== latest) return; // a newer request has started, drop this answer

  if (!list.ok || !report.ok) {
    filterError.textContent = (list.ok ? report : list).data.error;
    return;
  }
  expenses = list.data;
  reports = report.data;
  journalPage = 1;
  reportPage.category = 1;
  reportPage.daily = 1;
  reportPage.monthly = 1;

  showHero();
  showJournal();
  showAnalysis();
}

// fills the "All categories" dropdown with the categories that exist
async function loadCategories() {
  const result = await api("/api/expenses/categories", "GET");
  if (!result.ok) return;
  const keep = categoryFilter.value;
  categoryFilter.length = 0;
  categoryFilter.add(new Option("All categories", ""));
  for (const row of result.data) {
    categoryFilter.add(new Option(row.name, row.name));
  }
  categoryFilter.value = keep;
}

// ===== Total =====
function showHero() {
  document.querySelector("#total").textContent = money(reports.total_cents);
  document.querySelector("#period-label").textContent = periodLabel();
  document.querySelector("#analysis-period").textContent = periodLabel();
  document.querySelector("#count").textContent =
    reports.count + (reports.count === 1 ? " expense" : " expenses");
}

// ===== Journal (the expenses table) =====
function filtersActive() {
  return searchInput.value.trim() !== "" || categoryFilter.value !== "";
}

function pageButton(text, label, disabled, active, onClick) {
  const button = document.createElement("button");
  button.textContent = text;
  button.setAttribute("aria-label", label);
  button.disabled = disabled;
  if (active) button.className = "active";
  button.addEventListener("click", onClick);
  return button;
}

// [1, 2, 3, '…', 8]: first page, last page, and the pages next to the current one
function pageList(current, pages) {
  const list = [];
  for (let n = 1; n <= pages; n++) {
    if (n === 1 || n === pages || Math.abs(n - current) <= 1) {
      list.push(n);
    } else if (list[list.length - 1] !== "…") {
      list.push("…");
    }
  }
  return list;
}

function showJournal() {
  const isEmpty = expenses.length === 0;
  document.querySelector("#journal-table").hidden = isEmpty;
  document.querySelector("#journal-pager").hidden = isEmpty;
  document.querySelector("#journal-empty").hidden = !isEmpty;

  if (isEmpty) {
    const note = document.querySelector("#journal-empty-note");
    if (searchInput.value.trim() !== "") {
      note.textContent =
        'No expenses match "' + searchInput.value.trim() + '".';
    } else if (categoryFilter.value !== "") {
      note.textContent =
        'No expenses in "' + categoryFilter.value + '" for this period.';
    } else {
      note.textContent = "No expenses in this period.";
    }
    document.querySelector("#clear-filters").hidden = !filtersActive();
    return;
  }

  const pages = Math.ceil(expenses.length / journalSize);
  if (journalPage > pages) journalPage = pages;
  const first = (journalPage - 1) * journalSize;
  const shown = expenses.slice(first, first + journalSize);

  const body = document.querySelector("#journal-body");
  body.textContent = "";
  for (const e of shown) {
    const tr = document.createElement("tr");

    const dateCell = document.createElement("td");
    dateCell.className = "date";
    dateCell.textContent = niceDate(e.date);

    const desc = document.createElement("td");
    desc.className = "desc";
    desc.textContent = e.description;
    desc.title = e.description;

    const cat = document.createElement("td");
    const pill = document.createElement("span");
    pill.className = "pill";
    pill.textContent = e.category;
    cat.appendChild(pill);

    const amountCell = document.createElement("td");
    amountCell.className = "num";
    amountCell.textContent = money(e.amount_cents);

    const actions = document.createElement("td");
    actions.className = "num";
    const editButton = document.createElement("button");
    editButton.className = "row-btn";
    editButton.textContent = "Edit";
    editButton.addEventListener("click", function () {
      openEdit(e);
    });
    const deleteButton = document.createElement("button");
    deleteButton.className = "row-btn danger";
    deleteButton.textContent = "Delete";
    deleteButton.addEventListener("click", function () {
      deleteExpense(e);
    });
    actions.append(editButton, deleteButton);

    tr.append(dateCell, desc, cat, amountCell, actions);
    body.appendChild(tr);
  }

  document.querySelector("#journal-showing").textContent =
    first + 1 + "–" + (first + shown.length) + " of " + expenses.length;

  const nav = document.querySelector("#journal-pages");
  nav.textContent = "";
  nav.appendChild(
    pageButton("‹", "Previous page", journalPage <= 1, false, function () {
      journalPage--;
      showJournal();
    }),
  );
  for (const n of pageList(journalPage, pages)) {
    if (n === "…") {
      const dots = document.createElement("span");
      dots.textContent = "…";
      nav.appendChild(dots);
    } else {
      nav.appendChild(
        pageButton(n, "Page " + n, false, n === journalPage, function () {
          journalPage = n;
          showJournal();
        }),
      );
    }
  }
  nav.appendChild(
    pageButton("›", "Next page", journalPage >= pages, false, function () {
      journalPage++;
      showJournal();
    }),
  );
}

let searchTimer;
searchInput.addEventListener("input", function () {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadAll, 250); // wait until typing pauses
});
categoryFilter.addEventListener("change", loadAll);
document.querySelector("#clear-filters").addEventListener("click", function () {
  searchInput.value = "";
  categoryFilter.value = "";
  loadAll();
});
document
  .querySelector("#journal-size")
  .addEventListener("change", function (e) {
    journalSize = Number(e.target.value);
    journalPage = 1;
    showJournal();
  });

// ===== Analysis (the three reports) =====
function showAnalysisTabs() {
  for (const button of document.querySelectorAll("#analysis-tabs button")) {
    button.classList.toggle("active", button.dataset.tab === tab);
  }
}

function showAnalysis() {
  const isEmpty = reports.count === 0;
  document.querySelector("#analysis-empty").hidden = !isEmpty;
  document.querySelector("#analysis-body").hidden = isEmpty;
  document.querySelector("#analysis-empty-note").textContent = filtersActive()
    ? "Clear your filters to see your spending breakdown."
    : "Add an expense, or pick a wider period, to see your spending breakdown.";
  document.querySelector("#hide-chart").textContent = chartHidden
    ? "Show chart"
    : "Hide chart";
  if (isEmpty) {
    drawChart();
    return;
  }

  const headings = { category: "Category", daily: "Date", monthly: "Month" };
  const titles = {
    category: "Spending by category",
    daily: "Spending by day",
    monthly: "Spending by month",
  };
  const rows = reports[tab];
  const pages = Math.max(1, Math.ceil(rows.length / reportSize));
  if (reportPage[tab] > pages) reportPage[tab] = pages;
  const first = (reportPage[tab] - 1) * reportSize;
  const shown = rows.slice(first, first + reportSize);

  document.querySelector("#report-head").textContent = headings[tab];
  document.querySelector("#chart-title").textContent = titles[tab];
  document.querySelector("#chart-caption").textContent =
    "All " +
    reports.count +
    " filtered expenses · not limited to the journal page";
  document.querySelector("#chart-col").hidden = chartHidden;
  document
    .querySelector("#analysis-body")
    .classList.toggle("no-chart", chartHidden);

  const body = document.querySelector("#report-body");
  body.textContent = "";
  for (const row of shown) {
    let label = row.label;
    if (tab === "daily") label = niceDate(row.label);
    if (tab === "monthly") label = niceMonth(row.label);

    const tr = document.createElement("tr");
    const labelCell = document.createElement("td");
    labelCell.textContent = label;
    const totalCell = document.createElement("td");
    totalCell.className = "num";
    totalCell.textContent = money(row.total_cents);
    tr.append(labelCell, totalCell);
    body.appendChild(tr);
  }

  document.querySelector("#report-total").textContent = money(
    reports.total_cents,
  );
  document.querySelector("#report-showing").textContent =
    first + 1 + "–" + (first + shown.length) + " of " + rows.length;
  document.querySelector("#report-prev").disabled = reportPage[tab] <= 1;
  document.querySelector("#report-next").disabled = reportPage[tab] >= pages;

  drawChart();
}

for (const button of document.querySelectorAll("#analysis-tabs button")) {
  button.addEventListener("click", function () {
    tab = button.dataset.tab;
    showAnalysisTabs();
    showAnalysis();
  });
}
document.querySelector("#hide-chart").addEventListener("click", function () {
  chartHidden = !chartHidden;
  showAnalysis();
});
document.querySelector("#report-size").addEventListener("change", function (e) {
  reportSize = Number(e.target.value);
  reportPage.category = 1;
  reportPage.daily = 1;
  reportPage.monthly = 1;
  showAnalysis();
});
document.querySelector("#report-prev").addEventListener("click", function () {
  reportPage[tab]--;
  showAnalysis();
});
document.querySelector("#report-next").addEventListener("click", function () {
  reportPage[tab]++;
  showAnalysis();
});

// ===== Chart =====
function css(variable) {
  return getComputedStyle(document.documentElement)
    .getPropertyValue(variable)
    .trim();
}

function peso(value) {
  return "₱" + value.toLocaleString("en-PH");
}

// '2026-11-26' -> the Monday of that week, '2026-11-23'
function weekStart(text) {
  const d = new Date(text + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function drawChart() {
  if (chart) {
    chart.destroy();
    chart = null;
  }
  if (chartHidden || reports.count === 0) return;
  if (typeof Chart === "undefined") {
    document.querySelector("#chart-caption").textContent =
      "The chart could not load. Check your internet connection and refresh.";
    return;
  }

  // read the colors from the CSS so the chart follows light and dark mode
  Chart.defaults.color = css("--muted");
  Chart.defaults.borderColor = css("--border");
  const strong = css("--chart-strong");
  const light = css("--chart-light");
  const rows = reports[tab];
  let config;

  if (tab === "category") {
    const values = rows.map((r) => r.total_cents / 100);
    config = {
      type: "bar",
      data: {
        labels: rows.map((r) => r.label),
        datasets: [
          {
            data: values,
            backgroundColor: values.map((v, i) => (i === 0 ? strong : light)),
            borderRadius: 8,
          },
        ],
      },
      options: {
        indexAxis: "y",
        scales: {
          x: { ticks: { callback: peso } },
          y: { grid: { display: false } },
        },
      },
    };
  }

  if (tab === "monthly") {
    const list = rows.slice().reverse(); // oldest first
    const values = list.map((r) => r.total_cents / 100);
    config = {
      type: "bar",
      data: {
        labels: list.map((r) => niceMonth(r.label)),
        datasets: [
          {
            data: values,
            backgroundColor: values.map((v, i) =>
              i === values.length - 1 ? strong : light,
            ),
            borderRadius: 8,
          },
        ],
      },
      options: {
        scales: {
          y: { ticks: { callback: peso } },
          x: { grid: { display: false } },
        },
      },
    };
  }

  if (tab === "daily") {
    const list = rows.slice().reverse(); // oldest first
    const days =
      (new Date(rows[0].label) - new Date(rows[rows.length - 1].label)) /
      86400000;
    const weekly = days > 90; // long ranges are grouped by week

    const totals = {};
    for (const r of list) {
      const key = weekly ? weekStart(r.label) : r.label;
      totals[key] = (totals[key] || 0) + r.total_cents;
    }

    config = {
      type: "line",
      data: {
        labels: Object.keys(totals).map(
          (k) => (weekly ? "Week of " : "") + niceDate(k),
        ),
        datasets: [
          {
            data: Object.values(totals).map((c) => c / 100),
            borderColor: strong,
            backgroundColor: strong,
            borderWidth: 3,
            pointRadius: 4,
          },
        ],
      },
      options: {
        scales: {
          y: { beginAtZero: true, ticks: { callback: peso } },
          x: { grid: { display: false } },
        },
      },
    };
  }

  config.options.maintainAspectRatio = false;
  config.options.plugins = {
    legend: { display: false },
    tooltip: {
      callbacks: { label: (ctx) => money(Math.round(ctx.raw * 100)) },
    },
  };
  chart = new Chart(document.querySelector("#chart-canvas"), config);
}

// ===== Toast (small message at the bottom left) =====
const toast = document.querySelector("#toast");
const undoButton = document.querySelector("#undo");
let toastTimer;
let undoData = null;

function showToast(message, undo) {
  document.querySelector("#toast-text").textContent = message;
  undoData = undo || null;
  undoButton.hidden = !undo;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    toast.hidden = true;
  }, 6000);
}

undoButton.addEventListener("click", async function () {
  const body = undoData;
  undoData = null;
  toast.hidden = true;
  if (!body) return;
  await api("/api/expenses", "POST", body); // adds the deleted expense back
  loadAll();
  loadCategories();
});

const confirmDialog = document.querySelector("#confirm-dialog");
let deleting = null; // the expense waiting for a yes or no

// the Delete button in the journal calls this: it only opens the popup
function deleteExpense(e) {
  deleting = e;
  document.querySelector("#confirm-text").textContent =
    e.description + " · " + money(e.amount_cents);
  confirmDialog.showModal();
}

document
  .querySelector("#confirm-cancel")
  .addEventListener("click", function () {
    confirmDialog.close();
  });

// the popup's Delete button does the real delete
document
  .querySelector("#confirm-ok")
  .addEventListener("click", async function () {
    confirmDialog.close();
    const e = deleting;
    const result = await api("/api/expenses/" + e.id, "DELETE");
    if (!result.ok) {
      showToast(result.data.error);
      return;
    }
    showToast("Expense deleted", {
      amount: (e.amount_cents / 100).toFixed(2),
      description: e.description,
      category: e.category,
      date: e.date,
    });
    loadAll();
    loadCategories();
  });

// ===== Export / import =====
const importFile = document.querySelector("#import-file");

document.querySelector("#import-btn").addEventListener("click", function () {
  importFile.click();
});

importFile.addEventListener("change", async function () {
  const file = importFile.files[0];
  importFile.value = "";
  if (!file) return;

  let rows;
  try {
    rows = JSON.parse(await file.text());
  } catch (err) {
    showToast("That file is not valid JSON");
    return;
  }
  const result = await api("/api/expenses/import", "POST", rows);
  if (!result.ok) {
    showToast(result.data.error);
    return;
  }
  showToast(
    "Imported " +
      result.data.added +
      " expenses (" +
      result.data.skipped +
      " skipped)",
  );
  loadAll();
  loadCategories();
});

// ===== Add / edit dialog =====
const dialog = document.querySelector("#dialog");
const form = document.querySelector("#add-form");
const amount = document.querySelector("#amount");
const description = document.querySelector("#description");
const counter = document.querySelector("#counter");
const category = document.querySelector("#category");
const custom = document.querySelector("#custom");
const dateInput = document.querySelector("#date");
const formError = document.querySelector("#form-error");
const saveButton = document.querySelector("#save");
const againButton = document.querySelector("#save-again");
let editingId = null; // null = adding a new expense

function showCustomBox() {
  custom.hidden = category.value !== "Other";
}

function updateCounter() {
  const length = description.value.length;
  counter.hidden = length < 80;
  counter.textContent = length + "/100";
  counter.className = length >= 100 ? "full" : "";
}

// shows (or clears) the red message under each field
function showErrors(errors) {
  for (const key of ["amount", "description", "category", "date"]) {
    const message = errors[key] || "";
    document.querySelector("#" + key + "-error").textContent = message;
    document
      .querySelector("#field-" + key)
      .classList.toggle("invalid", message !== "");
  }
}

// gets the dialog ready after its fields have been filled
function prepareDialog() {
  showCustomBox();
  updateCounter();
  showErrors({});
  formError.textContent = "";
  document.querySelector("#dialog-title").textContent =
    editingId === null ? "Add expense" : "Edit expense";
  saveButton.textContent = editingId === null ? "Save expense" : "Save changes";
}

function openAdd() {
  editingId = null;
  form.reset();
  dateInput.value = new Date().toLocaleDateString("en-CA"); // today as YYYY-MM-DD
  prepareDialog();
  dialog.showModal();
  amount.focus();
}

function openEdit(e) {
  editingId = e.id;
  form.reset();
  amount.value = (e.amount_cents / 100).toFixed(2);
  description.value = e.description;
  if (presets.includes(e.category) && e.category !== "Other") {
    category.value = e.category;
    custom.value = "";
  } else {
    category.value = "Other";
    custom.value = e.category;
  }
  dateInput.value = e.date;
  prepareDialog();
  dialog.showModal();
  amount.focus();
}

// after "Save & add another": empty form again, same category and date
function nextOne() {
  editingId = null;
  amount.value = "";
  description.value = "";
  prepareDialog();
  amount.focus();
}

function checkForm(body) {
  const errors = {};
  if (body.amount === "" || Number(body.amount) < 0.01) {
    errors.amount = "Enter an amount of at least ₱0.01";
  } else if (!/^\d+(\.\d{1,2})?$/.test(body.amount)) {
    errors.amount = "Use at most 2 decimals, like 150.00";
  } else if (Number(body.amount) > 10000000) {
    errors.amount = "Amount is too large (max ₱10,000,000)";
  }
  if (body.description === "") errors.description = "Tell us what it was for";
  if (body.category === "") errors.category = "Enter a category name";
  if (!body.date) errors.date = "Pick a date";
  return errors;
}

async function save(another) {
  const body = {
    amount: amount.value,
    description: description.value.trim(),
    category: category.value === "Other" ? custom.value.trim() : category.value,
    date: dateInput.value,
  };

  formError.textContent = "";
  const errors = checkForm(body);
  showErrors(errors);
  if (Object.keys(errors).length > 0) return;

  saveButton.disabled = true;
  againButton.disabled = true;
  let result;
  if (editingId === null) {
    result = await api("/api/expenses", "POST", body);
  } else {
    result = await api("/api/expenses/" + editingId, "PUT", body);
  }
  saveButton.disabled = false;
  againButton.disabled = false;

  if (!result.ok) {
    formError.textContent = result.data.error;
    return;
  }
  loadAll();
  loadCategories();
  if (another) {
    nextOne();
  } else {
    dialog.close();
  }
}

document.querySelector("#add-btn").addEventListener("click", openAdd);
document.querySelector("#cancel").addEventListener("click", function () {
  dialog.close();
});
document.querySelector("#close-x").addEventListener("click", function () {
  dialog.close();
});
againButton.addEventListener("click", function () {
  save(true);
});
form.addEventListener("submit", function (e) {
  e.preventDefault();
  save(false);
});

// block "-", "+", "e" in the amount box and strip a pasted minus
amount.addEventListener("keydown", function (e) {
  if (["-", "+", "e", "E"].includes(e.key)) e.preventDefault();
});
amount.addEventListener("input", function () {
  if (amount.value.includes("-")) amount.value = amount.value.replace("-", "");
});

description.addEventListener("input", updateCounter);
description.addEventListener("keydown", function (e) {
  if (e.key === "Enter") {
    // Enter saves instead of adding a new line
    e.preventDefault();
    form.requestSubmit();
  }
});

category.addEventListener("change", showCustomBox);

// ===== Start =====
showTheme();
showPeriodTabs();
showAnalysisTabs();
loadCategories();
loadAll();
