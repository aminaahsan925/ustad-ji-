// The same story as stage.js for browsers without WebGL: one long street, seen from the side in layers.
import { MOUSTACHE } from "./ustad.js";
const host = document.getElementById("stage");
const canvas = document.createElement("canvas"), c = canvas.getContext("2d");
const AT = { hero: 0, inside: 0.12, shop: 0, sales: 2, tag: 3, days: 4, ice: 5, gate: 6.4 }; // screens along the street
const flakes = Array.from({ length: 150 }, () => [Math.random(), Math.random(), Math.random()]);
const warmth = Array(8).fill(0);
const FALL = [-0.2, -0.27, -0.36, -0.5, -1.5], word = [..."SALES"].map(() => ({ angle: 0, speed: 0, dust: 9, landed: false }));
const man = { at: null, step: 0, dir: 1 };
let age = 0, kick = 0, shop = null, saying = null;
document.addEventListener("say", ({ detail }) => { saying = { words: detail.words, until: performance.now() + detail.seconds * 1000 }; draw(); });
let greeted = false;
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
  c.font = '500 14px Figtree, "Segoe UI", sans-serif';
  const long = Math.max(...lines.map((l) => c.measureText(l).width)) + 20, tall = lines.length * 18 + 12;
  const left = Math.min(w - long - 6, Math.max(6, x - long / 2));
  box(left, y - tall, long, tall, "#0a0d0fee");
    lines.forEach((l, i) => { c.fillStyle = i ? "#eef1ef" : colour; c.fillText(l, left + 10, y - tall + 21 + i * 18); });
}

// Ustad Ji: x is his middle, y the ground, u his size
function ustad(x, y, u, t, walk, dir, up) {
  const swing = Math.sin(man.step) * walk, bob = Math.abs(Math.cos(man.step)) * walk * 0.04 + Math.sin(t * 2) * 0.008;
  const line = (points, width, colour) => { c.beginPath(); points.forEach(([a, b]) => c.lineTo(a, b)); c.lineWidth = width; c.lineCap = c.lineJoin = "round"; c.strokeStyle = colour; c.stroke(); };
  const oval = (a, b, rx, ry, colour) => { c.beginPath(); c.ellipse(a, b, rx, ry, 0, 0, 7); c.fillStyle = colour; c.fill(); };
  c.save();
  c.translate(x, y);
  c.scale(u, -u);
  oval(0, 0, 0.42, 0.05, "#0008");
  for (const side of [-1, 1]) { const f = side * 0.12 + side * swing * 0.22; line([[side * 0.1, 0.6], [f, 0.08]], 0.15, "#cfc4a8"); oval(f + dir * 0.04, 0.05, 0.12, 0.05, "#120d0a"); }
  c.translate(0, bob);
  c.beginPath(); c.moveTo(-0.33, 0.42); c.lineTo(0.33, 0.42); c.quadraticCurveTo(0.4, 1, 0.24, 1.36); c.lineTo(-0.24, 1.36); c.quadraticCurveTo(-0.4, 1, -0.33, 0.42); c.fillStyle = "#e0d6bd"; c.fill();
  for (const side of [-1, 1]) { c.beginPath(); c.moveTo(side * 0.1, 0.72); c.lineTo(side * 0.36, 0.76); c.quadraticCurveTo(side * 0.39, 1.05, side * 0.25, 1.36); c.lineTo(side * 0.08, 1.36); c.fillStyle = "#14211f"; c.fill(); }
  for (let i = 0; i < 4; i++) oval(0.13, 0.84 + i * 0.12, 0.014, 0.014, "#e6bd70");
  line([[-0.17, 1.36], [-0.19, 0.84]], 0.12, "#5c1a14"); line([[-0.2, 1.4], [0, 1.36], [0.2, 1.4]], 0.12, "#6b2119");
  line([[-dir * 0.3, 1.26], [-dir * (0.44 + swing * 0.1), 1.02], [-dir * 0.42 + swing * 0.2, 0.8]], 0.13, "#d6cbb0");
  const hx = dir * 0.58, hy = 1.06 + up * 0.32;
  line([[dir * 0.3, 1.26], [dir * 0.46, 1.04], [hx, hy]], 0.13, "#ece2ca"); oval(hx, hy, 0.06, 0.06, "#b87a4e");
  const sway = Math.sin(t * 2.3) * 0.04; line([[hx, hy], [hx + sway, hy - 0.12]], 0.015, "#e6bd70"); oval(hx + sway, hy - 0.22, 0.075, 0.1, "#e6bd70"); oval(hx + sway, hy - 0.22, 0.05, 0.075, "#fff0c8");
  const tilt = Math.sin(t * 0.7) * 0.03;
  oval(tilt, 1.62, 0.2, 0.21, "#b87a4e"); oval(tilt + dir * 0.02, 1.62, 0.045, 0.05, "#a3683f");
  for (const side of [-1, 1]) { c.beginPath(); c.arc(tilt + side * 0.085, 1.65, 0.034, 0, Math.PI); c.lineWidth = 0.014; c.strokeStyle = "#120d0a"; c.stroke(); }
  c.fillStyle = "#e6bd70";
  for (const outline of MOUSTACHE) { c.beginPath(); outline.forEach(([a, b]) => c.lineTo(tilt + a * 0.54 - 0.01, 1.55 + b * 0.54)); c.fill(); }
  oval(tilt, 1.85, 0.2, 0.085, "#7d6446"); line([[tilt - 0.17, 1.76], [tilt + 0.17, 1.76]], 0.08, "#6b5539"); line([[tilt - 0.18, 1.81], [tilt + 0.18, 1.81]], 0.06, "#917550");
  c.restore();
  const spot = [x + (hx + sway) * u, y - (hy - 0.22 + bob) * u];
  c.globalCompositeOperation = "lighter"; glow(...spot, u * 1.5, "#ffa64d", 0.2 + Math.sin(t * 9) * 0.04); c.globalCompositeOperation = "source-over";
}

const lines = (words) => (w >= 960 ? [words] : words.match(/.{1,34}(\s|$)/g).map((l) => l.trim()));

// A company with many branches, as lit towers on a dark table
let grown = 0, grownFor = null;
function model(s, t, dt, wide, calm, hidden, strip) {
  if (grownFor !== s.map.id) { grownFor = s.map.id; grown = 0; }
  grown = calm ? 1 : Math.min(1, grown + dt * 0.5);
  c.fillStyle = "#070b0f"; c.fillRect(0, -10, w, h + 20);
  const wideness = wide ? w * 0.54 : w, size = Math.min(wideness / 13, (wide ? h : strip) / 13), mid = wideness / 2 + (wide ? w * 0.02 : 0), base = hidden + (wide ? h : strip) * 0.58;
  const at = ([lon, lat]) => [mid + (lon - 71) * 1.42 * size, base + (29.6 - lat) * 1.05 * size], seen = {}, top = Math.max(...s.map.branches.map((b) => b.sales));
  glow(mid, base, size * 8, "#3a2a14", 0.7);
  const list = s.map.branches.map((b) => { const k = (seen[b.city] = (seen[b.city] ?? -1) + 1), [cx, cy] = at(b.at), a = k * 2.4 + 0.6, out = k ? 0.42 + k * 0.05 : 0; return { ...b, first: !k, x: cx + Math.cos(a) * out * size, y: cy + Math.sin(a) * out * size * 0.7, cx, cy }; }).sort((a, b) => a.y - b.y);
  for (const b of list) {
    const state = b.branch_id === s.map.pick?.id ? "pick" : s.map.marks[b.branch_id], bad = state === "leak" || state === "down" || state === "pick", high = size * (0.4 + (b.sales / top) ** 1.6 * 1.7) * grown, tint = bad ? "#e0502a" : state === "rain" ? "#6fa8d8" : "#e2bf7d";
    glow(b.x, b.y - high / 2, size * (state === "pick" ? 1.6 : 0.8), tint, state === "pick" ? 0.7 + 0.2 * Math.sin(t * 4) : 0.35);
    box(b.x - size * 0.15, b.y - high, size * 0.3, high, "#12181c");
    for (let q = 0; q < high / (size * 0.13) - 1; q++) for (const side of [-0.08, 0.03]) if ((q * 7 + b.x * 3) % 5 > 1) box(b.x + side * size, b.y - high + size * (0.06 + q * 0.13), size * 0.05, size * 0.07, tint);
  }
  c.font = '500 12px Figtree, "Segoe UI", sans-serif'; c.textAlign = "center"; c.fillStyle = "#e9e2d2";
  for (const b of list) if (b.first && (wide || ["Karachi", "Lahore", "Islamabad", "Peshawar", "Quetta", "Multan"].includes(b.city))) c.fillText(b.city, b.cx, b.cy + size * 0.75);
  c.textAlign = "left";
  const pick = list.find((b) => b.branch_id === s.map.pick?.id);
  if (pick) note(s.map.pick.lines, pick.x, pick.y - size * 2.3, "#ffb59a");
  ustad(mid - size * 5, base + size * (wide ? 2.6 : 3.4), size * (wide ? 1.25 : 1.1), t, 0, 1, 1);
  if (saying && performance.now() < saying.until && !calm) note(lines(saying.words), mid - size * 3, base, "#ffe2b4");
}

function frame(dt) {
  const s = window.scene, calm = window.calm, t = time, wide = innerWidth >= 960;
  if (!s?.name) return;
  const move = (from, to, speed) => calm ? to : from + (to - from) * (1 - Math.exp(-speed * dt));
  const { into, out } = window.flight, story = document.getElementById("story");
  const live = s.view && story.offsetHeight && story.getBoundingClientRect().top < innerHeight * 0.75;
  if (shop !== s.name) { shop = s.name; age = 0; word.forEach((l) => Object.assign(l, { angle: 0, speed: 0, dust: 9, landed: false })); }
  if (document.body.classList.contains("ready")) age += dt;
  kick *= Math.exp(-7 * dt);
  where = move(where, live && s.view in AT ? AT[s.view] : into * 0.12 + out * 1.88, 2);
  wet = move(wet, s.rain ? 1 : 0, 2);
  open = move(open, s.gate === "open" ? 1 : 0, 1.5);

  const hidden = Math.max(0, -host.getBoundingClientRect().top), strip = h - hidden;
  const mid = wide ? w * (0.66 - 0.45 * clamp(into * 1.4)) : w / 2, unit = wide ? Math.min(h * 0.1, w * 0.07) : Math.min(h * 0.075, strip * 0.14 + (1 - into) * 60);
  const floor = wide ? h * 0.78 : h * 0.55 * (1 - into) + (hidden + strip * 0.86) * into, x = (n) => mid + (n - where) * unit * 9;
  const sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#05080c"); sky.addColorStop(0.75, "#1b1512"); sky.addColorStop(1, "#2a1a10");
  c.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, Math.sin(t * 60) * kick * 9 * (canvas.height / h));
  c.fillStyle = sky; c.fillRect(0, -10, w, h + 20);
  flakes.slice(0, 70).forEach(([a, b, d]) => box(a * w, b * h * 0.7, 1 + d, 1 + d, `rgba(207,224,255,${0.35 + 0.4 * Math.abs(Math.sin(t + d * 9))})`));
  for (const [deep, colour, tall] of [[0.25, "#0d1214", 4.6], [0.5, "#14191a", 3.3]]) { // rooftops, windows and wires with bulbs
    const wide = unit * 3.1, from = Math.floor((where * unit * 9 * deep) / wide) - 1;
    for (let k = from; k < from + w / wide + 3; k++) {
      const left = k * wide - where * unit * 9 * deep, high = unit * (tall + Math.sin(k * 12.9) * 0.9);
      box(left, floor - high, wide - 3, high, colour); box(left - 4, floor - high, wide + 5, unit * 0.12, "#1d2324");
      for (let q = 0; q < 6; q++) if ((k * 7 + q * 5 + Math.round(tall)) % 4 === 0) box(left + unit * (0.4 + (q % 3) * 0.9), floor - high + unit * (0.5 + Math.floor(q / 3) * 1.1), unit * 0.38, unit * 0.6, "#6b4722");
      if (k % 4 === 0) { c.beginPath(); c.arc(left + wide / 2, floor - high, unit * 0.6, Math.PI, 0); c.fillStyle = colour; c.fill(); box(left + wide / 2 - 1, floor - high - unit * 1, 2, unit * 0.5, "#8a6420"); }
    }
  }
  const dead = !calm && s.normal && age > 3.2 && age < 4.6 ? 0.1 : 1;
  for (const [high, sag, speed] of [[6.2, 0.9, 0.7], [5.3, 0.7, 0.9]]) for (let i = -1; i < w / (unit * 0.62) + 1; i++) {
    const px = i * unit * 0.62 - ((where * unit * 9 * speed) % (unit * 0.62)), py = floor - unit * high + Math.sin((px / w) * Math.PI * 2.2 + high) * unit * sag;
    glow(px, py, unit * 0.32, "#ffb45e", 0.55 * dead); box(px - 1.5, py - 1.5, 3, 3, dead > 0.5 ? "#ffe3b0" : "#4a3a26");
  }
  const ground = c.createLinearGradient(0, floor, 0, h);
  ground.addColorStop(0, "#3a2a1c"); ground.addColorStop(0.35, "#1d1b19"); ground.addColorStop(1, "#0b0e10");
  c.fillStyle = ground; c.fillRect(0, floor, w, h);
  for (let k = 1; k < 7; k++) box(0, floor + unit * k * k * 0.07, w, 1, "#0007");

  // Shop
  const sx = x(0), grow = 1 + clamp(where) * 1.2, u = unit * grow, lit = dead * (0.35 + 0.65 * s.glow) * (!calm && s.glow < 0.95 && Math.sin(t * 13) * Math.sin(t * 5.3) > 0.55 ? 0.45 : 1);
  if (where < 2) {
    for (const side of [-1, 1]) box(sx + side * u * 4.6 - u * 1.7, floor - u * 4, u * 3.4, u * 4, "#101516");
    glow(sx, floor - u * 1.8, u * 7, "#ff9a3c", lit * 0.8);
    box(sx - u * 2.6, floor - u * 3.2, u * 5.2, u * 3.2, "#5b3323");
    c.globalAlpha = 0.25 + 0.75 * lit;
    box(sx - u * 2.3, floor - u * 1.9, u * 1.4, u * 1.2, "#ffc678"); box(sx + u * 0.9, floor - u * 1.9, u * 1.4, u * 1.2, "#ffc678"); box(sx - u * 0.6, floor - u * 2, u * 1.2, u * 2, "#ffdfae");
    c.globalAlpha = 1;
    for (let i = 0; i < 12; i++) box(sx - u * 2.7 + i * u * 0.45, floor - u * 2.5, u * 0.45, u * 0.5, i % 2 ? "#cfc2a4" : "#5e1a14");
    box(sx - u * 2.6, floor - u * 4.15, u * 5.2, u * 0.95, "#0f3b3a"); c.strokeStyle = "#e9b44c"; c.lineWidth = 2; c.strokeRect(sx - u * 2.52, floor - u * 4.07, u * 5.04, u * 0.79);
    c.font = `400 ${u * 0.6}px Anton, Impact, sans-serif`; c.textAlign = "center";
    c.shadowColor = "#ff9a2e"; c.shadowBlur = 20 * lit; c.fillStyle = `rgba(255,226,184,${0.35 + 0.65 * lit})`; c.fillText((s.own ? "Ustad Ji, AI sales agent" : s.title).toUpperCase(), sx, floor - u * 3.45, u * 4.7); c.shadowBlur = 0; c.textAlign = "left";
  }

  // SALES drops from the sky, stands, and falls when the lights fail
  if (where < 1.5) {
    c.font = `400 ${unit * 2}px Anton, Impact, sans-serif`; c.textAlign = "center";
    const widths = [..."SALES"].map((ch) => c.measureText(ch).width * 1.04);
    let pen = sx - widths.reduce((a, b) => a + b, 0) / 2 - unit * 0.3;
    word.forEach((l, i) => {
      const down = s.normal > 0 && i >= (s.raised || 0), drop = calm ? 1 : clamp((age - 0.35 - i * 0.24) / 0.5), late = (age - 8.5) % 6.5 - i * 0.11;
      if (drop >= 1 && !l.landed) { l.landed = true; l.dust = 0; kick = 0.7; }
      if (calm) l.angle = down ? 1 : 0;
      else if (down && age > 3.5 + i * 0.15) { l.speed += (1.2 + l.angle * 9) * dt; l.angle += l.speed * dt; if (l.angle >= 1) { l.angle = 1; if (l.speed > 1.2) { if (l.dust > 0.8) { l.dust = 0; kick = 1; } l.speed *= -0.22; } else l.speed = 0; } }
      else if (!down) { l.angle = move(l.angle, 0, 1.5); l.speed = 0; }
      l.dust += dt;
      const hop = !calm && down && age > 8.5 && late > 0 && late < 0.4 ? Math.sin((late / 0.4) * Math.PI) * unit * 0.35 : 0, lean = -FALL[i] * l.angle, lw = widths[i];
      const lx = pen + lw / 2 + l.angle * l.angle * i * unit * 0.16, ly = floor + unit * 0.55 - Math.abs(Math.sin(lean)) * lw * 0.45 - (1 - drop * drop) * h - hop;
      pen += lw;
      if (l.dust < 1.6) glow(lx, floor + unit * 0.4, unit * (0.8 + l.dust), "#b9a78a", 0.35 * (1 - l.dust / 1.6));
      c.save(); c.translate(lx, ly); c.rotate(lean);
      for (let d = 7; d > 0; d--) { c.fillStyle = "#8a6420"; c.fillText("SALES"[i], d * unit * 0.018, -d * unit * 0.008); }
      c.fillStyle = dead < 1 ? "#8f8a80" : "#efe9dc"; c.fillText("SALES"[i], 0, 0); c.restore();
    });
    c.textAlign = "left";
  }

  // Sales valley
  const vx = x(2), most = Math.max(...s.weeks), gap = unit * Math.min(0.85, 6.4 / s.weeks.length);
  s.weeks.forEach((sales, i) => {
    const up = calm ? 1 : clamp((where - 0.9) * 2.4 - i * 0.12), high = (sales / most) * unit * 3.4 * up, miss = (Math.max(0, s.normal - sales) / most) * unit * 3.4 * up, bad = miss > high * 0.06;
    const bx = vx + (i - s.weeks.length / 2) * gap;
    if (bad) { box(bx, floor - high - miss, gap * 0.7, miss, "#ff9a2e33"); glow(bx + gap * 0.35, floor - high, gap * 1.4, "#ff9a2e", 0.5); }
    box(bx, floor - high, gap * 0.7, high, bad ? "#8a5a22" : "#e6bd70");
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
    box(gx + (side < 0 ? -1.4 : 1.4 - 1.4 * (1 - open)) * unit, floor - unit * 3.6, unit * 1.4 * (1 - open), unit * 3.6, "#4a2d1b");
    box(gx + (side < 0 ? -2 : 1.4) * unit, floor - unit * 4, unit * 0.6, unit * 4, "#6b5a46");
  }
  box(gx - unit * 2.2, floor - unit * 4.3, unit * 4.4, unit * 0.7, "#7d6a55");
  c.strokeStyle = rim; c.lineWidth = 3; c.strokeRect(gx - unit * 1.4, floor - unit * 3.6, unit * 2.8, unit * 3.6);

  if (s.flow && !calm) flakes.slice(0, 60).forEach(([a, b, d]) => { // money on its way back to the shop
    const age = (a + t * 0.09) % 1, cx = x(6.4 * (1 - age)), cy = floor - unit * (0.6 + b * 2) + Math.sin(t * 2 + d * 9) * 6;
    c.beginPath(); c.ellipse(cx, cy, 6 * Math.abs(Math.cos(t * 3 + d * 6)) + 1, 6, 0, 0, 7); c.fillStyle = "#ffc04d"; c.fill();
  });

  if (s.view === "map" && s.map && into > 0.5) return model(s, t, dt, wide, calm, hidden, strip);

  // Ustad Ji walks along with the story
  if (calm || age > 4.6 || live) {
    const goal = where + (live ? (s.view === "gate" && wide ? 0.27 : wide ? -0.2 : -0.27) : where < 1 ? (wide ? 0.43 : 0.2) : wide ? -0.2 : -0.27), y = floor + unit * 0.85;
    if (man.at === null || Math.abs(man.at - goal) > 1.4) man.at = goal + (where < 1 ? 0.7 : -0.6);
    const gap = goal - man.at, go = calm ? gap : Math.sign(gap) * Math.min(Math.abs(gap), Math.max(0.12, Math.abs(gap) * 1.3) * dt), walk = Math.abs(gap) > 0.02 && !calm ? 1 : 0;
    man.at += go; man.step += walk * dt * 9;
    if (walk) man.dir = Math.sign(gap); else man.dir = live ? 1 : -1;
    ustad(x(man.at), y, unit * (wide ? 1.6 : 1.35), t, walk, man.dir, live ? 1 : 0.4);
    if (!live && !walk && !greeted && !calm && age > 6 && s.normal) { greeted = true; window.speak("hello"); }
    if (saying && performance.now() < saying.until && !calm) note(lines(saying.words), x(man.at), y - unit * (wide ? 3.6 : 3), "#ffe2b4");
  }

  // Snow or rain, and the agent's scan
  flakes.forEach(([a, b, d]) => {
    const px = (((a * w + t * 12 - where * unit * 2) % w) + w) % w;
    if (wet > 0.5) box(px, ((b + t * (1 + d)) % 1) * h, 1.5, 18, "#9dbcff88");
    else if (d > 0.5) box(px, (1 - ((b + t * 0.02 * d) % 1)) * h, 1 + d, 1 + d, "#ffd9a066");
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
