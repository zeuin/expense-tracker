const router = require("express").Router();
const { pool } = require("../db");
const { buildFilter } = require("./filters");

// Postgres sends SUM and COUNT back as text, so turn them into numbers
function toNumbers(rows) {
  return rows.map((row) => ({
    label: row.label,
    total_cents: Number(row.total_cents),
  }));
}

router.get("/", async (req, res) => {
  const filter = buildFilter(req.query);
  if (filter.error) return res.status(400).json({ error: filter.error });

  const from = " FROM expenses WHERE " + filter.where;
  const p = filter.params;

  const totals = await pool.query(
    "SELECT COALESCE(SUM(amount_cents), 0) AS total_cents, COUNT(*) AS count, MIN(date) AS first_date, MAX(date) AS last_date" +
      from,
    p,
  );
  const category = await pool.query(
    "SELECT MIN(category) AS label, SUM(amount_cents) AS total_cents" +
      from +
      " GROUP BY LOWER(category) ORDER BY total_cents DESC",
    p,
  );
  const daily = await pool.query(
    "SELECT date AS label, SUM(amount_cents) AS total_cents" +
      from +
      " GROUP BY date ORDER BY date DESC",
    p,
  );
  const monthly = await pool.query(
    "SELECT substr(date, 1, 7) AS label, SUM(amount_cents) AS total_cents" +
      from +
      " GROUP BY substr(date, 1, 7) ORDER BY label DESC",
    p,
  );

  const row = totals.rows[0];
  res.json({
    total_cents: Number(row.total_cents),
    count: Number(row.count),
    first_date: row.first_date,
    last_date: row.last_date,
    category: toNumbers(category.rows),
    daily: toNumbers(daily.rows),
    monthly: toNumbers(monthly.rows),
  });
});

module.exports = router;
