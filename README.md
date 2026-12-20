# CueDesk

CueDesk is a live table board for a pool and snooker club. Players can check availability before travelling. Staff can start a game, adjust its expected finish, and settle the charge from actual playing time. A session stays active until staff end it, even when its estimated finish has passed.

![The live customer board with six tables and their hourly rates](docs/board.png)

[Mobile view](docs/mobile.png) · [Staff controls](docs/staff.png) · [Session history](docs/history.png)

## Run the demo

Use Node.js 22.13+ and npm. Node 24 is a good choice. CueDesk needs a running local MongoDB or an Atlas URI. Copy `.env.example` to `.env`, set `MONGODB_URI` if needed, then extract/open the project folder in VS Code and run:

```sh
npm ci
npm run demo
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Choose **Staff** and sign in with `admin` / `admin`. To try the customer flow, choose **Client → Create account**, enter a name and mobile number, verify using the development OTP shown on screen, then sign in with a fresh OTP. The demo connects to the configured MongoDB database and does not clear it when restarted.

For a disposable demo database with sample sessions, use `npm run demo:temporary` instead. It downloads/starts a temporary MongoDB process and resets its sample data each time; it does not use `.env`. Neither demo mode requires a payment gateway or paid API key.

## What to try

1. On the customer screen, select **Pool** and switch on **Available only**.
2. On the staff screen, select **Pool 01**, choose **30 min** and start the session. The row disappears from the customer's filtered results. Switch the filter off to see the estimated finish.
3. On the staff screen, choose **Manage session** and **+15 min**. Watch the customer's estimate change.
4. Choose **End session**, then **Confirm end**. The receipt uses actual elapsed time. The customer sees the table free again.
5. On the staff board, use **Manage Club Hours** to set regular weekly hours or a date-specific holiday/override. Customers see the next opening time and cannot submit a booking while closed.
6. Sign in or create a customer account, choose a table, select a date (today only) and a future start time, then use **Pay & Book (Demo)**. No real payment is taken. Staff see the reservation immediately; it becomes an active session when the selected time arrives. Every demo booking receipt stays below the customer table board, can be printed, and is restored from MongoDB after a page refresh. A completed receipt disappears from the customer view one hour after staff end the game; staff history is retained.
7. Open **Session history** for earnings cards, year/month/week/day charts, Pool/Snooker comparison, search and date filters. Successful demo bookings and staff-started sessions appear immediately with an estimate; when staff finish a session, that same row updates to the final bill. The analytics include every completed session, not only the newest 100.

To demonstrate booking contention, open two customer browsers, select the same available table, and submit both demo bookings. MongoDB allows one active session; the other request receives HTTP 409. Opening a form does not reserve the table. The API test also races staff and customer requests and repeats an idempotency key.

## Features and rules

- The public board shows six tables, the count in play and the next expected finish. Filter by sport or availability and switch between grid and list views.
- Staff sign in with the demo credentials `admin` / `admin`; only staff can manage sessions, schedules, and financial history. Customers register with a name and mobile number, verify an OTP, then sign in with a new OTP. Login tokens are hashed in MongoDB and held in an HTTP-only cookie for eight hours. Authentication attempts are rate-limited.
- Staff choose a duration from 5 to 480 whole minutes. Adding 15 minutes extends the estimate, or starts from the current time if the game is already overdue.
- Same-day customer reservations atomically lock only the selected table/time interval; non-overlapping reservations remain possible. When a reservation starts, it becomes a session subject to the existing `one_active_per_table` index. A competing interval returns 409, retries are idempotent, and private booking details are only included in staff board snapshots.
- Staff walk-ins use the same interval lock, so a walk-in that would overlap a customer's reservation receives HTTP 409. Customers can retrieve all of their demo booking receipts; completed receipts are shown for one hour after checkout, while staff history remains retained. Other customers cannot access those details.
- Staff history also includes current staff-managed sessions and paid reservations. Their estimated values are replaced by the final bill on checkout, so active entries are updated rather than duplicated.
- Weekly hours and date overrides are stored in MongoDB and interpreted in Asia/Kolkata. A customer booking must start while open and finish before closing. Schedule edits and bookings publish board changes over Socket.IO.
- The sample pool rate is ₹180 per hour and the snooker rate is ₹300 per hour. The server records the rate at the start. Each started minute counts, with a one-minute minimum. A pool game lasting 21 minutes and one second costs 22 × ₹3 = ₹66.
- Demo payment is only a confirmation marker and does not move real funds. Staff history shows each successful demo booking immediately with its estimate, then replaces that estimate with the final checkout bill in the same row so bookings are not double-counted. Unfinished amounts in the charts are estimates.
- The example venue is fictional. Edit the club name, time zone, tables and rates in [shared/club.js](shared/club.js). Keep table IDs stable when changing display names. Times are displayed in India Standard Time by default.

## Run with persistent MongoDB

Use a running local MongoDB instance or a MongoDB Atlas connection string with a database name. For Atlas, allow your development machine to connect and create a database user with read/write access to the target database. The app creates the collections and indexes on startup. A new database starts with six free tables.

1. Run `npm ci` once. Copy `.env.example` to `.env` in the project root. On Windows PowerShell, use `Copy-Item .env.example .env`. On macOS or Linux, use `cp .env.example .env`.
2. Set `MONGODB_URI` to your connection string. Keep `.env` private.
3. Run `npm run dev` and open [http://localhost:5173](http://localhost:5173). Vite proxies HTTP and Socket.IO to Express. The default API port is 3000.
4. For the single-server build, stop development mode and run the commands below. Open [http://localhost:3000](http://localhost:3000).

```sh
npm run build
npm start
```

| Setting | Purpose |
| --- | --- |
| `MONGODB_URI` | Defaults to `mongodb://127.0.0.1:27017/cuedesk`. Include the database name in your URI. |
| `PORT` | Express port. Defaults to 3000. |
| `SECURE_COOKIES` | Use `false` for local HTTP. Use `true` when serving over HTTPS. |

For a phone demo on trusted Wi-Fi, use the persistent single-server build. Open the laptop's LAN address and port on your phone, for example `http://192.168.1.10:3000` with your actual address. Use the phone for the public board and the laptop for staff login. The disposable demo binds to the laptop's loopback interface.

## How it works

| Layer | Files | Responsibility |
| --- | --- | --- |
| React 19 and Vite | [App](client/src/App.jsx), [Board](client/src/Board.jsx), [Dialogs](client/src/Dialogs.jsx), [History](client/src/History.jsx), [HoursManager](client/src/HoursManager.jsx) | Render customer booking, staff hours, history analytics, filters and receipts. |
| Live data | [useBoard](client/src/useBoard.js), [live](client/src/live.js), [api](client/src/api.js) | Fetch snapshots, ignore older responses, adjust for server time and refresh after Socket.IO events or reconnection. Connection states are Offline, Syncing, Live. |
| Node.js and Express 5 | [app](server/app.js), [auth](server/auth.js), [launch](server/launch.js) | Validate requests, check staff sessions, serve the production build and notify clients after successful writes. |
| MongoDB Node driver | [store](server/store.js) | Manage indexes and atomic session updates. Store UTC dates and return milliseconds since epoch over JSON. |
| Shared logic | [club](shared/club.js), [hours](shared/hours.js) | Define table inventory, billing and IST schedule/status rules. |
| Local demo | [demo](server/demo.js), [demo-temporary](server/demo-temporary.js), [temporary](server/temporary.js), [examples](shared/examples.js) | Persistent MongoDB demo by default; optional disposable sample-data mode. |

### Why two customers cannot book the same table

MongoDB has a unique index named `one_active_per_table` on `tableId` that applies only where `endedAt` is null. Staff walk-ins and activated reservations use that index for active sessions. A per-table MongoDB document atomically claims each reservation interval so simultaneous customers cannot book overlapping times, while later non-overlapping slots remain available. Payment retries use unique idempotency keys. Ending the session sets `endedAt` in the session document and releases its interval.

End requests match the specific active session ID. An old tab cannot end a newer game at the same table. An extension also matches the expected finish time that the staff member saw. Two simultaneous extension requests for that time can only apply once.

After a successful change, Socket.IO broadcasts `board:changed`. Each browser fetches a fresh snapshot using its own cookie. The board also refreshes on reconnect, window focus and a 30-second fallback timer. Duplicate requests fired while a fetch is already in flight are coalesced into at most one request; older responses are discarded using the `serverTime` check.

The header indicator shows three states: **Live** only after a fresh board snapshot has been fetched, **Syncing** while data is being fetched after a reconnect, and **Offline** when the connection is lost. While offline, the board keeps the last known status, and the warning banner offers a Retry action.

### API

POST requests use `Content-Type: application/json`. Send the login cookie with staff requests. Errors use a JSON object with an `error` message.

| Method and route | Access | Input or result |
| --- | --- | --- |
| GET `/api/board` | Public | Tables, active sessions, server time and the caller's staff status |
| GET `/api/hours` | Public | Weekly schedule and date overrides |
| POST `/api/hours/weekly` | Staff | Save all seven regular weekday schedules |
| POST `/api/hours/date` | Staff | Save a date override or holiday |
| POST `/api/hours/date/:date/clear` | Staff | Remove a date override and use weekly hours |
| POST `/api/login` | Public | `{"username":"admin","password":"admin"}`. Creates a staff cookie. |
| POST `/api/auth/register/request` | Public | `{"name":"Player","mobile":"9876543210"}` starts registration and returns a development OTP. |
| POST `/api/auth/register/verify` | Public | `{"mobile":"9876543210","otp":"123456"}` creates a verified customer account. |
| POST `/api/auth/customer/request` | Public | `{"mobile":"9876543210"}` requests a customer login OTP. |
| POST `/api/auth/customer/verify` | Public | `{"mobile":"9876543210","otp":"123456"}` creates a customer cookie. |
| POST `/api/logout` | Any | `{}` revokes the login and clears the cookie |
| POST `/api/sessions` | Staff | `{"tableId":"pool-1","minutes":30}` |
| POST `/api/bookings` | Customer | `{"tableId":"pool-1","minutes":30,"date":"2026-12-20","startTime":"18:00","idempotencyKey":"unique-retry-key"}`. Simulates payment and reserves a same-day interval. |
| GET `/api/bookings/mine` | Customer | Returns only the authenticated customer's demo booking receipts, including active bookings and completed bookings from the last hour. |
| POST `/api/sessions/:id/extend` | Staff | Send the current session's numeric `expectedEndAt` field in a JSON object |
| POST `/api/sessions/:id/end` | Staff | `{}` returns the completed session, billed minutes and amount |
| GET `/api/history` | Staff | Completed sessions, active staff sessions and successful demo bookings; unfinished rows carry an estimate that is replaced at checkout |

### Testing

```sh
npm test
npx playwright install chromium
npm run test:ui
```

The tests start their own temporary databases and use random ports. They can run while the main app is stopped.

- [API tests](tests/api.test.js) cover customer registration and OTP login, authorization, receipt ownership and one-hour expiry, paid-booking and staff-session history with estimate replacement, validation, concurrent staff/customer bookings, idempotent retries, holiday/out-of-hours rejection, uncapped history, schedule persistence, competing extensions, repeated end requests, real-time events, reconnection snapshot recovery and billing.
- [Browser test](tests/browser.js) runs a customer context and two staff tabs. It checks signup/login, mobile layout, multiple persistent printable receipts, staff reservation conflicts, live staff details, checkout, filters/charts, offline recovery, history and logout.

#### Reconnection verification

The reconnecting-client API test disconnects a public Socket.IO client, performs a committed board change while the event stream is unavailable, and verifies that a fresh `/api/board` snapshot contains the change before and after the socket reconnects. This verifies recovery from missed events rather than relying only on transport reconnection.

Local verification recorded for this implementation:

- `npm run build` — passed; Vite produced the production bundle.
- `npm test` — passed; 20 API tests, including the reconnection snapshot test.
- `npm run test:ui` — passed; Playwright verified the customer/staff flows, mobile layout and offline recovery.

Expected status sequence during reconnection:

1. Socket or network loss sets the header to **Offline**.
2. Reconnection begins and a snapshot refresh starts, showing **Syncing**.
3. Only a successful authoritative board refresh changes the header to **Live**.
4. If `/api/board` fails, the header remains Offline and the warning banner exposes **Retry**.

The board retains the last successfully loaded snapshot while the app reconnects. Stale status is therefore clearly separated from the current connection state and is replaced by a fresh snapshot when recovery succeeds.

#### Assessment screenshots

- [Live table board](docs/board.png) — public availability, status and table filtering.
- [Staff board](docs/staff.png) — session controls and the live staff view.
- [Mobile board](docs/mobile.png) — responsive layout and connection-status presentation.
- [Session history](docs/history.png) — earnings and history analytics.

If MongoDB downloads are blocked, set the shell variable `MONGOMS_SYSTEM_BINARY` to the absolute path of an installed `mongod` executable or use persistent mode with a running database. The browser test also accepts `CHROMIUM_PATH` for an installed Chromium executable.

### Limitations

This version supports a single club and one Node server. SMS is not configured: the app returns and displays OTPs for local demonstration, so phone ownership is not actually verified. Do not expose this OTP flow or the fixed `admin` / `admin` staff credentials on a public deployment; configure a real SMS provider and replace staff credential handling first. Demo payment does not move real funds. The table graphics illustrate availability and the balls are decorative. Finish times depend on staff estimates. Hosting multiple API replicas would require coordinating Socket.IO broadcasts and rate limits across processes.

## AI development experience

OpenAI Codex assisted with implementation, debugging and automated tests. The banner is AI-generated. The table illustrations are built in CSS.

**Code0 activity log — reviewed and verified locally.** The following prompts record the independent assessment work performed for this project.

Review question	Finding or suggestion	Verification	Result
1. Concurrent starts · Codex — How does server/store.js prevent two games from starting on the same table?	Both requests can read “available” before either writes. addSlot() atomically rejects overlapping times. MongoDB’s one_active_per_table index also makes tableId unique while endedAt is null.	Sent two simultaneous starts for Pool 01 and counted active records. Separately tried a duplicate insert and a restart after checkout.	One request returned 201 Created, the other 409 Conflict. Exactly one session was active. MongoDB rejected the duplicate with E11000 and allowed a new game after checkout.
2. Missed updates · Code0 and Codex — How does a phone recover when it misses a Socket.IO event?	Code0 proposed waiting for fresh board data before showing Live. Codex reproduced a duplicate request when the tab regained focus and updated live.js to reuse the pending request.	Ended a game from the staff tab while the customer was offline. Delayed the reconnect response, triggered focus and counted board requests. Also simulated HTTP 503 and retried.	Board requests fell from two to one. The indicator stayed on Syncing while the response was delayed, then showed Live with Pool 01 Available. A failed refresh showed Offline, and Retry restored Live.
3. Billing after an extension · Codex — Does checkout charge for actual play or the estimated finish?	Test a five-minute Pool 01 game extended by 15 minutes at minute two. End it after 7 minutes and 1 second. At ₹180 per hour, each started minute costs ₹3.	Added a test in tests/api.test.js using the existing clock. Checked the 20-minute estimate, checkout response and matching history entry against 8 × ₹3.	Checkout and the single completed history entry both showed 8 minutes and ₹24.
Activity 2 · Socket.IO reconnection in CueDesk
Code0 plan 6b2728bd18b0984e7713fc38 · Repository AdityarajS1/CueDesk

The original Code0 note marked only live.js complete. The checklist below records the implementation verified in the local project after applying both CueDesk patches.
Implementation checklist
- [x] client/src/live.js — Reuse a pending board request when the tab regains focus or the 30-second fallback runs. Queue a fresh read if a change or reconnect occurs during a request.
- [x] client/src/useBoard.js — Track connection and refresh status separately so the last known board stays visible during recovery.
- [x] client/src/Board.jsx — Show Offline, Syncing or Live in the Hero header. Show Live only after a successful refresh with a connected socket.
- [x] client/src/App.jsx — Explain when updates are paused or syncing and offer Retry if the request fails.
- [x] tests/api.test.js — Disconnect a client, change the board and verify that /api/board returns the missed update after reconnection.
Verification
- API tests — npm test passed all 21 tests, including missed-event recovery and billing after a session extension.
- Browser tests — npm run test:ui passed. In tests/browser.js, the reconnect used a single board request even when the tab regained focus during the delay. An HTTP 503 response showed Offline, and Retry restored Live.
- Production build — npm run build passed. The browser suite also covered customer bookings, staff checkout, mobile layout, session history and logout.