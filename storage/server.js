import express from "express";
import pkg from "pg";
import { Storage } from "@google-cloud/storage";

const { Pool } = pkg;
const app = express();
app.use(express.json());

/* ------------------ PostgreSQL ------------------ */
const pool = new Pool({
  host: process.env.PGHOST,
  port: process.env.PGPORT,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
});

/* ------------------ GCS ------------------ */
const storage = new Storage({
  projectId: process.env.GCP_PROJECT_ID,
});

const bucket = storage.bucket(process.env.GCP_BUCKET_NAME);

/* ------------------ /setup ------------------ */
app.get("/setup", async (req, res) => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS videos (
        video_id SERIAL PRIMARY KEY,
        uuid TEXT NOT NULL,
        video_name TEXT NOT NULL,
        size_in_bytes BIGINT NOT NULL,
        gcs_object_name TEXT NOT NULL,
        search_vector tsvector
      );
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS videos_fts_idx
      ON videos USING GIN(search_vector);
    `);

    res.json({ status: "setup complete" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "setup failed" });
  }
});

/* ------------------ /upload ------------------ */
app.post("/upload", async (req, res) => {
  const { uuid, video_name, size_in_bytes } = req.body;

  if (!uuid || !video_name || !size_in_bytes) {
    return res.status(400).json({ error: "invalid payload" });
  }

  try {
    // Insert video metadata first to get video_id
    const result = await pool.query(
      `
      INSERT INTO videos (uuid, video_name, size_in_bytes, gcs_object_name, search_vector)
      VALUES ($1, $2, $3, '', to_tsvector('english', $2))
      RETURNING video_id
      `,
      [uuid, video_name, size_in_bytes]
    );

    const video_id = result.rows[0].video_id;
    const objectName = `${video_id}.mp4`;

    // Update the row with the GCS object name
    await pool.query(
      `UPDATE videos SET gcs_object_name = $1 WHERE video_id = $2`,
      [objectName, video_id]
    );

    const file = bucket.file(objectName);

    const [signedUrl] = await file.getSignedUrl({
      version: "v4",
      action: "write",
      expires: Date.now() + 15 * 60 * 1000, // 15 min
      contentType: "video/mp4",
    });

    res.json({
      video_id,
      upload_url: signedUrl,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "upload init failed" });
  }
});

/* ------------------ /get_video ------------------ */
app.get("/get_video", async (req, res) => {
  const { video_id } = req.query;

  try {
    const result = await pool.query(
      `SELECT gcs_object_name FROM videos WHERE video_id = $1`,
      [video_id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "not found" });
    }

    const file = bucket.file(result.rows[0].gcs_object_name);

    const [signedUrl] = await file.getSignedUrl({
      version: "v4",
      action: "read",
      expires: Date.now() + 60 * 60 * 1000, // 1 hour
    });

    res.json({ playback_url: signedUrl });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "failed to get video" });
  }
});

/* ------------------ /delete_videos ------------------ */
app.post("/delete_videos", async (req, res) => {
  const { video_ids } = req.body;
  const results = [];

  for (const id of video_ids) {
    try {
      const resDb = await pool.query(
        `SELECT gcs_object_name, size_in_bytes FROM videos WHERE video_id = $1`,
        [id]
      );

      if (resDb.rowCount === 0) {
        results.push({ video_id: id, size_in_bytes: -1 });
        continue;
      }

      const { gcs_object_name, size_in_bytes } = resDb.rows[0];

      await bucket.file(gcs_object_name).delete();
      await pool.query(`DELETE FROM videos WHERE video_id = $1`, [id]);

      results.push({ video_id: id, size_in_bytes });
    } catch {
      results.push({ video_id: id, size_in_bytes: -1 });
    }
  }

  res.json(results);
});

/* ------------------ /browse_video ------------------ */
app.get("/browse_video", async (req, res) => {
  const { user_query, uuid } = req.query;

  if (!uuid) return res.status(400).json({ error: "uuid required" });

  try {
    // Search restricted to the user's videos
    const searchResult = await pool.query(
      `
      SELECT video_name, video_id, size_in_bytes
      FROM videos
      WHERE uuid = $2
        AND search_vector @@ plainto_tsquery('english', $1)
      ORDER BY ts_rank(search_vector, plainto_tsquery('english', $1)) DESC
      LIMIT 20
      `,
      [user_query, uuid]
    );

    if (searchResult.rowCount > 0) {
      return res.json(searchResult.rows);
    }

    // Fallback: return all videos for the user
    const allVideos = await pool.query(
      `
      SELECT video_name, video_id, size_in_bytes
      FROM videos
      WHERE uuid = $1
      ORDER BY video_id DESC
      LIMIT 20
      `,
      [uuid]
    );

    res.json(allVideos.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "search failed" });
  }
});

/* ------------------ Start server ------------------ */
app.listen(process.env.PORT, () => {
  console.log(`Server running on port ${process.env.PORT}`);
});
