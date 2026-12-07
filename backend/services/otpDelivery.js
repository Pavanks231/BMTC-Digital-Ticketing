import nodemailer from 'nodemailer';

export class OtpDeliveryError extends Error {
  constructor(message, status = 503) {
    super(message);
    this.name = 'OtpDeliveryError';
    this.status = status;
  }
}

let transporter;
let transporterKey;

function createEmailTransport() {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASSWORD;
  const from = process.env.SMTP_FROM?.trim();
  if (!host || !Number.isInteger(port) || port < 1 || port > 65_535 || !user || !pass || !from) {
    throw new OtpDeliveryError('Email one-time codes are not configured. Set the SMTP settings in backend/.env.');
  }
  const secure = String(process.env.SMTP_SECURE || (port === 465)).toLowerCase() === 'true';
  const key = `${host}:${port}:${secure}:${user}`;
  if (!transporter || transporterKey !== key) {
    transporter = nodemailer.createTransport({ host, port, secure, auth: { user, pass } });
    transporterKey = key;
  }
  return { mailer: transporter, from };
}

export function assertOtpDeliveryReady(channel) {
  const provider = (process.env.OTP_PROVIDER || 'demo').trim().toLowerCase();
  const isProduction = process.env.NODE_ENV === 'production';
  if (provider === 'demo') {
    if (isProduction) throw new OtpDeliveryError('Demo one-time codes are disabled in production. Configure email delivery.');
    return;
  }
  if (provider !== 'email') throw new OtpDeliveryError('OTP_PROVIDER must be set to demo or email.');
  if (channel !== 'email') return;
  createEmailTransport();
}

export async function deliverOtpCode({ code, destination, channel, purpose }) {
  assertOtpDeliveryReady(channel);
  const provider = (process.env.OTP_PROVIDER || 'demo').trim().toLowerCase();
  if (provider === 'demo') return { demoCode: code };

  if (channel !== 'email') return { demoCode: code };

  const { mailer, from } = createEmailTransport();
  const labels = {
    login: 'sign in',
    email_verification: 'verify your email',
    password_reset: 'reset your password',
  };
  const purposeLabel = labels[purpose] || 'verify your account';
  try {
    await mailer.sendMail({
      from,
      to: destination,
      subject: 'Your BMTC ticketing verification code',
      text: `Use ${code} to ${purposeLabel}. It expires in 5 minutes. Do not share this code.`,
      html: `<p>Use <strong>${code}</strong> to ${purposeLabel}.</p><p>It expires in 5 minutes. Do not share this code.</p>`,
    });
    return { delivered: 'email' };
  } catch {
    throw new OtpDeliveryError('The verification email could not be sent. Check SMTP settings and try again.', 502);
  }
}
