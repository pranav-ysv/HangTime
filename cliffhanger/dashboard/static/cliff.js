/* Cliff, the monkey on the rope.
   He reads out how you're doing in speech bubbles, with jokes. He is always kind: he teases
   the numbers, never the person, and he nudges toward rest when a stretch gets long.
   Click him for the next line. Settings has a switch to hide him. */
"use strict";

const Cliff = (() => {
  let lines = [], idx = 0, cache = {}, hideTimer = null;
  const root = () => document.querySelector("#cliff-mascot");
  const bubble = () => document.querySelector("#cliff-bubble");

  function enabled() { try { return localStorage.getItem("ch-cliff") !== "off"; } catch (e) { return true; } }
  function setEnabled(on) {
    try { localStorage.setItem("ch-cliff", on ? "on" : "off"); } catch (e) {}
    root().classList.toggle("hidden", !on);
    if (!on) close();
  }

  async function get(path) {                       // small 60-second cache so pages stay fast
    const hit = cache[path];
    if (hit && Date.now() - hit.t < 60000) return hit.v;
    const v = await window.chApi(path);
    cache[path] = {t: Date.now(), v};
    return v;
  }

  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const dur = s => window.chDur(s);        // app.js defines it (it loads after this file)

  function greeting(name) {
    const h = new Date().getHours(), n = name ? name.split(" ")[0] : "friend";
    if (h < 5) return pick([`${h} a.m., ${n}? Go to bed.`, `Midnight banana, ${n}?`]);
    if (h < 12) return pick([`Morning, ${n}! Still hanging.`, `Morning, ${n}. Rope's ready.`]);
    if (h < 18) return pick([`Hey ${n}. Hanging in there?`, `Afternoon, ${n}. Peak swinging.`]);
    return pick([`Evening, ${n}. Missed you.`, `Long day, ${n}? Same.`]);
  }

  function statLines(o, habits) {
    const t = o.totals, s = o.summary, out = [];
    if (!t.breaks && t.active_s < 600) {
      out.push("Quiet day. Just hanging around.");
      return out;
    }
    if (t.median_settle_s != null)
      out.push(`${dur(t.median_settle_s)} to refocus. ` +
        pick(["I take that long to pick a banana.", "My record is three days.", "Not bad for no tail."]));
    const a = s.with_cliffhanger.median_settle_s, b = s.without_cliffhanger.median_settle_s;
    if (a != null && b != null) {
      out.push(a < b
        ? `Cliffhanger: ${dur(a)}. Without: ${dur(b)}. Hanging works. I'm proof.`
        : `Cliffhanger ${dur(a)}, without ${dur(b)}. Make the next step tinier.`);
    }
    if (t.breaks > 0 && t.cliffhangers === 0)
      out.push(`${t.breaks} break${t.breaks > 1 ? "s" : ""}, zero cliffhangers. Hanging is MY job.`);
    else if (t.cliffhangers > 0)
      out.push(`${t.cliffhangers} cliffhanger${t.cliffhangers > 1 ? "s" : ""} today. Future you says thanks.`);
    if (t.median_switches != null)
      out.push(t.median_switches >= 5
        ? `${t.median_switches} tab switches after breaks. You out-swing me.`
        : `Only ${t.median_switches} switch${t.median_switches === 1 ? "" : "es"} after breaks. Smooth landing.`);
    if (t.median_distraction_s > 60)
      out.push(`${dur(t.median_distraction_s)} distracted first. I once watched a leaf for an hour.`);
    if (t.back_on_task_pct != null)
      out.push(t.back_on_task_pct >= 50
        ? `Same task ${Math.round(t.back_on_task_pct)}% of the time. Good grip.`
        : `Same task only ${Math.round(t.back_on_task_pct)}% of the time. Tie a knot: leave a cliffhanger.`);
    if (t.longest_block_s > 75 * 60)
      out.push(`${dur(t.longest_block_s)} straight. Go stretch. Find a banana.`);
    const unl = (o.by_label || {}).unlabelled || 0;
    if (unl > 1800)
      out.push(`${dur(unl)} unlabelled. Work or play? I'm a monkey. No idea.`);
    for (const h of habits || []) {
      const today = h.days[h.days.length - 1], run = h.stats.current_run;
      if (today && today.done) out.push(`"${h.name}" done. Look at you go.`);
      else if (run >= 2) out.push(`"${h.name}": ${run}-day streak. Don't break the vine.`);
      else if (today && today.tracked) out.push(`"${h.name}" is still waiting. Hanging around, like me.`);
    }
    if (habits && !habits.length)
      out.push("No habits yet. I've got two eyes and free time.");
    return out;
  }

  const PAGE = {
    labels: ["YouTube isn't work. Unless it's calculus.", "Be honest. I'm watching."],
    places: ["Home habits get lazy. Watch closely.", "Wi-Fi codes, not names. I keep secrets."],
    recap: ["Four questions. Zero bananas required.", "I peeked. No spoilers."],
    settings: ["Delete data? I already forgot my banana.", "Dark mode: jungle after 9 p.m."],
    breaks: ["No cliffhanger? Just a cliff.", "Every break, logged. Even snack ones."],
    habits: ["Same time, same place. That's the trick.", "Streaks are vines. Don't let go."],
  };

  async function build(view, name) {
    const out = [greeting(name)];
    if (PAGE[view]) out.push(pick(PAGE[view]));
    try {
      const [o, h] = await Promise.all([get("/api/overview?days=1"), get("/api/habits?days=7")]);
      out.push(...statLines(o, h));
    } catch (e) { /* signed out or offline: just the jokes */ }
    return out;
  }

  function show(text) {
    const b = bubble();
    b.querySelector(".cliff-text").textContent = text;
    b.querySelector(".cliff-count").textContent = lines.length > 1 ? `${idx + 1} / ${lines.length}` : "";
    b.classList.add("on");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(close, 14000);           // drifts away on its own
  }
  function next() {
    if (!lines.length) return;
    idx = (idx + 1) % lines.length;
    show(lines[idx]);
  }
  function close() { clearTimeout(hideTimer); const b = bubble(); if (b) b.classList.remove("on"); }

  async function say(view, name) {
    if (!enabled()) return;
    lines = await build(view, name);
    idx = view === "overview" ? 0 : 1;                // on other pages, lead with the page's own line
    if (idx >= lines.length) idx = 0;
    show(lines[idx]);
  }

  async function mount() {
    const r = root();
    const svg = await fetch("/static/cliff.svg").then(x => x.text());
    r.querySelector(".cliff-art").innerHTML = svg;
    const art = r.querySelector(".cliff-art");
    const hop = () => { art.classList.remove("hop"); void art.offsetWidth; art.classList.add("hop"); };
    art.addEventListener("animationend", e => { if (e.animationName === "hop") art.classList.remove("hop"); });
    art.onclick = () => { hop(); bubble().classList.contains("on") ? next() : show(lines[idx] || "Ooh ooh!"); };
    r.querySelector(".cliff-art").onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); next(); } };
    bubble().querySelector(".cliff-next").onclick = next;
    bubble().querySelector(".cliff-close").onclick = close;
    r.classList.toggle("hidden", !enabled());
  }

  return {mount, say, enabled, setEnabled, refresh: () => { cache = {}; }};
})();
