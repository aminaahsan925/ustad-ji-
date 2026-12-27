// Shows the run exactly as the server reports it. Every number on screen comes from the API.
const $ = (id) => document.getElementById(id);
const rs = (n) => (n < 0 ? "-Rs " : "Rs ") + Math.abs(Math.round(n)).toLocaleString("en-US");
const PACE = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 650;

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

// The 3D tank draws whatever is in this object. See stage.js.

window.scene = { level: 0.8, leaks: {}, rain: false, scan: false, focus: null, days: 0 };
const SHORT = { lost_customers: "Lost customers", discounts: "Losing discount", quiet_day: "Quiet day" };
let fixedBefore = new Set(); // leaks closed earlier in this journey
let working = null; // the leak being fixed now

function setScene(change) {
  Object.assign(window.scene, change);
  document.dispatchEvent(new Event("scene"));
}
function setLeak(id, size, state) {
  const leaks = window.scene.leaks, biggest = Math.max(size, ...Object.values(leaks).map((x) => x.rupees));
  leaks[id] = { label: SHORT[id], amount: rs(size), rupees: size, state: state || leaks[id]?.state || (fixedBefore.has(id) ? "fixed" : "open") };
  for (const x of Object.values(leaks)) x.size = x.rupees / biggest;
  setScene({});
}
function markLeak(id, state) {
  if (window.scene.leaks[id]) window.scene.leaks[id].state = state;
  setScene({});
}

// Start screen

function drawBusiness(b) {
  current = b;
  const best = Math.max(b.sales_before, b.sales_now);
  working = null;
  setScene({ name: b.business_id, from: 0.92 * b.sales_before / best, level: 0.92 * b.sales_now / best, leaks: {}, rain: false, scan: false, focus: null });
  document.querySelectorAll("#tabs button").forEach((t) => t.setAttribute("aria-pressed", t.dataset.id === b.business_id));
  $("source").textContent = b.is_sample ? "Mock data only" : "Your uploaded file";
  const down = b.change_pct < 0;
  $("lead").textContent = b.change_pct === 0 ? "Sales are not growing" : down ? "Sales are down" : "Sales are up";
  $("change").textContent = Math.abs(b.change_pct) + "%";
  $("change").className = "big " + (down ? "bad" : b.change_pct ? "good" : "");
  $("compare").textContent = `From ${rs(b.sales_before)} to ${rs(b.sales_now)} every 4 weeks.`;
  const top = Math.max(...b.weeks.map((w) => w.sales));
  $("chart").style.gridTemplateColumns = `repeat(${b.weeks.length}, minmax(1.75rem, 1fr))`;
  $("chart").replaceChildren(...b.weeks.map((w) => {
    const date = new Date(w.start + "T00:00"), bar = el("i");
    bar.style.height = (w.sales / top) * 5.25 + "rem";
    return el("div", {}, text("b", Math.round(w.sales / 1000) + "k"), bar, text("span", date.getDate()),
      text("span", date.toLocaleDateString("en-GB", { month: "short" })));
  }));
  $("chart").setAttribute("aria-label", "Sales by week: " + b.weeks.map((w) => `${w.start} ${rs(w.sales)}`).join(", "));
}

function reset() {
  session += 1;
  source?.close();
  $("upload").hidden = true;
  $("start").hidden = false;
  runId = null; lastSeq = 0; queue = []; playing = false; planner = "";
  $("story").replaceChildren();
  $("ask").hidden = $("working").hidden = true;
  $("reply").textContent = "";
  showError("");
  document.querySelectorAll("#suspects button").forEach((b) => { b.disabled = false; b.setAttribute("aria-pressed", "false"); });
}

function lockSuspect(suspect) {
  document.querySelectorAll("#suspects button").forEach((b) => { b.disabled = true; b.setAttribute("aria-pressed", b.dataset.suspect === suspect); });
}

async function begin(suspect) {
  const mine = session;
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
    if (leak && d.result.size) { setLeak(leak, d.result.size); setScene({ focus: leak }); }
    if (d.tool === "rank_leaks") setScene({ focus: d.result.chosen });
    if (d.tool === "check_weather") setScene({ rain: d.result.verdict === "GUILTY" });
    item.append(text("p", found, "out"));
    if (d.tool === "get_segments") add(el("section", { className: "card" }, groupTable("Your three customer groups, spending in rupees",
      ["Group", "People", "Before", "Now"], d.result.segments.map((g) => [g.name, g.customers, g.spent_before.toLocaleString("en-US"), g.spent_after.toLocaleString("en-US")]))));
  },
  verdict(d) {
    const sized = d.leaks.filter((x) => x.size);
    working = d.chosen;
    sized.forEach((x) => setLeak(x.id, x.size));
    setScene({ rain: d.why === "weather", focus: d.chosen });
    add(el("section", { className: "card verdict" }, text("h2", d.headline), d.guess ? text("p", d.guess.text) : null, text("p", d.explanation),
      sized.length ? bars(sized.map((x) => ({ label: x.name, value: x.size }))) : null,
      sized.length ? text("p", "Leak size every 4 weeks. Not all of it can be won back.", "by") : null, writer(d.written_by)));
  },
  blocked(d) {
    add(el("section", { className: "card blocked" }, text("h2", "Margin Guardian blocked my offer"), ...d.reasons.map((r) => text("p", r))));
  },
  offer(d) {
    setScene({ focus: null });
    const input = el("input", { required: true, maxLength: 200, autocomplete: "off", placeholder: "15% se zyada nahi, budget 40 hazar" });
    input.setAttribute("aria-label", "Your own limits");
    const refuse = el("form", { className: "refuse" }, text("label", "Not happy? Say it your way, in English or Roman Urdu"),
      el("div", { className: "row" }, input, el("button", { textContent: "Change it" })));
    const approve = el("button", { type: "button", className: "primary", textContent: "Approve this offer" });
    refuse.onsubmit = (e) => { e.preventDefault(); decide(card, "refuse", { text: input.value }); };
    approve.onclick = () => decide(card, "approve", { plan_version: d.plan_version });
    const card = el("section", { className: "card" }, text("h2", d.headline), text("p", d.explanation),
      el("ul", { className: "checks" }, ...d.checks.filter((c) => c.id !== "unchanged").map((c) => el("li", {},
        text("span", c.passed ? "✓" : "✗", c.passed ? "good" : "bad"), text("span", `${c.rule}: ${c.actual}`)))),
      writer(d.written_by), el("div", { className: "decide" }, el("div", { className: "actions" }, approve), refuse));
    add(card);
  },
  no_offer(d) { add(el("section", { className: "card" }, text("p", d.text))); },
  refused(d) {
    clearControls();
    add(el("div", { className: "owner" }, text("p", `“${d.words}”`), text("p", `Understood: ${d.understood.join(", ")}`),
      text("p", `Read by ${d.read_by === "Gemini" ? "Gemini" : "built-in rules"}. Kept: ${d.kept.join(", ").toLowerCase()}`, "by")));
  },
  approved(d) {
    clearControls();
    markLeak(working, "testing");
    setScene({ focus: working });
    add(el("section", { className: "card" }, text("h2", "The offer is live"), text("p", d.text)));
    liveControls();
  },
  time_passed(d) { setScene({ focus: null, days: window.scene.days + (d.simulated ? 1 : 0) }); clearControls(); add(text("p", d.text, "passed")); },
  result(d) {
    const m = d.measured, labels = { KEEP: "good", NARROW: "", STOP: "bad" };
    const card = el("section", { className: "card result" }, text("h2", d.headline, labels[d.decision]),
      bars([{ label: "What the offer seemed to earn", value: m.profit }, { label: d.action === "reprice" ? "What the old deal would have earned" : "What would have come anyway", value: m.expected, grey: true }]),
      el("div", { className: "truth" }, text("span", "Real extra profit"), text("strong", rs(m.extra_profit), m.extra_profit > 0 ? "good" : "bad")),
      text("p", d.explanation),
      groupTable("Who bought", ["Group", d.action === "reprice" ? "New deal" : "Offer", d.action === "reprice" ? "Old deal" : "No offer", "Real extra"], m.parts.map((p) => [p.label, p.offered_pct + "%", p.held_pct + "%", rs(p.extra)])),
      writer(d.written_by));
    add(card);
    setScene({ focus: working });
    markLeak(working, d.decision === "STOP" ? "open" : d.status === "RUNNING" ? "testing" : "fixed");
    if (d.status === "RUNNING") liveControls();
  },
  report(d) {
    setScene({ focus: null });
    const next = d.next && (d.next.same_leak ? "The leak is still open. Next time I will try a gift, not a discount."
      : `Next leak: ${d.next.name.toLowerCase()}, ${rs(d.next.size)} every 4 weeks.`);
    const go = el("button", { type: "button", className: "primary", textContent: d.next ? (d.next.same_leak ? "Try it another way" : "Fix the next leak") : "Look for more leaks" });
    go.onclick = () => keepGoing(go);
    add(el("section", { className: "card" }, text("h2", "What I learned"), text("p", d.text), next ? text("p", next) : null,
      d.simulated ? text("p", "The weeks were simulated. Upload your own business to judge offers on real sales.", "by") : null,
      el("div", { className: "actions" }, go)));
  },
  stopped(d) {
    clearControls();
    markLeak(working, "open");
    const go = el("button", { type: "button", textContent: "Move to the next leak" });
    go.onclick = () => keepGoing(go);
    add(el("div", { className: "owner" }, text("p", d.text)));
    add(el("div", { className: "actions" }, go));
  },
  fallback(d) { add(text("p", d.text, "error")); },
};
const show = (type, data) => type === "finished" ? finished() : SHOW[type]?.(data);
const finished = () => { $("working").hidden = true; $("ask").hidden = false; setScene({ scan: false }); };
const clearControls = () => document.querySelectorAll(".decide, .live").forEach((n) => n.remove());

// The journey: every offer so far, including the ones that failed

function drawJourney(journey) {
  if (!journey.stops.length) return;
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

// The live offer

function liveControls() {
  const box = el("section", { className: "live" });
  const next = el("button", { type: "button", className: "primary", textContent: "Let 2 weeks pass (simulated)" });
  const stop = el("button", { type: "button", textContent: "Stop the offer" });
  next.onclick = () => decide(box, "next", {});
  stop.onclick = () => decide(box, "stop", {});
  box.append(el("div", { className: "actions" }, next, stop));
  if (!current.is_sample) box.append(realSales());
  add(box);
  api(`/runs/${runId}/campaign`).then((c) => { if (c.example_codes.length) box.append(till(c.example_codes)); }).catch(() => {});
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
  try {
    $("reply").textContent = (await api(`/runs/${runId}/ask`, { question: $("question").value })).answer;
  } catch (error) {
    $("reply").textContent = error.message;
  }
};
$("suspects").onclick = (e) => { if (e.target.dataset.suspect) begin(e.target.dataset.suspect); };

// Your own business

$("open-upload").onclick = () => {
  reset();
  $("start").hidden = true;
  $("upload").hidden = false;
  $("problems").hidden = true;
  $("upload").scrollIntoView({ block: "start" });
};
$("cancel-upload").onclick = () => reset();
$("upload").onsubmit = async (event) => {
  event.preventDefault();
  const form = event.target, button = form.querySelector(".primary");
  const { file, ...rest } = Object.fromEntries(new FormData(form));
  for (const key of Object.keys(rest)) if (form.elements[key].type === "number") rest[key] = Number(rest[key]);
  button.disabled = true;
  $("problems").hidden = true;
  try {
    const b = await api("/businesses", { ...rest, csv: await file.text() });
    businesses.push(b);
    drawTabs();
    open(b);
  } catch (error) {
    $("problems").replaceChildren(...(error.problems || [error.message]).map((p) => text("li", p)));
    $("problems").hidden = false;
  }
  button.disabled = false;
};

function open(b) {
  reset();
  fixedBefore = new Set();
  history.replaceState(null, "", b.is_sample ? location.pathname : "#b-" + b.business_id);
  drawBusiness(b);
  toStory();
}

// Past the opening screen, to the business
function toStory(smooth = true) {
  $("choose").scrollIntoView({ block: "start", behavior: smooth && PACE ? "smooth" : "auto" });
}
$("begin").onclick = (e) => { e.preventDefault(); toStory(); };

function drawTabs() {
  const shown = businesses.filter((b) => b.is_sample).concat(businesses.filter((b) => !b.is_sample).slice(-1));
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

async function load() {
  try {
    businesses = await api("/businesses");
  } catch (error) {
    return showError("The app could not load. Please refresh the page.");
  }
  drawTabs();
  drawBusiness(businesses[0]);

  const saved = location.hash.slice(1);
  try {
    if (/^b-[0-9a-f]{32}$/.test(saved)) {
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
      lockSuspect(run.suspect);
      drawJourney(run.journey.stops.some((s) => s.cycle < run.cycle) ? { ...run.journey, ...before(run) } : { stops: [] });
      for (const e of run.events) { show(e.type, e.data); lastSeq = e.seq; }
      window.scene.days = 0;
      toStory(false);
      listen();
    }
  } catch (error) {
    history.replaceState(null, "", location.pathname);
    showError(error.message);
  }
}
load();

// Cards lean towards the mouse. Touch screens and reduced motion keep them flat.
if (matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) {
  document.addEventListener("pointermove", (e) => {
    const card = e.target.closest?.(".card");
    document.querySelectorAll(".card[style]").forEach((c) => { if (c !== card) c.removeAttribute("style"); });
    if (!card || e.target.closest("input, button, a, summary")) return;
    const box = card.getBoundingClientRect();
    card.style.setProperty("--ry", ((e.clientX - box.left) / box.width - 0.5) * 5 + "deg");
    card.style.setProperty("--rx", (0.5 - (e.clientY - box.top) / box.height) * 3 + "deg");
  });
}
