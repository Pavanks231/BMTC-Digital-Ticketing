# BMTC frontend design review

Date: 7 December 2026

## Screens reviewed

- Sign-in gateway: passenger, conductor, and admin role tabs; language control; password visibility control; OTP and password sign-in layout.
- Passenger dashboard: active-ticket status and links to booking, ticket history, student pass, and commuter/senior passes.
- Conductor dashboard: current trip summary and links to route, stop update, unified QR scan, assisted student ticket, and verification history.
- Passenger dashboard was reviewed at 390 × 844 px in the local browser preview. Its service cards collapse to one column and remain readable and tappable.

## Build

- `npm.cmd run build` in `frontend/`: passed.
- Automated tests were not run.

## Review limits and next work

- The `/admin` preview redirected to sign-in because no admin session was available, so the authenticated admin layout could not be visually reviewed in this pass.
- Admin shortcuts currently use existing functions: route directory, trip assignment, and active trip QR downloads. Admin-created conductor, route, and bus registry forms still need their backend endpoints.
- The conductor route page displays its assigned route and ordered stops. Starting a trip and switching outbound/inbound direction from the conductor portal require the trip lifecycle endpoints from the architecture plan.
