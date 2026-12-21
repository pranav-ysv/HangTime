/* Cliff, the monkey on the rope. He has three jobs:
     1. Hold your cliffhanger. When you come back from a break, he shows the next step you left
        and lets you mark it done.
     2. Explain the page you're on, in a sentence or two.
     3. Suggest one thing to try, with a button that does it.
   How much he speaks up is a setting (Quiet / Normal / Chatty). He is always kind: he teases
   the numbers, never the person. */
"use strict";

const Cliff = (() => {
  let lines = [], idx = 0, cache = {}, hideTimer = null, mode = "normal";
  const root = () => document.querySelector("#cliff-mascot");
  const bubble = () => document.querySelector("#cliff-bubble");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));

  function enabled() { try { return localStorage.getItem("ch-cliff") !== "off"; } catch (e) { return true; } }
  function setEnabled(on) {
    try { localStorage.setItem("ch-cliff", on ? "on" : "off"); } catch (e) {}
    root().classList.toggle("hidden", !on);
    if (!on) close();
  }
  function setMode(m) { mode = m || "normal"; }

  async function get(path) {                       // small 60-second cache so pages stay fast
    const hit = cache[path];
    if (hit && Date.now() - hit.t < 60000) return hit.v;
    const v = await window.chApi(path);
    cache[path] = {t: Date.now(), v};
    return v;
  }
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  function greeting(name) {
    const h = new Date().getHours(), n = name ? name.split(" ")[0] : "friend";
    if (h < 5) return pick([`${h} a.m., ${n}? Go to bed.`, `Midnight banana, ${n}?`]);
    if (h < 12) return pick([`Morning, ${n}! Still hanging.`, `Morning, ${n}. Rope's ready.`]);
    if (h < 18) return pick([`Hey ${n}. Hanging in there?`, `Afternoon, ${n}. Peak swinging hours.`]);
    return pick([`Evening, ${n}. Missed you.`, `Long day, ${n}? Same.`]);
  }
  const JOKES = ["I once watched a leaf for an hour. No cliffhanger. Never again.",
                 "Why don't monkeys use tabs? Too many branches.",
                 "My refocus time after a banana is three days.",
                 "Hanging is my job. Your job is the next step."];

  async function build(view, name) {
    const out = [];
    const page = (window.chPages || {})[view];
    let left = null, ins = [];
    try { left = await get("/api/cliffhanger/current"); } catch (e) {}
    try { ins = await get("/api/insights?days=7"); } catch (e) {}
    if (left) {
      const where = left.site || left.app;
      out.push({tag: "Where you left off", pin: true,
                text: `<q>${esc(left.note)}</q><span class="cliff-meta">${where ? `In ${esc(where)}, ` : ""}${window.chAgo(left.ts)}</span>`,
                actions: [{label: "Done, I'm back in", do: "cliff-done"}, {label: "Not yet", do: "close", ghost: true}]});
    }
    const pageLine = page ? {tag: "This page", text: esc(page.help)} : null;
    const tips = ins.filter(i => i.id !== "wait").map(i => ({tag: i.tone === "good" ? "Nice" : "Try this",
      text: `<b>${esc(i.title)}.</b> ${esc(i.body)}`,
      actions: i.action ? [{label: i.action.label, do: i.action.do, kind: i.action.kind, value: i.action.value}] : []}));
    if (view === "overview") out.push(...tips.slice(0, 2), pageLine);
    else out.push(pageLine, ...tips.slice(0, 1));
    if (mode === "chatty") out.push({tag: "Cliff", text: esc(greeting(name))}, {tag: "Joke", text: esc(pick(JOKES))});
    return out.filter(Boolean);
  }

  function render() {
    const b = bubble(), line = lines[idx];
    if (!line) return;
    b.querySelector(".cliff-tag").textContent = line.tag || "";
    b.querySelector(".cliff-tag").classList.toggle("pin", !!line.pin);
    b.querySelector(".cliff-text").innerHTML = line.text;
    b.querySelector(".cliff-count").textContent = lines.length > 1 ? `${idx + 1} of ${lines.length}` : "";
    b.querySelector(".cliff-foot").classList.toggle("hidden", lines.length < 2);
    b.querySelector(".cliff-prev").disabled = idx === 0;
    const acts = b.querySelector(".cliff-actions");
    acts.innerHTML = (line.actions || []).map((a, k) =>
      `<button class="btn small${a.ghost ? " ghost" : ""}" data-k="${k}">${esc(a.label)}</button>`).join("");
    acts.querySelectorAll("button").forEach(btn => btn.onclick = () => {
      const a = line.actions[+btn.dataset.k];
      if (a.do === "close") close(); else { close(); window.chAct(a.do, a); }
    });
    b.classList.toggle("has-pin", !!line.pin);
    b.classList.add("on");
    clearTimeout(hideTimer);
    if (!line.pin && !(line.actions || []).length) hideTimer = setTimeout(close, 20000);   // plain lines drift away
  }
  function next() { if (idx < lines.length - 1) { idx++; render(); } else close(); }
  function prev() { if (idx > 0) { idx--; render(); } }
  function close() { clearTimeout(hideTimer); const b = bubble(); if (b) b.classList.remove("on"); }
  function hop() {
    const art = root().querySelector(".cliff-art");
    art.classList.remove("hop"); void art.offsetWidth; art.classList.add("hop");
  }

  async function say(view, name, force) {
    if (!enabled()) return;
    lines = await build(view, name);
    idx = 0;
    // He speaks up once per page and once per cliffhanger each session; click him to hear it again.
    const seen = k => { try { if (sessionStorage.getItem(k)) return true; sessionStorage.setItem(k, "1"); } catch (e) {} return false; };
    const pin = lines[0] && lines[0].pin ? lines[0] : null;
    const pinNew = pin && !seen("cliff-pin-" + pin.text.length + "-" + pin.text.slice(0, 40));
    const pageNew = mode !== "quiet" && !seen("cliff-page-" + view);
    if (pin && !pinNew && !force && lines.length > 1) idx = 1;     // note already seen: lead with this page's line
    if (force || pinNew || pageNew) { render(); if (pinNew) hop(); }
  }
  function tell(line) { if (!enabled()) return; lines = [line]; idx = 0; render(); hop(); }

  async function mount() {
    const r = root();
    const svg = await fetch("/static/cliff.svg").then(x => x.text());
    const art = r.querySelector(".cliff-art");
    art.innerHTML = svg;
    art.addEventListener("animationend", e => { if (e.animationName === "hop") art.classList.remove("hop"); });
    art.onclick = () => { hop(); bubble().classList.contains("on") ? next() : (lines.length ? render() : tell({tag: "Cliff", text: "Ooh ooh! Nothing new yet."})); };
    art.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); art.onclick(); } };
    bubble().querySelector(".cliff-next").onclick = next;
    bubble().querySelector(".cliff-prev").onclick = prev;
    bubble().querySelector(".cliff-close").onclick = close;
    document.addEventListener("keydown", e => { if (e.key === "Escape" && bubble().classList.contains("on") && !document.querySelector("dialog[open]")) close(); });
    r.classList.toggle("hidden", !enabled());
  }

  return {mount, say, tell, close, enabled, setEnabled, setMode, refresh: () => { cache = {}; }};
})();
