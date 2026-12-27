// The night world. It only draws what app.js puts in window.scene:
//   name, title    the business on the sign
//   glow           0 to 1, sales now compared with the better period: how brightly the shop shines
//   weeks, normal  weekly sales, and the best week of the earlier period
//   view           where the camera is while the agent works: shop, sales, ice, tag, days or gate
//   rain, scan     the weather is being tested; the agent is thinking
//   ghosts         lost customers from the server; thaw 0 to 1; stay: share that kept buying, or null
//   tag, days      the other two leaks: null, or { label, amount, state }
//   gate           closed, waiting or open
//   burst          goes up when an offer is kept
//   flow           true once the owner approved: coins stream back to the shop
// Until the agent starts, scrolling flies the camera into the shop and out to the sales valley (window.flight, moved by GSAP).
import * as THREE from "./vendor/three.module.min.js";

const host = document.getElementById("stage");
const WARM = 0xffb454, ICE = 0x9fe3ff, LOSS = 0xff9a2e, DONE = 0xfff1da; // one accent colour, white and ice
const VIEWS = { // camera position and the point it looks at
  hero: [[3.2, 2.6, 14.5], [0, 1.9, 0]], inside: [[0.7, 1.8, 2.3], [-0.5, 1.35, -4]], shop: [[-3.4, 2.6, 11], [0, 1.8, 0]],
  sales: [[0, 3.3, -3.6], [0, 1.7, -15]], ice: [[0, 2.5, -18.4], [0, 1.6, -29]], gate: [[0, 2, -35.2], [0, 2.7, -47]],
  tag: [[-8, 2.2, -15.5], [-14.5, 2, -21]], days: [[8, 2.4, -15.5], [14.5, 1.5, -21]],
};
const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => x * x * (3 - 2 * x);
if (innerWidth < 960) VIEWS.hero = [[2.4, 2.9, 17], [0, 1.9, 0]];
let still = window.calm; // the animation button in app.js changes this

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
} catch {
  import("./flat.js"); // no WebGL: the same story, drawn in 2D
}
if (renderer) start();

function start() {
  const phone = Math.min(innerWidth, innerHeight) < 600;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  host.prepend(renderer.domElement);
  const world = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, 0.1, 220);
  world.background = new THREE.Color(0x060a18);
  world.fog = new THREE.Fog(0x0a1126, 14, 62);
  world.add(new THREE.HemisphereLight(0x5f7fd0, 0x0a0a18, 0.75));
  const moon = new THREE.DirectionalLight(0x9db8ff, 1.1);
  moon.position.set(-14, 20, 6);
  world.add(moon);

  const paint = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...more });
  const lit = (color, more) => new THREE.MeshBasicMaterial({ color, ...more });
  const mesh = (shape, look, x = 0, y = 0, z = 0, parent = world) => {
    const m = new THREE.Mesh(shape, look);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const box = (w, h, d, look, x, y, z, parent) => mesh(new THREE.BoxGeometry(w, h, d), look, x, y, z, parent);
  const halo = picture(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#ffffff"); g.addColorStop(0.25, "#ffffff70"); g.addColorStop(1, "#ffffff00");
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  });
  const glow = (color, size, x, y, z, parent = world) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    s.scale.setScalar(size);
    s.position.set(x, y, z);
    parent.add(s);
    return s;
  };

  // Snowy ground, flat along the road the camera follows, and stars
  const ground = new THREE.PlaneGeometry(130, 130, phone ? 90 : 150, phone ? 90 : 150);
  ground.rotateX(-Math.PI / 2);
  const spots = ground.attributes.position;
  for (let i = 0; i < spots.count; i++) spots.setY(i, land(spots.getX(i), spots.getZ(i) - 18));
  ground.computeVertexNormals();
  mesh(ground, paint(0x25345f, { roughness: 0.9 }), 0, 0, -18);
  world.add(points(phone ? 350 : 800, 0xcfe0ff, 0.35, false, () => {
    const a = Math.random() * 6.28, h = Math.random() * 0.9 + 0.08, r = 95;
    return [Math.cos(a) * r * Math.sqrt(1 - h * h), h * r, Math.sin(a) * r * Math.sqrt(1 - h * h) - 18];
  }).cloud);
  const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 8, 6), lit(0xffc678), 64), dummy = new THREE.Object3D();
  for (let i = 0; i < 64; i++) {
    dummy.position.set(i % 2 ? 3.7 : -3.7, 0.12, 10 - Math.floor(i / 2) * 1.75);
    dummy.updateMatrix();
    lamps.setMatrixAt(i, dummy.matrix);
  }
  world.add(lamps);
  const mist = Array.from({ length: phone ? 9 : 18 }, (_, i) => { // low fog drifting across the road
    const m = glow(0x6f8fd8, 9 + (i % 4) * 3, 0, 0, 0);
    m.scale.y *= 0.3;
    m.userData = { x: (i * 7.3) % 26, z: 6 - i * 3.2, y: 0.5 + (i % 3) * 0.35 };
    return m;
  });

  // A dark street, so the one bright shop stands out
  const dark = paint(0x111a38), dim = lit(0x35508f);
  for (const [x, w, h, z] of [[-7.2, 5, 5.2, -0.5], [-12.6, 5, 7.4, -1.5], [7.2, 5, 4.4, -0.5], [12.6, 5, 6.6, -1.5], [-18, 5, 5, -3], [18, 5, 8, -3]]) {
    box(w, h, 5, dark, x, h / 2, z);
    for (let i = 0; i < 6 && x > 0; i++) if ((i * 7 + Math.abs(x) * 3) % 5 > 1.8) box(0.65, 0.5, 0.05, dim, x + (i % 3 - 1) * 1.4, h * (i < 3 ? 0.45 : 0.75), z + 2.52);
  }

  // The shop: open in front and behind, so the camera can fly through
  const wall = paint(0x5c3828), wood = paint(0x4a2818), shop = new THREE.Group();
  world.add(shop);
  for (const side of [-1, 1]) {
    box(0.2, 3.4, 5, wall, side * 3.2, 1.7, 0, shop);
    box(2, 0.95, 0.2, wall, side * 2.2, 0.47, 2.5, shop);
    box(0.16, 3.4, 0.26, wood, side * 1.2, 1.7, 2.5, shop);
    box(1.6, 3.4, 0.2, wall, side * 2.4, 1.7, -2.5, shop);
    for (const y of [0.8, 1.5, 2.2]) box(0.45, 0.07, 4.2, wood, side * 2.85, y, -0.2, shop);
  }
  const lampLook = lit(0xffd9a0), glass = lit(0xffb95e, { transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false });
  for (const side of [-1, 1]) box(1.9, 1.7, 0.05, glass, side * 2.2, 1.8, 2.5, shop);
  box(6.6, 0.7, 0.3, wood, 0, 3.05, 2.5, shop);
  box(7, 0.22, 5.6, paint(0x2b2140), 0, 3.5, 0, shop);
  box(6.7, 0.12, 5.3, paint(0xdfe9ff), 0, 3.66, 0, shop);
  box(6.4, 0.08, 5, paint(0x6b4027), 0, 0.05, 0, shop);
  for (let i = 0; i < 13; i++) {
    const strip = box(0.51, 0.06, 1.3, paint(i % 2 ? 0xfff6ea : 0xe88a24), -3.06 + i * 0.51, 2.62, 3.05, shop);
    strip.rotation.x = 0.42;
  }
  box(1.1, 1, 2, wood, -1.85, 0.55, -0.7, shop);
  box(1.25, 0.08, 2.15, paint(0xe9c79a), -1.85, 1.08, -0.7, shop);
  const goods = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 0.32, 0.24), paint(0xffffff, { roughness: 0.5 }), 72), tint = new THREE.Color();
  for (let i = 0; i < 72; i++) {
    dummy.position.set((i % 2 ? 1 : -1) * 2.8, 1 + Math.floor(i / 24) * 0.7, -2 + Math.floor((i % 24) / 2) * 0.35);
    dummy.updateMatrix();
    goods.setMatrixAt(i, dummy.matrix);
    goods.setColorAt(i, tint.setHex([0xffb454, 0xfff0d8, 0xd98a34, 0xffffff, 0x8a5a30][(i * 7) % 5]));
  }
  shop.add(goods);
  for (const [x, z] of [[-1.3, 1], [1.3, 0], [-1.3, -1.4]]) {
    box(0.02, 0.7, 0.02, wood, x, 3.1, z, shop);
    mesh(new THREE.SphereGeometry(0.15, 16, 12), lampLook, x, 2.7, z, shop);
  }
  const inside = new THREE.PointLight(WARM, 40, 13, 1.7), front = new THREE.PointLight(WARM, 60, 20, 1.7);
  inside.position.set(0, 2.5, 0);
  front.position.set(0, 2.2, 4.6);
  world.add(inside, front);
  const aura = glow(0xff9a3c, 15, 0, 2, -3.2), doorGlow = glow(0xffc070, 5, 0, 1.5, 2.2);
  const sign = mesh(new THREE.PlaneGeometry(5.2, 1.05), lit(0xffffff, { transparent: true, depthWrite: false }), 0, 4.3, 2.6);
  const signGlow = glow(0xffa040, 7, 0, 4.3, 2.4);

  // Sales valley: one tower a week, and a red outline where sales used to be
  const valley = new THREE.Group();
  valley.position.set(0, 0, -15);
  world.add(valley);
  const valleyLight = new THREE.PointLight(LOSS, 0, 16, 1.6);
  valleyLight.position.set(1.5, 2.6, -12);
  world.add(valleyLight);
  let towers = [];

  // Lost customers, frozen
  const shape = [[0, 0], [0.5, 0], [0.47, 0.35], [0.36, 0.8], [0.3, 1.08], [0.13, 1.2], [0.13, 1.24], [0.27, 1.36], [0.3, 1.52], [0.23, 1.7], [0, 1.78]];
  const figure = new THREE.LatheGeometry(new THREE.SplineCurve(shape.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(44).map((p) => p.setX(Math.max(0, p.x))), 40), rock = new THREE.IcosahedronGeometry(1, 1);
  const corners = rock.attributes.position;
  for (let i = 0; i < corners.count; i++) { // the same corner always moves the same way, so the ice stays closed
    const x = corners.getX(i), y = corners.getY(i), z = corners.getZ(i), k = 1 + 0.13 * Math.sin(x * 9 + y * 13 + z * 7);
    corners.setXYZ(i, x * k, y * k, z * k);
  }
  rock.computeVertexNormals();
  const seams = new THREE.EdgesGeometry(rock, 8);
  const PLACES = [[-1.55, -27], [1.55, -27.4], [-3.1, -28.8], [3.1, -29.2], [-1.6, -31], [1.7, -31.4], [-3.2, -33.4], [3.3, -33.8]];
  const ghosts = PLACES.map(([x, z], i) => {
    const group = new THREE.Group();
    group.position.set(x, 0.15 + i * 0.09, z);
    world.add(group);
    const look = paint(ICE, { emissive: 0x2a6f9f, emissiveIntensity: 0.6, transparent: true, opacity: 0.85 });
    mesh(figure, look, 0, 0, 0, group);
    for (const side of [-1, 1]) mesh(new THREE.SphereGeometry(0.035, 8, 6), lit(0x061022), side * 0.1, 1.53, 0.27, group);
    const ice = mesh(rock, new THREE.MeshPhysicalMaterial({ color: 0xbfeaff, emissive: 0x0c3a5c, transparent: true, opacity: 0.42, roughness: 0.08, metalness: 0.1,
      clearcoat: 1, flatShading: true, depthWrite: false, side: THREE.DoubleSide }), 0, 0.98, 0, group);
    ice.rotation.y = i * 1.3;
    ice.renderOrder = 3;
    const cracks = new THREE.LineSegments(seams, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
    ice.add(cracks);
    const light = glow(ICE, 3, 0, 1, -0.3, group);
    const label = document.createElement("div");
    label.className = "ghost-label";
    host.append(label);
    return { group, look, ice, cracks, light, label, i, warm: 0, here: 0, chips: Array.from({ length: 5 }, (_, k) => [i * 1.7 + k * 1.26, 1 + (k % 3) * 0.5, 0.3 + k * 0.35]) };
  });
  const chips = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.1, 0), lit(0xc9f0ff, { transparent: true, opacity: 0.8 }), 40);
  chips.frustumCulled = false;
  world.add(chips);
  const iceLight = new THREE.PointLight(ICE, 0, 22, 1.5);
  iceLight.position.set(0, 4.5, -25.5);
  world.add(iceLight);

  // The other two leaks: a discount that burns money, and a week with one dark day
  const tag = new THREE.Group();
  tag.position.set(-14.5, 0, -21);
  tag.rotation.y = 0.85;
  world.add(tag);
  const tagLook = paint(LOSS, { emissive: LOSS, emissiveIntensity: 0.7 });
  box(3, 1.7, 0.18, tagLook, 0, 2.1, 0, tag);
  mesh(new THREE.PlaneGeometry(2.7, 1.4), lit(0xffffff, { transparent: true, map: words("SALE", "#fff4e4") }), 0, 2.1, 0.11, tag);
  box(0.12, 1.4, 0.12, wood, 0, 0.6, 0, tag);
  const tagGlow = glow(LOSS, 7, 0, 2, -0.4, tag);
  const days = new THREE.Group();
  days.position.set(14.5, 0, -21);
  days.rotation.y = -0.85;
  world.add(days);
  const posts = Array.from({ length: 7 }, (_, i) => {
    const x = (i - 3) * 0.75, look = lit(WARM);
    box(0.09, 1.7, 0.09, wood, x, 0.85, 0, days);
    return { look, bulb: mesh(new THREE.SphereGeometry(0.22, 16, 12), look, x, 1.85, 0, days), light: glow(WARM, 1.7, x, 1.85, 0.1, days) };
  });
  const marks = Object.fromEntries([["tag", tag, 3.4], ["days", days, 2.7], ["shop", shop, 4.95], ["sales", valley, 3.9]].map(([id, group, top]) => {
    const label = document.createElement("div");
    label.className = "leak-label";
    host.append(label);
    return [id, { group, top, label }];
  }));

  // The owner's gate
  const gate = new THREE.Group(), stone = paint(0x2a3768);
  gate.position.set(0, 0, -47);
  world.add(gate);
  for (const side of [-1, 1]) {
    box(1, 5.4, 1, stone, side * 2.5, 2.7, 0, gate);
    box(1.3, 0.3, 1.3, stone, side * 2.5, 5.5, 0, gate);
  }
  box(6.2, 0.75, 1, stone, 0, 5.2, 0, gate);
  const rim = lit(WARM);
  for (const side of [-1, 1]) box(0.07, 4.8, 0.07, rim, side * 1.95, 2.4, 0.52, gate);
  box(3.95, 0.07, 0.07, rim, 0, 4.8, 0.52, gate);
  const doorLook = paint(0x1b2550, { metalness: 0.5, roughness: 0.4 });
  const doors = [-1, 1].map((side) => {
    const hinge = new THREE.Group();
    hinge.position.set(side * 1.95, 0, 0.2);
    gate.add(hinge);
    box(1.93, 4.75, 0.16, doorLook, -side * 0.97, 2.4, 0, hinge);
    for (const y of [1.2, 2.4, 3.6]) box(1.5, 0.06, 0.05, rim, -side * 0.97, y, 0.1, hinge);
    return hinge;
  });
  const lock = mesh(new THREE.TorusGeometry(0.42, 0.07, 12, 40), rim, 0, 2.4, 0.42, gate);
  const beyond = glow(DONE, 13, 0, 2.6, -1.4, gate), gateGlow = glow(WARM, 9, 0, 2.6, 0.8, gate);
  const plaque = mesh(new THREE.PlaneGeometry(2.2, 0.55), lit(0xffffff, { transparent: true, map: words("OWNER ONLY", "#ffe6c4") }), 0, 5.2, 0.53, gate);
  const gateLight = new THREE.PointLight(WARM, 0, 18, 1.5);
  gateLight.position.set(0, 3, -43.5);
  world.add(gateLight);

  // Snow, rain, embers from the missing sales, and the coins when an offer is kept
  const snow = points(phone ? 260 : 620, 0xe5f1ff, 0.07, true, () => [(Math.random() - 0.5) * 26, Math.random() * 11, (Math.random() - 0.5) * 30]);
  const embers = points(70, 0xffa040, 0.09, true, () => [Math.random(), Math.random(), Math.random()]);
  world.add(snow.cloud, embers.cloud);
  const DROPS = 420, drops = new Float32Array(DROPS * 6), wetSeeds = Array.from({ length: DROPS }, () => [(Math.random() - 0.5) * 18, Math.random() * 10, Math.random() * 16]);
  const rain = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(drops, 3)),
    new THREE.LineBasicMaterial({ color: 0x9dbcff, transparent: true, opacity: 0 }));
  rain.frustumCulled = false;
  world.add(rain);
  const coins = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 18), paint(0xffc04d, { emissive: 0x8a5200, metalness: 0.8, roughness: 0.3 }), 140);
  const coinSeeds = Array.from({ length: 140 }, () => [Math.random() * 6.28, Math.random(), Math.random(), Math.random() * 6]);
  coins.frustumCulled = false;
  world.add(coins);
  const stream = new THREE.InstancedMesh(coins.geometry, coins.material, phone ? 90 : 170);
  const streamSeeds = Array.from({ length: stream.count }, () => [Math.random(), Math.random() - 0.5, Math.random(), Math.random() * 6]);
  stream.frustumCulled = false;
  world.add(stream);
  const scanner = mesh(new THREE.TorusGeometry(2.6, 0.03, 8, 90), lit(0xffffff, { transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  scanner.rotation.x = Math.PI / 2;

  // Everything that changes
  const eye = new THREE.Vector3(9, 15, 34), look = new THREE.Vector3(0, 2, 0), toEye = new THREE.Vector3(), toLook = new THREE.Vector3(), spot = new THREE.Vector3();
  let opened = null, wet = 0, scan = 0, open = 0, wait = 0, off = 0, seenBurst = 0, burstAge = 9, mx = 0, my = 0, px = 0, py = 0, bright = 0, begun = null, flow = 0;
  addEventListener("pointermove", (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; });
  const ease = (from, to, speed, dt) => still ? to : from + (to - from) * (1 - Math.exp(-speed * dt));
  const colour = new THREE.Color(), cold = new THREE.Color(0x2a6f9f), hot = new THREE.Color(0xff9a35), pale = new THREE.Color(ICE), gold = new THREE.Color(0xffd58a);

  function build(s) {
    opened = s.name;
    sign.material.map?.dispose();
    sign.material.map = words(s.title.toUpperCase(), "#fff3e0", "#ff9a2e");
    sign.material.needsUpdate = true;
    for (const t of towers) valley.remove(t.group);
    const gap = Math.min(1, 7.6 / s.weeks.length), top = Math.max(...s.weeks);
    towers = s.weeks.map((sales, i) => {
      const group = new THREE.Group(), high = (3.3 * sales) / top, miss = (3.3 * Math.max(0, s.normal - sales)) / top, bad = miss > high * 0.06;
      group.position.set((i - (s.weeks.length - 1) / 2) * gap, 0, 0);
      valley.add(group);
      box(gap * 0.68, high, gap * 0.68, paint(bad ? 0xffa53a : 0xe4edff, { emissive: bad ? 0xc25e08 : 0x4a69ad, emissiveIntensity: 0.7, roughness: 0.35 }), 0, high / 2 + 0.05, 0, group);
      if (bad) box(gap * 0.68, miss, gap * 0.68, lit(LOSS, { transparent: true, opacity: 0.16, depthWrite: false }), 0, high + miss / 2 + 0.05, 0, group);
      return { group, bad, x: group.position.x, high, miss };
    });
    valley.userData.up = still ? 1 : 0;
  }

  function target(s, t) {
    const { into, out } = window.flight, story = document.getElementById("story");
    const live = s.view && story.offsetHeight && story.getBoundingClientRect().top < innerHeight * 0.75;
    if (live) mix(VIEWS[s.view], VIEWS[s.view], 0);
    else if (out > 0) mix(VIEWS.inside, VIEWS.sales, smooth(out));
    else mix(VIEWS.hero, VIEWS.inside, smooth(into));
    if (!still && !live && into < 0.5) toEye.x += Math.sin(t * 0.22) * 1.6 * (1 - into * 2);
    if (!still && live) { toEye.x += Math.sin(t * 0.25) * 0.35; toEye.y += Math.sin(t * 0.33) * 0.12; }
    return { live, into };
  }
  function mix([a, b], [c, d], k) {
    toEye.set(...a).lerp(spot.set(...c), k);
    toLook.set(...b).lerp(spot.set(...d), k);
  }

  function frame(now, dt) {
    const s = window.scene, t = still ? 2 : now;
    if (!s?.name) return;
    if (s.name !== opened) build(s);
    if (begun === null || !document.body.classList.contains("ready")) { begun = now; if (!still) { camera.position.copy(eye); camera.lookAt(look); renderer.render(world, camera); return announce(); } }

    // Camera. Long trips between places rise a little, so it flies over what is in the way.
    const { live, into } = target(s, t), arrive = still ? 1 : Math.min(1, (now - begun) / 4);
    const speed = live ? 1.15 : arrive < 1 ? 1.1 : 6, trip = eye.distanceTo(toEye);
    if (live) toEye.y += Math.min(2.6, Math.max(0, trip - 2) * 0.22);
    for (const k of ["x", "y", "z"]) { eye[k] = ease(eye[k], toEye[k], speed, dt); look[k] = ease(look[k], toLook[k], speed * 1.15, dt); }
    px = ease(px, mx, 3, dt);
    py = ease(py, my, 3, dt);
    camera.position.set(eye.x + px * 1.1, eye.y - py * 0.6, eye.z);
    camera.lookAt(look);
    const w = host.clientWidth, h = host.clientHeight, wide = innerWidth >= 960;
    off = ease(off, smooth(clamp(into * 1.4)), 5, dt);
    if (wide) camera.setViewOffset(w, h, w * (-0.26 + 0.49 * off), 0, w, h); // shop on the right of the headline, then left of the story
    else {
      const hidden = Math.max(0, -host.getBoundingClientRect().top), strip = h - hidden, scale = 1 + off * (strip / h - 1);
      camera.setViewOffset(w * scale, h * scale, (w * scale - w) / 2, (h * scale) / 2 - off * (hidden + strip / 2) - (1 - off) * h * 0.72, w, h);
    }

    // The shop shines as brightly as it sells, and flickers when sales are down
    const weak = 1 - s.glow, flicker = still ? 1 : 1 - weak * 1.1 * (Math.sin(t * 13) * Math.sin(t * 5.3) > 0.55 ? 1 : 0);
    bright = ease(bright, 0.35 + 0.65 * s.glow, 1.4, dt);
    const b = bright * flicker;
    inside.intensity = 42 * b;
    front.intensity = 62 * b;
    aura.material.opacity = 0.5 * b;
    doorGlow.material.opacity = 0.45 * b * (1 - Math.min(1, into * 1.3));
    signGlow.material.opacity = 0.35 * b;
    sign.material.opacity = 0.35 + 0.65 * b;
    glass.opacity = 0.42 * b;
    lampLook.color.setHex(0xffd9a0).multiplyScalar(0.5 + 0.8 * b);

    // Sales valley
    const atValley = clamp(1 - Math.abs(eye.z + 7.5) / 9);
    valley.userData.up = ease(valley.userData.up, atValley > 0.15 || eye.z < -10 ? 1 : 0, 1.6, dt);
    towers.forEach((tower, i) => { tower.group.scale.y = Math.max(0.001, clamp(valley.userData.up * 1.9 - (i / towers.length) * 0.9)); });
    const missing = towers.filter((x) => x.bad);
    valleyLight.intensity = missing.length ? 26 * atValley : 0;
    embers.cloud.visible = missing.length > 0 && atValley > 0.05;
    if (embers.cloud.visible) embers.move(([a, r, z], i) => {
      const from = missing[i % missing.length], age = (a + t * 0.28) % 1;
      return [from.x + (r - 0.5) * 0.5, (from.high + from.miss) * (1 - age * age) + 0.1, -15 + (z - 0.5) * 0.7 + 0.35];
    });

    // Ghosts: frozen, thawing one by one, and freezing again if the offer did not bring them back
    const there = s.ghosts.length;
    iceLight.intensity = there ? 30 : 0;
    iceLight.color.copy(pale).lerp(gold, (s.stay ?? 1) * s.thaw * 0.8);
    const stay = s.stay === null ? null : Math.round(s.stay * there), trio = still ? 0 : Math.floor(t / 4.5);
    let shown = 0;
    for (const g of ghosts) {
      const who = s.ghosts[g.i], left = stay !== null && g.i >= stay;
      g.here = ease(g.here, who ? 1 : 0, 1.6, dt);
      g.group.visible = g.here > 0.02;
      g.warm = ease(g.warm, left ? 0 : clamp(s.thaw * there - g.i), 1.5, dt);
      g.group.scale.setScalar(Math.max(0.01, g.here));
      g.group.children[0].position.y = g.warm * (0.16 + (still ? 0 : Math.sin(t * 1.8 + g.i) * 0.09));
      g.look.color.copy(pale).lerp(gold, g.warm);
      g.look.emissive.copy(cold).lerp(hot, g.warm);
      g.look.emissiveIntensity = 0.55 + g.warm * 0.75;
      const melt = 1 - g.warm;
      g.ice.scale.set(0.98 * (0.75 + 0.25 * melt), 1.3 * Math.max(0.02, melt), 0.92 * (0.75 + 0.25 * melt));
      g.ice.position.y = 0.98 * melt;
      g.ice.material.opacity = 0.42 * Math.min(1, melt * 1.6);
      g.ice.visible = melt > 0.02;
      g.cracks.material.opacity = 0.1 + 0.9 * Math.sin(Math.PI * clamp(g.warm * 1.6)); // the cracks flash first, then it melts
      g.light.material.color.copy(pale).lerp(hot, g.warm);
      g.light.material.opacity = 0.22 + g.warm * 0.45;
      g.chips.forEach(([a, high, r], k) => { // bits of ice float away while it melts
        const loose = Math.sin(Math.PI * clamp(g.warm));
        dummy.position.set(g.group.position.x + Math.cos(a + t) * (0.9 + r * g.warm), high + g.warm * 1.2, g.group.position.z + Math.sin(a + t) * (0.9 + r));
        dummy.rotation.set(t + a, t * 1.3, 0);
        dummy.scale.setScalar(Math.max(0.0001, loose * (0.6 + r * 0.5)));
        dummy.updateMatrix();
        chips.setMatrixAt(g.i * 5 + k, dummy.matrix);
      });
      // Names for one pair at a time, or one person on a phone
      const turn = there ? (innerWidth >= 1200 ? Math.floor(g.i / 2) === trio % Math.ceil(Math.min(4, there) / 2) : g.i === trio % Math.min(2, there)) : false;
      const visible = who && live && s.view === "ice" && trip < 3 && turn && shown < 2;
      g.label.hidden = !visible;
      if (visible) {
        shown++;
        const state = left ? "Did not come back" : stay !== null ? "Buying again" : g.warm > 0.5 ? "Thawing" : "Frozen";
        write(g.label, [who.customer + " · " + state, "Last order " + who.when, "Worth Rs " + who.spent.toLocaleString("en-US"), who.clue], g.warm > 0.5 ? "warm" : "cold");
        float(g.label, spot.set(g.group.position.x, 2.45 + g.i * 0.09, g.group.position.z), w, h, wide, (g.i % 2 ? 1 : -1) * 0.5);
      }
    }
    chips.instanceMatrix.needsUpdate = true;

    // Discount tag and quiet day
    for (const id of ["tag", "days"]) {
      const m = marks[id], state = s[id]?.state;
      m.label.hidden = !(state && live && s.view === id && trip < 3);
      if (!m.label.hidden) {
        write(m.label, [s[id].amount, s[id].label], state);
        float(m.label, spot.set(0, m.top, 0).applyMatrix4(m.group.matrixWorld), w, h, wide, 0);
      }
    }
    const callout = (id, show, lines) => { // a thin line from a few words to the thing itself
      const m = marks[id];
      m.label.hidden = !show;
      if (!show) return;
      write(m.label, lines, "note");
      float(m.label, spot.set(id === "shop" ? 2.4 : 2.2, m.top, 0).applyMatrix4(m.group.matrixWorld), w, h, wide, 0);
    };
    callout("shop", wide && !live && into < 0.35 && arrive > 0.85 && s.weeks.length, [s.title, s.change]);
    callout("sales", missing.length && trip < 2.5 && (live ? s.view === "sales" : window.flight.out > 0.85), [s.gap, "missing every 4 weeks"]);
    colour.setHex({ testing: WARM, fixed: DONE }[s.tag?.state] ?? LOSS);
    tagLook.color.lerp(colour, 0.08);
    tagLook.emissive.copy(tagLook.color);
    tagGlow.material.color.copy(tagLook.color);
    tagGlow.material.opacity = 0.45 + (still ? 0 : Math.sin(t * 4) * 0.12);
    tag.rotation.z = still ? 0 : Math.sin(t * 1.3) * 0.05;
    posts.forEach((p, i) => {
      const night = i === s.quiet && s.days && s.days.state !== "fixed", low = night ? (s.days.state === "testing" ? 0.5 + Math.sin(t * 5) * 0.25 : 0.12) : 1;
      p.look.color.setHex(s.days?.state === "fixed" && i === s.quiet ? DONE : WARM).multiplyScalar(low);
      p.light.material.opacity = 0.6 * low;
    });

    // The gate opens only for the owner
    wait = ease(wait, s.gate === "waiting" ? 1 : 0, 3, dt);
    open = ease(open, s.gate === "open" ? 1 : 0, 1.3, dt);
    const beat = 0.7 + (still ? 0 : Math.sin(t * 3.2) * 0.3) * wait;
    doors[0].rotation.y = -open * 1.75;
    doors[1].rotation.y = open * 1.75;
    rim.color.setHex(WARM).lerp(colour.setHex(DONE), open).multiplyScalar(0.45 + wait * beat * 0.9 + open * 0.8);
    lock.scale.setScalar(Math.max(0.001, 1 - open * 1.4));
    lock.rotation.z = t * 0.8;
    plaque.material.opacity = clamp((-24 - eye.z) / 7);
    gateGlow.material.opacity = wait * beat * 0.4;
    beyond.material.opacity = open * 0.85;
    gateLight.color.setHex(WARM).lerp(colour.setHex(DONE), open);
    gateLight.intensity = 10 + wait * beat * 32 + open * 45;

    // Weather, always around the camera
    snow.move(([x, y, z]) => [eye.x + ((x + t * 0.5 + 1300) % 26) - 13 + Math.sin(t + z) * 0.3, 11 - ((11 - y + t * 0.75) % 11), eye.z - 9 + z]);
    snow.cloud.material.opacity = 0.75 * (1 - wet) * (eye.z < 2.4 && eye.z > -2.6 ? 0 : 1);
    wet = ease(wet, s.rain ? 1 : 0, 2, dt);
    rain.material.opacity = wet * 0.6;
    rain.visible = wet > 0.02;
    if (rain.visible) {
      wetSeeds.forEach(([x, y, z], i) => {
        const top = 10 - ((y + t * 13) % 10);
        drops.set([eye.x + x, top, eye.z - z, eye.x + x - 0.05, top - 0.55, eye.z - z], i * 6);
      });
      rain.geometry.attributes.position.needsUpdate = true;
    }

    // The agent's scan, wherever it is looking
    scan = ease(scan, s.scan && live && s.view !== "gate" ? 1 : 0, 3, dt);
    scanner.visible = scan > 0.02;
    scanner.position.set(look.x, 0.4 + (Math.sin(t * 1.7) + 1) * 1.6, s.view === "ice" ? -29.5 : look.z);
    scanner.scale.setScalar(s.view === "ice" ? 1.7 : s.view === "sales" ? 1.6 : 1);
    scanner.material.opacity = scan * 0.9;

    // After approval, coins stream out of the gate and down the road to the shop
    flow = ease(flow, s.flow ? 1 : 0, 0.9, dt);
    stream.visible = flow > 0.02 && !still;
    if (stream.visible) {
      streamSeeds.forEach(([a, r, high, spin], i) => {
        const age = (a + t * 0.075) % 1, sway = Math.sin(age * 22 + spin);
        dummy.position.set(r * 3 + sway * 0.5, 0.7 + high * 1.9 + Math.sin(t * 1.6 + spin) * 0.25, -47 + age * 48);
        dummy.rotation.set(spin + t * 2.5, spin, t * 2);
        dummy.scale.setScalar(Math.max(0.0001, i / stream.count < flow ? Math.min(1, age * 12, (1 - age) * 12) * clamp((dummy.position.distanceTo(eye) - 3.5) / 3) : 0));
        dummy.updateMatrix();
        stream.setMatrixAt(i, dummy.matrix);
      });
      stream.instanceMatrix.needsUpdate = true;
    }
    for (const m of mist) {
      const d = m.userData;
      m.position.set(((d.x + t * 0.35) % 26) - 13, d.y, d.z);
      m.material.opacity = 0.075 * clamp(Math.abs(eye.z - d.z) / 6);
    }
    if (hud) hud.textContent = `CAM ${[eye.x, eye.y, eye.z].map((n) => (n < 0 ? "-" : "+") + Math.abs(n).toFixed(1).padStart(4, "0")).join(" ")}  ${(live ? s.view : into < 0.5 ? "street" : window.flight.out > 0.5 ? "sales" : "shop").toUpperCase()}`;

    if (s.burst !== seenBurst) { seenBurst = s.burst; burstAge = 0; }
    burstAge += dt;
    coins.visible = burstAge < 4 && !still;
    if (coins.visible) {
      coinSeeds.forEach(([a, up, out, spin], i) => {
        const wideBy = (0.5 + out * 2) * burstAge;
        dummy.position.set(Math.cos(a) * wideBy, Math.max(0.1, 1 + (4.5 + up * 4.5) * burstAge - 4.2 * burstAge * burstAge), -29 + Math.sin(a) * wideBy);
        dummy.rotation.set(spin + burstAge * 8, spin, burstAge * 6);
        dummy.scale.setScalar(Math.min(1, 4 - burstAge));
        dummy.updateMatrix();
        coins.setMatrixAt(i, dummy.matrix);
      });
      coins.instanceMatrix.needsUpdate = true;
    }
    renderer.render(world, camera);
  }

  const hud = document.getElementById("coords");
  let told = false;
  function announce() { if (!told) { told = true; window.worldReady = true; document.dispatchEvent(new Event("world")); } }

  function write(label, lines, state) {
    const key = lines.join("|");
    label.dataset.state = state;
    if (label.dataset.words === key) return;
    label.dataset.words = key;
    label.replaceChildren(...lines.map((line, i) => Object.assign(document.createElement(i ? "span" : "b"), { textContent: line })));
  }
  function float(label, at, w, h, wide, lean) {
    at.project(camera);
    const half = label.offsetWidth / 2 + 6, tall = label.offsetHeight, room = wide ? w * 0.51 : w;
    const hidden = wide ? 0 : Math.max(0, -host.getBoundingClientRect().top);
    const x = Math.min(room - half, Math.max(half, ((at.x + 1) / 2) * w + lean * half)), y = Math.max(hidden + tall + (wide ? 150 : 120), ((1 - at.y) / 2) * h - 36);
    label.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
  }

  function points(count, color, size, moving, make) {
    const seeds = Array.from({ length: count }, make), at = new Float32Array(count * 3);
    seeds.forEach((p, i) => at.set(p, i * 3));
    const cloud = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(at, 3)),
      new THREE.PointsMaterial({ color, size, transparent: true, opacity: 0.8, depthWrite: false, fog: moving, map: halo, blending: THREE.AdditiveBlending }));
    cloud.material.size = size * 2.2; // the soft edge of the picture makes a point look smaller
    cloud.frustumCulled = false;
    return { cloud, move(f) { seeds.forEach((p, i) => at.set(f(p, i), i * 3)); cloud.geometry.attributes.position.needsUpdate = true; } };
  }

  let quality = 1;
  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6) * quality);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w > h ? 42 : 52;
    camera.updateProjectionMatrix();
    draw();
  }

  // Draw only while the world can be seen. With animation paused, draw only when something changes.
  // On a slow device the picture gets softer instead of jerky.
  let last = 0, seen = true, pending = false, slow = 0, frames = 0;
  function loop(ms) {
    pending = false;
    const now = ms / 1000, gap = now - last || 0.016, dt = Math.min(0.05, gap);
    if (begun !== null && gap < 0.5) { slow += gap; frames++; }
    if (frames === 45) { if (slow / 45 > 0.024 && quality > 0.5) { quality *= 0.8; resize(); } slow = frames = 0; }
    last = now;
    if (seen && !document.hidden) frame(now, dt);
    if (!still && seen && !document.hidden) draw();
  }
  function draw() { if (!pending) { pending = true; requestAnimationFrame(loop); } }
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; draw(); }).observe(host);
  new ResizeObserver(resize).observe(host);
  for (const name of ["visibilitychange", "scene"]) document.addEventListener(name, draw);
  document.addEventListener("motion", () => { still = window.calm; draw(); });
  addEventListener("scroll", draw, { passive: true });
  document.body.classList.add("solid");
  resize();
  if (still) announce();
}

function land(x, z) {
  const side = clamp((Math.abs(x) - 5) / 14), far = clamp((Math.hypot(x, z + 18) - 26) / 24);
  const clear = Math.max(side * clamp((-z - 6) / 12), far);
  return Math.sin(x * 1.7 + z * 2.3) * 0.02 + clear * (1.6 + Math.sin(x * 0.21 + z * 0.13) * 1.8 + Math.abs(Math.sin(x * 0.17 - z * 0.24)) * 4.2);
}

function picture(w, h, paint) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext("2d"));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
function words(text, color, neon) {
  return picture(1024, 256, (c) => {
    c.textAlign = "center";
    c.textBaseline = "middle";
    let size = 170;
    do c.font = `800 ${size -= 6}px "Bricolage Grotesque", system-ui, sans-serif`; while (c.measureText(text).width > 940);
    if (neon) { c.shadowColor = neon; c.shadowBlur = 40; }
    c.fillStyle = color;
    for (let i = 0; i < (neon ? 3 : 1); i++) c.fillText(text, 512, 132);
  });
}
