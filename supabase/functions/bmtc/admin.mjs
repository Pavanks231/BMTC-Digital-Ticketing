import { sessionAccount } from './auth.mjs';
import { normalizeRouteCode } from './transitValidation.mjs';

const fail = (message,status=400) => Response.json({message},{status});
const created = (message,id) => Response.json({message,id},{status:201});
const clean = value => typeof value === 'string' && !/[\x00-\x1f\x7f]/.test(value) ? value.trim() : '';

async function conductor(sql,body,config) {
  const employee = clean(body.employeeNumber).toUpperCase();
  const name = clean(body.fullName);
  const email = clean(body.email).toLowerCase();
  const {password,confirmPassword} = body;
  if (!/^[A-Z0-9][A-Z0-9-]{2,39}$/.test(employee)) return fail('Enter a valid conductor ID.');
  if (name.length<2 || name.length>100) return fail('Enter a name between 2 and 100 characters.');
  if (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Enter a valid email address.');
  if (typeof password!=='string' || password.length<8 || new TextEncoder().encode(password).length>72)
    return fail('Use a password between 8 and 72 UTF-8 bytes.');
  if (password!==confirmPassword) return fail('Passwords do not match.');
  const hash = await config.hash(password);
  const [row] = await sql`INSERT INTO bmtc.conductors(employee_number,full_name,email,password_hash)
    VALUES (${employee},${name},${email},${hash}) RETURNING conductor_id`;
  return created('Conductor added successfully.',Number(row.conductor_id));
}

async function bus(sql,body) {
  const registration = clean(body.registrationNumber).toUpperCase();
  if (!/^KA-\d{2}-[A-Z]{1,3}-\d{4}$/.test(registration)) return fail('Enter a bus number such as KA-01-F-0000.');
  if (!['ordinary','express','ac','vayu_vajra'].includes(body.serviceType)) return fail('Choose a valid service type.');
  const [row] = await sql`INSERT INTO bmtc.buses(registration_number,service_type)
    VALUES (${registration},${body.serviceType}) RETURNING bus_id`;
  return created('Bus added successfully.',Number(row.bus_id));
}

async function route(sql,body) {
  const {value:{routeCode},errors} = normalizeRouteCode(body.routeCode);
  const name = clean(body.routeName);
  const stops = Array.isArray(body.stops) ? body.stops.map(clean) : [];
  if (errors.length || ['.','..'].includes(routeCode)) return fail('Enter a valid route code.');
  if (!name || name.length>100) return fail('Enter a route name up to 100 characters.');
  if (stops.length<2 || stops.length>200 || stops.some(s=>!s || s.length>255))
    return fail('Enter 2 to 200 stops, one per line.');
  if (!['city','extended'].includes(body.areaScope)) return fail('Choose a route area.');
  if (body.shaktiEligible!==undefined && typeof body.shaktiEligible!=='boolean') return fail('Invalid Shakti route eligibility.');
  const ordered = JSON.stringify(stops);
  await sql.begin(async tx=>{
    await tx`INSERT INTO bmtc.routes(route_code,route_name,area_scope,shakti_eligible,source_name)
      VALUES (${routeCode},${name},${body.areaScope},${body.shaktiEligible===true},'admin')`;
    await tx`INSERT INTO bmtc.stops(stop_name)
      SELECT DISTINCT value FROM jsonb_array_elements_text(${ordered}::text::jsonb)
      ORDER BY value ON CONFLICT(stop_name) DO NOTHING`;
    // Preserve repeated stops. The sequence belongs to the direction, not the stop.
    await tx`WITH directions AS (
      INSERT INTO bmtc.route_directions(route_code,direction_name,route_description,source_stop_count)
      SELECT ${routeCode}::text,dir,${name}::text,${stops.length}::smallint
      FROM (VALUES ('Outbound'),('Inbound')) AS names(dir)
      RETURNING route_direction_id,direction_name,source_stop_count)
      INSERT INTO bmtc.route_stops(route_direction_id,stop_id,sequence_number)
      SELECT d.route_direction_id,s.stop_id,
        CASE WHEN d.direction_name='Outbound' THEN p.n ELSE d.source_stop_count+1-p.n END
      FROM jsonb_array_elements_text(${ordered}::text::jsonb) WITH ORDINALITY AS p(label,n)
      JOIN bmtc.stops s ON s.stop_name=p.label CROSS JOIN directions d`;
  });
  return created('Route added with outbound and inbound stops.');
}

export async function adminCatalog(request,path,sql,config) {
  if (!await sessionAccount(request,'admin',sql,config)) return fail('Please sign in as admin.',401);
  if (request.method==='GET' && path==='/api/admin/bus-qrs') {
    const rows = await sql`SELECT registration_number FROM bmtc.buses WHERE is_active ORDER BY registration_number`;
    const buses = rows.map(({registration_number:registrationNumber})=>({
      registrationNumber,qrValue:'bmtc://bus/'+encodeURIComponent(registrationNumber),
    }));
    return Response.json({buses},{headers:{'Cache-Control':'no-store'}});
  }
  if (request.method!=='POST') return fail('Unknown resource.',404);
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||'')) return fail('Expected JSON.',415);
  const body = await request.json().catch(()=>null);
  if (!body || typeof body!=='object' || Array.isArray(body)) return fail('Invalid form data.');
  switch(path) {
    case '/api/admin/conductors': return conductor(sql,body,config);
    case '/api/admin/routes': return route(sql,body);
    case '/api/admin/buses': return bus(sql,body);
    default: return fail('Unknown resource.',404);
  }
}
