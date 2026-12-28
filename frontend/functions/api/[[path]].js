// Keep the existing /api cookie paths on the Pages domain.
export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  if (!env.BMTC_EDGE_SECRET) {
    return Response.json({ message: 'Ticketing service is not configured.' }, { status: 503 });
  }
  if (!['GET', 'HEAD'].includes(request.method) && request.headers.get('origin') !== url.origin) {
    return Response.json({ message: 'Request origin is not allowed.' }, { status: 403 });
  }
  if (request.method === 'POST' && url.pathname === '/api/auth/otp/registration/request') {
    if (Number(request.headers.get('content-length')) > 4096) return new Response(null, {status:413});
    const body = await request.clone().json().catch(() => null);
    if (!body || body.website || request.headers.get('sec-fetch-site') === 'cross-site') {
      return Response.json({message:'Invalid registration request.'}, {status:400});
    }
  }
  const headers = new Headers();
  const sessions = (request.headers.get('cookie') || '').split(';')
    .map(cookie => cookie.trim())
    .filter(cookie => /^bmtc_(?:session|admin_session|conductor_session)=/.test(cookie));
  if (sessions.length) headers.set('cookie', sessions.join('; '));
  for (const name of ['content-type', 'accept']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set('x-bmtc-client', request.headers.get('cf-connecting-ip') || 'unknown');
  headers.set('x-bmtc-proxy', env.BMTC_EDGE_SECRET);
  const project = env.BMTC_SUPABASE_PROJECT_REF || 'kwurywwyafhdfycpxtpk';
  if (!/^[a-z0-9]{20}$/.test(project)) {
    return Response.json({ message: 'Ticketing service is not configured.' }, { status: 503 });
  }
  const target = 'https://' + project + '.supabase.co/functions/v1/bmtc' + url.pathname + url.search;
  const response = await fetch(target, {
    method: request.method,
    headers,
    body: request.body,
    redirect: 'manual',
  }).catch(() => null);
  if (!response || (response.status >= 300 && response.status < 400)) {
    return Response.json({ message: 'Ticketing service unavailable.' }, { status: 502 });
  }
  const outgoing = new Headers(response.headers);
  outgoing.delete('set-cookie');
  for (const cookie of response.headers.getSetCookie()) {
    if (/^bmtc_(?:session|admin_session|conductor_session)=/.test(cookie)) {
      outgoing.append('set-cookie', cookie);
    }
  }
  const result = new Response(response.body, { status: response.status, headers: outgoing });
  result.headers.set('Cache-Control', 'no-store');
  return result;
}


