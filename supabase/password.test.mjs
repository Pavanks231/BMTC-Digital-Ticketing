import {test,after,before} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import {handle} from './functions/bmtc/handler.mjs';


const {PGlite}=createRequire(import.meta.url)('@electric-sql/pglite');
const db=new PGlite();
const password=crypto.randomUUID();
const config={compare:bcrypt.compare,adminId:'TEST-ADMIN',adminHash:await bcrypt.hash(password,4)};
const sql=async (strings,...values)=>sql.unsafe(strings.reduce((s,v,i)=>s+'$'+i+v),values);
sql.json = value => JSON.stringify(value);
sql.unsafe=async (text,values)=>(await db.query(text,values)).rows;
sql.begin = callback => db.transaction(async transaction => {
  const tx = async (strings,...values) =>
    (await transaction.query(strings.reduce((s,v,i)=>s+'$'+i+v),values)).rows;
  tx.unsafe=async (text,values)=>(await transaction.query(text,values)).rows;
  return callback(tx);
});
const sent=[];
config.otpKey=crypto.randomUUID();
config.hash=value=>bcrypt.hash(value,4);
config.sendCode=async (email,purpose,code)=>sent.push({email,purpose,code});
before(async()=>{
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  for(const file of ['20261215000100_bmtc_schema','20261215000200_password_sessions','20261215000300_student_pass_applications','20261215000400_concession_evidence','20261215000500_student_college_document']){
    const ddl=await readFile(new URL('./migrations/'+file+'.sql',import.meta.url),'utf8');
    await db.exec('BEGIN;'+ddl+'COMMIT;');
  }
  await sql`INSERT INTO bmtc.passengers(full_name,email,mobile_number,password_hash)
    VALUES ('Test','test@example.org','+919000000000',${config.adminHash})`;
  await sql`INSERT INTO bmtc.conductors(full_name,email,employee_number,password_hash)
    VALUES ('Test','staff@example.org','CON-001',${config.adminHash})`;
});
after(()=>db.close());
function send(path,body,cookie='',ip='client'){
  const req=new Request('https://example.org/api/'+path,{method:body?'POST':'GET',
    headers:{cookie,'content-type':'application/json','x-bmtc-client':ip,'x-bmtc-proxy':'test'},
    body:JSON.stringify(body)});
  return handle(req,'test',sql,config);
}
async function sign(path,body){
  const response=await send(path,{...body,password});
  assert.equal(response.status,200);
  assert.doesNotMatch(await response.text(),/password|token_hash/);
  const cookie=response.headers.get('set-cookie');
  assert.match(cookie,/HttpOnly; Secure; SameSite=Lax/);
  return cookie.split(';')[0];
}
for(const [role,base,read,body] of [
  ['passenger','','auth/me',{identifier:'Test@example.org'}],
  ['conductor','conductor/','conductor/dashboard',{identifier:'con-001'}],
  ['admin','admin/','admin/session',{id:'test-admin'}],
]){
  test(role+' sign-in, session, separation and logout',async()=>{
    const cookie=await sign(base+'auth/login',body);
    const result=await send(read,undefined,cookie);
    assert.equal(result.status,200);
    assert.ok((await result.json())[role].id);
    const other=role==='admin'?'auth/me':'admin/session';
    const forged=cookie.replace(/^[^=]+/,role==='admin'?'bmtc_session':'bmtc_admin_session');
    assert.equal((await send(other,undefined,forged)).status,401);
    assert.equal((await send(base+'auth/logout',{},cookie)).status,204);
    assert.equal((await send(read,undefined,cookie)).status,401);
  });
}
test('mobile sign-in and expiry',async()=>{
  const cookie=await sign('auth/login',{identifier:'9000000000'});
  await db.exec("UPDATE bmtc.password_sessions SET expires_at=now()-interval '1 second'");
  assert.equal((await send('auth/me',undefined,cookie)).status,401);
});
test('wrong password, unknown email and malformed input',async()=>{
  for(const identifier of ['test@example.org','absent@example.org'])
    assert.equal((await send('auth/login',{identifier,password:'wrong'})).status,401);
  assert.equal((await send('auth/login',{identifier:[],password})).status,400);
});
test('disabled account invalidates cookie',async()=>{
  const cookie=await sign('auth/login',{identifier:'test@example.org'});
  await db.exec('UPDATE bmtc.passengers SET is_active=false');
  assert.equal((await send('auth/me',undefined,cookie)).status,401);
});
test('credential rotation invalidates admin cookie',async t=>{
  const original=config.adminHash;
  t.after(()=>{config.adminHash=original;});
  const cookie=await sign('admin/auth/login',{id:'TEST-ADMIN'});
  config.adminHash=await bcrypt.hash(crypto.randomUUID(),4);
  assert.equal((await send('admin/session',undefined,cookie)).status,401);
});
test('throttle by account and client',async t=>{
  t.after(()=>db.exec('TRUNCATE bmtc.login_limits'));
  await db.exec('TRUNCATE bmtc.login_limits');
  for(let i=1;i<=11;i++){
    const res=await send('admin/auth/login',{id:'TEST-ADMIN',password:'wrong'},'',String(i));
    assert.equal(res.status,i>10?429:401);
  }
  for(let i=1;i<=31;i++) assert.equal((await send('auth/login',{},'','limited')).status,i>30?429:400);
});


const post=(path,body)=>send('auth/'+path,body,'','codes');
const email='new@example.org';
const signup={identifier:email,purpose:'email_verification'};
const contact={identifier:email};
test('unknown and disabled accounts cannot request login or recovery or sign in',async()=>{
  for(const identifier of [email,'test@example.org']){
    for(const path of ['otp/request','password-reset/request'])
      assert.equal((await post(path,{identifier})).status,404);
    assert.equal((await post('otp/verify',{identifier,otp:'123456'})).status,401);
  }
  assert.equal(sent.length,0);
  assert.equal((await sql`select * from bmtc.passenger_login_otps`).length,0);
});
test('signup requires a one-use email proof and matching passwords',async()=>{
  const result=await post('otp/registration/request',signup);
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{emailOnly:true,message:'Check your email for a six-digit code.'});
  const otp=sent.at(-1).code;
  assert.equal((await post('otp/verify',{...contact,otp})).status,401);
  const proof=await post('otp/registration/verify',{...signup,otp});
  const {verificationToken}=await proof.json();
  assert.ok(verificationToken);
  assert.equal((await post('otp/registration/verify',{...signup,otp})).status,401);
  const form={fullName:'New Passenger',email,mobileNumber:'98765 43211',password,confirmPassword:password,emailVerificationToken:verificationToken};
  assert.equal((await post('register',{...form,email:'other@example.org'})).status,401);
  assert.equal((await post('register',{...form,confirmPassword:'different'})).status,400);
  assert.equal((await post('register',{...form,mobileNumber:'123'})).status,400);
  const registered=await post('register',form);
  assert.equal(registered.status,200);
  assert.ok(registered.headers.get('set-cookie'));
  assert.equal((await post('register',form)).status,409);
  assert.equal((await send('auth/login',{identifier:'+91 98765 43211',password},'','mobile-signup')).status,200);
  assert.equal((await send('auth/otp/request',{identifier:'9876543211'},'','mobile-signup')).status,400);
});
test('codes expire and lock after five incorrect entries',async()=>{
  await post('otp/request',contact);
  const otp=sent.at(-1).code;
  await db.exec("update bmtc.passenger_login_otps set expires_at=now()-interval '1 minute'");
  assert.equal((await post('otp/verify',{...contact,otp})).status,401);
  await post('otp/request',contact);
  for(let i=0;i<5;i++) assert.equal((await post('otp/verify',{...contact,otp:'000000'})).status,401);
  assert.equal((await post('otp/verify',{...contact,otp:sent.at(-1).code})).status,401);
});
test('sign-in is single use and reset revokes sessions',async()=>{
  assert.equal((await post('otp/request',contact)).status,200);
  const login={...contact,otp:sent.at(-1).code};
  const result=await post('otp/verify',login);
  assert.equal(result.status,200);
  const cookie=result.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('otp/verify',login)).status,401);
  assert.equal((await send('auth/me',undefined,cookie)).status,200);
  assert.equal((await post('password-reset/request',contact)).status,200);
  const next=crypto.randomUUID();
  const reset={...contact,otp:sent.at(-1).code,password:next,confirmPassword:next};
  assert.equal((await post('otp/verify',reset)).status,401);
  assert.equal((await post('password-reset/confirm',reset)).status,200);
  assert.equal((await post('password-reset/confirm',reset)).status,401);
  assert.equal((await send('auth/me',undefined,cookie)).status,401);
  assert.equal((await post('login',{...contact,password})).status,401);
  assert.equal((await post('login',{...contact,password:next})).status,200);
});
test('failed delivery leaves no usable OTP',async()=>{
  config.sendCode=async()=>{throw Error('offline')};
  const res=await post('otp/registration/request',{...signup,identifier:'offline@example.org'});
  assert.equal(res.status,503);
  assert.equal((await sql`select * from bmtc.passenger_login_otps`).length,0);
});

test('admin forms and QR list require an admin session',async()=>{
  const staff=await sign('conductor/auth/login',{identifier:'CON-001'});
  for(const cookie of ['',staff]){
    for(const path of ['conductors','routes','buses','bus-qrs']){
      assert.equal((await send('admin/'+path,path==='bus-qrs'?undefined:{},cookie)).status,401);
    }
  }
});
test('admin can create staff, two directions and a permanent bus QR',async()=>{
  const cookie=await sign('admin/auth/login',{id:'TEST-ADMIN'});
  const create=(path,body)=>send('admin/'+path,body,cookie);
  const staff={employeeNumber:'con-002',fullName:'Test Staff',email:'two@example.test',password,confirmPassword:password};
  const route={routeCode:'101A',routeName:'Test',areaScope:'city',shaktiEligible:true,stops:['A','B','A','C']};
  const bus={registrationNumber:'ka-01-f-9999',serviceType:'ordinary'};
  assert.equal((await create('conductors',{...staff,confirmPassword:'wrong'})).status,400);
  assert.equal((await create('routes',{...route,stops:['A']})).status,400);
  assert.equal((await create('buses',{...bus,serviceType:'unknown'})).status,400);
  for(const [path,body] of [['conductors',staff],['routes',route],['buses',bus]]){
    assert.equal((await create(path,body)).status,201,path);
    assert.equal((await create(path,body)).status,409,path);
  }
  await sign('conductor/auth/login',{identifier:'CON-002'});
  for(const direction of ['Inbound','Outbound']){
    const result=await send('transit/routes/101A/directions/'+direction);
    const {stops}=(await result.json()).route;
    assert.deepEqual(stops.map(s=>s.name),direction==='Inbound'?[...route.stops].reverse():route.stops);
  }
  const {buses}=await (await create('bus-qrs')).json();
  assert.deepEqual(buses,[{registrationNumber:'KA-01-F-9999',qrValue:'bmtc://bus/KA-01-F-9999'}]);
  assert.equal((await create('admins',staff)).status,404);
});



test('exclusive bus use, stop changes, reversal and release',async()=>{
  const admin=await sign('admin/auth/login',{id:'TEST-ADMIN'});
  const create=(path,body)=>send('admin/'+path,body,admin);
  for(const n of [3,4]){
    assert.equal((await create('conductors',{employeeNumber:'TEST-'+n,email:n+'@example.test',
      fullName:'Demo Staff',password,confirmPassword:password})).status,201);
    assert.equal((await create('buses',{registrationNumber:'KA-01-F-000'+n,serviceType:'ordinary'})).status,201);
  }
  await create('routes',{routeCode:'T7',routeName:'Test route',areaScope:'city',stops:['North','Central','South']});
  const staff=await Promise.all([3,4].map(n=>sign('conductor/auth/login',{identifier:'TEST-'+n})));
  const choices=async cookie=>(await send('conductor/trip-options',undefined,cookie)).json();
  const {buses,routeDirections}=await choices(staff[0]);
  const ids=buses.filter(b=>b.registrationNumber.startsWith('KA-01-F-000')).map(b=>b.id);
  const routeDirectionId=routeDirections.find(d=>d.routeCode==='T7' && d.direction==='Outbound').id;
  const start=(cookie,busId)=>send('conductor/trips',{busId,routeDirectionId},cookie);
  const end=(cookie,id,reverse)=>send('conductor/trips/'+id+'/end',{reverse},cookie);
  const move=(cookie,tripId,sequenceNumber)=>handle(new Request('https://example.org/api/conductor/trips/current-stop',{
    method:'PATCH',headers:{cookie,'content-type':'application/json','x-bmtc-proxy':'test'},
    body:JSON.stringify({tripId,sequenceNumber})}),'test',sql,config);
  assert.equal((await start(admin,ids[0])).status,401);
  assert.equal((await start(staff[0],0)).status,400);
  const responses=await Promise.all(staff.map(c=>start(c,ids[0])));
  assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);
  const win=responses.findIndex(r=>r.status===201);
  const owner=staff[win],other=staff[1-win];
  const trip=(await responses[win].json()).dashboard.trip;
  assert.equal(trip.currentStop,'North');
  assert.equal(trip.canReverse,true);
  assert.ok(!(await choices(other)).buses.some(b=>b.id===ids[0]));
  assert.equal((await start(owner,ids[1])).status,409);
  const second=await start(other,ids[1]);
  assert.equal(second.status,201);
  const secondId=(await second.json()).dashboard.trip.id;
  assert.equal((await move(other,trip.id,2)).status,409);
  assert.equal((await end(other,trip.id,false)).status,404);
  assert.equal((await end(owner,trip.id,true)).status,409);
  assert.equal((await end(owner,trip.id,false)).status,409);
  assert.equal((await move(owner,trip.id,9)).status,422);
  assert.equal((await (await move(owner,trip.id,2)).json()).dashboard.trip.currentStop,'Central');
  assert.equal((await move(owner,trip.id,3)).status,200);
  const back=(await (await end(owner,trip.id,true)).json()).dashboard.trip;
  assert.equal(back.direction,'Inbound');
  assert.equal(back.currentStop,'South');
  assert.equal(back.busRegistrationNumber,trip.busRegistrationNumber);
  assert.equal((await move(owner,trip.id,3)).status,409);
  assert.equal((await end(owner,trip.id,true)).status,409);
  assert.equal((await move(owner,back.id,3)).status,200);
  assert.equal((await (await end(owner,back.id,false)).json()).dashboard.trip,null);
  assert.ok((await choices(other)).buses.some(b=>b.id===ids[0]));
  await move(other,secondId,3);
  await sql`UPDATE bmtc.route_stops SET stop_id=(SELECT stop_id FROM bmtc.stops WHERE stop_name='Central')
    WHERE route_direction_id IN (SELECT route_direction_id FROM bmtc.route_directions
      WHERE route_code='T7' AND direction_name='Inbound') AND sequence_number=1`;
  assert.equal((await end(other,secondId,true)).status,409);
  const active=(await (await send('conductor/dashboard',undefined,other)).json()).trip;
  assert.equal(active.canReverse,false);
  assert.equal(active.id,secondId);
  await sql`UPDATE bmtc.route_directions SET direction_name='Other' WHERE route_code='T7' AND direction_name='Inbound'`;
  assert.equal((await end(other,secondId,true)).status,409);
  assert.equal((await end(other,secondId,false)).status,200);
  assert.equal((await start(other,ids[0])).status,201);
});


test('cloud boarding, fare and synthetic concession review',async()=>{
  const passengerCookie=(await send('auth/login',{identifier:'new@example.org',password:'wrong'})).status;
  assert.equal(passengerCookie,401);
  const [row]=await sql`UPDATE bmtc.passengers SET password_hash=${await bcrypt.hash(password,4)}
    WHERE email='new@example.org' RETURNING passenger_id`;
  const passenger=await sign('auth/login',{identifier:'new@example.org'});
  const admin=await sign('admin/auth/login',{id:'TEST-ADMIN'});
  await sql`INSERT INTO bmtc.fare_schedules(schedule_code,service_type,source_label,stage_basis_text,is_active)
    VALUES ('TEST','ordinary','Test chart','3 stops',true)`;
  await sql`INSERT INTO bmtc.fare_rates SELECT fare_schedule_id,1,2,10,5,8 FROM bmtc.fare_schedules`;
  const path='transit/buses/KA-01-F-0003/';
  const scanned=await send(path+'boarding',undefined,passenger);
  assert.equal(scanned.status,200);
  const {bookingToken}=await scanned.json();
  const quote=category=>send(path+'fare-quote',{bookingToken,destinationStopSequence:2,
    passengerCounts:[{category,count:1}]},passenger);
  assert.equal((await quote('senior_citizen')).status,403);
  const request=await send('passes/concession-requests',{concession:'senior_citizen',demoReference:'DEMO-TEST-123',dateOfBirth:'1950-01-01'},passenger);
  assert.equal(request.status,202);
  const list=await send('admin/concession-requests',undefined,admin);
  assert.equal(list.status,200);
  const {requests:[{id}]}=await list.json();
  assert.equal((await send('admin/concession-requests/'+id+'/review',{approve:true,evidenceReviewed:true},admin)).status,200);
  const result=await quote('senior_citizen');
  assert.equal(result.status,200);
  assert.equal((await result.json()).quote.fare.total,8);
  assert.equal((await send('student-passes/current',undefined,passenger)).status,200);
  await sql`UPDATE bmtc.trips SET current_stop_sequence=2 WHERE status='running'`;
  assert.equal((await quote('general')).status,409);
});



test('captured ticket and pass payments issue once, and ticket QR is single-use',async()=>{
  const {createHmac}=await import('node:crypto');
  const orders=new Map();
  const payments=new Map();
  Object.assign(config,{keyId:'rzp_test_example',keySecret:'synthetic-test-key',paymentRequest:async(path,body)=>{
    if(path==='/orders'){
      const id='order_Test'+(orders.size+1);
      const order={id,...body};
      orders.set(id,order);
      return order;
    }
    if(path.endsWith('/payments')) return {items:[...payments.values()].filter(item=>path.includes(item.order_id))};
    return payments.get(path.split('/').at(-1));
  }});
  const passenger=await sign('auth/login',{identifier:'new@example.org'});
  const active=await sql`UPDATE bmtc.trips SET current_stop_sequence=1 WHERE status='running' RETURNING conductor_id`;
  const [staff]=await sql`SELECT employee_number FROM bmtc.conductors WHERE conductor_id=${active[0].conductor_id}`;
  const conductor=await sign('conductor/auth/login',{identifier:staff.employee_number});
  const registrationNumber='KA-01-F-0003';
  const {bookingToken}=await (await send('transit/buses/'+registrationNumber+'/boarding',undefined,passenger)).json();
  const body={bookingToken,registrationNumber,destinationStopSequence:3,passengerCounts:[{category:'general',count:1}]};
  assert.equal((await send('tickets',body,passenger)).status,402);
  function capture(order) {
    const id='pay_Test'+(payments.size+1);
    payments.set(id,{id,order_id:order.orderId,amount:order.amount,currency:order.currency,status:'captured',amount_refunded:0});
    return {razorpay_order_id:order.orderId,razorpay_payment_id:id,
      razorpay_signature:createHmac('sha256',config.keySecret).update(order.orderId+'|'+id).digest('hex')};
  }
  const start=()=>send('payments/ticket-order',body,passenger);
  const first=await start();
  assert.equal(first.status,201);
  const {order}=await first.json();
  assert.deepEqual((await (await start()).json()).order,order);
  const proof=capture(order);
  assert.equal((await send('payments/ticket-order/verify',{...proof,razorpay_signature:'0'.repeat(64)},passenger)).status,400);
  await sql`UPDATE bmtc.trips SET current_stop_sequence=2 WHERE status='running'`;
  const pay=async()=> (await (await send('payments/ticket-order/verify',proof,passenger)).json()).ticket;
  const ticket=await pay();
  assert.equal(ticket.fare.total,10);
  assert.equal(ticket.paymentStatus,'paid');
  assert.equal((await pay()).publicId,ticket.publicId);
  const verify=async()=> (await (await send('conductor/tickets/verify',{publicId:ticket.publicId},conductor)).json()).verification;
  assert.equal((await verify()).result,'accepted');
  assert.equal((await verify()).result,'already_used');
  const passStart=await send('payments/pass-order',{optionCode:'ordinary_daily'},passenger);
  assert.equal(passStart.status,201);
  const passOrder=(await passStart.json()).order;
  const passProof=capture(passOrder);
  const verifyPass=async()=> (await (await send('payments/pass-order/verify',passProof,passenger)).json()).pass;
  const pass=await verifyPass();
  assert.equal(pass.fare.amount,100);
  assert.equal((await verifyPass()).publicId,pass.publicId);
  const passScan=await send('conductor/passes/verify',{publicId:pass.publicId},conductor);
  assert.equal((await passScan.json()).verification.result,'accepted');
});


test('hosted student application approval issues a pass and removes both documents', async () => {
  await db.exec("UPDATE bmtc.passengers SET is_active=true; TRUNCATE bmtc.login_limits");
  const passenger = await sign('auth/login', { identifier: 'test@example.org' });
  const admin = await sign('admin/auth/login', { id: 'test-admin' });
  await db.exec(`
    INSERT INTO bmtc.routes(route_code, route_name) VALUES ('TEST-PASS','Test route');
    INSERT INTO bmtc.route_directions(route_direction_id,route_code,direction_name,route_description,source_stop_count)
      VALUES (901,'TEST-PASS','Outbound','First to Last',3);
    INSERT INTO bmtc.stops(stop_id,stop_name) VALUES (901,'First'),(904,'Intermediate'),(902,'Last');
    INSERT INTO bmtc.route_stops(route_direction_id,stop_id,sequence_number) VALUES (901,901,1),(901,904,2),(901,902,3);
  `);
  const image = '/9j/2Q==';
  const form = {
    institution: 'Example College', studentId: image, collegeDocument: image,
    stopIds: [901, 904, 902],
  };
  assert.equal((await send('student-applications', form, passenger)).status, 201);
  assert.equal((await send('student-applications', form, passenger)).status, 409);
  const queue = 'admin/student-applications';
  assert.equal((await send(queue, undefined, passenger)).status, 401);
  const { applications: [application] } = await (await send(queue, undefined, admin)).json();
  const path = queue + '/' + application.application_id;
  assert.equal((await send(path + '/documents/college', undefined, passenger)).status, 401);
  const document = await send(path + '/documents/college', undefined, admin);
  assert.equal(document.status, 200);
  assert.equal(document.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(new Uint8Array(await document.arrayBuffer()), Uint8Array.from([255,216,255,217]));
  assert.equal((await send(path + '/review', { approve: true }, admin)).status, 204);
  assert.equal((await send(path + '/review', { approve: true }, admin)).status, 409);
  assert.equal((await send(path + '/documents/college', undefined, admin)).status, 404);
  const [{ status, pass_id, college_document_image }] = await sql`SELECT status,pass_id,college_document_image FROM bmtc.student_pass_applications`;
  assert.equal(status, 'approved');
  assert.ok(pass_id);
  assert.equal(college_document_image, null);
  const [issued] = await sql`SELECT pass_public_id FROM bmtc.student_passes WHERE student_pass_id=${pass_id}`;
  await db.exec(`
    INSERT INTO bmtc.stops(stop_id,stop_name) VALUES (903,'Beyond');
    INSERT INTO bmtc.route_stops(route_direction_id,stop_id,sequence_number) VALUES (901,903,4);
    UPDATE bmtc.trips SET status='completed' WHERE status='running';
    INSERT INTO bmtc.buses(bus_id,registration_number) VALUES (901,'KA-01-F-0901');
    INSERT INTO bmtc.trips(trip_code,bus_id,conductor_id,route_direction_id,current_stop_sequence,status)
      SELECT 'PASS-TEST',901,conductor_id,901,1,'running' FROM bmtc.conductors WHERE employee_number='CON-001';
  `);
  const conductor = await sign('conductor/auth/login', { identifier: 'CON-001' });
  const scan = await send('conductor/student-passes/verify', { publicId: issued.pass_public_id }, conductor);
  assert.equal(scan.status, 200);
  assert.equal((await scan.json()).verification.accepted, true);
  const route = 'transit/buses/KA-01-F-0901/';
  const boarding = await send(route+'boarding', undefined, passenger);
  assert.equal(boarding.status, 200);
  const { bookingToken } = await boarding.json();
  const quote = async destinationStopSequence => {
    const result = await send(route+'fare-quote', {
      bookingToken, destinationStopSequence, passengerCounts: [{category:'student',count:1}],
    }, passenger);
    assert.equal(result.status, 200);
    return (await result.json()).quote.fare;
  };
  assert.equal((await quote(3)).total, 0);
  const extended = await quote(4);
  assert.equal(extended.total, 10);
  assert.equal(extended.lineItems[0].uncoveredFrom, 'Last');
});




test('concession uploads require age or selfie, and only admin approval activates eligibility', async () => {
  const passenger = await sign('auth/login', { identifier: 'test@example.org' });
  const admin = await sign('admin/auth/login', { id: 'TEST-ADMIN' });
  const document = '/9j/2Q==';
  const evidence = { name: 'Example Applicant', document };
  const path = 'passes/concession-evidence';
  const shakti = { ...evidence, concession: 'shakti' };
  assert.equal((await send(path, shakti, passenger)).status, 400);
  assert.equal((await send(path, { ...evidence, concession:'senior_citizen', dateOfBirth:'2000-01-01' }, passenger)).status, 422);
  assert.equal((await send(path, { ...evidence, concession:'senior_citizen', dateOfBirth:'1950-01-01' }, passenger)).status, 202);
  assert.equal((await send(path, { ...shakti, selfie:document }, passenger)).status, 202);
  assert.equal((await send(path, { ...shakti, selfie:document }, passenger)).status, 409);
  const { passenger: before } = await (await send('auth/me', undefined, passenger)).json();
  assert.ok(!before.verifiedConcessions.includes('shakti'));
  const queue = 'admin/concession-requests';
  const { requests } = await (await send(queue, undefined, admin)).json();
  const row = requests.find(request => request.hasEvidence && request.concession === 'shakti');
  assert.equal(row.evidenceName, 'Example Applicant');
  const senior = requests.find(request => request.hasEvidence && request.concession === 'senior_citizen');
  assert.ok(senior.age >= 60);
  const base = queue + '/' + row.id;
  assert.equal((await send(base + '/evidence/selfie', undefined, passenger)).status, 401);
  assert.equal((await send(base + '/evidence/selfie', undefined, admin)).status, 200);
  assert.equal((await send(base + '/review', { approve:true }, admin)).status, 400);
  assert.equal((await send(base + '/review', { approve:true, evidenceReviewed:true }, admin)).status, 200);
  assert.equal((await send(base + '/evidence/selfie', undefined, admin)).status, 404);
  const { passenger: approved } = await (await send('auth/me', undefined, passenger)).json();
  assert.ok(approved.verifiedConcessions.includes('shakti'));
  assert.equal((await send(path, { ...shakti, selfie:document }, passenger)).status, 409);
  await sql`UPDATE bmtc.passenger_concessions SET verified_until=current_date-2 WHERE concession='shakti'`;
  assert.equal((await send(path, { ...shakti, selfie:document }, passenger)).status, 202);
});


