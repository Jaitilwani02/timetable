import cron from 'node-cron';
import { run, query } from './database.js';
import { generateForDateRange } from './occurrenceGenerator.js';
import { sendOverdueEmail, sendReminderEmail } from './mailer.js';

/**
 * Formats a Date object to YYYY-MM-DD in the local timezone.
 */
const getLocalDateString = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/**
 * Formats a Date object to HH:mm in the local timezone.
 */
const getLocalTimeString = (d) => {
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
};

/**
 * Pre-generates occurrences for today and the next 7 days to ensure calendar views are ready.
 */
export const preGenerateOccurrences = async () => {
  try {
    const today = new Date();
    const startStr = getLocalDateString(today);
    
    const futureDate = new Date();
    futureDate.setDate(today.getDate() + 7);
    const endStr = getLocalDateString(futureDate);
    
    console.log(`[Scheduler] Pre-generating occurrences from ${startStr} to ${endStr}...`);
    await generateForDateRange(startStr, endStr);
  } catch (error) {
    console.error('[Scheduler] Error pre-generating occurrences:', error);
  }
};

/**
 * Checks for overdue occurrences:
 * - Finds pending occurrences whose end time has passed.
 * - Finds overdue occurrences whose email failed to send (email_sent = 0).
 */
export const checkOverdueOccurrences = async () => {
  const now = new Date();
  const todayStr = getLocalDateString(now);
  const timeStr = getLocalTimeString(now);

  console.log(`[Scheduler] Running overdue check at ${todayStr} ${timeStr}...`);

  try {
    // 1. Fetch items that should be marked overdue or retried
    const overdueCandidates = await query(
      `SELECT * FROM occurrences
       WHERE (status = 'pending' AND (date < ? OR (date = ? AND end_time < ?)))
          OR (status = 'overdue' AND email_sent = 0)`,
      [todayStr, todayStr, timeStr]
    );

    for (const occurrence of overdueCandidates) {
      // Transition pending to overdue
      if (occurrence.status === 'pending') {
        console.log(`[Scheduler] Marking occurrence ID ${occurrence.id} ("${occurrence.title}") as OVERDUE.`);
        await run(
          "UPDATE occurrences SET status = 'overdue', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [occurrence.id]
        );
        occurrence.status = 'overdue'; // Update in memory for email sending
      }

      // Calculate how late it is in minutes
      const endTimeObj = new Date(`${occurrence.date}T${occurrence.end_time}:00`);
      const diffMs = now - endTimeObj;
      const diffMins = Math.max(0, Math.floor(diffMs / 60000));

      // 2. Try to send email
      try {
        console.log(`[Scheduler] Attempting to send email for overdue ID ${occurrence.id}...`);
        await sendOverdueEmail(occurrence, diffMins);
        
        // If mail succeeded, mark as email_sent = 1
        await run("UPDATE occurrences SET email_sent = 1 WHERE id = ?", [occurrence.id]);
      } catch (mailError) {
        console.error(`[Scheduler] Failed to send email for occurrence ID ${occurrence.id}:`, mailError.message);
        // Do not update email_sent. It will remain 0 and retry on next run.
      }
    }
  } catch (error) {
    console.error('[Scheduler] Critical error during checkOverdueOccurrences:', error);
  }
};

export const checkUpcomingReminders = async () => {
  const now = new Date();
  const todayStr = getLocalDateString(now);

  try {
    const reminderCandidates = await query(
      `SELECT occurrences.*, timetable_slots.remind_minutes_before
       FROM occurrences
       JOIN timetable_slots ON timetable_slots.id = occurrences.slot_id
       WHERE occurrences.status = 'pending'
         AND occurrences.date >= ?
         AND occurrences.reminder_sent = 0
         AND COALESCE(timetable_slots.remind_minutes_before, 0) > 0`,
      [todayStr]
    );

    for (const occurrence of reminderCandidates) {
      const startTime = new Date(`${occurrence.date}T${occurrence.start_time}:00`);
      const minutesUntilStart = Math.floor((startTime - now) / 60000);
      const reminderWindow = Number(occurrence.remind_minutes_before);

      if (minutesUntilStart >= 0 && minutesUntilStart <= reminderWindow) {
        try {
          console.log(`[Scheduler] Sending reminder for occurrence ID ${occurrence.id}...`);
          await sendReminderEmail(occurrence, reminderWindow);
          await run("UPDATE occurrences SET reminder_sent = 1 WHERE id = ?", [occurrence.id]);
        } catch (mailError) {
          console.error(`[Scheduler] Failed to send reminder for occurrence ID ${occurrence.id}:`, mailError.message);
        }
      }
    }
  } catch (error) {
    console.error('[Scheduler] Critical error during checkUpcomingReminders:', error);
  }
};

/**
 * Starts the cron jobs:
 * - Every minute: check for overdue tasks and pre-generate occurrences.
 */
export const startScheduler = () => {
  // Run on startup
  preGenerateOccurrences().then(() => {
    checkUpcomingReminders();
    checkOverdueOccurrences();
  });

  // Schedule to run every 1 minute
  // "*/1 * * * *" means every minute
  cron.schedule('*/1 * * * *', async () => {
    await preGenerateOccurrences();
    await checkUpcomingReminders();
    await checkOverdueOccurrences();
  });

  console.log('[Scheduler] Cron job started (runs every minute).');
};
