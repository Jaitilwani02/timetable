import sqlite3 from 'sqlite3';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fs from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || __dirname;
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = join(dataDir, 'timetable.db');

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Error opening SQLite database:', err);
  } else {
    console.log('SQLite database connected successfully at:', dbPath);
  }
});

// Wrap sqlite3 queries in Promises for clean async/await
export const query = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
};

export const get = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
};

export const run = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, changes: this.changes });
    });
  });
};

const ensureColumn = async (tableName, columnName, definition) => {
  const columns = await query(`PRAGMA table_info(${tableName})`);
  if (!columns.some((column) => column.name === columnName)) {
    await run(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  }
};

// Initialize schema
export const initDb = async () => {
  try {
    // 1. Timetable Slots (recurring schedule template + any specific date overrides)
    await run(`
      CREATE TABLE IF NOT EXISTS timetable_slots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        notes TEXT,
        day_of_week INTEGER, -- 0 (Sunday) to 6 (Saturday), NULL for one-off
        start_time TEXT NOT NULL, -- "HH:mm" (24h)
        end_time TEXT NOT NULL, -- "HH:mm" (24h)
        is_recurring INTEGER DEFAULT 1, -- 1 = recurring, 0 = one-off
        specific_date TEXT, -- "YYYY-MM-DD" for one-off
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 2. Occurrences (individual daily/weekly events generated from slots)
    await run(`
      CREATE TABLE IF NOT EXISTS occurrences (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slot_id INTEGER, -- references timetable_slots(id). Can be NULL if slot deleted or pushed
        title TEXT NOT NULL,
        notes TEXT,
        date TEXT NOT NULL, -- "YYYY-MM-DD"
        start_time TEXT NOT NULL, -- "HH:mm"
        end_time TEXT NOT NULL, -- "HH:mm"
        status TEXT DEFAULT 'pending', -- 'pending', 'done', 'overdue', 'skipped', 'pushed'
        email_token TEXT UNIQUE NOT NULL,
        email_sent INTEGER DEFAULT 0,
        completion_time TEXT, -- ISO 8601 string when completed
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (slot_id) REFERENCES timetable_slots(id) ON DELETE SET NULL
      )
    `);

    // Indexing for faster occurrence lookups
    await run(`CREATE INDEX IF NOT EXISTS idx_occurrences_date ON occurrences(date)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_occurrences_token ON occurrences(email_token)`);

    await ensureColumn('timetable_slots', 'remind_minutes_before', 'INTEGER DEFAULT 0');
    await ensureColumn('occurrences', 'occurrence_note', 'TEXT DEFAULT ""');
    await ensureColumn('occurrences', 'reminder_sent', 'INTEGER DEFAULT 0');
    await run(`CREATE INDEX IF NOT EXISTS idx_occurrences_slot_date ON occurrences(slot_id, date)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_occurrences_status_date ON occurrences(status, date)`);

    // 3. Generation Log (tracks which calendar dates have had their occurrences generated)
    await run(`
      CREATE TABLE IF NOT EXISTS generation_log (
        date TEXT PRIMARY KEY -- "YYYY-MM-DD"
      )
    `);

    console.log('Database tables verified/created successfully.');
  } catch (error) {
    console.error('Error initializing database tables:', error);
    throw error;
  }
};

export default db;
