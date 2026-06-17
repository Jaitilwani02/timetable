import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fs from 'fs';

import { initDb, run, get, query } from './database.js';
import { generateForDateRange } from './occurrenceGenerator.js';
import { startScheduler } from './scheduler.js';

dotenv.config();

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 5000;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

// Setup CORS: support both localhost and production hosting URLs
app.use(cors({
  origin: '*', // Allow all origins for network-accessible personal hosting
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type']
}));

app.use(express.json());

// Helper to get local date string YYYY-MM-DD
const getLocalDateString = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

// Helper to check if a task's end time is in the future
const isFutureTime = (dateStr, endTimeStr) => {
  const now = new Date();
  const todayStr = getLocalDateString(now);
  const currentTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  
  if (dateStr > todayStr) return true;
  if (dateStr === todayStr && endTimeStr >= currentTimeStr) return true;
  return false;
};

const getTemplateStreaks = async () => {
  const rows = await query(
    `SELECT slot_id, date, status
     FROM occurrences
     WHERE slot_id IS NOT NULL
     ORDER BY slot_id ASC, date ASC`
  );

  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.slot_id)) grouped.set(row.slot_id, []);
    grouped.get(row.slot_id).push(row);
  }

  const streaks = new Map();
  for (const [slotId, slotRows] of grouped.entries()) {
    let runningBest = 0;
    let best = 0;

    for (const row of slotRows) {
      if (row.status === 'done') {
        runningBest += 1;
        best = Math.max(best, runningBest);
      } else if (row.status === 'skipped' || row.status === 'overdue') {
        runningBest = 0;
      }
    }

    let current = 0;
    for (let index = slotRows.length - 1; index >= 0; index -= 1) {
      const row = slotRows[index];
      if (row.status === 'pending' || row.status === 'pushed') continue;
      if (row.status === 'done') {
        current += 1;
        continue;
      }
      if (row.status === 'skipped' || row.status === 'overdue') break;
    }

    streaks.set(slotId, { current_streak: current, best_streak: best });
  }

  return streaks;
};

// ==========================================
// REST API: OCCURRENCES (ACTIVE VIEWS)
// ==========================================

// Get occurrences for a date range (generates on-the-fly if needed)
app.get('/api/occurrences', async (req, res) => {
  const { start, end } = req.query; // YYYY-MM-DD format
  
  if (!start || !end) {
    return res.status(400).json({ error: 'Start and end date parameters are required.' });
  }

  try {
    // Generate occurrences for this range if not already done
    await generateForDateRange(start, end);
    
    // Fetch and return the occurrences
    const occurrences = await query(
      `SELECT * FROM occurrences 
       WHERE date >= ? AND date <= ? 
       ORDER BY date ASC, start_time ASC`,
      [start, end]
    );
    
    res.json(occurrences);
  } catch (error) {
    console.error('Error fetching occurrences:', error);
    res.status(500).json({ error: 'Failed to fetch occurrences.' });
  }
});

// Get all overdue occurrences
app.get('/api/occurrences/overdue', async (req, res) => {
  try {
    const overdue = await query(
      "SELECT * FROM occurrences WHERE status = 'overdue' ORDER BY date DESC, start_time DESC"
    );
    res.json(overdue);
  } catch (error) {
    console.error('Error fetching overdue occurrences:', error);
    res.status(500).json({ error: 'Failed to fetch overdue occurrences.' });
  }
});

// Get completed history log (last 50 done occurrences)
app.get('/api/occurrences/completed', async (req, res) => {
  try {
    const completed = await query(
      "SELECT * FROM occurrences WHERE status = 'done' ORDER BY completion_time DESC LIMIT 50"
    );
    res.json(completed);
  } catch (error) {
    console.error('Error fetching completed history:', error);
    res.status(500).json({ error: 'Failed to fetch completed history.' });
  }
});

app.get('/api/stats', async (req, res) => {
  try {
    const today = new Date();
    const endDate = getLocalDateString(today);
    const startDateObj = new Date(today);
    startDateObj.setDate(startDateObj.getDate() - 83);
    const startDate = getLocalDateString(startDateObj);

    await generateForDateRange(startDate, endDate);

    const heatmapRows = await query(
      `SELECT date,
              SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done_count,
              COUNT(*) AS total_count
       FROM occurrences
       WHERE date >= ? AND date <= ?
       GROUP BY date
       ORDER BY date ASC`,
      [startDate, endDate]
    );

    const thirtyDaysAgoObj = new Date(today);
    thirtyDaysAgoObj.setDate(thirtyDaysAgoObj.getDate() - 29);
    const thirtyDaysAgo = getLocalDateString(thirtyDaysAgoObj);

    const aggregate = await get(
      `SELECT SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done_count,
              COUNT(*) AS total_count,
              SUM(CASE WHEN status = 'overdue' THEN 1 ELSE 0 END) AS overdue_count
       FROM occurrences
       WHERE date >= ? AND date <= ?`,
      [thirtyDaysAgo, endDate]
    );

    const streaks = await getTemplateStreaks();

    res.json({
      heatmap: heatmapRows.map((row) => ({
        date: row.date,
        done_count: Number(row.done_count || 0),
        total_count: Number(row.total_count || 0),
        rate: row.total_count ? Number(row.done_count || 0) / Number(row.total_count) : 0
      })),
      last30: {
        done_count: Number(aggregate?.done_count || 0),
        total_count: Number(aggregate?.total_count || 0),
        overdue_count: Number(aggregate?.overdue_count || 0),
        completion_rate: aggregate?.total_count ? Math.round((Number(aggregate.done_count || 0) / Number(aggregate.total_count)) * 100) : 0
      },
      current_longest_streak: Math.max(0, ...Array.from(streaks.values()).map((item) => item.current_streak))
    });
  } catch (error) {
    console.error('Error fetching stats:', error);
    res.status(500).json({ error: 'Failed to fetch stats.' });
  }
});

// Update an occurrence (e.g. drag-and-drop reschedule / resize on active grid)
app.put('/api/occurrences/:id', async (req, res) => {
  const { id } = req.params;
  const { date, start_time, end_time, title, notes, occurrence_note } = req.body;

  try {
    const existing = await get('SELECT * FROM occurrences WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Occurrence not found.' });
    }

    // Determine new status: if dragged to the future, reset overdue/skipped to pending
    let newStatus = existing.status;
    let emailSent = existing.email_sent;
    
    const isFuture = isFutureTime(date || existing.date, end_time || existing.end_time);
    if (isFuture && (existing.status === 'overdue' || existing.status === 'skipped')) {
      newStatus = 'pending';
      emailSent = 0; // Reset email sent flag so it can be monitored again
    }

    await run(
      `UPDATE occurrences 
       SET date = COALESCE(?, date),
           start_time = COALESCE(?, start_time),
           end_time = COALESCE(?, end_time),
           title = COALESCE(?, title),
           notes = COALESCE(?, notes),
           occurrence_note = COALESCE(?, occurrence_note),
           status = ?,
           email_sent = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        date,
        start_time,
        end_time,
        title,
        notes,
        occurrence_note,
        newStatus,
        emailSent,
        id
      ]
    );

    const updated = await get('SELECT * FROM occurrences WHERE id = ?', [id]);
    res.json(updated);
  } catch (error) {
    console.error('Error updating occurrence:', error);
    res.status(500).json({ error: 'Failed to update occurrence.' });
  }
});

// Mark an occurrence as done (in-app 1-click action)
app.post('/api/occurrences/:id/complete', async (req, res) => {
  const { id } = req.params;

  try {
    const existing = await get('SELECT * FROM occurrences WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Occurrence not found.' });
    }

    await run(
      `UPDATE occurrences 
       SET status = 'done', 
           completion_time = CURRENT_TIMESTAMP, 
           updated_at = CURRENT_TIMESTAMP 
       WHERE id = ?`,
      [id]
    );

    const updated = await get('SELECT * FROM occurrences WHERE id = ?', [id]);
    res.json(updated);
  } catch (error) {
    console.error('Error completing occurrence:', error);
    res.status(500).json({ error: 'Failed to complete occurrence.' });
  }
});

// Perform in-app UI action on overdue occurrence (tomorrow, skip, done)
app.post('/api/occurrences/:id/action', async (req, res) => {
  const { id } = req.params;
  const { action } = req.body; // 'tomorrow', 'skip', 'done'

  try {
    const occurrence = await get('SELECT * FROM occurrences WHERE id = ?', [id]);
    if (!occurrence) {
      return res.status(404).json({ error: 'Occurrence not found.' });
    }

    if (action === 'done') {
      await run(
        "UPDATE occurrences SET status = 'done', completion_time = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [id]
      );
    } else if (action === 'skip') {
      await run(
        "UPDATE occurrences SET status = 'skipped', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [id]
      );
    } else if (action === 'tomorrow') {
      // 1. Mark current as pushed
      await run(
        "UPDATE occurrences SET status = 'pushed', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [id]
      );

      // 2. Schedule a new one-off occurrence tomorrow at the same time
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowStr = getLocalDateString(tomorrow);
      const newEmailToken = crypto.randomUUID();

      await run(
        `INSERT INTO occurrences (slot_id, title, notes, date, start_time, end_time, status, email_token, email_sent)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, 0)`,
        [
          occurrence.slot_id,
          occurrence.title,
          (occurrence.notes ? occurrence.notes + ' ' : '') + `(Pushed from ${occurrence.date})`,
          tomorrowStr,
          occurrence.start_time,
          occurrence.end_time,
          newEmailToken
        ]
      );
    } else {
      return res.status(400).json({ error: 'Invalid action name.' });
    }

    const updated = await get('SELECT * FROM occurrences WHERE id = ?', [id]);
    res.json({ success: true, occurrence: updated });
  } catch (error) {
    console.error('Error running in-app action:', error);
    res.status(500).json({ error: 'Failed to execute action.' });
  }
});

// Delete an occurrence manually from active view
app.delete('/api/occurrences/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await run('DELETE FROM occurrences WHERE id = ?', [id]);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting occurrence:', error);
    res.status(500).json({ error: 'Failed to delete occurrence.' });
  }
});

// ==========================================
// REST API: TEMPLATE SLOTS (RECURRING TEMPLATE)
// ==========================================

// Get all standing template slots
app.get('/api/template', async (req, res) => {
  try {
    const slots = await query('SELECT * FROM timetable_slots ORDER BY day_of_week ASC, start_time ASC');
    const streaks = await getTemplateStreaks();
    res.json(slots.map((slot) => ({
      ...slot,
      current_streak: streaks.get(slot.id)?.current_streak || 0,
      best_streak: streaks.get(slot.id)?.best_streak || 0
    })));
  } catch (error) {
    console.error('Error fetching templates:', error);
    res.status(500).json({ error: 'Failed to fetch templates.' });
  }
});

// Create a new template slot (recurring or one-off)
app.post('/api/template', async (req, res) => {
  const { title, notes, day_of_week, start_time, end_time, is_recurring, specific_date, remind_minutes_before } = req.body;

  if (!title || !start_time || !end_time) {
    return res.status(400).json({ error: 'Title, start time, and end time are required.' });
  }

  try {
    const result = await run(
      `INSERT INTO timetable_slots (title, notes, day_of_week, start_time, end_time, is_recurring, specific_date, remind_minutes_before)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title,
        notes || '',
        is_recurring ? day_of_week : null,
        start_time,
        end_time,
        is_recurring ? 1 : 0,
        is_recurring ? null : specific_date,
        Number(remind_minutes_before || 0)
      ]
    );

    const newSlotId = result.id;
    const todayStr = getLocalDateString(new Date());

    // Generate instances dynamically for any future dates already generated
    const activeFutureDates = await query(
      'SELECT date FROM generation_log WHERE date >= ?',
      [todayStr]
    );

    for (const row of activeFutureDates) {
      const dateObj = new Date(row.date + 'T00:00:00');
      const targetDay = dateObj.getDay();
      
      const matchesRecurring = is_recurring && targetDay === parseInt(day_of_week);
      const matchesOneOff = !is_recurring && row.date === specific_date;

      if (matchesRecurring || matchesOneOff) {
        const emailToken = crypto.randomUUID();
        // If the generated time slot has already passed today, create it as overdue/emailSent = 1
        let initialStatus = 'pending';
        let emailSent = 0;
        
        if (!isFutureTime(row.date, end_time)) {
          initialStatus = 'overdue';
          emailSent = 1;
        }

        await run(
          `INSERT INTO occurrences (slot_id, title, notes, date, start_time, end_time, status, email_token, email_sent, reminder_sent)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
          [
            newSlotId,
            title,
            notes || '',
            row.date,
            start_time,
            end_time,
            initialStatus,
            emailToken,
            emailSent
          ]
        );
      }
    }

    const createdSlot = await get('SELECT * FROM timetable_slots WHERE id = ?', [newSlotId]);
    res.json(createdSlot);
  } catch (error) {
    console.error('Error creating template slot:', error);
    res.status(500).json({ error: 'Failed to create template slot.' });
  }
});

// Update a template slot (updates future pending occurrences)
app.put('/api/template/:id', async (req, res) => {
  const { id } = req.params;
  const { title, notes, day_of_week, start_time, end_time, is_recurring, specific_date, remind_minutes_before } = req.body;

  try {
    const existing = await get('SELECT * FROM timetable_slots WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Template slot not found.' });
    }

    const nextIsRecurring = is_recurring === undefined ? existing.is_recurring : is_recurring;
    const nextDayOfWeek = day_of_week === undefined ? existing.day_of_week : day_of_week;
    const nextSpecificDate = specific_date === undefined ? existing.specific_date : specific_date;
    const nextStartTime = start_time || existing.start_time;
    const nextEndTime = end_time || existing.end_time;
    const nextTitle = title || existing.title;
    const nextNotes = notes === undefined ? existing.notes || '' : notes || '';

    await run(
      `UPDATE timetable_slots 
       SET title = COALESCE(?, title),
           notes = COALESCE(?, notes),
           day_of_week = ?,
           start_time = COALESCE(?, start_time),
           end_time = COALESCE(?, end_time),
           is_recurring = COALESCE(?, is_recurring),
           specific_date = ?,
           remind_minutes_before = COALESCE(?, remind_minutes_before),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        title,
        notes,
        nextIsRecurring ? nextDayOfWeek : null,
        start_time,
        end_time,
        is_recurring === undefined ? null : nextIsRecurring,
        nextIsRecurring ? null : nextSpecificDate,
        remind_minutes_before,
        id
      ]
    );

    const todayStr = getLocalDateString(new Date());

    // If day_of_week, specific_date or recurrence type changes, delete future pending occurrences and recreate
    const dayChanged = existing.day_of_week !== nextDayOfWeek;
    const recurrenceChanged = existing.is_recurring !== nextIsRecurring;
    const dateChanged = existing.specific_date !== nextSpecificDate;

    if (dayChanged || recurrenceChanged || dateChanged) {
      // 1. Delete future pending occurrences of this slot
      await run(
        "DELETE FROM occurrences WHERE slot_id = ? AND date >= ? AND status = 'pending'",
        [id, todayStr]
      );

      // 2. Re-create them for already generated future dates
      const activeFutureDates = await query(
        'SELECT date FROM generation_log WHERE date >= ?',
        [todayStr]
      );

      for (const row of activeFutureDates) {
        const dateObj = new Date(row.date + 'T00:00:00');
        const targetDay = dateObj.getDay();
        
        const matchesRecurring = nextIsRecurring && targetDay === parseInt(nextDayOfWeek);
        const matchesOneOff = !nextIsRecurring && row.date === nextSpecificDate;

        if (matchesRecurring || matchesOneOff) {
          const emailToken = crypto.randomUUID();
          let initialStatus = 'pending';
          let emailSent = 0;
          
          if (!isFutureTime(row.date, nextEndTime)) {
            initialStatus = 'overdue';
            emailSent = 1;
          }

          await run(
            `INSERT INTO occurrences (slot_id, title, notes, date, start_time, end_time, status, email_token, email_sent, reminder_sent)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
            [
              id,
              nextTitle,
              nextNotes,
              row.date,
              nextStartTime,
              nextEndTime,
              initialStatus,
              emailToken,
              emailSent
            ]
          );
        }
      }
    } else {
      // Just update metadata in existing future pending occurrences
      await run(
        `UPDATE occurrences 
         SET title = COALESCE(?, title),
             notes = COALESCE(?, notes),
             start_time = COALESCE(?, start_time),
             end_time = COALESCE(?, end_time),
             updated_at = CURRENT_TIMESTAMP
         WHERE slot_id = ? AND date >= ? AND status = 'pending'`,
        [title, notes, start_time, end_time, id, todayStr]
      );
    }

    const updated = await get('SELECT * FROM timetable_slots WHERE id = ?', [id]);
    res.json(updated);
  } catch (error) {
    console.error('Error updating template slot:', error);
    res.status(500).json({ error: 'Failed to update template slot.' });
  }
});

// Delete template slot (removes future pending occurrences)
app.delete('/api/template/:id', async (req, res) => {
  const { id } = req.params;
  const todayStr = getLocalDateString(new Date());

  try {
    // 1. Delete from templates
    await run('DELETE FROM timetable_slots WHERE id = ?', [id]);
    
    // 2. Delete future pending occurrences (leave history intact!)
    await run(
      "DELETE FROM occurrences WHERE slot_id = ? AND date >= ? AND status = 'pending'",
      [id, todayStr]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting template slot:', error);
    res.status(500).json({ error: 'Failed to delete template slot.' });
  }
});

// ==========================================
// EMAIL ACTION ROUTE (TOKEN-SECURED LINKS)
// ==========================================
app.get('/api/action', async (req, res) => {
  const { token, action } = req.query;

  if (!token || !action) {
    return res.status(400).send('<h1>Bad Request: Token and action are required.</h1>');
  }

  try {
    // 1. Authenticate the token
    const occurrence = await get('SELECT * FROM occurrences WHERE email_token = ?', [token]);
    
    if (!occurrence) {
      // Token is missing, expired, or already used!
      return res.status(403).send(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>Link Expired or Invalid</title>
          <style>
            body { font-family: 'Outfit', 'Segoe UI', sans-serif; background-color: #0b0f19; color: #f8fafc; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
            .card { background: rgba(30, 41, 59, 0.7); backdrop-filter: blur(10px); border: 1px solid rgba(255,255,255,0.08); padding: 40px; border-radius: 16px; text-align: center; max-width: 400px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
            h1 { color: #f43f5e; margin-top: 0; font-size: 28px; }
            p { color: #94a3b8; line-height: 1.6; margin-bottom: 25px; }
            .btn { display: inline-block; background-color: #3b82f6; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: 600; transition: background 0.2s; }
            .btn:hover { background-color: #2563eb; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>Link Invalid or Expired</h1>
            <p>This action link is either invalid or has already been used. Tasks can only be resolved once per link to protect security.</p>
            <a href="${FRONTEND_URL}" class="btn">Open Timetable App</a>
          </div>
        </body>
        </html>
      `);
    }

    let actionLabel = '';
    let detailsLabel = '';

    if (action === 'done') {
      // Mark Done
      await run(
        "UPDATE occurrences SET status = 'done', completion_time = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [occurrence.id]
      );
      actionLabel = 'Marked as Done';
      detailsLabel = 'The activity has been successfully recorded in your completed history.';
    } else if (action === 'skip') {
      // Mark Skipped
      await run(
        "UPDATE occurrences SET status = 'skipped', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [occurrence.id]
      );
      actionLabel = 'Skipped';
      detailsLabel = 'This week\'s occurrence has been marked as missed/skipped. It will reappear next week as scheduled.';
    } else if (action === 'tomorrow') {
      // Push to tomorrow
      // Mark current occurrence as pushed
      await run(
        "UPDATE occurrences SET status = 'pushed', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [occurrence.id]
      );

      // Create new occurrence for tomorrow
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowStr = getLocalDateString(tomorrow);
      const newEmailToken = crypto.randomUUID();

      await run(
        `INSERT INTO occurrences (slot_id, title, notes, date, start_time, end_time, status, email_token, email_sent)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, 0)`,
        [
          occurrence.slot_id,
          occurrence.title,
          (occurrence.notes ? occurrence.notes + ' ' : '') + `(Pushed from ${occurrence.date})`,
          tomorrowStr,
          occurrence.start_time,
          occurrence.end_time,
          newEmailToken
        ]
      );
      actionLabel = 'Pushed to Tomorrow';
      detailsLabel = `A one-off occurrence of this activity has been added to tomorrow's schedule (${tomorrowStr}) at ${occurrence.start_time}.`;
    } else {
      return res.status(400).send('<h1>Invalid action.</h1>');
    }

    // 2. Rotate/Reset the token so it cannot be double-clicked/reused
    const spentToken = 'spent_' + crypto.randomBytes(8).toString('hex');
    await run("UPDATE occurrences SET email_token = ? WHERE id = ?", [spentToken, occurrence.id]);

    // 3. Return premium success page
    res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Action Completed Successfully</title>
        <style>
          body { font-family: 'Outfit', 'Segoe UI', sans-serif; background-color: #0b0f19; color: #f8fafc; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
          .card { background: rgba(30, 41, 59, 0.7); backdrop-filter: blur(10px); border: 1px solid rgba(255,255,255,0.08); padding: 40px; border-radius: 16px; text-align: center; max-width: 400px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
          .icon-wrapper { width: 64px; height: 64px; background: rgba(16, 185, 129, 0.1); color: #10b981; border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 20px auto; font-size: 32px; font-weight: bold; }
          h1 { color: #10b981; margin-top: 0; font-size: 26px; }
          .task-title { font-weight: 700; color: #f8fafc; font-size: 18px; margin: 10px 0; }
          p.details { color: #94a3b8; line-height: 1.6; margin-bottom: 30px; font-size: 14px; }
          .btn { display: inline-block; background-color: #3b82f6; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: 600; transition: background 0.2s; }
          .btn:hover { background-color: #2563eb; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="icon-wrapper">✓</div>
          <h1>Action Confirmed</h1>
          <p style="margin: 0; color: #64748b; font-size: 13px; text-transform: uppercase; font-weight: bold; letter-spacing: 0.5px;">${actionLabel}</p>
          <div class="task-title">"${occurrence.title}"</div>
          <p class="details">${detailsLabel}</p>
          <a href="${FRONTEND_URL}" class="btn">Open Timetable App</a>
        </div>
      </body>
      </html>
    `);
  } catch (error) {
    console.error('Error handling email link action:', error);
    res.status(500).send('<h1>Server Error: Failed to execute action.</h1>');
  }
});

// ==========================================
// SERVING FRONTEND STATIC FILES FOR PRODUCTION HOSTING
// ==========================================
const distPath = join(__dirname, '../frontend/dist');
if (fs.existsSync(distPath)) {
  console.log(`[Production] Serving static frontend files from ${distPath}`);
  app.use(express.static(distPath));
  
  // Catch-all route to serve index.html for React Router / HTML5 History
  app.get('*', (req, res, next) => {
    // Skip API routes
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(join(distPath, 'index.html'));
  });
} else {
  console.log('[Development] Vite static build not found. API server only. Running separately.');
}

// ==========================================
// START SERVER AND SCHEDULER
// ==========================================
const startServer = async () => {
  // 1. Initialize SQLite Database Tables
  await initDb();
  
  // 2. Start node-cron Background Worker
  startScheduler();

  // 3. Bind server to 0.0.0.0 (all interfaces) to support external network hosting
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`===================================================`);
    console.log(`Timetable backend listening on port ${PORT}`);
    console.log(`Access at: http://localhost:${PORT}`);
    console.log(`Network access: Bind 0.0.0.0 active`);
    console.log(`===================================================`);
  });
};

startServer().catch(err => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
