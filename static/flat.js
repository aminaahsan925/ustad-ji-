// The same story as stage.js for browsers without WebGL: one long street, seen from the side in layers.
const host = document.getElementById("stage");
const canvas = document.createElement("canvas"), c = canvas.getContext("2d");
const AT = { hero: 0, inside: 0.12, shop: 0, sales: 2, tag: 3, days: 4, ice: 5, gate: 6.4 }; // screens along the street
const flakes = Array.from({ length: 150 }, () => [Math.random(), Math.random(), Math.random()]);
const warmth = Array(8).fill(0);
let where = 0, time = 0, last = 0, pending = false, w = 0, h = 0, open = 0, wet = 0;
const clamp = (x) => Math.min(1, Math.max(0, x));

function glow(x, y, r, colour, strength) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, colour);
  g.addColorStop(1, colour + "00");
  c.globalAlpha = clamp(strength);
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
  c.globalAlpha = 1;
}
function box(x, y, bw, bh, colour) { c.fillStyle = colour; c.fillRect(x, y, bw, bh); }
function note(lines, x, y, colour) {
  c.font = '500 13px "JetBrains Mono", monospace';
  const long = Math.max(...lines.map((l) => c.measureText(l).width)) + 20, tall = lines.length * 18 + 12;
  const left = Math.min(w - long - 6, Math.max(6, x - long / 2));
  box(left, y - tall, long, tall, "#071a2eee");
  c.strokeStyle = colour; c.lineWidth = 1; c.strokeRect(left, y - tall, long, tall);
  lines.forEach((l, i) => { c.fillStyle = i ? "#e4f7ff" : colour; c.fillText(l, left + 10, y - tall + 21 + i * 18); });
}

function frame(dt) {
  const s = window.scene, calm = window.calm, t = time, wide = innerWidth >= 960;
  if (!s?.name) return;
  const move = (from, to, speed) => calm ? to : from + (to - from) * (1 - Math.exp(-speed * dt));
  const { into, out } = window.flight, story = document.getElementById("story");
  const live = s.view && story.offsetHeight && story.getBoundingClientRect().top < innerHeight * 0.75;
  where = move(where, live ? AT[s.view] : into * 0.12 + out * 1.88, 2);
  wet = move(wet, s.rain ? 1 : 0, 2);
  open = move(open, s.gate === "open" ? 1 : 0, 1.5);

  const hidden = Math.max(0, -host.getBoundingClientRect().top), strip = h - hidden;
  const mid = wide ? w * (0.72 - 0.45 * clamp(into * 1.4)) : w / 2, unit = wide ? h * 0.1 : Math.min(h * 0.075, strip * 0.14 + (1 - into) * 100);
  const floor = wide ? h * 0.78 : h * 0.84 * (1 - into) + (hidden + strip * 0.86) * into, x = (n) => mid + (n - where) * unit * 9;
  const sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#060a18"); sky.addColorStop(1, "#1a2857");
  c.fillStyle = sky; c.fillRect(0, 0, w, h);
  flakes.slice(0, 70).forEach(([a, b, d]) => box(a * w, b * h * 0.7, 1 + d, 1 + d, `rgba(207,224,255,${0.35 + 0.4 * Math.abs(Math.sin(t + d * 9))})`));
  for (const [deep, colour, high] of [[0.25, "#121c42", 2.6], [0.5, "#17234f", 1.4]]) {
    c.beginPath(); c.moveTo(0, h);
    for (let i = 0; i <= w + 20; i += 20) { const at = i + where * unit * 9 * deep; c.lineTo(i, floor - high * unit * (0.6 + 0.4 * Math.sin(at * 0.006) + 0.2 * Math.sin(at * 0.017))); }
    c.lineTo(w, h); c.fillStyle = colour; c.fill();
  }
  box(0, floor, w, h, "#25345f");

  // Shop
  const sx = x(0), grow = 1 + clamp(where) * 1.2, u = unit * grow, lit = (0.35 + 0.65 * s.glow) * (!calm && s.glow < 0.95 && Math.sin(t * 13) * Math.sin(t * 5.3) > 0.55 ? 0.45 : 1);
  if (where < 2) {
    for (const side of [-1, 1]) box(sx + side * u * 4.6 - u * 1.7, floor - u * 4, u * 3.4, u * 4, "#0e1631");
    glow(sx, floor - u * 1.8, u * 7, "#ff9a3c", lit * 0.8);
    box(sx - u * 2.6, floor - u * 3.2, u * 5.2, u * 3.2, "#7a4030");
    c.globalAlpha = 0.25 + 0.75 * lit;
    box(sx - u * 2.3, floor - u * 1.9, u * 1.4, u * 1.2, "#ffc678"); box(sx + u * 0.9, floor - u * 1.9, u * 1.4, u * 1.2, "#ffc678"); box(sx - u * 0.6, floor - u * 2, u * 1.2, u * 2, "#ffdfae");
    c.globalAlpha = 1;
    for (let i = 0; i < 12; i++) box(sx - u * 2.7 + i * u * 0.45, floor - u * 2.5, u * 0.45, u * 0.5, i % 2 ? "#fff6ea" : "#e88a24");
    c.font = `800 ${u * 0.62}px "Bricolage Grotesque", sans-serif`; c.textAlign = "center";
    c.shadowColor = "#ff9a2e"; c.shadowBlur = 20 * lit; c.fillStyle = `rgba(255,226,184,${0.35 + 0.65 * lit})`; c.fillText(s.title.toUpperCase(), sx, floor - u * 3.45); c.shadowBlur = 0; c.textAlign = "left";
  }

  // Sales valley
  const vx = x(2), most = Math.max(...s.weeks), gap = unit * Math.min(0.85, 6.4 / s.weeks.length);
  s.weeks.forEach((sales, i) => {
    const up = calm ? 1 : clamp((where - 0.9) * 2.4 - i * 0.12), high = (sales / most) * unit * 3.4 * up, miss = (Math.max(0, s.normal - sales) / most) * unit * 3.4 * up, bad = miss > high * 0.06;
    const bx = vx + (i - s.weeks.length / 2) * gap;
    if (bad) { box(bx, floor - high - miss, gap * 0.7, miss, "#ff9a2e33"); glow(bx + gap * 0.35, floor - high, gap * 1.4, "#ff9a2e", 0.5); }
    box(bx, floor - high, gap * 0.7, high, bad ? "#ffa53a" : "#e4edff");
    if (bad) { const fall = (t * 0.4 + i * 0.37) % 1; box(bx + gap * 0.3, floor - (high + miss) * (1 - fall * fall), 5, 5, "#ffc678"); }
  });

  // Discount tag and quiet day
  if (s.tag) {
    const colour = { testing: "#ffb454", fixed: "#fff1da" }[s.tag.state] || "#ff9a2e";
    glow(x(3), floor - unit * 2, unit * 3, colour, 0.5 + 0.2 * Math.sin(t * 4));
    c.save(); c.translate(x(3), floor - unit * 2); c.rotate(Math.sin(t * 1.3) * 0.06); box(-unit * 1.4, -unit * 0.8, unit * 2.8, unit * 1.6, colour);
    c.font = `800 ${unit}px sans-serif`; c.textAlign = "center"; c.fillStyle = "#2b0a06"; c.fillText("SALE", 0, unit * 0.35); c.textAlign = "left"; c.restore();
    if (live && s.view === "tag") note([s.tag.amount, s.tag.label], x(3), floor - unit * 3.2, colour);
  }
  if (s.days) {
    for (let i = 0; i < 7; i++) {
      const low = i === s.quiet && s.days.state !== "fixed" ? 0.12 : 1, dx = x(4) + (i - 3) * unit * 0.7;
      box(dx - 2, floor - unit * 1.8, 4, unit * 1.8, "#4a2818"); glow(dx, floor - unit * 1.9, unit * 0.8, "#ffb454", low);
    }
    if (live && s.view === "days") note([s.days.amount, s.days.label], x(4), floor - unit * 2.9, "#ffb454");
  }

  // Lost customers in ice
  const stay = s.stay === null ? null : Math.round(s.stay * s.ghosts.length), turn = calm ? 0 : Math.floor(t / 4) % 4;
  s.ghosts.forEach((g, i) => {
    const left = stay !== null && i >= stay, across = wide ? 0.95 : 0.6;
    const warm = warmth[i] = move(warmth[i], left ? 0 : clamp(s.thaw * s.ghosts.length - i), 1.5);
    const gx = x(5) + (i - 3.5) * unit * across, gy = floor + (i % 2) * unit * 0.3 - warm * unit * (0.12 + 0.08 * Math.sin(t * 2 + i));
    glow(gx, gy - unit * 0.9, unit * 1.3, warm > 0.5 ? "#ff9a35" : "#5bbfe8", 0.35 + warm * 0.5);
    c.beginPath(); c.arc(gx, gy - unit * 1.35, unit * 0.22, Math.PI, 0); c.lineTo(gx + unit * 0.32, gy); c.lineTo(gx - unit * 0.32, gy); c.closePath();
    c.fillStyle = warm > 0.5 ? "#ffd58a" : "#9fe3ff"; c.fill();
    for (const side of [-1, 1]) box(gx + side * unit * 0.08 - 1.5, gy - unit * 1.36, 3, 4, "#061022");
    const melt = 1 - warm;
    if (melt > 0.03) {
      c.beginPath();
      [[-0.45, 0], [-0.55, 0.7], [-0.3, 1.6], [0.12, 1.8], [0.48, 1.3], [0.55, 0.5], [0.4, 0]].forEach(([a, b]) => c.lineTo(gx + a * unit, floor + (i % 2) * unit * 0.3 - b * unit * melt));
      c.closePath(); c.fillStyle = "#bfeaff55"; c.fill(); c.strokeStyle = "#dff5ff99"; c.lineWidth = 1.5; c.stroke();
    }
    if (live && s.view === "ice" && Math.abs(where - AT.ice) < 0.3 && i === turn) note([`${g.customer} · ${left ? "Did not come back" : stay !== null ? "Buying again" : warm > 0.5 ? "Thawing" : "Frozen"}`,
      "Last order " + g.when, "Worth Rs " + g.spent.toLocaleString("en-US"), g.clue], gx, gy - unit * 2, warm > 0.5 ? "#ffc678" : "#9fe3ff");
  });

  // The owner's gate
  const gx = x(6.4), rim = open > 0.5 ? "#fff1da" : "#ffb454", beat = s.gate === "waiting" ? 0.7 + 0.3 * Math.sin(t * 3.2) : 0.35;
  glow(gx, floor - unit * 2, unit * 4.5, rim, Math.max(open, beat));
  if (open > 0.02) box(gx - unit * 1.4, floor - unit * 3.6, unit * 2.8, unit * 3.6, "#fff1da");
  for (const side of [-1, 1]) {
    box(gx + (side < 0 ? -1.4 : 1.4 - 1.4 * (1 - open)) * unit, floor - unit * 3.6, unit * 1.4 * (1 - open), unit * 3.6, "#1b2550");
    box(gx + (side < 0 ? -2 : 1.4) * unit, floor - unit * 4, unit * 0.6, unit * 4, "#2a3768");
  }
  box(gx - unit * 2.2, floor - unit * 4.3, unit * 4.4, unit * 0.7, "#2a3768");
  c.strokeStyle = rim; c.lineWidth = 3; c.strokeRect(gx - unit * 1.4, floor - unit * 3.6, unit * 2.8, unit * 3.6);

  if (s.flow && !calm) flakes.slice(0, 60).forEach(([a, b, d]) => { // money on its way back to the shop
    const age = (a + t * 0.09) % 1, cx = x(6.4 * (1 - age)), cy = floor - unit * (0.6 + b * 2) + Math.sin(t * 2 + d * 9) * 6;
    c.beginPath(); c.ellipse(cx, cy, 6 * Math.abs(Math.cos(t * 3 + d * 6)) + 1, 6, 0, 0, 7); c.fillStyle = "#ffc04d"; c.fill();
  });

  // Snow or rain, and the agent's scan
  flakes.forEach(([a, b, d]) => {
    const px = (((a * w + t * 12 - where * unit * 2) % w) + w) % w;
    if (wet > 0.5) box(px, ((b + t * (1 + d)) % 1) * h, 1.5, 18, "#9dbcff88");
    else box(px, ((b + t * (0.04 + d * 0.05)) % 1) * h, 1.5 + d * 2, 1.5 + d * 2, "#e5f1ffbb");
  });
  if (s.scan && live) { const sy = floor - unit * (2 + 1.8 * Math.sin(t * 2)); box(0, sy, wide ? w * 0.52 : w, 2, "#ffffff"); }
}

function loop(ms) {
  pending = false;
  const now = ms / 1000, dt = Math.min(0.05, now - last || 0.016);
  last = now;
  if (!window.calm) time += dt;
  if (w && !document.hidden) frame(dt);
  if (!window.calm && !document.hidden) draw();
}
function draw() { if (!pending) { pending = true; requestAnimationFrame(loop); } }
new ResizeObserver(() => {
  const ratio = Math.min(devicePixelRatio, 1.5);
  w = host.clientWidth; h = host.clientHeight;
  canvas.width = w * ratio; canvas.height = h * ratio;
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  draw();
}).observe(host);
for (const name of ["scene", "motion", "visibilitychange"]) document.addEventListener(name, draw);
addEventListener("scroll", draw, { passive: true });
host.prepend(canvas);
document.body.classList.add("solid", "flat");
window.worldReady = true;
document.dispatchEvent(new Event("world"));
