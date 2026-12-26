# Krikbuzz Live architecture

Krikbuzz Live simulates a continuous series of five-over cricket matches. Each browser follows the same match, including fans connected to different Node processes.

## Deployment

```mermaid
flowchart LR
    Fan[Browser] -->|App shell and HTTP API| V[Vercel frontend]
    V -->|Proxy /api/*| T[Cloudflare Tunnel]
    Fan -->|WebSocket /ws| T
    T --> C[Caddy]
    C --> A[Node worker A]
    C --> B[Node worker B]
    A <--> D[(SQLite WAL)]
    B <--> D
    A <--> R[Redis Pub/Sub]
    B <--> R
    A --> M[Local llama.cpp model]
    B --> M
```

Vercel serves the static frontend. The tunnel, Caddy, workers, database, Redis and model run on one host. Local development can serve the frontend directly from one worker. The service worker caches the application shell, and the browser retains a match snapshot for offline viewing.

## From delivery to scoreboard

1. Each worker checks the next delivery time. Inside a SQLite write transaction it checks again, advances the cricket state, records the numbered delivery and settles any predictions for the completed over. The second check prevents both workers from advancing the same scheduled delivery.
2. After commit, the worker broadcasts the ball to its clients and publishes it through Redis to the other worker. Commentary and innings recaps can arrive later. A slow model call does not delay the score update.
3. The browser first loads a match snapshot over HTTP, then connects to `/ws?matchId=demo&since=N` with its last delivery sequence. The server reads subsequent balls from SQLite in order. The same cursor lets a browser recover after a disconnect.

## Data model

| Tables | Keys and relationships |
| --- | --- |
| `state`, `balls` | One state row holds the current score and next delivery time. Each ball has a unique sequence and belongs to a round and innings. |
| `users`, `sessions` | Each email identifies one account. Each session token digest points to a user and has an expiry. |
| `predictions` | The composite key allows one pick per user, round, innings and over. Points stay null until settlement. The leaderboard aggregates settled picks. |
| `chat`, `attempts` | Messages reference the author. Timestamped attempts support per-user rate limiting. |
| `summaries` | One recap per round and innings. |
| `subscriptions`, `settings` | Push endpoints identify subscriptions. Settings persist the host’s Web Push identity across restarts. |

## Trade-offs

- SQLite gives the simulator an atomic update across the score, ball log and predictions. Both workers require access to the same local database file, so adding a second independent host would require a different storage design.
- Redis provides fast cross-worker delivery. SQLite retains the delivery history needed for replay when a fan misses an event.
- The model adds language to scorebook facts. The application can still produce factual text from match data when a model is unavailable.
- Vercel gives the frontend its own address. Live features still depend on the backend host staying powered and connected. If the Quick Tunnel hostname rotates, update the destination in `vercel.json` and redeploy to the same Vercel project.
