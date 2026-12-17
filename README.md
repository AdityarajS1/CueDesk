# CueDesk

CueDesk is a live table board for a pool and snooker club. Players can check availability before travelling. Staff can start a game, adjust its expected finish, and settle the charge from actual playing time. A session stays active until staff end it, even when its estimated finish has passed.

![The live customer board with six tables and their hourly rates](docs/board.png)

[Mobile view](docs/mobile.png) · [Staff controls](docs/staff.png) · [Session history](docs/history.png)

## Run the demo

Use Node.js 22.13+ and npm. Node 24 is a good choice. Extract the ZIP, open the folder containing `package.json` in VS Code and run these commands in the terminal.

```sh
npm ci
npm run demo
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Choose **Staff login** and use **246810**. Open a private browser window at the same address for the customer view. Normal tabs share the staff cookie.

The first run needs internet access to install packages and download a compatible MongoDB 7.0.24 binary. The demo starts a real, temporary MongoDB process on loopback with sample data. Ctrl+C stops it. Restarting creates a fresh set of games. The demo ignores `.env` and uses its own database. You can run it without a cloud account or paid API key.

## What to try in one minute

1. On the customer screen, select **Pool** and switch on **Available only**.
2. On the staff screen, select **Pool 01**, choose **30 min** and start the session. The row disappears from the customer's filtered results. Switch the filter off to see the estimated finish.
3. On the staff screen, choose **Manage session** and **+15 min**. Watch the customer's estimate change.
4. Choose **End session**, then **Confirm end**. The receipt uses actual elapsed time. The customer sees the table free again.
5. Open **Session history** to check the start, end, billed minutes and amount. Sign out when finished.

To demonstrate stale data handling, open two staff tabs and select the same free table in both. Start the game in one. The other dialog reports the change. The API test also sends two requests simultaneously to exercise the database rule independently of the UI.

## Features and rules

- The public board shows six tables, the count in play and the next expected finish. Filter by sport or availability and switch between grid and list views.
- A staff PIN protects write operations and the most recent 100 completed games. The server keeps a hash of each random login token in MongoDB. The HTTP-only cookie lasts eight hours. Failed logins are rate-limited.
- Staff choose a duration from 5 to 480 whole minutes. Adding 15 minutes extends the estimate, or starts from the current time if the game is already overdue.
- The sample pool rate is ₹180 per hour and the snooker rate is ₹300 per hour. The server records the rate at the start. Each started minute counts, with a one-minute minimum. A pool game lasting 21 minutes and one second costs 22 × ₹3 = ₹66.
- The example venue is fictional. Edit the club name, time zone, tables and rates in [shared/club.js](shared/club.js). Keep table IDs stable when changing display names. Times are displayed in India Standard Time by default.

## Run with persistent MongoDB

Use a running local MongoDB instance or a MongoDB Atlas connection string with a database name. For Atlas, allow your development machine to connect and create a database user with read/write access to the target database. The app creates the collections and indexes on startup. A new database starts with six free tables.

1. Run `npm ci` once. Copy `.env.example` to `.env` in the project root. On Windows PowerShell, use `Copy-Item .env.example .env`. On macOS or Linux, use `cp .env.example .env`.
2. Set `STAFF_PIN` to your own 6–12 digits. Set `MONGODB_URI` to your connection string. Keep `.env` private.
3. Run `npm run dev` and open [http://localhost:5173](http://localhost:5173). Vite proxies HTTP and Socket.IO to Express. The default API port is 3000.
4. For the single-server build, stop development mode and run the commands below. Open [http://localhost:3000](http://localhost:3000).

```sh
npm run build
npm start
```

| Setting | Purpose |
| --- | --- |
| `MONGODB_URI` | Defaults to `mongodb://127.0.0.1:27017/cuedesk`. Include the database name in your URI. |
| `STAFF_PIN` | Required in persistent mode. The sample PIN belongs to the disposable demo. |
| `PORT` | Express port. Defaults to 3000. |
| `SECURE_COOKIES` | Use `false` for local HTTP. Use `true` when serving over HTTPS. |

For a phone demo on trusted Wi-Fi, use the persistent single-server build. Open the laptop's LAN address and port on your phone, for example `http://192.168.1.10:3000` with your actual address. Use the phone for the public board and the laptop for staff login. The disposable demo binds to the laptop's loopback interface.

## How it works

| Layer | Files | Responsibility |
| --- | --- | --- |
| React 19 and Vite | [App](client/src/App.jsx), [Board](client/src/Board.jsx), [Dialogs](client/src/Dialogs.jsx), [History](client/src/History.jsx) | Render the two views, forms, filters, receipt and staff access. |
| Live data | [useBoard](client/src/useBoard.js), [live](client/src/live.js), [api](client/src/api.js) | Fetch snapshots, ignore older responses, adjust for server time and refresh after Socket.IO events or reconnection. |
| Node.js and Express 5 | [app](server/app.js), [auth](server/auth.js), [launch](server/launch.js) | Validate requests, check staff sessions, serve the production build and notify clients after successful writes. |
| MongoDB Node driver | [store](server/store.js) | Manage indexes and atomic session updates. Store UTC dates and return milliseconds since epoch over JSON. |
| Shared logic | [club](shared/club.js) | Define table inventory, timing rules and billing. |
| Local demo | [demo](server/demo.js), [temporary](server/temporary.js), [examples](shared/examples.js) | Start a disposable MongoDB process and populate sample sessions. |

### Why two staff members cannot start the same table

MongoDB has a unique index on `tableId` that applies only where `endedAt` is null. Two simultaneous inserts for Pool 01 compete for one index entry. Express returns `201` to the winner and `409` to the other request. Ending the session sets `endedAt` in the existing document, freeing the table and preserving history in one write.

End requests match the specific active session ID. An old tab cannot end a newer game at the same table. An extension also matches the expected finish time that the staff member saw. Two simultaneous extension requests for that time can only apply once.

After a successful change, Socket.IO broadcasts `board:changed`. Each browser fetches a fresh snapshot using its own cookie. The board also refreshes on reconnect, window focus and a 30-second fallback timer. A connection warning marks the last known status during interruptions.

### API

POST requests use `Content-Type: application/json`. Send the login cookie with staff requests. Errors use a JSON object with an `error` message.

| Method and route | Access | Input or result |
| --- | --- | --- |
| GET `/api/board` | Public | Tables, active sessions, server time and the caller's staff status |
| POST `/api/login` | Public | `{"pin":"246810"}` for demo mode. Creates the staff cookie. |
| POST `/api/logout` | Any | `{}` revokes the login and clears the cookie |
| POST `/api/sessions` | Staff | `{"tableId":"pool-1","minutes":30}` |
| POST `/api/sessions/:id/extend` | Staff | Send the current session's numeric `expectedEndAt` field in a JSON object |
| POST `/api/sessions/:id/end` | Staff | `{}` returns the completed session, billed minutes and amount |
| GET `/api/history` | Staff | Latest 100 completed sessions, newest first |

### Testing

```sh
npm test
npx playwright install chromium
npm run test:ui
```

The tests start their own temporary databases and use random ports. They can run while the main app is stopped.

- [API tests](tests/api.test.js) cover authorization, expiry, validation, conflicting starts, competing extensions, overdue games, repeated end requests, real-time events and charge rounding. The concurrency test queries MongoDB directly to count active documents.
- [Browser test](tests/browser.js) runs a separate customer context and two staff tabs. It checks mobile layout, filters, invalid PINs, duration validation, stale dialogs, a live update, going offline during checkout, reconnecting, history and logout.

If MongoDB downloads are blocked, set the shell variable `MONGOMS_SYSTEM_BINARY` to the absolute path of an installed `mongod` executable or use persistent mode with a running database. The browser test also accepts `CHROMIUM_PATH` for an installed Chromium executable.

### Limitations

This version supports a single club and one Node server. Staff share one PIN. The table graphics illustrate availability and the balls are decorative. Finish times depend on staff estimates. The receipt calculates a charge and staff collect payment separately. History shows billed minutes and only the latest 100 completed games. Hosting multiple API replicas would require coordinating Socket.IO broadcasts and rate limits across processes.

## AI development experience

OpenAI Codex assisted with implementation, debugging and automated tests. The banner is AI-generated. The table illustrations are built in CSS.

**Code0 activity log — pending hands-on review in VS Code.** The following prompts are planned activities. After using [Code0](https://marketplace.visualstudio.com/items?itemName=frigga.code0), replace each pending entry with the actual suggestion, your independent check and the result you observed.

| Activity and prompt for Code0 | What Code0 suggested | Independent check to perform | Final outcome |
| --- | --- | --- | --- |
| Review `server/store.js`. How could simultaneous starts slip through a read-then-write check? Explain the partial unique index. | Pending | Run the competing-start test and inspect the two status codes and active record count. | Pending |
| Review `client/src/useBoard.js` and `live.js`. How does a phone recover if it misses an event while offline? | Pending | Disconnect the customer tab, end a game from the staff tab and reconnect. Check the table status and live indicator. | Pending |
| Inspect `shared/club.js` and `tests/api.test.js`. Suggest one missing test for an overtime game or a billing boundary. | Pending | Add or adapt a test, calculate the expected amount by hand, then run `npm test`. | Pending |
