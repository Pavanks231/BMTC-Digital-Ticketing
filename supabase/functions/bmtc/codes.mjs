import {createHmac, randomBytes, randomInt, timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {account, allowed, normalize, issueSession} from './auth.mjs';

const routes = new Map([
  ['otp/request','login'], ['otp/verify','login'],
  ['otp/registration/request','email_verification'], ['otp/registration/verify','email_verification'],
  ['password-reset/request','password_reset'], ['password-reset/confirm','password_reset'],
  ['register','email_verification'],
]);
const fail = (status,message) => Response.json({message},{status});
const invalid = () => fail(401,'The verification code is invalid or expired. Request a new code.');
const limited = () => fail(429,'Too many attempts. Please try again later.');
const unavailable = () => fail(503,'Email delivery is unavailable. Please try again later.');
const duplicate = () => fail(409,'This email or mobile number is already registered. Please sign in.');
const mac = (key,...values) => createHmac('sha256',key).update(JSON.stringify(values)).digest('hex');

async function requestCode(sql,config,email,purpose,subject) {
  if (!await allowed(sql,'send:'+email,5)) return limited();
  const code = String(randomInt(100000,1000000));
  const hash = mac(config.otpKey,purpose,email,subject,code);
  const id = await sql.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${email}))`;
    await tx`DELETE FROM bmtc.passenger_login_otps WHERE email=${email} AND purpose=${purpose}`;
    const [row] = await tx`INSERT INTO bmtc.passenger_login_otps(email,purpose,code_hash,expires_at)
      VALUES (${email},${purpose},${hash},now()+interval '5 minutes') RETURNING otp_id`;
    return row.otp_id;
  });
  try {
    await config.sendCode(email,purpose,code);
  } catch {
    await sql`DELETE FROM bmtc.passenger_login_otps WHERE otp_id=${id}`;
    return unavailable();
  }
  return Response.json({message:'Check your email for a six-digit code.',emailOnly:true});
}

async function verify(tx,config,email,purpose,user,body,register) {
  await tx`SELECT pg_advisory_xact_lock(hashtext(${email}))`;
  const [row] = await tx`SELECT otp_id,code_hash,consumed_at FROM bmtc.passenger_login_otps
    WHERE email=${email} AND purpose=${purpose} AND expires_at>clock_timestamp() AND attempts<5
    ORDER BY otp_id DESC LIMIT 1 FOR UPDATE`;
  if (!row || Boolean(row.consumed_at)!==register) return invalid();
  const expected = register
    ? mac(config.otpKey,'proof',email,body.emailVerificationToken)
    : mac(config.otpKey,purpose,email,String(user?.id ?? ''),body.otp);
  if (row.code_hash.length!==64 || !timingSafeEqual(Buffer.from(expected),Buffer.from(row.code_hash))) {
    await tx`UPDATE bmtc.passenger_login_otps SET attempts=attempts+1 WHERE otp_id=${row.otp_id}`;
    return invalid();
  }
  if (!register && purpose==='email_verification') {
    const verificationToken = randomBytes(32).toString('hex');
    await tx`UPDATE bmtc.passenger_login_otps SET consumed_at=now(),attempts=0,
      code_hash=${mac(config.otpKey,'proof',email,verificationToken)},expires_at=now()+interval '10 minutes'
      WHERE otp_id=${row.otp_id}`;
    return Response.json({verificationToken,emailOnly:true},{headers:{'Cache-Control':'no-store'}});
  }
  await tx`DELETE FROM bmtc.passenger_login_otps WHERE otp_id=${row.otp_id}`;
  if (register) {
    const hash = await config.hash(body.password);
    const [created] = await tx`INSERT INTO bmtc.passengers(full_name,email,password_hash,mobile_number)
      VALUES (${body.fullName.trim()},${email},${hash},${body.mobileNumber}) ON CONFLICT DO NOTHING RETURNING passenger_id`;
    if (!created) return duplicate();
    return issueSession(tx,'passenger',await account(tx,'passenger',email,config));
  }
  const current = await account(tx,'passenger',email,config);
  if (!current || current.id!==user.id) return invalid();
  if (purpose==='login') return issueSession(tx,'passenger',current);
  const hash = await config.hash(body.password);
  const changed = await tx`UPDATE bmtc.passengers SET password_hash=${hash}, updated_at=now()
    WHERE passenger_id=${user.id} AND lower(email)=${email} AND is_active RETURNING passenger_id`;
  if (!changed.length) return invalid();
  await tx`DELETE FROM bmtc.password_sessions WHERE account_role='passenger' AND subject=${String(user.id)}`;
  await tx`DELETE FROM bmtc.passenger_login_otps WHERE email=${email}`;
  return Response.json({message:'Password changed. Sign in with your new password.'});
}

export async function passengerCodes(request,path,sql,config) {
  if (request.method!=='POST' || !path.startsWith('/api/auth/')) return null;
  const operation = path.slice('/api/auth/'.length);
  const purpose = routes.get(operation);
  if (!purpose) return null;
  const sending = operation.endsWith('/request');
  const register = operation==='register';
  const signup = purpose==='email_verification';
  const client = request.headers.get('x-bmtc-client') || 'unknown';
  if (!await allowed(sql,'codes:'+client,40)) return limited();
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) return fail(415,'Expected JSON.');
  const body = await request.json().catch(()=>null);
  const id = normalize('passenger',register ? body?.email : body?.identifier);
  if (!id || (signup && (!id.includes('@') || (!register && body.purpose!==purpose))))
    return fail(400,'Enter a valid email address.');
  if (register || operation==='password-reset/confirm') {
    if (typeof body.password!=='string' || body.password.length<8 || Buffer.byteLength(body.password)>72 ||
        body.password!==body.confirmPassword) return fail(400,'Enter matching passwords of 8 characters or more, up to 72 bytes.');
  }
  if (register && (typeof body.fullName!=='string' || body.fullName.trim().length<2 ||
      body.fullName.length>100 || /[\x00-\x1f\x7f]/.test(body.fullName) ||
      typeof body.emailVerificationToken!=='string' || !/^[a-f0-9]{64}$/.test(body.emailVerificationToken)))
    return fail(400,'Verify your email and enter your full name.');
  if (!register && !sending && (typeof body.otp!=='string' || !/^\d{6}$/.test(body.otp))) return invalid();
  if (purpose === 'login' && !id.includes('@')) return fail(400, 'Sign in with your mobile number and password, or use email for an OTP.');
  if (register) {
    const input = body.mobileNumber ?? '';
    const mobile = typeof input === 'string' && input.trim() ? normalize('passenger', input) : null;
    if (typeof input !== 'string' || (input.trim() && !/^\+91[6-9]\d{9}$/.test(mobile ?? ''))) {
      return fail(400, 'Enter a valid 10-digit Indian mobile number.');
    }
    body.mobileNumber = mobile;
  }
  const user = await account(sql,'passenger',id,config);
  if (!signup && !user) return sending ? fail(404,'No active account found. Please sign up first.') : invalid();
  if (signup && user) return duplicate();
  const email = signup ? id : user.email.toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)) return fail(400,'Enter a valid email address.');
  if (!config.otpKey || config.otpKey.length<32) return unavailable();
  if (sending) return requestCode(sql,config,email,purpose,String(user?.id ?? ''));
  return sql.begin(tx=>verify(tx,config,email,purpose,user,body,register));
}
