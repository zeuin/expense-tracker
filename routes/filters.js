// Shared by the list and reports routes.
// Turns ?start=&end=&q=&category= into the WHERE part of an SQL query.

function isRealDate(text) {
  const d = new Date(text);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(text) &&
    !isNaN(d) &&
    d.toISOString().slice(0, 10) === text
  );
}

// Returns { error } or { where, params }
function buildFilter(query) {
  const start = String(query.start || "");
  const end = String(query.end || "");
  const q = String(query.q || "").trim();
  const category = String(query.category || "").trim();

  if ((start && !isRealDate(start)) || (end && !isRealDate(end))) {
    return { error: "Start and end must be real dates like 2026-11-30" };
  }
  if (start && end && start > end) {
    return { error: "Start date must not be after end date" };
  }

  // only the placeholder numbers are added to the SQL text;
  // the user's values only travel in params
  let where = "date BETWEEN $1 AND $2";
  const params = [start || "0000-01-01", end || "9999-12-31"];

  if (q) {
    params.push("%" + q.replace(/[\\%_]/g, "\\$&") + "%");
    where += " AND description ILIKE $" + params.length + " ESCAPE '\\'";
  }
  if (category) {
    params.push(category);
    where += " AND LOWER(category) = LOWER($" + params.length + ")";
  }
  return { where, params };
}

module.exports = { isRealDate, buildFilter };
