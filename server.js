require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

// Serve static frontend files
app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());

// Routes
app.use("/api", require("./routes/upload"));
app.use("/api", require("./routes/insights"));
app.use("/api", require("./routes/review"));

app.listen(PORT, () => {
	console.log(`Budgeting App running at http://localhost:${PORT}`);
});
