/* Cliffhanger dashboard: sign-in, Overview, Habits, Breaks, Work & distraction, Places, Weekly recap, Settings.
   Plain JavaScript, no libraries, so it works offline and Pranav can read every line. */
"use strict";

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const clock = t => new Date(t * 1000).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"});
const day = t => new Date(t * 1000).toLocaleDateString([], {month: "short", day: "numeric"});
const hm = m => { const d = new Date(2000, 0, 1, Math.floor(m / 60), m % 60); return d.toLocaleTimeString([], {hour: "numeric", minute: "2-digit"}); };
const pct = f => f == null ? "–" : (f > 0 && f < 0.005 ? "<1%" : Math.round(f * 100) + "%");
function dur(s) {
  if (s == null) return "–";
  if (s < 60) return Math.round(s) + " s";
  if (s < 3600) return (s / 60).toFixed(s < 600 ? 1 : 0) + " min";
  return (s / 3600).toFixed(1) + " h";
}
const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)"];   // fixed order, never cycled
const NS = "http://www.w3.org/2000/svg";
function el(tag, attrs = {}) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (typeof v === "string" && v.startsWith("var(")) e.style.setProperty(k, v);   // CSS variables go through style
    else e.setAttribute(k, v);
  }
  return e;
}

window.chDur = dur;

/* ---------- API ---------- */
async function api(path, body) {
  const opt = body === undefined ? {} : {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)};
  const r = await fetch(path, opt);
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && !path.startsWith("/api/auth")) { showAuth(); throw new Error("signed out"); }
  if (!r.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

window.chApi = (...a) => api(...a);

/* ---------- Tooltip ---------- */
const tip = $("#tip");
function hover(node, html) {
  node.addEventListener("mouseenter", e => { tip.innerHTML = html; tip.style.opacity = 1; move(e); });
  node.addEventListener("mousemove", move);
  node.addEventListener("mouseleave", () => tip.style.opacity = 0);
  function move(e) { tip.style.left = (e.clientX + 14) + "px"; tip.style.top = (e.clientY + 14) + "px"; }
}

/* ================= SIGN IN ================= */
let mode = "signin";
function setMode(m) {
  mode = m;
  const up = m === "signup";
  $$(".signup-only").forEach(n => n.classList.toggle("hidden", !up));
  $("#auth-title").textContent = up ? "Create account" : "Sign in";
  $("#auth-sub").textContent = up ? "Let's begin." : "Welcome back.";
  $("#auth-submit").textContent = up ? "Create account" : "Sign in";
  $("#switch-text").textContent = up ? "Have one?" : "New here?";
  $("#switch-mode").textContent = up ? "Sign in" : "Create account";
  $("#f-password").autocomplete = up ? "new-password" : "current-password";
  $("#auth-error").textContent = "";
  const card = $("#auth-form");
  card.classList.remove("swap"); void card.offsetWidth; card.classList.add("swap");
}
function shake(node) { node.classList.remove("shake"); void node.offsetWidth; node.classList.add("shake"); }
async function showAuth() {
  $("#app").classList.add("hidden");
  $("#auth").classList.remove("hidden");
  const s = await fetch("/api/setup").then(r => r.json()).catch(() => ({has_users: true}));
  setMode(s.has_users ? "signin" : "signup");
}
$("#switch-mode").onclick = () => setMode(mode === "signin" ? "signup" : "signin");
new MutationObserver(() => { if ($("#auth-error").textContent) shake($("#auth-form")); })
  .observe($("#auth-error"), {childList: true, characterData: true, subtree: true});
$("#auth-form").onsubmit = async e => {
  e.preventDefault();
  const err = $("#auth-error");
  const email = $("#f-email").value.trim(), password = $("#f-password").value;
  if (!email || !password) { err.textContent = "Fill in both."; return; }
  try {
    if (mode === "signup") {
      if (!$("#f-name").value.trim()) { err.textContent = "Name needed."; return; }
      if (!$("#f-age").checked) { err.textContent = "13+ only."; return; }
      await api("/api/auth/signup", {name: $("#f-name").value, email, password, is_13_or_older: true});
    } else {
      await api("/api/auth/signin", {email, password});
    }
    $("#f-password").value = "";
    start();
  } catch (x) { err.textContent = x.message; }
};
["#f-name", "#f-email", "#f-password", "#f-age"].forEach(s => $(s).addEventListener("input", () => $("#auth-error").textContent = ""));

/* ================= APP SHELL ================= */
let ME = null, DAYS = 1, VIEW = "overview", OVERVIEW = null;
const TITLES = {overview: "Overview", habits: "Habits", breaks: "Breaks", labels: "Work & distraction",
                places: "Places", recap: "Weekly recap", settings: "Settings"};

async function start() {
  try { ME = await api("/api/me"); } catch (e) { return; }
  $("#auth").classList.add("hidden");
  $("#app").classList.remove("hidden");
  $("#me-initial").textContent = (ME.name || "?").trim()[0].toUpperCase();
  $("#me-name").textContent = ME.name;
  if (!$("#cliff-mascot .cliff-art svg")) await Cliff.mount().catch(() => {});
  show((location.hash || "#overview").slice(1));
}

let animTimer = null;
function animateEntrance() {
  document.body.classList.add("anim");
  clearTimeout(animTimer);
  animTimer = setTimeout(() => document.body.classList.remove("anim"), 1800);
}
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function countUp(root) {
  // Big numbers count up from zero when a page opens.
  if (reduceMotion() || !document.body.classList.contains("anim")) return;
  root.querySelectorAll(".hero b, .big b, .habit .stats b").forEach(el => {
    const node = el.firstChild;
    if (!node || node.nodeType !== 3) return;
    const m = node.textContent.match(/^(\d+(?:\.\d+)?)(.*)$/);
    if (!m) return;
    const target = parseFloat(m[1]), places = (m[1].split(".")[1] || "").length, rest = m[2];
    const t0 = performance.now(), ms = 700;
    (function tick(now) {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      node.textContent = (target * e).toFixed(places) + rest;
      if (k < 1) requestAnimationFrame(tick);
    })(t0);
  });
}

function show(view) {
  if (!TITLES[view]) view = "overview";
  animateEntrance();
  VIEW = view;
  $$(".nav a").forEach(a => a.classList.toggle("on", a.dataset.view === view));
  $$(".view").forEach(v => v.classList.toggle("on", v.id === "v-" + view));
  $("#title").textContent = TITLES[view];
  $("#range").classList.toggle("hidden", !["overview", "breaks"].includes(view));
  const btn = $("#cliff-btn");
  if (view === "habits") { btn.textContent = "New habit"; btn.onclick = openHabit; }
  else { btn.textContent = "Leave a cliffhanger"; btn.onclick = openCliff; }
  btn.classList.toggle("hidden", ["settings", "labels", "places", "recap"].includes(view));
  refresh();
  Cliff.say(view, ME && ME.name);
}
$$(".nav a").forEach(a => a.onclick = e => { e.preventDefault(); history.replaceState(null, "", "#" + a.dataset.view); show(a.dataset.view); });
$$("#range button").forEach(b => b.onclick = () => {
  $$("#range button").forEach(x => x.classList.toggle("on", x === b));
  DAYS = +b.dataset.days; animateEntrance(); refresh();
});

async function refresh() {
  status();
  try {
    if (VIEW === "overview" || VIEW === "breaks") {
      OVERVIEW = await api("/api/overview?days=" + DAYS);
      if (VIEW === "overview") drawOverview(OVERVIEW); else drawBreaks(OVERVIEW);
    } else if (VIEW === "habits") drawHabits(await api("/api/habits"));
    else if (VIEW === "labels") drawLabels(await api("/api/labels"));
    else if (VIEW === "places") drawPlaces(await api("/api/places"), await api("/api/places/compare"));
    else if (VIEW === "recap") drawRecap(await api("/api/recap"), await api("/api/habits?days=7"));
    else if (VIEW === "settings") drawSettings();
    countUp($("#v-" + VIEW));
  } catch (e) { if (e.message !== "signed out") console.error(e); }
}

async function status() {
  try {
    const st = await api("/api/status");
    const live = st.last_ts && Date.now() / 1000 - st.last_ts < 60;
    ME.tracking = st.tracking;
    $("#me-status").innerHTML = !st.tracking ? "Not tracking you"
      : `<span class="dot" style="background:${live ? "var(--s4)" : "var(--none)"}"></span>${live ? "Recording" : "Not recording"}`;
  } catch (e) {}
}

/* ================= OVERVIEW ================= */
function drawOverview(d) {
  drawOutcomes(d); drawDonut(d); drawLabelBar(d); drawChart(d); drawBigs(d);
}

function drawOutcomes(d) {
  $("#n-breaks").textContent = d.totals.breaks;
  const o = d.outcomes, total = o.back_on_task + o.something_else + o.never_settled;
  // teal / amber / neutral grey: checked for colourblind separation side by side
  const rows = [
    ["Back on task", o.back_on_task, "var(--s1)", d.outcome_settle.back_on_task],
    ["Switched tasks", o.something_else, "var(--s5)", d.outcome_settle.something_else],
    ["Never settled", o.never_settled, "var(--none)", null],
  ];
  const bar = $("#outcome-bar"); bar.innerHTML = "";
  rows.forEach(([label, n, c]) => {
    if (!n) return;
    const s = document.createElement("span");
    s.style.flex = n; s.style.background = c;
    hover(s, `${esc(label)}: ${n} of ${total}`);
    bar.appendChild(s);
  });
  if (!total) bar.innerHTML = '<span style="flex:1;background:var(--grid)"></span>';
  $("#outcome-rows").innerHTML = rows.map(([label, n, c, t]) =>
    `<span class="sw" style="background:${c}"></span><span>${label}</span><span class="n">${n}</span>` +
    `<span class="t">${t != null ? dur(t) : ""}</span>`).join("");
}

function drawDonut(d) {
  const svg = $("#donut"); svg.innerHTML = "";
  const total = d.where.reduce((a, [, s]) => a + s, 0);
  const items = d.where.slice(0, 4);
  const rest = d.where.slice(4).reduce((a, [, s]) => a + s, 0);
  if (rest > 0) items.push(["Other", rest]);
  const color = (i, name) => name === "Other" ? "var(--none)" : SERIES[i];
  const cx = 95, cy = 95, r = 74, w = 30;
  if (!total) svg.appendChild(el("circle", {cx, cy, r, fill: "none", stroke: "var(--grid)", "stroke-width": w}));
  let a0 = -Math.PI / 2;
  const P = (a, rad = r) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
  items.forEach(([name, s], i) => {
    const frac = s / total, a1 = a0 + frac * 2 * Math.PI;
    const [x0, y0] = P(a0), [x1, y1] = P(Math.min(a1, a0 + 2 * Math.PI - 0.0001));
    const path = el("path", {d: `M${x0} ${y0} A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1} ${y1}`,
                             fill: "none", stroke: color(i, name), "stroke-width": w, class: "seg", pathLength: 1});
    path.style.setProperty("--i", i);
    hover(path, `${esc(name)}<br>${dur(s)} · ${pct(frac)}`);
    svg.appendChild(path);
    if (items.length > 1) {                       // 2px surface gap between segments
      const [ix, iy] = P(a0, r - w / 2 - 1), [ox, oy] = P(a0, r + w / 2 + 1);
      svg.appendChild(el("line", {x1: ix, y1: iy, x2: ox, y2: oy, stroke: "var(--card)", "stroke-width": 2}));
    }
    a0 = a1;
  });
  const t1 = el("text", {x: cx, y: cy - 2, "text-anchor": "middle", "font-size": 20, "font-weight": 500, fill: "var(--ink)"});
  t1.textContent = dur(total);
  const t2 = el("text", {x: cx, y: cy + 16, "text-anchor": "middle", "font-size": 11, fill: "var(--ink-3)"});
  t2.textContent = "active";
  svg.append(t1, t2);
  $("#donut-legend").innerHTML = items.length ? items.map(([name, s], i) =>
    `<span class="sw" style="background:${color(i, name)}"></span><span title="${esc(name)}">${esc(name)}</span>` +
    `<span class="v">${dur(s)}</span><span class="p">${pct(s / total)}</span>`).join("")
    : '<span></span><span class="sub">No data yet.</span>';
}

function drawLabelBar(d) {
  const b = d.by_label || {}, total = Object.values(b).reduce((a, x) => a + x, 0);
  const parts = [["work", "Work", "var(--s1)"], ["distraction", "Distraction", "var(--s2)"],
                 ["neutral", "Neutral", "var(--s5)"], ["unlabelled", "Unlabelled", "var(--none)"]];
  if (!total) { $("#labelbar").innerHTML = ""; return; }
  $("#labelbar").innerHTML = `<div class="segbar">${parts.filter(([k]) => b[k]).map(([k, n, c]) =>
      `<span style="flex:${b[k]};background:${c}" title="${n}: ${dur(b[k])}"></span>`).join("")}</div>
    <div class="labelkey">${parts.filter(([k]) => b[k]).map(([k, n, c]) =>
      `<span><span class="dot" style="background:${c}"></span>${n} ${dur(b[k])}</span>`).join("")}
      ${b.unlabelled ? '<a href="#labels" data-go="labels">Label them</a>' : ""}</div>`;
  const go = $("[data-go=labels]");
  if (go) go.onclick = e => { e.preventDefault(); history.replaceState(null, "", "#labels"); show("labels"); };
}

function monotonePath(pts) {
  // Fritsch-Carlson monotone cubic: smooth like the inspiration, never overshoots below zero.
  const n = pts.length, dx = [], m = [], t = [];
  if (n < 2) return "";
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; m[i] = (pts[i + 1][1] - pts[i][1]) / (dx[i] || 1); }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${pts[i][0] + h},${pts[i][1] + h * t[i]} ${pts[i + 1][0] - h},${pts[i + 1][1] - h * t[i + 1]} ${pts[i + 1][0]},${pts[i + 1][1]}`;
  }
  return d;
}

function drawChart(d) {
  const box = $("#chart"); box.innerHTML = "";
  const W = box.clientWidth || 900, H = 280, L = 40, R = 16, T = 12, B = 28;
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Minutes to refocus after each break"});
  box.appendChild(svg);
  let series, xLabel, xmin, xmax;
  if (d.days === 1) {
    const pts = d.breaks.filter(b => b.settle_s != null).map(b => ({x: b.end, y: b.settle_s / 60, b}));
    series = [pts.filter(p => p.b.cliffhanger), pts.filter(p => !p.b.cliffhanger)];
    const xs = d.breaks.map(b => b.end);
    xmin = Math.min(...xs); xmax = Math.max(...xs);
    if (!isFinite(xmin)) { const now = Date.now() / 1000; xmin = now - 8 * 3600; xmax = now; }
    if (xmax - xmin < 3600) { xmin -= 1800; xmax += 1800; }
    xLabel = clock;
    $("#chart-sub").textContent = "per break";
  } else {
    const ts = s => new Date(s + "T12:00:00").getTime() / 1000;
    series = [
      d.per_day.filter(p => p.with_cliffhanger != null).map(p => ({x: ts(p.date), y: p.with_cliffhanger / 60, p})),
      d.per_day.filter(p => p.without_cliffhanger != null).map(p => ({x: ts(p.date), y: p.without_cliffhanger / 60, p})),
    ];
    xmin = ts(d.per_day[0].date); xmax = ts(d.per_day[d.per_day.length - 1].date);
    xLabel = day;
    $("#chart-sub").textContent = "daily median";
  }
  const all = series.flat();
  const ymax = Math.max(5, Math.ceil(Math.max(0, ...all.map(p => p.y)) / 5) * 5);
  const X = x => L + (W - L - R) * (xmax === xmin ? 0.5 : (x - xmin) / (xmax - xmin));
  const Y = y => T + (H - T - B) * (1 - y / ymax);
  const g = el("g", {class: "axis"}); svg.appendChild(g);
  for (let i = 0; i <= 4; i++) {
    const v = ymax * i / 4, y = Y(v);
    g.appendChild(el("line", {x1: L, x2: W - R, y1: y, y2: y, stroke: "var(--grid)"}));
    const t = el("text", {x: L - 8, y: y + 4, "text-anchor": "end"}); t.textContent = v === 0 ? "0" : v + "m"; g.appendChild(t);
  }
  const ticks = d.days === 1 ? 6 : Math.min(d.per_day.length, 8);
  for (let i = 0; i < ticks; i++) {
    const x = xmin + (xmax - xmin) * i / Math.max(1, ticks - 1);
    const t = el("text", {x: X(x), y: H - 6, "text-anchor": "middle"}); t.textContent = xLabel(x); g.appendChild(t);
  }
  const defs = el("defs"); svg.appendChild(defs);
  [["g1", "var(--s1)"], ["g2", "var(--s2)"]].forEach(([id, c]) => {
    const lg = el("linearGradient", {id, x1: 0, y1: 0, x2: 0, y2: 1});
    const a = el("stop", {offset: "0%"}); a.style.stopColor = c; a.style.stopOpacity = 0.14;
    const b = el("stop", {offset: "100%"}); b.style.stopColor = c; b.style.stopOpacity = 0;
    lg.append(a, b); defs.appendChild(lg);
  });
  const colors = ["var(--s1)", "var(--s2)"], fills = ["url(#g1)", "url(#g2)"];
  series.forEach((pts, si) => {
    pts.sort((a, b) => a.x - b.x);
    const xy = pts.map(p => [X(p.x), Y(p.y)]);
    if (xy.length > 1) {
      const line = monotonePath(xy);
      svg.appendChild(el("path", {d: `${line} L${xy[xy.length - 1][0]},${Y(0)} L${xy[0][0]},${Y(0)} Z`, fill: fills[si], class: "area"}));
      svg.appendChild(el("path", {d: line, fill: "none", stroke: colors[si], "stroke-width": 2, class: "line", pathLength: 1}));
    }
    pts.forEach((p, i) => {
      const [x, y] = xy[i];
      const dot = el("circle", {cx: x, cy: y, r: 4.5, fill: colors[si], stroke: "var(--card)", "stroke-width": 2, class: "pt"});
      dot.style.setProperty("--i", i);
      svg.appendChild(dot);
      const hit = el("circle", {cx: x, cy: y, r: 12, fill: "transparent"});
      hit.addEventListener("mouseenter", () => dot.classList.add("hot"));
      hit.addEventListener("mouseleave", () => dot.classList.remove("hot"));
      hover(hit, p.b
        ? `${clock(p.b.start)}, ${dur(p.b.seconds)} away<br>Refocus <b>${dur(p.b.settle_s)}</b> · ${p.b.switches} switches` +
          (p.b.distraction_s ? `<br>Distracted ${dur(p.b.distraction_s)}` : "") +
          (p.b.cliffhanger ? `<br>“${esc(p.b.cliffhanger.note)}”` : "")
        : `${p.p.date}: ${dur(p.y * 60)}`);
      svg.appendChild(hit);
    });
  });
  if (!all.length) {
    const t = el("text", {x: W / 2, y: H / 2, "text-anchor": "middle", fill: "var(--ink-3)", "font-size": 13});
    t.textContent = "No data yet.";
    svg.appendChild(t);
  }
  const s = d.summary, hv = v => v == null ? "<i>no data</i>" : `<b>${dur(v)}</b>`;
  $("#refocus-hero").innerHTML = `${hv(s.with_cliffhanger.median_settle_s)}<span class="sub">with cliffhanger</span>` +
    `<span style="width:22px"></span>${hv(s.without_cliffhanger.median_settle_s)}<span class="sub">without</span>`;
}

function drawBigs(d) {
  const t = d.totals;
  $("#bigs").innerHTML = [
    [dur(t.median_settle_s), "to refocus"],
    [t.median_switches ?? "–", "switches after"],
    [t.back_on_task_pct == null ? "–" : Math.round(t.back_on_task_pct) + "%", "same task"],
    [dur(t.median_distraction_s), "distracted first"],
  ].map(([v, l]) => `<div class="big"><b>${v}</b><span>${l}</span></div>`).join("");
  $("#other").innerHTML = [
    [dur(t.active_s), "active"],
    [dur(t.longest_block_s), "longest stretch"],
    [t.cliffhangers, "cliffhangers"],
  ].map(([v, l]) => `<div class="big"><b>${v}</b><span>${l}</span></div>`).join("");
}

/* ================= BREAKS ================= */
function drawBreaks(d) {
  if (!d.breaks.length) { $("#breaks-table").innerHTML = '<div class="empty">No breaks yet.</div>'; return; }
  const tag = b => b.on_task == null ? '<span class="tag na">–</span>' : b.on_task ? '<span class="tag yes">Yes</span>' : '<span class="tag no">No</span>';
  $("#breaks-table").innerHTML = `<table><thead><tr><th>Left</th><th>Away</th><th>Task</th><th>Cliffhanger</th>
    <th>Refocus</th><th>Switches</th><th>Distracted</th><th>Same task?</th></tr></thead><tbody>` +
    d.breaks.slice().reverse().map(b => `<tr>
      <td class="num">${d.days > 1 ? day(b.start) + " " : ""}${clock(b.start)}${b.confirmed ? ' <span class="muted" title="Confirmed">✓</span>' : ""}</td>
      <td class="num">${dur(b.seconds)}</td>
      <td>${esc(b.app || "–")}${b.site ? ` <span class="muted">${esc(b.site)}</span>` : ""}</td>
      <td>${b.cliffhanger ? `<span class="note">“${esc(b.cliffhanger.note)}”</span>` : '<span class="muted">–</span>'}</td>
      <td class="num">${b.settle_s == null ? '<span class="muted">never</span>' : dur(b.settle_s)}</td>
      <td class="num">${b.switches}</td>
      <td class="num">${b.distraction_s ? dur(b.distraction_s) : '<span class="muted">–</span>'}</td>
      <td>${tag(b)}</td></tr>`).join("") + "</tbody></table>";
}

/* ================= HABITS ================= */
const KIND = {site: "on", app: "in", title: "with a window titled"};
function ruleText(h) {
  const when = h.start_hour != null && h.end_hour != null ? `, between ${hm(h.start_hour * 60)} and ${hm(h.end_hour * 60)}` : "";
  return `${h.min_minutes} min a day ${KIND[h.match_kind]} ${esc(h.match_value)}${when}`;
}
function drawHabits(list) {
  const box = $("#habit-list");
  if (!list.length) {
    box.innerHTML = `<section><div class="empty">No habits yet.<br><br><button class="btn" id="first-habit">New habit</button></div></section>`;
    $("#first-habit").onclick = openHabit;
    return;
  }
  box.innerHTML = list.map(h => {
    const s = h.stats, last = h.checkins[h.checkins.length - 1];
    const cells = h.days.map((d, di) => `<span style="--i:${di}" class="${!d.tracked ? "off" : d.done ? "done" : d.minutes > 0 ? "part" : ""}"
      title="${esc(d.date)}: ${d.tracked ? d.minutes + " min" : "before this habit"}"></span>`).join("");
    return `<div class="habit">
      <div><h3>${esc(h.name)}</h3><div class="rule">${ruleText(h)}</div></div>
      <div><button class="btn ghost small" data-archive="${h.id}">Archive</button></div>
      <div class="days" aria-label="Last 28 days">${cells}</div>
      <div class="stats">
        <div><b>${s.days_done} / ${s.days_tracked}</b>days done</div>
        <div><b>${pct(s.consistency)}</b>consistency</div>
        <div><b>${s.usual_start_min == null ? "–" : hm(s.usual_start_min)}</b>usual start${s.timing_spread_min != null ? ` ± ${s.timing_spread_min}m` : ""}</div>
        <div><b>${s.current_run}</b>streak</div>
        <div><b>${last ? last.score + " / 7" : "–"}</b>automaticity</div>
      </div></div>`;
  }).join("");
  $$("[data-archive]").forEach(b => b.onclick = async () => {
    if (!confirm("Archive habit?")) return;
    await api("/api/habits/archive", {id: +b.dataset.archive}); refresh();
  });
}

async function openHabit() {
  $("#habit-form").reset(); $("#h-min").value = 20; $("#habit-error").textContent = "";
  const hours = ['<option value="">Any</option>'].concat([...Array(25).keys()].map(h => `<option value="${h}">${hm(h * 60)}</option>`));
  $("#h-start").innerHTML = hours.join(""); $("#h-end").innerHTML = hours.join("");
  try {
    const used = await api("/api/labels");
    $("#h-values").dataset.all = JSON.stringify(used);
  } catch (e) {}
  updateHabitKind();
  $("#habit-dialog").showModal();
}
function updateHabitKind() {
  const k = $("#h-kind").value;
  $("#h-value-label").textContent = {site: "Website", app: "App", title: "Words"}[k];
  $("#h-value").placeholder = {site: "canvas.ncssm.edu", app: "Anki", title: "calculus"}[k];
  const all = JSON.parse($("#h-values").dataset.all || "[]");
  $("#h-values").innerHTML = all.filter(x => x.kind === k).map(x => `<option value="${esc(x.value)}">`).join("");
}
$("#h-kind").onchange = updateHabitKind;
$("#habit-cancel").onclick = () => $("#habit-dialog").close();
$("#habit-form").onsubmit = async e => {
  e.preventDefault();
  const err = $("#habit-error");
  const name = $("#h-name").value.trim(), value = $("#h-value").value.trim(), min = +$("#h-min").value;
  const sh = $("#h-start").value, eh = $("#h-end").value;
  if (!name) { err.textContent = "Name needed."; return; }
  if (!value) { err.textContent = "Add a target."; return; }
  if (!(min >= 1)) { err.textContent = "At least 1 minute."; return; }
  if ((sh === "") !== (eh === "")) { err.textContent = "Pick both times."; return; }
  try {
    Cliff.refresh();
    await api("/api/habits", {name, match_kind: $("#h-kind").value, match_value: value, min_minutes: min,
                              start_hour: sh, end_hour: eh});
    $("#habit-dialog").close(); refresh();
  } catch (x) { err.textContent = x.message; }
};
$$("#habit-form input, #habit-form select").forEach(n => n.addEventListener("input", () => $("#habit-error").textContent = ""));

/* ================= LABELS ================= */
function drawLabels(list) {
  if (!list.length) { $("#labels-table").innerHTML = '<div class="empty">Nothing yet.</div>'; return; }
  $("#labels-table").innerHTML = `<table><thead><tr><th>App / site</th><th>14 days</th><th>Label</th></tr></thead><tbody>` +
    list.map((x, i) => `<tr><td>${esc(x.value)} <span class="muted">${x.kind === "site" ? "site" : "app"}</span>
      ${!x.label && x.suggest ? `<div class="suggest">Usually distracting</div>` : ""}</td>
      <td class="num">${dur(x.seconds)}</td>
      <td><div class="seg lab-seg" data-i="${i}">${["work", "distraction", "neutral"].map(l =>
        `<button class="${l}${x.label === l ? " on" : ""}" data-l="${l}">${l[0].toUpperCase() + l.slice(1)}</button>`).join("")}</div></td></tr>`).join("") +
    "</tbody></table>";
  $$(".lab-seg").forEach(seg => seg.querySelectorAll("button").forEach(b => b.onclick = async () => {
    const x = list[+seg.dataset.i];
    await api("/api/labels", {kind: x.kind, value: x.value, label: b.dataset.l});
    x.label = b.dataset.l;
    seg.querySelectorAll("button").forEach(o => o.classList.toggle("on", o === b));
  }));
}

/* ================= PLACES ================= */
function drawPlaces(places, compare) {
  $("#places-compare").innerHTML = compare.length ? compare.map(p => `<div class="pcard"><h3>${esc(p.place)}</h3><dl>
      <dt>Days</dt><dd>${p.days}</dd>
      <dt>Active / day</dt><dd>${dur(p.active_per_day_s)}</dd>
      <dt>Breaks</dt><dd>${p.breaks_n}</dd>
      <dt>Refocus</dt><dd>${dur(p.median_settle_s)}</dd>
      <dt>Switches</dt><dd>${p.median_switches ?? "–"}</dd>
      <dt>Habits done</dt><dd>${pct(p.habit_rate)}</dd></dl></div>`).join("")
    : '<div class="empty">Not enough data.</div>';
  $("#places-table").innerHTML = `<table><thead><tr><th>Name</th><th>Code</th><th>Time</th><th>Last seen</th><th></th></tr></thead><tbody>` +
    places.map(p => `<tr><td>${p.label ? esc(p.label) : '<span class="muted">unnamed</span>'}</td><td class="num muted">${esc(p.net_id)}</td>
      <td class="num">${dur(p.n * 5)}</td><td class="num">${day(p.last_seen)}, ${clock(p.last_seen)}</td>
      <td><button class="btn ghost small" data-net="${esc(p.net_id)}">Rename</button></td></tr>`).join("") + "</tbody></table>";
  $$("[data-net]").forEach(b => b.onclick = async () => {
    const label = prompt("Place name:");
    if (!label || !label.trim()) return;
    await api("/api/places", {net_id: b.dataset.net, label: label.trim()}); refresh();
  });
}

/* ================= WEEKLY RECAP ================= */
const SRBAI = ["is something I do automatically.", "is something I do without having to consciously remember.",
               "is something I do without thinking.", "is something I start doing before I realize I'm doing it."];
function change(now, before, lowerIsBetter, fmt) {
  if (now == null || before == null || before === 0) return "";
  const better = lowerIsBetter ? now < before : now > before;
  const same = Math.abs(now - before) < 1e-9;
  return same ? "" : `<em class="${better ? "up" : "down"}">${now > before ? "▲" : "▼"} ${fmt(Math.abs(now - before))}</em>`;
}
function drawRecap(r, habits) {
  const a = r.this_week.totals, b = r.last_week.totals;
  $("#recap-dates").textContent = "vs. last week";
  const cs = r.this_week.summary.with_cliffhanger.median_settle_s, us = r.this_week.summary.without_cliffhanger.median_settle_s;
  $("#recap-bigs").innerHTML = [
    [dur(a.median_settle_s) + change(a.median_settle_s, b.median_settle_s, true, dur), "to refocus"],
    [(a.median_switches ?? "–") + change(a.median_switches, b.median_switches, true, x => x), "switches after"],
    [(a.back_on_task_pct == null ? "–" : Math.round(a.back_on_task_pct) + "%") + change(a.back_on_task_pct, b.back_on_task_pct, false, x => Math.round(x) + " pts"), "same task"],
    [cs == null ? '<span class="muted" style="font-size:20px">no data</span>' : dur(cs), "with cliffhanger"],
    [us == null ? '<span class="muted" style="font-size:20px">no data</span>' : dur(us), "without"],
    [a.cliffhangers + change(a.cliffhangers, b.cliffhangers, false, x => x), "cliffhangers"],
  ].map(([v, l]) => `<div class="big"><b>${v}</b><span>${l}</span></div>`).join("");
  $("#recap-best").innerHTML = r.best_habit
    ? `<div class="big"><b>${esc(r.best_habit.name)}</b><span>${r.best_habit.stats.days_done} of ${r.best_habit.stats.days_tracked} days</span></div>`
    : '<div class="sub">No habits yet.</div>';
  $("#recap-distract").innerHTML = r.top_distractions.length
    ? r.top_distractions.map(([n, s]) => `<div class="q" style="grid-template-columns:1fr auto"><span>${esc(n)}</span><span class="num">${dur(s)}</span></div>`).join("")
    : '<div class="sub">None labelled. <a href="#labels" data-go2="labels">Label apps</a></div>';
  const go = $("[data-go2]"); if (go) go.onclick = e => { e.preventDefault(); history.replaceState(null, "", "#labels"); show("labels"); };

  const due = r.checkins_due;
  if (!habits.length) { $("#checkins").innerHTML = '<div class="sub">No habits yet.</div>'; return; }
  if (!due.length) { $("#checkins").innerHTML = '<div class="sub">Done this week.</div>'; return; }
  $("#checkins").innerHTML = due.map(h => `<form class="checkin" data-h="${h.id}"><h3>${esc(h.name)}</h3>` +
    SRBAI.map((q, qi) => `<div class="q"><span>${esc(h.name)} ${q}</span><span class="scale"><small>Disagree</small>` +
      [1, 2, 3, 4, 5, 6, 7].map(v => `<input type="radio" name="q${qi}" id="c${h.id}-${qi}-${v}" value="${v}"><label for="c${h.id}-${qi}-${v}">${v}</label>`).join("") +
      `<small>Agree</small></span></div>`).join("") +
    `<div class="error"></div><div class="row" style="display:flex;justify-content:flex-end"><button class="btn">Save</button></div></form>`).join("");
  $$(".checkin").forEach(f => {
    f.addEventListener("change", () => f.querySelector(".error").textContent = "");
    f.onsubmit = async e => {
      e.preventDefault();
      const answers = [0, 1, 2, 3].map(i => (f.querySelector(`input[name=q${i}]:checked`) || {}).value);
      if (answers.some(a => !a)) { f.querySelector(".error").textContent = "Answer all four."; return; }
      try { await api("/api/checkin", {habit_id: +f.dataset.h, answers: answers.map(Number)}); refresh(); }
      catch (x) { f.querySelector(".error").textContent = x.message; }
    };
  });
}

/* ================= SETTINGS ================= */
function themePref() { try { return localStorage.getItem("ch-theme") || "system"; } catch (e) { return "system"; } }
function applyTheme(pref) {
  try { localStorage.setItem("ch-theme", pref); } catch (e) {}
  const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $$("#theme-seg button").forEach(b => b.classList.toggle("on", b.dataset.theme === pref));
  if (VIEW === "overview" && OVERVIEW) drawOverview(OVERVIEW);
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => themePref() === "system" && applyTheme("system"));
$$("#theme-seg button").forEach(b => b.onclick = () => applyTheme(b.dataset.theme));

function drawSettings() {
  $$("#theme-seg button").forEach(b => b.classList.toggle("on", b.dataset.theme === themePref()));
  $$("#cliff-seg button").forEach(b => b.classList.toggle("on", (b.dataset.cliff === "on") === Cliff.enabled()));
  $("#tracking-text").textContent = ME.tracking ? "Tracking you" : "Tracking someone else";
  $("#track-me").classList.toggle("hidden", !!ME.tracking);
}
$("#track-me").onclick = async () => {
  const pw = prompt("Password:");
  if (!pw) return;
  try { await api("/api/auth/signin", {email: ME.email, password: pw}); ME.tracking = true; drawSettings(); status(); }
  catch (x) { alert(x.message); }
};
$$("#cliff-seg button").forEach(b => b.onclick = () => {
  Cliff.setEnabled(b.dataset.cliff === "on"); drawSettings();
  if (b.dataset.cliff === "on") Cliff.say("settings", ME && ME.name);
});
$("#signout").onclick = async () => { await api("/api/auth/signout", {}); ME = null; showAuth(); };

let DELETE_WHAT = null;
$$("[data-delete]").forEach(b => b.onclick = () => {
  DELETE_WHAT = b.dataset.delete;
  $("#del-title").textContent = DELETE_WHAT === "account" ? "Delete account?" : "Delete all data?";
  $("#del-text").textContent = "Can't be undone.";
  $("#del-email").value = ""; $("#del-error").textContent = "";
  $("#delete-dialog").showModal();
});
$("#del-cancel").onclick = () => $("#delete-dialog").close();
$("#del-email").oninput = () => $("#del-error").textContent = "";
$("#del-go").onclick = async () => {
  if (!$("#del-email").value.trim()) { $("#del-error").textContent = "Email needed."; return; }
  try {
    await api("/api/delete", {what: DELETE_WHAT, confirm: $("#del-email").value});
    $("#delete-dialog").close();
    if (DELETE_WHAT === "account") { ME = null; showAuth(); } else refresh();
  } catch (x) { $("#del-error").textContent = x.message; }
};

/* ================= CLIFFHANGER DIALOG ================= */
function openCliff() { $("#cliff-note").value = ""; $("#cliff-error").textContent = ""; $("#cliff").showModal(); }
$("#cliff-cancel").onclick = () => $("#cliff").close();
$("#cliff-note").oninput = () => $("#cliff-error").textContent = "";
$("#cliff-save").onclick = async () => {
  const note = $("#cliff-note").value.trim();
  if (!note) { $("#cliff-error").textContent = "Write a step."; return; }
  try { await api("/api/cliffhanger", {note}); $("#cliff").close(); } catch (x) { $("#cliff-error").textContent = x.message; }
};

/* ================= GO ================= */
window.addEventListener("resize", () => VIEW === "overview" && OVERVIEW && drawChart(OVERVIEW));
setInterval(() => ME && ["overview", "breaks"].includes(VIEW) && refresh(), 60000);
start().then(() => { if (!ME) showAuth(); });
