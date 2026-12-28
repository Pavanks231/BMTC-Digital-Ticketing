export async function loadPassengerTickets(executor, passengerId, publicId) {
  const publicIdFilter = publicId ? 'AND t.public_id = $2' : '';
  const queryValues = publicId ? [passengerId, publicId] : [passengerId];
  const [rows] = await executor.execute(
    `SELECT t.ticket_id, t.public_id, t.status, t.payment_status, t.issued_at,
            t.fare_total, t.currency, t.passenger_total,
            t.boarding_stop_sequence, t.destination_stop_sequence,
            tr.trip_code, r.route_code, r.route_name, rd.direction_name,
            boarding_stop.stop_name AS boarding_stop_name,
            destination_stop.stop_name AS destination_stop_name,
            fs.source_label, fs.effective_date_text
       FROM bmtc.tickets t
       JOIN bmtc.trips tr ON tr.trip_id = t.trip_id
       JOIN bmtc.route_directions rd ON rd.route_direction_id = t.route_direction_id
       JOIN bmtc.routes r ON r.route_code = rd.route_code
       JOIN bmtc.route_stops boarding_rs
         ON boarding_rs.route_direction_id = t.route_direction_id
        AND boarding_rs.sequence_number = t.boarding_stop_sequence
       JOIN bmtc.stops boarding_stop ON boarding_stop.stop_id = boarding_rs.stop_id
       JOIN bmtc.route_stops destination_rs
         ON destination_rs.route_direction_id = t.route_direction_id
        AND destination_rs.sequence_number = t.destination_stop_sequence
       JOIN bmtc.stops destination_stop ON destination_stop.stop_id = destination_rs.stop_id
       JOIN bmtc.fare_schedules fs ON fs.fare_schedule_id = t.fare_schedule_id
      WHERE t.passenger_id = $1 ${publicIdFilter}
      ORDER BY t.issued_at DESC, t.ticket_id DESC
      LIMIT ${publicId ? 1 : 50}`,
    queryValues,
  );
  if (!rows.length) return [];

  const ticketIds = rows.map((row) => Number(row.ticket_id));
  const placeholders = ticketIds.map((_,index) => '$'+(index+1)).join(', ');
  const [itemRows] = await executor.execute(
    `SELECT ticket_id, category, passenger_count, verified_pass_count, subtotal
       FROM bmtc.ticket_passenger_counts
      WHERE ticket_id IN (${placeholders})
      ORDER BY ticket_id ASC, category ASC`,
    ticketIds,
  );
  const itemsByTicketId = new Map(ticketIds.map((ticketId) => [ticketId, []]));
  for (const item of itemRows) {
    itemsByTicketId.get(Number(item.ticket_id))?.push({
      category: item.category,
      count: Number(item.passenger_count),
      verifiedPassCount: Number(item.verified_pass_count),
      subtotal: Number(item.subtotal),
    });
  }

  return rows.map((row) => {
    const publicTicketId = row.public_id;
    return {
      publicId: publicTicketId,
      reference: publicTicketId.slice(0, 8).toUpperCase(),
      qrValue: `bmtc://ticket/${publicTicketId}`,
      status: row.status,
      paymentStatus: row.payment_status,
      issuedAt: row.issued_at,
      trip: {
        code: row.trip_code,
        routeCode: row.route_code,
        routeName: row.route_name,
        direction: row.direction_name,
      },
      boardingStop: {
        sequence: Number(row.boarding_stop_sequence),
        name: row.boarding_stop_name,
      },
      destinationStop: {
        sequence: Number(row.destination_stop_sequence),
        name: row.destination_stop_name,
      },
      fare: {
        total: Number(row.fare_total),
        currency: row.currency,
        passengerCount: Number(row.passenger_total),
        lineItems: itemsByTicketId.get(Number(row.ticket_id)) || [],
      },
      fareSchedule: {
        sourceLabel: row.source_label,
        effectiveDateText: row.effective_date_text,
      },
    };
  });
}


