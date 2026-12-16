// db.js — دیتابیس دوحالتی:
//   • محلی: SQLite (بدون DATABASE_URL)
//   • Render + Neon: PostgreSQL (با DATABASE_URL)
require("dotenv").config();
const fs = require("fs");
const path = require("path");

// ---------- اسکیماها ----------
const SQLITE_SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS math_classes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    active      INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS formulas (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id    INTEGER NOT NULL REFERENCES math_classes(id) ON DELETE CASCADE,
    formula     TEXT NOT NULL,
    explanation TEXT NOT NULL DEFAULT '',
    proof       TEXT NOT NULL DEFAULT '',
    test_type   TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'pending',
    created_at  TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_classes_active ON math_classes(active);
  CREATE INDEX IF NOT EXISTS idx_formulas_class ON formulas(class_id);
  CREATE INDEX IF NOT EXISTS idx_formulas_status ON formulas(status);
`;

const PG_SCHEMA = `
  CREATE TABLE IF NOT EXISTS math_classes (
    id          SERIAL PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    active      INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS formulas (
    id          SERIAL PRIMARY KEY,
    class_id    INTEGER NOT NULL REFERENCES math_classes(id) ON DELETE CASCADE,
    formula     TEXT NOT NULL,
    explanation TEXT NOT NULL DEFAULT '',
    proof       TEXT NOT NULL DEFAULT '',
    test_type   TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'pending',
    created_at  TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_classes_active ON math_classes(active);
  CREATE INDEX IF NOT EXISTS idx_formulas_class ON formulas(class_id);
  CREATE INDEX IF NOT EXISTS idx_formulas_status ON formulas(status);
`;

// ---------- ساخت لایه دیتابیس ----------
let db;
let pgPool = null;

function toPg(sql) {
  // تبدیل placeholderهای ? به $1, $2, ... (به ترتیب ظاهر شدن)
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

if (process.env.DATABASE_URL) {
  // ===== PostgreSQL (Neon روی Render) =====
  const { Pool } = require("pg");
  pgPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  db = {
    get: async (sql, params = []) => {
      const r = await pgPool.query(toPg(sql), params);
      return r.rows[0] || null;
    },
    all: async (sql, params = []) => (await pgPool.query(toPg(sql), params)).rows,
    run: async (sql, params = []) => {
      let q = toPg(sql);
      const isInsert = /^\s*INSERT/i.test(sql) && !/\bRETURNING\b/i.test(sql);
      if (isInsert) q += " RETURNING id";
      const r = await pgPool.query(q, params);
      return {
        lastInsertRowid: isInsert ? Number(r.rows[0]?.id) : 0,
        changes: r.rowCount,
      };
    },
    exec: async (sql) => pgPool.query(sql),
  };
} else {
  // ===== SQLite محلی =====
  const dataDir = path.join(__dirname, "data");
  fs.mkdirSync(dataDir, { recursive: true });
  const sqliteDb = new (require("node:sqlite").DatabaseSync)(path.join(dataDir, "math-galaxy.sqlite"));
  sqliteDb.exec("PRAGMA foreign_keys = ON;");
  sqliteDb.exec(SQLITE_SCHEMA);
  db = {
    get: async (sql, params = []) => sqliteDb.prepare(sql).get(...params) || null,
    all: async (sql, params = []) => sqliteDb.prepare(sql).all(...params),
    run: async (sql, params = []) => {
      const result = sqliteDb.prepare(sql).run(...params);
      return { lastInsertRowid: Number(result.lastInsertRowid), changes: result.changes };
    },
    exec: async (sql) => sqliteDb.exec(sql),
  };
}

async function initDb() {
  if (pgPool) {
    await pgPool.query(PG_SCHEMA);
    // مهاجرت: ستون‌های اثبات و نوع تست
    for (const column of ["proof", "test_type"]) {
      await pgPool.query(`ALTER TABLE formulas ADD COLUMN IF NOT EXISTS ${column} TEXT NOT NULL DEFAULT ''`);
    }
  } else {
    await db.all("SELECT 1 AS ok");
    for (const column of ["proof", "test_type"]) {
      try {
        await db.exec(`ALTER TABLE formulas ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
      } catch (err) {
        if (!/duplicate column/i.test(String(err.message))) throw err;
      }
    }
  }

  // ⚠️ داده نمونه برای اولین اجرا — برای استفاده واقعی این بخش را حذف کنید
  const count = await db.get("SELECT COUNT(*) AS n FROM math_classes");
  if (Number(count.n) === 0) {
    const now = new Date().toISOString();
    // [نام, توضیح, [[فرمول, توضیح, اثبات (هر خط یک مرحله), نوع تست], ...]]
    const demo = [
      ["هندسه", "مساحت، محیط و اشکال", [
        ["A = \\pi r^2", "مساحت دایره با شعاع r",
          "شعاع r را از مرکز تا لبه در نظر بگیر\nدایره را به حلقه‌های نازک تقسیم کن\nاین حلقه‌ها را باز کن تا مثلثی با قاعده 2πr و ارتفاع r شود\nمساحت = ½ × 2πr × r = πr²",
          "circle-area"],
        ["C = 2\\pi r", "محیط دایره",
          "قطر دایره برابر d = 2r است\nمحیط دایره = π × d\nپس C = 2 × π × r",
          "circle-perf"],
        ["V = \\frac{4}{3}\\pi r^3", "حجم کره با شعاع r",
          "کره را به ورقه‌های نازک تقسیم کن\nهر ورقه تقریباً استوانه‌ای کوچک است\nجمع حجم ورقه‌ها از مرکز تا سطح = 4πr² در هر لایه\nنتیجه نهایی: V = ⁴⁄₃ πr³",
          "sphere-volume"],
        ["A = l \\times w", "مساحت مستطیل",
          "مستطیلی با طول l و عرض w در نظر بگیر\nمربع‌های ۱×۱ را در یک ردیف کنار هم بچین؛ هر ردیف w تا دارد\nتعداد ردیف‌ها برابر l است، پس تعداد کل مربع‌ها = l × w\nپس مساحت A = l × w",
          "rect-area"],
        ["V = \\frac{1}{3}\\pi r^2 h", "حجم مخروط",
          "مخروط را به ورقه‌های نازک موازی با قاعده تقسیم کن\nهر ورقه تقریباً استوانه کوچکی با شعاع r و ارتفاع dh است\nجمع حجم ورقه‌ها از نوک تا قاعده با انتگرال می‌شود ⅓πr²h\nیا تجربی: یک مخروط سه بار پر می‌کند استوانه هم‌قطر و هم‌ارتفاع خودش را\nپس V = ⅓ × π × r² × h",
          ""],
        ["A = \\frac{1}{2}d_1 d_2", "مساحت لوزی",
          "قطرهای لوزی را رسم کن؛ آن‌ها لوزی را به ۴ مثلث قائم تقسیم می‌کنند\nپا‌های هر مثلث، نصف قطرهاست: d₁/۲ و d₂/۲\nمساحت هر مثلث = ½ × (d₁/۲) × (d₂/۲) = d₁d₂ ÷ ۸\nجمع ۴ مثلث = ۴ × (d₁d₂ ÷ ۸) = ½ × d₁ × d₂",
          ""],
      ]],
      ["جبر", "هویت‌های جبری پایه هشتم", [
        ["(a+b)^2 = a^2 + 2ab + b^2", "مجموع دو جمله به توان دو",
          "هر جمله را دو بار بنویس: (a+b)(a+b)\nبا توزیع: a(a+b) + b(a+b)\nباز کن: a² + ab + ab + b²\nجمع کن: a² + 2ab + b²",
          ""],
        ["(a-b)(a+b) = a^2 - b^2", "تفاوت دو مربع",
          "(a-b)(a+b) را باز کن\na(a+b) − b(a+b)\na² + ab − ab − b²\nجمله‌های ab حذف میشوند → a² − b²",
          ""],
        ["(a-b)^2 = a^2 - 2ab + b^2", "مربع تفاضل دو جمله",
          "(a−b) یعنی (a−b) × (a−b)\nبا توزیع: a(a−b) − b(a−b)\nباز کن: a² − ab − ab + b²\nجمع کن: a² − 2ab + b²\nمثال: (۵−۲)² = ۹ و ۲۵ − ۲۰ + ۴ = ۹ ✓",
          ""],
        ["a^3 + b^3 = (a+b)(a^2 - ab + b^2)", "جمع دو مکعب",
          "(a+b)(a² − ab + b²) را باز کن\na(a² − ab + b²) + b(a² − ab + b²)\nیعنی: a³ − a²b + ab² + a²b − ab² + b³\nجمله‌های a²b و ab² دوتایی حذف می‌شوند\nنتیجه: a³ + b³",
          ""],
        ["x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}", "فرمول ریشه‌های معادله درجه دوم",
          "از ax² + bx + c = 0 شروع کن و بر a تقسیم بده: x² + (b/a)x + c/a = 0\nجمله‌ها را کامل کن: (x + b/2a)² − (b/2a)² + c/a = 0\nبنابراین: (x + b/2a)² = b²/4a² − c/a = (b² − 4ac) / 4a²\nریشه دوم بگیر: x + b/2a = ± √(b²−4ac) / 2a\nپس x = (−b ± √(b²−4ac)) / 2a",
          "quadratic"],
      ]],
      ["مثلث", "قضایای مثلث", [
        ["a^2 + b^2 = c^2", "قضیه فیثاغورس برای مثلث قائم‌الزاویه",
          "روی هر ضلع قائمه یک مربع بکش\nمساحت دو مربع کوچک را جمع کن\nمربع روی وتر دقیقاً همین مساحت را میگیرد\nپس a² + b² = c²",
          "pythagoras"],
        ["A = \\frac{1}{2}bh", "مساحت مثلث با قاعده و ارتفاع",
          "از رأس مثلث عمود بر قاعده رسم کن (ارتفاع h)\nمثلث به دو مثلث قائم تقسیم میشود\nمجموع دو مستطیل ساخته‌شده = b × h\nمثلث نصف آن است: A = ½ × b × h",
          "triangle-area"],
        ["\\angle 1 + \\angle 2 = \\angle 3", "مجموع دو زاویه داخلی = زاویه خارجی مقابل (قضیه زاویه خارجی)",
          "مثلثی بکش و یکی از ضلع‌ها را ادامه بده تا زاویه خارجی ۳ ساخته شود\nدو زاویه داخلیِ غیرمجاور (۱ و ۲) را علامت بزن\nزاویه ۱ و زاویه ۲ را روی زاویه ۳ منتقل کن\nمی‌بینی که دقیقاً جا می‌شوند: ∠1 + ∠2 = ∠3",
          "ext-angle"],
        ["a / \\sin A = b / \\sin B = c / \\sin C", "قانون سینوس‌ها",
          "از رأس C عمودی بر AB بکش و آن را h بنام\nدر مثلث قائم سمت راست: h = b × sinA\nدر مثلث قائم سمت چپ: h = a × sinB\nپس b·sinA = a·sinB که با تقسیم متقابل می‌شود: a/sinA = b/sinB\nهمین‌طور با عمود از رأس A نشان می‌دهیم b/sinB = c/sinC\nپس a/sinA = b/sinB = c/sinC",
          ""],
        ["c^2 = a^2 + b^2 - 2ab \\cos C", "قانون کسینوس‌ها",
          "مثلث ABC با زاویه C را در نظر بگیر و از رأس B عمود بر امتداد AC بکش\nدر مثلث قائم جدید: پا = a·cosC و ارتفاع = a·sinC\nروی مثلث اصلی با قضیه پیتاگورس: c² = (b − a·cosC)² + (a·sinC)²\nباز کن: c² = b² − 2ab·cosC + a²·cos²C + a²·sin²C\nچون cos²C + sin²C = 1 است: c² = a² + b² − 2ab·cosC\nاگر C = 90° شود، cosC = 0 و همان a² + b² = c² می‌شود",
          ""],
        ["A = \\sqrt{s(s-a)(s-b)(s-c)},\\ s=\\frac{a+b+c}{2}", "فرمول هرون (مساحت مثلث با سه ضلع)",
          "نیم‌محیط را تعریف کن: s = (a + b + c) ÷ ۲\nدر قانون کسینوس‌ها، cosC را از روی سه ضلع جایگذاری کن\ncosC را در A = ½ ab sinC بگذار و از هویت sin²C = 1 − cos²C استفاده کن\nپس از ساده‌سازی به A = √(s(s−a)(s−b)(s−c)) می‌رسی\nمثال: مثلث ۳، ۴، ۵ → s = ۶ و A = √(۶·۳·۲·۱) = √۳۶ = ۶ که همان ½×۳×۴ است ✓",
          "heron"],
      ]],
    ];
    for (const [name, description, formulas] of demo) {
      const r = await db.run(
        "INSERT INTO math_classes (name, description, active, created_at) VALUES (?, ?, 1, ?)",
        [name, description, now]
      );
      for (const [formula, explanation, proof, testType] of formulas) {
        await db.run(
          "INSERT INTO formulas (class_id, formula, explanation, proof, test_type, status, created_at) VALUES (?, ?, ?, ?, ?, 'confirmed', ?)",
          [Number(r.lastInsertRowid), formula, explanation || "", proof || "", testType || "", now]
        );
      }
    }
  }
}

module.exports = { db, initDb, pgPool };
