export const $ = (s) => document.querySelector(s);
export const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const icon = (name) =>
  '<i data-i="' + name + '" aria-hidden="true"></i>';
export const token = (v) =>
  '<span class="token ' +
  ({ 4: "bound", 6: "six", W: "out", Wd: "extra", Nb: "extra", "–": "blank" }[
    v
  ] || "") +
  '">' +
  esc(v) +
  "</span>";
export const empty = (title, detail) =>
  '<div class="empty"><strong>' +
  esc(title) +
  "</strong>" +
  esc(detail) +
  "</div>";
export function nextPick(s) {
  if (s.ended)
    return {
      round: s.round + (s.innings === 2 ? 1 : 0),
      innings: s.innings === 1 ? 2 : 1,
      over: 1,
    };
  const over = s.history.length + 1 + Number(s.current.length > 0);
  return over <= 5 ? { round: s.round, innings: s.innings, over } : null;
}
export function board(m) {
  const s = m.score;
  $("#inning").textContent = s.ended
    ? "Innings complete"
    : "Innings 0" + s.innings;
  $("#round").textContent =
    "HARBOUR T5  /  MATCH " + String(s.round).padStart(2, "0");
  $("#teams").innerHTML = [s.team, 1 - s.team]
    .map((i, j) => {
      let score =
        j === 0
          ? s.runs + "/" + s.wickets + " <small>(" + s.overs + ")</small>"
          : s.target === null
            ? "Yet to bat"
            : String(s.target - 1) + " <small>runs</small>";
      return (
        '<div class="teamrow"><span class="teamcrest ' +
        (i ? "tide" : "") +
        '">' +
        icon(i ? "waves" : "orbit") +
        '</span><span class="teamname">' +
        esc(m.teams[i].name) +
        '</span><span class="teamvalue ' +
        (j === 1 && s.target === null ? "wait" : "") +
        '">' +
        score +
        "</span></div>"
      );
    })
    .join("");
  $("#rr").innerHTML = "CRR <strong>" + s.runRate.toFixed(2) + "</strong>";
  let equation = $("#chase");
  if (!equation) {
    equation = document.createElement("p");
    equation.id = "chase";
    $(".boardbottom").before(equation);
  }
  equation.hidden = s.target === null;
  if (s.target !== null) {
    const need = Math.max(0, s.target - s.runs),
      left = 30 - s.legalBalls;
    equation.textContent = s.ended
      ? need === 0
        ? m.teams[s.team].code + " win by " + (10 - s.wickets) + " wickets"
        : need === 1
          ? "Match tied"
          : m.teams[1 - s.team].code + " win by " + (need - 1) + " runs"
      : m.teams[s.team].code + " need " + need + " from " + left + " balls";
  }
  const finished = s.current.length === 0 && s.history.length > 0;
  const played = finished ? s.history.at(-1).balls : s.current;
  const overNo = finished ? s.history.length : s.history.length + 1;
  $(".overstrip>span").textContent = "OVER " + String(overNo).padStart(2, "0");
  const legal = played.filter((o) => !["Wd", "Nb"].includes(o)).length;
  $("#overballs").innerHTML = [
    ...played,
    ...Array(Math.max(0, 6 - legal)).fill("–"),
  ]
    .map(token)
    .join("");
  $("#overruns").textContent =
    (finished ? s.history.at(-1).runs : s.overRuns) + " runs";
  const overValues = Array.from(
    { length: 5 },
    (_, i) =>
      s.history[i]?.runs ?? (i === s.history.length ? s.overRuns : null),
  );
  const max = Math.max(12, ...overValues.map((n) => n || 0));
  const rects = overValues
    .map((n, i) => {
      const height = n === null ? 1 : Math.max(2, Math.round((n / max) * 53)),
        x = 10 + i * 60;
      return (
        '<rect x="' +
        x +
        '" y="' +
        (70 - height) +
        '" width="33" height="' +
        height +
        '" rx="3" fill="' +
        (i === s.history.length
          ? "#ec8c59"
          : n === null
            ? "#e2e9e2"
            : "#88c5a5") +
        '"/><text x="' +
        (x + 16) +
        '" y="' +
        (65 - height) +
        '" text-anchor="middle">' +
        (n ?? "") +
        '</text><text x="' +
        (x + 16) +
        '" y="86" text-anchor="middle">O' +
        (i + 1) +
        "</text>"
      );
    })
    .join("");
  $("#chart").innerHTML =
    '<svg class="pulseplot" viewBox="0 0 300 90" role="img" aria-label="' +
    esc(
      overValues
        .map((v, i) => "Over " + (i + 1) + ": " + (v ?? "upcoming"))
        .join(", "),
    ) +
    '"><path d="M0 70H300 M0 45H300 M0 20H300" fill="none" stroke="#e1e8df" stroke-dasharray="3 3"/>' +
    rects +
    '</svg><div class="chartfoot"><span>Completed</span><span>Current over</span></div>';
}
export function feed(m, limit) {
  const rows = m.balls
    .filter((b) => b.round === m.score.round && b.innings === m.score.innings)
    .reverse();
  $("#ballcount").textContent = "INNINGS " + m.score.innings;
  const names = {
    W: "Wicket falls",
    Wd: "Wide delivery",
    Nb: "No-ball",
    0: "Dot ball",
    1: "Single taken",
    2: "Two runs",
    3: "Three runs",
    4: "Four runs!",
    6: "Six runs!",
  };
  $("#feed").innerHTML = rows.length
    ? rows
        .slice(0, limit)
        .map(
          (b, i) =>
            '<article class="delivery ' +
            (i === 0 ? "first" : "") +
            '"><span class="ballover">' +
            esc(b.displayOver) +
            "</span>" +
            token(b.outcome) +
            "<div><strong>" +
            names[b.outcome] +
            "</strong><p>" +
            esc(b.commentary) +
            "</p></div></article>",
        )
        .join("") +
      (rows.length > limit
        ? '<button class="more" id="more">Show earlier deliveries</button>'
        : "")
    : empty(
        "Waiting for the first ball",
        "Deliveries will appear here as they happen.",
      );
}
export function card(m) {
  const s = m.score,
    team = m.teams[s.team];
  const rows = team.players
    .slice(0, Math.min(11, s.next))
    .map(
      (name, i) =>
        '<div class="statline"><span>' +
        esc(name) +
        (i === s.striker && !s.ended ? " • on strike" : "") +
        "</span><span>" +
        s.batting[i] +
        " / " +
        s.faced[i] +
        "</span></div>",
    )
    .join("");
  $("#score").innerHTML =
    '<div class="scorelabel"><span>' +
    esc(team.name.toUpperCase()) +
    "</span><span>RUNS / BALLS</span></div>" +
    rows +
    '<div class="statline"><strong>Extras</strong><b>' +
    (s.runs - s.batting.reduce((a, b) => a + b, 0)) +
    '</b></div><div class="statline"><strong>Total</strong><b>' +
    s.runs +
    "/" +
    s.wickets +
    " (" +
    s.overs +
    " ov)</b></div>";
  const recap = m.summary;
  $("#wrap").innerHTML = recap
    ? '<div class="wrapbody"><span class="eyebrow">MATCH ' +
      recap.round +
      " · INNINGS " +
      recap.innings +
      "</span><h3>" +
      esc(recap.title) +
      "</h3>" +
      (recap.narrative ? "<p>" + esc(recap.narrative) + "</p>" : "") +
      "<ul>" +
      recap.highlights.map((t) => "<li>" + esc(t) + "</li>").join("") +
      "</ul></div>"
    : empty(
        "Innings underway",
        "Three highlights will appear when the innings ends.",
      );
}
export function messages(list) {
  const spot = $("#messages"),
    bottom = spot.scrollHeight - spot.scrollTop - spot.clientHeight < 30;
  spot.innerHTML = list.length
    ? list
        .map(
          (m) =>
            '<p class="message"><b>' +
            esc(m.name) +
            "</b>" +
            esc(m.text) +
            "</p>",
        )
        .join("")
    : empty("The stands are open", "Be the first to call the action.");
  if (bottom) spot.scrollTop = spot.scrollHeight;
}
export function ranking(rows) {
  return (
    '<h2>Leaderboard</h2><p class="dialogdesc">All Harbour Series rounds. Exact calls earn 10 points. An adjacent bucket earns 3.</p>' +
    (rows?.length
      ? rows
          .map(
            (x, i) =>
              '<div class="rankrow"><span>#' +
              (i + 1) +
              "</span><span>" +
              esc(x.name) +
              "</span><b>" +
              x.points +
              " pts</b></div>",
          )
          .join("")
      : empty(
          "First place is open",
          "Make an over prediction to join the standings.",
        ))
  );
}
