import {sessionAccount} from './auth.mjs';
import {tokenHash} from './boarding.mjs';
import {createFareQuote,FareQuoteError} from './fareQuote.mjs';
import {normalizeFareQuote} from './fareValidation.mjs';
import {loadPassengerTickets} from './ticketRead.mjs';
import {serializePass,validityFor} from './passData.mjs';
import {readPaymentProof} from './paymentValidation.mjs';
import catalog from './passOptions.json' with {type:'json'};
import {createHmac,timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';

const fail=(message,status=400)=>{throw new FareQuoteError(message,status);};
const enabled=config=>/^rzp_test_[A-Za-z0-9]+$/.test(config.keyId||'') && Boolean(config.keySecret);
const executor=sql=>({execute:async (query,values=[])=>[await sql.unsafe(query,values)]});
const orderIdPattern=/^order_[A-Za-z0-9]{1,57}$/;
const orderResponse=(config,id,amount,currency)=>({order:{orderId:id,amount,currency,keyId:config.keyId}});

async function provider(config,path,body) {
  if (!enabled(config)) fail('Configure Razorpay test keys before checkout.',503);
  if (config.paymentRequest) return config.paymentRequest(path,body);
  let response;
  try {
    response=await fetch('https://api.razorpay.com/v1'+path,{
      method:body?'POST':'GET', redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{Authorization:'Basic '+Buffer.from(config.keyId+':'+config.keySecret).toString('base64'),
        'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,
    });
  } catch { fail('Razorpay is temporarily unavailable.',502); }
  if (!response.ok) fail('Razorpay could not complete the test payment request.',502);
  return response.json();
}

async function makeOrder(config,amount,currency) {
  const order=await provider(config,'/orders',{amount,currency,receipt:crypto.randomUUID()});
  if (!orderIdPattern.test(order.id) || order.amount!==amount || order.currency!==currency)
    fail('Razorpay returned an unexpected order.',502);
  return order.id;
}

export async function issueTicket(tx,passenger,quote,status) {
  const record=quote.ticketRecord;
  const {fare}=quote;
  const id=crypto.randomUUID();
  const [row]=await tx`INSERT INTO bmtc.tickets(public_id,passenger_id,trip_id,route_direction_id,
    boarding_stop_sequence,destination_stop_sequence,fare_schedule_id,student_pass_id,passenger_total,
    fare_total,currency,payment_status) VALUES (${id},${passenger},${record.tripId},${record.routeDirectionId},
    ${record.boardingStopSequence},${record.destinationStopSequence},${record.fareScheduleId},${record.studentPassId},
    ${fare.lineItems.reduce((sum,item)=>sum+item.count,0)},${fare.total},${fare.currency},${status}) RETURNING ticket_id`;
  for (const item of fare.lineItems) await tx`INSERT INTO bmtc.ticket_passenger_counts
    (ticket_id,category,passenger_count,verified_pass_count,subtotal)
    VALUES (${row.ticket_id},${item.category},${item.count},${item.verifiedPassCount||0},${item.subtotal})`;
  return id;
}

export async function assertStudentAvailable(tx,record) {
  const [existing]=await tx`SELECT 1 FROM bmtc.tickets WHERE trip_id=${record.tripId} AND student_pass_id=${record.studentPassId}
    UNION ALL SELECT 1 FROM bmtc.payment_orders WHERE status='created'
    AND passenger_counts #>> '{quote,ticketRecord,tripId}'=${String(record.tripId)}
    AND passenger_counts #>> '{quote,ticketRecord,studentPassId}'=${String(record.studentPassId)} LIMIT 1`;
  if (existing) fail('This student pass already has a ticket or pending order for this trip.',409);
}

async function startTicket(tx,passenger,body,config,online) {
  const {value,errors}=normalizeFareQuote(body);
  const registrationNumber=typeof body?.registrationNumber==='string'?body.registrationNumber.toUpperCase():'';
  if (errors.length || !/^[A-Z0-9._-]{1,32}$/.test(registrationNumber)) fail(errors[0]||'Invalid bus number.');
  const [scan]=await tx`SELECT s.* FROM bmtc.passenger_booking_scans s JOIN bmtc.buses b USING(bus_id)
    WHERE token_hash=${tokenHash(value.bookingToken)} AND passenger_id=${passenger}
    AND registration_number=${registrationNumber} AND consumed_at IS NULL FOR UPDATE OF s`;
  if (!scan) fail('Scan the bus QR again before booking.',409);
  const counts=JSON.stringify([...value.passengerCounts].sort((a,b)=>a.category.localeCompare(b.category)));
  const [existing]=await tx`SELECT * FROM bmtc.payment_orders WHERE booking_scan_id=${scan.booking_scan_id} FOR UPDATE`;
  if (existing) {
    if (!online || existing.status!=='created' || existing.destination_stop_sequence!==value.destinationStopSequence ||
       existing.passenger_counts.counts!==counts) fail('This scan already has a payment order.',409);
    const payments=await provider(config,'/orders/'+existing.provider_order_id+'/payments');
    if (!Array.isArray(payments.items)) fail('Could not check the previous payment.',502);
    const captured=payments.items.find(payment=>payment.status==='captured');
    if (captured) return finalize(tx,passenger,existing,captured,false);
    if (payments.items.some(payment=>payment.status==='authorized')) fail('Payment is awaiting capture.',409);
    return orderResponse(config,existing.provider_order_id,existing.amount_paise,existing.currency);
  }
  if ((await tx`SELECT 1 FROM bmtc.passenger_booking_scans
      WHERE booking_scan_id=${scan.booking_scan_id} AND expires_at>now()`).length===0) fail('Scan the bus QR again.',409);
  const quote=await createFareQuote({...value,registrationNumber,passengerId:passenger},
    {executor:executor(tx),lockActiveTrip:true});
  const record=quote.ticketRecord;
  if (Number(scan.trip_id)!==record.tripId || Number(scan.route_direction_id)!==record.routeDirectionId ||
    scan.boarding_stop_sequence!==record.boardingStopSequence) fail('The boarding stop changed. Scan the bus QR again.',409);
  if (record.studentPassId) await assertStudentAvailable(tx,record);
  const amount=Math.round(quote.fare.total*100);
  if (!online) {
    if (amount) fail('Complete Razorpay test checkout to issue this ticket.',402);
    const id=await issueTicket(tx,passenger,quote,'not_required');
    await tx`UPDATE bmtc.passenger_booking_scans SET consumed_at=now() WHERE booking_scan_id=${scan.booking_scan_id}`;
    return {ticket:(await loadPassengerTickets(executor(tx),passenger,id))[0]};
  }
  if (!amount) fail('This ticket has no fare to pay.',422);
  const currency=quote.fare.currency;
  const id=await makeOrder(config,amount,currency);
  await tx`INSERT INTO bmtc.payment_orders(passenger_id,booking_scan_id,provider_order_id,destination_stop_sequence,
    registration_number,passenger_counts,amount_paise,currency)
    VALUES (${passenger},${scan.booking_scan_id},${id},${value.destinationStopSequence},${registrationNumber},
      ${JSON.stringify({counts,quote})}::text::jsonb,${amount},${currency})`;
  return orderResponse(config,id,amount,currency);
}

async function startPass(tx,passenger,body,config) {
  const option=catalog.options.find(item=>item.code===body?.optionCode && item.issueable!==false);
  if (!option) fail('Choose a valid pass.');
  await tx`SELECT pg_advisory_xact_lock(${passenger}::bigint)`;
  if (option.requiresSeniorVerification && !(await tx`SELECT 1 FROM bmtc.passenger_concessions WHERE passenger_id=${passenger}
    AND concession='senior_citizen' AND verified_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date`).length)
    fail('Verify your senior eligibility before purchasing this pass.',403);
  const resume=body.resumeOrderId;
  if (resume && !orderIdPattern.test(resume)) fail('Invalid order reference.');
  const [saved]=await tx`SELECT * FROM bmtc.pass_payment_orders WHERE passenger_id=${passenger} AND option_code=${option.code}
    AND ((${resume||null}::text IS NULL AND commuter_pass_id IS NULL) OR provider_order_id=${resume||null})
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE`;
  if (resume && !saved) fail('Pass order not found.',404);
  if (saved?.commuter_pass_id) return {pass:await getPass(tx,saved.commuter_pass_id)};
  if (saved) {
    const payments=await provider(config,'/orders/'+saved.provider_order_id+'/payments');
    if (!Array.isArray(payments.items)) fail('Could not check the previous payment.',502);
    const captured=payments.items.find(payment=>payment.status==='captured');
    if (captured) return finalize(tx,passenger,saved,captured,true);
    if (payments.items?.some(payment=>payment.status==='authorized')) fail('Payment is awaiting capture.',409);
    return orderResponse(config,saved.provider_order_id,saved.amount_paise,saved.currency);
  }
  const amount=Math.round(option.price*100);
  const currency=catalog.currency;
  const id=await makeOrder(config,amount,currency);
  await tx`INSERT INTO bmtc.pass_payment_orders(provider_order_id,passenger_id,option_code,option_snapshot,amount_paise,currency)
    VALUES (${id},${passenger},${option.code},${JSON.stringify(option)}::text::jsonb,${amount},${currency})`;
  return orderResponse(config,id,amount,currency);
}

async function getPass(tx,id) {
  const [row]=await tx`SELECT *,valid_from::text AS valid_from,valid_until::text AS valid_until FROM bmtc.commuter_passes WHERE commuter_pass_id=${id}`;
  return serializePass(row);
}

async function finalize(tx,passenger,saved,payment,isPass) {
  if (!/^pay_[A-Za-z0-9]{1,60}$/.test(payment.id) || payment.order_id!==saved.provider_order_id ||
    payment.amount!==saved.amount_paise || payment.currency!==saved.currency || payment.status!=='captured' || payment.amount_refunded!==0)
    fail('Payment is not captured for this exact order.',409);
  if (isPass) {
    const option=saved.option_snapshot;
    const {validFrom,validUntil}=validityFor(option.period);
    const [row]=await tx`INSERT INTO bmtc.commuter_passes(public_id,passenger_id,option_code,service_code,requires_extended_route,
      period_label,service_label,coverage_label,fare_amount,currency,valid_from,valid_until,payment_status)
      VALUES (${crypto.randomUUID()},${passenger},${option.code},${option.serviceCode},${option.requiresExtendedRoute},
      ${option.period},${option.service},${option.coverage},${saved.amount_paise/100},${saved.currency},${validFrom},${validUntil},'paid')
      RETURNING commuter_pass_id`;
    await tx`UPDATE bmtc.pass_payment_orders SET provider_payment_id=${payment.id},commuter_pass_id=${row.commuter_pass_id}
      WHERE provider_order_id=${saved.provider_order_id}`;
    return {pass:await getPass(tx,row.commuter_pass_id)};
  }
  const id=await issueTicket(tx,passenger,saved.passenger_counts.quote,'paid');
  await tx`UPDATE bmtc.payment_orders SET status='paid',provider_payment_id=${payment.id},ticket_public_id=${id},paid_at=now()
    WHERE provider_order_id=${saved.provider_order_id}`;
  await tx`UPDATE bmtc.passenger_booking_scans SET consumed_at=now() WHERE booking_scan_id=${saved.booking_scan_id}`;
  return {ticket:(await loadPassengerTickets(executor(tx),passenger,id))[0]};
}

async function verify(tx,passenger,body,config,isPass) {
  const proof=readPaymentProof(body);
  if (!proof) fail('Invalid payment proof.');
  if (!enabled(config)) fail('Configure Razorpay test keys before checkout.',503);
  const {orderId,paymentId,signature}=proof;
  const expected=createHmac('sha256',config.keySecret).update(orderId+'|'+paymentId).digest();
  if (!timingSafeEqual(expected,Buffer.from(signature,'hex'))) fail('Payment signature could not be verified.');
  if (!isPass) await tx`SELECT s.booking_scan_id FROM bmtc.passenger_booking_scans s
    JOIN bmtc.payment_orders o USING(booking_scan_id)
    WHERE o.passenger_id=${passenger} AND o.provider_order_id=${orderId} FOR UPDATE OF s`;
  const [saved]=isPass
    ? await tx`SELECT * FROM bmtc.pass_payment_orders WHERE passenger_id=${passenger} AND provider_order_id=${orderId} FOR UPDATE`
    : await tx`SELECT * FROM bmtc.payment_orders WHERE passenger_id=${passenger} AND provider_order_id=${orderId} FOR UPDATE`;
  if (!saved) fail('Payment order not found.',404);
  if (saved.provider_payment_id) {
    if (saved.provider_payment_id!==paymentId) fail('Payment does not match this order.',409);
    if (isPass) return {pass:await getPass(tx,saved.commuter_pass_id)};
    return {ticket:(await loadPassengerTickets(executor(tx),passenger,saved.ticket_public_id))[0]};
  }
  if (!isPass && saved.status!=='created') fail('Order is no longer payable.',409);
  const payment=await provider(config,'/payments/'+paymentId);
  if (payment.id!==paymentId) fail('Unexpected payment reference.',409);
  return finalize(tx,passenger,saved,payment,isPass);
}

export async function checkout(request,path,sql,config) {
  const ticketPath=path.match(/^\/api\/tickets(?:\/([a-f0-9-]{36}))?$/i);
  if (!ticketPath && !path.startsWith('/api/payments/') && !['/api/passes','/api/passes/options','/api/passes/issue'].includes(path)) return null;
  if (path==='/api/passes/options' && request.method==='GET') return Response.json({catalog});
  const user=await sessionAccount(request,'passenger',sql,config);
  if (!user) fail('Please sign in as passenger.',401);
  if (request.method==='GET') {
    if (path==='/api/payments/config') return Response.json({required:true,enabled:enabled(config),keyId:enabled(config)?config.keyId:null});
    if (path==='/api/passes') {
      const rows=await sql`SELECT *,valid_from::text AS valid_from,valid_until::text AS valid_until,
        CASE WHEN status='active' AND valid_until<(now() AT TIME ZONE 'Asia/Kolkata')::date THEN 'expired' ELSE status END AS effective_status
        FROM bmtc.commuter_passes WHERE passenger_id=${user.id} ORDER BY issued_at DESC LIMIT 50`;
      return Response.json({passes:rows.map(serializePass)});
    }
    if (ticketPath) {
      const tickets=await loadPassengerTickets(executor(sql),user.id,ticketPath[1]);
      if (ticketPath[1] && !tickets.length) fail('Ticket not found.',404);
      return Response.json(ticketPath[1]?{ticket:tickets[0]}:{tickets});
    }
  }
  if (request.method!=='POST') fail('Unknown resource.',404);
  if (path==='/api/passes/issue') fail('Complete Razorpay test checkout to issue this pass.',402);
  const body=await request.json().catch(()=>null);
  if (!body || typeof body!=='object' || Array.isArray(body)) fail('Invalid checkout data.');
  try {
    const result=await sql.begin(tx=>{
      switch(path) {
        case '/api/tickets': return startTicket(tx,user.id,body,config,false);
        case '/api/payments/ticket-order': return startTicket(tx,user.id,body,config,true);
        case '/api/payments/pass-order': return startPass(tx,user.id,body,config);
        case '/api/payments/ticket-order/verify': return verify(tx,user.id,body,config,false);
        case '/api/payments/pass-order/verify': return verify(tx,user.id,body,config,true);
        default: return fail('Unknown resource.',404);
      }
    });
    return Response.json(result,{status:path.endsWith('/verify')?200:201});
  } catch(error) {
    if (error.code==='23505') fail('This pass or payment has already been used.',409);
    throw error;
  }
}




