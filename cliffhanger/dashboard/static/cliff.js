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
    if (h < 5) return pick([`It's ${h} a.m., ${n}. Even monkeys sleep. Mostly.`, `Burning the midnight banana, ${n}?`]);
    if (h < 12) return pick([`Morning, ${n}! I've been hanging here all night. Literally.`, `Good morning, ${n}. The rope and I are ready.`]);
    if (h < 18) return pick([`Afternoon, ${n}. Still hanging in there? Same.`, `Hey ${n}. Peak swinging hours. Let's see the numbers.`]);
    return pick([`Evening, ${n}. The rope and I missed you.`, `Hey ${n}. Long day? I've been hanging around all of it.`]);
  }

  function statLines(o, habits) {
    const t = o.totals, s = o.summary, out = [];
    if (!t.breaks && t.active_s < 600) {
      out.push("Nothing much to report yet today. I'm just hanging around.");
      return out;
    }
    if (t.median_settle_s != null)
      out.push(`After a break you take about ${dur(t.median_settle_s)} to settle back in. ` +
        pick(["I take that long to pick which banana.", "Respectable. My record is three days.", "Not bad for a species without a tail."]));
    const a = s.with_cliffhanger.median_settle_s, b = s.without_cliffhanger.median_settle_s;
    if (a != null && b != null) {
      out.push(a < b
        ? `With a cliffhanger you settle in ${dur(a)}. Without one: ${dur(b)}. Leaving yourself hanging works. I'm living proof.`
        : `Cliffhangers aren't speeding you up yet (${dur(a)} vs ${dur(b)}). Try making the next step tiny, like "write one sentence."`);
    }
    if (t.breaks > 0 && t.cliffhangers === 0)
      out.push(`${t.breaks} break${t.breaks > 1 ? "s" : ""} today and zero cliffhangers. You're leaving me hanging, and that's MY job.`);
    else if (t.cliffhangers > 0)
      out.push(`${t.cliffhangers} cliffhanger${t.cliffhangers > 1 ? "s" : ""} left today. Future you says thanks.`);
    if (t.median_switches != null)
      out.push(t.median_switches >= 5
        ? `${t.median_switches} tab switches in the first five minutes back. That's more swinging than I do, and swinging is my whole job.`
        : `Only ${t.median_switches} switch${t.median_switches === 1 ? "" : "es"} after a break. Smooth landing. Ten out of ten, would swing again.`);
    if (t.median_distraction_s > 60)
      out.push(`About ${dur(t.median_distraction_s)} on distractions before you settle. No judgment. I once watched a leaf for an hour.`);
    if (t.back_on_task_pct != null)
      out.push(t.back_on_task_pct >= 50
        ? `You get back to the exact task you left ${Math.round(t.back_on_task_pct)}% of the time. That's a good grip.`
        : `You get back to the task you left ${Math.round(t.back_on_task_pct)}% of the time. A cliffhanger is like tying a knot in the rope so you know where you were.`);
    if (t.longest_block_s > 75 * 60)
      out.push(`${dur(t.longest_block_s)} without a single break. Impressive. Also: stand up, stretch, find a banana.`);
    const unl = (o.by_label || {}).unlabelled || 0;
    if (unl > 1800)
      out.push(`${dur(unl)} of today isn't labelled. Work? Distraction? I'm a monkey, I genuinely can't tell.`);
    for (const h of habits || []) {
      const today = h.days[h.days.length - 1], run = h.stats.current_run;
      if (today && today.done) out.push(`"${h.name}" is done for today. Look at you go.`);
      else if (run >= 2) out.push(`"${h.name}": ${run} days in a row. Don't break the vine.`);
      else if (today && today.tracked) out.push(`"${h.name}" is still waiting for you today. It's been hanging around all day, like me.`);
    }
    if (habits && !habits.length)
      out.push("No habits yet. Tell me one and I'll keep an eye on it. I have two eyes and nothing else to do.");
    return out;
  }

  const PAGE = {
    labels: ["Be honest: YouTube isn't work. Unless it's a calculus video. Then fine, I'll allow it.",
             "Label your apps and I'll know when you're really back to work, not just back on the internet."],
    places: ["Home vs. dorm. Habits love the same place and the same time. Watch which ones fall off when you go home.",
             "Every network gets a code, not a name. I keep secrets. Monkeys are great at secrets."],
    recap: ["Check-in time. Four questions, two minutes, zero bananas required.",
            "Your weekly recap. I read it first. No spoilers, but you'll want to see the habits."],
    settings: ["Deleting your data? Fine. I'll forget everything too. I already forgot where I put my banana.",
               "Dark mode is nice. It's how the jungle looks after 9 p.m."],
    breaks: ["Every break, logged. If you were just reading or watching, tell me 'Still here' and I'll un-break it.",
             "A break is fine. A break without a cliffhanger is a cliff without a hanger."],
    habits: ["A habit sticks when it happens at the same time, in the same place. The 'usual start' number is the one to watch."],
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
    r.querySelector(".cliff-art").onclick = () => bubble().classList.contains("on") ? next() : show(lines[idx] || "Ooh ooh! Click me again.");
    r.querySelector(".cliff-art").onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); next(); } };
    bubble().querySelector(".cliff-next").onclick = next;
    bubble().querySelector(".cliff-close").onclick = close;
    r.classList.toggle("hidden", !enabled());
  }

  return {mount, say, enabled, setEnabled, refresh: () => { cache = {}; }};
})();
