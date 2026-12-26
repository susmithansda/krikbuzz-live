import {
  $,
  esc,
  icon,
  board,
  feed,
  card,
  messages,
  ranking,
  nextPick,
} from "./views.js";
const api = "/api/matches/demo",
  cacheKey = "krikbuzz-score-v1";
let match,
  user,
  token,
  ws,
  retry = 500,
  more = 6,
  pick = null,
  pickKey = "",
  locked = null,
  dialogMode = "",
  timer,
  readyService;
let refreshToken = 0;
try {
  token = localStorage.getItem("kb-token");
  user = JSON.parse(localStorage.getItem("kb-user") || "null");
} catch {}
const safely = (fn) => {
  try {
    fn();
  } catch {}
};
async function request(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok)
    throw Object.assign(Error(d.error || "Request failed. Please retry."), {
      status: res.status,
    });
  return d;
}
function notice(msg) {
  $("#toast").textContent = msg;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").textContent = ""), 4500);
}
function status(msg, live = false) {
  const e = $("#connection");
  e.classList.toggle("stale", !live);
  e.lastChild.textContent = msg;
}
function save() {
  if (match)
    safely(() =>
      localStorage.setItem(
        cacheKey,
        JSON.stringify({
          ...match,
          prediction: null,
          chat: [],
          leaderboard: [],
        }),
      ),
    );
}
function account() {
  $("#account span").textContent = user?.name || "Sign in";
}
function drawPick() {
  const next = nextPick(match.score),
    key = JSON.stringify(next);
  if (key !== pickKey) {
    pick = null;
    locked = null;
    pickKey = key;
  }
  $("#pickover").textContent = next
    ? "OVER " +
      String(next.over).padStart(2, "0") +
      "  /  INNINGS " +
      next.innings
    : "FINAL OVER IN PLAY";
  document.querySelectorAll("[data-bucket]").forEach((b) => {
    b.setAttribute(
      "aria-pressed",
      String((locked || pick) === b.dataset.bucket),
    );
    b.disabled = !next || !!locked;
  });
  $("#predict").disabled = !next || !!locked;
  $("#predict").innerHTML =
    icon(locked ? "check" : "target") +
    (locked ? "Prediction locked" : "Lock prediction");
  $("#pickhint").textContent = locked
    ? "Your call: " + locked + " runs."
    : next
      ? "Picks close at the first delivery."
      : "Next market opens at the innings break.";
}
function draw() {
  if (!match) return;
  board(match);
  feed(match, more);
  card(match);
  drawPick();
}
let paintPending = false;
function scheduleDraw() {
  if (paintPending) return;
  paintPending = true;
  requestAnimationFrame(() => {
    paintPending = false;
    draw();
    save();
  });
}
function modal(mode, html) {
  dialogMode = mode;
  $("#dialogbody").innerHTML = html;
  if (!$("#dialog").open) $("#dialog").showModal();
}
$("#dialog .close").onclick = () => $("#dialog").close();
$("#dialog").addEventListener("close", () => (dialogMode = ""));
function openAuth(signup = false) {
  if (user) {
    modal(
      "account",
      "<h2>" +
        esc(user.name) +
        '</h2><p class="dialogdesc">' +
        esc(user.email) +
        '</p><button id="logout" class="primary">Sign out</button>',
    );
    $("#logout").onclick = async () => {
      try {
        await request("/api/auth/logout", {});
        clearUser();
        $("#dialog").close();
      } catch (e) {
        notice(e.message);
      }
    };
    return;
  }
  modal(
    "auth",
    "<h2>" +
      (signup ? "Join the stands" : "Welcome back") +
      '</h2><p class="dialogdesc">Sign in to predict the next over and chat with fans.</p><form id="authform">' +
      (signup
        ? '<label for="name">Display name</label><input id="name" autocomplete="nickname" maxlength="48" required>'
        : "") +
      '<label for="email">Email</label><input id="email" type="email" autocomplete="email" required maxlength="254"><label for="password">Password</label><input id="password" type="password" autocomplete="' +
      (signup ? "new-password" : "current-password") +
      '" minlength="8" maxlength="128" required><p class="error" role="alert"></p><button class="primary">' +
      (signup ? "Create account" : "Sign in") +
      '</button></form><button id="switch" class="textbtn">' +
      (signup ? "Already registered? Sign in" : "New fan? Create an account") +
      "</button>",
  );
  $("#switch").onclick = () => openAuth(!signup);
  $("#authform").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    try {
      const d = await request("/api/auth/" + (signup ? "signup" : "login"), {
        email: $("#email").value,
        password: $("#password").value,
        ...(signup ? { name: $("#name").value } : {}),
      });
      user = d.user;
      token = d.token;
      safely(() => {
        localStorage.setItem("kb-token", token);
        localStorage.setItem("kb-user", JSON.stringify(user));
      });
      account();
      $("#dialog").close();
      await extras();
      notice("Signed in as " + user.name + ".");
    } catch (err) {
      if ($(".error")) $(".error").textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  };
}
function clearUser() {
  token = null;
  user = null;
  locked = null;
  safely(() => {
    localStorage.removeItem("kb-user");
    localStorage.removeItem("kb-token");
  });
  account();
  if (match) drawPick();
}
$("#account").onclick = () => openAuth();
$("#navLeaders").onclick = async () => {
  modal("leaders", ranking(match?.leaderboard || []));
  try {
    const d = await request(api + "/leaderboard");
    if (dialogMode === "leaders") modal("leaders", ranking(d.leaderboard));
  } catch (e) {
    notice(e.message);
  }
};
$("#navMatch").onclick = () =>
  $("#main").scrollIntoView({ behavior: "smooth" });
function switchTabs(attr, ids) {
  document.querySelectorAll("[" + attr + "]").forEach(
    (btn) =>
      (btn.onclick = () =>
        ids.forEach((id) => {
          const active = btn.getAttribute(attr) === id;
          $("#" + id).hidden = !active;
          const tab = document.querySelector("[" + attr + '="' + id + '"]');
          tab.classList.toggle("sel", active);
          tab.setAttribute("aria-pressed", String(active));
        })),
  );
}
switchTabs("data-view", ["feed", "score", "wrap"]);
switchTabs("data-fan", ["chat", "ask"]);
$("#feed").onclick = (e) => {
  if (e.target.id === "more") {
    more += 8;
    feed(match, more);
  }
};
document.querySelectorAll("[data-bucket]").forEach(
  (b) =>
    (b.onclick = () => {
      pick = b.dataset.bucket;
      drawPick();
    }),
);
$("#predict").onclick = async () => {
  if (!user) {
    openAuth();
    return;
  }
  if (!pick) {
    notice("Choose a runs bucket first.");
    return;
  }
  const before = pickKey,
    choice = pick;
  $("#predict").disabled = true;
  try {
    await request(api + "/predictions", {
      ...JSON.parse(before),
      bucket: choice,
    });
    if (pickKey === before) locked = choice;
    notice("Your prediction is locked in.");
  } catch (e) {
    notice(e.message);
    await extras().catch(() => {});
  } finally {
    drawPick();
  }
};
$("#chatForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!user) {
    openAuth();
    return;
  }
  const input = $("#chatText"),
    text = input.value.trim();
  if (!text) return;
  const btn = e.target.querySelector("button");
  btn.disabled = true;
  try {
    const d = await request(api + "/chat", { text });
    addChat(d.message);
    input.value = "";
  } catch (err) {
    notice(err.message);
  } finally {
    btn.disabled = false;
  }
};
function addChat(m) {
  if (!match || match.chat.some((c) => c.id === m.id)) return;
  match.chat = [...match.chat, m].sort((a, b) => a.id - b.id).slice(-50);
  messages(match.chat);
}
let asking = false;
async function ask(q) {
  if (asking || !q.trim()) return;
  asking = true;
  $("#answer").textContent = "Reading the match log…";
  $("#askForm button:last-child").disabled = true;
  try {
    const d = await request(api + "/ask", { question: q });
    $("#answer").textContent = d.answer + "  ·  Ball log #" + d.seq;
  } catch (e) {
    $("#answer").textContent = e.message;
  } finally {
    asking = false;
    $("#askForm button:last-child").disabled = false;
  }
}
$("#askForm").onsubmit = (e) => {
  e.preventDefault();
  ask($("#question").value);
};
document.querySelectorAll(".suggestions button").forEach(
  (b) =>
    (b.onclick = () => {
      $("#question").value = b.textContent;
      ask(b.textContent);
    }),
);
$("#voice").onclick = () => {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) {
    notice(
      "Voice input is unavailable in this browser. Type your question below.",
    );
    $("#question").focus();
    return;
  }
  const speech = new Speech();
  speech.lang = "en-IN";
  speech.onresult = (e) => {
    $("#question").value = e.results[0][0].transcript;
    ask($("#question").value);
  };
  speech.onerror = (e) =>
    notice("Voice input: " + e.error + ". You can type your question.");
  speech.onstart = () => notice("Listening for a match question…");
  try {
    speech.start();
  } catch {
    notice("Microphone is unavailable.");
  }
};
if ("serviceWorker" in navigator)
  readyService = navigator.serviceWorker
    .register("/sw.js")
    .then(() => navigator.serviceWorker.ready)
    .catch(() => null);
$("#alerts").onclick = async () => {
  try {
    if (
      !readyService ||
      !("PushManager" in window) ||
      !("Notification" in window)
    )
      throw Error("Push notifications are unavailable in this browser.");
    const reg = await readyService;
    if (!reg) throw Error("Notification service is unavailable.");
    const sub = await reg.pushManager.getSubscription();
    modal(
      "alerts",
      '<h2>Wicket alerts</h2><p class="dialogdesc">' +
        (sub
          ? "This browser receives a notification when a wicket falls."
          : "Receive a notification when a wicket falls, even with the match tab closed.") +
        '</p><button class="primary" id="togglealert">' +
        (sub ? "Turn off alerts" : "Enable wicket alerts") +
        "</button>",
    );
    $("#togglealert").onclick = async () => {
      const btn = $("#togglealert");
      btn.disabled = true;
      try {
        if (sub) {
          await request("/api/push/unsubscribe", { endpoint: sub.endpoint });
          await sub.unsubscribe();
        } else {
          if ((await Notification.requestPermission()) !== "granted")
            throw Error(
              "Enable notifications in your browser’s site settings.",
            );
          const { publicKey } = await request("/api/push/key");
          const raw = atob(publicKey.replace(/-/g, "+").replace(/_/g, "/"));
          const created = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)),
          });
          try {
            await request("/api/push/subscribe", created.toJSON());
          } catch (e) {
            await created.unsubscribe();
            throw e;
          }
        }
        $("#dialog").close();
        notice(sub ? "Alerts turned off." : "Wicket alerts enabled.");
      } catch (err) {
        notice(err.message);
      } finally {
        btn.disabled = false;
      }
    };
  } catch (e) {
    notice(e.message);
  }
};
async function extras() {
  const ticket = ++refreshToken,
    d = await request(api);
  if (!match || ticket !== refreshToken) return;
  for (const msg of d.chat) addChat(msg);
  match.leaderboard = d.leaderboard;
  match.summary = d.summary || match.summary;
  if (JSON.stringify(d.nextPrediction) === pickKey) {
    locked = d.prediction?.bucket || null;
    drawPick();
  }
  card(match);
}
function connect() {
  if (!match) return;
  const socket = new WebSocket(
    (location.protocol === "https:" ? "wss:" : "ws:") +
      "//" +
      (document.querySelector('meta[name="match-socket-host"]')?.content || location.host) +
      "/ws?matchId=demo&since=" +
      match.score.seq,
  );
  ws = socket;
  socket.onopen = () => {
    retry = 500;
    status("Live updates", true);
    extras().catch(() => {});
  };
  socket.onmessage = (e) => {
    const b = JSON.parse(e.data);
    if (b.type === "ball") {
      if (b.seq <= match.score.seq) return;
      if (b.seq !== match.score.seq + 1) {
        socket.close();
        return;
      }
      if (b.round !== match.score.round || b.innings !== match.score.innings)
        more = 6;
      match.score = b.score;
      match.balls = [...match.balls, b].slice(-90);
      scheduleDraw();
    } else if (b.type === "commentary") {
      const row = match.balls.find((x) => x.seq === b.seq);
      if (row) {
        Object.assign(row, {
          commentary: b.commentary,
          commentarySource: b.commentarySource,
        });
        feed(match, more);
      }
    } else if (b.type === "chat") addChat(b.message);
    else if (b.type === "leaderboard") {
      match.leaderboard = b.entries;
      if (dialogMode === "leaders") modal("leaders", ranking(b.entries));
    } else if (b.type === "summary") {
      match.summary = b.data;
      card(match);
      save();
    }
  };
  socket.onerror = () => socket.close();
  socket.onclose = (e) => {
    if (ws !== socket) return;
    status(navigator.onLine ? "Reconnecting" : "Offline scorecard");
    setTimeout(e.code === 1008 ? boot : connect, retry);
    retry = Math.min(8000, retry * 2);
  };
}
async function boot() {
  try {
    match = await request(api);
    draw();
    locked = match.prediction?.bucket || null;
    drawPick();
    messages(match.chat);
    save();
    connect();
  } catch {
    try {
      match = JSON.parse(localStorage.getItem(cacheKey));
    } catch {}
    if (match) {
      draw();
      messages([]);
      status("Offline scorecard");
      connect();
    } else {
      status("Retrying connection");
      $("#teams").textContent = "Waiting for match data…";
      setTimeout(boot, 2500);
    }
  }
}
account();
if (token)
  request("/api/auth/me").catch((e) => {
    if (e.status === 401) clearUser();
  });
boot();
