const router = require("express").Router();
const { pool } = require("../db");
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
  "INSERT INTO expenses (date, description, category, amount_cents) VALUES ($1, $2, $3, $4) RETURNING id";

// Add an expense
router.post("/", async (req, res) => {
  const result = checkExpense(req.body || {});
  if (result.error) return res.status(400).json({ error: result.error });

  const info = await pool.query(insertSql, [
    result.date,
    result.description,
    result.category,
    result.amount_cents,
  ]);
  res.status(201).json({ id: info.rows[0].id });
});

// List expenses, newest first (filters: start, end, q, category)
router.get("/", async (req, res) => {
  const filter = buildFilter(req.query);
  if (filter.error) return res.status(400).json({ error: filter.error });

  const sql =
    "SELECT * FROM expenses WHERE " +
    filter.where +
    " ORDER BY date DESC, id DESC";
  const info = await pool.query(sql, filter.params);
  res.json(info.rows);
});

// Every category in use (for the "All categories" dropdown)
router.get("/categories", async (req, res) => {
  const sql =
    "SELECT MIN(category) AS name FROM expenses GROUP BY LOWER(category) ORDER BY name";
  const info = await pool.query(sql);
  res.json(info.rows);
});

// Download a backup of every expense
router.get("/export", async (req, res) => {
  const info = await pool.query(
    "SELECT date, description, category, amount_cents FROM expenses ORDER BY date, id",
  );
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="tally-expenses.json"',
  );
  res.json(info.rows);
});

// Restore from a backup file (rows that fail the checks are skipped)
router.post("/import", async (req, res) => {
  const rows = req.body;
  if (!Array.isArray(rows)) {
    return res
      .status(400)
      .json({ error: "The file must contain a list of expenses" });
  }

  let added = 0;
  let skipped = 0;

  // A transaction saves all the rows together, or none if something breaks.
  // It must use one single connection (client) from start to end.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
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
      await client.query(insertSql, [
        result.date,
        result.description,
        result.category,
        result.amount_cents,
      ]);
      added++;
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  res.json({ added, skipped });
});

// Change an expense
router.put("/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id))
    return res.status(400).json({ error: "Bad expense id" });

  const result = checkExpense(req.body || {});
  if (result.error) return res.status(400).json({ error: result.error });

  const sql =
    "UPDATE expenses SET date = $1, description = $2, category = $3, amount_cents = $4 WHERE id = $5";
  const info = await pool.query(sql, [
    result.date,
    result.description,
    result.category,
    result.amount_cents,
    id,
  ]);
  if (info.rowCount === 0)
    return res.status(404).json({ error: "Expense not found" });
  res.json({ id });
});

// Delete an expense
router.delete("/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id))
    return res.status(400).json({ error: "Bad expense id" });

  const info = await pool.query("DELETE FROM expenses WHERE id = $1", [id]);
  if (info.rowCount === 0)
    return res.status(404).json({ error: "Expense not found" });
  res.json({ id });
});

module.exports = router;
