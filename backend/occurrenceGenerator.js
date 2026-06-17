import crypto from 'crypto';
import { run, query } from './database.js';

/**
 * Generates occurrences for a single date string (YYYY-MM-DD).
 * Marks past items as overdue/skipped immediately and flags them as emailed to avoid spam.
 */
export const generateForDate = async (dateStr, now = new Date()) => {
  // Check if date has already been generated
  const log = await query('SELECT date FROM generation_log WHERE date = ?', [dateStr]);
  if (log.length > 0) {
    return; // Already generated
  }

  // Parse local day of week (0 = Sunday, 1 = Monday, etc.)
  const dateObj = new Date(dateStr + 'T00:00:00');
  const dayOfWeek = dateObj.getDay();

  // Fetch templates for this day of week (recurring) or specific date (one-off)
  const recurringSlots = await query(
    'SELECT * FROM timetable_slots WHERE is_recurring = 1 AND day_of_week = ?',
    [dayOfWeek]
  );
  const oneOffSlots = await query(
    'SELECT * FROM timetable_slots WHERE is_recurring = 0 AND specific_date = ?',
    [dateStr]
  );

  const allSlots = [...recurringSlots, ...oneOffSlots];

  // Helper date/time parameters for past-comparison
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const todayStr = `${y}-${m}-${d}`;
  const currentTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  for (const slot of allSlots) {
    const emailToken = crypto.randomUUID();
    let status = 'pending';
    let emailSent = 0;

    const isPastDate = dateStr < todayStr;
    const isPastTimeToday = dateStr === todayStr && slot.end_time < currentTimeStr;

    if (isPastDate) {
      status = 'skipped'; // Previous days' missed tasks are marked skipped
      emailSent = 1;
    } else if (isPastTimeToday) {
      status = 'overdue'; // Today's already-passed slots are marked overdue (but no retro-emails)
      emailSent = 1;
    }

    await run(
      `INSERT INTO occurrences (slot_id, title, notes, date, start_time, end_time, status, email_token, email_sent, reminder_sent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [
        slot.id,
        slot.title,
        slot.notes || '',
        dateStr,
        slot.start_time,
        slot.end_time,
        status,
        emailToken,
        emailSent
      ]
    );
  }

  // Mark this day as generated
  await run('INSERT INTO generation_log (date) VALUES (?)', [dateStr]);
};

/**
 * Loops through a date range and triggers generation for each day.
 */
export const generateForDateRange = async (startDateStr, endDateStr) => {
  let current = startDateStr;
  const now = new Date();
  
  while (current <= endDateStr) {
    await generateForDate(current, now);
    
    // Increment date by 1 day
    const date = new Date(current + 'T00:00:00');
    date.setDate(date.getDate() + 1);
    
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    current = `${y}-${m}-${d}`;
  }
};
