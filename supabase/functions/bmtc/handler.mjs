import { studentApplications } from './studentApplications.mjs';
import { assisted } from './assisted.mjs';
import { checkout } from './checkout.mjs';
import { scanner } from './scanner.mjs';
import { studentPass } from './student.mjs';
import { concessions } from './concessions.mjs';
import { boarding } from './boarding.mjs';
import { FareQuoteError } from './fareQuote.mjs';
import { conductorTrips } from './trips.mjs';
import { adminCatalog } from './admin.mjs';
import { passengerCodes } from './codes.mjs';
import { authenticate } from './auth.mjs';
import { catalog } from './catalog.mjs';
export async function handle(request, secret, sql, config = {}) {
  if (!secret || request.headers.get('x-bmtc-proxy') !== secret) {
    return Response.json({ message: 'Unauthorized' }, { status: 401 });
  }
  const path = new URL(request.url).pathname.replace(/^\/(?:functions\/v1\/)?bmtc\//, '/');
  try {
    const codes = await passengerCodes(request,path,sql,config);
    if (codes) return codes;
    const response = await authenticate(request, path, sql, config);
    if (response) return response;
  } catch {
    return Response.json({message:'Sign-in service unavailable.'}, {status:503});
  }
  try {
    for (const endpoint of [boarding,concessions,studentApplications,studentPass,checkout,scanner,assisted]) {
      const result=await endpoint(request,path,sql,config);
      if (result) return result;
    }
  } catch (error) {
    if (error instanceof FareQuoteError) return Response.json({message:error.message},{status:error.status});
    return Response.json({message:'Passenger services unavailable.'},{status:503});
  }
  if (path==='/api/conductor/trip-options' || path.startsWith('/api/conductor/trips')) {
    try {
      return await conductorTrips(request,path,sql,config);
    } catch {
      return Response.json({message:'Trip service unavailable.'},{status:503});
    }
  }
  if (path.startsWith('/api/admin/')) {
    try {
      return await adminCatalog(request,path,sql,config);
    } catch (error) {
      if (error.code === '23505') return Response.json({message:'This ID, email, route code or bus number already exists.'},{status:409});
      return Response.json({message:'Admin service unavailable.'},{status:503});
    }
  }
  if (request.method === 'GET' && path === '/api/health') {
    try {
      await sql`select 1 from bmtc.routes limit 1`;
      return Response.json({ status: 'ok', database: 'connected' });
    } catch {
      return Response.json({ status: 'unavailable', database: 'disconnected' }, { status: 503 });
    }
  }
  if (request.method === 'GET' && path.startsWith('/api/transit/')) {
    try {
      return await catalog(new URL(request.url), path, sql);
    } catch {
      return Response.json({message:'Catalog unavailable.'}, {status:503});
    }
  }
  return Response.json({ message: 'This API operation is unavailable.' }, { status: 503 });
}










