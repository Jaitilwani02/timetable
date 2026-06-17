import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
dotenv.config();

/**
 * Sends an email notification about an overdue occurrence.
 * Includes three styled links mapping to token-authenticated backend endpoints.
 */
export const sendOverdueEmail = async (occurrence, howLateMinutes) => {
  const { GMAIL_USER, GMAIL_APP_PASS, EMAIL_TO, BASE_URL, PORT } = process.env;

  if (!GMAIL_USER || !GMAIL_APP_PASS || !EMAIL_TO) {
    console.warn('SMTP/Gmail credentials not fully configured in backend/.env. Skipping email sending.');
    return;
  }

  // Create Nodemailer transport
  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: GMAIL_USER,
      pass: GMAIL_APP_PASS,
    },
  });

  // Calculate base URL for links (defaults to localhost:5000 if not specified in .env)
  const baseUrl = BASE_URL || `http://localhost:${PORT || 5000}`;
  const token = occurrence.email_token;

  const pushLink = `${baseUrl}/api/action?token=${token}&action=tomorrow`;
  const skipLink = `${baseUrl}/api/action?token=${token}&action=skip`;
  const doneLink = `${baseUrl}/api/action?token=${token}&action=done`;

  // Format late duration string
  let lateText = `${howLateMinutes} minute${howLateMinutes === 1 ? '' : 's'} late`;
  if (howLateMinutes >= 60) {
    const hours = Math.floor(howLateMinutes / 60);
    const mins = howLateMinutes % 60;
    lateText = `${hours} hour${hours === 1 ? '' : 's'}${mins > 0 ? ` and ${mins} minute${mins === 1 ? '' : 's'}` : ''} late`;
  }

  // Define HTML email contents
  const mailOptions = {
    from: `"Personal Timetable" <${GMAIL_USER}>`,
    to: EMAIL_TO,
    subject: `⚠️ Overdue Activity: ${occurrence.title}`,
    html: `
      <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 550px; margin: 0 auto; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #f8fafc; color: #0f172a;">
        <div style="text-align: center; padding-bottom: 20px; border-bottom: 2px solid #ef4444;">
          <span style="font-size: 22px; font-weight: 700; color: #ef4444; text-transform: uppercase; letter-spacing: 0.5px;">Activity Overdue</span>
        </div>
        <div style="padding: 20px 0;">
          <p style="font-size: 15px; margin: 0 0 12px 0; color: #334155;">Hi there,</p>
          <p style="font-size: 15px; line-height: 1.6; margin: 0 0 20px 0; color: #334155;">
            The scheduled end time for your activity <strong style="color: #ef4444;">"${occurrence.title}"</strong> has passed, but it hasn't been checked off yet.
          </p>
          
          <div style="background-color: #ffffff; padding: 18px; border-radius: 10px; border-left: 4px solid #ef4444; margin-bottom: 25px; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
            <table style="width: 100%; font-size: 14px; border-collapse: collapse;">
              <tr>
                <td style="padding: 6px 0; color: #64748b; font-weight: 500; width: 130px;">Scheduled Date:</td>
                <td style="padding: 6px 0; font-weight: 600; color: #0f172a;">${occurrence.date}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b; font-weight: 500;">Scheduled Time:</td>
                <td style="padding: 6px 0; font-weight: 600; color: #0f172a;">${occurrence.start_time} – ${occurrence.end_time}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b; font-weight: 500;">How Late:</td>
                <td style="padding: 6px 0; font-weight: 600; color: #ef4444;">${lateText}</td>
              </tr>
              ${occurrence.notes ? `
              <tr>
                <td style="padding: 6px 0; color: #64748b; font-weight: 500; vertical-align: top;">Notes:</td>
                <td style="padding: 6px 0; font-style: italic; color: #475569;">${occurrence.notes}</td>
              </tr>` : ''}
            </table>
          </div>
          
          <div style="text-align: center; margin-bottom: 20px;">
            <p style="font-size: 14px; font-weight: 600; color: #475569; margin: 0;">Resolve this item directly from your inbox:</p>
          </div>
          
          <div style="text-align: center; margin: 0 auto; width: 100%;">
            <!-- Button stack (using standard block elements with spacers for compatibility) -->
            <div style="margin-bottom: 12px;">
              <a href="${pushLink}" style="display: inline-block; background-color: #ea580c; color: #ffffff; padding: 12px 24px; text-decoration: none; font-weight: 600; border-radius: 8px; width: 220px; text-align: center; box-shadow: 0 2px 4px rgba(234,88,12,0.15);">
                Push to Tomorrow
              </a>
            </div>
            <div style="margin-bottom: 12px;">
              <a href="${skipLink}" style="display: inline-block; background-color: #4b5563; color: #ffffff; padding: 12px 24px; text-decoration: none; font-weight: 600; border-radius: 8px; width: 220px; text-align: center; box-shadow: 0 2px 4px rgba(75,85,99,0.15);">
                Skip to Next Week
              </a>
            </div>
            <div style="margin-bottom: 12px;">
              <a href="${doneLink}" style="display: inline-block; background-color: #059669; color: #ffffff; padding: 12px 24px; text-decoration: none; font-weight: 600; border-radius: 8px; width: 220px; text-align: center; box-shadow: 0 2px 4px rgba(5,150,105,0.15);">
                Mark as Done Anyway
              </a>
            </div>
          </div>
        </div>
        <div style="text-align: center; padding-top: 20px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #94a3b8; margin-top: 10px;">
          Generated by your Personal Weekly Timetable. Links are protected with a unique token.
        </div>
      </div>
    `,
  };

  await transporter.sendMail(mailOptions);
  console.log(`[SMTP] Overdue notification email sent successfully for occurrence ID ${occurrence.id} ("${occurrence.title}").`);
};

export const sendReminderEmail = async (occurrence, minutesBefore) => {
  const { GMAIL_USER, GMAIL_APP_PASS, EMAIL_TO, BASE_URL, PORT } = process.env;

  if (!GMAIL_USER || !GMAIL_APP_PASS || !EMAIL_TO) {
    console.warn('SMTP/Gmail credentials not fully configured in backend/.env. Skipping reminder email.');
    return;
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: GMAIL_USER,
      pass: GMAIL_APP_PASS,
    },
  });

  const baseUrl = BASE_URL || `http://localhost:${PORT || 5000}`;

  await transporter.sendMail({
    from: `"Personal Timetable" <${GMAIL_USER}>`,
    to: EMAIL_TO,
    subject: `Upcoming Activity: ${occurrence.title}`,
    html: `
      <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #dbeafe; border-radius: 12px; background-color: #f8fafc; color: #0f172a;">
        <div style="border-bottom: 2px solid #2563eb; padding-bottom: 16px; margin-bottom: 18px;">
          <span style="font-size: 20px; font-weight: 700; color: #2563eb;">Upcoming Activity</span>
        </div>
        <p style="font-size: 15px; color: #334155; line-height: 1.6;">
          <strong>${occurrence.title}</strong> starts in about ${minutesBefore} minute${minutesBefore === 1 ? '' : 's'}.
        </p>
        <div style="background: #ffffff; border-left: 4px solid #2563eb; border-radius: 10px; padding: 16px; margin: 18px 0;">
          <p style="margin: 0 0 8px 0; color: #475569;"><strong>Date:</strong> ${occurrence.date}</p>
          <p style="margin: 0; color: #475569;"><strong>Time:</strong> ${occurrence.start_time} - ${occurrence.end_time}</p>
          ${occurrence.notes ? `<p style="margin: 8px 0 0 0; color: #64748b;"><strong>Notes:</strong> ${occurrence.notes}</p>` : ''}
        </div>
        <a href="${baseUrl}" style="display: inline-block; background: #2563eb; color: #ffffff; padding: 11px 18px; border-radius: 8px; text-decoration: none; font-weight: 600;">Open Timetable</a>
      </div>
    `,
  });

  console.log(`[SMTP] Reminder email sent successfully for occurrence ID ${occurrence.id} ("${occurrence.title}").`);
};
