/* HangTime dashboard: sign-in, welcome tour, Home, Overview, Habits, Breaks, Label apps, Places,
   Weekly recap, Settings. Plain JavaScript, no libraries, so it works offline and Pranav can read every line. */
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
function ago(t) {
  const s = Date.now() / 1000 - t;
  if (s < 90) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  return dur(s) + " ago";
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
window.chAgo = ago;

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
      if (!$("#f-age").checked) { err.textContent = "HangTime is for ages 13 and up."; return; }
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
let ME = null, PREFS = {}, DAYS = 1, VIEW = "overview", OVERVIEW = null, LEFTOFF = null;

// Title, one-line explanation, and Cliff's longer explanation for every page.
const PAGES = {
  home:     {title: "HangTime", nav: "Home",
             lede: "What HangTime does, and what it has learned so far.",
             help: "This is home base. Click the HangTime name in the top left any time to come back here."},
  overview: {title: "Overview", lede: "How your breaks went, and one thing to try next.",
             help: "Start here each day. The top shows one or two things to try. The chart shows how long each break took you to get back into work: shorter bars are better."},
  habits:   {title: "Habits", lede: "Pick something to do more of, or less of. HangTime checks it off from what's on your screen.",
             help: "A habit is a daily goal HangTime can see, like 20 minutes on Canvas, or less than 30 minutes of YouTube. Each square is one day. Under each habit is one suggestion for changing it."},
  breaks:   {title: "Breaks", lede: "Every time you stepped away for 2 minutes or more, and how coming back went.",
             help: "One row per break. 'Refocus' is the time from coming back until you stayed on one task for 3 minutes. 'First opened' is the first thing you clicked into when you came back."},
  labels:   {title: "Label apps", lede: "Tell HangTime which apps and sites are work and which pull you away.",
             help: "Labels let HangTime spot distractions after breaks, find your top distractions each week, and suggest limits. Start with the top few: they cover most of your time."},
  places:   {title: "Places", lede: "Compare how you work in different places, like home and the dorm.",
             help: "HangTime knows which Wi-Fi network you're on only as a scrambled code. Name your places, then compare focus, breaks, and habits between them."},
  recap:    {title: "Weekly recap", lede: "Your week next to the week before, and a short check-in on your habits.",
             help: "Green arrows mean better than last week. The check-in takes a minute per habit and tracks how automatic it feels."},
  settings: {title: "Settings", lede: "How HangTime looks, what it records, and when it reminds you.",
             help: "Every change saves as soon as you make it."},
};

window.chPages = PAGES;

async function start() {
  try { ME = await api("/api/me"); } catch (e) { return; }
  try { PREFS = await api("/api/prefs"); } catch (e) { PREFS = {}; }
  $("#auth").classList.add("hidden");
  $("#app").classList.remove("hidden");
  $("#me-initial").textContent = (ME.name || "?").trim()[0].toUpperCase();
  $("#me-name").textContent = ME.name;
  if (!$("#cliff-mascot .cliff-art svg")) await Cliff.mount().catch(() => {});
  Cliff.setMode(PREFS.cliff_mode || "normal");
  show((location.hash || "#overview").slice(1));
  if (!PREFS.onboarded) Tour.open();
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
  root.querySelectorAll(".big b, .habit .stats b, .compare b").forEach(el => {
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

function go(view) { history.replaceState(null, "", "#" + view); show(view); }
function show(view) {
  if (!PAGES[view]) view = "overview";
  animateEntrance();
  VIEW = view;
  $$(".nav a, .brand").forEach(a => a.classList.toggle("on", a.dataset.view === view));
  $$(".view").forEach(v => v.classList.toggle("on", v.id === "v-" + view));
  $("#title").textContent = PAGES[view].title;
  $("#lede").textContent = PAGES[view].lede;
  $("#range").classList.toggle("hidden", !["overview", "breaks"].includes(view));
  const btn = $("#cliff-btn");
  if (view === "habits") { btn.textContent = "New habit"; btn.onclick = () => openHabit(); }
  else { btn.textContent = "Leave a cliffhanger"; btn.onclick = openCliff; }
  btn.classList.toggle("hidden", ["settings", "places"].includes(view));
  refresh();
  Cliff.say(view, ME && ME.name);
}
$$(".nav a, .brand").forEach(a => a.onclick = e => { e.preventDefault(); go(a.dataset.view); });
$$("#range button").forEach(b => b.onclick = () => {
  $$("#range button").forEach(x => x.classList.toggle("on", x === b));
  DAYS = +b.dataset.days; animateEntrance(); refresh();
});

// Buttons anywhere can carry data-act: one place that knows what each action does.
function act(a, extra = {}) {
  if (a === "cliff") openCliff();
  else if (a === "tour") Tour.open();
  else if (a === "labels") go("labels");
  else if (a === "habit") openHabit();
  else if (a === "habit-less") openHabit(null, {direction: "less", kind: extra.kind, value: extra.value, name: `Less ${extra.value}`, min: 30});
  else if (a === "cliff-done") finishLeftoff();
  else if (PAGES[a]) go(a);
}
window.chAct = act;
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  e.preventDefault();
  act(b.dataset.act, {kind: b.dataset.kind, value: b.dataset.value});
});

async function refresh() {
  status(); leftoff(); badge();
  try {
    if (VIEW === "overview" || VIEW === "breaks") {
      OVERVIEW = await api("/api/overview?days=" + DAYS);
      if (VIEW === "overview") { drawOverview(OVERVIEW); drawInsights($("#insights"), await api("/api/insights?days=" + Math.max(DAYS, 7)), 3); }
      else drawBreaks(OVERVIEW);
    } else if (VIEW === "home") drawHome(await api("/api/home"));
    else if (VIEW === "habits") drawHabits(await api("/api/habits"));
    else if (VIEW === "labels") drawLabels(await api("/api/labels"));
    else if (VIEW === "places") drawPlaces(await api("/api/places"), await api("/api/places/compare"));
    else if (VIEW === "recap") drawRecap(await api("/api/recap"), await api("/api/habits?days=7"), await api("/api/insights?days=7"));
    else if (VIEW === "settings") drawSettings(await api("/api/settings"));
    countUp($("#v-" + VIEW));
  } catch (e) { if (e.message !== "signed out") console.error(e); }
}

let SETTINGS = null;
async function status() {
  try {
    const st = await api("/api/status");
    SETTINGS = SETTINGS || await api("/api/settings");
    const live = st.last_ts && Date.now() / 1000 - st.last_ts < 60;
    const paused = SETTINGS.PAUSED_UNTIL > Date.now() / 1000;
    ME.tracking = st.tracking;
    $("#me-status").innerHTML = !st.tracking ? "Not recording you"
      : paused ? `<span class="dot" style="background:var(--s5)"></span>Paused until ${clock(SETTINGS.PAUSED_UNTIL)}`
      : `<span class="dot" style="background:${live ? "var(--s1)" : "var(--none)"}"></span>${live ? "Recording" : "Not recording"}`;
  } catch (e) {}
}

async function badge() {
  try {
    const list = await api("/api/labels");
    const n = list.filter(x => !x.label).length;
    const b = $("#label-badge");
    b.textContent = n; b.classList.toggle("hidden", !n);
    b.title = `${n} apps and sites not labelled yet`;
  } catch (e) {}
}

/* ---------- Where you left off ---------- */
async function leftoff() {
  try { LEFTOFF = await api("/api/cliffhanger/current"); } catch (e) { LEFTOFF = null; }
  const box = $("#leftoff");
  const hidden = LEFTOFF && sessionStorage.getItem("ch-hide-" + LEFTOFF.id);
  box.classList.toggle("hidden", !LEFTOFF || !!hidden);
  if (!LEFTOFF) return;
  $("#leftoff-note").textContent = LEFTOFF.note;
  const where = LEFTOFF.site || LEFTOFF.app;
  $("#leftoff-where").textContent = (where ? `In ${where}, ` : "") + ago(LEFTOFF.ts);
}
async function finishLeftoff() {
  if (!LEFTOFF) return;
  await api("/api/cliffhanger/done", {id: LEFTOFF.id});
  Cliff.refresh(); Cliff.close();
  leftoff();
}
$("#leftoff-done").onclick = finishLeftoff;
$("#leftoff-hide").onclick = () => { if (LEFTOFF) sessionStorage.setItem("ch-hide-" + LEFTOFF.id, "1"); $("#leftoff").classList.add("hidden"); };

/* ================= INSIGHTS ================= */
function drawInsights(box, list, max) {
  box.innerHTML = list.slice(0, max).map(i => `<div class="insight ${i.tone}">
      <div class="i-mark" aria-hidden="true">${i.tone === "good" ? "&#10003;" : "&rarr;"}</div>
      <h3>${esc(i.title)}</h3><p>${esc(i.body)}</p>
      ${i.action ? `<button class="btn small${i.tone === "good" ? " ghost" : ""}" data-act="${esc(i.action.do)}"
        data-kind="${esc(i.action.kind || "")}" data-value="${esc(i.action.value || "")}">${esc(i.action.label)}</button>` : ""}
    </div>`).join("");
}

/* ================= HOME ================= */
function drawHome(h) {
  $("#home-since").textContent = h.first_ts ? `Recording since ${day(h.first_ts)}` : "Nothing recorded yet";
  const stat = (v, l, why) => `<div class="big"><b>${v}</b><span>${l}</span>${why ? `<small>${why}</small>` : ""}</div>`;
  $("#home-stats").innerHTML = [
    stat(h.days, h.days === 1 ? "day recorded" : "days recorded"),
    stat(dur(h.active_s), "active time", "Time at the keyboard, not counting breaks."),
    stat(h.breaks, "breaks measured", h.breaks_span_days > 1 ? `In the last ${h.breaks_span_days} days.` : "Today."),
    stat(dur(h.median_settle_s), "typical refocus", "Lower is better."),
    stat(h.cliffhangers, "cliffhangers left", h.cliffhangers ? `${h.cliffhangers_done} marked done.` : "Leave one before a break."),
    stat(h.habits, "habits", h.habits ? "" : "Add one on the Habits page."),
    stat(h.labelled, "apps labelled", h.labelled ? "" : "Label a few so HangTime can spot distractions."),
  ].join("");
  $("#home-pages").innerHTML = ["overview", "habits", "breaks", "labels", "places", "recap", "settings"].map(k => {
    const icon = $(`.nav a[data-view="${k}"] svg`).outerHTML;
    return `<a class="page-card" href="#${k}" data-act="${k}">${icon}<b>${PAGES[k].title}</b><span>${PAGES[k].lede}</span></a>`;
  }).join("");
}

/* ================= OVERVIEW ================= */
function drawOverview(d) {
  drawOutcomes(d); drawDonut(d); drawLabelBar(d); drawChart(d); drawBigs(d);
}

function drawOutcomes(d) {
  const o = d.outcomes, total = o.back_on_task + o.something_else + o.never_settled;
  const rows = [
    ["Back to the same task", o.back_on_task, "var(--s1)", d.outcome_settle.back_on_task],
    ["Switched to something else", o.something_else, "var(--s2)", d.outcome_settle.something_else],
    ["Never settled in 15 min", o.never_settled, "var(--none)", null],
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
  $("#outcome-rows").innerHTML = (total ? `<span></span><span class="muted">Outcome</span><span class="n muted">Breaks</span><span class="t">Typical refocus</span>` : "") +
    rows.map(([label, n, c, t]) =>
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
  const parts = [["work", "Work", "var(--s1)"], ["distraction", "Distraction", "var(--s3)"],
                 ["neutral", "Neutral", "var(--s2)"], ["unlabelled", "Not labelled", "var(--none)"]];
  if (!total) { $("#labelbar").innerHTML = ""; return; }
  const unl = b.unlabelled || 0;
  $("#labelbar").innerHTML = `<h3 class="mini">Work vs. distraction</h3><div class="segbar">${parts.filter(([k]) => b[k]).map(([k, n, c]) =>
      `<span style="flex:${b[k]};background:${c}" title="${n}: ${dur(b[k])}"></span>`).join("")}</div>
    <div class="labelkey">${parts.filter(([k]) => b[k]).map(([k, n, c]) =>
      `<span><span class="dot" style="background:${c}"></span>${n} ${dur(b[k])}</span>`).join("")}</div>
    ${unl / total > 0.2 ? `<div class="nudge-row"><span>${pct(unl / total)} of your time isn't labelled yet, so HangTime can't tell work from distraction.</span>
      <button class="btn small" data-act="labels">Label apps</button></div>` : ""}`;
}

function drawChart(d) {
  const box = $("#chart"); box.innerHTML = "";
  const W = box.clientWidth || 900, H = 260, L = 44, R = 96, T = 14, B = 28;
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Minutes to refocus after each break"});
  box.appendChild(svg);
  const s = d.summary, typical = d.totals.median_settle_s;
  const cap = 15;                                  // never-settled breaks sit at the top as "15+"
  let pts, xmin, xmax, xLabel, perBreak = d.days === 1;
  if (perBreak) {
    pts = d.breaks.map(b => ({x: b.end, y: b.settle_s == null ? cap : b.settle_s / 60, never: b.settle_s == null, cliff: !!b.cliffhanger, b}));
    const xs = pts.map(p => p.x);
    xmin = Math.min(...xs); xmax = Math.max(...xs);
    if (!isFinite(xmin)) { const now = Date.now() / 1000; xmin = now - 8 * 3600; xmax = now; }
    const pad = Math.max(1200, (xmax - xmin) * 0.06); xmin -= pad; xmax += pad;
    xLabel = clock;
    $("#chart-explain").innerHTML = "Each bar is one break you took today. Its height is how long you needed, after coming back, " +
      "until you stayed on one task for 3 minutes. <b>Shorter is better.</b>";
  } else {
    const ts = x => new Date(x + "T12:00:00").getTime() / 1000;
    pts = [];
    d.per_day.forEach(p => {
      if (p.with_cliffhanger != null) pts.push({x: ts(p.date), y: p.with_cliffhanger / 60, cliff: true, p});
      if (p.without_cliffhanger != null) pts.push({x: ts(p.date), y: p.without_cliffhanger / 60, cliff: false, p});
    });
    xmin = ts(d.per_day[0].date) - 43200; xmax = ts(d.per_day[d.per_day.length - 1].date) + 43200;
    xLabel = day;
    $("#chart-explain").innerHTML = "Each dot is one day: your typical time to get back into work after a break that day, " +
      "split by whether you left a cliffhanger. <b>Lower is better.</b>";
  }
  const ymax = Math.max(5, Math.ceil(Math.max(0, ...pts.map(p => p.y)) / 5) * 5);
  const X = x => L + (W - L - R) * (xmax === xmin ? 0.5 : (x - xmin) / (xmax - xmin));
  const Y = y => T + (H - T - B) * (1 - y / ymax);
  const g = el("g", {class: "axis"}); svg.appendChild(g);
  for (let i = 0; i <= 3; i++) {
    const v = ymax * i / 3, y = Y(v);
    g.appendChild(el("line", {x1: L, x2: W - R, y1: y, y2: y, stroke: "var(--grid)"}));
    const t = el("text", {x: L - 8, y: y + 4, "text-anchor": "end"}); t.textContent = v === 0 ? "0" : Math.round(v) + " min"; g.appendChild(t);
  }
  const ticks = perBreak ? 5 : Math.min(d.per_day.length, 7);
  for (let i = 0; i < ticks; i++) {
    const x = perBreak ? xmin + (xmax - xmin) * (i + 0.5) / ticks
      : new Date(d.per_day[Math.round(i * (d.per_day.length - 1) / Math.max(1, ticks - 1))].date + "T12:00:00").getTime() / 1000;
    const t = el("text", {x: X(x), y: H - 6, "text-anchor": "middle"}); t.textContent = xLabel(x); g.appendChild(t);
  }
  // your typical time, as a dashed reference line labelled at the right
  if (typical != null) {
    const y = Y(Math.min(typical / 60, ymax));
    svg.appendChild(el("line", {x1: L, x2: W - R, y1: y, y2: y, stroke: "var(--ink-3)", "stroke-dasharray": "4 4", class: "ref"}));
    const t = el("text", {x: W - R + 8, y: y + 4, fill: "var(--ink-2)", "font-size": 11}); t.textContent = `typical ${dur(typical)}`;
    svg.appendChild(t);
  }
  const color = p => p.cliff ? "var(--s1)" : "var(--s2)";
  if (perBreak) {
    const bw = Math.max(6, Math.min(14, (W - L - R) / Math.max(pts.length, 1) * 0.5));
    pts.forEach((p, i) => {
      const x = X(p.x), y = Y(p.y), h = Y(0) - y;
      const bar = el("path", {d: `M${x - bw / 2} ${Y(0)} V${y + 4} Q${x - bw / 2} ${y} ${x - bw / 2 + 4} ${y} H${x + bw / 2 - 4} Q${x + bw / 2} ${y} ${x + bw / 2} ${y + 4} V${Y(0)} Z`,
        fill: p.never ? "none" : color(p), stroke: p.never ? "var(--ink-3)" : "none", "stroke-dasharray": p.never ? "3 3" : "", class: "bar"});
      bar.style.setProperty("--i", i);
      svg.appendChild(bar);
      if (p.never) { const t = el("text", {x, y: y - 6, "text-anchor": "middle", fill: "var(--ink-3)", "font-size": 10}); t.textContent = "15+"; svg.appendChild(t); }
      const hit = el("rect", {x: x - Math.max(bw, 16) / 2, y: T, width: Math.max(bw, 16), height: H - T - B, fill: "transparent"});
      hit.addEventListener("mouseenter", () => bar.classList.add("hot"));
      hit.addEventListener("mouseleave", () => bar.classList.remove("hot"));
      const b = p.b;
      hover(hit, `<b>Back at ${clock(b.end)}</b> after ${dur(b.seconds)} away<br>` +
        (p.never ? "Didn't settle within 15 min" : `Refocused in <b>${dur(b.settle_s)}</b>`) + ` · ${b.switches} switches` +
        (b.first_after ? `<br>First opened ${esc(b.first_after)}` : "") +
        (b.cliffhanger ? `<br>Cliffhanger: “${esc(b.cliffhanger.note)}”` : "<br>No cliffhanger"));
      svg.appendChild(hit);
    });
  } else {
    [true, false].forEach(cl => {
      const ser = pts.filter(p => p.cliff === cl).sort((a, b) => a.x - b.x);
      if (ser.length > 1) svg.appendChild(el("path", {d: "M" + ser.map(p => `${X(p.x)},${Y(p.y)}`).join(" L"), fill: "none",
        stroke: cl ? "var(--s1)" : "var(--s2)", "stroke-width": 2, class: "line", pathLength: 1}));
      ser.forEach((p, i) => {
        const dot = el("circle", {cx: X(p.x), cy: Y(p.y), r: 4.5, fill: color(p), stroke: "var(--card)", "stroke-width": 2, class: "pt"});
        dot.style.setProperty("--i", i); svg.appendChild(dot);
        const hit = el("circle", {cx: X(p.x), cy: Y(p.y), r: 12, fill: "transparent"});
        hit.addEventListener("mouseenter", () => dot.classList.add("hot"));
        hit.addEventListener("mouseleave", () => dot.classList.remove("hot"));
        hover(hit, `${day(p.x)}: typical ${dur(p.y * 60)}<br>${cl ? "With" : "Without"} a cliffhanger`);
        svg.appendChild(hit);
      });
    });
  }
  if (!pts.length) {
    const t = el("text", {x: (W - R + L) / 2, y: H / 2, "text-anchor": "middle", fill: "var(--ink-3)", "font-size": 13});
    t.textContent = perBreak ? "No breaks yet today. Step away for 2 minutes and one shows up here." : "No breaks in this range yet.";
    svg.appendChild(t);
  }
  const a = s.with_cliffhanger, b = s.without_cliffhanger;
  const stat = (v, n, label, c) => `<div><span class="dot" style="background:${c}"></span>` +
    (v == null ? `<i>No breaks yet</i>` : `<b>${dur(v)}</b>`) +
    `<span>${label}<br><small>${n} break${n === 1 ? "" : "s"}</small></span></div>`;
  $("#refocus-hero").innerHTML = stat(a.median_settle_s, a.breaks, "typical with a cliffhanger", "var(--s1)") +
    stat(b.median_settle_s, b.breaks, "typical without one", "var(--s2)") +
    (a.median_settle_s == null ? `<button class="btn small" data-act="cliff">Try one before your next break</button>` : "");
  const never = pts.some(p => p.never);
  $("#chart-key").innerHTML = `<span class="chip"><span class="dot" style="background:var(--s1)"></span>With a cliffhanger</span>` +
    `<span class="chip"><span class="dot" style="background:var(--s2)"></span>Without</span>` +
    (never ? `<span class="chip"><span class="dot hollow"></span>Never settled (15+ min)</span>` : "") +
    (typical != null ? `<span class="chip"><span class="dash"></span>Your typical time</span>` : "");
}

function drawBigs(d) {
  const t = d.totals;
  const big = (v, l, why) => `<div class="big"><b>${v}</b><span>${l}</span><small>${why}</small></div>`;
  $("#bigs").innerHTML = [
    big(dur(t.median_settle_s), "typical time to refocus", "From sitting back down to staying on one task for 3 minutes."),
    big(t.median_switches ?? "–", "switches in the first 5 min", "App or tab changes right after a break. Fewer means you knew where to go."),
    big(t.back_on_task_pct == null ? "–" : Math.round(t.back_on_task_pct) + "%", "back to the same task", "How often you picked up what you'd left."),
    (d.by_label || {}).distraction || t.median_distraction_s
      ? big(dur(t.median_distraction_s), "on distractions first", "Time on apps you labelled 'distraction' before settling.")
      : big("–", "on distractions first", "Label your distracting apps and this fills in."),
  ].join("");
  $("#other").innerHTML = [
    big(dur(t.active_s), "active", "Time at the keyboard, breaks not counted."),
    big(t.breaks, "breaks", "Times you stepped away for 2 minutes or more."),
    big(dur(t.longest_block_s), "longest stretch", "Your longest run without a break."),
    big(t.cliffhangers, "cliffhangers", "Breaks where you left your next step first."),
  ].join("");
}

/* ================= BREAKS ================= */
function drawBreaks(d) {
  if (!d.breaks.length) { $("#breaks-table").innerHTML = '<div class="empty">No breaks in this range yet.<br>Step away from your Mac for 2 minutes and one will show up here.</div>'; return; }
  const tag = b => b.on_task == null ? '<span class="tag na">Unknown</span>' : b.on_task ? '<span class="tag yes">Same task</span>' : '<span class="tag no">Something else</span>';
  $("#breaks-table").innerHTML = `<table><thead><tr><th>Stepped away</th><th>For</th><th>Was working in</th><th>Cliffhanger</th>
    <th>First opened</th><th title="Time until you stayed on one task for 3 minutes">Refocus</th><th title="App or tab changes in the first 5 minutes back">Switches</th><th>Came back to</th></tr></thead><tbody>` +
    d.breaks.slice().reverse().map(b => `<tr>
      <td class="num">${d.days > 1 ? day(b.start) + " " : ""}${clock(b.start)}${b.confirmed ? ' <span class="muted" title="You confirmed you were away">✓</span>' : ""}</td>
      <td class="num">${dur(b.seconds)}</td>
      <td>${esc(b.site || b.app || "–")}</td>
      <td>${b.cliffhanger ? `<span class="note">“${esc(b.cliffhanger.note)}”</span>` : '<span class="muted">none</span>'}</td>
      <td>${b.first_after ? esc(b.first_after) + (b.first_label === "distraction" ? ' <span class="tag no">distraction</span>' : "") : "–"}</td>
      <td class="num">${b.settle_s == null ? '<span class="muted">15+ min</span>' : dur(b.settle_s)}</td>
      <td class="num">${b.switches}</td>
      <td>${tag(b)}</td></tr>`).join("") + "</tbody></table>";
}

/* ================= HABITS ================= */
const KIND = {site: "on", app: "in", title: "in windows titled"};
function ruleText(h) {
  const when = h.start_hour != null && h.end_hour != null ? `, between ${hm(h.start_hour * 60)} and ${hm(h.end_hour * 60)}` : "";
  return `${h.direction === "less" ? "At most" : "At least"} ${h.min_minutes} min a day ${KIND[h.match_kind]} ${esc(h.match_value)}${when}`;
}
const TEMPLATES = [
  {name: "Calculus practice", direction: "more", kind: "site", value: "canvas.ncssm.edu", min: 20, label: "20 min on Canvas", start: 18, end: 22},
  {name: "Less YouTube", direction: "less", kind: "site", value: "youtube.com", min: 30, label: "Under 30 min of YouTube"},
  {name: "Flashcards", direction: "more", kind: "app", value: "Anki", min: 10, label: "10 min of Anki"},
  {name: "Less late-night scrolling", direction: "less", kind: "site", value: "instagram.com", min: 10, label: "Under 10 min of Instagram after 10 p.m.", start: 22, end: 24},
];
let HABITS = [];
function drawHabits(list) {
  HABITS = list;
  const box = $("#habit-list");
  $("#habit-templates").innerHTML = TEMPLATES.map((t, i) => `<button class="template" data-t="${i}">
      <span class="tag ${t.direction === "less" ? "no" : "yes"}">${t.direction === "less" ? "Do less" : "Do more"}</span>${esc(t.label)}</button>`).join("");
  $$("[data-t]").forEach(b => b.onclick = () => { const t = TEMPLATES[+b.dataset.t]; openHabit(null, t); });
  if (!list.length) {
    box.innerHTML = `<section><div class="empty"><b>No habits yet.</b><br>Pick one of the ideas below, or make your own.<br><br>
      <button class="btn" data-act="habit">New habit</button></div></section>`;
    return;
  }
  box.innerHTML = list.map(h => {
    const s = h.stats, last = h.checkins[h.checkins.length - 1];
    const cells = h.days.map((d, di) => `<span style="--i:${di}" class="${!d.tracked ? "off" : d.done ? "done" : d.minutes > 0 ? "part" : ""}"
      title="${esc(d.date)}: ${d.tracked ? d.minutes + " min" + (d.done ? " ✓" : "") : "before this habit"}"></span>`).join("");
    return `<div class="habit">
      <div><h3>${esc(h.name)} <span class="tag ${h.direction === "less" ? "no" : "yes"}">${h.direction === "less" ? "Do less" : "Do more"}</span></h3><div class="rule">${ruleText(h)}</div></div>
      <div class="habit-btns"><button class="btn ghost small" data-edit="${h.id}">Edit goal</button><button class="btn ghost small" data-archive="${h.id}">Archive</button></div>
      <div class="days" aria-label="Last 28 days">${cells}</div>
      <div class="days-key"><span><i class="done"></i>Goal met</span><span><i class="part"></i>Some, not enough</span><span><i></i>Missed</span><span><i class="off"></i>Before you added it</span><span class="muted">Last 28 days, oldest first</span></div>
      <div class="stats">
        <div><b>${s.days_done} / ${s.days_tracked}</b>days met</div>
        <div><b>${s.current_run}</b>days in a row</div>
        <div><b>${s.usual_start_min == null ? "–" : hm(s.usual_start_min)}</b>usual start${s.timing_spread_min != null ? ` (± ${s.timing_spread_min} min)` : ""}</div>
        <div><b>${last ? last.score + " / 7" : "–"}</b>feels automatic${last ? "" : " (do the weekly check-in)"}</div>
      </div>
      ${h.tip ? `<div class="habit-tip"><b>Try this</b>${esc(h.tip)}</div>` : ""}
    </div>`;
  }).join("");
  $$("[data-archive]").forEach(b => b.onclick = async () => {
    if (!confirm("Archive this habit? It stops being tracked.")) return;
    await api("/api/habits/archive", {id: +b.dataset.archive}); refresh();
  });
  $$("[data-edit]").forEach(b => b.onclick = () => openHabit(HABITS.find(h => h.id === +b.dataset.edit)));
}

let EDITING = null, HDIR = "more";
function setDir(d) {
  HDIR = d;
  $$("#h-dir button").forEach(b => b.classList.toggle("on", b.dataset.d === d));
  $("#h-min-label").textContent = d === "less" ? "At most (minutes a day)" : "At least (minutes a day)";
}
$$("#h-dir button").forEach(b => b.onclick = () => setDir(b.dataset.d));
async function openHabit(edit = null, preset = null) {
  EDITING = edit;
  $("#habit-form").reset(); $("#habit-error").textContent = "";
  const hours = ['<option value="">Any time</option>'].concat([...Array(25).keys()].map(h => `<option value="${h}">${hm(h * 60)}</option>`));
  $("#h-start").innerHTML = hours.join(""); $("#h-end").innerHTML = hours.join("");
  const src = edit ? {name: edit.name, kind: edit.match_kind, value: edit.match_value, min: edit.min_minutes,
                      direction: edit.direction || "more", start: edit.start_hour, end: edit.end_hour} : (preset || {});
  $("#h-name").value = src.name || "";
  $("#h-kind").value = src.kind || "site";
  $("#h-value").value = src.value || "";
  $("#h-min").value = src.min || 20;
  $("#h-start").value = src.start ?? ""; $("#h-end").value = src.end ?? "";
  setDir(src.direction || "more");
  $("#habit-title").textContent = edit ? "Change this goal" : "New habit";
  $("#habit-submit").textContent = edit ? "Save" : "Add habit";
  try { $("#h-values").dataset.all = JSON.stringify(await api("/api/labels")); } catch (e) {}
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
  if (!name) { err.textContent = "Give it a name."; return; }
  if (!value) { err.textContent = "Say which website, app or words to look for."; return; }
  if (!(min >= 1)) { err.textContent = "At least 1 minute."; return; }
  if ((sh === "") !== (eh === "")) { err.textContent = "Pick both times, or neither."; return; }
  const body = {name, match_kind: $("#h-kind").value, match_value: value, min_minutes: min, start_hour: sh, end_hour: eh, direction: HDIR};
  try {
    Cliff.refresh();
    if (EDITING) await api("/api/habits/update", {id: EDITING.id, ...body}); else await api("/api/habits", body);
    $("#habit-dialog").close();
    if (VIEW !== "habits") go("habits"); else refresh();
  } catch (x) { err.textContent = x.message; }
};
$$("#habit-form input, #habit-form select").forEach(n => n.addEventListener("input", () => $("#habit-error").textContent = ""));

/* ================= LABELS ================= */
function labelRows(list, compact) {
  return list.map((x, i) => `<div class="lrow" data-i="${i}">
      <div class="lname"><b>${esc(x.value)}</b><small>${x.kind === "site" ? "website" : "app"} · ${dur(x.seconds)}${!x.label && x.suggest ? " · usually a distraction" : ""}</small></div>
      <div class="seg lab-seg">${["work", "distraction", "neutral"].map(l =>
        `<button class="${l}${x.label === l ? " on" : ""}" data-l="${l}">${{work: "Work", distraction: "Distraction", neutral: compact ? "Neither" : "Neither"}[l]}</button>`).join("")}</div>
    </div>`).join("");
}
function wireLabels(root, list, after) {
  root.querySelectorAll(".lrow").forEach(row => row.querySelectorAll("button").forEach(b => b.onclick = async () => {
    const x = list[+row.dataset.i];
    await api("/api/labels", {kind: x.kind, value: x.value, label: b.dataset.l});
    x.label = b.dataset.l;
    row.querySelectorAll("button").forEach(o => o.classList.toggle("on", o === b));
    row.classList.add("saved"); setTimeout(() => row.classList.remove("saved"), 600);
    Cliff.refresh(); badge(); after && after();
  }));
}
function drawLabels(list) {
  const left = () => list.filter(x => !x.label).length;
  const head = () => $("#labels-head").textContent = left() ? `${left()} left to label` : "All labelled. Nice.";
  if (!list.length) { $("#labels-table").innerHTML = '<div class="empty">Nothing recorded yet. Use your Mac for a while and your apps will appear here.</div>'; head(); return; }
  list.sort((a, b) => (!!a.label - !!b.label) || b.seconds - a.seconds);   // unlabelled first, most-used first
  $("#labels-table").innerHTML = `<div class="lrows">${labelRows(list)}</div>`;
  wireLabels($("#labels-table"), list, head);
  head();
}

/* ================= PLACES ================= */
let NAMING = null;
function drawPlaces(places, compare) {
  $("#places-compare").innerHTML = compare.length ? compare.map(p => `<div class="pcard"><h3>${esc(p.place)}</h3><dl>
      <dt>Days here</dt><dd>${p.days}</dd>
      <dt>Active time a day</dt><dd>${dur(p.active_per_day_s)}</dd>
      <dt>Breaks</dt><dd>${p.breaks_n}</dd>
      <dt>Typical refocus</dt><dd>${dur(p.median_settle_s)}</dd>
      <dt>Switches after breaks</dt><dd>${p.median_switches ?? "–"}</dd>
      <dt>Habit goals met</dt><dd>${pct(p.habit_rate)}</dd></dl></div>`).join("")
    : '<div class="empty">Not enough data yet. This fills in after a few days in each place.</div>';
  $("#places-table").innerHTML = places.length ? `<table><thead><tr><th>Name</th><th>Code</th><th>Time recorded</th><th>Last here</th><th></th></tr></thead><tbody>` +
    places.map(p => `<tr><td>${p.label ? `<b>${esc(p.label)}</b>` : '<span class="muted">Not named</span>'}</td><td class="num muted">${esc(p.net_id)}</td>
      <td class="num">${dur(p.n * 5)}</td><td class="num">${day(p.last_seen)}, ${clock(p.last_seen)}</td>
      <td><button class="btn ${p.label ? "ghost " : ""}small" data-net="${esc(p.net_id)}" data-label="${esc(p.label || "")}">${p.label ? "Rename" : "Name it"}</button></td></tr>`).join("") + "</tbody></table>"
    : '<div class="empty">No networks seen yet.</div>';
  $$("[data-net]").forEach(b => b.onclick = () => {
    NAMING = b.dataset.net; $("#place-name").value = b.dataset.label; $("#name-dialog").showModal(); $("#place-name").focus();
  });
}
$("#place-cancel").onclick = () => $("#name-dialog").close();
$("#place-save").onclick = async () => {
  const label = $("#place-name").value.trim();
  if (!label) return;
  await api("/api/places", {net_id: NAMING, label}); $("#name-dialog").close(); refresh();
};

/* ================= WEEKLY RECAP ================= */
const SRBAI = ["is something I do automatically.", "is something I do without having to consciously remember.",
               "is something I do without thinking.", "is something I start doing before I realize I'm doing it."];
function change(now, before, lowerIsBetter, fmt) {
  if (now == null || before == null) return `<small>No data the week before</small>`;
  if (Math.abs(now - before) < 1e-9) return `<small>Same as the week before</small>`;
  const better = lowerIsBetter ? now < before : now > before;
  return `<small><em class="${better ? "up" : "down"}">${now > before ? "▲" : "▼"} ${fmt(Math.abs(now - before))}</em> ${better ? "better" : "worse"} than ${fmt(before)}</small>`;
}
function drawRecap(r, habits, ins) {
  drawInsights($("#recap-change"), ins, 1);
  const a = r.this_week.totals, b = r.last_week.totals;
  const cs = r.this_week.summary.with_cliffhanger.median_settle_s, us = r.this_week.summary.without_cliffhanger.median_settle_s;
  const nd = '<span class="muted" style="font-size:20px">no breaks yet</span>';
  const big = (v, l, c) => `<div class="big"><b>${v}</b><span>${l}</span>${c}</div>`;
  $("#recap-bigs").innerHTML = [
    big(dur(a.median_settle_s), "typical time to refocus", change(a.median_settle_s, b.median_settle_s, true, dur)),
    big(a.median_switches ?? "–", "switches after a break", change(a.median_switches, b.median_switches, true, x => x)),
    big(a.back_on_task_pct == null ? "–" : Math.round(a.back_on_task_pct) + "%", "back to the same task",
        change(a.back_on_task_pct, b.back_on_task_pct, false, x => Math.round(x) + "%")),
    big(cs == null ? nd : dur(cs), "refocus with a cliffhanger", "<small>Typical, this week</small>"),
    big(us == null ? nd : dur(us), "refocus without one", "<small>Typical, this week</small>"),
    big(a.cliffhangers, "cliffhangers left", change(a.cliffhangers, b.cliffhangers, false, x => x)),
  ].join("");
  $("#recap-best").innerHTML = r.best_habit
    ? `<div class="big"><b>${esc(r.best_habit.name)}</b><span>goal met ${r.best_habit.stats.days_done} of ${r.best_habit.stats.days_tracked} days</span></div>`
    : '<div class="sub">No habits yet. <a href="#habits" data-act="habits">Add one</a></div>';
  $("#recap-distract").innerHTML = r.top_distractions.length
    ? r.top_distractions.map(([n, s]) => `<div class="q" style="grid-template-columns:1fr auto"><span>${esc(n)}</span><span class="num">${dur(s)}</span></div>`).join("")
    : '<div class="sub">Nothing labelled as a distraction yet. <a href="#labels" data-act="labels">Label apps</a></div>';

  const due = r.checkins_due;
  if (!habits.length) { $("#checkins").innerHTML = '<div class="sub">Add a habit first.</div>'; return; }
  if (!due.length) { $("#checkins").innerHTML = '<div class="sub">Done for this week.</div>'; return; }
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

const MODE_TEXT = {quiet: "Only speaks up to show your cliffhanger when you're back. Click him for the rest.",
                   normal: "Explains each page and suggests one thing to try when you open it.",
                   chatty: "All of that, plus monkey jokes."};
async function saveSetting(changes) {
  try { SETTINGS = {...SETTINGS, ...(await api("/api/settings", changes))}; drawSettings(SETTINGS); status(); }
  catch (x) { alert(x.message); }
}
function drawSettings(st) {
  SETTINGS = st;
  $$("#theme-seg button").forEach(b => b.classList.toggle("on", b.dataset.theme === themePref()));
  $$("#cliff-seg button").forEach(b => b.classList.toggle("on", (b.dataset.cliff === "on") === Cliff.enabled()));
  const cm = PREFS.cliff_mode || "normal";
  $$("#cliff-mode button").forEach(b => b.classList.toggle("on", b.dataset.v === cm));
  $("#cliff-mode-text").textContent = MODE_TEXT[cm];
  const paused = st.PAUSED_UNTIL > Date.now() / 1000;
  $("#tracking-text").textContent = !ME.tracking ? "Recording someone else's account on this Mac."
    : paused ? `Paused until ${day(st.PAUSED_UNTIL)}, ${clock(st.PAUSED_UNTIL)}.` : "Recording your account.";
  $("#track-me").classList.toggle("hidden", !!ME.tracking);
  $$("#pause-seg button").forEach(b => b.classList.toggle("hidden", b.dataset.pause === "0" ? !paused : false));
  $$("select.pick").forEach(s => {
    const v = String(st[s.dataset.setting]);
    if (![...s.options].some(o => o.value === v)) s.add(new Option(v, v));
    s.value = v;
  });
  $$("[data-bool]").forEach(seg => seg.querySelectorAll("button").forEach(b =>
    b.classList.toggle("on", String(st[seg.dataset.bool]) === b.dataset.v)));
  $$(".taglist").forEach(box => {
    const key = box.dataset.list, base = key === "TITLE_BLOCKLIST_APPS" ? st.base_title_blocklist : [];
    box.querySelectorAll(".t").forEach(n => n.remove());
    const input = box.querySelector("input");
    [...new Set([...base, ...st[key]])].forEach(v => {
      const locked = base.includes(v);
      const t = document.createElement("span");
      t.className = "t" + (locked ? " locked" : "");
      t.innerHTML = esc(v) + (locked ? "" : ` <button aria-label="Remove ${esc(v)}">&times;</button>`);
      if (!locked) t.querySelector("button").onclick = () => saveSetting({[key]: st[key].filter(x => x !== v)});
      box.insertBefore(t, input);
    });
  });
  $("#data-dir").textContent = st.data_dir;
  $("#acct-name").textContent = ME.name;
  $("#acct-email").textContent = ME.email;
}
$$("select.pick").forEach(s => s.onchange = () => saveSetting({[s.dataset.setting]: +s.value}));
$$("[data-bool]").forEach(seg => seg.querySelectorAll("button").forEach(b => b.onclick = () => saveSetting({[seg.dataset.bool]: b.dataset.v === "true"})));
$$(".taglist input").forEach(inp => inp.onkeydown = e => {
  if (e.key !== "Enter" || !inp.value.trim()) return;
  e.preventDefault();
  const key = inp.parentElement.dataset.list;
  let v = inp.value.trim();
  if (key === "SITE_BLOCKLIST") v = v.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  saveSetting({[key]: [...SETTINGS[key], v]}); inp.value = "";
});
$$("#pause-seg button").forEach(b => b.onclick = () => {
  let until = 0;
  if (b.dataset.pause === "tomorrow") { const t = new Date(); t.setDate(t.getDate() + 1); t.setHours(6, 0, 0, 0); until = t.getTime() / 1000; }
  else if (+b.dataset.pause) until = Date.now() / 1000 + +b.dataset.pause;
  saveSetting({PAUSED_UNTIL: until});
});
$("#track-me").onclick = async () => {
  const pw = prompt("Your HangTime password:");
  if (!pw) return;
  try { await api("/api/auth/signin", {email: ME.email, password: pw}); ME.tracking = true; refresh(); }
  catch (x) { alert(x.message); }
};
$$("#cliff-seg button").forEach(b => b.onclick = () => {
  Cliff.setEnabled(b.dataset.cliff === "on"); drawSettings(SETTINGS);
  if (b.dataset.cliff === "on") Cliff.say("settings", ME && ME.name, true);
});
$$("#cliff-mode button").forEach(b => b.onclick = async () => {
  PREFS.cliff_mode = b.dataset.v;
  await api("/api/prefs", {cliff_mode: b.dataset.v});
  Cliff.setMode(b.dataset.v); drawSettings(SETTINGS);
});
$("#signout").onclick = async () => { await api("/api/auth/signout", {}); ME = null; showAuth(); };

let DELETE_WHAT = null;
$$("[data-delete]").forEach(b => b.onclick = () => {
  DELETE_WHAT = b.dataset.delete;
  $("#del-title").textContent = DELETE_WHAT === "account" ? "Delete your account?" : "Delete everything recorded?";
  $("#del-text").textContent = DELETE_WHAT === "account" ? "Your account and all its data will be removed. This can't be undone."
    : "Breaks, habits, labels and cliffhangers will be cleared. Your account stays. This can't be undone.";
  $("#del-email").value = ""; $("#del-error").textContent = "";
  $("#delete-dialog").showModal();
});
$("#del-cancel").onclick = () => $("#delete-dialog").close();
$("#del-email").oninput = () => $("#del-error").textContent = "";
$("#del-go").onclick = async () => {
  if (!$("#del-email").value.trim()) { $("#del-error").textContent = "Type your email."; return; }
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
  if (!note) { $("#cliff-error").textContent = "Write your next step."; return; }
  try {
    await api("/api/cliffhanger", {note});
    $("#cliff").close();
    Cliff.refresh(); leftoff();
    Cliff.tell({tag: "Saved", text: "Got it. Go take your break. When you're back, I'll be holding your note right here."});
  } catch (x) { $("#cliff-error").textContent = x.message; }
};

/* ================= WELCOME TOUR ================= */
const Tour = (() => {
  let i = 0, labels = [];
  const art = {
    hello: () => `<div class="art-cliff">${$("#cliff-mascot .cliff-art").innerHTML}</div>`,
    timeline: () => `<svg viewBox="0 0 300 170" class="art-svg" aria-hidden="true">
      <text x="10" y="22" class="a-l">You're working</text><rect x="10" y="32" width="80" height="22" rx="6" class="a-work"/>
      <text x="100" y="22" class="a-l">Break</text><rect x="100" y="32" width="70" height="22" rx="6" class="a-away"/>
      <text x="180" y="22" class="a-l">Back</text><rect x="180" y="32" width="40" height="22" rx="6" class="a-hunt"/>
      <rect x="226" y="32" width="64" height="22" rx="6" class="a-work"/>
      <path d="M180 70 H226" class="a-arrow"/><path d="M180 64 V76 M226 64 V76" class="a-arrow"/>
      <text x="203" y="94" text-anchor="middle" class="a-b">refocus time</text>
      <text x="10" y="130" class="a-s">The gap from sitting back down to staying</text>
      <text x="10" y="148" class="a-s">on one task for 3 minutes. Shorter is better.</text></svg>`,
    cliff: () => `<div class="art-steps"><div><i>1</i><span>Write your next step</span><em>“Start 3b with the chain rule”</em></div>
      <div><i>2</i><span>Step away</span><em>Food, practice, sleep</em></div>
      <div><i>3</i><span>Come back to your note</span><em>A notification, the menu bar, and Cliff</em></div></div>`,
    labels: () => `<div class="art-cliff small">${$("#cliff-mascot .cliff-art").innerHTML}</div>`,
    habit: () => `<div class="art-grid">${Array.from({length: 28}, (_, k) => `<span class="${k % 7 === 3 || k < 4 ? "" : k % 5 === 0 ? "part" : "done"}"></span>`).join("")}</div>`,
  };
  const steps = [
    {art: "hello", title: "Hi, I'm Cliff.", text: () => `<p>Welcome to <b>HangTime</b>. It runs quietly on your Mac and learns how you work: which apps and websites you use, when you take breaks, and how long it takes you to get back into work after them.</p>
      <p>You don't log anything. Everything stays on this Mac.</p>`},
    {art: "timeline", title: "Breaks are where focus leaks.", text: () => `<p>Every time you step away for 2 minutes or more, HangTime times how long you take to get back into one task. That's your <b>refocus time</b>.</p>
      <p>It also notices what you open first when you're back, and whether you pick up the task you left.</p>`},
    {art: "cliff", title: "Leave a cliffhanger.", text: () => `<p>Before a break, write your very next step. Use the <b>Leave a cliffhanger</b> button here, or the HangTime icon in your menu bar, then <b>Take a break…</b></p>
      <p>When you're back, HangTime shows your note right away, so you know exactly where to start. Over time it shows whether your notes are speeding you up.</p>`},
    {art: "labels", title: "Which of these is work?", text: () => labels.length
      ? `<p>Label your most-used apps so HangTime can spot distractions. You can change these any time on <b>Label apps</b>.</p><div class="lrows tour-labels">${labelRows(labels.slice(0, 5), true)}</div>`
      : `<p>Once you've used your Mac for a while, your most-used apps show up on <b>Label apps</b>. Tell HangTime which are work and which are distractions, and it'll start spotting patterns.</p>`,
     after: box => labels.length && wireLabels(box, labels.slice(0, 5))},
    {art: "habit", title: "Pick one habit to change.", text: () => `<p>Something to do more of, or something to cut back. HangTime checks it off by itself.</p>
      <div class="templates">${TEMPLATES.slice(0, 2).map((t, k) => `<button class="template" data-tt="${k}"><span class="tag ${t.direction === "less" ? "no" : "yes"}">${t.direction === "less" ? "Do less" : "Do more"}</span>${esc(t.label)}</button>`).join("")}</div>
      <p class="muted">Or skip this and add one later on <b>Habits</b>.</p>`,
     after: box => box.querySelectorAll("[data-tt]").forEach(b => b.onclick = () => { finish(); openHabit(null, TEMPLATES[+b.dataset.tt]); })},
    {art: "hello", title: "I'll be in the sidebar.", text: () => `<p>When you come back from a break, I'll hold up your cliffhanger. On each page I'll explain what you're looking at and suggest one thing to try.</p>
      <p>Click me any time. Click <b>HangTime</b> in the top left to see how it all works.</p>`},
  ];
  function draw() {
    const s = steps[i];
    $("#tour-art").innerHTML = art[s.art]();
    $("#tour-art").className = "tour-art art-" + s.art;
    $("#tour-step").textContent = `${i + 1} of ${steps.length}`;
    $("#tour-title").textContent = s.title;
    $("#tour-text").innerHTML = s.text();
    s.after && s.after($("#tour-text"));
    $("#tour-dots").innerHTML = steps.map((_, k) => `<span class="${k === i ? "on" : ""}"></span>`).join("");
    $("#tour-back").classList.toggle("hidden", i === 0);
    $("#tour-skip").classList.toggle("hidden", i === steps.length - 1);
    $("#tour-next").textContent = i === steps.length - 1 ? "Start using HangTime" : "Next";
    const body = $("#tour .tour-body"); body.classList.remove("swap"); void body.offsetWidth; body.classList.add("swap");
  }
  async function open() {
    i = 0;
    try { labels = (await api("/api/labels")).filter(x => !x.label); } catch (e) { labels = []; }
    draw(); $("#tour").showModal();
  }
  async function finish() {
    $("#tour").close();
    PREFS.onboarded = "1";
    try { await api("/api/prefs", {onboarded: "1"}); } catch (e) {}
    refresh(); Cliff.say(VIEW, ME && ME.name, true);
  }
  $("#tour-next").onclick = () => { if (i === steps.length - 1) finish(); else { i++; draw(); } };
  $("#tour-back").onclick = () => { if (i > 0) { i--; draw(); } };
  $("#tour-skip").onclick = finish;
  $("#tour").addEventListener("cancel", e => { e.preventDefault(); finish(); });
  return {open};
})();

/* ================= GO ================= */
window.addEventListener("resize", () => VIEW === "overview" && OVERVIEW && drawChart(OVERVIEW));
setInterval(() => ME && ["overview", "breaks"].includes(VIEW) && refresh(), 60000);
setInterval(() => ME && leftoff(), 20000);
start().then(() => { if (!ME) showAuth(); });
