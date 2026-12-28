export const origin = 'https://preview.bmtc-digital-ticketing.pages.dev';
export const brand = 'BMTC Digital Ticketing';
export const pages = {
  '/': ['Sign in', 'Try a Bengaluru bus ticketing demo. Scan a bus QR, check fares, book a demo ticket and manage travel passes.'],
  '/privacy': ['Privacy Policy', 'How this college demo handles account data, tickets, test payments, cookies and optional analytics.'],
  '/terms': ['Terms and Conditions', 'Read the rules for using the Bengaluru bus ticketing demo, including simulated bookings and passes.'],
  '/routes': ['Bus routes', 'Browse sample Bengaluru bus routes, directions and ordered stops.'],
};
const portals = {
  passenger: { '':'Passenger dashboard', routes:'Bus routes', profile:'Passenger profile', scan:'Book a ticket', tickets:'My tickets', 'student-pass':'Student pass', 'student-application':'Student pass application', passes:'Travel passes', 'verify-senior':'Senior verification', 'verify-shakti':'Shakti verification' },
  conductor: { '':'Conductor dashboard', profile:'Conductor profile', route:'Route setup', stops:'Update stop', scan:'Verify a ticket', assisted:'Assisted booking', history:'Verification history' },
  admin: { '':'Admin dashboard', 'bus-qrs':'Bus QR codes', 'student-applications':'Student pass applications' },
};
for (const [role, paths] of Object.entries(portals)) {
  for (const [section, title] of Object.entries(paths)) {
    pages['/' + role + (section ? '/' + section : '')] = [title, 'Sign in to access the ' + role + ' area of the BMTC college demo.'];
  }
}
export function pageInfo(path) {
  const key = path.replace(/\/+$/, '') || '/';
  const found = Object.hasOwn(pages, key);
  const [name, description] = found ? pages[key] : ['404 · Page not found', 'Return to the demo sign-in page.'];
  return { title: name + ' | ' + brand, description, found, key };
}

