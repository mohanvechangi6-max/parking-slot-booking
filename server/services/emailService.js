const nodemailer = require('nodemailer');
const env = require('../config/env');
const { escapeHtml } = require('../utils/format');

// Messages captured when EMAIL_TRANSPORT=memory (used by the automated tests).
const outbox = [];
let transporter = null;
let mode = null;

const getTransport = () => {
  if (transporter) return transporter;
  if (process.env.EMAIL_TRANSPORT === 'memory') {
    mode = 'memory';
    transporter = { sendMail: async (message) => { outbox.push(message); return { messageId: `memory-${outbox.length}` }; } };
  } else if (env.smtp.host) {
    mode = 'smtp';
    transporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
    });
  } else {
    // No SMTP configured: print emails to the server console so local
    // development still works. Production must configure SMTP.
    mode = 'console';
    transporter = {
      sendMail: async (message) => {
        const line = '='.repeat(72);
        console.log(`\n${line}\n[email:console] SMTP is not configured, so this email was NOT sent. Copy it from here.\n[email:console] To: ${message.to}\n[email:console] Subject: ${message.subject}\n[email:console] ${message.text}\n${line}\n`);
        return { messageId: 'console' };
      },
    };
  }
  return transporter;
};

const layout = (title, bodyHtml) => `<!doctype html><html><body style="margin:0;background:#f3f5f3;font-family:Arial,sans-serif;color:#17231f">
<div style="max-width:560px;margin:24px auto;background:#fff;border:1px solid #dfe5df;border-radius:16px;padding:28px">
<div style="font-size:20px;font-weight:700;margin-bottom:16px">Park<span style="color:#1d4f9f">Bay</span></div>
<h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(title)}</h1>
${bodyHtml}
<p style="margin-top:28px;font-size:12px;color:#7a857d">You received this email because of activity on your ParkBay account.</p>
</div></body></html>`;

const sendEmail = async ({ to, subject, text, html, attachments }) => {
  try {
    await getTransport().sendMail({
      from: env.smtp.from,
      to,
      subject,
      text,
      html: html || layout(subject, `<p>${escapeHtml(text)}</p>`),
      attachments,
    });
    return true;
  } catch (error) {
    console.error(`Unable to send email "${subject}":`, error.message);
    return false;
  }
};

const getEmailMode = () => { getTransport(); return mode; };

module.exports = { sendEmail, layout, outbox, getEmailMode };
