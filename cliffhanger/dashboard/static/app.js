/* HangTime dashboard: sign-in, Cliff's setup questions, Home, Overview, Breaks, Habits, Settings.
   Plain JavaScript, no libraries, so it works offline and Pranav can read every line. */
"use strict";

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const clock = t => new Date(t * 1000).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"});
const day = t => new Date(t * 1000).toLocaleDateString([], {month: "short", day: "numeric"});
const hm = m => { const d = new Date(2000, 0, 1, Math.floor(m / 60), m % 60); return d.toLocaleTimeString([], {hour: "numeric", minute: "2-digit"}); };
const num = n => n == null ? "–" : Number(n).toLocaleString();          // 1,234 with commas
function dur(s) {
  if (s == null) return "–";
  if (s < 60) return Math.round(s) + " s";
  if (s < 3600) return (s / 60).toFixed(s < 600 ? 1 : 0) + " min";
  return (s / 3600).toLocaleString(undefined, {maximumFractionDigits: 1}) + " h";
}
function ago(t) {
  const s = Date.now() / 1000 - t;
  if (s < 90) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  return dur(s) + " ago";
}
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

/* ---------- Sliding glass indicator (top tabs and the time rail) ---------- */
function slide(ind, target, vertical) {
  if (!target) { ind.classList.add("none"); return; }
  ind.classList.remove("none");
  if (vertical) { ind.style.top = target.offsetTop + "px"; ind.style.height = target.offsetHeight + "px"; }
  else { ind.style.left = target.offsetLeft + "px"; ind.style.width = target.offsetWidth + "px"; }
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
  $("#app").classList.add("hidden"); $("#survey").classList.add("hidden");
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
let ME = null, DAYS = 1, VIEW = "overview", OVERVIEW = null, LEFTOFF = null;

// Title for every page, and what Cliff says about it.
const PAGES = {
  home:     {title: "HangTime", help: "Click the HangTime logo any time to come back here."},
  overview: {title: "Overview", help: "Each bar is one break: the taller it is, the longer you took to settle back into one task. Orange bars had a cliffhanger, blue ones didn't."},
  breaks:   {title: "Breaks", help: "One row per break. Refocus is the time from coming back until you stayed on one task for 3 minutes."},
  habits:   {title: "Habits", help: "Each square is one day; filled means you met the goal. Under each habit is one suggestion for changing it."},
  settings: {title: "Settings", help: "Your apps were sorted into work and distraction from your setup answers. Change any of them here."},
};
window.chPages = PAGES;

async function start() {
  try { ME = await api("/api/me"); } catch (e) { return; }
  $("#auth").classList.add("hidden");
  drawMe();
  if (!$("#cliff-mascot .cliff-art svg")) await Cliff.mount().catch(() => {});
  const sv = await api("/api/survey").catch(() => ({answers: null}));
  if (!sv.answers) { Survey.open(); return; }     // first time: Cliff's setup questions
  enterApp();
}
function enterApp() {
  $("#survey").classList.add("hidden");
  $("#app").classList.remove("hidden");
  window.chTouring = false;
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
  root.querySelectorAll(".big b, .habit .stats b").forEach(node0 => {
    const node = node0.firstChild;
    if (!node || node.nodeType !== 3) return;
    const m = node.textContent.match(/^(\d[\d,]*(?:\.\d+)?)(.*)$/);
    if (!m) return;
    const raw = m[1].replace(/,/g, ""), target = parseFloat(raw), places = (raw.split(".")[1] || "").length, rest = m[2];
    const t0 = performance.now(), ms = 700;
    (function tick(now) {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      node.textContent = (target * e).toLocaleString(undefined, {minimumFractionDigits: places, maximumFractionDigits: places}) + rest;
      if (k < 1) requestAnimationFrame(tick);
    })(t0);
  });
}

function go(view) { history.replaceState(null, "", "#" + view); show(view); }
function show(view) {
  if (!PAGES[view]) view = "overview";
  animateEntrance();
  VIEW = view;
  $$("[data-view]").forEach(a => a.classList.toggle("on", a.dataset.view === view));
  slide($("#tab-ind"), $(`#tabs a[data-view="${view}"]`));
  $$(".view").forEach(v => v.classList.toggle("on", v.id === "v-" + view));
  $("#title").textContent = PAGES[view].title;
  $("#date").textContent = view === "overview"
    ? new Date().toLocaleDateString([], {weekday: "long", month: "long", day: "numeric"}) : "";
  const slot = $(`.rail-slot[data-slot="${view}"]`);
  if (slot) { slot.appendChild($("#rail")); requestAnimationFrame(() => slide($("#rail-ind"), $("#rail button.on"), true)); }
  $("#rail").classList.toggle("hidden", !slot);
  const btn = $("#cliff-btn");
  if (view === "habits") { btn.textContent = "New habit"; btn.onclick = () => openHabit(); }
  else { btn.textContent = "Leave a cliffhanger"; btn.onclick = openCliff; }
  btn.classList.toggle("hidden", view === "settings");
  refresh();
  Cliff.say(view, ME && ME.name);
}
$$("[data-view]").forEach(a => a.onclick = e => { e.preventDefault(); go(a.dataset.view); });
$$("#rail button").forEach(b => b.onclick = () => {
  $$("#rail button").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); });
  slide($("#rail-ind"), b, true);
  DAYS = +b.dataset.days; animateEntrance(); refresh();
});
window.addEventListener("resize", () => { slide($("#tab-ind"), $("#tabs a.on")); if (VIEW === "overview" && OVERVIEW) drawChart(OVERVIEW); });

// Buttons anywhere can carry data-act: one place that knows what each action does.
function act(a, extra = {}) {
  if (a === "cliff") openCliff();
  else if (a === "survey" || a === "tour") Survey.open();
  else if (a === "labels") { go("settings"); setTimeout(() => $("#labels-table").scrollIntoView({behavior: "smooth", block: "center"}), 300); }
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
  status(); leftoff();
  try {
    if (VIEW === "overview" || VIEW === "breaks") {
      OVERVIEW = await api("/api/overview?days=" + DAYS);
      if (VIEW === "overview") { drawOverview(OVERVIEW); drawInsights($("#insights"), await api("/api/insights?days=" + Math.max(DAYS, 7)), 2); }
      else drawBreaks(OVERVIEW);
    } else if (VIEW === "home") drawHome(await api("/api/home"));
    else if (VIEW === "habits") { const hs = await api("/api/habits"); drawHabits(hs); drawCheckins(hs.length ? (await api("/api/recap")).checkins_due : []); }
    else if (VIEW === "settings") { drawSettings(await api("/api/settings")); drawLabels(await api("/api/labels")); }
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
      : paused ? `<span class="dot" style="background:var(--accent)"></span>Paused until ${clock(SETTINGS.PAUSED_UNTIL)}`
      : `<span class="dot" style="background:${live ? "var(--blue)" : "var(--none)"}"></span>${live ? "Recording" : "Not recording"}`;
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

/* ================= TRY THIS ================= */
function drawInsights(box, list, max) {
  box.innerHTML = list.slice(0, max).map(i => `<div class="insight glass">
      <h3>${esc(i.title)}</h3><p>${esc(i.body)}</p>
      ${i.action ? `<button class="btn small${i.tone === "good" ? " ghost" : ""}" data-act="${esc(i.action.do)}"
        data-kind="${esc(i.action.kind || "")}" data-value="${esc(i.action.value || "")}">${esc(i.action.label)}</button>` : ""}
    </div>`).join("");
}

/* ================= HOME ================= */
const big = (v, l) => `<div class="big"><b>${v}</b><span>${l}</span></div>`;
function drawHome(h) {
  $("#home-stats").innerHTML = [
    big(num(h.breaks), "breaks measured"),
    big(dur(h.median_settle_s), "typical time to refocus"),
    big(num(h.cliffhangers), "cliffhangers left"),
    big(num(h.habits), h.habits === 1 ? "habit" : "habits"),
  ].join("");
}

/* ================= OVERVIEW ================= */
function drawOverview(d) { drawChart(d); drawBigs(d); }

// The graph is only marks: bars (or dots per day), a dashed line for your typical time, and a legend.
// Exact numbers live in the hover tooltips.
function drawChart(d) {
  const box = $("#chart"); box.innerHTML = "";
  const W = box.clientWidth || 800, H = 240, T = 10, B = 4;
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Time to refocus after each break"});
  box.appendChild(svg);
  const typical = d.totals.median_settle_s, cap = 15;
  const perBreak = d.days === 1;
  let pts, xmin, xmax;
  if (perBreak) {
    pts = d.breaks.map(b => ({x: b.end, y: b.settle_s == null ? cap : b.settle_s / 60, never: b.settle_s == null, cliff: !!b.cliffhanger, b}));
    const xs = pts.map(p => p.x);
    xmin = Math.min(...xs); xmax = Math.max(...xs);
    if (!isFinite(xmin)) { const now = Date.now() / 1000; xmin = now - 8 * 3600; xmax = now; }
    const pad = Math.max(1200, (xmax - xmin) * 0.05); xmin -= pad; xmax += pad;
  } else {
    const ts = x => new Date(x + "T12:00:00").getTime() / 1000;
    pts = [];
    d.per_day.forEach(p => {
      if (p.with_cliffhanger != null) pts.push({x: ts(p.date), y: p.with_cliffhanger / 60, cliff: true, p});
      if (p.without_cliffhanger != null) pts.push({x: ts(p.date), y: p.without_cliffhanger / 60, cliff: false, p});
    });
    xmin = ts(d.per_day[0].date) - 43200; xmax = ts(d.per_day[d.per_day.length - 1].date) + 43200;
  }
  const ymax = Math.max(5, Math.ceil(Math.max(0, ...pts.map(p => p.y)) / 5) * 5);
  const X = x => 8 + (W - 16) * (xmax === xmin ? 0.5 : (x - xmin) / (xmax - xmin));
  const Y = y => T + (H - T - B) * (1 - y / ymax);
  svg.appendChild(el("line", {x1: 0, x2: W, y1: Y(0), y2: Y(0), stroke: "var(--hair)", "stroke-width": 1.5}));
  if (typical != null) svg.appendChild(el("line", {x1: 0, x2: W, y1: Y(Math.min(typical / 60, ymax)), y2: Y(Math.min(typical / 60, ymax)),
                                                   stroke: "var(--ink-2)", "stroke-dasharray": "5 5", "stroke-width": 1.5}));
  const color = p => p.cliff ? "var(--s1)" : "var(--s2)";
  if (perBreak) {
    const bw = Math.max(8, Math.min(18, (W - 16) / Math.max(pts.length, 1) * 0.5));
    pts.forEach((p, i) => {
      const x = X(p.x), y = Y(p.y), r = Math.min(6, bw / 2);
      const bar = el("path", {d: `M${x - bw / 2} ${Y(0)} V${y + r} Q${x - bw / 2} ${y} ${x - bw / 2 + r} ${y} H${x + bw / 2 - r} Q${x + bw / 2} ${y} ${x + bw / 2} ${y + r} V${Y(0)} Z`,
        fill: p.never ? "none" : color(p), class: "bar", "stroke-dasharray": p.never ? "4 3" : ""});
      if (p.never) bar.style.stroke = "var(--ink-3)";
      bar.style.setProperty("--i", i);
      svg.appendChild(bar);
      const hit = el("rect", {x: x - Math.max(bw, 18) / 2, y: 0, width: Math.max(bw, 18), height: H, fill: "transparent"});
      hit.addEventListener("mouseenter", () => bar.classList.add("hot"));
      hit.addEventListener("mouseleave", () => bar.classList.remove("hot"));
      const b = p.b;
      hover(hit, `<b>Back at ${clock(b.end)}</b> after ${dur(b.seconds)} away<br>` +
        (p.never ? "Didn't settle within 15 min" : `Refocused in <b>${dur(b.settle_s)}</b>`) +
        (b.first_after ? `<br>First opened ${esc(b.first_after)}` : "") +
        (b.cliffhanger ? `<br>Cliffhanger: “${esc(b.cliffhanger.note)}”` : ""));
      svg.appendChild(hit);
    });
  } else {
    [true, false].forEach(cl => {
      const ser = pts.filter(p => p.cliff === cl).sort((a, b) => a.x - b.x);
      if (ser.length > 1) svg.appendChild(el("path", {d: "M" + ser.map(p => `${X(p.x)},${Y(p.y)}`).join(" L"), fill: "none",
        stroke: cl ? "var(--s1)" : "var(--s2)", "stroke-width": 2.5, "stroke-linejoin": "round"}));
      ser.forEach((p, i) => {
        const dot = el("circle", {cx: X(p.x), cy: Y(p.y), r: 6, fill: color(p), class: "pt"});
        dot.style.setProperty("--i", i); svg.appendChild(dot);
        const hit = el("circle", {cx: X(p.x), cy: Y(p.y), r: 14, fill: "transparent"});
        hit.addEventListener("mouseenter", () => dot.classList.add("hot"));
        hit.addEventListener("mouseleave", () => dot.classList.remove("hot"));
        hover(hit, `${day(p.x)}: typical ${dur(p.y * 60)}<br>${cl ? "With" : "Without"} a cliffhanger`);
        svg.appendChild(hit);
      });
    });
  }
  const never = pts.some(p => p.never);
  $("#legend").innerHTML =
    `<span><i class="sw" style="background:var(--s1)"></i>With a cliffhanger</span>` +
    `<span><i class="sw" style="background:var(--s2)"></i>Without</span>` +
    (never ? `<span><i class="sw hollow"></i>Didn't settle</span>` : "") +
    `<span><i class="dash"></i>Your typical time</span>` +
    `<span class="how">${pts.length ? (perBreak ? "One bar per break today · taller = longer to refocus" : "One dot per day · higher = longer to refocus")
                                    : (perBreak ? "No breaks yet today" : "No breaks in this range yet")}</span>`;
}

function drawBigs(d) {
  const t = d.totals, s = d.summary, a = s.with_cliffhanger, b = s.without_cliffhanger;
  const none = n => n ? `<i>didn't settle</i>` : `<i>none yet</i>`;
  $("#bigs").innerHTML = [
    big(num(t.breaks), t.breaks === 1 ? "break" : "breaks"),
    big(b.median_settle_s == null ? none(b.breaks) : dur(b.median_settle_s), "to refocus, without a cliffhanger"),
    big(a.median_settle_s == null ? none(a.breaks) : dur(a.median_settle_s), "to refocus, with one"),
    big(t.back_on_task_pct == null ? "–" : Math.round(t.back_on_task_pct) + "%", "came back to the same task"),
  ].join("");
}

/* ================= BREAKS ================= */
function drawBreaks(d) {
  if (!d.breaks.length) { $("#breaks-table").innerHTML = '<div class="empty">No breaks in this range yet.<br>Step away from your Mac for 2 minutes and one will show up here.</div>'; return; }
  const back = b => b.on_task == null ? '<span class="muted">–</span>' : b.on_task ? "Same task" : "Something else";
  $("#breaks-table").innerHTML = `<table><thead><tr><th>Stepped away</th><th>For</th><th>Was in</th><th>Cliffhanger</th>
    <th>First opened</th><th title="Time until you stayed on one task for 3 minutes">Refocus</th><th title="App or tab changes in the first 5 minutes back">Switches</th><th>Came back to</th></tr></thead><tbody>` +
    d.breaks.slice().reverse().map(b => `<tr>
      <td class="num">${d.days > 1 ? day(b.start) + " " : ""}${clock(b.start)}</td>
      <td class="num">${dur(b.seconds)}</td>
      <td>${esc(b.site || b.app || "–")}</td>
      <td>${b.cliffhanger ? `<span class="note">“${esc(b.cliffhanger.note)}”</span>` : '<span class="muted">–</span>'}</td>
      <td>${b.first_after ? (b.first_label === "distraction" ? `<span class="flag">${esc(b.first_after)}</span>` : esc(b.first_after)) : "–"}</td>
      <td class="num">${b.settle_s == null ? '<span class="muted">15+ min</span>' : dur(b.settle_s)}</td>
      <td class="num">${num(b.switches)}</td>
      <td>${back(b)}</td></tr>`).join("") + "</tbody></table>";
}

/* ================= HABITS ================= */
const KIND = {site: "on", app: "in", title: "in windows titled"};
function ruleText(h) {
  const when = h.start_hour != null && h.end_hour != null ? `, between ${hm(h.start_hour * 60)} and ${hm(h.end_hour * 60)}` : "";
  return `${h.direction === "less" ? "At most" : "At least"} ${num(h.min_minutes)} min a day ${KIND[h.match_kind]} ${esc(h.match_value)}${when}`;
}
const TEMPLATES = [
  {name: "Calculus practice", direction: "more", kind: "site", value: "canvas.ncssm.edu", min: 20, label: "20 min on Canvas", start: 18, end: 22},
  {name: "Less YouTube", direction: "less", kind: "site", value: "youtube.com", min: 30, label: "Under 30 min of YouTube"},
  {name: "Flashcards", direction: "more", kind: "app", value: "Anki", min: 10, label: "10 min of Anki"},
];
let HABITS = [];
function drawHabits(list) {
  HABITS = list;
  $("#habit-ideas").classList.toggle("hidden", list.length >= 2);
  const box = $("#habit-list");
  $("#habit-templates").innerHTML = TEMPLATES.map((t, i) => `<button class="template" data-t="${i}">
      <small>${t.direction === "less" ? "Do less" : "Do more"}</small>${esc(t.label)}</button>`).join("");
  $$("[data-t]").forEach(b => b.onclick = () => openHabit(null, TEMPLATES[+b.dataset.t]));
  if (!list.length) {
    box.innerHTML = `<div class="card"><section><div class="empty"><b>No habits yet.</b><br>Pick an idea below, or press New habit.</div></section></div>`;
    return;
  }
  box.innerHTML = list.map(h => {
    const s = h.stats, last = h.checkins[h.checkins.length - 1];
    const cells = h.days.map((d, di) => `<span style="--i:${di}" class="${!d.tracked ? "off" : d.done ? "done" : d.minutes > 0 ? "part" : ""}"
      title="${esc(d.date)}: ${d.tracked ? num(d.minutes) + " min" + (d.done ? ", goal met" : "") : "before this habit"}"></span>`).join("");
    return `<div class="habit glass">
      <div><h3>${esc(h.name)}</h3><div class="rule">${h.direction === "less" ? "Do less · " : "Do more · "}${ruleText(h)}</div></div>
      <div class="habit-btns"><button class="btn ghost small" data-edit="${h.id}">Edit goal</button><button class="btn ghost small" data-archive="${h.id}">Archive</button></div>
      <div class="days" aria-label="Last 28 days; filled squares are days the goal was met">${cells}</div>
      <div class="stats">
        <div><b>${s.days_done} / ${s.days_tracked}</b>days met</div>
        <div><b>${num(s.current_run)}</b>days in a row</div>
        <div><b>${s.usual_start_min == null ? "–" : hm(s.usual_start_min)}</b>usual start</div>
        <div><b>${last ? last.score + " / 7" : "–"}</b>feels automatic</div>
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

/* ================= WEEKLY CHECK-IN (on the Habits page) ================= */
const SRBAI = ["is something I do automatically.", "is something I do without having to consciously remember.",
               "is something I do without thinking.", "is something I start doing before I realize I'm doing it."];
function drawCheckins(due) {
  $("#checkin-panel").classList.toggle("hidden", !due.length);
  $("#checkin-sum").textContent = `${due.length} habit${due.length === 1 ? "" : "s"} · about a minute`;
  $("#checkins").innerHTML = due.map(h => `<form class="checkin" data-h="${h.id}"><h3>${esc(h.name)}</h3>` +
    SRBAI.map((q, qi) => `<div class="q"><span>${esc(h.name)} ${q}</span><span class="scale"><small>Disagree</small>` +
      [1, 2, 3, 4, 5, 6, 7].map(v => `<input type="radio" name="q${qi}" id="c${h.id}-${qi}-${v}" value="${v}"><label for="c${h.id}-${qi}-${v}">${v}</label>`).join("") +
      `<small>Agree</small></span></div>`).join("") +
    `<div class="error"></div><div style="display:flex;justify-content:flex-end"><button class="btn">Save</button></div></form>`).join("");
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

/* ================= WORK OR DISTRACTION (in Settings) ================= */
function drawLabels(list) {
  if (!list.length) { $("#labels-table").innerHTML = '<div class="empty">Nothing recorded yet. Your apps show up here once you\'ve used your Mac for a while.</div>'; return; }
  list.sort((a, b) => b.seconds - a.seconds);
  $("#labels-table").innerHTML = list.map((x, i) => `<div class="lrow" data-i="${i}">
      <div class="lname"><b>${esc(x.value)}</b><small>${x.kind === "site" ? "website" : "app"} · ${dur(x.seconds)}${x.auto ? " · sorted for you" : x.label ? "" : " · not sorted yet"}</small></div>
      <div class="seg lab-seg">${["work", "distraction", "neutral"].map(l =>
        `<button class="${l}${x.label === l ? " on" : ""}" data-l="${l}">${{work: "Work", distraction: "Distraction", neutral: "Neither"}[l]}</button>`).join("")}</div>
    </div>`).join("");
  $$("#labels-table .lrow").forEach(row => row.querySelectorAll("button").forEach(b => b.onclick = async () => {
    const x = list[+row.dataset.i];
    await api("/api/labels", {kind: x.kind, value: x.value, label: b.dataset.l});
    x.label = b.dataset.l; x.auto = false;
    row.querySelectorAll("button").forEach(o => o.classList.toggle("on", o === b));
    row.querySelector("small").textContent = `${x.kind === "site" ? "website" : "app"} · ${dur(x.seconds)}`;
    row.classList.add("saved"); setTimeout(() => row.classList.remove("saved"), 600);
    Cliff.refresh();
  }));
}

/* ================= SETTINGS ================= */
async function saveSetting(changes) {
  try { SETTINGS = {...SETTINGS, ...(await api("/api/settings", changes))}; drawSettings(SETTINGS); status(); }
  catch (x) { alert(x.message); }
}
function drawSettings(st) {
  SETTINGS = st;
  $$("#cliff-seg button").forEach(b => b.classList.toggle("on", (b.dataset.cliff === "on") === Cliff.enabled()));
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
  $("#data-dir").textContent = st.data_dir.replace(/^\/Users\/[^/]+/, "~");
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

/* ================= PROFILE (click your name) ================= */
let AVATAR_V = Date.now();                 // bumps the photo address so a new photo shows at once
function avatarHTML(user) {
  return user.has_avatar ? `<img src="/api/me/avatar?v=${AVATAR_V}" alt="">` : esc((user.name || "?").trim()[0].toUpperCase());
}
function drawMe() {
  $("#me-avatar").innerHTML = avatarHTML(ME);
  $("#me-name").textContent = ME.name;
}
let PF = {photo: null, remove: false};     // the photo picked but not saved yet
function drawPfAvatar() {
  const box = $("#pf-avatar");
  if (PF.photo) box.innerHTML = `<img src="${PF.photo}" alt="">`;
  else box.innerHTML = PF.remove ? esc((ME.name || "?").trim()[0].toUpperCase()) : avatarHTML(ME);
  $("#pf-remove").classList.toggle("hidden", !(PF.photo || (ME.has_avatar && !PF.remove)));
}
function openProfile() {
  PF = {photo: null, remove: false};
  $("#pf-name").value = ME.name; $("#pf-email").textContent = ME.email; $("#pf-error").textContent = "";
  drawPfAvatar();
  $("#profile-dialog").showModal();
}
$("#me-btn").onclick = openProfile;
$("#pf-upload").onclick = () => $("#pf-file").click();
$("#pf-remove").onclick = () => { PF = {photo: null, remove: true}; drawPfAvatar(); };
$("#pf-cancel").onclick = () => $("#profile-dialog").close();
$("#pf-name").oninput = () => $("#pf-error").textContent = "";
$("#pf-file").onchange = () => {
  const f = $("#pf-file").files[0];
  $("#pf-file").value = "";
  if (!f) return;
  if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { $("#pf-error").textContent = "Use a PNG, JPEG or WebP photo."; return; }
  const img = new Image(), url = URL.createObjectURL(f);
  img.onload = () => {
    // crop the middle square and shrink it to 256 px, so the saved photo is small
    const side = Math.min(img.width, img.height), c = document.createElement("canvas");
    c.width = c.height = 256;
    c.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
    PF = {photo: c.toDataURL("image/jpeg", 0.88), remove: false};
    URL.revokeObjectURL(url); $("#pf-error").textContent = ""; drawPfAvatar();
  };
  img.onerror = () => { URL.revokeObjectURL(url); $("#pf-error").textContent = "That photo couldn't be opened."; };
  img.src = url;
};
$("#pf-save").onclick = async () => {
  const name = $("#pf-name").value.trim();
  if (!name) { $("#pf-error").textContent = "Name needed."; return; }
  try {
    if (name !== ME.name) await api("/api/me", {name});
    if (PF.photo) await api("/api/me/avatar", {data_url: PF.photo});
    else if (PF.remove) await api("/api/me/avatar/remove", {});
    ME = {...ME, ...(await api("/api/me"))};
    AVATAR_V = Date.now(); drawMe();
    if (VIEW === "settings") $("#acct-name").textContent = ME.name;
    $("#profile-dialog").close();
  } catch (x) { $("#pf-error").textContent = x.message; }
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

/* ================= SETUP: Cliff's questions =================
   Three quick multiple-choice questions. The answers sort apps into work and distraction
   automatically (see autolabel.py) and decide which tips come first. */
const Survey = (() => {
  const Q = [
    {key: "uses", title: "What will you use HangTime for?", text: "Pick everything that fits. Apps for these count as <b>work</b>.",
     opts: [["school", "Schoolwork", "Canvas, Google Docs, Notes"], ["coding", "Coding", "VS Code, GitHub, Terminal"],
            ["research", "Research", "Google Scholar, papers, PDFs"], ["reading", "Reading", "Books, Kindle"],
            ["writing", "Writing", "Docs, Pages, Word"], ["creative", "Creative work", "Figma, GarageBand, iMovie"]]},
    {key: "pulls", title: "What pulls you away most?", text: "Pick everything that fits. These count as <b>distractions</b>.",
     opts: [["youtube", "YouTube", ""], ["social", "Social media", "Instagram, TikTok, Snapchat, X"], ["games", "Games", "Roblox, Steam, chess"],
            ["messaging", "Messaging", "Discord, Messages, WhatsApp"], ["streaming", "Streaming", "Netflix, Twitch"],
            ["news", "Reddit and news", ""], ["shopping", "Shopping", "Amazon, Etsy"]]},
    {key: "hopes", title: "What do you want to see?", text: "These are what HangTime can show you now. I'll put your picks first.",
     opts: [["refocus", "How fast I refocus", "After every break"], ["cliffhangers", "Whether cliffhangers help", "With vs. without a note"],
            ["distractions", "My biggest distractions", "What I open first when I'm back"], ["habits", "Habits checked off for me", "Do more, or do less"]]},
  ];
  let step = 0, ans = {uses: [], pulls: [], hopes: []}, result = null;
  const steps = 1 + Q.length + 1;                 // hello, three questions, summary

  function draw() {
    const body = $("#sv-body");
    $("#sv-error").textContent = "";
    if (step === 0) {
      body.innerHTML = `<h2>Hi, I'm Cliff.</h2><p>Three quick questions so HangTime knows what counts as work for you and what pulls you away.
        Then it sorts your apps by itself. Everything stays on this Mac.</p>`;
    } else if (step <= Q.length) {
      const q = Q[step - 1];
      body.innerHTML = `<h2>${q.title}</h2><p>${q.text}</p><div class="opts">${q.opts.map(([k, label, hint]) =>
        `<button class="opt${ans[q.key].includes(k) ? " on" : ""}" data-k="${k}" aria-pressed="${ans[q.key].includes(k)}"><span class="tick">✓</span><span>${label}${hint ? `<small>${hint}</small>` : ""}</span></button>`).join("")}</div>`;
      body.querySelectorAll(".opt").forEach(b => b.onclick = () => {
        const k = b.dataset.k, list = ans[q.key], i = list.indexOf(k);
        if (i >= 0) list.splice(i, 1); else list.push(k);
        b.classList.toggle("on", i < 0); b.setAttribute("aria-pressed", i < 0);
        $("#sv-error").textContent = "";
      });
    } else {
      const s = result.summary, li = xs => xs.length ? xs.map(x => `<li>${esc(x)}</li>`).join("") : "<li>Nothing yet</li>";
      body.innerHTML = `<h2>Got it.</h2><p>Here's how I'll sort things. New apps get sorted the same way, and you can change any of them in <b>Settings</b>.</p>
        <div class="sum"><div><h3><i class="dot" style="background:var(--blue)"></i>Work</h3><ul>${li(s.work)}</ul></div>
        <div><h3><i class="dot" style="background:var(--accent)"></i>Distraction</h3><ul>${li(s.distraction)}</ul></div></div>
        <p>One thing to try: before your next break, press <b>Leave a cliffhanger</b>.</p>`;
    }
    $("#sv-dots").innerHTML = Array.from({length: steps}, (_, k) => `<span class="${k === step ? "on" : ""}"></span>`).join("");
    $("#sv-back").classList.toggle("hidden", step === 0 || step === steps - 1);
    $("#sv-next").textContent = step === 0 ? "Let's go" : step === steps - 1 ? "Start using HangTime" : step === Q.length ? "Sort my apps" : "Next";
    body.classList.remove("swap"); void body.offsetWidth; body.classList.add("swap");
    const art = $("#survey .cliff-art"); art.classList.remove("hop"); void art.offsetWidth; art.classList.add("hop");
  }
  async function next() {
    if (step >= 1 && step <= Q.length && !ans[Q[step - 1].key].length && Q[step - 1].key !== "pulls") {
      $("#sv-error").textContent = "Pick at least one."; return;
    }
    if (step === Q.length) {
      try { result = await api("/api/survey", ans); } catch (x) { $("#sv-error").textContent = x.message; return; }
      Cliff.refresh();
    }
    if (step === steps - 1) { enterApp(); return; }
    step++; draw();
  }
  async function open() {
    step = 0;
    const prev = await api("/api/survey").catch(() => ({}));
    ans = prev.answers ? {uses: [...prev.answers.uses], pulls: [...prev.answers.pulls], hopes: [...prev.answers.hopes]} : {uses: [], pulls: [], hopes: []};
    const art = $("#survey .cliff-art");
    if (!art.querySelector("svg")) art.innerHTML = await fetch("/static/cliff.svg").then(r => r.text()).catch(() => "");
    window.chTouring = true; Cliff.close();
    $("#app").classList.add("hidden"); $("#auth").classList.add("hidden");
    $("#survey").classList.remove("hidden");
    draw();
  }
  $("#sv-next").onclick = next;
  $("#sv-back").onclick = () => { if (step > 0) { step--; draw(); } };
  return {open};
})();

/* ================= GO ================= */
setInterval(() => ME && ["overview", "breaks"].includes(VIEW) && !$("#app").classList.contains("hidden") && refresh(), 60000);
setInterval(() => ME && leftoff(), 20000);
start().then(() => { if (!ME) showAuth(); });
