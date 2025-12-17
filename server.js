// server.js

import express from 'express';
import pkg from 'pg';

const { Pool } = pkg;

// Environment variables required:
// PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE

const pool = new Pool({
  host: process.env.PGHOST,
  port: process.env.PGPORT ? Number(process.env.PGPORT) : 5432,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false,
});

const app = express();
app.use(express.json());

const TABLE_NAME = 'logs';

// GET /init
// Creates the logs table if it does not already exist
app.get('/init', async (req, res) => {
  const createTableQuery = `
    CREATE TABLE IF NOT EXISTS ${TABLE_NAME} (
      id SERIAL PRIMARY KEY,
      timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      uuid TEXT NOT NULL,
      type TEXT NOT NULL,
      source TEXT NOT NULL,
      text TEXT NOT NULL
    );
  `;

  try {
    await pool.query(createTableQuery);
    res.status(200).json({ message: 'Table initialized successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to initialize table' });
  }
});

// POST /add_log
// Inserts a log record into the table
app.post('/add_log', async (req, res) => {
  const { timestamp, uuid, type, source, text } = req.body;

  if (!uuid || !type || !source || !text) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  const insertQuery = `
    INSERT INTO ${TABLE_NAME} (timestamp, uuid, type, source, text)
    VALUES ($1, $2, $3, $4, $5)
    RETURNING id;
  `;

  try {
    const result = await pool.query(insertQuery, [
      timestamp ? new Date(timestamp) : new Date(),
      uuid,
      type,
      source,
      text,
    ]);

    res.status(201).json({ id: result.rows[0].id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to insert log' });
  }
});

const PORT = 3000;

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
