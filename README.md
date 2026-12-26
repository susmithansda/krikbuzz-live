# Krikbuzz Live

A mobile-first cricket match centre for the fictional Harbour Series. Mumbai Comets and Chennai Tide play continuous five-over matches. Follow a chase, call the next over, inspect the scorecard, or ask who leads the match.

**[Open the live match centre](https://krikbuzz-live-amber-omega.vercel.app)** · [Health check](https://krikbuzz-live-amber-omega.vercel.app/api/health) · [Walkthrough](WALKTHROUGH.md)

![Desktop match centre showing a live score, prediction desk and over-by-over chart](docs/match-centre.webp)

## Try it

1. Watch a delivery arrive on the scoreboard and in **Ball by ball**. Each innings wrap contains three highlights.
2. Choose **Sign in → Create an account**. Pick a runs bucket in **Prediction desk**, then open **Leaderboard**. The table updates when the over settles.
3. In **Fan zone**, send a chat message or open **Ask the match**. Try “Who is the top scorer?”, “How many runs in over 2?” and “What is the weather tomorrow?”
4. Open the page once online, then reload offline and select **Scorecard**. Reconnect to receive the missing deliveries in sequence.
5. The bell registers wicket notifications on browsers with Web Push support. The microphone passes a spoken question to the same grounded answer endpoint.

## Run from source

Requires Node.js 24 or newer and npm. The server uses Node's built-in SQLite driver. Its experimental-driver notice on Node 24 is expected.

```sh
npm ci
npm start
```

Open `http://localhost:3210`. On first launch, the server creates the database, starts the simulator and generates the Web Push application keys. A fresh source checkout can run the score, replay, accounts, picks and chat immediately.

**AI configuration.** Copy `.env.example` to `.env`. Set `AI_BASE_URL` to an OpenAI-compatible base URL including `/v1`, and set `AI_MODEL`. A hosted endpoint can also use `AI_API_KEY`. With Ollama running locally, pull the model once with `ollama pull qwen2.5:0.5b`. The example environment uses that model. The live deployment runs Qwen2.5-0.5B-Instruct with llama.cpp on CPU and enables grammar-constrained decoding using `AI_GRAMMAR=1`.

Without a model, the development server uses factual delivery text, scorebook answers, and a basic chat filter. Responses record the source. When a configured moderation endpoint times out or emits an invalid label, posting returns HTTP 503 and the message stays out of chat.

**Admin role.** Sign up first. The host operator can then run the following against the same database. Role checks read the user record on every protected request, including for existing sessions.

```sh
npm run admin -- operator@example.org
```

## PC-hosted public demo

The submitted configuration runs two Node processes, Redis, Caddy, llama.cpp and a Cloudflare Quick Tunnel. The browser connects to the same HTTPS origin for both the API and WebSocket. Redis and the model listen on loopback. Both app processes share the same local SQLite database.

The Windows launcher supplies this topology on x64 Windows with PowerShell, Node 24, npm and curl. It can download the portable services and model on first use. From the project folder run the following.

```powershell
.\scripts\host-demo.ps1 -Watch
```

On the submission PC the supervisor is already running in the background. It checks the services every 15 seconds and requests that Windows stay awake while it runs. Keep the computer powered, connected and signed in during judging. A shutdown, forced sleep or network outage can interrupt access. The active URL is saved in `.runtime/public-url.txt`. Starting a new Quick Tunnel assigns a new URL, so update the backend hostname in vercel.json and redeploy the frontend if the tunnel restarts. The Vercel submission link stays the same. The hostname and connection limit are documented in [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

To end hosting, stop the project supervisor first, then its background services. Runtime logs are in `.runtime/`. Match records and VAPID keys live in `data/match.sqlite`. Both directories, the environment file and dependencies are excluded from the source submission.

## API contract

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/api/health` | `{"status":"ok"}` |
| POST | `/api/auth/signup` | Accepts `email`, `password`, `name`. Returns `token` and public `user` |
| POST | `/api/auth/login` | Accepts `email`, `password`. Returns the same session shape |
| GET | `/api/matches` | Returns `{matches:[...]}` including the always-live match with ID `demo` |
| GET | `/api/matches/demo` | Atomic current snapshot with score, teams, recent deliveries, open prediction, chat, rankings and latest recap |
| GET | `/api/matches/demo/balls?since=N` | Returns `{balls:[...]}` containing every subsequent delivery through the request's captured high-water mark, in order |
| WS | `/ws?matchId=demo&since=N` | Replays all missed balls, then delivers live events. Omit `since` for live-only. Use `since=0` for full history |
| POST | `/api/matches/demo/predictions` | Authenticated. Accepts numeric `innings` and `over`, and string bucket `0-5`, `6-10` or `11+`. Optional `round` protects against a stale client |
| GET | `/api/matches/demo/leaderboard` | Returns `{leaderboard:[...]}` with points, settled calls and exact calls |
| POST | `/api/matches/demo/chat` | Authenticated. Accepts `{text}`. Abuse returns 422. The sixth attempt in a rolling ten-second window returns 429 |
| POST | `/api/matches/demo/ask` | Accepts `{question}`. Returns `answer`, the snapshot `seq`, and `source` |
| POST | `/api/matches/demo/simulate` | Admin only. Commits and broadcasts one additional delivery |
| GET | `/api/matches/demo/chat` | Returns the 50 most recent public messages in chronological order |
| GET / POST | `/api/auth/me` / `/api/auth/logout` | Inspect the signed-in account or revoke the current token |

Send `Authorization: Bearer <token>` on authenticated requests. Signups always receive the fan role. Tokens expire after seven days. The database holds a digest of each token and a salted scrypt password hash.

Innings and overs in predictions are **one-based**. The cricket display starts at **0.1**. A ball message includes `type: "ball"`, increasing integer `seq`, `round`, `innings`, `over`, `ball`, `outcome`, `runs`, `legal`, `wicket`, `batter`, `bowler`, `at` and the resulting `score`. Additional socket event types are `commentary`, `chat`, `leaderboard` and `summary`. A commentary update joins to its original ball by `seq`.

## Verification

```sh
npm test
npm run probe -- http://localhost:3210 50 8
```

Set `TEST_REDIS_URL` to include the two-process Redis integration test. It uses a fresh database, isolated channel and temporary accounts. The live probe opens the requested number of sockets, checks every sequence, records arrival latency against the server timestamp, disconnects, and checks replay through the next live ball. Use synchronized clocks for comparisons from another machine.

The browser check runs against an isolated fixture and validates signup, locking a pick, ranking, chat, Q&A, mobile layout, and an offline scorecard reload.

```sh
npx playwright install chromium
npm run test:browser
```

On this Windows PC, the browser check also runs with `$env:BROWSER_CHANNEL='msedge'`. See [verification results](docs/verification.md) for the public-link measurements and device test limits.

## Project map

The [architecture document](ARCHITECTURE.md) covers the deployment, delivery flow, data model and trade-offs. To deploy the frontend on Vercel, import this repository at its root using the settings in `vercel.json`. Its API rewrite and the frontend build share the same backend hostname. Keep the backend running throughout judging.

| File | Responsibility |
| --- | --- |
| `src/cricket.js` | Pure delivery transition, strike rotation, legal balls, chase, innings changes and prediction buckets |
| `src/db.js` | SQLite schema, transaction helper and ordered reads |
| `src/simulator.js` | One transactional delivery per clock tick, prediction settlement, asynchronous enrichment |
| `src/hub.js` | WebSocket sessions, cursor replay, backpressure, Redis fan-out and gap repair |
| `src/auth.js` and `src/server.js` | Passwords, opaque bearer sessions, validation, roles and HTTP contract |
| `src/ai.js` | Verified facts, constrained model output, moderation and innings recaps |
| `src/push.js` | Subscription storage, persistent VAPID identity and wicket notifications |
| `public/app.js` and `public/views.js` | Browser state, forms, accessible controls, reconnect and score rendering |
| `public/sw.js` | Offline application shell and background wicket notifications |

The team names and simulation are fictional. The stadium artwork was generated for this project. Font and icon license notices are included in `licenses/`.

