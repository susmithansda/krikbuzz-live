# Verification record

The checks below were run on 26 December 2026 against the submission build. The public tests used the HTTPS tunnel, Caddy, two Node instances, Redis, SQLite and the local Qwen model. Browser contract checks used an isolated temporary database to keep test accounts out of the public standings.

## Public fan-out and replay

The probe opened 50 WebSocket connections through the public hostname from the host PC. It waited for all handshakes, selected a sequence boundary, and measured local receive time minus the server's delivery timestamp. Host and probe used the same clock. After the measured window it disconnected, waited through more than two ball intervals and reconnected with its last sequence.

| Run | Clients | Deliveries per client | Received / expected | p95 | Maximum | Replay |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Initial | 50 | 8 | 400 / 400 | 313 ms | 315 ms | Ordered through sequence 164 |
| Final | 50 | 10 | 500 / 500 | 150 ms | 152 ms | Ordered through sequence 350 |

The final measured window covered sequences 338–347. Every client saw each of those numbers exactly once. Public internet routes and device conditions can change observed latency.

## Automated checks

All **seven** Node test cases passed with Redis enabled.

| Area | What the check exercised |
| --- | --- |
| Auth and contract | HTTP paths and response shapes, signup role injection ignored, invalid login, session logout and admin-only simulation |
| Durable records | Accounts, sessions, predictions, chat and delivery replay after stopping and restarting the service |
| Cricket | Extras, legal balls, run rate, strike rotation, all-out, completed and partial overs, chase completion and next round |
| Predictions | Concurrent duplicate requests, locked over, bucket boundaries, exact/adjacent scoring and leaderboard |
| Chat and AI | HTTP 422 for abuse, rolling 5-in-10-second limit, supported questions, refusals, rejection of fabricated model output and moderation failure handling |
| Multi-instance | Two real Redis subscribers, chat crossing hubs, no duplicate simulator ticks and consecutive delivery sequences |
| Mobile browser | Signup, prediction, leaderboard, posting chat, asking a question, scorecard, no horizontal overflow and offline reload |

The live model also answered a top-scorer question using stored runs, returned the run rate, refused a weather forecast, allowed “Well played!” and blocked targeted abuse. Completed innings persisted a recap with exactly three highlights.

## Device-dependent features

Firefox registered a native Web Push subscription on the public site. A real wicket from the simulator triggered the server's Web Push request, and Firefox displayed the notification with its delivery sequence tag. The test then unsubscribed the browser. Edge also displayed a notification injected through its developer protocol. Headless Edge and Chrome denied native registration in their automated sessions, so browser permissions and push-provider availability matter.

The automated browser exposed the Speech Recognition API. The browser flow checks how a recognized question reaches the grounded Q&A endpoint with a synthetic transcript. Physical microphone capture requires a supported browser, microphone access and the user's spoken input.

## Repeat the checks

```powershell
$env:TEST_REDIS_URL='redis://127.0.0.1:16379'
npm test
$env:BROWSER_CHANNEL='msedge'
npm run test:browser
npm run probe -- https://governmental-proceeds-jungle-instant.trycloudflare.com 50 10
```

