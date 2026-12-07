# Database setup and sample data

The schema uses `bmtc_ticketing` and separates passenger accounts, student passes, conductors, buses, trips, routes, stops, route directions, and ordered route stops. `npm.cmd run db:setup` creates the schema and imports the included seed data in a transaction. Run it from the `backend/` directory after configuring `backend/.env` and starting MySQL.

The transit catalog exposes active buses, searchable active routes, route directions, schedule metadata, and ordered stops through read-only API endpoints. The workbook remains the imported reference for route order; stop-to-stop distances are only returned when present in the source data.

Local database migrations add ten fictional ordinary-service demo buses, `KA-01-F-0000` through `KA-01-F-0009`, using `INSERT IGNORE` so existing bus records and assignments remain intact. They appear in the transit bus register and in the admin trip-assignment bus list. The existing `TEST-BUS-001` demo conductor bus is retained so its sample trip and QR continue to work. These registrations are sample IDs, not verified BMTC fleet numbers.

Active bus entries expose a static QR value in the form `bmtc://bus/<registration-number>`. It identifies the bus only. The passenger scanner sends that identifier to the backend, which returns an active trip and the trip's current stop when one is running. No passenger details or fare are encoded in the bus QR.

The conductor can update a running assigned trip with `PATCH /api/conductor/trips/current-stop`. The server verifies the stop sequence belongs to the assigned route before updating `trips.current_stop_sequence` and `current_stop_updated_at`; the bus QR lookup then returns the latest boarding stop.

Signed-in passengers can request a fare estimate with `POST /api/transit/buses/:registrationNumber/fare-quote`, sending only a destination stop sequence and passenger category counts. The server loads the running trip's current stop, checks that the destination is later on the same route, reads the active ordinary fare rates, and checks that the signed-in passenger has a current verified pass assigned to that route code. Client fare amounts, distance, and pass claims are ignored. Boarding lookup returns the downstream stops available for selection.

Phase 8 adds `tickets` and `ticket_passenger_counts`. `POST /api/tickets` accepts the bus, destination sequence, and category counts, recalculates the fare on the server inside a transaction, and creates a random UUID ticket identifier. A `bmtc://ticket/<uuid>` QR carries only that identifier. `GET /api/tickets` returns the signed-in passenger's latest 50 tickets, and `GET /api/tickets/:publicId` returns one ticket only to its owner.

Payment processing is not connected. Tickets with a positive fare are marked `not_integrated` and clearly labeled as prototype tickets; no payment is collected. A zero-fare ticket covered by a verified pass is marked `not_required`.

Phase 9 adds `ticket_verifications`. `POST /api/conductor/tickets/verify` accepts a UUID read from the passenger QR, requires conductor authentication and an active assigned trip, and uses a transaction plus a conditional `valid` to `used` update so a ticket can be accepted only once. Wrong-trip, already-used, invalid, not-found, and no-active-trip outcomes are recorded without consuming the ticket. `GET /api/conductor/tickets/verification-history` returns the conductor's latest 50 attempts and never includes passenger names or account details. Run `npm.cmd run db:setup` from `backend/` after starting MySQL to add the verification-history table to an existing database.

Phase 10 adds an opaque `pass_public_id`, route direction, and assigned starting-stop sequence to each student pass. `GET /api/student-passes/current` returns the signed-in student's current verified pass and a `bmtc://student-pass/<uuid>` QR value; the QR contains no pass number or personal details. Demo passes are assigned to route `1000`, its first direction, and that direction's first stop. One conductor scanner recognizes passenger-ticket, commuter-pass, and student-pass QR values. For student passes, `POST /api/conductor/student-passes/verify` checks validity dates/status, route direction, and exact current starting stop; it records approval or the rejection reason without requesting a destination. The separate assisted-ticket endpoint remains available for future conductor-issued tickets. Run `npm.cmd run db:migrate` from `backend/` after starting MySQL to apply the route-direction, starting-stop, and verification-history changes to an existing database.

## Route import

The supplied workbook contains 4,416 unique route codes across 7,475 direction-specific rows. The project seed selects the first 200 unique route codes in source order (`1000` through `1292`) and retains every direction and stop sequence for those codes: 365 direction records and 1,411 distinct stop names. The selected records have complete descriptions and stop lists, and their stop counts match the workbook. Route trip counts and first/last trip times are retained as source metadata. The workbook does not supply fares or stop-to-stop distance in kilometers.

## Student test records

`data/demo_students.json` contains 20 fictional accounts (`Demo Student 001` through `Demo Student 020`) with reserved `example.test` email addresses and `DEMO-PASS-2026-###` pass numbers. Their pass rows are marked `verified` only for the local demo, with `verification_source=demo_seed`. No phone numbers, dates of birth, or real student information are included.

The seed script hashes the shared test password from `DEMO_STUDENT_PASSWORD` using bcryptjs. The example value in `.env.example` is for local demos only. Change it before a presentation and never use it for a real account.

After seeding, the demo login range is `student001@example.test` through `student020@example.test`; all use the configured `DEMO_STUDENT_PASSWORD`.

## Conductor demo assignment

`data/demo_conductors.json` contains one fictional conductor, a synthetic test bus, and a running sample trip on route `1000` Outbound. Its dashboard starts at the first stop and shows the route's ordered stops. The demo login is `conductor@example.test`; it uses `DEMO_CONDUCTOR_PASSWORD` when configured, otherwise the same password as `DEMO_STUDENT_PASSWORD`. There is no public conductor registration. Change demo passwords before a presentation and do not reuse them outside local development.

## Fare chart

`data/ordinary_fare_chart.json` transcribes the 30 chargeable stages and adult, child, and senior fares from [`source/ordinary_fare_chart_source.png`](source/ordinary_fare_chart_source.png), the image supplied by the project owner. The source's effective-date text is preserved verbatim as `04/05-11-2026`; it is not parsed because its date format is unclear. The schedule is labeled as user-provided and has not been independently verified. The chart contains no student-pass fare.

The project owner specified that a valid student pass means no fare is due per ride. The fare calculator applies that rule only to the count of passes verified by the backend; students without a verified pass are charged the adult rate. Any one-time pass application process or fee is separate from a ride fare and has not been priced here.

The workbook has stop order but no measured segment distances. Fare calculation now uses the first available server-side distance source for a leg: `route_stops.distance_from_start_km`, the sum of complete `distance_from_previous_km` segments, or a route-by-route Haversine estimate when every stop has valid latitude/longitude. Coordinates estimate straight-line segment lengths, not road lengths. If none of those are available, the project owner's demo fallback remains three traveled stop intervals per 2 km fare stage. The fare chart covers at most 30 stages/60 km; longer estimates are rejected rather than silently capped.

The `stops.latitude`/`longitude` and `route_stops.distance_from_start_km` columns are empty until verified values are supplied. Prefer measured road-segment values in `distance_from_previous_km` or cumulative route distances. For each direction, cumulative distance must start at zero and increase by stop sequence. Do not add guessed coordinates or distance values. After setting `PAYMENT_PROVIDER=razorpay_test` and valid Razorpay test keys in the ignored `backend/.env`, positive-fare passenger tickets use server-created orders; payment signatures and the captured INR amount are checked server-side before the ticket is finalized in the same database transaction. Leave `PAYMENT_PROVIDER=demo` for the no-payment college demo. Commuter-pass issuance remains demo-only.

Senior citizens can submit a date of birth for a single admin to review. The senior monthly commuter pass is rejected by the backend until the account status is `verified`; the admin dashboard exposes only pending applications and approve/reject actions. This is a demo review workflow and does not connect to a government identity service.
