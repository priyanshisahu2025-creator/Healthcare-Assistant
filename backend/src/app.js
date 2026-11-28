const express = require("express");
const cors = require("cors");
const app = express();

app.use(
  cors({
    origin: "https://healthcare-assistant-frontend.vercel.app"
  })
);
app.use(express.json());

app.use("/api/auth", require("./routes/authRoutes"));
app.use("/api/analyseRoutes", require("./routes/analyseRoutes")); // Gemini
app.use("/api/risk", require("./routes/riskRoute"));              // Python risk

app.get("/", (req, res) => res.send("API Running.."));

module.exports = app;