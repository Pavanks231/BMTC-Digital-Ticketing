function indiaDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day) };
}

function dateText({ year, month, day }) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addDays(date, days) {
  const [year, month, day] = date.split('-').map(Number);
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return dateText({ year: result.getUTCFullYear(), month: result.getUTCMonth() + 1, day: result.getUTCDate() });
}

function addCalendarMonth(date) {
  const [year, month, day] = date.split('-').map(Number);
  const targetFirst = new Date(Date.UTC(year, month, 1));
  const targetYear = targetFirst.getUTCFullYear();
  const targetMonth = targetFirst.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const nextMonthDate = dateText({ year: targetYear, month: targetMonth, day: Math.min(day, lastDay) });
  return addDays(nextMonthDate, -1);
}

export function validityFor(period) {
  const validFrom = dateText(indiaDateParts());
  const validUntil = period === 'Daily'
    ? validFrom
    : period === 'Weekly'
      ? addDays(validFrom, 6)
      : addCalendarMonth(validFrom);
  return { validFrom, validUntil };
}

function dateOnly(value) {
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date) return dateText(indiaDateParts(value));
  return String(value).slice(0, 10);
}

export function serializePass(row) {
  return {
    id: Number(row.commuter_pass_id),
    publicId: row.public_id,
    optionCode: row.option_code,
    serviceCode: row.service_code,
    requiresExtendedRoute: Boolean(row.requires_extended_route),
    period: row.period_label,
    service: row.service_label,
    coverage: row.coverage_label,
    fare: { amount: Number(row.fare_amount), currency: row.currency },
    validFrom: dateOnly(row.valid_from),
    validUntil: dateOnly(row.valid_until),
    paymentStatus: row.payment_status,
    status: row.effective_status || row.status,
    issuedAt: row.issued_at,
    qrValue: `bmtc://commuter-pass/${row.public_id}`,
  };
}


