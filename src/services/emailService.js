/**
 * Free Email Verification Delivery Service (Zero extra dependencies, HTTPS API).
 * Supports:
 * 1. Resend (https://resend.com — Free tier: 100 emails/day, 3,000/month, custom domain support)
 * 2. Brevo (https://brevo.com — Free tier: 300 emails/day, custom domain or verified sender)
 * 3. Console fallback in non-production when no API key is configured.
 */

function getEmailProviderStatus() {
  if (process.env.RESEND_API_KEY) return 'resend';
  if (process.env.BREVO_API_KEY) return 'brevo';
  return 'console-dev';
}

function parseFromAddress(rawFrom) {
  const str = String(rawFrom || '').trim();
  const match = str.match(/^(.+?)\s*<([^>]+)>$/);
  if (match) {
    return { name: match[1].replace(/^["']|["']$/g, '').trim(), email: match[2].trim() };
  }
  return { name: 'RoktoHelp', email: str || 'noreply@roktohelp.org' };
}

function buildOtpEmailContent({ code, purpose }) {
  const purposeLabel =
    purpose === 'register'
      ? 'Account Registration'
      : purpose === 'guest_request'
      ? 'Emergency Blood Request Verification'
      : 'Email Verification';

  const subject = `RoktoHelp Verification Code: ${code}`;
  const text = [
    `RoktoHelp - ${purposeLabel}`,
    '',
    `Your 6-digit verification code is: ${code}`,
    'This code expires in 10 minutes.',
    '',
    'If you did not request this code, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;color:#0f172a;">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:16px;">
        <span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:#e11d48;"></span>
        <strong style="font-size:18px;letter-spacing:-0.02em;">Rakto<span style="color:#e11d48;">Link</span></strong>
      </div>
      <p style="margin:0 0 8px;font-size:13px;font-weight:700;color:#0b6e5c;text-transform:uppercase;letter-spacing:0.06em;">${purposeLabel}</p>
      <h2 style="margin:0 0 12px;font-size:20px;">Verify your email address</h2>
      <p style="margin:0 0 18px;font-size:14px;color:#475569;line-height:1.5;">
        Enter the 6-digit verification code below to continue on RoktoHelp. This code expires in <strong>10 minutes</strong>.
      </p>
      <div style="background:#f8fafc;border:1.5px dashed #cbd5e1;border-radius:12px;padding:16px;text-align:center;margin-bottom:18px;">
        <span style="font-family:'JetBrains Mono',Consolas,monospace;font-size:28px;font-weight:800;letter-spacing:8px;color:#092f2b;">${code}</span>
      </div>
      <p style="margin:0;font-size:12px;color:#64748b;">
        If you did not request this verification code, please ignore this email.
      </p>
    </div>
  `.trim();

  return { subject, text, html };
}

async function sendViaResend({ to, subject, text, html, from }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      text,
      html,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Resend delivery failed (${res.status}): ${errText || res.statusText}`);
  }
  return { sent: true, provider: 'resend' };
}

async function sendViaBrevo({ to, subject, text, html, from }) {
  const sender = parseFromAddress(from);
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': process.env.BREVO_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      sender,
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Brevo delivery failed (${res.status}): ${errText || res.statusText}`);
  }
  return { sent: true, provider: 'brevo' };
}

async function sendOtpEmail({ to, code, purpose = 'register' }) {
  const provider = getEmailProviderStatus();
  const { subject, text, html } = buildOtpEmailContent({ code, purpose });
  const defaultFrom =
    provider === 'resend' ? 'RoktoHelp <onboarding@resend.dev>' : 'RoktoHelp <noreply@roktohelp.org>';
  const from = process.env.EMAIL_FROM || process.env.SMTP_FROM || defaultFrom;

  if (provider === 'resend') {
    return sendViaResend({ to, subject, text, html, from });
  }
  if (provider === 'brevo') {
    return sendViaBrevo({ to, subject, text, html, from });
  }

  if (process.env.NODE_ENV === 'production') {
    console.warn('[RoktoHelp Email] No RESEND_API_KEY or BREVO_API_KEY configured in production; OTP email not dispatched.');
    return { sent: false, provider: 'none' };
  }
  return { sent: false, provider: 'console-dev' };
}

module.exports = {
  getEmailProviderStatus,
  sendOtpEmail,
  buildOtpEmailContent,
};
