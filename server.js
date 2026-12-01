const express = require("express");
const { setup } = require("./db");
const app = express();

app.use(express.json({ limit: "5mb" }));
app.use(express.static("public"));
app.use("/api/expenses", require("./routes/expenses"));
app.use("/api/reports", require("./routes/reports"));

// Any unexpected error comes back as { error: '...' }
app.use((err, req, res, next) => {
  console.error(err.message);
  const status = err.status || 500;
  res.status(status).json({
    error: status === 500 ? "Something went wrong on the server" : err.message,
  });
});

// The host chooses the port online. On your laptop it is 3000.
const port = process.env.PORT || 3000;

// Start the server only after the table is ready
setup()
  .then(() => {
    app.listen(port, () => console.log("running at http://localhost:" + port));
  })
  .catch((err) => {
    console.error("Could not connect to the database:", err.message);
    process.exit(1);
  });
