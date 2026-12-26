export const TEAMS = [
  {
    code: "MUM",
    name: "Mumbai Comets",
    players: [
      "A. Joshi",
      "R. Mehta",
      "D. Rao",
      "K. Sen",
      "V. Shah",
      "N. Bose",
      "S. Iyer",
      "J. Khan",
      "T. Roy",
      "H. Sethi",
      "M. Nair",
    ],
  },
  {
    code: "CHE",
    name: "Chennai Tide",
    players: [
      "I. Kumar",
      "A. Menon",
      "S. Dev",
      "V. Das",
      "R. Anand",
      "P. Reddy",
      "L. Ravi",
      "M. Paul",
      "B. Nath",
      "C. Lal",
      "G. Raj",
    ],
  },
];
export const OVERS = 5;
export const BUCKETS = ["0-5", "6-10", "11+"];
export const bucket = (runs) => BUCKETS[runs <= 5 ? 0 : runs <= 10 ? 1 : 2];
export const points = (pick, actual) =>
  [10, 3, 0][Math.abs(BUCKETS.indexOf(pick) - BUCKETS.indexOf(actual))];
export const overs = (n) => Math.floor(n / 6) + "." + (n % 6);
export const roll = () => {
  const pool = [
    "0",
    "0",
    "0",
    "0",
    "1",
    "1",
    "1",
    "1",
    "1",
    "2",
    "2",
    "3",
    "4",
    "4",
    "4",
    "6",
    "W",
    "Wd",
    "Nb",
  ];
  return pool[Math.floor(Math.random() * pool.length)];
};
export function fresh(round = 1, innings = 1, target = null, seq = 0) {
  const team = (round + innings) % 2;
  return {
    matchId: "demo",
    round,
    innings,
    seq,
    team,
    target,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: "0.0",
    runRate: 0,
    striker: 0,
    partner: 1,
    next: 2,
    batting: Array(11).fill(0),
    faced: Array(11).fill(0),
    overRuns: 0,
    current: [],
    history: [],
    ended: false,
  };
}
export function nextState(s) {
  return s.innings === 1
    ? fresh(s.round, 2, s.runs + 1, s.seq)
    : fresh(s.round + 1, 1, null, s.seq);
}
export function openPick(s) {
  if (s.ended) {
    const n = nextState(s);
    return { round: n.round, innings: n.innings, over: 1 };
  }
  const over = s.history.length + 1 + (s.current.length ? 1 : 0);
  return over <= OVERS ? { round: s.round, innings: s.innings, over } : null;
}
export function deliver(previous, outcome, now = Date.now()) {
  const s = previous.ended ? nextState(previous) : structuredClone(previous);
  const legal = !["Wd", "Nb"].includes(outcome),
    wicket = outcome === "W";
  const runs = legal ? (wicket ? 0 : Number(outcome)) : 1;
  const over = s.history.length + 1,
    number = (s.legalBalls % 6) + 1;
  const batter = TEAMS[s.team].players[s.striker],
    bowler = TEAMS[1 - s.team].players[6 + ((over - 1) % 5)];
  if (legal) {
    s.faced[s.striker]++;
    s.batting[s.striker] += runs;
    s.legalBalls++;
  }
  if (wicket) {
    s.wickets++;
    if (s.wickets < 10) s.striker = s.next++;
  }
  if (legal && runs % 2 === 1) [s.striker, s.partner] = [s.partner, s.striker];
  s.seq++;
  s.runs += runs;
  s.overRuns += runs;
  s.current.push(outcome);
  const overComplete = legal && s.legalBalls % 6 === 0;
  s.ended =
    s.wickets === 10 ||
    s.legalBalls === OVERS * 6 ||
    (s.target !== null && s.runs >= s.target);
  const completedRuns = overComplete || s.ended ? s.overRuns : null;
  if (completedRuns !== null) {
    s.history.push({ over, runs: s.overRuns, balls: s.current });
    s.overRuns = 0;
    s.current = [];
    if (overComplete) [s.striker, s.partner] = [s.partner, s.striker];
  }
  s.overs = overs(s.legalBalls);
  s.runRate = s.legalBalls ? +((6 * s.runs) / s.legalBalls).toFixed(2) : 0;
  return {
    type: "ball",
    matchId: "demo",
    seq: s.seq,
    round: s.round,
    innings: s.innings,
    over,
    ball: number,
    displayOver: over - 1 + "." + number,
    outcome,
    runs,
    legal,
    wicket,
    batter,
    bowler,
    at: now,
    completedRuns,
    score: s,
  };
}
