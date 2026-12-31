// Shows the run exactly as the server reports it. Every number on screen comes from the API.
const $ = (id) => document.getElementById(id);
const rs = (n) => (n < 0 ? "-Rs " : "Rs ") + Math.abs(Math.round(n)).toLocaleString("en-US");

// Animation follows the device setting until the owner uses the button
let saved = null;
try { saved = localStorage.getItem("motion"); } catch { /* storage is off */ }
let PACE;
function setMotion(on) {
  window.calm = !on;
  PACE = on ? 650 : 0;
  document.documentElement.classList.toggle("calm", !on);
  $("motion").textContent = on ? "Pause" : "Play";
  document.dispatchEvent(new Event("motion"));
}
setMotion(saved ? saved === "on" : !matchMedia("(prefers-reduced-motion: reduce)").matches);
$("motion").onclick = () => {
  setMotion(window.calm);
  try { localStorage.setItem("motion", window.calm ? "off" : "on"); } catch { /* storage is off */ }
};

let businesses = [], runId = null, current = null, lastSeq = 0, source = null;
let queue = [], playing = false, session = 0, planner = "";

// Small DOM helper. Text is always set as text, never as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}
const text = (tag, textContent, className = "") => el(tag, { textContent, className });
const add = (node) => $("story").appendChild(node);

async function api(path, body) {
  const options = body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const response = await fetch("/api" + path, options || {});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(typeof data.detail === "string" ? data.detail : "That did not work. Please check the details and try again.");
    error.problems = data.detail?.problems;
    throw error;
  }
  return data;
}

function showError(message) {
  $("error").textContent = message || "";
  $("error").hidden = !message;
}

// The 3D world draws whatever is in this object. See stage.js.

window.scene = { own: true, name: null, title: "", glow: 1, weeks: [], normal: 0, view: null, rain: false, scan: false, ghosts: [], thaw: 0, stay: null, tag: null, days: null, quiet: 0, gate: "closed", flow: false, burst: 0, raised: 0, map: null };
const VIEW = { lost_customers: "ice", discounts: "tag", quiet_day: "days" };
const SHORT = { discounts: "Losing discount", quiet_day: "Quiet day" };
let fixedBefore = new Set(); // leaks closed earlier in this journey
let working = null; // the leak being fixed now

function setScene(change) {
  Object.assign(window.scene, change);
  document.dispatchEvent(new Event("scene"));
}
function setLeak(id, size) {
  const state = fixedBefore.has(id) ? "fixed" : "open";
  if (id !== "lost_customers") return setScene({ [VIEW[id]]: window.scene[VIEW[id]] || { label: SHORT[id], amount: rs(size), state } });
  if (window.scene.ghosts.length) return;
  const mine = session;
  if (state === "fixed") setScene({ thaw: 1 });
  api(`/businesses/${current.business_id}/lost`).then((list) => {
    if (mine === session) setScene({ ghosts: list.map((g) => ({ ...g, when: shortDay(g.last_order) })) });
  }).catch(() => {}); // the story goes on without them
}
function markLeak(id, state) {
  const leak = window.scene[VIEW[id]];
  if (leak) leak.state = state;
  setScene({});
}
const thaw = (to) => { if (working === "lost_customers") setScene({ thaw: Math.max(window.scene.thaw, to) }); };
const shortDay = (day) => new Date(day + "T00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });

// Ustad Ji's voice: short recorded lines in Hindi and Urdu, with the same words as a caption. Nothing plays until the visitor turns sound on.

const LINES = {
  hello: "Arey arey arey! Fikar na karo bachon! Main hoon Ustad Ji. Sales gir gayi? Main dekhta hoon!", network: "Arey baap re! Itni saari branchein? Chalo, chai mangwao. Ek ek ko dekhta hoon.",
  branch: "Pakar liya! Paison ka chor yahan chhupa baitha tha.", look: "Thehro thehro! Pehle moonchon ko taao dene do. Phir hisaab dekhta hoon.",
  lost: "Haaye haaye! Purane gahak to aise ghayab hue, jaise shaadi mein khana!", deal: "Yeh discount hai, ya khairaat? Saara paisa to yahi kha raha hai!",
  quiet: "Is din to dukaan mein makkhi bhi nahi aati!", rain: "Qasoor baadalon ka hai janab! Paise jeb mein rakho, aur chhatri le lo!",
  ask: "Nuskha tayyar hai! Bas aap haan bolo, warna main hilunga bhi nahi.", yes: "Yeh hui na baat! Chalo, shuru karte hain!",
  won: "Wah wah wah! Dekha Ustad ka kamaal? Gahak wapas!", stop: "Arey yaar! Yeh nuskha to phuss ho gaya. Sach bolta hoon, band karo isay.",
  poke1: "Arey bhai! Gudgudi hoti hai!", poke2: "O bhai sahab! Moonchon ko haath nahi lagana!", poke3: "Hisaab jhoot nahi bolta. Calculator mera yaar hai!",
  poke4: "Pehle doodh patti pilao, phir batata hoon!",
};
const clips = {};
let soundOn = false, ear = null, speaking = null;
function setSound(on) {
  soundOn = on;
  $("sound").textContent = on ? "🔊 Turn sound off" : "🔇 Turn sound on"; // says what a click does, so it cannot be read as "it is on"
  if (!on) speaking?.pause();
  if (on && !ear) {
    try { ear = new AudioContext(); nightAir(); } catch { /* no effects on this device; the voice still works */ }
    for (const name of Object.keys(LINES)) clips[name] = Object.assign(new Audio(`voice/${name}.mp3`), { preload: "auto" });
  }
  if (ear) on ? ear.resume() : ear.suspend();
}
window.speak = (name) => {
  document.dispatchEvent(new CustomEvent("say", { detail: { words: LINES[name], seconds: 1.6 + LINES[name].length * 0.062 } }));
  if (!soundOn) return;
  speaking?.pause();
  speaking = clips[name];
  speaking.currentTime = 0;
  speaking.play().catch((e) => { if (e.name === "NotAllowedError") setSound(false); }); // the browser blocked it, so say so
};
const noise = () => {
  const b = ear.createBuffer(1, ear.sampleRate * 2, ear.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return Object.assign(ear.createBufferSource(), { buffer: b });
};
function nightAir() { // a quiet street at night: low, slow, almost nothing
  const wind = noise(), low = Object.assign(ear.createBiquadFilter(), { type: "lowpass" }), level = ear.createGain();
  wind.loop = true;
  low.frequency.value = 260;
  level.gain.value = 0.02;
  wind.connect(low).connect(level).connect(ear.destination);
  wind.start();
}
window.effect = (kind, force = 1) => { // made here, so nothing has to be downloaded
  if (!soundOn || !ear) return;
  const t = ear.currentTime, out = ear.createGain();
  out.connect(ear.destination);
  const hit = (node, level, fade) => { const g = ear.createGain(); g.gain.setValueAtTime(level * force, t); g.gain.exponentialRampToValueAtTime(0.0001, t + fade); node.connect(g).connect(out); node.start(t); node.stop(t + fade); };
  if (kind === "thud") { const o = ear.createOscillator(); o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(34, t + 0.3); hit(o, 0.55, 0.5); }
  if (kind === "thunder") { const n = noise(), low = Object.assign(ear.createBiquadFilter(), { type: "lowpass" }); low.frequency.setValueAtTime(900, t); low.frequency.exponentialRampToValueAtTime(60, t + 1.8); const g = ear.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 2); n.connect(low).connect(g).connect(out); n.start(t); n.stop(t + 2); }
  if (kind === "coin") [1960, 2640, 3520].forEach((f, i) => { const o = ear.createOscillator(); o.type = "triangle"; o.frequency.value = f * (0.97 + Math.random() * 0.06); hit(o, 0.05 / (i + 1), 0.35 + i * 0.1); });
  if (kind === "boom") { const n = noise(), band = Object.assign(ear.createBiquadFilter(), { type: "bandpass" }); band.frequency.value = 420; const g = ear.createGain(); g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9); n.connect(band).connect(g).connect(out); n.start(t); n.stop(t + 0.9); }
};
$("sound").onclick = () => { setSound(!soundOn); if (soundOn) window.speak("poke4"); };

// The war room: the agent's own findings, in a few words

const lines = [];
let typing = false;
function log(line, bad) {
  lines.push([line, bad]);
  if (!typing) type();
}
async function type() {
  typing = true;
  while (lines.length) {
    const [line, bad] = lines.shift(), item = el("li", { className: bad ? "bad" : "" });
    $("log").append(item);
    while ($("log").children.length > 2) $("log").firstChild.remove();
    for (let i = 1; i <= line.length && !window.calm; i++) {
      item.textContent = line.slice(0, i) + "_";
      await new Promise((r) => setTimeout(r, lines.length > 2 ? 6 : 22));
    }
    item.textContent = line;
  }
  typing = false;
}
const LOG = {
  read_sales: (r) => [`Sales ${r.sales_change_pct}%`, r.sales_change_pct < 0],
  check_weather: (r) => ({ GUILTY: ["Rain theory: confirmed", true], CLEARED: ["Rain theory: rejected"], NO_DROP: ["Rain theory: no drop to explain"] }[r.verdict] || ["Rain theory: no records"]),
  check_lost_customers: (r) => r.count ? [`Lost customers: ${r.count}`, true] : ["Lost customers: none"],
  check_discounts: (r) => r.size ? [`${r.offer}: ${r.margin_pct}% margin`, true] : ["Discounts: safe"],
  check_quiet_days: (r) => r.size ? [`${r.day_name}: too quiet`, true] : ["Quiet days: none"],
  recall_lessons: (r) => [`Lessons recalled: ${r.lessons.length}`],
  rank_leaks: (r) => [r.chosen ? `Target: ${r.leaks.find((x) => x.id === r.chosen).name.toLowerCase()}` : "Target: none"],
  get_segments: (r) => [`Customer groups: ${r.segments.length}`],
  test_easy_fix: (r) => r.fits ? ["Easy fix: fits"] : ["Easy fix: rejected", true],
  compare_targets: () => ["Target group: locked"],
  check_offer: (r) => r.review.passed ? ["Margin check: safe"] : ["Margin check: blocked", true],
  repair_offer: (r) => r.review.passed ? ["Margin check: safe"] : ["Margin check: still blocked", true],
  measure_results: (r) => [`Bought: ${r.offered_bought} of ${r.offered}`],
  judge_offer: (r) => [`Verdict: ${r.decision.toLowerCase()}`, r.decision === "STOP"],
};

// The money being lost: the gap between the two periods, and what that means every second

// The shop's heartbeat: weak while sales are down, strong once an offer has worked
const beat = $("pulse").getContext("2d");
function pulse() {
  const { width: w, height: h } = beat.canvas, now = window.calm ? 0.8 : performance.now() / 1000, force = loss.won !== null ? 1 : 0.45;
  beat.clearRect(0, 0, w, h);
  beat.strokeStyle = "#e6bd70";
  beat.lineWidth = 3;
  beat.lineJoin = "round";
  beat.beginPath();
  for (let x = 0; x <= w; x += 2) {
    const p = (((x / 200 - now * 0.75) % 1) + 1) % 1, bump = (at, wide, high) => high * Math.exp(-(((p - at) / wide) ** 2));
    beat.lineTo(x, h * 0.62 - h * 0.55 * force * (bump(0.3, 0.035, 0.16) - bump(0.42, 0.012, 0.22) + bump(0.46, 0.014, 1) - bump(0.5, 0.014, 0.4) + bump(0.66, 0.05, 0.24)));
  }
  beat.stroke();
}

const loss = { month: 0, since: performance.now(), back: 0, won: null };
function tick() {
  const passed = (performance.now() - loss.since) / 1000, up = window.calm ? 1 : Math.min(1, passed / 2.4);
  $("lost-who").textContent = `${window.scene.view === "map" && company ? company.title : window.scene.own ? "Example shop" : window.scene.title} lost this month`;
  $("lost").textContent = rs(loss.month * (1 - (1 - up) ** 3));
  // Approval stops the loss and runs it back to zero. What really came back is shown only once it is measured.
  const rewind = loss.back ? Math.max(0, 1 - (performance.now() - loss.back) / 3500) : 1, until = loss.back ? (loss.back - loss.since) / 1000 : passed;
  $("lost-now").hidden = !loss.back && loss.won === null;
  $("lost-now").textContent = loss.won !== null ? `${rs(loss.won)} real profit won back` : `Rs ${((loss.month / 28 / 86400) * until * rewind).toFixed(2)} ${loss.back ? "running back" : "gone since you opened this"}`;
  pulse();
  setTimeout(tick, window.calm ? 1000 : up < 1 || loss.back ? 40 : 100);
}

// Start screen

// Puts one business in the 3D street
function visit(b) {
  const sales = b.weeks.map((w) => w.sales), lost = Math.max(0, b.sales_before - b.sales_now);
  setScene({ name: b.business_id, title: b.title, glow: Math.max(0.15, Math.min(1, 1 - 2 * lost / b.sales_before)), weeks: sales, normal: lost ? Math.max(...sales.slice(0, Math.ceil(sales.length / 2))) : 0,
    view: null, rain: false, scan: false, ghosts: [], thaw: 0, stay: null, tag: null, days: null, gate: "closed", flow: false, raised: 0,
    change: `${b.change_pct > 0 ? "+" : ""}${b.change_pct}% sales`, gap: rs(-lost) });
  return lost;
}

function drawBusiness(b) {
  current = b;
  working = null;
  const lost = visit(b);
  Object.assign(loss, { month: lost, since: performance.now(), back: 0, won: null });
  $("counter").hidden = !lost;
  $("log").replaceChildren();
  document.querySelectorAll("#tabs button").forEach((t) => t.setAttribute("aria-pressed", t.dataset.id === b.business_id));
  $("source").textContent = b.company ? "Now visiting " + b.title : b.is_sample ? "Mock data only" : "Your uploaded file";
  $("shop").textContent = b.title;
  const down = b.change_pct < 0;
  $("lead").textContent = b.change_pct === 0 ? "Sales are not growing" : down ? "Sales are down" : "Sales are up";
  $("change").textContent = Math.abs(b.change_pct) + "%";
  $("change").className = "big " + (down ? "bad" : b.change_pct ? "good" : "");
  $("compare").textContent = `From ${rs(b.sales_before)} to ${rs(b.sales_now)} every 4 weeks.`;
  const top = Math.max(...b.weeks.map((w) => w.sales));
  $("chart").style.gridTemplateColumns = `repeat(${b.weeks.length}, minmax(1.75rem, 1fr))`;
  $("chart").replaceChildren(...b.weeks.map((w) => {
    const date = new Date(w.start + "T00:00"), bar = el("i");
    bar.style.animationDelay = b.weeks.indexOf(w) * 70 + "ms";
    bar.style.height = (w.sales / top) * 5.25 + "rem";
    return el("div", {}, text("b", Math.round(w.sales / 1000) + "k"), bar, text("span", date.getDate()),
      text("span", date.toLocaleDateString("en-GB", { month: "short" })));
  }));
  $("chart").setAttribute("aria-label", "Sales by week: " + b.weeks.map((w) => `${w.start} ${rs(w.sales)}`).join(", "));
}

gsap.registerPlugin(ScrollTrigger);

// A feature gets the whole page, with the animation blurred behind it. One button makes it sharp again.

let watching = false; // the visitor asked for the animation beside a feature
function focusPage() {
  const root = document.documentElement.classList, on = root.contains("feature") && !watching;
  $("watch").textContent = on ? "Show animation" : "Hide animation";
  if (root.contains("focus") === on) return;
  root.toggle("focus", on);
  document.dispatchEvent(new Event("focuspage"));
  ScrollTrigger.refresh();
}
function feature(open) {
  document.documentElement.classList.toggle("feature", open);
  $("back").hidden = $("watch").hidden = !open;
  if (!open) watching = false;
  focusPage();
  if (open && !watching) scrollTo(0, 0);
}
$("watch").onclick = () => {
  watching = !watching;
  focusPage();
  if (watching) ($("story").childElementCount ? $("story").lastElementChild : $("start")).scrollIntoView({ block: "start" });
  else scrollTo(0, 0);
};
$("back").onclick = () => {
  reset();
  company = null;
  feature(false);
  history.replaceState(null, "", location.pathname);
  setScene({ own: true, map: null, view: null });
  drawBusiness(businesses.find((b) => b.business_id === "restaurant") || businesses[0]);
  $("choose").scrollIntoView({ block: "start" });
};

function reset() {
  session += 1;
  source?.close();
  $("upload").hidden = true;
  $("start").hidden = false;
  together = null;
  runId = null; lastSeq = 0; queue = []; playing = false; planner = "";
  $("story").replaceChildren();
  $("ask").hidden = $("working").hidden = true;
  $("reply").replaceChildren();
  showError("");
  document.querySelectorAll("#suspects button").forEach((b) => { b.disabled = false; b.setAttribute("aria-pressed", "false"); });
}

function lockSuspect(suspect) {
  document.querySelectorAll("#suspects button").forEach((b) => { b.disabled = true; b.setAttribute("aria-pressed", b.dataset.suspect === suspect); });
}

async function begin(suspect) {
  const mine = session;
  if ($("back").hidden) feature(true);
  lockSuspect(suspect);
  showError("");
  try {
    const run = await api("/runs", { business_id: current.business_id, suspect });
    if (mine !== session) return;
    runId = run.run_id;
    history.replaceState(null, "", "#" + runId);
    listen();
  } catch (error) {
    reset();
    showError(error.message);
  }
}

// Live stream, shown at a readable pace

function listen() {
  source?.close();
  $("working").hidden = false;
  setScene({ scan: true });
  const mine = session;
  let failures = 0;
  source = new EventSource(`/api/runs/${runId}/stream?after=${lastSeq}`);
  for (const type of Object.keys(SHOW)) {
    source.addEventListener(type, (e) => {
      if (mine !== session) return;
      failures = 0;
      const seq = Number(e.lastEventId);
      if (seq <= lastSeq) return;
      lastSeq = seq;
      queue.push([type, JSON.parse(e.data)]);
      play();
    });
  }
  source.addEventListener("done", () => { source.close(); queue.push(["finished", {}]); play(); });
  source.onerror = () => {
    if (mine !== session) return;
    if (source.readyState === EventSource.CLOSED || ++failures > 3) {
      source.close();
      $("working").hidden = true;
      setScene({ scan: false });
      showError("The connection dropped. Refresh the page to continue this run.");
    }
  };
}

async function play() {
  if (playing) return;
  playing = true;
  const mine = session;
  while (queue.length && mine === session) {
    const [type, data] = queue.shift();
    show(type, data);
    if (type !== "step_started" && type !== "finished") {
      $("story").lastElementChild?.scrollIntoView({ block: "nearest", behavior: PACE ? "smooth" : "auto" });
      await new Promise((r) => setTimeout(r, PACE));
    }
  }
  if (mine === session) playing = false;
}

// What each tool found, in one line. The second value marks a problem.

const offerName = (s) => s.discount_pct ? `${s.discount_pct}% off${s.gift ? " plus a " + s.gift_name : ""}` : `A ${s.gift_name}, no discount`;

const FOUND = {
  read_sales: (r) => [`Sales ${rs(r.sales_before)} to ${rs(r.sales_after)}. Profit after goods ${rs(r.profit_before)} to ${rs(r.profit_after)}`],
  check_weather: (r) => ({
    GUILTY: [`Rain explains ${r.rain_pct}% of the drop`, true], CLEARED: [`Rain explains only ${r.rain_pct}% of the drop`],
    NO_DROP: ["Daily sales have not dropped"], CANNOT_TELL: ["Not enough weather records to tell"],
    NO_RECORDS: ["This file has no weather records"],
  }[r.verdict]),
  check_lost_customers: (r) => r.count ? [`${r.count} customers never came back. They spent ${rs(r.size)}`, true] : ["Nobody has quietly left"],
  check_discounts: (r) => r.size ? [`${r.offer}: ${r.discount_pct}% off leaves a ${r.margin_pct}% margin`, true] : ["No running discount breaks your margin"],
  check_quiet_days: (r) => r.size ? [`${r.day_name} sells ${rs(r.average)}. A typical day sells ${rs(r.typical)}`, true] : [r.note || "No day is unusually quiet"],
  recall_lessons: (r) => [`${r.lessons.length} so far: ${r.lessons.filter((x) => x.decision === "KEEP").length} worked, ${r.lessons.filter((x) => x.decision !== "KEEP").length} did not`],
  rank_leaks: (r) => [r.chosen ? `Next to fix: ${r.leaks.find((x) => x.id === r.chosen).name.toLowerCase()}. I will try ${r.approach === "gift" ? "a gift, not a discount" : "a discount that fits your limits"}` : "Nothing here that your money should fix"],
  get_segments: (r) => [r.segments.map((g) => `${g.customers} ${g.name.toLowerCase()}`).join(", ")],
  test_easy_fix: (r) => r.fits ? [`${r.idea}: fits your limits`] : [`${r.idea}? No: ${r.broken.join(", and ")}`, true],
  compare_targets: (r) => [r.options.map((o) => `${o.name}: ${o.customers} people, about ${rs(o.possible_cost)}`).join(". ") + ". Chosen: the first group"],
  check_offer: (r) => [`${offerName(r.summary)}: ${r.review.passed ? "passed every check" : "blocked"}`, !r.review.passed],
  repair_offer: (r) => [`${offerName(r.summary)}, minimum bill ${rs(r.summary.min_bill)}: ${r.review.passed ? "passed every check" : "still blocked"}`, !r.review.passed],
  measure_results: (r) => [`${r.offered_bought} of ${r.offered} bought with the offer. ${r.held_bought} of ${r.held} bought without it`],
  judge_offer: (r) => [{ KEEP: "Keep it", NARROW: "Keep it only where it works", STOP: "Stop it" }[r.decision], r.decision === "STOP"],
};

const writer = (by) => text("p", by === "Gemini" ? "Explained by Gemini. Numbers calculated by code." : "Built-in wording. Numbers calculated by code.", "by");

function bars(rows) {
  const top = Math.max(...rows.map((r) => r.value), 1);
  return el("div", { className: "bars" }, ...rows.map((r) => {
    const fill = el("i");
    fill.style.width = Math.max(0, (100 * r.value) / top) + "%";
    return el("div", { className: r.grey ? "grey" : "" },
      el("div", { className: "label" }, text("span", r.label), text("b", r.shown ?? rs(r.value))), el("div", { className: "bar" }, fill));
  }));
}

function groupTable(caption, head, rows) {
  return el("div", { className: "scroll" }, el("table", {}, text("caption", caption),
    el("thead", {}, el("tr", {}, ...head.map((h) => text("th", h)))),
    el("tbody", {}, ...rows.map((r) => el("tr", {}, ...r.map((c) => text("td", c)))))));
}

const SHOW = {
  step_started(d) {
    if (d.tool === "check_weather") setScene({ rain: true });
    const item = el("li", {}, text("h3", d.title), text("p", d.reason, "why"));
    item.dataset.step = d.step;
    // Name the planner once, and again only if it changes.
    if (d.planner !== planner) item.prepend(text("p", "Steps chosen by: " + d.planner, "by"));
    planner = d.planner;
    const last = $("story").lastElementChild;
    (last?.classList.contains("steps") ? last : add(el("ol", { className: "steps" }))).append(item);
  },
  step_finished(d) {
    const item = document.querySelector(`li[data-step="${d.step}"]`), [found, problem] = FOUND[d.tool](d.result);
    item.classList.add(problem ? "found" : "done");
    const leak = { check_lost_customers: "lost_customers", check_discounts: "discounts", check_quiet_days: "quiet_day" }[d.tool];
    log(...LOG[d.tool](d.result));
    if (d.result.clue?.ended) log("Offer expired " + shortDay(d.result.clue.ended), true);
    if (d.tool === "check_quiet_days" && d.result.size) setScene({ quiet: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].indexOf(d.result.day_name) });
    if (leak && d.result.size) { setLeak(leak, d.result.size); setScene({ view: VIEW[leak] }); }
    if (d.tool === "read_sales") setScene({ view: "sales" });
    if (d.tool === "check_weather") setScene({ view: "sales", rain: d.result.verdict === "GUILTY" });
    if (d.tool === "rank_leaks") { working = d.result.chosen; setScene({ view: VIEW[working] || "sales", rain: false }); }
    // The ice melts as the campaign is built
    thaw({ get_segments: 0.2, test_easy_fix: 0.4, compare_targets: 0.6, check_offer: 0.8, repair_offer: 0.8 }[d.tool] || 0);
    item.append(text("p", found, "out"));
    if (d.tool === "get_segments") add(el("details", { className: "more" }, text("summary", "See the customer groups"), groupTable("Your three customer groups, spending in rupees",
      ["Group", "People", "Before", "Now"], d.result.segments.map((g) => [g.name, g.customers, g.spent_before.toLocaleString("en-US"), g.spent_after.toLocaleString("en-US")]))));
  },
  verdict(d) {
    const sized = d.leaks.filter((x) => x.size);
    working = d.chosen;
    sized.forEach((x) => setLeak(x.id, x.size));
    setScene({ rain: d.why === "weather", view: VIEW[d.chosen] || "sales" });
    if (d.why === "weather") log("Cause: the weather", true);
    const line = d.why === "weather" ? "rain" : { lost_customers: "lost", discounts: "deal", quiet_day: "quiet" }[d.chosen];
    if (line) window.speak(line);
    add(el("section", { className: "card verdict" }, text("h2", d.headline), d.guess ? text("p", d.guess.text) : null, text("p", d.explanation),
      sized.length ? bars(sized.map((x) => ({ label: x.name, value: x.size }))) : null,
      sized.length ? text("p", "Leak size every 4 weeks. Not all of it can be won back.", "by") : null, writer(d.written_by), d.chosen ? timeMachine(d.chosen) : null));
  },
  blocked(d) {
    setScene({ gate: "closed" });
    add(el("section", { className: "card blocked" }, text("h2", "Margin Guardian blocked my offer"), ...d.reasons.map((r) => text("p", r))));
  },
  offer(d) {
    if (d.by_owner) clearControls();
    thaw(1);
    setScene({ view: "gate", gate: "waiting" });
    log("Waiting for the owner");
    window.speak("ask");
    const input = el("input", { required: true, maxLength: 200, autocomplete: "off", placeholder: "15% se zyada nahi, budget 40 hazar" });
    input.setAttribute("aria-label", "Your own limits");
    const refuse = el("form", { className: "refuse" }, text("label", "Not happy? Say it your way, in English or Roman Urdu"),
      el("div", { className: "row" }, input, el("button", { textContent: "Change it" })));
    const approve = el("button", { type: "button", className: "primary", textContent: "Approve and open the gate" });
    refuse.onsubmit = (e) => { e.preventDefault(); decide(card, "refuse", { text: input.value }); };
    approve.onclick = () => decide(card, "approve", { plan_version: d.plan_version });
    const card = el("section", { className: "card gate" }, text("h2", d.headline), text("p", d.explanation),
      el("ul", { className: "checks" }, ...d.checks.filter((c) => c.id !== "unchanged").map((c) => el("li", {},
        text("span", c.passed ? "✓" : "✗", c.passed ? "good" : "bad"), text("span", `${c.rule}: ${c.actual}`)))),
      d.by_owner ? text("p", "Your own offer. It passed every check.", "by") : writer(d.written_by), rehearsal(), d.summary.discount_pct ? ownOffer(d.summary) : "", el("div", { className: "decide" }, text("p", "The gate is locked. Nothing starts until you approve.", "locked"), el("div", { className: "actions" }, approve), refuse));
    add(card);
  },
  no_offer(d) { add(el("section", { className: "card" }, text("p", d.text))); },
  refused(d) {
    clearControls();
    log("Owner said no: new limits", true);
    setScene({ gate: "closed", view: VIEW[working] || "gate" });
    add(el("div", { className: "owner" }, text("p", `“${d.words}”`), text("p", `Understood: ${d.understood.join(", ")}`),
      text("p", `Read by ${d.read_by === "Gemini" ? "Gemini" : "built-in rules"}. Kept: ${d.kept.join(", ").toLowerCase()}`, "by")));
  },
  approved(d) {
    clearControls();
    markLeak(working, "testing");
    thaw(1);
    log("Owner approved: gate open");
    window.speak("yes");
    const paper = [...document.querySelectorAll(".gate")].at(-1);
    if (paper) paper.append(text("p", "Manzoor", "stamp"));
    setScene({ view: "gate", gate: "open", flow: true });
    loss.back = performance.now();
    add(el("section", { className: "card" }, text("h2", "The offer is live"), text("p", d.text)));
    liveControls();
  },
  time_passed(d) { setScene({ view: VIEW[working] || "shop" }); clearControls(); add(text("p", d.text, "passed")); },
  result(d) {
    const m = d.measured, labels = { KEEP: "good", NARROW: "", STOP: "bad" };
    const card = el("section", { className: "card result" }, text("h2", d.headline, labels[d.decision]),
      bars([{ label: "What the offer seemed to earn", value: m.profit }, { label: d.action === "reprice" ? "What the old deal would have earned" : "What would have come anyway", value: m.expected, grey: true }]),
      el("div", { className: "truth" }, text("span", "Real extra profit"), text("strong", rs(m.extra_profit), m.extra_profit > 0 ? "good" : "bad")),
      text("p", d.explanation),
      el("details", {}, text("summary", "See who bought"), groupTable("Who bought", ["Group", d.action === "reprice" ? "New deal" : "Offer", d.action === "reprice" ? "Old deal" : "No offer", "Real extra"], m.parts.map((p) => [p.label, p.offered_pct + "%", p.held_pct + "%", rs(p.extra)]))),
      writer(d.written_by));
    add(card);
    if (working === "lost_customers") setScene({ stay: m.offered ? m.offered_bought / m.offered : 0 });
    setScene({ view: VIEW[working] || "shop", burst: window.scene.burst + (d.decision === "KEEP" ? 1 : 0) });
    if (m.extra_profit > 0) {
      loss.won = m.extra_profit;
      setScene({ raised: Math.min(5, window.scene.raised + 1) });
    } else setScene({ flow: false });
    markLeak(working, d.decision === "STOP" ? "open" : d.status === "RUNNING" ? "testing" : "fixed");
    if (d.status === "RUNNING") liveControls();
    window.speak(d.decision === "STOP" ? "stop" : m.extra_profit > 0 ? "won" : "poke3");
    if (d.decision !== "STOP" && m.extra_profit > 0 && current.company) moreBranches(card);
  },
  report(d) {
    setScene({ view: VIEW[d.next?.same_leak ? working : null] || "shop", gate: "closed", flow: false });
    const next = d.next && (d.next.same_leak ? "The leak is still open. Next time I will try a gift, not a discount."
      : `Next leak: ${d.next.name.toLowerCase()}, ${rs(d.next.size)} every 4 weeks.`);
    const go = el("button", { type: "button", className: "primary", textContent: d.next ? (d.next.same_leak ? "Try it another way" : "Fix the next leak") : "Look for more leaks" });
    go.onclick = () => keepGoing(go);
    add(el("section", { className: "card notes" }, text("h2", "What I learned"), text("p", d.text), next ? text("p", next) : null,
      d.simulated ? text("p", "The weeks were simulated. Upload your own business to judge offers on real sales.", "by") : null,
      el("div", { className: "actions" }, go), el("p", { className: "by" }, el("a", { href: `/api/runs/${runId}/evidence`, download: "ustad_ji_evidence.json", textContent: "Download the full evidence" }), " Every step, reason and number, sealed so that any later change can be seen.")));
  },
  stopped(d) {
    clearControls();
    log("Owner stopped the offer", true);
    setScene({ gate: "closed", view: "gate" });
    markLeak(working, "open");
    const go = el("button", { type: "button", textContent: "Move to the next leak" });
    go.onclick = () => keepGoing(go);
    add(el("div", { className: "owner" }, text("p", d.text)));
    add(el("div", { className: "actions" }, go));
  },
  fallback(d) { add(text("p", d.text, "error")); },
};
const show = (type, data) => type === "finished" ? finished() : SHOW[type]?.(data);
const finished = () => { $("working").hidden = true; openAsk(["Agar 30% discount doon to?", "Mere best gahak kaun hain?", "Which day is weakest?"]); setScene({ scan: false }); };
const clearControls = () => document.querySelectorAll(".decide, .own, .live, .rehearse:not(.ran)").forEach((n) => n.remove());

// A company with many branches. The page sends the steps already done and the server does the next one, so a refresh loses nothing.

let companies = [], company = null; // the company on the model table
const big = (n) => `Rs ${(n / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1 })} million`;
const KIND = { lost_customers: "Customers who left", discounts: "A losing discount", quiet_day: "A day too quiet" };
const SAME = { lost_customers: (n) => `${n} regular customers stopped coming`, discounts: (n) => `${n} is losing money`, quiet_day: (n) => `${n}s are too quiet` };

function drawCompanies() {
  $("companies").replaceChildren(...companies.map((c) => {
    const card = el("button", { type: "button", onclick: () => openCompany(c.company_id) }, text("b", c.title), text("span", big(c.sales_after), "figure"),
      text("span", `${c.kind}, ${c.branches} branches`), text("span", `${c.sales_change_pct > 0 ? "+" : ""}${c.sales_change_pct}% in 4 weeks`));
    card.dataset.id = c.company_id;
    return card;
  }));
}

async function openCompany(id) {
  reset();
  const mine = session;
  try {
    company = await api("/companies/" + id);
  } catch (error) {
    return showError(error.message);
  }
  if (mine !== session) return;
  $("start").hidden = true;
  feature(true);
  history.replaceState(null, "", "#c-" + id);
  Object.assign(loss, { month: Math.max(0, company.sales_before - company.sales_after), since: performance.now(), back: 0, won: null });
  $("counter").hidden = !loss.month;
  $("log").replaceChildren();
  setScene({ view: "map", rain: false, ghosts: [], gate: "closed", flow: false, map: { id, title: company.title, branches: company.map, marks: {}, sweep: 0, pick: null } });
  const go = el("button", { type: "button", className: "primary", textContent: `Check all ${company.branches} branches` });
  const card = el("section", { className: "card company" }, text("h2", company.title), text("p", "An invented company with mock data.", "by"),
    el("div", { className: "facts" }, ...[[big(company.sales_after), "sales in 4 weeks"], [`${company.sales_change_pct}%`, "change in sales"], [company.branches, `branches in ${new Set(company.map.map((b) => b.city)).size} cities`], [company.sales_rows.toLocaleString("en-US"), "sales in the files"]]
      .map(([n, what]) => el("p", {}, text("b", n), text("span", what)))),
    text("p", "Each tower is one branch. Its height is its sales.", "beside"), text("p", "Which branch needs help first?"), el("div", { className: "actions" }, go));
  go.onclick = () => { go.parentElement.remove(); scanCompany(); };
  add(card);
  ScrollTrigger.refresh();
  $("story").scrollIntoView({ block: "start", behavior: PACE ? "smooth" : "auto" });
  window.speak("network");
}

const mark = (list, state) => setScene({ map: { ...window.scene.map, marks: { ...window.scene.map.marks, ...Object.fromEntries(list.map((b) => [b.branch_id, state])) } } });
const place = (b) => `${b.area}, ${b.city}`;
const OFFICE = {
  read_network(r) {
    log(`${r.branches} branches read: ${r.falling} falling`, true);
    return [`Sales ${big(r.sales_before)} to ${big(r.sales_after)}. Profit after goods ${big(r.profit_before)} to ${big(r.profit_after)}. ${r.falling} branches fell more than 5%.`, false];
  },
  test_shared_cause(r) {
    mark(r.worst, "down");
    log(r.shared ? "Cause: the whole company" : "Whole company theory: rejected", r.shared);
    return [r.shared ? `${r.falling} of ${r.branches} branches are falling, so the cause is shared` : `The typical branch changed by ${r.typical_change_pct}%, so it is not the whole company. ${r.falling} branches lost ${big(r.lost_in_falling)}`, r.shared];
  },
  excuse_rain(r) {
    mark(r.excused, "rain");
    r.excused.forEach((b) => log(`${b.city}: only rain`));
    return [r.excused.length ? `${r.excused.map((b) => `${place(b)} (${b.change_pct}%)`).join(" and ")}: rain explains it. No money for these` : "No branch can blame the rain", false];
  },
  map_leaks(r) {
    log(`Leaking branches: ${r.branches}`, true);
    return [`${r.branches} branches leak ${big(r.size)} every 4 weeks. ${r.kinds.map((k) => `${KIND[k.leak]}: ${k.branches}`).join(". ")}. ${r.healthy} are healthy`, true];
  },
  choose_branch(r) {
    mark(r.ranking, "leak");
    if (r.chosen) { setScene({ map: { ...window.scene.map, pick: { id: r.chosen.branch_id, lines: [rs(r.chosen.size), `leaking in ${r.chosen.area}`] } } }); log(`Go to: ${r.chosen.area}, ${r.chosen.city}`, true); }
    return [r.chosen ? `${place(r.chosen)}: ${SAME[r.chosen.leak](r.chosen.detail)}. Just ${r.half_in} branches hold ${r.half_in_pct}% of the leak` : "No branch needs money", Boolean(r.chosen)];
  },
};

async function scanCompany() {
  const mine = session, id = company.company_id, done = [];
  $("working").hidden = false;
  setScene({ scan: true, map: { ...window.scene.map, sweep: 1 } });
  let last = "";
  const list = add(el("ol", { className: "steps" }));
  try {
    while (mine === session) {
      const answer = await api(`/companies/${id}/step`, { done });
      if (mine !== session) return;
      if (answer.verdict) { officeVerdict(answer.verdict); break; }
      const s = answer.step, [found, problem] = OFFICE[s.tool](s.result);
      done.push(s.tool);
      list.append(el("li", { className: problem ? "found" : "done" }, s.planner !== last ? text("p", "Steps chosen by: " + s.planner, "by") : null, text("h3", s.title), text("p", s.reason, "why"), text("p", found, "out")));
      last = s.planner;
      list.lastElementChild.scrollIntoView({ block: "nearest", behavior: PACE ? "smooth" : "auto" });
      await new Promise((r) => setTimeout(r, PACE * 2.4));
    }
  } catch (error) {
    if (mine === session) showError(error.message);
  }
  if (mine === session) { $("working").hidden = true; setScene({ scan: false }); }
}

function officeVerdict(v) {
  const best = v.choice.chosen;
  const card = el("section", { className: "card verdict" }, text("h2", v.headline), text("p", v.text),
    bars(v.choice.ranking.map((b) => ({ label: place(b), value: b.size, grey: b.branch_id !== best?.branch_id }))), text("p", "Leak size every 4 weeks. Not all of it can be won back.", "by"), writer(v.written_by));
  if (best) {
    const go = el("button", { type: "button", className: "primary", textContent: `Visit ${best.area}, ${best.city}` });
    go.onclick = () => visitBranch(best.branch_id, go);
    card.append(el("div", { className: "actions" }, go));
    window.speak("branch");
  }
  add(card);
  openAsk(["Karachi ki sab se achi branch?", "Which branch is falling the most?", "Kaunsa shehr sab se acha hai?"]);
  card.scrollIntoView({ block: "nearest", behavior: PACE ? "smooth" : "auto" });
}

async function visitBranch(id, button) {
  button.disabled = true;
  try {
    const b = await api("/businesses/" + id);
    open(b);
    $("start").scrollIntoView({ block: "start", behavior: PACE ? "smooth" : "auto" });
    window.speak("look");
  } catch (error) {
    button.disabled = false;
    showError(error.message);
  }
}

// What worked in one branch is tested in the next, never copied blindly
function moreBranches(card) {
  const mine = session;
  api(`/companies/${current.company}/after/${current.business_id}`).then((r) => {
    if (mine !== session || !r.branches.length) return;
    const box = el("div", { className: "more" }, text("h2", `${r.branches.length} more ${r.branches.length === 1 ? "branch has" : "branches have"} the same leak`),
      text("p", `Together they leak ${big(r.size)} every 4 weeks. Test this offer there next. A branch can react differently, so I never copy it without a test.`), bars(r.branches.slice(0, 4).map((b) => ({ label: place(b), value: b.size }))));
    const go = el("button", { type: "button", textContent: `Visit ${r.branches[0].area}, ${r.branches[0].city}` });
    go.onclick = () => visitBranch(r.branches[0].branch_id, go);
    box.append(el("div", { className: "actions" }, go));
    card.append(box);
  }).catch(() => {});
}

// One campaign for several shops that share a budget. The server does one step for each call, and the page shows it.

let together = null; // { id, seen }: the campaign on screen

async function startTogether(budget) {
  reset();
  $("start").hidden = true;
  const mine = session;
  try {
    const state = await api("/bazaars", { shops: ["restaurant", "salon", "clothing"], budget });
    if (mine !== session) return;
    openTogether(state);
    workTogether(state);
  } catch (error) {
    $("start").hidden = false;
    showError(error.message);
  }
}

function openTogether(state) {
  together = { id: state.bazaar_id, seen: 0 };
  feature(true);
  history.replaceState(null, "", "#s-" + state.bazaar_id);
  const shops = state.shops.map((s) => businesses.find((b) => b.business_id === s.shop)).filter(Boolean);
  loss.month = shops.reduce((sum, b) => sum + Math.max(0, b.sales_before - b.sales_now), 0);
  Object.assign(loss, { since: performance.now(), back: 0, won: null });
  $("counter").hidden = !loss.month;
  $("log").replaceChildren();
  ScrollTrigger.refresh();
}

async function workTogether(state) {
  const mine = session;
  $("working").hidden = false;
  setScene({ scan: true });
  try {
    await showTogether(state);
    while (mine === session && ["EXAMINING", "PLANNING"].includes(state.status)) {
      state = await api(`/bazaars/${together.id}/step`, {});
      if (mine !== session) return;
      await showTogether(state);
    }
  } catch (error) {
    if (mine === session) showError(error.message + " Refresh the page to continue.");
  }
  if (mine === session) { $("working").hidden = true; setScene({ scan: false }); }
}

async function showTogether(state, pace = PACE) {
  const mine = session;
  for (const e of state.events) {
    if (e.seq <= together.seen) continue;
    together.seen = e.seq;
    TOGETHER[e.type]?.(e.data);
    if (!pace) continue;
    $("story").lastElementChild?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    await new Promise((r) => setTimeout(r, pace * (e.data.tool === "examine_shop" ? 3 : 1.5)));
    if (mine !== session) return;
  }
  if (!["EXAMINING", "PLANNING"].includes(state.status)) drawProof(state.checklist);
}

async function actTogether(card, action, body) {
  const buttons = card.querySelectorAll("button"), mine = session;
  buttons.forEach((b) => (b.disabled = true));
  showError("");
  try {
    const state = await api(`/bazaars/${together.id}/${action}`, body);
    if (mine === session) workTogether(state);
  } catch (error) {
    showError(error.message);
  }
  buttons.forEach((b) => (b.disabled = false));
}

const people = (n) => `${n} people`;
const WRONG = {
  lost_customers: (r) => `${r.detail.count} customers stopped coming`,
  discounts: (r) => `${r.detail.offer} leaves only a ${r.detail.margin_pct}% margin`,
  quiet_day: (r) => `${r.detail.day_name}s are too quiet`,
};

const STEP = {
  examine_shop(r) {
    const b = businesses.find((x) => x.business_id === r.shop);
    if (b) { visit(b); setScene({ own: false, view: "shop", scan: true }); }
    const rain = r.weather === "CLEARED" ? `Rain explains only ${r.rain_pct}% of the drop, so I rejected that clue. ` : "";
    log(`${r.shop_title}: ${r.leak ? r.leak_name.toLowerCase() : "nothing to fix"}`, Boolean(r.leak));
    if (rain) log("Rain theory: rejected");
    if (r.deal?.blocked.length) log(`${r.shop_title}: ${r.deal.blocked[0].discount_pct}% off blocked`, true);
    const lines = [`${rain}${r.leak ? `${WRONG[r.leak](r)}. That leak is ${rs(r.size)} every 4 weeks.` : "No leak here is worth your money."}`];
    if (r.deal?.blocked.length) lines.push(`${r.deal.blocked[0].discount_pct}% off was blocked. ${r.deal.blocked[0].rule}, and this left ${r.deal.blocked[0].actual}. I will use ${r.deal.discount_pct}%.`);
    const table = el("details", {}, text("summary", "See its three customer groups"), groupTable("Customer groups", ["Group", "People"], r.segments.map((g) => [g.name, g.customers])),
      r.leak ? text("p", `Target: ${people(r.target)}. Lost profit for each: ${rs(r.stake)} every 4 weeks.`, "by") : null);
    return [lines, table, Boolean(r.leak)];
  },
  split_budget(r) {
    setScene({ view: "sales" });
    log(`${r.name}: reaches ${rs(r.reach)}`);
    const names = Object.fromEntries(businesses.map((b) => [b.business_id, b.title]));
    return [[Object.entries(r.shops).map(([s, x]) => `${names[s] || s}: ${x.invited ? `${people(x.invited)}, up to ${rs(x.max_cost)}` : "left out"}`).join(". ")], null, false];
  },
  compare_plans(r) {
    log(`Ruled out: ${r.plans[r.ruled_out].name.toLowerCase()}`, true);
    return [[`${r.plans[r.chosen].name} reaches ${rs(r.more_reach)} more lost profit. ${r.plans[r.ruled_out].name} is ruled out.`], null, false];
  },
  check_plan(r) {
    log(r.passed ? "Margin check: safe" : "Margin check: blocked", !r.passed);
    return [[r.passed ? `Every part passed. Together they can cost at most ${rs(r.max_cost)} of ${rs(r.budget)}` : "This plan breaks a rule"], null, !r.passed];
  },
};

function drawProof(list) {
  $("proof")?.remove();
  const card = el("section", { className: "card", id: "proof" }, text("h2", "Checked against the brief"),
    text("p", "What Merchant Growth asks an agent to do, and where this campaign did it.", "by"),
    el("ul", { className: "proof" }, ...list.map((c) => el("li", {}, text("span", c.done ? "[x]" : "[ ]"), el("div", {}, text("b", c.rule), text("span", c.evidence, "by"))))));
  add(card);
}
const retire = () => { $("proof")?.remove(); document.querySelectorAll(".shared .primary, .shared form, .live").forEach((n) => n.remove()); };

const TOGETHER = {
  step(d) {
    const [found, more, problem] = STEP[d.tool](d.result), item = el("li", { className: problem ? "found" : "done" }, text("h3", d.title), text("p", d.reason, "why"),
      ...found.map((line) => text("p", line, "out")), more);
    if (d.planner !== planner && d.planner !== "The only step left") { item.prepend(text("p", "Steps chosen by: " + d.planner, "by")); planner = d.planner; }
    const last = $("story").lastElementChild;
    (last?.classList.contains("steps") ? last : add(el("ol", { className: "steps" }))).append(item);
  },
  plan(d) {
    retire();
    setScene({ view: "gate", gate: "waiting", flow: false });
    log(`Plan ${d.round}: waiting for every shop`);
    const part = (p) => {
      if (p.sits_out) return el("div", { className: "part" }, text("h3", p.title), text("p", `Sits out: ${p.sits_out}.`));
      const box = el("div", { className: "part" }, text("h3", p.title), text("p", `${p.discount_pct}% off, up to ${rs(p.cap)}, on bills of ${rs(p.min_bill)} or more${p.day_name ? `, ${p.day_name}s only` : ""}.`),
        text("p", `${people(p.invited)} invited, ${p.held_back} held back to compare. Costs at most ${rs(p.max_cost)}. Each rupee reaches Rs ${p.return.toFixed(2)} of lost profit.`, "by"));
      box.dataset.shop = p.shop;
      if (p.approved) box.append(text("p", "Manzoor", "stamp"));
      else {
        const yes = el("button", { type: "button", className: "primary", textContent: `${p.title} approves` });
        yes.onclick = () => actTogether(box, "approve", { shop: p.shop, fingerprint: p.fingerprint });
        box.append(yes);
      }
      return box;
    };
    const said = el("input", { required: true, maxLength: 200, autocomplete: "off", placeholder: "Salon: 15% se zyada nahi" });
    said.setAttribute("aria-label", "What a shop or the organiser says");
    const example = "The salon says nothing above 15%. Budget is now 40,000.";
    const form = el("form", { className: "refuse" }, text("label", "Does a shop refuse, or has the budget changed?"),
      el("div", { className: "row" }, said, el("button", { textContent: "Change it" })),
      d.round === 1 ? el("button", { type: "button", className: "link", textContent: "Use the example from the brief", onclick: () => { said.value = example; said.focus(); } }) : null);
    const card = el("section", { className: "card shared" }, text("h2", d.round === 1 ? "One campaign, one budget" : "The new plan"),
      d.changed ? el("div", {}, text("p", "What changed", "lead"), el("ul", { className: "what" }, ...d.changed.changed.map((x) => el("li", {}, text("span", ">"), text("span", x))))) : null,
      d.changed?.same.length ? text("p", `Exactly the same: ${d.changed.same.join(", ")}. An approval already given still counts.`) : null,
      text("p", d.explanation),
      bars([{ label: d.name, value: d.reach }, { label: `${d.ruled_out}, ruled out`, value: d.other_reach, grey: true }]),
      text("p", "Lost profit that an offer is put in front of. It is not a forecast of what comes back.", "by"), writer(d.written_by),
      ...d.parts.map(part), form);
    form.onsubmit = (e) => { e.preventDefault(); actTogether(form, "change", { text: said.value }); };
    add(card);
  },
  changed(d) {
    retire();
    log("A shop said no: new limits", true);
    setScene({ gate: "closed" });
    add(el("div", { className: "owner" }, text("p", `“${d.words}”`), text("p", `Understood: ${d.understood.join(". ")}`),
      text("p", `Read by ${d.read_by === "Gemini" ? "Gemini" : "built-in rules"}. Kept: ${d.kept.join(", ").toLowerCase()}`, "by")));
  },
  approved(d) {
    const box = [...document.querySelectorAll(`.part[data-shop="${d.shop}"]`)].at(-1);
    box?.querySelector("button")?.remove();
    box?.append(text("p", "Manzoor", "stamp"));
    log(`${d.title}: approved`);
  },
  launched(d) {
    retire();
    setScene({ view: "gate", gate: "open", flow: true });
    loss.back = performance.now();
    const box = el("section", { className: "live" }), next = el("button", { type: "button", className: "primary", textContent: "Let 2 weeks pass (simulated)" });
    next.onclick = () => actTogether(box, "next", {});
    box.append(el("div", { className: "actions" }, next));
    add(el("section", { className: "card" }, text("h2", "All three shops are in"), text("p", d.text)));
    add(box);
  },
  results(d) {
    retire();
    add(text("p", "Two weeks pass (simulated)", "passed"));
    const won = d.shops.filter((s) => s.extra_profit > 0).length;
    setScene({ view: "shop", gate: "closed", flow: false, raised: Math.min(5, won * 2) });
    if (d.extra_profit > 0) loss.won = d.extra_profit;
    log(`Real extra profit: ${rs(d.extra_profit)}`, d.extra_profit <= 0);
    const says = { KEEP: "Keep it", NARROW: "Keep it where it works", STOP: "Stop it" };
    add(el("section", { className: "card result" }, text("h2", d.extra_profit > 0 ? "The bazaar earned more." : "This campaign did not pay."),
      el("div", { className: "truth" }, text("span", "Real extra profit, all shops together"), text("strong", rs(d.extra_profit), d.extra_profit > 0 ? "" : "bad")),
      text("p", d.text),
      groupTable("Shop by shop", ["Shop", "Offer", "No offer", "Real extra"], d.shops.map((s) => [`${s.title}. ${says[s.decision]}`, `${s.offered_bought} of ${s.offered}`, `${s.held_bought} of ${s.held}`, rs(s.extra_profit)])),
      text("p", `Given away: ${rs(d.spent)} of the ${rs(d.budget)} budget. Numbers calculated by code.`, "by")));
  },
  no_plan(d) { add(el("section", { className: "card" }, text("p", d.text))); },
  fallback(d) { add(text("p", d.text, "error")); },
};
$("together").onsubmit = (e) => { e.preventDefault(); startTogether(Number($("shared").value)); };

// The journey: every offer so far, including the ones that failed

function drawJourney(journey) {
  if (!journey.stops.length) return;
  setScene({ raised: journey.stops.filter((s) => s.extra_profit > 0).length });
  fixedBefore = new Set(journey.stops.filter((s) => s.decision === "KEEP").map((s) => s.leak));
  const total = journey.extra_profit;
  add(el("section", { className: "card journey" }, text("h2", "The journey so far"),
    el("ol", { className: "stops" }, ...journey.stops.map((s) => el("li", {},
      text("b", (s.extra_profit > 0 ? "+" : "") + rs(s.extra_profit), s.extra_profit > 0 ? "good" : "bad"), text("span", s.text)))),
    el("div", { className: "truth" }, text("span", "Real extra profit in total, failures included"), text("strong", rs(total), total > 0 ? "good" : "bad")),
    journey.simulated ? text("p", "Includes simulated weeks.", "by") : null));
}

async function keepGoing(button) {
  button.disabled = true;
  try {
    const run = await api(`/runs/${runId}/continue`, {});
    const suspect = run.suspect;
    reset();
    lockSuspect(suspect);
    runId = run.run_id;
    history.replaceState(null, "", "#" + runId);
    drawJourney(run.journey);
    $("story").scrollIntoView({ block: "start" });
    listen();
  } catch (error) {
    button.disabled = false;
    showError(error.message);
  }
}

async function decide(card, action, body) {
  const buttons = card.querySelectorAll("button");
  buttons.forEach((b) => (b.disabled = true));
  showError("");
  try {
    await api(`/runs/${runId}/${action}`, body);
    listen();
  } catch (error) {
    buttons.forEach((b) => (b.disabled = false));
    showError(error.message);
  }
}

// Time machine: the agent looks again at the end of every past week and sees only the sales up to that day

const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const pause = (ms) => new Promise((go) => setTimeout(go, still ? 0 : ms));

function timeMachine(leak) {
  const box = el("div", { className: "machine" }), id = current.business_id;
  const go = el("button", { type: "button", className: "power", textContent: "⏳ Go back in time: when would I have caught this?" });
  go.onclick = async () => {
    go.disabled = true;
    let t;
    try { t = await api(`/businesses/${id}/time-machine?leak=${leak}`); } catch (error) { go.disabled = false; return showError(error.message); }
    const top = Math.max(...t.sales.map((w) => w.sales)), says = text("p", "Going back to the first week ...", "finding"), cost = text("strong", "", "waited");
    says.setAttribute("role", "status");
    const columns = t.sales.map((w, i) => {
      const bar = el("i"), c = el("li", {}, bar, text("span", shortDay(w.start)));
      bar.style.height = (96 * w.sales) / top + "px";
      c.title = `Week ${i + 1}: ${rs(w.sales)}`;
      return c;
    });
    go.remove();
    box.append(text("h3", "Time machine"), el("ol", { className: "past" }, ...columns), says, cost);
    for (const [i, c] of columns.entries()) {
      await pause(620);
      const week = i + 1, look = t.looks.find((x) => x.week === week), caught = t.caught && week === t.caught.week;
      c.className = caught ? "caught" : t.caught && week > t.caught.week ? "late" : "seen";
      if (caught) {
        says.textContent = `Caught at the end of week ${week}, on ${shortDay(look.day)}.` + (look.stayed_away_pct ? ` ${look.stayed_away_pct}% of the people I would have named never came back.` : "");
        says.className = "finding good";
        await pause(900);
      } else if (!t.caught || week < t.caught.week) {
        says.textContent = !look ? `Week ${week}: too early, I need 4 weeks of sales.` : look.size && look.stayed_away_pct !== null ? `Week ${week}: a false alarm. Only ${look.stayed_away_pct}% of these customers really stayed away.` : look.size ? `Week ${week}: a first sign, but it did not last.` : `Week ${week}: nothing to worry about yet.`;
      }
    }
    if (t.weeks_lost) {
      const from = performance.now(), tick = (now) => {
        const p = still ? 1 : Math.min(1, Math.max(0, now - from) / 1100);
        cost.textContent = rs(Math.round(t.cost_of_waiting * (1 - (1 - p) ** 3)));
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      box.append(text("p", `leaked in the ${t.weeks_lost === 1 ? "week" : t.weeks_lost + " weeks"} after I would have told you.`), text("p", "I saw only the sales up to each week. This is the size of the leak, and not all of it could have been saved.", "by"));
    } else box.append(text("p", "This leak is new. You asked in time.", "by"));
  };
  box.append(go);
  return box;
}

// 1,000 futures: the offer is rehearsed before it is approved

function rehearsal() {
  const box = el("div", { className: "machine rehearse" }), id = runId;
  const go = el("button", { type: "button", className: "power", textContent: "🎲 Rehearse this offer in 1,000 futures" });
  go.onclick = async () => {
    go.disabled = true;
    let f;
    try { f = await api(`/runs/${id}/futures`); } catch (error) { go.disabled = false; return showError(error.message); }
    box.classList.add("ran");
    const canvas = el("canvas", { className: "futures" }), count = text("strong", "0", f.win_pct >= 50 ? "good" : "bad");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", `${f.win_pct} of 100 futures make money. The middle one changes profit by ${rs(f.middle)}.`);
    go.remove();
    box.append(text("h3", "1,000 futures"), canvas, el("div", { className: "scale" }, text("span", "Loses money"), text("span", "Makes money")));
    await drop(canvas, f.outcomes);
    count.textContent = `${f.win_pct} in 100`;
    const fact = (name, value) => el("div", {}, text("span", name), text("b", rs(value), value > 0 ? "good" : "bad"));
    const need = f.kind === "keep"
      ? f.old_loses ? "The old deal loses money on every sale, so almost any change is better." : `It breaks even if ${f.break_even} of about ${f.anyway} buyers stop coming.`
      : f.break_even === null ? "Every sale with this offer loses money, so it can never pay for itself."
        : f.break_even > f.people ? "Even if everybody came, it would not pay for itself."
          : `It pays for itself if ${f.break_even} extra customers come, out of ${f.people}.`;
    box.append(el("div", { className: "odds" }, count, text("span", "futures make extra profit in two weeks")),
      el("div", { className: "three" }, fact("Bad luck", f.bad), fact("In the middle", f.middle), fact("Good luck", f.good)), text("p", need, "need"),
      f.win_pct < 50 ? text("p", "I would not bet much on this one. That is why it is a small test with people held back, and why I stop it if it fails.") : "",
      text("p", (f.kind === "keep" ? `Not a forecast. Nobody knows how many buyers a smaller discount loses, so I tried everything from none to ${f.assumes.most_extra_pct} in 100.`
        : `Not a forecast. Nobody knows how many extra people will come, so I tried everything from none to ${f.assumes.most_extra_pct} in 100.`)
        + (f.assumes.lost_come_back_pct ? ` I also assumed up to ${f.assumes.lost_come_back_pct} in 100 would return without any offer.` : " Usual visits and bills come from your own sales."), "by"));
  };
  box.append(go);
  return box;
}

// Every dot is one future. They fall to the left if they lose money and to the right if they make it.
function drop(canvas, outcomes) {
  const w = canvas.clientWidth || 320, h = 190, dpr = Math.min(2, devicePixelRatio || 1), c = canvas.getContext("2d");
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  c.scale(dpr, dpr);
  const far = Math.max(1, ...outcomes.map(Math.abs)), bins = Math.max(20, Math.floor(w / 9) & ~1), size = w / bins, piles = new Array(bins).fill(0);
  const dots = outcomes.map((o, i) => ({ o, bin: Math.max(0, Math.min(bins - 1, o > 0 ? bins / 2 + Math.floor((o / far) * (bins / 2 - .01)) : bins / 2 - 1 - Math.floor((-o / far) * (bins / 2 - .01)))), at: ((i * 619) % 1000) * 1.5 }));
  dots.sort((a, b) => a.at - b.at).forEach((d) => { d.level = piles[d.bin]++; });
  const step = Math.min(size, (h - 24) / Math.max(...piles)), r = Math.max(1, Math.min(size, step * 1.6) * .42);
  const paint = (t) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = "#cfccc2";
    c.fillRect(w / 2 - .5, 0, 1, h);
    for (const d of dots) {
      const p = Math.min(1, (t - d.at) / 520);
      if (p <= 0) continue;
      const x = (d.bin + .5) * size, floor = h - r - 1 - d.level * step;
      c.fillStyle = d.o > 0 ? "#1d7a4c" : "#7d2a18";
      c.beginPath();
      c.arc(w / 2 + (x - w / 2) * Math.min(1, p * 1.4), -6 + (floor + 6) * p * p, r, 0, 7);
      c.fill();
    }
  };
  return new Promise((done) => {
    if (still) { paint(1e9); return done(); }
    const from = performance.now(), frame = (now) => { paint(now - from); now - from < 2100 ? requestAnimationFrame(frame) : done(); };
    requestAnimationFrame(frame);
    setTimeout(() => { paint(1e9); done(); }, 4000); // a hidden tab draws no frames
  });
}

// The owner's own offer, checked while he moves the sliders

function ownOffer(s) {
  const slider = (name, min, max, step, value, show) => {
    const input = el("input", { type: "range", min, max, step, value }), out = text("b", show(value));
    input.oninput = () => { out.textContent = show(Number(input.value)); later(); };
    return [input, el("label", { className: "slide" }, el("span", {}, name, out), input)];
  };
  const [pct, pctRow] = slider("Discount", 1, 60, 1, s.discount_pct, (v) => v + "%");
  const [bill, billRow] = slider("Smallest bill", 100, Math.max(1000, Math.ceil(s.min_bill * 2 / 100) * 100), 100, s.min_bill, rs);
  const gift = el("input", { type: "checkbox", checked: s.gift, onchange: () => later() });
  const answer = el("div", { className: "verdictline", role: "status" }), use = el("button", { type: "button", textContent: "Use my offer", disabled: true });
  const values = () => ({ discount_pct: Number(pct.value), min_bill: Number(bill.value), gift: gift.checked });
  let timer, turn = 0;
  const check = async () => {
    const mine = ++turn;
    try {
      const r = await api(`/runs/${runId}/try`, values());
      if (mine !== turn) return; // a newer position is already being checked
      const cost = Math.max(0, 100 - r.summary.margin_pct);
      const fill = el("i");
      fill.style.width = Math.max(0, Math.min(100, 100 - cost)) + "%";
      const v = values(), same = v.discount_pct === s.discount_pct && v.min_bill === s.min_bill && v.gift === s.gift;
      answer.replaceChildren(text("p", r.passed ? "Margin Guardian says yes" : "Margin Guardian says no", r.passed ? "good" : "bad"),
        el("div", { className: "meter" + (r.passed ? "" : " no") }, fill),
        text("p", `Margin after goods: ${r.checks.find((c) => c.id === "margin").actual}. The most it can cost is ${rs(r.summary.max_cost)}.`),
        ...r.reasons.map((x) => text("p", x, "by")));
      use.disabled = !r.passed || same;
    } catch (error) { if (mine === turn) answer.replaceChildren(text("p", error.message)); }
  };
  const later = () => { use.disabled = true; clearTimeout(timer); timer = setTimeout(check, 180); };
  const box = el("details", { className: "own" }, text("summary", "Try your own offer"), pctRow, billRow,
    el("label", { className: "tick" }, gift, " Add the free gift"), answer, el("div", { className: "actions" }, use));
  box.addEventListener("toggle", () => { if (box.open && !turn) check(); });
  use.onclick = () => decide(box.closest(".gate"), "own", values());
  return box;
}

// The live offer

function liveControls() {
  const box = el("section", { className: "live" });
  const next = el("button", { type: "button", className: "primary", textContent: "Let 2 weeks pass (simulated)" });
  const stop = el("button", { type: "button", textContent: "Stop the offer" });
  next.onclick = () => decide(box, "next", {});
  stop.onclick = () => decide(box, "stop", {});
  box.append(el("div", { className: "actions" }, next, stop));
  if (!current.is_sample) box.append(realSales());
  box.append(customerMessage());
  add(box);
  api(`/runs/${runId}/campaign`).then((c) => { if (c.example_codes.length) box.append(till(c.example_codes)); }).catch(() => {});
}

// A message to copy. The app never sends one.

function customerMessage() {
  const words = text("p", "", "bubble"), note = text("p", "", "by"), copy = el("button", { type: "button", textContent: "Copy message", disabled: true });
  words.dir = "auto";
  const tabs = [["roman", "Roman Urdu"], ["english", "English"]].map(([id, name]) => {
    const b = el("button", { type: "button", textContent: name, onclick: () => load(id) });
    b.dataset.language = id;
    return b;
  });
  const id = runId;
  const load = async (language) => {
    tabs.forEach((b) => b.setAttribute("aria-pressed", b.dataset.language === language));
    copy.disabled = true;
    copy.textContent = "Copy message";
    words.textContent = "Writing ...";
    note.textContent = "";
    try {
      const m = await api(`/runs/${id}/message?language=${language}`);
      if (tabs.find((b) => b.getAttribute("aria-pressed") === "true").dataset.language !== language) return;
      words.textContent = m.text;
      note.textContent = `${m.written_by === "Gemini" ? "Written by Gemini, numbers from code." : "Built-in wording."} I never send it myself.${m.own_code ? " Every customer has their own code, so use the list for the rest." : ""}`;
      copy.disabled = false;
    } catch (error) { words.textContent = error.message; }
  };
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(words.textContent); copy.textContent = "Copied"; } catch {
      getSelection().selectAllChildren(words);
      copy.textContent = "Selected. Press Ctrl + C";
    }
  };
  const box = el("details", {}, text("summary", "Message for your customers"), el("div", { className: "codes" }, ...tabs), words, note,
    el("div", { className: "actions" }, copy, el("a", { className: "button", href: `/api/runs/${id}/offer-list.csv`, download: "offer_list.csv", textContent: "All messages (CSV)" })));
  box.addEventListener("toggle", () => { if (box.open && !words.textContent) load("roman"); });
  return box;
}

// Uploaded businesses can be judged on their own newer sales

function realSales() {
  const file = el("input", { type: "file", accept: ".csv,text/csv", required: true });
  file.setAttribute("aria-label", "New sales file");
  const answer = el("p", { className: "answer", role: "status" });
  const list = el("a", { href: `/api/runs/${runId}/offer-list.csv`, download: "offer_list.csv", textContent: "Download who gets the offer" });
  const form = el("form", {}, el("p", {}, list), text("p", "Give the offer only to those customers. After at least a week, add your new sales file here."),
    el("div", { className: "row" }, file, el("button", { textContent: "Judge on real sales" })), answer);
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/businesses/${current.business_id}/sales`, { csv: await file.files[0].text() });
      await api(`/runs/${runId}/next`, {});
      listen();
    } catch (error) {
      answer.textContent = (error.problems || [error.message]).join(" ");
      answer.className = "answer bad";
    }
  };
  return el("details", {}, text("summary", "Judge it on my real sales"), form);
}

function till(codes) {
  const code = el("input", { required: true, maxLength: 20, autocomplete: "off", placeholder: "Code" });
  const bill = el("input", { required: true, type: "number", min: 1, inputMode: "numeric", placeholder: "Bill in Rs" });
  code.setAttribute("aria-label", "Customer code");
  bill.setAttribute("aria-label", "Bill in rupees");
  const answer = el("p", { className: "answer", role: "status" });
  const form = el("form", {}, el("div", { className: "row" }, code, bill, el("button", { textContent: "Check" })),
    text("p", "Try one of these mock codes:", "by"),
    el("div", { className: "codes" }, ...codes.map((c) => el("button", { type: "button", textContent: c, onclick: () => { code.value = c; bill.focus(); } }))), answer);
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api(`/runs/${runId}/redeem`, { code: code.value, bill: Number(bill.value) });
      answer.textContent = `Accepted. Take ${rs(r.discount)} off. The customer pays ${rs(r.to_pay)}${r.gift ? " and gets a " + r.gift : ""}.`;
      answer.className = "answer good";
    } catch (error) {
      answer.textContent = error.message;
      answer.className = "answer bad";
    }
  };
  return el("details", {}, text("summary", "Cashier: check a code"), form);
}

$("ask").onsubmit = async (event) => {
  event.preventDefault();
  const question = $("question").value, office = !runId && company, send = event.target.querySelector(".row button");
  send.disabled = true;
  $("reply").replaceChildren(text("p", "Checking the numbers ...", "muted"));
  try {
    // First what this run has already found out, then the whole sales file
    let r = runId ? await api(`/runs/${runId}/ask`, { question }) : null;
    if (!r || (!r.answered && r.topic === "unknown")) r = await api("/advice", office ? { scope: "company", id: company.company_id, question } : { scope: "business", id: current.business_id, question });
    $("reply").replaceChildren(text("p", r.answer, "answer"), r.evidence?.length ? text("p", `Checked: ${r.evidence.map((e) => e.title.toLowerCase()).join(", ")}. ${r.steps_chosen_by === "Gemini" ? "Gemini chose the checks." : ""} Numbers calculated by code.`, "by") : "");
    if (spoken) readAloud(r.answer);
  } catch (error) {
    $("reply").replaceChildren(text("p", error.message, "answer"));
  }
  spoken = false;
  send.disabled = false;
};

// Asking by voice, where the browser can listen. The browser turns speech into text, the app never gets the recording.

let spoken = false;
const Listener = window.SpeechRecognition || window.webkitSpeechRecognition;
function readAloud(words) {
  if (!window.speechSynthesis) return;
  speechSynthesis.cancel();
  const said = new SpeechSynthesisUtterance(words.replace(/\bRs /g, "rupees "));
  said.lang = "en-GB";
  speechSynthesis.speak(said);
}
if (Listener) {
  $("voice").hidden = false;
  let live = null;
  $("voice").onclick = (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    if (live) return live.stop();
    window.speechSynthesis?.cancel();
    const name = button.textContent, note = (words) => $("reply").replaceChildren(text("p", words, "muted"));
    live = new Listener();
    live.lang = button.dataset.lang;
    live.interimResults = true;
    let heard = "", problem = "";
    live.onstart = () => { button.textContent = "Listening, tap to stop"; button.classList.add("on"); note("Speak now"); };
    live.onresult = (r) => { heard = [...r.results].map((x) => x[0].transcript).join(" "); $("question").value = heard.slice(0, 200); };
    live.onerror = (r) => { problem = r.error === "not-allowed" ? "The microphone is blocked. Allow it in your browser, or type your question." : "I could not hear you. Please try again, or type your question."; };
    live.onend = () => {
      live = null;
      button.textContent = name;
      button.classList.remove("on");
      if (heard.trim().length > 1) { spoken = true; $("ask").requestSubmit(); } else note(problem || "I could not hear you. Please try again, or type your question.");
    };
    try { live.start(); } catch { live = null; note("I could not start the microphone. Please type your question."); }
  };
}
function openAsk(ideas) {
  $("ask").hidden = false;
  $("ideas").replaceChildren(...ideas.map((q) => el("button", { type: "button", textContent: q, onclick: () => { $("question").value = q; $("ask").requestSubmit(); } })));
}
$("suspects").onclick = (e) => { if (e.target.dataset.suspect) begin(e.target.dataset.suspect); };

// Your own business

$("open-upload").onclick = () => {
  reset();
  $("start").hidden = true;
  $("upload").hidden = false;
  $("problems").hidden = true;
  feature(true);
};
$("cancel-upload").onclick = () => $("back").click();
$("upload").onsubmit = async (event) => {
  event.preventDefault();
  const form = event.target, button = form.querySelector(".primary");
  const { file, ...rest } = Object.fromEntries(new FormData(form));
  for (const name of ["date", "customer", "amount", "offer", "discount"]) delete rest[name]; // khata rows travel in the CSV
  for (const key of Object.keys(rest)) if (form.elements[key].type === "number") rest[key] = Number(rest[key]);
  button.disabled = true;
  $("problems").hidden = true;
  try {
    const pages = pageRows(), typed = file.size ? await file.text() : "";
    if (!pages.length && !typed) throw new Error("Choose a sales file, or photograph your khata.");
    const b = await api("/businesses", { ...rest, csv: addPages(typed, pages) });
    $("page").replaceChildren();
    businesses.push(b);
    drawTabs();
    open(b);
  } catch (error) {
    $("problems").replaceChildren(...(error.problems || [error.message]).map((p) => text("li", p)));
    $("problems").hidden = false;
  }
  button.disabled = false;
};

// A photo of a paper register. Gemini reads it, the owner checks it, and names become codes before anything is saved.

const cell = (value) => `"${String(value).replace(/"/g, '""')}"`;
function codeFor(name) {
  const clean = name.trim().toLowerCase().replace(/\s+/g, " ");
  if (/^[a-z]{0,3}[-#]?\d{1,6}$/.test(clean)) return name.trim().toUpperCase().replace("#", "");
  let h = 2166136261;
  for (const ch of clean) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return "K-" + (h >>> 0).toString(36).toUpperCase();
}
const pageRows = () => [...document.querySelectorAll("#page tbody tr")].map((tr) => Object.fromEntries([...tr.querySelectorAll("input")].map((i) => [i.name, i.value.trim()])));
function addPages(csv, rows) {
  const names = ["date", "customer", "amount", "offer", "discount"];
  if (!rows.length) return csv;
  let head = names;
  if (csv) head = csv.replace(/^\ufeff/, "").split(/\r?\n/, 1)[0].split(",").map((h) => h.trim().replace(/"/g, "").toLowerCase());
  const lines = rows.map((r) => head.map((h) => cell(h === "customer" ? codeFor(r.customer) : r[h] ?? "")).join(","));
  return [csv ? csv.trimEnd() : names.join(","), ...lines].join("\n");
}
async function smaller(file) {
  const picture = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => { throw new Error("This is not a photo I can open."); });
  const scale = Math.min(1, 1800 / Math.max(picture.width, picture.height)), c = el("canvas", { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
  c.getContext("2d").drawImage(picture, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", .85);
}
async function scan(file) {
  const page = $("page"), before = pageRows().length;
  let image;
  $("khata").disabled = $("sample-page").disabled = true;
  try {
    image = await smaller(file);
    const photo = el("div", { className: "photo reading" }, el("img", { src: image, alt: "Your khata page" }), el("i"));
    page.querySelector(".photo")?.remove();
    page.prepend(photo);
    page.querySelector(".note")?.remove();
    page.append(text("p", "Reading the handwriting ...", "note"));
    const r = await api("/khata", { image: image.split(",")[1] });
    photo.classList.remove("reading");
    if (!page.querySelector("table")) page.querySelector(".note").before(el("div", { className: "scroll" }, el("table", {}, el("thead", {}, el("tr", {}, ...["Date", "Customer", "Rs", "Offer", "%", ""].map((h) => text("th", h)))), el("tbody"))));
    const body = page.querySelector("tbody");
    for (const row of r.rows) {
      const tr = el("tr", { className: row.look.length ? "look" : "" });
      for (const [name, label] of [["date", "Date"], ["customer", "Customer"], ["amount", "Amount"], ["offer", "Offer"], ["discount", "Discount"]]) {
        const input = el("input", { name, value: name === "discount" ? row[name] || "" : row[name] ?? "" });
        input.setAttribute("aria-label", label);
        tr.append(el("td", {}, input));
      }
      if (row.look.length) tr.title = row.look.join(", ");
      tr.append(el("td", {}, el("button", { type: "button", textContent: "✕", title: "Remove this row", onclick: () => tr.remove() })));
      body.append(tr);
    }
    page.querySelector(".note").textContent = `Gemini read ${r.rows.length} sales.` + (r.to_check ? ` Please check the ${r.to_check} marked in yellow.` : " Please check them.") + " Names become codes before anything is saved, and the photo is not stored.";
  } catch (error) {
    page.querySelector(".photo")?.classList.remove("reading");
    page.querySelector(".note")?.remove();
    page.append(text("p", error.message, "note bad"));
    if (!before) page.querySelector("table")?.closest(".scroll").remove();
  }
  $("khata").disabled = $("sample-page").disabled = false;
}
$("khata").onchange = async (e) => { const file = e.target.files[0]; if (file) await scan(file); e.target.value = ""; };
$("sample-page").onclick = async () => scan(await (await fetch("khata_sample.jpg")).blob());

function open(b) {
  reset();
  fixedBefore = new Set();
  history.replaceState(null, "", b.is_sample && !b.company ? location.pathname : "#b-" + b.business_id);
  setScene({ own: false });
  drawBusiness(b);
  feature(true);
}

// Past the opening screen, to the business
function toStory(smooth = true) {
  $("choose").scrollIntoView({ block: "start", behavior: smooth && PACE ? "smooth" : "auto" });
}
$("begin").onclick = (e) => { e.preventDefault(); toStory(); };

function drawTabs() {
  const shown = businesses.filter((b) => b.is_sample && !b.company).concat(businesses.filter((b) => !b.is_sample).slice(-1));
  $("tabs").replaceChildren(...shown.map((b) => {
    const tab = el("button", { type: "button", textContent: b.title, onclick: () => open(b) });
    tab.dataset.id = b.business_id;
    return tab;
  }));
}

// On refresh, show the journey as it was when this run began
function before(run) {
  const stops = run.journey.stops.filter((s) => s.cycle < run.cycle);
  return { stops, extra_profit: stops.reduce((sum, s) => sum + s.extra_profit, 0) };
}

window.flight = { into: 0, out: 0 }; // how far the camera has flown into the shop, and out to the sales valley
let loaded = false;
async function load() {
  try {
    [businesses, companies] = await Promise.all([api("/businesses"), api("/companies")]);
  } catch (error) {
    loaded = true;
    return showError("The app could not load. Please refresh the page.");
  }
  drawTabs();
  drawCompanies();
  drawBusiness(businesses.find((b) => b.business_id === "restaurant") || businesses[0]);
  tick();
  loaded = true;

  const saved = location.hash.slice(1);
  try {
    if (/^s-[0-9a-f]{32}$/.test(saved)) {
      const state = await api("/bazaars/" + saved.slice(2));
      $("start").hidden = true;
      openTogether(state);
      await showTogether(state, 0);
      if (!$("back").hidden) scrollTo(0, 0);
      workTogether(state);
    } else if (companies.some((c) => saved === "c-" + c.company_id)) {
      await openCompany(saved.slice(2));
    } else if (/^b-([0-9a-f]{32}|[a-z]+-\d\d)$/.test(saved)) {
      businesses.push(await api("/businesses/" + saved.slice(2)));
      drawTabs();
      open(businesses.at(-1));
    } else if (/^[0-9a-f]{32}$/.test(saved)) {
      const run = await api("/runs/" + saved);
      if (!businesses.some((b) => b.business_id === run.business_id)) {
        businesses.push(await api("/businesses/" + run.business_id));
        drawTabs();
      }
      runId = saved;
      drawBusiness(businesses.find((b) => b.business_id === run.business_id));
      feature(true);
      lockSuspect(run.suspect);
      drawJourney(run.journey.stops.some((s) => s.cycle < run.cycle) ? { ...run.journey, ...before(run) } : { stops: [] });
      for (const e of run.events) { show(e.type, e.data); lastSeq = e.seq; }
      if (!$("back").hidden) scrollTo(0, 0);
      listen();
    }
  } catch (error) {
    history.replaceState(null, "", location.pathname);
    showError(error.message);
  }
}
load();

// Scrolling flies the camera (GSAP ScrollTrigger), and each part of the page fades and sharpens as it arrives

const moved = () => document.dispatchEvent(new Event("scene"));
gsap.timeline({ scrollTrigger: { trigger: "header", start: "top top", end: "bottom 15%", scrub: 1.2 }, onUpdate: moved })
  .to(window.flight, { into: 1, ease: "none", duration: 1 }, 0)
  .to("header .wrap", { autoAlpha: 0, y: -90, ease: "none", duration: 0.45 }, 0);
gsap.to(window.flight, { out: 1, ease: "none", onUpdate: moved, scrollTrigger: { trigger: "#start", start: "top 95%", end: "top 25%", scrub: 1.2 } });
for (const part of ["#choose", "#start"]) {
  gsap.from(part, { opacity: 0, y: 40, ease: "none", scrollTrigger: { trigger: part, start: "top 98%", end: "top 62%", scrub: 0.8 } });
}

// Loading screen: counts up while the data and the world get ready, and never holds the page for more than 9 seconds

// Letters settle into place, like a sign being painted
function scramble(node) {
  const words = node.textContent, signs = "ابتجدسشقکلمنہی+=/", from = performance.now();
  node.setAttribute("aria-label", words);
  (function step() {
    const k = (performance.now() - from) / 1100;
    node.textContent = k >= 1 ? words : [...words].map((ch, i) => ch === " " || i / words.length < k * 1.35 - 0.35 ? ch : signs[Math.floor(Math.random() * signs.length)]).join("");
    if (k < 1) requestAnimationFrame(step);
  })();
}

const started = performance.now();
let count = 0, entered = false;
document.addEventListener("world", () => ScrollTrigger.refresh());
(function loading() {
  const late = performance.now() - started > 9000;
  const ready = 35 + (loaded ? 30 : 0) + (window.worldReady ? 35 : 0);
  count = late || (window.calm && ready === 100) ? 100 : Math.min(ready, count + 1.3);
  $("percent").textContent = String(Math.floor(count)).padStart(3, "0");
  $("loader").style.setProperty("--done", count / 100);
  if (count < 100) return setTimeout(loading, 16);
  // Browsers allow sound only after a click, so the visitor chooses at the door. A saved page opens at once.
  if (!window.calm && !location.hash && (!window.slowTest || window.testDust) && !entered) {
    if ($("enter").hidden) {
      $("enter").hidden = false;
      const go = (on) => { entered = true; if (on) setSound(true); document.dispatchEvent(new Event("enter")); loading(); };
      $("with-sound").onclick = () => go(true);
      $("no-sound").onclick = () => go(false);
    }
    return;
  }
  document.body.classList.add("ready");
  if (!window.calm && !location.hash) setTimeout(() => document.querySelectorAll("h1 span, h1 b").forEach(scramble), 6900);
  loss.since = performance.now();
  moved();
  setTimeout(() => $("loader").remove(), 1600);
})();
