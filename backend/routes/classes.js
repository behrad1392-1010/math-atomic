// routes/classes.js - مدیریت کلاسهای ریاضی
const express = require("express");
const { db } = require("../db");
const { requireTeacher, optionalTeacher } = require("../middleware/auth");

const router = express.Router();

function clean(value, max = 200) {
  return String(value ?? "").trim().slice(0, max);
}

function shape(row) {
  return { ...row, id: Number(row.id), active: Boolean(row.active) };
}

// GET /api/classes — عمومی؛ بدون توکن فقط کلاسهای فعال، با توکن معلم همه
router.get("/", optionalTeacher, async (req, res) => {
  try {
    const rows = req.teacher
      ? await db.all("SELECT * FROM math_classes ORDER BY id")
      : await db.all("SELECT * FROM math_classes WHERE active = 1 ORDER BY id");
    res.json({ classes: rows.map(shape) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "خطا در دریافت کلاسها" });
  }
});

// POST /api/classes — فقط معلم
router.post("/", requireTeacher, async (req, res) => {
  const name = clean(req.body.name, 120);
  if (!name) return res.status(400).json({ error: "نام کلاس الزامی است" });
  try {
    const result = await db.run(
      "INSERT INTO math_classes (name, description, active, created_at) VALUES (?, ?, 1, ?)",
      [name, clean(req.body.description, 1000), new Date().toISOString()]
    );
    const row = await db.get("SELECT * FROM math_classes WHERE id = ?", [Number(result.lastInsertRowid)]);
    res.status(201).json({ class: shape(row) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "خطا در ذخیره کلاس" });
  }
});

// PATCH /api/classes/:id — فقط معلم
router.patch("/:id", requireTeacher, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await db.get("SELECT * FROM math_classes WHERE id = ?", [id]);
  if (!existing) return res.status(404).json({ error: "کلاس پیدا نشد" });

  const updates = [];
  const values = [];
  if (req.body.name !== undefined) {
    const name = clean(req.body.name, 120);
    if (!name) return res.status(400).json({ error: "نام کلاس الزامی است" });
    updates.push("name = ?");
    values.push(name);
  }
  if (req.body.description !== undefined) {
    updates.push("description = ?");
    values.push(clean(req.body.description, 1000));
  }
  if (req.body.active !== undefined) {
    updates.push("active = ?");
    values.push(["1", "true", "on", "yes"].includes(String(req.body.active).toLowerCase()) ? 1 : 0);
  }
  if (!updates.length) return res.status(400).json({ error: "هیچ تغییری برای ذخیره ارسال نشده است" });

  try {
    values.push(id);
    await db.run(`UPDATE math_classes SET ${updates.join(", ")} WHERE id = ?`, values);
    const row = await db.get("SELECT * FROM math_classes WHERE id = ?", [id]);
    res.json({ class: shape(row) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "خطا در ویرایش کلاس" });
  }
});

// DELETE /api/classes/:id — فقط معلم (کلاس حذف میشود و فرمولهای آن هم حذف میشوند)
router.delete("/:id", requireTeacher, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await db.get("SELECT id FROM math_classes WHERE id = ?", [id]);
  if (!existing) return res.status(404).json({ error: "کلاس پیدا نشد" });
  try {
    await db.run("DELETE FROM math_classes WHERE id = ?", [id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "خطا در حذف کلاس" });
  }
});

module.exports = router;
