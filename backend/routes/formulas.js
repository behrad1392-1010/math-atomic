// routes/formulas.js - مدیریت فرمولهای ریاضی (فرمولها فقط در صورت تأیید معلم قابل مشاهدهاند)
const express = require("express");
const { db } = require("../db");
const { requireTeacher, optionalTeacher } = require("../middleware/auth");

const router = express.Router();

function clean(value, max = 2000) {
  return String(value ?? "").trim().slice(0, max);
}

function parseBool(value, fallback = false) {
  if (value === undefined || value === null) return fallback;
  return ["1", "true", "on", "yes"].includes(String(value).toLowerCase());
}

function shape(row) {
  return { ...row, id: Number(row.id) };
}

// انواع مجاز تست (کلاینت بر اساس اینها فرم تست را میسازد)
const TEST_TYPES = [
  "circle-area",
  "circle-perf",
  "rect-area",
  "triangle-area",
  "pythagoras",
  "heron",
  "sphere-volume",
  "cube-volume",
  "cylinder-volume",
  "quadratic",
  "ext-angle",
];

// GET /api/formulas — عمومی؛ بدون توکن فقط فرمولهای تأییدشده؛ با توکن معلم همه
router.get("/", optionalTeacher, async (req, res) => {
  try {
    // بدون توکن فقط confirmed؛ با توکن معلم همه
    let rows;
    if (req.teacher) {
      rows = req.query.classId
        ? await db.all("SELECT * FROM formulas WHERE class_id = ? ORDER BY id", [Number(req.query.classId)])
        : await db.all("SELECT * FROM formulas ORDER BY id");
    } else {
      rows = req.query.classId
        ? await db.all("SELECT * FROM formulas WHERE class_id = ? AND status = 'confirmed' ORDER BY id", [Number(req.query.classId)])
        : await db.all("SELECT * FROM formulas WHERE status = 'confirmed' ORDER BY id");
    }
    res.json({ formulas: rows.map(shape) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "خطا در دریافت فرمولها" });
  }
});

// POST /api/formulas — فقط معلم؛ confirmed را از پارامتر جدا میکند
router.post("/", requireTeacher, async (req, res) => {
  const classId = Number(req.body.classId);
  const formula = clean(req.body.formula, 2000);
  if (!classId || !Number.isInteger(classId)) return res.status(400).json({ error: "کلاس را انتخاب کنید" });
  if (!formula) return res.status(400).json({ error: "متن فرمول الزامی است" });

  const classRow = await db.get("SELECT id FROM math_classes WHERE id = ?", [classId]);
  if (!classRow) return res.status(400).json({ error: "کلاس پیدا نشد" });

  const status = parseBool(req.body.confirmed, false) ? "confirmed" : "pending";
  const proof = clean(req.body.proof, 8000);
  const testType = String(req.body.test_type || "");
  if (testType && !TEST_TYPES.includes(testType)) {
    return res.status(400).json({ error: "نوع تست نامعتبر است" });
  }
  try {
    const result = await db.run(
      "INSERT INTO formulas (class_id, formula, explanation, proof, test_type, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [classId, formula, clean(req.body.explanation, 2000), proof, testType, status, new Date().toISOString()]
    );
    const row = await db.get("SELECT * FROM formulas WHERE id = ?", [Number(result.lastInsertRowid)]);
    res.status(201).json({ formula: shape(row) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "خطا در ذخیره فرمول" });
  }
});

// PATCH /api/formulas/:id — فقط معلم؛ میتوان status را هم تغییر داد
router.patch("/:id", requireTeacher, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await db.get("SELECT * FROM formulas WHERE id = ?", [id]);
  if (!existing) return res.status(404).json({ error: "فرمول پیدا نشد" });

  const updates = [];
  const values = [];
  if (req.body.formula !== undefined) {
    const formula = clean(req.body.formula, 2000);
    if (!formula) return res.status(400).json({ error: "متن فرمول نمی‌تواند خالی باشد" });
    updates.push("formula = ?");
    values.push(formula);
  }
  if (req.body.explanation !== undefined) {
    updates.push("explanation = ?");
    values.push(clean(req.body.explanation, 2000));
  }
  if (req.body.proof !== undefined) {
    updates.push("proof = ?");
    values.push(clean(req.body.proof, 8000));
  }
  if (req.body.test_type !== undefined) {
    const testType = String(req.body.test_type || "");
    if (testType && !TEST_TYPES.includes(testType)) {
      return res.status(400).json({ error: "نوع تست نامعتبر است" });
    }
    updates.push("test_type = ?");
    values.push(testType);
  }
  if (req.body.status !== undefined) {
    const status = String(req.body.status);
    if (!["pending", "confirmed"].includes(status)) return res.status(400).json({ error: "status نامعتبر است (pending یا confirmed)" });
    updates.push("status = ?");
    values.push(status);
  }
  if (!updates.length) return res.status(400).json({ error: "هیچ تغییری برای ذخیره ارسال نشده است" });

  try {
    values.push(id);
    await db.run(`UPDATE formulas SET ${updates.join(", ")} WHERE id = ?`, values);
    const row = await db.get("SELECT * FROM formulas WHERE id = ?", [id]);
    res.json({ formula: shape(row) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "خطا در ویرایش فرمول" });
  }
});

// DELETE /api/formulas/:id — فقط معلم
router.delete("/:id", requireTeacher, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await db.get("SELECT id FROM formulas WHERE id = ?", [id]);
  if (!existing) return res.status(404).json({ error: "فرمول پیدا نشد" });
  try {
    await db.run("DELETE FROM formulas WHERE id = ?", [id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "خطا در حذف فرمول" });
  }
});

module.exports = router;
