const router = require("express").Router();
const db = require("../db");
const { isRealDate, buildFilter } = require("./filters");

const presets = ["Food", "Transport", "School", "Bills", "Shopping", "Other"];

// Checks one expense sent by the browser.
// Returns { error } or a clean { amount_cents, description, category, date }.
function checkExpense(body) {
  const amountText = String(body.amount ?? "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(amountText)) {
    return { error: "Amount must be a number with at most 2 decimals" };
  }
  const amount = Number(amountText);
  if (amount <= 0) return { error: "Amount must be greater than 0" };
  if (amount > 10000000) return { error: "Amount is too large" };

  const description = String(body.description ?? "").trim();
  if (description.length < 1 || description.length > 100) {
    return { error: "Description must be 1 to 100 characters" };
  }

  let category = String(body.category ?? "")
    .trim()
    .replace(/\s+/g, " ");
  if (category.length < 1 || category.length > 30) {
    return { error: "Category must be 1 to 30 characters" };
  }
  const preset = presets.find(
    (p) => p.toLowerCase() === category.toLowerCase(),
  );
  if (preset) {
    category = preset;
  } else {
    category =
      category.charAt(0).toUpperCase() + category.slice(1).toLowerCase();
  }

  const date = String(body.date ?? "");
  if (!isRealDate(date))
    return { error: "Date must be a real date like 2026-11-30" };

  return {
    amount_cents: Math.round(amount * 100),
    description,
    category,
    date,
  };
}

const insertSql =
  "INSERT INTO expenses (date, description, category, amount_cents) VALUES (?, ?, ?, ?)";

// Add an expense
router.post("/", (req, res) => {
  const result = checkExpense(req.body || {});
  if (result.error) return res.status(400).json({ error: result.error });

  const info = db
    .prepare(insertSql)
    .run(result.date, result.description, result.category, result.amount_cents);
  res.status(201).json({ id: info.lastInsertRowid });
});

// List expenses, newest first (filters: start, end, q, category)
router.get("/", (req, res) => {
  const filter = buildFilter(req.query);
  if (filter.error) return res.status(400).json({ error: filter.error });

  const sql =
    "SELECT * FROM expenses WHERE " +
    filter.where +
    " ORDER BY date DESC, id DESC";
  res.json(db.prepare(sql).all(...filter.params));
});

// Every category in use (for the "All categories" dropdown)
router.get("/categories", (req, res) => {
  const sql =
    "SELECT MIN(category) AS name FROM expenses GROUP BY LOWER(category) ORDER BY name";
  res.json(db.prepare(sql).all());
});

// Download a backup of every expense
router.get("/export", (req, res) => {
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="tally-expenses.json"',
  );
  res.json(
    db
      .prepare(
        "SELECT date, description, category, amount_cents FROM expenses ORDER BY date, id",
      )
      .all(),
  );
});

// Restore from a backup file (rows that fail the checks are skipped)
router.post("/import", (req, res) => {
  const rows = req.body;
  if (!Array.isArray(rows)) {
    return res
      .status(400)
      .json({ error: "The file must contain a list of expenses" });
  }

  const insert = db.prepare(insertSql);
  let added = 0;
  let skipped = 0;
  const importAll = db.transaction(function () {
    for (const row of rows) {
      const item = row || {};
      if (!Number.isInteger(item.amount_cents)) {
        skipped++;
        continue;
      }
      const result = checkExpense({
        ...item,
        amount: (item.amount_cents / 100).toFixed(2),
      });
      if (result.error) {
        skipped++;
        continue;
      }
      insert.run(
        result.date,
        result.description,
        result.category,
        result.amount_cents,
      );
      added++;
    }
  });
  importAll();
  res.json({ added, skipped });
});

// Change an expense
router.put("/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id))
    return res.status(400).json({ error: "Bad expense id" });

  const result = checkExpense(req.body || {});
  if (result.error) return res.status(400).json({ error: result.error });

  const sql =
    "UPDATE expenses SET date = ?, description = ?, category = ?, amount_cents = ? WHERE id = ?";
  const info = db
    .prepare(sql)
    .run(
      result.date,
      result.description,
      result.category,
      result.amount_cents,
      id,
    );
  if (info.changes === 0)
    return res.status(404).json({ error: "Expense not found" });
  res.json({ id });
});

// Delete an expense
router.delete("/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id))
    return res.status(400).json({ error: "Bad expense id" });

  const info = db.prepare("DELETE FROM expenses WHERE id = ?").run(id);
  if (info.changes === 0)
    return res.status(404).json({ error: "Expense not found" });
  res.json({ id });
});

module.exports = router;
