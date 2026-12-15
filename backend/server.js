// server.js — Express + SQLite (همان الگوی پروژههای قبلی)
require("dotenv").config();
const path = require("path");
const express = require("express");
const cors = require("cors");

const { db, initDb } = require("./db");
const authRoutes = require("./routes/auth");
const classRoutes = require("./routes/classes");
const formulaRoutes = require("./routes/formulas");

if (!process.env.JWT_SECRET || !process.env.TEACHER_PIN) {
  console.error("تنظیمات اولیه لازم است: JWT_SECRET و TEACHER_PIN (از .env.example کپی کنید)");
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 4100;

const configuredOrigins = (process.env.FRONTEND_ORIGIN || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const allowedOrigins = configuredOrigins.length ? configuredOrigins : "*";

app.set("trust proxy", 1);
app.use(cors({ origin: allowedOrigins, methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization"] }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", async (req, res) => {
  try {
    await db.get("SELECT 1 AS ok");
    res.json({ ok: true, message: "سلام! خوش آمدید" });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/classes", classRoutes);
app.use("/api/formulas", formulaRoutes);

// صفحه اصلی و فایلهای عمومی (هم از ریشه برای GitHub Pages-شکل، هم از /public)
const publicDir = path.join(__dirname, "..", "public");
app.use("/public", express.static(publicDir));
app.use(express.static(publicDir));

app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "JSON معتبر لازم است" });
  }
  console.error("Error:", err);
  res.status(500).json({ error: "خطای سرور" });
});

    initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log("کهکشان ریاضی در حال اجراست");
      console.log(`   آدرس: http://localhost:${PORT}`);
      console.log(`   سلامت: http://localhost:${PORT}/api/health`);
    });
  })
  .catch((err) => {
    console.error("خطا در راهاندازی دیتابیس:", err);
    process.exit(1);
  });
