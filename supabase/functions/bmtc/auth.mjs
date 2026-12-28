import { findConductorDashboard } from './dashboard.mjs';

const roles = {
  passenger: ['/api', 'bmtc_session', '/api/auth/me', 43200],
  conductor: ['/api/conductor', 'bmtc_conductor_session', '/api/conductor/dashboard', 43200],
  admin: ['/api/admin', 'bmtc_admin_session', '/api/admin/session', 28800],
};
const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
const digest = async text => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))));
const error = (status,message) => Response.json({message},{status});
const invalid = () => error(401,'Incorrect ID or password.');

function normalize(role, value) {
  if (typeof value !== 'string' || value.length > 254 || /[\x00-\x1f\x7f]/.test(value)) return null;
  const id = value.trim().toUpperCase();
  if (role === 'admin') return /^[A-Z0-9][A-Z0-9._-]{2,39}$/.test(id) ? id : null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id)) return value.trim().toLowerCase();
  if (role === 'conductor') return /^[A-Z0-9][A-Z0-9-]{2,39}$/.test(id) ? id : null;
  const digits = id.replace(/[ ()-]/g,'');
  return /^(?:0|\+?91)?\d{10}$/.test(digits) ? '+91'+digits.slice(-10) : null;
}

async function allowed(sql, key, limit) {
  const [row] = await sql`INSERT INTO bmtc.login_limits AS l VALUES
    (${await digest(key)}, 1, now()+interval '15 minutes')
    ON CONFLICT (bucket) DO UPDATE SET
      attempts=CASE WHEN l.expires_at <= now() THEN 1 ELSE l.attempts+1 END,
      expires_at=CASE WHEN l.expires_at <= now() THEN excluded.expires_at ELSE l.expires_at END
    RETURNING attempts`;
  return row.attempts <= limit;
}

async function account(sql, role, id, config, bySubject=false) {
  if (role === 'admin') {
    if (!config.adminId || !/^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/.test(config.adminHash)) throw Error();
    return id === config.adminId ? {id,password_hash:config.adminHash} : null;
  }
  const subject = bySubject ? id : null;
  const identifier = bySubject ? null : id;
  const rows = role === 'passenger'
    ? await sql`SELECT passenger_id AS id,password_hash,full_name,email,created_at,senior_verification_status
      FROM bmtc.passengers WHERE is_active AND (passenger_id=${subject}
      OR lower(email)=${identifier} OR mobile_number=${identifier})`
    : await sql`SELECT conductor_id AS id,password_hash,full_name,email FROM bmtc.conductors
      WHERE is_active AND (conductor_id=${subject} OR upper(employee_number)=${identifier}
      OR lower(email)=${identifier})`;
  return rows.length === 1 ? rows[0] : null;
}

async function profile(sql, role, row, dashboard=false) {
  if (role === 'admin') return {admin:{id:row.id,concessionReview:true}};
  const user = {id:Number(row.id),fullName:row.full_name,email:row.email};
  if (role === 'conductor') return dashboard ? findConductorDashboard(sql,user.id) : {conductor:user};
  const [info] = await sql`SELECT EXISTS(SELECT 1 FROM bmtc.student_passes
    WHERE passenger_id=${row.id} AND status='verified'
    AND (now() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN valid_from AND valid_until) AS valid,
    ARRAY(SELECT concession FROM bmtc.passenger_concessions WHERE passenger_id=${row.id}
    AND verified_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date) AS concessions`;
  return {passenger:{...user,createdAt:row.created_at,seniorVerificationStatus:row.senior_verification_status,
    hasValidStudentPass:info.valid,verifiedConcessions:info.concessions}};
}

function cookie(role,token) {
  const [path,name,,seconds] = roles[role];
  return {'Set-Cookie':name+'='+token+'; Path='+path+'; Max-Age='+(token ? seconds : 0)+'; HttpOnly; Secure; SameSite=Lax',
    'Cache-Control':'no-store'};
}

async function tokenHash(request,role) {
  const prefix = roles[role][1]+'=';
  const token = request.headers.get('cookie')?.split(/;\s*/).find(c=>c.startsWith(prefix))?.slice(prefix.length);
  return /^[a-f0-9]{64}$/.test(token) ? digest(token) : null;
}

export async function sessionAccount(request,role,sql,config) {
  const hash = await tokenHash(request,role);
  if (!hash) return null;
  const [session] = await sql`SELECT subject,credential_version FROM bmtc.password_sessions
    WHERE token_hash=${hash} AND account_role=${role} AND expires_at>now()`;
  if (!session) return null;
  const row = await account(sql,role,session.subject,config,true);
  return row && await digest(row.password_hash) === session.credential_version ? row : null;
}

async function login(request,role,sql,config) {
  const client = request.headers.get('x-bmtc-client') || 'unknown';
  const limited = () => error(429,'Too many attempts. Try again in 15 minutes.');
  if (!await allowed(sql,'client:'+client,30)) return limited();
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) return error(415,'Expected JSON.');
  if (Number(request.headers.get('content-length')) > 4096) return error(413,'Request too large.');
  const body = await request.json().catch(()=>null);
  const id = normalize(role,role === 'admin' ? body?.id : body?.identifier);
  const password = body?.password;
  if (!id || typeof password !== 'string' || !password || encoder.encode(password).length>72)
    return error(400,'Enter a valid identifier and password.');
  if (!await allowed(sql,role+':'+id,10)) return limited();
  const row = await account(sql,role,id,config);
  // Keep the bcrypt work for unknown accounts. A missing account always fails.
  const fallback = '$2b$12$' + '.'.repeat(53);
  const matches = await config.compare(password,row?.password_hash ?? fallback);
  if (!row || !matches) return invalid();
  return issueSession(sql,role,row);
}

export { normalize, allowed, account };
export async function issueSession(sql,role,row) {
  // Bound cleanup work on successful sign-in.
  await sql`DELETE FROM bmtc.password_sessions WHERE token_hash IN
    (SELECT token_hash FROM bmtc.password_sessions WHERE expires_at<=now() LIMIT 100)
    AND expires_at<=now()`;
  await sql`DELETE FROM bmtc.login_limits WHERE bucket IN
    (SELECT bucket FROM bmtc.login_limits WHERE expires_at<=now() LIMIT 100)
    AND expires_at<=now()`;
  const data = await profile(sql,role,row);
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await sql`INSERT INTO bmtc.password_sessions VALUES
    (${await digest(token)},${role},${String(row.id)},${await digest(row.password_hash)},
     now()+${roles[role][3]}::integer * interval '1 second')`;
  return Response.json(data,{headers:cookie(role,token)});
}

export async function authenticate(request,path,sql,config) {
  for (const [role,[base,,read]] of Object.entries(roles)) {
    if (request.method==='POST' && path===base+'/auth/login') return login(request,role,sql,config);
    if (request.method==='POST' && path===base+'/auth/logout') {
      const hash = await tokenHash(request,role);
      if (hash) await sql`DELETE FROM bmtc.password_sessions WHERE token_hash=${hash} AND account_role=${role}`;
      return new Response(null,{status:204,headers:cookie(role,'')});
    }
    if (request.method==='GET' && path===read) {
      const row = await sessionAccount(request,role,sql,config);
      const data = row && await profile(sql,role,row,true);
      return data ? Response.json(data,{headers:{'Cache-Control':'no-store'}}) : error(401,'Please sign in.');
    }
  }
  return null;
}




