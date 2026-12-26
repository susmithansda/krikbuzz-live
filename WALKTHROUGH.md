# Twenty-minute walkthrough

Use the public match centre next to the source. The steps below connect each on-screen action to the code that implements it.

## Minutes 0–3 · Follow one delivery

Open the match centre on two screens. Point out the innings, scoreboard, over strip and run rate. The match ID stays `demo` as two innings finish and the next round begins.

Start at `deliver` in `src/cricket.js`. The state passed into a delivery stays intact. The function returns one ball and the resulting score. A wide or no-ball adds an extra run, keeps the legal-ball count unchanged and still receives a unique sequence number. Four runs from a legal ball advance the batter's score, the team total and legal-ball count together. Run rate is `6 × runs / legal balls`. An over display of 3.4 represents 22 legal balls.

The simulator uses a simplified cricket model covering runs, wickets, wides and no-balls. A super over, reviews, fielding positions and detailed dismissal types are outside its event model. A tied chase is recorded as a tie.

## Minutes 3–7 · Explain reconnect and ordering

1. Open the browser Network panel and find `/ws?matchId=demo&since=...`. Read a ball's `seq`.
2. Disconnect for two deliveries, then reconnect. The browser supplies the sequence of its last applied ball.
3. In `src/hub.js`, find `catchUp`. It queries the durable log ordered by sequence, pages through outstanding rows and advances the socket's cursor after each send.
4. While a socket is replaying, fresh broadcasts wait for that socket's replay reader to reach them in the database. A sequence gap during live delivery also triggers replay. The browser discards duplicates and reconnects on a gap.
5. Point to the transaction in `src/simulator.js`. The delivery, score and prediction points commit together before broadcast. A 250 ms tail check repairs a missed Redis notification or a crash between commit and publish.

Redis lets two app processes notify their respective clients quickly. SQLite supplies the replayable history. The two workers recheck the due time under a write transaction, so only one worker creates each scheduled delivery. The local deployment intentionally shares a disk on one machine. [SQLite WAL concurrency](https://www.sqlite.org/wal.html) · [Redis Pub/Sub delivery semantics](https://redis.io/docs/latest/develop/pubsub/)

## Minutes 7–10 · Make and settle a call

Create a fan account. Choose a bucket for the numbered upcoming over. Submit it once, then inspect the leaderboard. A correct bucket earns 10 points. An adjacent bucket earns 3. A call of 0–5 against a total of 11 earns zero.

Find `openPick` and the prediction route. The server recalculates the open market inside a transaction. A wide as the first delivery closes that over immediately. The primary key combines fan, round, innings and over, so a double-click or two open tabs produce one accepted call. Later innings and rounds can reuse over numbers safely.

When a chase ends mid-over, settlement uses the actual runs scored in that partial over. A prediction on a future over that never starts is voided. The all-time leaderboard sorts by points, exact calls and then account ID for a stable tie order.

## Minutes 10–14 · Explain the AI boundary

Choose **Ask the match** and ask “Who is the top scorer?” Inspect the response's sequence. The server recognizes the supported statistic, captures a score snapshot, and aggregates stored deliveries through that sequence. Batter totals exclude extras. When the chase is in progress, the top-scorer query includes both innings of the current match and reports ties.

Open `writeGrounded` in `src/ai.js`. The verified facts determine a small set of valid phrasings. The local Qwen model generates within a grammar built from those phrasings. A separate whole-answer check also runs before publication. A timeout or invalid answer falls back to a verified line. Ask about tomorrow's weather to demonstrate the refusal path.

For commentary, the hub broadcasts the committed ball immediately, with a factual provisional description. The model runs asynchronously and posts a commentary update using the same sequence. A model delay therefore cannot delay the socket's ball message. At innings end the same verified-data approach produces a recap and three highlights.

## Minutes 14–17 · Show participation and resilience

Send a chat message from one tab and watch another receive it. The server checks the bearer token, reserves one posting attempt in the rolling window, checks explicit abuse patterns, and asks the moderation model to allow or block the message. Only accepted text enters the chat table and reaches live fans. The model can misclassify language. The contract tests cover visible behavior for blocked abuse and the sixth rapid message.

Show **Scorecard** with the network disabled. The service worker has cached the application shell and the browser has stored the latest score snapshot. Show the connection label and resume the network to rejoin the stream. On a compatible device, the microphone submits a recognized question through the normal Q&A API.

## Minutes 17–20 · Discuss 100,000 fans

The submitted tunnel has a 200 in-flight-request limit, which puts it below this target. For a dedicated deployment, measure socket memory, event-loop delay, outbound bandwidth and replay pressure under load. Each ball currently includes a full score snapshot, and the process serializes messages per recipient. Reconnect storms also create overlapping database reads.

At that scale, use geographically distributed gateways, smaller delivery deltas with periodic snapshots, per-match partitions and a durable shared event store. Cache recent replay pages, broadcast one pre-serialized frame to many sockets, bound slow consumers, and preserve the cursor contract across deployments. Isolate model jobs in a bounded queue. SQLite WAL supports the two local processes here. Independent machines need a shared transactional storage design. [Quick Tunnel limits](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

Close by showing the measured 50-client result and its sample size. That test establishes the observed behavior of this deployment during the test window.

## Questions to practise aloud

- Which field identifies a delivery even when two wides share the same cricket over notation?
- What happens if a broadcaster crashes after committing a ball?
- Why do prediction locking and duplicate detection both belong on the server?
- Where does the numeric top-scorer answer come from, and what happens on a tie?
- Which paths still work when the model, network or Redis connection is interrupted?

