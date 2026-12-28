import { createOtpEmailSender } from './email.mjs';
import bcrypt from 'npm:bcryptjs@3.0.3';
import postgres from 'npm:postgres@3.4.7';
import { handle } from './handler.mjs';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 1 });
Deno.serve(request => handle(request, Deno.env.get('BMTC_EDGE_SECRET'), sql, {
  keyId: Deno.env.get('RZP_KEY_ID'),
  keySecret: Deno.env.get('RZP_KEY_SECRET'),
  compare: bcrypt.compare,
  hash: (password: string) => bcrypt.hash(password, 12),
  otpKey: Deno.env.get('BMTC_OTP_SECRET'),
  sendCode: createOtpEmailSender({
    provider: Deno.env.get('BMTC_OTP_EMAIL_PROVIDER'),
    resendKey: Deno.env.get('RESEND_API_KEY'),
    resendFrom: Deno.env.get('BMTC_EMAIL_FROM'),
    gmailUser: Deno.env.get('BMTC_GMAIL_USER'),
    gmailAppPassword: Deno.env.get('BMTC_GMAIL_APP_PASSWORD'),
  }),
  adminId: Deno.env.get('ADMIN_ID')?.trim().toUpperCase(),
  adminHash: Deno.env.get('ADMIN_PASSWORD_HASH'),
}));




