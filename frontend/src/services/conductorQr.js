import { parseCommuterPassQrValue } from './commuterPassQr.js';
import { parseStudentPassQrValue } from './studentPassQr.js';
import { parsePassengerTicketQrValue } from './ticketQr.js';

export function parseConductorQrValue(value) {
  const ticketId = parsePassengerTicketQrValue(value);
  if (ticketId) return { kind: 'ticket', publicId: ticketId };

  const commuterPassId = parseCommuterPassQrValue(value);
  if (commuterPassId) return { kind: 'commuter_pass', publicId: commuterPassId };

  const studentPassId = parseStudentPassQrValue(value);
  if (studentPassId) return { kind: 'student_pass', publicId: studentPassId };

  return null;
}
