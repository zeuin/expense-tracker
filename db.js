const { Pool } = require("pg");

// The address of the database (with its password) comes from outside the code
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is missing");
  process.exit(1);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Keeps the server running if an idle database connection is closed
pool.on("error", (err) => console.error("Database error:", err.message));

// Creates the table the first time
async function setup() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      date TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      amount_cents INTEGER NOT NULL
    )
  `);
}

module.exports = { pool, setup };
