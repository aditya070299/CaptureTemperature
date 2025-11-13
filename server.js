// Lightweight Temp Logger for Raspberry Pi 4
// Generates temperature data every 10s and stores to SQLite
// Now includes /health and /all endpoints

const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const Database = require('better-sqlite3');

// ----------- Config -----------
const PORT = process.env.PORT || 6000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'temps.db');
const SAMPLE_INTERVAL_MS = process.env.SAMPLE_INTERVAL_MS || 10_000;
const RETAIN_DAYS = process.env.RETAIN_DAYS || 7;

// ----------- Setup FS + DB -----------
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS readings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts_iso TEXT NOT NULL,
    ts_unix_ms INTEGER NOT NULL,
    temp_c REAL NOT NULL
  );
`);

const insertStmt = db.prepare(
  'INSERT INTO readings (ts_iso, ts_unix_ms, temp_c) VALUES (?, ?, ?)'
);
const getAllStmt = db.prepare('SELECT * FROM readings ORDER BY ts_unix_ms DESC');
const latestStmt = db.prepare('SELECT * FROM readings ORDER BY ts_unix_ms DESC LIMIT 1');
const pruneStmt = db.prepare('DELETE FROM readings WHERE ts_unix_ms < ?');

// ----------- Data Generator -----------
function randomTemp() {
  const base = 25; // average temp
  const variation = (Math.random() * 4 - 2); // +/- 2°C
  return +(base + variation).toFixed(2);
}

function sampleAndStore() {
  const now = new Date();
  const nowMs = now.getTime();
  const temp = randomTemp();

  insertStmt.run(now.toISOString(), nowMs, temp);

  if (RETAIN_DAYS > 0) {
    const cutoff = nowMs - RETAIN_DAYS * 24 * 60 * 60 * 1000;
    pruneStmt.run(cutoff);
  }
}

setInterval(sampleAndStore, SAMPLE_INTERVAL_MS);
sampleAndStore();

// ----------- Express Setup -----------
const app = express();
app.use(cors());
app.use(express.json());

// Health Check
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'pi-temp-logger',
    db_connected: !!db.open,
    timestamp: new Date().toISOString(),
  });
});

// Get Latest Reading
app.get('/latest', (req, res) => {
  const row = latestStmt.get();
  res.json(row || { message: 'No data yet' });
});

// Get All Data (careful if DB large)
app.get('/all', (req, res) => {
  const rows = getAllStmt.all();
  res.json(rows);
});

// Default route
app.get('/', (req, res) => {
  res.json({
    name: 'pi-temp-logger',
    endpoints: ['/health', '/latest', '/all'],
  });
});

// ----------- Start Server -----------
app.listen(PORT, () => console.log(`✅ Server running on port ${PORT}`));
