// The night bazaar. It only draws what app.js puts in window.scene:
//   name, title    the business on the signboard
//   glow           0 to 1, sales now compared with the better period: how brightly the shop shines
//   weeks, normal  weekly sales, and the best week of the earlier period (0 if sales did not fall)
//   raised         how many of the five fallen letters stand again: one for every offer that worked
//   view           where the camera is while the agent works: shop, sales, ice, tag, days or gate
//   rain, scan     the weather is being tested; the agent is searching with its torch
//   ghosts         lost customers from the server; thaw 0 to 1; stay: share that kept buying, or null
//   tag, days      the other two leaks: null, or { label, amount, state }
//   gate, flow     closed, waiting or open; coins stream back to the shop once the owner approved
//   burst          goes up when an offer is kept
//   map            a company with many branches, on a model table in the sky: { id, branches, marks, sweep, pick }
// Until the agent starts, scrolling flies the camera down the lane (window.flight, moved by GSAP).
import * as THREE from "./vendor/three.module.min.js";
import { MOUSTACHE } from "./ustad.js";

const host = document.getElementById("stage"), narrow = innerWidth < 960;
const WARM = 0xffa64d, LAMP = 0xffc98a, ICE = 0xa9dcf0;
const TABLE = 70; // how high above the street the model table floats
const VIEWS = { // camera position and the point it looks at
  hero: narrow ? [[0.6, 2.3, 18], [0, 2.5, 0]] : [[-2.2, 1.55, 13.6], [-2.5, 2.35, 0]], inside: [[0.3, 1.7, 2.6], [-0.3, 1.3, -6]],
  shop: narrow ? [[0.6, 2.3, 16.5], [0, 2.1, 0]] : [[-1.5, 1.9, 14], [-2.6, 1.7, 0]], sales: [[0.3, 2.3, -3.6], [0, 1.35, -14]],
  map: narrow ? [[0, TABLE + 19, 16], [0, TABLE, -1.6]] : [[0.3, TABLE + 13, 19.4], [-0.75, TABLE, 0.6]],
  ice: [[0, 1.75, -18.4], [0, 1.45, -29]], gate: [[0, 1.6, -33.2], [0, 3.5, -47]], tag: [[-6.4, 2, -15.5], [-13, 2.1, -21]], days: [[6.4, 2.2, -15.5], [13, 1.7, -21]],
};
// Where Ustad Ji stands in each view. He walks there, and faces the visitor when he arrives.
const SPOTS = { hero: narrow ? [1.2, 7.4] : [0.4, 6.6], inside: [-1.15, -9.6], sales: [-1.15, -9.6], ice: [0, -25], gate: [1.75, -42.6], tag: [-9.85, -20], days: [11.2, -18.2], map: [-2.4, 6.4] };
const FALLS = 6.2; // seconds until the lights fail and SALES falls
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x) => x * x * (3 - 2 * x);
// The outlines of S, A, L and E in the typeface Anton (SIL Open Font License), 1 unit tall
const GLYPHS = {"S":[0.537,[["M",0.282,-0.009],["Q",0.145,-0.009,0.084,0.059],["Q",0.024,0.127,0.024,0.276],["L",0.024,0.374],["L",0.222,0.374],["L",0.222,0.249],["Q",0.222,0.214,0.232,0.195],["Q",0.243,0.175,0.269,0.175],["Q",0.296,0.175,0.307,0.191],["Q",0.317,0.207,0.317,0.243],["Q",0.317,0.289,0.308,0.32],["Q",0.299,0.351,0.276,0.379],["Q",0.254,0.407,0.214,0.445],["L",0.124,0.53],["Q",0.024,0.625,0.024,0.747],["Q",0.024,0.875,0.083,0.942],["Q",0.143,1.009,0.255,1.009],["Q",0.393,1.009,0.45,0.936],["Q",0.508,0.863,0.508,0.713],["L",0.305,0.713],["L",0.305,0.782],["Q",0.305,0.802,0.293,0.814],["Q",0.281,0.825,0.261,0.825],["Q",0.237,0.825,0.226,0.812],["Q",0.215,0.798,0.215,0.777],["Q",0.215,0.756,0.227,0.732],["Q",0.238,0.707,0.272,0.676],["L",0.387,0.565],["Q",0.422,0.532,0.451,0.495],["Q",0.48,0.459,0.497,0.41],["Q",0.515,0.361,0.515,0.291],["Q",0.515,0.151,0.463,0.071],["Q",0.411,-0.009,0.282,-0.009]]],"A":[0.565,[["M",0.017,0.0],["L",0.114,1.0],["L",0.453,1.0],["L",0.548,0.0],["L",0.359,0.0],["L",0.344,0.161],["L",0.224,0.161],["L",0.211,0.0],["M",0.238,0.321],["L",0.329,0.321],["L",0.285,0.83],["L",0.276,0.83]]],"L":[0.463,[["M",0.044,0.0],["L",0.044,1.0],["L",0.244,1.0],["L",0.244,0.17],["L",0.45,0.17],["L",0.45,0.0]]],"E":[0.479,[["M",0.044,0.0],["L",0.044,1.0],["L",0.444,1.0],["L",0.444,0.807],["L",0.248,0.807],["L",0.248,0.612],["L",0.436,0.612],["L",0.436,0.424],["L",0.248,0.424],["L",0.248,0.195],["L",0.457,0.195],["L",0.457,0.0]]]};
let still = window.calm; // the animation button in app.js changes this

let seed = 7; // the same street every time
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const between = (a, b) => a + random() * (b - a);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
} catch {
  import("./flat.js"); // no WebGL: the same story, drawn in 2D
}
if (renderer) document.fonts.load('80px Gulzar', "اضافہ").catch(() => {}).then(start);

function start() {
  const phone = Math.min(innerWidth, innerHeight) < 600;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  host.prepend(renderer.domElement);
  const world = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200), dummy = new THREE.Object3D();
  camera.layers.enable(1); // layer 1 is left out of the reflections in the wet stone
  world.background = new THREE.Color(0x05080c);
  world.fog = new THREE.FogExp2(0x0a1218, 0.026);
  world.environment = studio(renderer);
  world.environmentIntensity = 0.32;

  const mesh = (shape, look, x = 0, y = 0, z = 0, parent = world, shade = true) => {
    const m = new THREE.Mesh(shape, look);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = shade;
    parent.add(m);
    return m;
  };
  const box = (w, h, d, look, x, y, z, parent) => mesh(new THREE.BoxGeometry(w, h, d), look, x, y, z, parent);
  const paint = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...more });
  const lit = (color, more) => new THREE.MeshBasicMaterial({ color, ...more });
  const many = (shape, look, count, put, parent = world) => {
    const m = new THREE.InstancedMesh(shape, look, count);
    for (let i = 0; i < count; i++) { dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); put(dummy, i, m); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); }
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    parent.add(m);
    return m;
  };
  const halo = picture(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#fff"); g.addColorStop(0.2, "#ffffff80"); g.addColorStop(0.5, "#ffffff1c"); g.addColorStop(1, "#ffffff00");
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  });
  const glow = (color, size, x, y, z, parent = world, opacity = 1) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    s.scale.setScalar(size);
    s.position.set(x, y, z);
    s.layers.set(1);
    parent.add(s);
    return s;
  };

  // Surfaces, painted here so nothing has to be downloaded
  const plaster = (tint) => surface(512, tint, (c, bump) => {
    blots(c, bump, 260, 512, 10, 90, 0.05);
    for (let i = 0; i < 26; i++) { // damp running down from the roof
      const x = random() * 512, w = between(4, 26), g = c.createLinearGradient(0, 0, 0, between(120, 460));
      g.addColorStop(0, "#0008"); g.addColorStop(1, "#0000"); c.fillStyle = g; c.fillRect(x, 0, w, 512);
    }
    for (let i = 0; i < 9; i++) { // plaster fallen off the bricks
      const x = random() * 480, y = random() * 480, w = between(30, 110), h = between(20, 70);
      for (let r = 0; r < h / 11; r++) for (let k = 0; k < w / 24; k++) {
        const bx = x + k * 24 + (r % 2) * 12 + between(-3, 3), by = y + r * 11;
        c.fillStyle = `hsl(${between(10, 20)} 42% ${between(20, 32)}%)`; c.fillRect(bx, by, 22, 9);
        bump.fillStyle = "#555"; bump.fillRect(bx, by, 22, 9);
      }
    }
  });
  const shutter = surface(256, "#4c5a5c", (c, bump) => {
    for (let y = 0; y < 256; y += 16) {
      for (const [k, light, dark] of [[c, "#ffffff16", "#0007"], [bump, "#fff", "#000"]]) { const g = k.createLinearGradient(0, y, 0, y + 16); g.addColorStop(0, dark); g.addColorStop(0.45, light); g.addColorStop(1, dark); k.fillStyle = g; k.fillRect(0, y, 256, 16); }
    }
    for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(${between(90, 140)},${between(45, 65)},20,${between(0.05, 0.3)})`; c.fillRect(random() * 256, random() * 256, between(1, 5), between(8, 70)); }
  });
  const timber = (tint) => surface(256, tint, (c, bump) => {
    for (let i = 0; i < 170; i++) { const x = random() * 256, v = random(); c.fillStyle = v > 0.6 ? "#ffffff0c" : "#00000030"; c.fillRect(x, 0, between(0.5, 3), 256); bump.fillStyle = "#0004"; bump.fillRect(x, 0, 1.5, 256); }
    for (const x of [0, 64, 128, 192]) { c.fillStyle = "#000a"; c.fillRect(x, 0, 2, 256); bump.fillStyle = "#000"; bump.fillRect(x, 0, 3, 256); }
  });
  const using = ({ map, bump }, rx, ry, more = {}) => {
    const a = map.clone(), b = bump.clone();
    for (const t of [a, b]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); }
    return new THREE.MeshStandardMaterial({ map: a, bumpMap: b, bumpScale: 2.5, roughness: 0.92, ...more });
  };
  const WALLS = [plaster("#6f6552"), plaster("#4f665f"), plaster("#7a5a47"), plaster("#57606b")], teak = timber("#4a2d1b"), old = timber("#2f4d49");

  // Wet stone street. Puddles reflect the lamps; the stone between them stays dull.
  const stones = surface(1024, "#23272a", (c, bump) => {
    bump.fillStyle = "#000"; bump.fillRect(0, 0, 1024, 1024);
    for (let r = 0; r < 16; r++) for (let x = -(r % 2) * 45; x < 1024;) {
      const w = between(62, 118), v = between(16, 27);
      c.fillStyle = `hsl(${between(195, 215)} 7% ${v}%)`; round(c, x + 3, r * 64 + 3, w - 6, 58, 12);
      const shade = Math.floor(between(120, 235)); bump.fillStyle = `rgb(${shade},${shade},${shade})`; round(bump, x + 5, r * 64 + 5, w - 10, 54, 14);
      x += w;
    }
    blots(c, bump, 200, 1024, 10, 90, 0.05);
  });
  const street = new THREE.Mesh(new THREE.PlaneGeometry(70, 90), using(stones, 11, 14, { roughness: 0.52, metalness: 0.05, bumpScale: 5 }));
  street.rotation.x = -Math.PI / 2;
  street.position.set(0, 0, -18);
  street.receiveShadow = true;
  world.add(street);
  let wetStreet = null;
  if (!phone) {
    const wet = wetStreet = new THREE.Reflector(new THREE.PlaneGeometry(26, 80), { textureWidth: 512, textureHeight: 320, multisample: 0, clipBias: 0.002, shader: {
      name: "Wet", uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, grit: { value: stones.bump } },
      vertexShader: "uniform mat4 textureMatrix; varying vec4 v; varying vec3 p; void main() { v = textureMatrix * vec4(position, 1.0); vec4 w = modelMatrix * vec4(position, 1.0); p = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `uniform sampler2D tDiffuse, grit; varying vec4 v; varying vec3 p;
        float hash(vec2 a) { return fract(sin(dot(a, vec2(12.9898, 78.233))) * 43758.5453); }
        float noise(vec2 a) { vec2 i = floor(a), f = fract(a); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
        void main() {
          float stone = texture2D(grit, p.xz * vec2(0.157, -0.156)).r;
          float pool = smoothstep(0.42, 0.72, noise(p.xz * 0.34) * 0.65 + noise(p.xz * 1.1) * 0.35);
          float far = distance(p, cameraPosition);
          vec2 uv = v.xy / v.w + (stone - 0.5) * 0.014 * (1.0 - pool);
          vec3 sum = vec3(0.0);
          float spread = mix(0.02, 0.004, pool);
          for (int i = -3; i <= 3; i++) sum += min(texture2D(tDiffuse, uv + vec2(0.0, float(i) * spread * 0.5)).rgb, 2.5);
          gl_FragColor = vec4(sum / 7.0 * mix(0.16, 0.62, pool) * exp(-far * 0.028), 1.0);
        }` } });
    wet.rotation.x = -Math.PI / 2;
    wet.position.set(0, 0.012, -14);
    Object.assign(wet.material, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    wet.layers.set(1);
    world.add(wet);
  }

  // Light: a cold moon, the shop's own lamps throwing long shadows into the street, and bulbs on wires
  world.add(new THREE.HemisphereLight(0x5f8fa8, 0x0c1014, 0.85));
  const moon = new THREE.DirectionalLight(0x9cc6dc, 1.7);
  moon.position.set(-9, 17, 10);
  world.add(moon);
  const inside = new THREE.PointLight(LAMP, 30, 12, 1.6), spill = new THREE.SpotLight(WARM, 260, 26, 1.05, 0.7, 1.55);
  inside.position.set(0, 2.5, -0.4);
  spill.position.set(0.4, 2.5, 0.8);
  spill.target.position.set(-1.6, 0, 9);
  spill.castShadow = true;
  spill.shadow.mapSize.set(phone ? 512 : 1024, phone ? 512 : 1024);
  spill.shadow.bias = -0.002;
  spill.shadow.camera.near = 1.2;
  world.add(inside, spill, spill.target);
  const lane = [[-3, 4.4, 6.5], [2.6, 4.2, -9]].map(([x, y, z]) => { const l = new THREE.PointLight(WARM, 26, 15, 1.7); l.position.set(x, y, z); world.add(l); return l; });

  // The lane: old houses, shops shut for the night
  const windowLook = lit(0x9b6a34);
  const house = (x, z, w, h, d, k, face) => { // face: -1 or 1 looks across the lane, 0 looks towards the camera
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = face * Math.PI / 2;
    world.add(g);
    const dim = { color: 0x5d6468 }, wall = using(WALLS[k % 4], w / 5, h / 5, dim);
    box(w, h, d, wall, 0, h / 2, -d / 2, g);
    box(w + 0.3, 0.22, 0.5, wall, 0, h, 0, g);
    box(w + 0.1, 0.14, 0.35, wall, 0, 3.35, 0.05, g);
    const bays = Math.max(1, Math.round(w / 3.2));
    for (let i = 0; i < bays; i++) {
      const bx = (i - (bays - 1) / 2) * (w / bays), bw = w / bays - 0.7;
      box(bw, 2.35, 0.1, using(shutter, 1, 1.4, { metalness: 0.45, roughness: 0.55, ...dim }), bx, 1.2, 0.05, g);
      box(bw + 0.2, 0.16, 0.3, wall, bx, 2.45, 0.1, g);
      box(bw, 0.5, 0.06, using(old, 1, 0.4, dim), bx, 2.84, 0.09, g);
      for (let f = 1; f * 2.9 + 1.7 < h; f++) {
        const wy = 2.1 + f * 2.35, on = (k * 3 + i * 5 + f * 2) % 9 === 0;
        box(1, 1.45, 0.12, using(old, 1, 1, dim), bx, wy, 0.02, g);
        if (on) mesh(new THREE.PlaneGeometry(0.72, 1.15), windowLook, bx, wy, 0.09, g, false);
        for (const q of [-0.24, 0, 0.24]) box(0.045, 1.3, 0.05, using(old, 0.2, 1, dim), bx + q, wy, 0.12, g);
        if ((k + i) % 2 === 0) { // a small wooden balcony
          box(1.7, 0.1, 0.7, using(teak, 1, 1), bx, wy - 0.85, 0.35, g);
          for (let r = 0; r < 8; r++) box(0.04, 0.55, 0.04, using(teak, 0.2, 1), bx - 0.78 + r * 0.223, wy - 0.55, 0.66, g);
          box(1.7, 0.07, 0.07, using(teak, 1, 0.2), bx, wy - 0.26, 0.66, g);
        }
      }
    }
  };
  [[-7, 6.8, 6.6], [7, 6.6, 8.4], [-14, 6.6, 8], [14, 6.6, 6.4]].forEach(([x, w, h], i) => house(x, 0.6 - Math.abs(x) * 0.05, w, h, 5, i, 0));
  [[-7.6, -5.5, 6, 7], [7.6, -5.5, 6, 6], [-7.6, -11.4, 5.4, 6], [7.6, -11.4, 5.4, 8], [-7.4, -28.6, 7, 7.5], [7.4, -28.6, 7, 6], [-7.4, -36.4, 8, 6.4], [7.4, -36.4, 8, 8], [-7.4, -43.6, 6, 8], [7.4, -43.6, 6, 7]]
    .forEach(([x, z, w, h], i) => house(x, z, w, h, 4, i + 1, x < 0 ? 1 : -1));
  for (const x of [-20, 20]) house(x, -22, 14, 8, 4, 2, x < 0 ? 1 : -1);

  // Wires and bulbs across the lane
  const wireLook = new THREE.LineBasicMaterial({ color: 0x050505 }), bulbs = [], strings = [];
  const wire = (a, b, sag, light) => {
    const at = (k) => new THREE.Vector3().lerpVectors(a, b, k).setY(a.y + (b.y - a.y) * k - Math.sin(Math.PI * k) * sag);
    strings.push(new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 25 }, (_, i) => at(i / 24))), wireLook));
    if (light) for (let i = 1; i < light; i++) bulbs.push(at(i / light));
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  wire(V(-9.5, 5.6, 0.9), V(6.6, 4.9, 7.5), 0.9, 13);
  wire(V(-7.4, 5.2, -7), V(7.4, 5.4, -11), 1, 14);
  wire(V(7.4, 5.3, -4), V(-7.4, 5, -13), 1.1, 14);
  wire(V(-7.2, 5.4, -27), V(7.2, 5.2, -35), 1.1, 12);
  world.add(...strings);
  const bulbLook = lit(0xffd08c);
  bulbLook.color.multiplyScalar(2.6);
  const lights = many(new THREE.SphereGeometry(0.055, 10, 8), bulbLook, bulbs.length, (d, i) => d.position.copy(bulbs[i]).setY(bulbs[i].y - 0.1));
  lights.castShadow = false;

  // The shop, open at the front and the back so the camera can fly through
  const shop = new THREE.Group(), brick = using(WALLS[2], 0.8, 0.9), wood = using(teak, 1, 1);
  world.add(shop);
  for (const side of [-1, 1]) {
    box(0.25, 3.2, 5, brick, side * 3.2, 1.6, 0, shop);
    box(1.4, 3.2, 0.2, brick, side * 2.5, 1.6, -2.5, shop);
    box(0.3, 3.2, 0.36, using(teak, 0.4, 1.4), side * 3.1, 1.6, 2.5, shop);
    for (const y of [0.55, 1.15, 1.75, 2.35]) box(0.5, 0.05, 4.3, wood, side * 2.85, y, -0.2, shop);
  }
  box(6.7, 3.3, 5.2, using(WALLS[2], 1.4, 0.7), 0, 4.95, 0, shop); // the floor above
  for (const x of [-1.8, 0, 1.8]) {
    box(1.15, 1.7, 0.12, using(old, 1, 1), x, 5.2, 2.62, shop);
    if (x) mesh(new THREE.PlaneGeometry(0.85, 1.35), windowLook, x, 5.2, 2.7, shop, false);
    for (const q of [-0.28, 0, 0.28]) box(0.05, 1.5, 0.06, using(old, 0.2, 1), x + q, 5.2, 2.72, shop);
  }
  box(6.9, 0.25, 5.5, brick, 0, 6.65, 0, shop);
  box(6.4, 0.06, 5, using(teak, 3, 3, { roughness: 0.5 }), 0, 0.03, 0, shop);
  box(6.7, 0.1, 5.2, wood, 0, 3.25, 0, shop);
  box(6.5, 0.16, 0.5, using(stones, 1, 0.1), 0, 0.06, 2.75, shop);
  const roller = mesh(new THREE.CylinderGeometry(0.28, 0.28, 5.9, 20), using(shutter, 6, 1, { metalness: 0.5, roughness: 0.5 }), 0, 2.98, 2.45, shop);
  roller.rotation.z = Math.PI / 2;
  box(5.9, 0.42, 0.06, using(shutter, 1.6, 0.25, { metalness: 0.5, roughness: 0.5 }), 0, 2.72, 2.62, shop);
  const cloth = new THREE.PlaneGeometry(6.6, 1.7, 40, 8), folds = cloth.attributes.position;
  for (let i = 0; i < folds.count; i++) { const x = folds.getX(i), y = folds.getY(i); folds.setZ(i, Math.sin(x * 4.4) * 0.05 * (0.85 - y) - Math.pow(0.85 - y, 2) * 0.05); }
  cloth.computeVertexNormals();
  const awning = mesh(cloth, new THREE.MeshStandardMaterial({ map: stripes(), roughness: 1, side: THREE.DoubleSide, emissive: 0x3a1604, emissiveIntensity: 0.6 }), 0, 3.02, 3.3, shop);
  awning.rotation.x = -1.12;
  box(1.2, 0.95, 2.1, wood, -1.75, 0.48, -0.5, shop);
  box(1.35, 0.07, 2.25, using(stones, 0.4, 0.4, { roughness: 0.3 }), -1.75, 0.99, -0.5, shop);
  // Jars, tins and sacks on the shelves
  const tones = [0xb4471f, 0xd99a3b, 0xe8dcc0, 0x3c6b58, 0x7b2b2b, 0x8f9a8a, 0xc9742b];
  const colourful = (m, i) => m.setColorAt(i, new THREE.Color(tones[Math.floor(random() * tones.length)]));
  many(new THREE.CylinderGeometry(0.11, 0.11, 0.34, 14), paint(0xffffff, { roughness: 0.35, metalness: 0.3 }), 110, (d, i, m) => {
    d.position.set((i % 2 ? 1 : -1) * between(2.72, 2.9), [0.75, 1.35, 1.95, 2.55][Math.floor(i / 2) % 4], -2.1 + Math.floor(i / 8) * 0.29 + between(-0.04, 0.04));
    d.scale.set(between(0.75, 1.15), between(0.6, 1.1), between(0.75, 1.15));
    colourful(m, i);
  }, shop);
  many(new THREE.BoxGeometry(0.15, 0.12, 0.15), paint(0xb08452, { roughness: 0.85 }), 74, (d, i) => { // parcels in crates outside: any kind of shop
    const crate = i % 2, k = Math.floor(i / 2);
    d.position.set((crate ? 2.35 : -2.4) + (k % 6 - 2.5) * 0.17 + between(-0.02, 0.02), 0.62 + (k > 24 ? 0.13 : 0), 3.2 + (Math.floor(k / 6) % 4) * 0.17);
  }, shop);
  for (const x of [-2.4, 2.35]) { const c = box(1.2, 0.55, 0.85, using(teak, 1, 0.5), x, 0.3, 3.45, shop); c.rotation.x = 0.06; }
  many(new THREE.SphereGeometry(0.3, 16, 12), paint(0xb9a47c), 5, (d, i) => { d.position.set([2, 2.5, 2.2, -2.6, -2.3][i], [0.3, 0.3, 0.75, 0.3, 0.3][i], [1.6, 1.5, 1.4, 1.7, 1.2][i]); d.scale.set(1, 1.15, 0.85); }, shop);
  const steel = paint(0xb8bcc0, { metalness: 0.9, roughness: 0.28 });
  const lampLook = lit(LAMP);
  for (const [x, z] of [[-1.2, 1.6], [1.2, 1.6], [0, -1.2]]) {
    box(0.015, 0.7, 0.015, paint(0x111111), x, 2.9, z, shop);
    const shade = mesh(new THREE.ConeGeometry(0.22, 0.18, 20, 1, true), paint(0x21443d, { side: THREE.DoubleSide, metalness: 0.4, roughness: 0.4 }), x, 2.56, z, shop, false);
    shade.castShadow = false;
    mesh(new THREE.SphereGeometry(0.075, 14, 10), lampLook, x, 2.47, z, shop, false);
  }
  const sign = mesh(new THREE.PlaneGeometry(6.3, 1.15), new THREE.MeshStandardMaterial({ roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.4 }), 0, 3.86, 2.8, shop);
  sign.rotation.x = 0.1;
  box(6.5, 1.32, 0.08, wood, 0, 3.86, 2.7, shop).rotation.x = 0.1;
  const aura = glow(WARM, 9, 0, 1.7, -0.5, world, 0.3);

  // SALES, in five heavy letters. They stand if sales did not fall.
  const LETTER = narrow ? 1.6 : 1.85, letterLook = paint(0xe9e4d8, { roughness: 0.5 }), letterSide = paint(0xb58432, { roughness: 0.6, metalness: narrow ? 0.2 : 0.6, envMapIntensity: 1.3 });
  const FALL = [-0.2, -0.27, -0.36, -0.5, -1.5]; // they topple like dominoes: each leans on the next, the last lies flat
  const total = [..."SALES"].reduce((sum, ch) => sum + GLYPHS[ch][0] + 0.03, 0) * LETTER;
  let pen = narrow ? -total / 2 - 0.4 : -7.1;
  const letters = [..."SALES"].map((ch, i) => {
    const [width, path] = GLYPHS[ch], shape = new THREE.ShapePath();
    for (const [op, ...n] of path) { if (op === "M") shape.moveTo(...n); else if (op === "L") shape.lineTo(...n); else if (op === "Q") shape.quadraticCurveTo(...n); else shape.bezierCurveTo(...n); }
    const solid = new THREE.ExtrudeGeometry(shape.toShapes(), { depth: 0.2, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 8 });
    solid.translate(-width / 2, 0, -0.1);
    const g = new THREE.Group();
    g.position.set(pen + (width * LETTER) / 2, 0.03, narrow ? 6 : 4.4);
    g.rotation.order = "ZXY";
    g.scale.setScalar(LETTER);
    pen += (width + 0.03) * LETTER;
    world.add(g);
    const front = letterLook.clone();
    mesh(solid, [front, letterSide], 0, 0, 0, g);
    return { g, width: width * LETTER, angle: 0, speed: 0, hit: 9, x: g.position.x, landed: false, hop: 0, rise: 0, base: g.position.z, front, win: 0, gold: 0 };
  });
  const puffs = letters.map(() => Array.from({ length: 3 }, () => glow(0xb9a78a, 1, 0, 0, 0, world, 0)));

  const chalk = letterLook.color.clone(), treasure = new THREE.Color(0xf0b84a);

  // Lightning that strikes the word, and a wave of light over the wet street
  const BOLT = 34, bolt = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6), lit(0xdff2ff, { fog: false }), BOLT);
  bolt.material.color.multiplyScalar(5);
  bolt.frustumCulled = false;
  bolt.visible = false;
  world.add(bolt);
  function forge() { // a new jagged path every time it flickers
    const to = V(letters[2].x, 1.7, letters[2].base), step = (from, end, i, parts, thick) => {
      let a = from;
      for (let k = 1; k <= parts; k++) {
        const b = from.clone().lerp(end, k / parts), loose = k < parts ? 0.75 : 0;
        b.x += (Math.random() - 0.5) * loose * 1.7; b.z += (Math.random() - 0.5) * loose;
        dummy.position.copy(a).lerp(b, 0.5); dummy.scale.set(thick, a.distanceTo(b) * 1.06, thick);
        dummy.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); dummy.updateMatrix(); bolt.setMatrixAt(i++, dummy.matrix);
        if (k === 5 || k === 9) i = parts > 10 ? step(b, b.clone().add(V((k === 5 ? -1 : 1) * 3.4, -3.4, 0.5)), i, 8, thick * 0.45) : i;
        a = b;
      }
      return i;
    };
    const used = step(V(to.x + 2.6, 15, to.z - 2), to, 0, 16, 0.045);
    for (let i = used; i < BOLT; i++) { dummy.position.set(0, -50, 0); dummy.scale.setScalar(0.001); dummy.updateMatrix(); bolt.setMatrixAt(i, dummy.matrix); }
    bolt.instanceMatrix.needsUpdate = true;
  }
  const ripple = mesh(new THREE.PlaneGeometry(34, 34), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { far: { value: 99 }, power: { value: 0 } },
    vertexShader: "varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float far, power; varying vec2 p; void main() { float r = length(p), d = r - far; float ring = smoothstep(0.5, 0.0, abs(d)) + smoothstep(3.0, 0.0, -d) * step(d, 0.0) * 0.3; gl_FragColor = vec4(vec3(1.0, 0.72, 0.36) * ring * power, 1.0); }" }), -4.4, 0.05, 4.6, world, false);
  ripple.rotation.x = -Math.PI / 2;
  ripple.layers.set(1);
  const strikeLight = new THREE.PointLight(0xcfe8ff, 0, 30, 1.2);
  strikeLight.position.set(-4, 4, 7);
  world.add(strikeLight);
  let wave = 99, strike = 0, flicker2 = 0;

  // His flying carpet
  const carpetShape = new THREE.PlaneGeometry(1.7, 2.7, 14, 22), carpet = mesh(carpetShape, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9, emissive: 0xffffff, emissiveIntensity: 0.22 }));
  carpetShape.rotateX(-Math.PI / 2);
  carpet.material.map = carpet.material.emissiveMap = picture(512, 816, (c) => {
    c.fillStyle = "#4a100c"; c.fillRect(0, 0, 512, 816);
    [["#e2bf7d", 14, 10], ["#143a38", 30, 34], ["#e2bf7d", 70, 5], ["#7d1f16", 92, 26], ["#e2bf7d", 124, 4]].forEach(([color, at, w]) => { c.strokeStyle = color; c.lineWidth = w; c.strokeRect(at, at, 512 - at * 2, 816 - at * 2); });
    const star = (x, y, big, color) => { c.fillStyle = color; c.beginPath(); for (let i = 0; i < 32; i++) { const a = (i * Math.PI) / 16, q = i % 4 === 0 ? big : big * (i % 2 ? 0.72 : 0.55); c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.fill(); };
    for (const [big, color] of [[118, "#e2bf7d"], [104, "#143a38"], [74, "#e2bf7d"], [62, "#7d1f16"], [26, "#f3f2ee"]]) star(256, 408, big, color);
    for (const y of [215, 601]) for (const [big, color] of [[50, "#e2bf7d"], [40, "#143a38"], [16, "#e2bf7d"]]) star(256, y, big, color);
    for (let i = 0; i < 9; i++) for (const x of [47, 465]) star(x, 60 + i * 87, 13, "#e2bf7d");
  });
  carpet.visible = false;
  const carpetGlow = glow(WARM, 3.4, 0, -0.1, 0, carpet, 0.4), weave = carpetShape.attributes.position, flat0 = Float32Array.from(weave.array);
  const RIDE = 4.6; // seconds of his flight
  const flightPath = (u) => { // out of the lanterns, over the roofs, past the visitor and down to the street
    const [x, z] = SPOTS.hero, q = 1 - u, a = narrow ? [5, 21, -26] : [15, 19, -26], b = narrow ? [-6, 15, -6] : [-1, 17.5, -8], c = narrow ? [-1, 7, 5] : [-8.5, 7.5, 4], d = [x, 0.12, z];
    return a.map((_, i) => q * q * q * a[i] + 3 * q * q * u * b[i] + 3 * q * u * u * c[i] + u * u * u * d[i]);
  };

  // Ustad Ji himself: a round, kind expert in a pakol and a waistcoat, with the logo's moustache and a lantern
  const ustad = new THREE.Group(), trunk = new THREE.Group(), head = new THREE.Group();
  world.add(ustad);
  ustad.add(trunk);
  const cotton = paint(0xd9ccb0), vest = paint(0x14211f, { roughness: 0.8 }), skin = paint(0xb87a4e, { roughness: 0.6 }), wool = paint(0x7d6446), dark = paint(0x120d0a, { roughness: 0.5 });
  const gold = paint(0xe0b562, { metalness: 0.55, roughness: 0.4, emissive: 0x8a5a18, emissiveIntensity: 0.5 }), shawl = paint(0x5c1a14, { side: THREE.DoubleSide });
  const turned = (shape, look, parent, deep = 0.78) => { const m = mesh(new THREE.LatheGeometry(shape.map(([x, y]) => new THREE.Vector2(x, y)), 36), look, 0, 0, 0, parent); m.scale.z = deep; return m; };
  turned([[0.29, 0.42], [0.285, 0.44], [0.27, 0.7], [0.3, 0.92], [0.285, 1.14], [0.22, 1.32], [0.1, 1.42], [0, 1.43]], cotton, trunk);
  for (const side of [-1, 1]) { // the waistcoat, open at the front
    const half = mesh(new THREE.LatheGeometry([[0.29, 0.74], [0.325, 0.92], [0.31, 1.14], [0.245, 1.33], [0.12, 1.43]].map(([x, y]) => new THREE.Vector2(x, y)), 24, side > 0 ? 0.24 : Math.PI, Math.PI - 0.24), vest, 0, 0, 0, trunk);
    half.scale.z = 0.8;
    half.material.side = THREE.DoubleSide;
  }
  for (let i = 0; i < 4; i++) mesh(new THREE.SphereGeometry(0.014, 10, 8), gold, 0.095, 0.84 + i * 0.12, 0.262 - Math.max(0, i - 2) * 0.03, trunk);
  const wrap = mesh(new THREE.TorusGeometry(0.2, 0.062, 12, 36), shawl, 0, 1.36, 0, trunk);
  wrap.rotation.x = Math.PI / 2 - 0.12;
  wrap.scale.set(1, 0.85, 0.8);
  const tail = box(0.13, 0.62, 0.035, shawl, -0.17, 1.06, 0.24, trunk);
  tail.rotation.z = 0.06;
  const legs = [-1, 1].map((side) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.11, 0.62, 0);
    ustad.add(leg);
    mesh(new THREE.CylinderGeometry(0.115, 0.075, 0.56, 16), cotton, 0, -0.28, 0, leg);
    mesh(new THREE.SphereGeometry(0.09, 16, 10), dark, 0, -0.57, 0.05, leg).scale.set(0.8, 0.5, 1.5);
    return leg;
  });
  const arms = [-1, 1].map((side) => {
    const arm = new THREE.Group(), fore = new THREE.Group();
    arm.position.set(side * 0.25, 1.28, 0);
    trunk.add(arm);
    mesh(new THREE.SphereGeometry(0.085, 14, 10), cotton, 0, 0, 0, arm);
    mesh(new THREE.CylinderGeometry(0.082, 0.07, 0.3, 14), cotton, 0, -0.15, 0, arm);
    fore.position.y = -0.3;
    arm.add(fore);
    mesh(new THREE.SphereGeometry(0.07, 14, 10), cotton, 0, 0, 0, fore);
    mesh(new THREE.CylinderGeometry(0.07, 0.078, 0.26, 14), cotton, 0, -0.13, 0, fore);
    mesh(new THREE.SphereGeometry(0.058, 14, 10), skin, 0, -0.29, 0, fore);
    return { arm, fore };
  });
  head.position.y = 1.59;
  head.scale.setScalar(0.92);
  trunk.add(head);
  mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.16, 14), skin, 0, -0.17, 0, head);
  mesh(new THREE.SphereGeometry(0.19, 32, 24), skin, 0, 0, 0, head).scale.set(1, 1.02, 0.95);
  mesh(new THREE.SphereGeometry(0.043, 16, 12), skin, 0, 0.0, 0.2, head).scale.set(0.9, 1.1, 1);
  for (const side of [-1, 1]) {
    mesh(new THREE.SphereGeometry(0.045, 12, 10), skin, side * 0.188, 0, 0, head).scale.x = 0.5;
    const smile = mesh(new THREE.TorusGeometry(0.032, 0.0095, 8, 20, Math.PI), dark, side * 0.076, 0.035, 0.172, head, false); // smiling eyes, as in the logo
    smile.rotation.y = side * 0.35;
    const brow = mesh(new THREE.SphereGeometry(0.04, 12, 8), wool, side * 0.078, 0.098, 0.168, head, false);
    brow.scale.set(1.15, 0.26, 0.4);
    brow.rotation.z = side * -0.15;
  }
  const outlines = MOUSTACHE.map((line) => new THREE.Shape(line.map(([x, y]) => new THREE.Vector2(x, y))));
  const moustache = mesh(new THREE.ExtrudeGeometry(outlines, { depth: 0.05, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.012, bevelSegments: 2 }), gold, -0.012, -0.065, 0.188, head);
  moustache.scale.set(0.52, 0.52, 0.5);
  mesh(new THREE.CylinderGeometry(0.2, 0.19, 0.1, 32), wool, 0, 0.2, 0, head);
  for (const [y, size, thick] of [[0.125, 0.18, 0.042], [0.17, 0.186, 0.038]]) mesh(new THREE.TorusGeometry(size, thick, 12, 40), wool, 0, y, 0, head).rotation.x = Math.PI / 2;
  mesh(new THREE.SphereGeometry(0.2, 28, 12, 0, 6.3, 0, 1.57), wool, 0, 0.25, 0, head).scale.y = 0.24;
  const lantern = new THREE.Group();
  lantern.position.y = -0.33;
  arms[1].fore.add(lantern);
  const handle = mesh(new THREE.TorusGeometry(0.06, 0.007, 8, 24), gold, 0, -0.03, 0, lantern, false);
  for (const [y, size] of [[-0.09, 0.055], [-0.29, 0.075]]) mesh(new THREE.CylinderGeometry(size * 0.8, size, 0.035, 14), gold, 0, y, 0, lantern, false);
  const flameLook = lit(0xffc46a);
  flameLook.color.multiplyScalar(3);
  mesh(new THREE.SphereGeometry(0.048, 14, 12), flameLook, 0, -0.19, 0, lantern, false).scale.y = 1.4;
  const lanternGlow = glow(WARM, 1.1, 0, -0.19, 0, lantern, 0.4), lanternLight = new THREE.PointLight(0xffbb70, 0, 9, 1.5);
  world.add(lanternLight);
  ustad.scale.set(...(narrow ? [1.04, 1.12, 1.04] : [1.1, 1.22, 1.1]));
  const tinted = [cotton, skin, wool, shawl];
  for (const look of tinted) look.userData.own = look.color.clone();
  ustad.traverse((m) => { // small parts need no shadow and no reflection, which keeps slower computers smooth
    if (!m.isMesh) return;
    m.geometry.computeBoundingSphere();
    if (m.geometry.boundingSphere.radius < 0.13) { m.castShadow = false; m.layers.set(1); }
  });
  const says = document.createElement("div");
  says.className = "says";
  says.hidden = true;
  host.append(says);
  const him = { x: SPOTS.hero[0], z: SPOTS.hero[1], turn: 0, step: 0, going: 0, spot: null, talk: 0, words: "", joy: 0, up: 0, point: 0, sad: 0 };
  document.addEventListener("say", ({ detail }) => { him.words = detail.words; him.talk = detail.seconds; draw(); });

  // Sales valley: a stack of coins for every week, and thin rings where the missing coins should be
  const coinShape = new THREE.CylinderGeometry(1, 1, 1, 40), coinLook = new THREE.MeshStandardMaterial({ color: 0xffb648, metalness: 1, roughness: 0.36, envMapIntensity: 3 });
  const valley = new THREE.Group(), ringLook = lit(0xffffff, { transparent: true, opacity: 0.5 });
  valley.position.set(0, 0, -14);
  world.add(valley);
  const valleyLight = new THREE.SpotLight(0xffd3a0, 0, 18, 0.75, 0.8, 1.4);
  valleyLight.position.set(-2.5, 6.4, -8.2);
  valleyLight.target.position.set(0, 0.8, -14);
  world.add(valleyLight, valleyLight.target);
  const THICK = 0.085;
  let stacks = [], pile = null, rings = null;

  // Lost customers: people wrapped in shawls, inside clear blocks of ice
  const spirit = () => new THREE.ShaderMaterial({ uniforms: { warm: { value: 0 }, time: { value: 0 } },
    vertexShader: "varying vec3 n, v, p; void main() { p = position; vec4 m = modelViewMatrix * vec4(position, 1.0); v = -m.xyz; n = normalMatrix * normal; gl_Position = projectionMatrix * m; }",
    fragmentShader: `uniform float warm, time; varying vec3 n, v, p;
      void main() {
        vec3 N = normalize(n);
        float edge = pow(1.0 - abs(dot(N, normalize(v))), 1.7), top = max(0.0, dot(N, normalize(vec3(-0.4, 0.7, 0.6))));
        vec3 cold = mix(vec3(0.09, 0.2, 0.27), vec3(0.75, 1.15, 1.3), edge * 0.8 + top * 0.35);
        vec3 alive = mix(vec3(0.42, 0.13, 0.02), vec3(1.5, 0.86, 0.36), edge * 0.7 + top * 0.65) * (1.0 + 0.12 * sin(time * 2.0 + p.y * 3.0));
        gl_FragColor = vec4(mix(cold, alive, warm), 1.0);
      }` });
  const person = (k) => { // a shawl from head to foot, with folds, a face in shadow and one shoulder lower
    const g = new THREE.SphereGeometry(1, 56, 64), a = g.attributes.position;
    const wide = [[0, 0.34], [0.05, 0.37], [0.4, 0.3], [0.7, 0.32], [0.76, 0.3], [0.815, 0.17], [0.85, 0.135], [0.9, 0.145], [0.96, 0.115], [1, 0]];
    for (let i = 0; i < a.count; i++) {
      const x = a.getX(i), z = a.getZ(i), up = Math.acos(clamp(a.getY(i), -1, 1)), h = 1 - up / Math.PI, turn = Math.atan2(z, x);
      let j = 1;
      while (wide[j][0] < h && j < wide.length - 1) j++;
      const [h0, r0] = wide[j - 1], [h1, r1] = wide[j];
      let r = r0 + (r1 - r0) * smooth(clamp((h - h0) / (h1 - h0)));
      const body = clamp((0.78 - h) * 6) * clamp(h * 12 + 0.3);
      r += body * (Math.sin(turn * 9 + h * 5 + k) * 0.018 + Math.sin(turn * 4 - h * 9 + k * 2) * 0.02);
      if (h > 0.84 && h < 0.97) r -= Math.pow(Math.max(0, Math.sin(turn)), 5) * 0.05; // the face, set back in the shawl
      const flat = h > 0.8 ? 1 : 0.72;
      a.setXYZ(i, Math.cos(turn) * r * (h > 0.8 ? 1 : 1.12) * (h === 0 || h === 1 ? 0 : 1), h * 1.72 + Math.cos(turn) * body * h * 0.05, Math.sin(turn) * r * flat + (h > 0.8 ? 0.03 : 0));
    }
    g.computeVertexNormals();
    return g;
  };
  const slab = (k) => { // roughly cut ice, 2.1 tall
    const g = new THREE.BoxGeometry(1.25, 2.15, 1.05, 7, 11, 6), a = g.attributes.position;
    for (let i = 0; i < a.count; i++) {
      const x = a.getX(i), y = a.getY(i), z = a.getZ(i), n = Math.sin(x * 5 + y * 3.1 + k) * Math.cos(z * 4.7 - y * 2.3 + k * 2) * 0.055 + Math.sin(y * 7 + x * 8 + z * 6 + k) * 0.022, lean = 1 - Math.max(0, y) * 0.09;
      const corner = Math.pow(Math.abs(x / 0.625), 8) * Math.pow(Math.abs(z / 0.525), 8) * 0.09;
      a.setXYZ(i, x * lean * (1 + n - corner), y + (Math.abs(y) > 1 ? n * 1.4 : 0), z * lean * (1 + n - corner));
    }
    g.computeVertexNormals();
    return g;
  };
  const PLACES = [[-1.5, -26.4], [1.55, -26.9], [-3, -28.6], [3.05, -29], [-1.55, -30.9], [1.6, -31.4], [-3.1, -33.2], [3.1, -33.7]];
  const ghosts = PLACES.map(([x, z], i) => {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = -x * 0.12 + Math.sin(i * 4) * 0.2;
    world.add(group);
    const look = spirit(), body = mesh(person(i * 1.7), look, 0, 0.12, 0, group, false);
    body.scale.setScalar(0.94 + (i % 3) * 0.05);
    const clear = { color: 0xeaf7fb, roughness: 0.1, metalness: 0, transparent: true, side: THREE.FrontSide, envMapIntensity: 2.4 };
    const ice = mesh(slab(i * 2.3), new THREE.MeshPhysicalMaterial({ ...clear, opacity: 0.34, clearcoat: 1, depthWrite: false, emissive: 0x4d8296, emissiveIntensity: 0.16 }), 0, 1.09, 0, group, false);
    ice.renderOrder = 3;
    ice.layers.set(1);
    const cracks = new THREE.LineSegments(fracture(i), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
    cracks.layers.set(1);
    cracks.renderOrder = 4;
    group.add(cracks);
    const light = glow(ICE, 2.6, 0, 1, -0.6, group, 0.2), pool = glow(WARM, 2, 0, 0.1, 0.4, group, 0);
    const label = document.createElement("div");
    label.className = "ghost-label";
    host.append(label);
    return { group, look, body, ice, cracks, light, pool, label, i, warm: 0, here: 0 };
  });
  const shards = many(new THREE.TetrahedronGeometry(0.09), new THREE.MeshPhysicalMaterial({ color: 0xdff4fb, roughness: 0.1, transparent: true, opacity: 0.55, clearcoat: 1 }), 72, (d) => d.scale.setScalar(0.0001));
  shards.castShadow = false;
  const iceLight = new THREE.SpotLight(0xbfe6f2, 0, 24, 0.8, 0.9, 1.3), iceBack = new THREE.PointLight(ICE, 0, 16, 1.5);
  iceLight.position.set(-3.5, 7.5, -21.5);
  iceLight.target.position.set(0, 0.5, -29.5);
  iceBack.position.set(0, 2.6, -35);
  world.add(iceLight, iceLight.target, iceBack);

  // The other two leaks: a discount poster that burns money, and a week of lanterns with one dark night
  const tag = new THREE.Group();
  tag.position.set(-13, 0, -21);
  tag.rotation.y = 0.85;
  world.add(tag);
  const poster = paint(0xffffff, { map: signboard("سیل", "#5e1a14", 1.6, "SALE"), emissive: 0xff7a2a, emissiveIntensity: 0.05, side: THREE.DoubleSide });
  mesh(new THREE.PlaneGeometry(3.4, 2.1), poster, 0, 2.3, 0.08, tag);
  box(3.6, 2.3, 0.1, wood, 0, 2.3, 0, tag);
  for (const x of [-1.3, 1.3]) box(0.12, 1.3, 0.12, wood, x, 0.6, 0, tag);
  const tagGlow = glow(WARM, 6, 0, 2.2, 0.5, tag, 0.2), sideLights = [-10.5, 10.5].map((x) => { const l = new THREE.PointLight(WARM, 0, 14, 1.6); l.position.set(x, 3.6, -18); world.add(l); return l; });
  const days = new THREE.Group();
  days.position.set(13, 0, -21);
  days.rotation.y = -0.85;
  world.add(days);
  box(6, 0.05, 0.05, paint(0x111111), 0, 3, 0, days);
  const posts = Array.from({ length: 7 }, (_, i) => {
    const x = (i - 3) * 0.8, look = lit(WARM), y = 2 + (i % 2) * 0.2;
    box(0.012, 3 - y, 0.012, paint(0x111111), x, (3 + y) / 2, 0, days);
    mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.36, 6), look, x, y - 0.1, 0, days, false);
    for (const q of [0.12, -0.32]) mesh(new THREE.CylinderGeometry(0.19, 0.17, 0.06, 6), paint(0x1c1a17, { metalness: 0.7, roughness: 0.4 }), x, y + q, 0, days);
    return { look, light: glow(WARM, 1.7, x, y - 0.1, 0.1, days, 0.5) };
  });
  const marks = Object.fromEntries([["tag", tag, 3.7], ["days", days, 3.3], ["sales", valley, 3.7]].map(([id, group, top]) => {
    const label = document.createElement("div");
    label.className = "leak-label";
    host.append(label);
    return [id, { group, top, label }];
  }));

  // The owner's gate: a Mughal arch with two heavy studded doors
  const gate = new THREE.Group(), stoneLook = using(plaster("#7d6a55"), 0.3, 0.3);
  gate.position.set(0, 0, -47);
  world.add(gate);
  const arch = (w, foot, tip) => { // a pointed arch, w wide on each side of the middle
    const s = new THREE.Path();
    s.moveTo(-w, 0); s.lineTo(-w, foot);
    s.bezierCurveTo(-w, foot + (tip - foot) * 0.55, -w * 0.5, tip - 0.35, 0, tip);
    s.bezierCurveTo(w * 0.5, tip - 0.35, w, foot + (tip - foot) * 0.55, w, foot);
    s.lineTo(w, 0);
    return s;
  };
  const wallShape = (w, h, hole) => { const s = new THREE.Shape([[-w, 0], [w, 0], [w, h], [-w, h]].map(([x, y]) => new THREE.Vector2(x, y))); s.holes.push(hole); return s; };
  mesh(new THREE.ExtrudeGeometry(wallShape(4.4, 8, arch(2.7, 3.6, 6.5)), { depth: 0.7, bevelEnabled: false, curveSegments: 24 }), stoneLook, 0, 0, 0, gate);
  mesh(new THREE.ExtrudeGeometry(wallShape(2.8, 6.6, arch(2.05, 2.9, 5.1)), { depth: 0.6, bevelEnabled: false, curveSegments: 24 }), stoneLook, 0, 0, -0.55, gate);
  for (const side of [-1, 1]) {
    mesh(new THREE.CylinderGeometry(0.62, 0.7, 9, 8), stoneLook, side * 4.7, 4.5, 0.3, gate);
    mesh(new THREE.SphereGeometry(0.72, 24, 16, 0, 6.3, 0, 1.75), paint(0xd8d2c2, { roughness: 0.6 }), side * 4.7, 9.15, 0.3, gate).scale.y = 1.25;
    mesh(new THREE.ConeGeometry(0.06, 0.6, 8), paint(0xffb648, { metalness: 1, roughness: 0.3 }), side * 4.7, 10.25, 0.3, gate);
  }
  many(new THREE.BoxGeometry(0.55, 0.62, 0.7), stoneLook, 9, (d, i) => d.position.set((i - 4) * 0.98, 8.3, 0.35), gate);
  many(new THREE.OctahedronGeometry(0.085), paint(0xe0c79a, { roughness: 0.6 }), 44, (d, i) => { // inlay around the arch
    const p = arch(2.92, 3.65, 6.78).getSpacedPoints(43)[i]; d.position.set(p.x, Math.max(0.15, p.y), 0.72); d.scale.set(1, 1, 0.3);
  }, gate);
  const doorArch = new THREE.Shape(arch(2.05, 2.9, 5.1).getPoints(24)), doorWood = using(teak, 0.55, 0.3, { roughness: 0.6 });
  const half = (side) => { const pts = doorArch.getPoints().filter((p) => p.x * side >= -0.001); pts.push(new THREE.Vector2(0, 0), new THREE.Vector2(0, 5.1)); pts.sort((a, b) => 0); return new THREE.Shape(side < 0 ? [...pts.filter((p) => p.x < -0.001), new THREE.Vector2(-0.01, 5.08), new THREE.Vector2(-0.01, 0)] : [new THREE.Vector2(0.01, 0), new THREE.Vector2(0.01, 5.08), ...pts.filter((p) => p.x > 0.001)]); };
  const brass = paint(0xd9a24a, { metalness: 1, roughness: 0.32, envMapIntensity: 2.5 });
  const doors = [-1, 1].map((side) => {
    const hinge = new THREE.Group();
    hinge.position.set(side * 2.05, 0, -0.2);
    gate.add(hinge);
    mesh(new THREE.ExtrudeGeometry(half(side), { depth: 0.14, bevelEnabled: false }), doorWood, -side * 2.05, 0, 0, hinge);
    many(new THREE.SphereGeometry(0.055, 10, 8), brass, 28, (d, i) => { d.position.set(-side * 2.05 + side * (0.3 + (i % 4) * 0.45), 0.45 + Math.floor(i / 4) * 0.5, 0.15); d.scale.z = 0.6; }, hinge);
    const knock = mesh(new THREE.TorusGeometry(0.16, 0.03, 10, 28), brass, -side * 2.05 + side * 0.28, 1.72, 0.2, hinge);
    knock.rotation.x = 0.15;
    return hinge;
  });
  const seam = mesh(new THREE.PlaneGeometry(0.06, 5), lit(WARM, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 2.5, -0.02, gate, false);
  const beyond = glow(0xffe2b4, 11, 0, 2.4, -2.2, gate, 0), gateLight = new THREE.PointLight(0xffd2a0, 0, 20, 1.5), beyondLight = new THREE.SpotLight(0xffdca8, 0, 30, 0.7, 0.9, 1.2);
  gateLight.position.set(0, 4.4, -41.5);
  beyondLight.position.set(0, 2.8, -51);
  beyondLight.target.position.set(0, 0.5, -38);
  world.add(gateLight, beyondLight, beyondLight.target);
  const torches = [-1, 1].map((side) => {
    const x = side * 3.55;
    mesh(new THREE.ConeGeometry(0.16, 0.5, 10), brass, x, 2.3, 0.95, gate).rotation.x = Math.PI;
    return [glow(0xff8a2a, 1.3, x, 2.8, 1, gate, 0.9), glow(0xffd9a0, 0.6, x, 2.7, 1, gate, 1)];
  });

  // The agent's torch
  const torch = new THREE.SpotLight(0xf2fbff, 0, 26, 0.2, 0.5, 1.1), aim = new THREE.Vector3(0, 1, -10);
  const coneShape = new THREE.ConeGeometry(1, 1, 40, 1, true);
  coneShape.translate(0, -0.5, 0);
  coneShape.rotateX(-Math.PI / 2);
  const cone = mesh(coneShape, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { power: { value: 0 } },
    vertexShader: "varying float along; varying vec3 n, v; void main() { along = clamp(position.z, 0.0, 1.0); vec4 m = modelViewMatrix * vec4(position, 1.0); v = -m.xyz; n = normalMatrix * normal; gl_Position = projectionMatrix * m; }",
    fragmentShader: "uniform float power; varying float along; varying vec3 n, v; void main() { float soft = pow(abs(dot(normalize(n), normalize(v))), 1.5); gl_FragColor = vec4(vec3(0.85, 0.95, 1.0) * soft * (1.0 - along) * (1.0 - along) * power, 1.0); }" }), 0, 0, 0, world, false);
  cone.layers.set(1);
  world.add(torch, torch.target);

  // Dust in the light, steam, rain and money
  const motes = points(phone ? 160 : 420, 0xffe2bd, 0.035, () => [between(-9, 9), between(0.1, 6.5), between(-15, 15)]);
  const steam = Array.from({ length: 0 }, (_, i) => { const s = glow(0xffe6cc, 0.5, 0, 0, 0, shop, 0); s.userData.k = i / 7; return s; });
  const mist = Array.from({ length: phone ? 7 : 14 }, (_, i) => { const m = glow(0x8fb0bd, 1, 0, 0, 0, world, 0); m.scale.set(11 + (i % 4) * 3, 2.6, 1); m.userData = { x: (i * 7.3) % 22, z: 5 - i * 3.8, y: 0.35 + (i % 3) * 0.3 }; return m; });
  const DROPS = phone ? 260 : 620, drops = new Float32Array(DROPS * 6), wetSeeds = Array.from({ length: DROPS }, () => [between(-9, 9), random() * 10, between(0, 17)]);
  const rain = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(drops, 3)), new THREE.LineBasicMaterial({ color: 0xb9d3de, transparent: true, opacity: 0 }));
  rain.frustumCulled = false;
  rain.layers.set(1);
  world.add(rain);
  const loose = (count) => { const m = many(coinShape, coinLook, count, (d) => d.scale.setScalar(0.0001)); return { m, seeds: Array.from({ length: count }, () => [random(), random(), random(), random() * 6.28]) }; };
  const stream = loose(phone ? 80 : 150), burst = loose(130), dropping = loose(24);
  const sparks = loose(phone ? 60 : 110), spray = sparks.seeds.map(() => ({ life: 0 })); // coins knocked out of the street
  let nextSpark = 0;
  function knock(x, y, z, count, force) {
    for (let i = 0; i < count; i++) {
      const a = random() * 6.28, out = between(0.5, 2.4) * force;
      Object.assign(spray[nextSpark++ % spray.length], { life: between(1.6, 3), x, y, z, vx: Math.cos(a) * out, vy: between(2.5, 6) * force, vz: Math.sin(a) * out * 0.7, spin: random() * 6 });
    }
  }

  // Buildings with lit windows, all drawn in one go. Used for the old city around the lane and for the branches.
  const towerLook = (mapped) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { time: { value: 0 }, sweep: { value: mapped ? 0 : 99 }, power: { value: 1 } },
    vertexShader: `attribute vec4 what; attribute float kind; varying vec3 at, n; varying vec4 w; varying float k, far; varying vec2 ground;
      void main() {
        vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        at = position * size; n = normal; w = what; k = kind;
        vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.0); ground = p.xz;
        vec4 v = viewMatrix * p; far = -v.z; gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `uniform float time, sweep, power; varying vec3 at, n; varying vec4 w; varying float k, far; varying vec2 ground;
      float hash(vec2 a) { return fract(sin(dot(a, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        ${mapped ? "float cell = 0.105;" : "float cell = 0.95;"}
        vec2 q = (abs(n.x) > 0.5 ? at.zy : at.xy) / cell; vec2 id = floor(q), f = fract(q);
        float pane = step(0.24, f.x) * step(f.x, 0.76) * step(0.2, f.y) * step(f.y, 0.78);
        float seen = ${mapped ? "smoothstep(sweep, sweep - 0.8, length(ground))" : "1.0"};
        float bad = step(0.5, k) * step(k, 1.5) * seen, wet = step(1.5, k) * step(k, 2.5) * seen, worst = step(2.5, k) * seen;
        float on = step(${mapped ? "0.34" : "0.74"}, hash(id + w.x * 91.0));
        float shiver = 1.0 - max(bad, worst) * 0.55 * step(0.55, sin(time * 11.0 + w.x * 40.0) * sin(time * 4.3 + w.x * 9.0));
        vec3 warm = mix(vec3(1.0, 0.42, 0.1), vec3(1.0, 0.62, 0.26), hash(id.yx + w.x));
        vec3 light = mix(mix(mix(warm, vec3(1.0, 0.035, 0.012), bad), vec3(0.08, 0.34, 0.8), wet), vec3(1.0, 0.05, 0.015), worst);
        vec3 stone = ${mapped ? "vec3(0.012, 0.013, 0.015)" : "vec3(0.0016, 0.0022, 0.0034)"} * (1.0 + 1.4 * max(0.0, n.y) + 0.7 * max(0.0, n.x));
        float side = 1.0 - step(0.5, abs(n.y));
        vec3 c = stone + light * pane * on * side * shiver * ${mapped ? "(0.62 + 0.5 * bad + 1.6 * worst)" : "0.42"};
        ${mapped ? "c += light * step(0.5, n.y) * (0.12 + 0.5 * bad + 1.2 * worst); c += light * 0.6 * smoothstep(0.07, 0.0, at.y);" : ""}
        ${mapped ? "" : "c = mix(c, vec3(0.0035, 0.0055, 0.0095), clamp(far * 0.0062, 0.0, 0.85));"}
        gl_FragColor = vec4(c * power, 1.0);
      }` });
  const towers = (count, look, parent) => {
    const shape = new THREE.BoxGeometry(1, 1, 1);
    shape.translate(0, 0.5, 0);
    const m = new THREE.InstancedMesh(shape, look, count);
    shape.setAttribute("what", new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
    shape.setAttribute("kind", new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
    m.frustumCulled = false;
    parent.add(m);
    return m;
  };
  const raise = (m, i, x, y, z, w, h, d) => { dummy.position.set(x, y, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(w, Math.max(0.001, h), d); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); };

  // The old city all around, a mosque on the skyline, a moon, and paper lanterns rising
  const CITY = phone ? 170 : 420, cityLook = towerLook(false), oldCity = towers(CITY, cityLook, world), sky = new THREE.Group();
  world.add(sky);
  for (let i = 0; i < CITY; i++) {
    let x, z;
    do { x = between(-75, 75); z = between(-125, 12); } while ((Math.abs(x) < 24 && z > -52) || (Math.abs(x) < 12 && z > -62) || (z > -12 && Math.abs(x) < 30));
    raise(oldCity, i, x, 0, z, between(3.5, 8), between(4, 12) + (random() > 0.9 ? 6 : 0), between(3.5, 8));
    oldCity.geometry.attributes.what.setX(i, random());
  }
  const dusk = lit(0x0a1016, { fog: false }), rim = new THREE.MeshStandardMaterial({ color: 0x4a4238, roughness: 0.55, metalness: 0.25, emissive: 0x1a1008, fog: false }), tip = lit(0xe2bf7d, { fog: false });
  for (const [x, size] of [[0, 1], [-17, 0.62], [17, 0.62]]) {
    mesh(new THREE.SphereGeometry(9 * size, 40, 24, 0, 6.3, 0, 1.9), rim, x, 15 * size + 4, -104, sky, false).scale.y = 1.12;
    mesh(new THREE.CylinderGeometry(9 * size, 9 * size, 14 * size, 24), dusk, x, 5, -104, sky, false);
    mesh(new THREE.ConeGeometry(0.28, 5 * size, 8), tip, x, 27.5 * size + 4, -104, sky, false);
  }
  for (const x of [-33, 33]) {
    mesh(new THREE.CylinderGeometry(1.5, 2.1, 34, 8), rim, x, 17, -100, sky, false);
    mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.8, 8), dusk, x, 30, -100, sky, false);
    mesh(new THREE.SphereGeometry(1.9, 20, 12), rim, x, 35.5, -100, sky, false).scale.y = 1.3;
    glow(WARM, 7, x, 31, -98, sky, 0.5);
  }
  const moonDisc = mesh(new THREE.CircleGeometry(6.4, 56), lit(0xf4ead2, { fog: false }), 27, 47, -140, sky, false);
  moonDisc.material.color.multiplyScalar(0.72);
  glow(0xa9bcc8, 46, 27, 47, -139, sky, 0.16);
  for (const [x, y, size] of [[0, 9, 34], [-17, 6, 20], [17, 6, 20]]) glow(WARM, size, x, y, -92, sky, 0.3); // lamps under the domes
  const LAMPS = phone ? 46 : 110, lampSeeds = Array.from({ length: LAMPS }, () => [between(-34, 34), random(), between(-78, 4), between(0.6, 1.25), random() * 6]);
  const paper = lit(0xffa850, { fog: false });
  paper.color.multiplyScalar(1.5);
  const flying = many(new THREE.CylinderGeometry(0.34, 0.24, 0.62, 10), paper, LAMPS, (d) => d.scale.setScalar(0.0001));
  flying.castShadow = flying.receiveShadow = false;
  const lampGlow = points(LAMPS, 0xff9a40, 1.15, (_, i) => lampSeeds[i]);
  lampGlow.cloud.material.fog = false;

  // Light falling out of the shop into the dusty street
  const shaftShape = new THREE.ConeGeometry(1, 1, 40, 1, true);
  shaftShape.translate(0, -0.5, 0);
  shaftShape.rotateX(-Math.PI / 2);
  const shaft = mesh(shaftShape, cone.material.clone(), 0.2, 2.35, 0.9, world, false);
  shaft.material.fragmentShader = shaft.material.fragmentShader.replace("vec3(0.85, 0.95, 1.0)", "vec3(1.0, 0.66, 0.32)");
  shaft.layers.set(1);
  shaft.lookAt(-1.3, 0.2, 9);
  shaft.scale.set(4.2, 2.6, 9.5);

  // Fireworks, for a yes and for an offer that worked
  const SPARKS = phone ? 90 : 170, works = [0xffd27a, 0xff7a3a, 0xf6f1e4, 0xffb648].map((color) => {
    const w = points(SPARKS, color, 0.12, () => { const a = random() * 6.28, u = between(-1, 1), q = Math.sqrt(1 - u * u), f = between(0.75, 1.05); return [Math.cos(a) * q * f, u * f, Math.sin(a) * q * f]; });
    w.cloud.material.fog = false;
    w.cloud.visible = false;
    return Object.assign(w, { age: 99, from: [0, 0, 0], loud: false });
  });
  const celebrate = (z, y = 9.5) => works.forEach((w, i) => { w.age = -0.35 - i * 0.55; w.from = [(i % 2 ? 1 : -1) * (1.6 + i * 1.1), y + (i % 3) * 1.4, z - i]; w.loud = false; });

  // The model table: every branch of a company as a small lit tower. Height is sales. Money flows home along the arcs.
  const table = new THREE.Group(), BRANCHES = 30, PARTS = 6, branchLook = towerLook(true), model = towers(BRANCHES * PARTS, branchLook, table);
  table.position.set(0, TABLE, 0);
  world.add(table);
  const twin = new THREE.InstancedMesh(model.geometry, branchLook.clone(), BRANCHES * PARTS); // its reflection, under the glass
  twin.instanceMatrix = model.instanceMatrix;
  twin.material.uniforms.power.value = 0.55;
  twin.scale.y = -1;
  twin.frustumCulled = false;
  table.add(twin);
  const glass = mesh(new THREE.CircleGeometry(60, 64), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { time: { value: 0 }, sweep: { value: 0 }, busy: { value: 0 }, pick: { value: new THREE.Vector3(0, 0, 0) } },
    vertexShader: "varying vec2 p; void main() { p = position.xy * vec2(1.0, -1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform float time, sweep, busy; uniform vec3 pick; varying vec2 p;
      float line(float v, float w) { float d = abs(fract(v - 0.5) - 0.5) / fwidth(v); return 1.0 - smoothstep(w, w + 1.0, d); }
      void main() {
        float r = length(p), edge = smoothstep(9.5, 5.5, r);
        float grid = max(line(p.x * 1.25, 0.0), line(p.y * 1.25, 0.0)) * 0.16 + line(r * 0.5, 0.2) * 0.2;
        float wave = busy * (smoothstep(0.55, 0.0, abs(r - sweep)) * 0.9 + smoothstep(2.4, 0.0, sweep - r) * step(r, sweep) * 0.22);
        float ring = pick.z * smoothstep(0.05, 0.0, abs(length(p - pick.xy) - 0.5 - fract(time * 0.5) * 1.3)) * (1.0 - fract(time * 0.5));
        vec3 c = vec3(0.005, 0.0065, 0.008) * smoothstep(26.0, 4.0, r) + vec3(0.89, 0.72, 0.42) * (grid * 0.42 * edge + wave * edge) + vec3(1.0, 0.25, 0.1) * ring;
        gl_FragColor = vec4(c, mix(1.0, 0.8, edge));
      }` }), 0, 0.001, 0, table, false);
  glass.rotation.x = -Math.PI / 2;
  glass.renderOrder = 1;
  const beam = mesh(new THREE.CylinderGeometry(0.05, 0.26, 7, 24, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { power: { value: 0 } },
    vertexShader: "varying float h; void main() { h = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float power; varying float h; void main() { gl_FragColor = vec4(vec3(1.0, 0.12, 0.03) * pow(1.0 - h, 2.6) * power, 1.0); }" }), 0, 3.5, 0, table, false);
  beam.renderOrder = 3;
  const FLOW = 7, arcs = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xe2bf7d, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending }));
  arcs.material.color.multiplyScalar(0.7);
  arcs.frustumCulled = false;
  arcs.renderOrder = 2;
  table.add(arcs);
  const dots = points(BRANCHES * FLOW, 0xffc070, 0.075, (_, i) => i);
  const stars = points(phone ? 120 : 320, 0xdfe9ef, 0.06, () => { const a = random() * 6.28, d = between(16, 60); return [Math.cos(a) * d, TABLE + between(-4, 26), Math.sin(a) * d - 8]; });
  stars.cloud.material.fog = dots.cloud.material.fog = false;
  stars.move((q) => q);
  const tableLight = new THREE.PointLight(0xffc98a, 0, 30, 1.2);
  tableLight.position.set(-3, TABLE + 7, 7);
  world.add(tableLight);
  const HOME = [-3.0, 5.0]; // head office, near the sea
  let plan = null, rise = 0, sweep = 0, busy = 0;
  const cityLabels = new Map(), pickLabel = Object.assign(document.createElement("div"), { className: "leak-label", hidden: true });
  host.append(pickLabel);
  const spotOf = ([lon, lat]) => [(lon - 71.0) * 1.42, (29.6 - lat) * 1.38];

  function layOut(m) { // builds the towers of one company
    const seen = {}, top = Math.max(...m.branches.map((b) => b.sales)), line = [];
    for (const label of cityLabels.values()) label.remove();
    cityLabels.clear();
    plan = { id: m.id, list: m.branches.map((b, i) => {
      const [cx, cz] = spotOf(b.at), k = (seen[b.city] = (seen[b.city] ?? -1) + 1), turn = k * 2.4 + 0.6, out = k ? 0.6 + k * 0.05 : 0;
      const x = cx + Math.cos(turn) * out, z = cz + Math.sin(turn) * out, high = 0.6 + (b.sales / top) ** 1.6 * 2.3;
      if (!k) { const label = Object.assign(document.createElement("div"), { className: "city-label", textContent: b.city }); host.append(label); cityLabels.set(b.city, Object.assign(label, { at: [cx, cz] })); }
      let before = null;
      for (let j = 0; j <= 20; j++) { const p = curve(x, z, j / 20); if (before) line.push(...before, ...p); before = p; }
      const parts = Array.from({ length: PARTS }, (_, j) => { const a = (Math.sin(i * 7 + j * 13) + 1) * 3.14; return j ? [x + Math.cos(a) * 0.21, z + Math.sin(a) * 0.21, 0.1 + (j % 3) * 0.025, high * (0.18 + ((i * 3 + j * 5) % 7) * 0.055)] : [x, z, 0.19, high]; });
      return { ...b, x, z, high, parts, far: Math.hypot(x, z) };
    }) };
    arcs.geometry.dispose();
    arcs.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(line), 3));
    plan.list.forEach((b, i) => b.parts.forEach((_, j) => model.geometry.attributes.what.setX(i * PARTS + j, ((i * 17 + j * 5) % 97) / 97)));
    model.geometry.attributes.what.needsUpdate = true;
    rise = sweep = 0;
  }
  function curve(x, z, k) { // from a branch to head office
    return [x + (HOME[0] - x) * k, Math.sin(Math.PI * k) * (0.5 + Math.hypot(HOME[0] - x, HOME[1] - z) * 0.2) + 0.05, z + (HOME[1] - z) * k];
  }

  function drawTable(s, dt, t, w, h, wide) {
    const m = s.map, near = camera.position.y > TABLE * 0.45, shown = m && s.view === "map" && camera.position.y > TABLE - 4;
    table.visible = Boolean(m) && near;
    dots.cloud.visible = stars.cloud.visible = table.visible;
    tableLight.intensity = table.visible ? 60 : 0;
    if (m && plan?.id !== m.id) layOut(m);
    for (const label of cityLabels.values()) label.hidden = !shown || rise < 0.7;
    pickLabel.hidden = !(shown && m.pick && sweep > 6);
    if (!table.visible) return;
    rise = ease(rise, camera.position.y > TABLE - 12 || still ? 1 : 0, 0.75, dt);
    if (m.sweep) sweep = still ? 12 : Math.min(12, sweep + dt * 2.1);
    busy = ease(busy, m.sweep && sweep < 11 ? 1 : 0, 2, dt);
    const kinds = { down: 1, leak: 1, rain: 2 }, pick = plan.list.find((b) => b.branch_id === m.pick?.id), attr = model.geometry.attributes.kind;
    plan.list.forEach((b, i) => {
      const up = still ? 1 : smooth(clamp(rise * 1.9 - (b.far / 8) * 0.8)), kind = b === pick ? 3 : kinds[m.marks[b.branch_id]] || 0;
      b.parts.forEach(([x, z, wideness, high], j) => { raise(model, i * PARTS + j, x, 0, z, wideness * 2, high * up, wideness * 2); attr.setX(i * PARTS + j, kind); });
    });
    for (let i = plan.list.length * PARTS; i < BRANCHES * PARTS; i++) raise(model, i, 0, -50, 0, 0.001, 0.001, 0.001);
    model.instanceMatrix.needsUpdate = attr.needsUpdate = true;
    for (const look of [branchLook, twin.material]) { look.uniforms.time.value = t; look.uniforms.sweep.value = m.sweep ? sweep : 0; }
    Object.assign(glass.material.uniforms.time, { value: t });
    glass.material.uniforms.sweep.value = sweep;
    glass.material.uniforms.busy.value = busy;
    glass.material.uniforms.pick.value.set(pick?.x || 0, pick?.z || 0, pick && sweep > 6 ? 1 : 0);
    beam.position.x = pick?.x || 0;
    beam.position.z = pick?.z || 0;
    beam.material.uniforms.power.value = ease(beam.material.uniforms.power.value, pick && sweep > 6 ? 0.6 + Math.sin(t * 3) * 0.1 : 0, 2, dt);
    arcs.material.opacity = 0.17 * rise;
    dots.move((i) => { // money travels home; from a leaking branch it falls to the floor on the way
      const b = plan.list[Math.floor(i / FLOW)];
      if (!b) return [0, -99, 0];
      const k = ((t * 0.13 + (i % FLOW) / FLOW + b.far * 0.37) % 1), leaks = m.marks[b.branch_id] === "leak", p = curve(b.x, b.z, k), drop = leaks ? Math.max(0, k - 0.22) * 9 : 0;
      return [p[0], drop > p[1] || rise < 0.8 ? -99 : TABLE + p[1] - drop * drop * 0.35, p[2]];
    });
    if (shown) {
      const hide = !wide ? new Set(["Sukkur", "Bahawalpur", "Gujranwala", "Rawalpindi", "Hyderabad", "Faisalabad", "Sialkot", "Multan"]) : new Set();
      for (const [name, label] of cityLabels) { if (hide.has(name)) label.hidden = true; if (!label.hidden) { const p = onScreen(label.at[0], TABLE, label.at[1] + 0.62, w, h); if (p) label.style.transform = `translate(-50%, 0) translate(${p[0]}px, ${p[1]}px)`; } }
      if (!pickLabel.hidden) { write(pickLabel, m.pick.lines, "note"); float(pickLabel, spot.set(pick.x, TABLE + pick.high + 0.35, pick.z), w, h, wide, 0); }
    }
  }

  // Picture: a soft glow around bright things, then film colour
  const composer = new THREE.EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 }));
  const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(4, 4), 0.34, 0.65, 0.95);
  composer.addPass(new THREE.RenderPass(world, camera));
  composer.addPass(bloom);
  const wideGlow = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => wideGlow(w / 2, h / 2); // softer, and a quarter of the work
  // The lens: when the camera flies, the edges bend like frosted glass and the colours part a little
  const lens = new THREE.OutputPass();
  Object.assign(lens.uniforms, { rush: { value: 0 }, clock: { value: 0 } });
  lens.material.fragmentShader = lens.material.fragmentShader.replace("uniform sampler2D tDiffuse;", `uniform sampler2D tDiffuse; uniform float rush, clock;
      float lensHash(vec2 a) { return fract(sin(dot(a, vec2(12.9898, 78.233))) * 43758.5453); }
      vec2 frost(vec2 a) { vec2 i = floor(a), f = fract(a); float near = 9.0; vec2 cell = vec2(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)), o = vec2(lensHash(i + g), lensHash(i + g + 7.3)); float d = length(g + o - f); if (d < near) { near = d; cell = o - 0.5; } } return cell; }`)
    .replace("gl_FragColor = texture2D( tDiffuse, vUv );", `vec2 c = vUv - 0.5; float r2 = dot(c, c), edge = smoothstep(0.06, 0.42, r2);
      vec2 at = vUv - c * r2 * rush * 0.35; if (rush > 0.02) at += frost(vUv * vec2(16.0, 10.0)) * edge * rush * 0.075;
      vec2 part = c * r2 * (0.0025 + rush * 0.085);
      gl_FragColor = vec4(texture2D(tDiffuse, at + part).r, texture2D(tDiffuse, at).g, texture2D(tDiffuse, at - part).b, 1.0);
      gl_FragColor.rgb *= 1.0 - r2 * 0.62; gl_FragColor.rgb *= 1.0 + (lensHash(vUv * 900.0 + clock) - 0.5) * 0.035;`);
  composer.addPass(lens);

  // Fewer, larger pieces: everything that never moves is joined by material, so the graphics card gets few orders
  const plain = new Map();
  function fuse(parent, list, own) {
    const heaps = new Map(), back = new THREE.Matrix4().copy(parent.matrixWorld).invert(), at = V();
    for (const m of list) {
      const k = m.material, tiled = k.isMeshStandardMaterial && k.map && k.bumpMap && !own, z = at.setFromMatrixPosition(m.matrixWorld).z, shop = Math.abs(at.x) < 4 && z > -4 && z < 4.5;
      const cast = m.castShadow && (own || shop), look = own || k.isMeshBasicMaterial || (k.map && !k.bumpMap) ? k.uuid : [k.map?.source.uuid, k.color?.getHex(), k.roughness, k.metalness, k.side, k.emissive?.getHex(), k.type].join();
      const key = [look, m.geometry.index ? 1 : 0, cast, m.layers.mask, own ? 0 : z > -13 ? 0 : z > -25 ? 1 : 2].join("|");
      if (!heaps.has(key)) heaps.set(key, { parts: [], k, tiled, look, cast, mask: m.layers.mask });
      const g = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(back, m.matrixWorld));
      for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
      if (tiled) { const uv = g.attributes.uv, { x, y } = k.map.repeat; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * x, uv.getY(i) * y); }
      heaps.get(key).parts.push(g);
      m.removeFromParent();
    }
    for (const { parts, k, tiled, look, cast, mask } of heaps.values()) {
      if (tiled && !plain.has(look)) {
        const one = k.clone();
        for (const name of ["map", "bumpMap"]) { one[name] = k[name].clone(); one[name].repeat.set(1, 1); one[name].needsUpdate = true; }
        plain.set(look, one);
      }
      const joined = new THREE.Mesh(THREE.mergeGeometries(parts), tiled ? plain.get(look) : k);
      joined.castShadow = cast;
      joined.receiveShadow = true;
      joined.layers.mask = mask;
      parent.add(joined);
    }
  }
  world.updateMatrixWorld(true);
  {
    const moving = new Set([ustad, sky, table, carpet, wetStreet, ...letters.map((l) => l.g), ...doors, ...ghosts.map((g) => g.group), seam, moustache].filter(Boolean)), still0 = [];
    const walk = (o) => { if (moving.has(o)) return; if (o.isMesh && !o.isInstancedMesh && (o.material.isMeshStandardMaterial || o.material.isMeshBasicMaterial) && !o.material.transparent && o !== street) still0.push(o); [...o.children].forEach(walk); };
    [...world.children].forEach(walk);
    fuse(world, still0, false);
    for (const g of [ustad, trunk, head, lantern, ...legs, ...arms.flatMap((a) => [a.arm, a.fore])]) fuse(g, g.children.filter((m) => m.isMesh && m !== moustache), true);
  }

  // Fourteen lamps in the story, but only the six that matter right now are real. The number never changes, so nothing is prepared twice.
  const story = [];
  world.traverse((o) => { if ((o.isPointLight || o.isSpotLight) && o !== spill) story.push(o); });
  for (const l of story) { l.removeFromParent(); l.target?.removeFromParent(); }
  const real = [...Array.from({ length: 4 }, () => new THREE.PointLight(0xffffff, 0, 10, 1.5)), ...Array.from({ length: 2 }, () => new THREE.SpotLight(0xffffff, 0, 10, 0.5, 0.5, 1.5))];
  for (const l of real) { l.userData = { from: null, fade: 0 }; world.add(l); if (l.target) world.add(l.target); }
  const focus = V(), ahead = V();
  function chooseLights(dt) {
    camera.getWorldDirection(ahead);
    focus.copy(camera.position).addScaledVector(ahead, 7);
    for (const spot of [false, true]) {
      const slots = real.filter((l) => Boolean(l.isSpotLight) === spot);
      const wanted = story.filter((l) => Boolean(l.isSpotLight) === spot && l.intensity > 0.05).map((l) => [l, l.intensity / (3 + l.position.distanceToSquared(focus))]).filter(([l, v]) => v > 0.004).sort((a, b) => b[1] - a[1]).slice(0, slots.length).map(([l]) => l);
      for (const slot of slots) { const u = slot.userData; if (u.from && !wanted.includes(u.from)) { u.fade -= dt * 5; if (u.fade <= 0) u.from = null; } }
      for (const l of wanted) if (!slots.some((x) => x.userData.from === l)) { const free = slots.find((x) => !x.userData.from); if (free) free.userData = { from: l, fade: still ? 1 : 0 }; }
      for (const slot of slots) {
        const u = slot.userData, l = u.from;
        if (!l) { slot.intensity = 0; continue; }
        if (wanted.includes(l)) u.fade = Math.min(1, u.fade + dt * 5);
        slot.position.copy(l.position); slot.color.copy(l.color); slot.distance = l.distance; slot.decay = l.decay; slot.intensity = l.intensity * Math.max(0, u.fade);
        if (spot) { slot.angle = l.angle; slot.penumbra = l.penumbra; slot.target.position.copy(l.target.position); }
      }
    }
  }

  // Prepares everything once, behind the loading screen, so nothing has to be prepared during the film
  function warm() {
    const before = [];
    world.traverse((o) => { before.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
    renderer.shadowMap.needsUpdate = true;
    composer.setPixelRatio(1);
    composer.setSize(192, 120);
    composer.render(0.01);
    before.forEach(([o, seen0, culled]) => { o.visible = seen0; o.frustumCulled = culled; });
    resize();
    if (window.slowTest) return;
    const gl = renderer.getContext(), pixel = new Uint8Array(4), time = () => { const from = performance.now(); for (let i = 0; i < 3; i++) { composer.render(0.01); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); } return (performance.now() - from) / 3; };
    time();
    for (let cost = time(); cost > 11 && level < LEVELS.length - 1; cost = time()) { level++; resize(); }
  }

  // The logo in gold dust. It gathers while the page loads, moves away from the pointer, and blows open at the door.
  const dust = { ready: false, form: 0, burst: 0, open: false }, dustScene = new THREE.Scene(), flatCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  dustScene.background = null;
  const emblem = document.querySelector("#loader img");
  if (!still && emblem && !location.hash && window.slowTest !== "steps" || window.slowTest === "steps" && window.testDust) {
    const art = new Image();
    art.onload = () => {
      const w = phone ? 190 : 300, h = Math.round((w * 580) / 650), c = Object.assign(document.createElement("canvas"), { width: w, height: h }).getContext("2d", { willReadFrequently: true });
      c.drawImage(art, 0, 0, w, h);
      const { data } = c.getImageData(0, 0, w, h), home = [], tint = [], seed = [];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (data[i + 3] > 130) { home.push((x + Math.random() - 0.5) / w - 0.5, 0.5 - (y + Math.random() - 0.5) / h, 0); tint.push(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255); seed.push(Math.random(), Math.random(), Math.random(), Math.random()); } }
      const g = new THREE.BufferGeometry();
      for (const [name, list, n] of [["position", home, 3], ["tint", tint, 3], ["seed", seed, 4]]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(list), n));
      dust.look = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { form: { value: 0 }, burst: { value: 0 }, time: { value: 0 }, box: { value: [0, 0, 1, 1] }, view: { value: [1, 1] }, mouse: { value: [-9999, -9999] }, ratio: { value: 1 } },
        vertexShader: `attribute vec3 tint; attribute vec4 seed; uniform float form, burst, time, ratio; uniform vec4 box; uniform vec2 view, mouse; varying vec3 c; varying float a;
          void main() {
            vec2 p = box.xy + position.xy * box.zw, far = (seed.xy - 0.5) * view * 1.25;
            float k = smoothstep(seed.z * 0.45, seed.z * 0.45 + 0.55, form); k = k * k * (3.0 - 2.0 * k);
            float turn = (1.0 - k) * (2.6 + seed.w * 2.0); vec2 q = mix(far, p, k) - box.xy; p = box.xy + mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q;
            p += vec2(sin(time * 0.9 + seed.x * 40.0), cos(time * 0.8 + seed.y * 40.0)) * (0.8 + 1.6 * seed.w);
            vec2 d = p - mouse; float push = exp(-dot(d, d) / 3400.0) * 34.0 * (0.4 + seed.w); p += normalize(d + 0.001) * push;
            float b = burst * burst; vec2 out2 = normalize(p - box.xy + (seed.xy - 0.5) * 60.0); p += out2 * b * (300.0 + 1500.0 * seed.w) + vec2(-out2.y, out2.x) * b * 420.0 * (seed.z - 0.3);
            c = tint * (1.0 + push * 0.02 + burst); a = (0.35 + 0.65 * k) * (1.0 - smoothstep(0.45, 1.0, burst)) * (0.65 + 0.35 * sin(time * 2.0 + seed.x * 60.0));
            gl_PointSize = (2.1 + seed.w * 1.1 + burst * 9.0 * seed.z * seed.z) * ratio; gl_Position = vec4(p / view * 2.0, 0.0, 1.0);
          }`,
        fragmentShader: "varying vec3 c; varying float a; void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(c, a * smoothstep(0.5, 0.18, d)); }" });
      const cloud = new THREE.Points(g, dust.look);
      cloud.frustumCulled = false;
      dustScene.add(cloud);
      dust.ready = true;
      document.body.classList.add("dust");
    };
    art.src = "brand/emblem.svg";
  }
  document.addEventListener("enter", () => { dust.open = true; window.effect("coin"); });
  function drawDust(dt, t) {
    const u = dust.look.uniforms, w = host.clientWidth, h = host.clientHeight, r0 = emblem.isConnected ? emblem.getBoundingClientRect() : null;
    if (r0?.width) u.box.value = [r0.left + r0.width / 2 - w / 2, h / 2 - r0.top - r0.height / 2, r0.width, r0.height];
    dust.form = Math.min(1, dust.form + dt / 2.3);
    if (dust.open) dust.burst = Math.min(1, dust.burst + dt / 1.5);
    Object.assign(u.view, { value: [w, h] });
    u.mouse.value = pointed ? [mx * w, -my * h] : [-9999, -9999];
    u.form.value = dust.form; u.burst.value = dust.burst; u.time.value = t; u.ratio.value = renderer.getPixelRatio();
    if (dust.burst >= 1) { dust.ready = false; dust.look.dispose(); return; }
    renderer.setRenderTarget(null);
    renderer.autoClear = !dust.open;
    renderer.render(dustScene, flatCamera);
    renderer.autoClear = true;
  }

  // Everything that changes
  const HIGH = V(narrow ? 3 : 9, narrow ? 24 : 21, narrow ? 40 : 36), eye = HIGH.clone(), look = V(4, 21, -60), toEye = V(), toLook = V(), spot = V();
  let opened = null, wet = 0, scan = 0, open = 0, wait = 0, off = 0, flow = 0, bright = 0, seenBurst = 0, burstAge = 9, mx = 0, my = 0, px = 0, py = 0, begun = null, shake = 0, up = 0;
  let pointed = false;
  addEventListener("pointermove", (e) => { pointed = true; mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; });
  let poke = null, flash = 0, dead = 1, begged = 0, stormy = false;
  addEventListener("pointerdown", (e) => { if (!still && !e.target.closest("a, button, input, form, summary, section")) poke = [e.clientX, e.clientY]; });
  const ease = (from, to, speed, dt) => still ? to : from + (to - from) * (1 - Math.exp(-speed * dt));
  const colour = new THREE.Color(), cold = new THREE.Color(ICE), hot = new THREE.Color(WARM);

  // Until a business is chosen this is Ustad Ji's own office. Then he stands in front of that business.
  let hung = "";
  function hang(s) {
    const [urdu, english] = s.own ? ["استاد جی", "AI SALES AGENT"] : [URDU[s.name] || s.title, s.title];
    if (hung === english) return;
    hung = english;
    sign.material.map?.dispose();
    sign.material.map = sign.material.emissiveMap = signboard(urdu, "#0f3b3a", 5.5, english);
    sign.material.needsUpdate = true;
  }

  function build(s) {
    opened = s.name;
    hang(s);
    for (const old of [pile, rings]) if (old) { valley.remove(old); old.dispose(); }
    const n = s.weeks.length, gap = Math.min(0.8, 5.6 / n), top = Math.max(...s.weeks), full = 38, r = gap * 0.4;
    stacks = s.weeks.map((sales, i) => ({ x: (i - (n - 1) / 2) * gap, z: Math.sin(i * 2.1) * 0.12, coins: Math.round((full * sales) / top), miss: Math.max(0, Math.round((full * (s.normal - sales)) / top)) }));
    stacks.forEach((k) => { k.bad = k.miss > k.coins * 0.06; });
    const coins = stacks.flatMap((k, i) => Array.from({ length: k.coins }, (_, j) => [i, j])), gone = stacks.flatMap((k, i) => k.bad ? Array.from({ length: Math.ceil(k.miss / 2) }, (_, j) => [i, k.coins + j * 2 + 1]) : []);
    pile = many(coinShape, coinLook, coins.length, (d, c) => { d.position.set(0, -9, 0); }, valley);
    pile.userData = coins.map(([i, j]) => ({ i, j, x: stacks[i].x + between(-0.018, 0.018), z: stacks[i].z + between(-0.018, 0.018), turn: between(0, 6), r }));
    rings = many(new THREE.TorusGeometry(1, 0.025, 6, 48), ringLook, Math.max(1, gone.length), (d, c) => {
      const [i, j] = gone[c] || [0, -99]; d.position.set(stacks[i].x, j * THICK, stacks[i].z); d.rotation.x = Math.PI / 2; d.scale.setScalar(r); }, valley);
    rings.castShadow = rings.receiveShadow = false;
    valley.userData.r = r;
    up = still ? 1 : 0;
    letters.forEach((l) => { l.angle = still && s.normal ? 1 : 0; l.speed = 0; l.hit = 9; l.landed = still; l.hop = l.rise = l.win = l.gold = 0; });
    begun = null;
    begged = 0;
    stormy = false;
  }

  const behind = () => document.documentElement.classList.contains("focus"); // blurred behind a feature
  function target(s) {
    const { into, out } = window.flight, story = document.getElementById("story");
    const live = s.view && story.offsetHeight && story.getBoundingClientRect().top < innerHeight * 0.75;
    const mix = ([a, b], [c, d], k) => { toEye.set(...a).lerp(spot.set(...c), k); toLook.set(...b).lerp(spot.set(...d), k); };
    if (behind()) { toEye.copy(HIGH); toLook.set(4, 21, -60); } // over the roofs, where the lanterns are
    else if (live || (s.view === "map" && into > 0.5)) mix(VIEWS[s.view], VIEWS[s.view], 0);
    else if (out > 0) mix(VIEWS.inside, VIEWS.sales, smooth(out));
    else mix(VIEWS.hero, VIEWS.inside, smooth(into));
    return { live, into };
  }

  // The letters crash down from the sky. When the lights fail they topple, and later they keep trying to get up.
  function drawLetters(s, dt, age) {
    letters.forEach((l, i) => {
      const watched = still || camera.position.z > 3, wonBack = s.normal > 0 && i < (s.raised || 0);
      if (wonBack && l.angle > 0.9 && watched && !l.win) { l.win = 0.0001; window.effect("coin"); }
      if (!wonBack) l.win = l.gold = 0;
      const down = s.normal > 0 && (!wonBack || (l.angle > 0.9 && !l.win)), start = FALLS + i * 0.15, drop = still ? 1 : clamp((age - 3.1 - i * 0.24) / 0.5);
      if (drop >= 1 && !l.landed) { l.landed = true; l.hit = 0; shake = 0.75; window.effect("thud", 0.8); knock(l.x, 0.2, l.base + 0.4, 3, 0.7); }
      if (still) l.angle = down ? 1 : 0;
      else if (down && age > start) {
        l.speed += (1.2 + l.angle * 9) * dt;
        l.angle += l.speed * dt;
        if (l.angle >= 1) { l.angle = 1; if (l.speed > 1.2) { if (l.hit > 0.8) { l.hit = 0; shake = 1.2; window.effect("thud"); window.effect("coin", 0.7); knock(l.x, 0.3, l.base + 0.5, 4, 0.9); } l.speed *= -0.22; } else l.speed = 0; }
      } else if (!down) {
        l.angle = ease(l.angle, 0, l.win ? 3 : 1.5, dt); l.speed = 0;
        if (l.win && still) l.win = l.gold = 1;
        else if (l.win && l.win < 1) { // it flies up, spins, turns to gold and lands on its feet
          const before = l.win;
          l.win = Math.min(1, l.win + dt / 2.4);
          l.gold = smooth(clamp(l.win * 2 - 0.3));
          if (Math.floor(before * 26) !== Math.floor(l.win * 26)) knock(l.g.position.x, l.g.position.y + 0.8, l.base, 2, 0.5);
          if (l.win === 1) { l.hit = 0; shake = 1.5; wave = 0; window.effect("thud"); window.effect("coin"); knock(l.x, 0.4, l.base + 0.4, 26, 1.5); }
        }
      }
      if (l.hop || l.rise) { // up in the air after a poke, or after trying to stand
        l.rise -= 13 * dt;
        l.hop += l.rise * dt;
        if (l.hop <= 0) { l.hop = l.rise = 0; l.hit = 0; shake = Math.max(shake, 0.35); }
      }
      const struggle = l.hop * 0.35, lean = FALL[i] * l.angle * (1 - Math.min(0.5, struggle)), slide = l.angle * l.angle;
      l.g.rotation.set(-0.05 * l.angle, 0, lean);
      l.g.position.x = l.x + slide * (narrow ? -0.12 : 0.1) * i;
      l.g.position.y = 0.03 + Math.abs(Math.sin(lean)) * l.width * 0.5 + (1 - drop * drop) * 15 + l.hop + (l.win < 1 ? Math.sin(Math.pow(l.win, 0.7) * Math.PI) * 3.1 : 0);
      l.g.rotation.y = l.win < 1 ? smooth(l.win) * Math.PI * 4 : 0;
      l.g.visible = drop > 0;
      l.hit += dt;
      puffs[i].forEach((p, j) => {
        p.position.set(l.x + (j - 1) * 0.7 * (1 + l.hit), 0.25 + l.hit * 0.25, l.g.position.z + 0.3);
        p.scale.set(1 + l.hit * 2.6, 0.7 + l.hit * 1.1, 1);
        p.material.opacity = l.hit < 1.8 ? 0.26 * (1 - l.hit / 1.8) : 0;
      });
    });
    // Every few seconds the fallen word tries again, in a wave
    const round = Math.floor((age - FALLS - 5) / 6.5), within = (age - FALLS - 5) % 6.5;
    if (!still && round >= 0 && s.normal > 0 && window.flight.into < 0.6) {
      const turn = round * 5 + Math.min(5, Math.floor(within / 0.11) + 1);
      for (; begged < turn; begged++) { const l = letters[begged % 5]; if (l.angle > 0.9 && !l.hop) l.rise = 2.7; }
    }
    for (const l of letters) { // a letter that was won back turns to gold
      l.front.color.copy(chalk).lerp(treasure, l.gold);
      l.front.metalness = l.gold * 0.85;
      l.front.roughness = 0.5 - l.gold * 0.24;
      l.front.emissive.setHex(l.gold > 0.1 ? 0xc07a1c : 0xff8a2a);
      l.front.emissiveIntensity = 0.05 + l.gold * 0.42 + (l.win > 0 && l.win < 1 ? 0.7 * Math.sin(l.win * Math.PI) : 0) + strike * 0.12;
    }
  }

  function drawSky(dt, t) {
    const street = camera.position.y < TABLE * 0.6;
    sky.visible = oldCity.visible = flying.visible = lampGlow.cloud.visible = street;
    cityLook.uniforms.power.value = 0.35 + 0.65 * dead + flash;
    if (street) {
      const at = (i) => { const [x, k, z, , turn] = lampSeeds[i], q = (k + t * 0.0075) % 1; return [x + Math.sin(t * 0.25 + turn) * 1.4, 7 + q * 44, z + Math.cos(t * 0.2 + turn)]; };
      lampSeeds.forEach((l, i) => { const [x, y, z] = at(i), size = l[3] * clamp((51 - y) / 6) * clamp((y - 7) / 3); put(flying, i, x, y, z, Math.sin(t * 0.6 + l[4]) * 0.12, l[4], 0, Math.max(0.0001, size), Math.max(0.0001, size)); });
      flying.instanceMatrix.needsUpdate = true;
      lampGlow.move((_, i) => at(i));
    }
    shaft.material.uniforms.power.value = 0.13 * bright * dead * clamp((eye.z - 2) / 6);
    for (const f of works) {
      f.age += dt;
      f.cloud.visible = f.age > 0 && f.age < 2.6 && !still;
      if (!f.cloud.visible) continue;
      if (!f.loud) { f.loud = true; window.effect("boom", 0.7); }
      const out = 4.2 * (1 - Math.exp(-f.age * 2.2)), fall = f.age * f.age * 0.55;
      f.move(([x, y, z]) => [f.from[0] + x * out, f.from[1] + y * out - fall, f.from[2] + z * out]);
      f.cloud.material.opacity = clamp(1.5 - f.age * 0.6);
    }
  }

  const onScreen = (x, y, z, w, h) => { const p = spot.set(x, y, z).project(camera); return p.z < 1 ? [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h] : null; };

  // Ustad Ji walks to where the story is, holds up his lantern, points at what matters and talks
  function drawUstad(s, dt, t, age, live, into, w, h, wide) {
    const name = s.view === "map" && into > 0.5 ? "map" : live ? (s.view === "shop" ? "hero" : s.view) : window.flight.out > 0.12 ? "sales" : into > 0.55 ? "inside" : "hero";
    let [gx, gz] = SPOTS[name];
    if (name === "map" && s.map.pick && sweep > 6 && plan) { const b = plan.list.find((x) => x.branch_id === s.map.pick.id); if (b) { gx = b.x - 1.4; gz = b.z + 0.75; } }
    const floor = name === "map" ? TABLE : 0;
    if (him.floor !== floor) { him.floor = floor; him.x = gx - 1.5; him.z = gz + 0.5; }
    if (still) { him.x = gx; him.z = gz; }
    else if (name === "hero" && age < FALLS + 1.5 + RIDE) { him.x = gx; him.z = gz; } // he waits outside the picture until SALES has fallen
    else if (Math.hypot(gx - him.x, gz - him.z) > 8) {
      const p = onScreen(him.x, him.floor + 1, him.z, w, h);
      if (!p || p[0] < -60 || p[0] > w + 60 || him.z > camera.position.z) { him.x = gx + (gx > 0.5 ? 1 : -1) * 2.6; him.z = gz - 1.6; }
    }
    // The first time he comes by air
    const ride = still || name !== "hero" ? 9 : (age - (FALLS + 1.5)) / RIDE;
    const surfing = ride > 0 && ride < 1;
    him.air = 0;
    carpet.visible = ride > 0 && ride < 1.9;
    if (carpet.visible) {
      const u = clamp(ride), [x, y, z] = flightPath(smooth(u) * 0.4 + u * 0.6), [ax, ay, az] = flightPath(clamp((smooth(u) * 0.4 + u * 0.6) + 0.02));
      if (ride < 1) {
        him.x = x; him.z = z; him.air = y;
        if (u < 0.93) him.heading = Math.atan2(ax - x, az - z);
        carpet.position.set(x, y - 0.03, z);
        carpet.rotation.set(0, him.heading || 0, 0);
        carpet.rotateX(clamp((ay - y) * -2, -0.35, 0.35) * (1 - u));
        carpet.rotateZ(Math.sin(u * 7) * 0.32 * (1 - u));
        if (Math.floor(t * 16) !== him.beat) { him.beat = Math.floor(t * 16); knock(x, y, z, 1, 0.35); }
        him.down = false;
      } else { // he steps off and it leaves on its own
        const off = ride - 1;
        if (!him.down) { him.down = true; wave = 0; shake = 0.5; him.joy = 0.45; window.effect("coin"); }
        carpet.position.set(gx - off * off * 9, 0.1 + off * off * 11, gz - off * 6);
        carpet.rotation.set(-off * 0.9, (him.heading || 0) - off * 2, off * 0.8);
      }
      for (let i = 0; i < weave.count; i++) weave.setY(i, Math.sin(flat0[i * 3 + 2] * 2.6 + t * 9) * 0.075 * (ride < 1 ? 1 : 1.8) + Math.sin(flat0[i * 3] * 3 + t * 6) * 0.03);
      weave.needsUpdate = true;
      carpetGlow.material.opacity = 0.34 * (1 - clamp(ride - 1));
    }
    if (him.spot !== name) {
      him.spot = name;
      him.said = false;
    }
    const dx = gx - him.x, dz = gz - him.z, left = Math.hypot(dx, dz), pace = still || left < 0.03 ? 0 : Math.min(Math.max(0.5, left * 1.1), left > 8 ? 6 : 2.3);
    if (pace) { const go = Math.min(left, pace * dt); him.x += (dx / left) * go; him.z += (dz / left) * go; him.step += pace * dt * 4.6; }
    ustad.visible = still || name !== "hero" || age > FALLS + 1.5;
    him.going = ease(him.going, pace > 0.55 ? 1 : 0, 7, dt);
    const face = him.going > 0.5 ? Math.atan2(dx, dz) : Math.atan2(camera.position.x - him.x, camera.position.z - him.z) + (name === "sales" || name === "map" ? 0.5 : name === "gate" ? -0.35 : 0);
    const aim2 = surfing && ride < 0.86 ? him.heading + 0.9 : face;
    let bend = ((aim2 - him.turn + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    him.turn += still ? bend : bend * (1 - Math.exp(-6 * dt));

    const here = left < 0.4 && !surfing && (still || name !== "hero" || ride >= 1);
    if (here && !him.said && !still) { // one line when he arrives
      him.said = true;
      if (name === "hero" && s.normal > 0 && !s.raised) window.speak("hello");
    }
    if (s.gate !== him.gate) { if (s.gate === "open") { him.joy = 1.8; celebrate(-43, 5.2); } him.gate = s.gate; }
    if (s.burst !== him.burst) { if (him.burst !== undefined && s.burst > him.burst) { him.joy = 3.2; celebrate(-31, 5); } him.burst = s.burst; }

    // Bright lights on white cotton burn out, so his clothes darken a little under them
    him.shade = ease(him.shade ?? 1, name === "ice" ? 0.24 : name === "gate" ? 0.5 : 0.85, 2, dt);
    for (const look of tinted) look.color.copy(look.userData.own).multiplyScalar(him.shade);

    // Pose
    him.joy = Math.max(0, him.joy - dt);
    const walk = him.going, swing = Math.sin(him.step) * walk, idle = 1 - walk, jump = him.joy > 0 ? Math.abs(Math.sin(him.joy * 6)) : 0, chat = him.talk > 0 ? 1 : 0;
    him.up = ease(him.up, jump || surfing ? 2.6 : here ? (["ice", "sales", "tag", "days", "map"].includes(name) ? 1.75 : 1.25) : 0.75, 4, dt);
    him.point = ease(him.point, jump ? 2.6 : surfing ? 1.9 : here && ["sales", "tag", "days", "inside", "map"].includes(name) ? 1.35 : here && name === "hero" ? 0.55 + chat * 0.5 : here && name === "gate" && s.gate === "open" ? 1.4 : 0.1, 4, dt);
    ustad.position.set(him.x, him.floor + him.air + jump * 0.28, him.z);
    ustad.rotation.y = him.turn;
    legs[0].rotation.set(swing * 0.75, 0, surfing ? -0.3 : 0); // he rides it like a surfer
    legs[1].rotation.set(-swing * 0.75, 0, surfing ? 0.3 : 0);
    trunk.position.y = Math.abs(Math.cos(him.step)) * 0.035 * walk + Math.sin(t * 1.9) * 0.008 * idle;
    trunk.rotation.z = Math.sin(him.step) * 0.045 * walk + Math.sin(t * 0.9) * 0.018 * idle;
    trunk.rotation.x = walk * 0.07;
    if (surfing) { trunk.rotation.z = Math.sin(t * 3.4) * 0.16; trunk.rotation.x = 0.12; }
    head.rotation.set(chat * Math.sin(t * 7) * 0.07 + (name === "hero" && here && !chat ? 0.06 : 0), idle * Math.sin(t * 0.63) * 0.38 * (chat ? 0.2 : 1), idle * Math.sin(t * 1.1) * 0.05);
    moustache.rotation.z = chat * Math.sin(t * 13) * 0.07 + Math.max(0, Math.sin(t * 0.8) - 0.93) * Math.sin(t * 22) * 0.9; // it twitches when he thinks
    arms[1].arm.rotation.set(-him.up * 0.62 + swing * 0.12, 0, 0.16 + (jump ? 0.3 : 0.12));
    arms[1].fore.rotation.x = -him.up * 0.5;
    arms[0].arm.rotation.set(-him.point * (jump ? 1 : 0.55) - swing * 0.55 + chat * Math.sin(t * 5) * 0.12, 0, -0.14 - (jump ? 0.3 : him.point * 0.62));
    arms[0].fore.rotation.x = -0.25 - him.point * 0.35 - chat * (0.3 + Math.sin(t * 6.2) * 0.22);
    ustad.updateMatrixWorld(true);
    lantern.rotation.set(-arms[1].arm.rotation.x - arms[1].fore.rotation.x + Math.sin(t * 2.3) * 0.08 + swing * 0.25, 0, Math.sin(t * 1.7) * 0.1);
    lantern.updateMatrixWorld(true);
    const flicks = still ? 1 : 0.9 + Math.sin(t * 9.1) * 0.06 + Math.sin(t * 15.7) * 0.05;
    lanternLight.position.setFromMatrixPosition(lanternGlow.matrixWorld);
    lanternLight.position.x += Math.sin(him.turn) * 0.45;
    lanternLight.position.z += Math.cos(him.turn) * 0.45;
    lanternLight.position.y += 0.15;
    lanternLight.intensity = 2.6 * flicks;
    lanternGlow.material.opacity = 0.4 * flicks;
    him.talk = Math.max(0, him.talk - dt);
    says.hidden = !him.talk || still;
    if (!says.hidden) { if (says.textContent !== him.words) says.textContent = him.words; {
      // On the first screen it sits in the empty street, or above the shop on a phone, so it never covers the sign
      if (wide && into < 0.5) says.style.transform = `translate(${w - says.offsetWidth - w * 0.04}px, ${h - says.offsetHeight - 40}px)`;
      else float(says, spot.set(him.x, him.floor + (narrow ? (name === "hero" ? 4.9 : 2.2) : 2.35), him.z), w, h, wide, 0, 0);
    } }
  }

  // Click the word, or Ustad Ji
  function poked(s, w, h) {
    const [x, y] = poke;
    poke = null;
    if (window.flight.into > 0.4) return;
    const near = (p, reach) => p && Math.hypot(p[0] - x, p[1] - y) < reach, size = Math.min(w * 0.3, h) * 0.13;
    if (near(onScreen(him.x, 1.1, him.z, w, h), size * 1.5)) { him.joy = 1; window.speak(["poke1", "poke2", "poke3", "poke4"][him.poked = ((him.poked ?? -1) + 1) % 4]); return; }
    for (const l of letters) if (l.landed && !l.hop && near(onScreen(l.g.position.x, 0.75, l.base, w, h), size)) { l.rise = 5.4; window.effect("coin"); knock(l.g.position.x, 0.5, l.base + 0.4, 12, 1.1); shake = 0.4; return; }
  }

  function put(m, i, x, y, z, a, b, c, r, h) { dummy.position.set(x, y, z); dummy.rotation.set(a, b, c); dummy.scale.set(r, h, r); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); }

  function frame(now, dt) {
    const s = window.scene, t = still ? 2 : now;
    if (!s?.name) return;
    if (s.name !== opened) build(s);
    hang(s);
    const waiting = !document.body.classList.contains("ready");
    if (begun === null || waiting) begun = now;
    const age = now - begun;

    // Camera, carried by hand: it breathes a little and never stops dead
    const { live, into } = target(s), arrive = still ? 1 : Math.min(1, age / 6), pace = live ? 1.25 : arrive < 1 ? 0.12 + arrive * arrive * 2.4 : 6, trip = eye.distanceTo(toEye);
    const fly = still || into > 0.02 || s.view === "map" || live ? 9 : (age - (FALLS + 1.5)) / RIDE;
    const speed = fly > 0 && fly < 1.3 ? 3 : pace;
    if (fly > 0 && fly < 1 && !behind()) { // look up and follow him down
      const watch = smooth(clamp(fly * 6)) * (1 - smooth(clamp((fly - 0.72) / 0.28))) * 0.92;
      toLook.lerp(spot.set(ustad.position.x, ustad.position.y + 1, ustad.position.z), watch);
    }
    if (!waiting || still) for (const k of ["x", "y", "z"]) { eye[k] = ease(eye[k], toEye[k], speed, dt); look[k] = ease(look[k], toLook[k], speed * 1.2, dt); }
    px = ease(px, mx, 2.4, dt);
    py = ease(py, my, 2.4, dt);
    shake = still ? 0 : shake * Math.exp(-7 * dt);
    const hand = still ? 0 : 1;
    camera.position.set(eye.x + px * 1.2 + hand * (Math.sin(t * 0.19) * 0.5 * (1 - clamp(into * 3)) + Math.sin(t * 0.31) * 0.09 + Math.sin(t * 0.83) * 0.02), Math.max(0.5, eye.y - py * 0.5 + hand * Math.sin(t * 0.47) * 0.05 + Math.sin(t * 61) * shake * 0.07), eye.z);
    camera.lookAt(look);
    camera.rotateZ(hand * Math.sin(t * 0.23) * 0.004 + Math.sin(t * 47) * shake * 0.006);
    camera.updateMatrixWorld();
    const w = host.clientWidth, h = host.clientHeight, wide = innerWidth >= 960;
    off = ease(off, smooth(clamp(into * 1.4)), 5, dt);
    if (wide) camera.setViewOffset(w, h, w * 0.2 * off, h * 0.175 * (1 - off), w, h); // room for the receipt on the right
    else {
      const hidden = Math.max(0, -host.getBoundingClientRect().top), strip = h - hidden, scale = 1 + off * (strip / h - 1);
      camera.setViewOffset(w * scale, h * scale, (w * scale - w) / 2, (h * scale) / 2 - off * (hidden + strip / 2) - (1 - off) * h * 0.37, w, h);
    }

    // The strike: lightning hits the word, time almost stops, then everything falls
    const hitAt = age - (FALLS - 0.35), struck = !still && s.normal > 0 && !(s.raised > 0) && hitAt > 0 && hitAt < 0.62 && eye.z > 3;
    strike = struck ? clamp(1.25 - hitAt * 1.7) : Math.max(0, strike - dt * 4); // one strike that fades. No fast flashing
    bolt.visible = struck && hitAt < 0.5;
    bolt.material.color.setHex(0xdff2ff).multiplyScalar(0.4 + 3.4 * strike);
    if (bolt.visible && Math.floor(hitAt * 22) !== flicker2) { flicker2 = Math.floor(hitAt * 22); forge(); }
    if (struck && wave > 20 && hitAt < 0.1) { wave = 0; shake = 1.8; knock(letters[2].x, 1.6, letters[2].base + 0.3, 22, 1.4); }
    strikeLight.intensity = strike * 46;
    const slowly = !still && s.normal > 0 && hitAt > 0.3 && hitAt < 1.7 ? 0.32 : 1;
    wave += dt * (wave < 20 ? 11 : 0);
    ripple.material.uniforms.far.value = wave;
    ripple.material.uniforms.power.value = clamp(1 - wave / 15) * 0.8;
    drawLetters(s, dt * slowly, age);
    drawUstad(s, dt, t, age, live, into, w, h, wide);
    drawTable(s, dt, t, w, h, wide);
    drawSky(dt, t);
    if (poke) poked(s, w, h);

    // The moment sales fall: lightning, and the whole lane loses its lights
    if (!still && s.normal > 0 && !stormy && age > FALLS - 0.35) { stormy = true; window.effect("thunder"); }
    const since = age - (FALLS - 0.35), failing = !still && s.normal > 0 && since > 0 && since < 3;
    flash = failing ? Math.max(0, 0.42 - since * 0.7) : 0;
    dead = still || !(s.normal > 0) ? 1 : failing ? (since < 0.12 ? 1 : since < 1.5 ? 0.04 : 0.04 + 0.96 * smooth(clamp((since - 1.5) / 1.3))) : 1;
    moon.intensity = 1.7 + flash * 9;
    world.background.setRGB(0.0015 + flash * 0.16, 0.0024 + flash * 0.23, 0.0037 + flash * 0.3);
    bulbLook.color.setHex(0xffd08c).multiplyScalar(0.05 + 2.55 * dead);

    // The shop shines as brightly as it sells, and its lamps stutter when sales are down
    const weak = 1 - s.glow, flicker = still ? 1 : 1 - weak * (Math.sin(t * 13) * Math.sin(t * 5.3) > 0.62 ? 0.8 : 0), at = (z, reach) => clamp(1 - Math.abs(eye.z - z) / reach);
    bright = ease(bright, 0.45 + 0.55 * s.glow, 1.4, dt);
    const b = bright * flicker * dead;
    inside.intensity = 34 * b;
    spill.intensity = eye.z > -4 ? 120 * b : 0;
    aura.material.opacity = 0.22 * b * (1 - clamp(into * 1.5));
    sign.material.emissiveIntensity = 0.55 * b;
    lampLook.color.setHex(LAMP).multiplyScalar(0.6 + 3 * b);
    lane.forEach((l, i) => { l.intensity = (15 + Math.sin(t * 1.7 + i * 2) * 1.5) * (0.08 + 0.92 * dead); });
    steam.forEach((p) => { const k = (p.userData.k + t * 0.16) % 1; p.position.set(-1.45 + Math.sin(k * 5 + p.userData.k * 9) * 0.08 * k, 1.35 + k * 1, 0.2); p.scale.setScalar(0.18 + k * 0.6); p.material.opacity = 0.16 * Math.sin(k * Math.PI) * b; });

    // Coins drop onto their stacks as the camera arrives; the missing weeks stay thin outlines
    const near = at(-4.8, 13), r = valley.userData.r;
    up = ease(up, near > 0.35 || eye.z < -7 ? 1 : 0, 0.9, dt);
    valleyLight.intensity = 170 * clamp(near * 1.6);
    if (near > 0) {
      pile.userData.forEach((c, i) => {
        const order = (c.j + c.i * 3) / 62, k = clamp((up * 1.35 - order) * 5), y = c.j * THICK + THICK / 2;
        put(pile, i, c.x, y + (1 - k) * (1 - k) * 5, c.z, (1 - k) * 2.5, c.turn, 0, k > 0 ? r : 0.0001, k > 0 ? THICK * 0.9 : 0.0001);
      });
      pile.instanceMatrix.needsUpdate = true;
    }
    ringLook.opacity = clamp((up - 0.8) * 5) * (0.35 + (still ? 0 : Math.sin(t * 2.4) * 0.12));
    const bad = stacks.filter((k) => k.bad);
    dropping.m.visible = bad.length > 0 && near > 0.1 && !still;
    if (dropping.m.visible) {
      dropping.seeds.forEach(([a, , c, spin], i) => { // now and then another coin slips off
        const k = bad[i % bad.length], q = (a + t * 0.22) % 1, side = c > 0.5 ? 1 : -1, y = k.coins * THICK * (1 - q * q * 1.4);
        put(dropping.m, i, k.x + side * r * 1.2 * Math.min(1, q * 2.2), Math.max(0.05, y), -14 + k.z + r * (0.6 + q), y > 0.05 ? spin + t * 5 : 0, spin, 0, r * 0.9 * (up > 0.95 ? Math.min(1, (1 - q) * 5) : 0.0001), THICK * 0.9);
      });
      dropping.m.instanceMatrix.needsUpdate = true;
    }

    // Lost customers: frozen, thawing one by one, and freezing again if the offer did not bring them back
    const there = s.ghosts.length, atIce = clamp(at(-22, 17) * 2);
    iceLight.intensity = there ? (phone ? 90 : 230) * atIce : 0;
    iceBack.intensity = there ? 46 * atIce : 0;
    iceBack.color.copy(cold).lerp(hot, (s.stay ?? 1) * s.thaw * 0.9);
    const stay = s.stay === null ? null : Math.round(s.stay * there), turnTo = still ? 0 : Math.floor(t / 5);
    for (const g of ghosts) {
      const who = s.ghosts[g.i], left = stay !== null && g.i >= stay;
      g.here = ease(g.here, who ? 1 : 0, 1.6, dt);
      g.group.visible = g.here > 0.02 && atIce > 0;
      g.warm = ease(g.warm, left ? 0 : clamp(s.thaw * there - g.i), 1.3, dt);
      if (!g.group.visible) { g.label.hidden = true; continue; }
      const melt = 1 - smooth(clamp((g.warm - 0.35) / 0.65));
      g.look.uniforms.warm.value = g.warm;
      g.look.uniforms.time.value = t + g.i;
      g.body.rotation.y = still ? 0 : Math.sin(t * 0.5 + g.i) * 0.12 * g.warm;
      g.group.scale.setScalar(Math.max(0.01, g.here));
      g.ice.visible = melt > 0.03;
      g.ice.scale.set(0.86 + 0.14 * melt, Math.max(0.03, melt), 0.86 + 0.14 * melt);
      g.ice.position.y = 1.09 * Math.max(0.03, melt);
      g.cracks.scale.y = Math.max(0.03, melt);
      g.cracks.material.opacity = (0.12 + 0.85 * clamp(g.warm * 5)) * clamp(melt * 1.4); // it cracks first, then melts
      g.light.material.color.copy(cold).lerp(hot, g.warm);
      g.light.material.opacity = 0.16 + g.warm * 0.4;
      g.pool.material.opacity = g.warm * 0.25;
      for (let k = 0; k < 9; k++) { // pieces of ice break away
        const q = clamp((g.warm - 0.3 - k * 0.03) / 0.5), a = k * 0.7 + g.i, far = 0.6 + q * 0.9, y = 0.3 + (k % 4) * 0.5;
        const size = q > 0 && q < 1 ? (0.7 + (k % 3) * 0.5) * (1 - q * 0.6) : 0.0001;
        put(shards, g.i * 9 + k, g.group.position.x + Math.cos(a) * far, Math.max(0.06, y + q * 0.5 - q * q * 2.4), g.group.position.z + Math.sin(a) * far, a + q * 5, a, q * 4, size, size);
      }
      const show = who && live && s.view === "ice" && trip < 2.5 && (innerWidth >= 1200 ? Math.floor(g.i / 2) === turnTo % Math.min(2, Math.ceil(there / 2)) : g.i === turnTo % Math.min(2, there));
      g.label.hidden = !show;
      if (show) {
        const state = left ? "did not come back" : stay !== null ? "buying again" : g.warm > 0.5 ? "thawing" : "frozen";
        write(g.label, [`${who.customer}, ${state}`, "Last order " + who.when, "Worth Rs " + who.spent.toLocaleString("en-US"), who.clue], g.warm > 0.5 ? "warm" : "cold");
        float(g.label, spot.set(g.group.position.x, 2.25, g.group.position.z), w, h, wide, (g.i % 2 ? 1 : -1) * 0.5);
      }
    }
    shards.instanceMatrix.needsUpdate = true;

    // Side yards
    const callout = (id, show, lines) => { const m = marks[id]; m.label.hidden = !show; if (show) { write(m.label, lines, "note"); float(m.label, spot.set(id === "sales" ? 1.6 : 0, m.top, 0).applyMatrix4(m.group.matrixWorld), w, h, wide, 0); } };
    for (const id of ["tag", "days"]) callout(id, s[id] && live && s.view === id && trip < 3, s[id] ? [s[id].amount, s[id].label] : []);
    callout("sales", bad.length && up > 0.9 && trip < 2.5 && (live ? s.view === "sales" : window.flight.out > 0.85), [s.gap, "missing every 4 weeks"]);
    sideLights[0].intensity = s.view === "tag" ? 26 : 8;
    sideLights[1].intensity = s.view === "days" ? 40 : 6;
    poster.emissiveIntensity = s.tag?.state === "fixed" ? 0 : 0.07 + (still ? 0 : Math.sin(t * 9) * Math.sin(t * 4.1) * 0.05);
    tagGlow.material.opacity = s.tag && s.tag.state !== "fixed" ? 0.3 + Math.sin(t * 5) * 0.08 : 0.08;
    posts.forEach((p, i) => {
      const night = i === s.quiet && s.days && s.days.state !== "fixed", low = night ? (s.days.state === "testing" ? 0.4 + Math.sin(t * 5) * 0.2 : 0.02) : 1;
      p.look.color.setHex(LAMP).multiplyScalar(low * 2 + 0.02);
      p.light.material.opacity = 0.5 * low;
    });

    // The gate opens only for the owner
    wait = ease(wait, s.gate === "waiting" ? 1 : 0, 3, dt);
    open = ease(open, s.gate === "open" ? 1 : 0, 0.9, dt);
    const beat = 0.65 + (still ? 0 : Math.sin(t * 2.6) * 0.35), atGate = clamp(at(-36, 16) * 2), flame = still ? 1 : 0.85 + Math.sin(t * 11) * 0.08 + Math.sin(t * 17.3) * 0.07;
    doors[0].rotation.y = -open * 1.62;
    doors[1].rotation.y = open * 1.62;
    seam.material.opacity = (wait * beat * 1 + 0.15) * (1 - open);
    beyond.material.opacity = open * 0.42;
    gateLight.intensity = atGate * (30 + wait * beat * 34) * flame;
    beyondLight.intensity = atGate * open * 90;
    torches.forEach((pair, i) => pair.forEach((f, j) => f.scale.set((j ? 0.55 : 1.4) * flame, (j ? 0.75 : 1.8) * (0.9 + Math.sin(t * 9 + i * 2 + j) * 0.1), 1)));

    // The agent's torch sweeps over whatever is being checked
    scan = ease(scan, s.scan && live && !["gate", "shop"].includes(s.view) ? 1 : 0, 2.5, dt);
    torch.intensity = scan * 420;
    cone.visible = scan > 0.02;
    aim.set(toLook.x + Math.sin(t * 0.9) * 2.6, 1 + Math.sin(t * 1.35) * 0.7, toLook.z + (s.view === "ice" ? 1.5 : 0.4));
    torch.position.set(camera.position.x + 1.6, camera.position.y + 1.9, camera.position.z + 0.3);
    torch.target.position.lerp(aim, still ? 1 : 1 - Math.exp(-4 * dt));
    cone.position.copy(torch.position);
    cone.lookAt(torch.target.position);
    const long = cone.position.distanceTo(torch.target.position);
    cone.scale.set(long * 0.2, long * 0.2, long);
    cone.material.uniforms.power.value = scan * 0.13;

    // Air and weather around the camera
    motes.move(([x, y, z], i) => [eye.x + ((((x + t * 0.12 + i) % 18) + 18) % 18) - 9, y + Math.sin(t * 0.4 + i) * 0.25, eye.z - 8 + z * 0.8]);
    motes.cloud.material.opacity = 0.5 * (1 - wet);
    mist.forEach((m) => { const d = m.userData; m.position.set(((d.x + t * 0.25) % 22) - 11, d.y, d.z); m.material.opacity = 0.05 * clamp(Math.abs(eye.z - d.z) / 6); });
    wet = ease(wet, s.rain ? 1 : 0, 2, dt);
    rain.material.opacity = wet * 0.42;
    rain.visible = wet > 0.02;
    if (rain.visible) {
      wetSeeds.forEach(([x, y, z], i) => { const top = 10 - ((y + t * 15) % 10); drops.set([eye.x + x, top, eye.z - z, eye.x + x - 0.05, top - 0.5, eye.z - z], i * 6); });
      rain.geometry.attributes.position.needsUpdate = true;
    }

    // Money: out of the gate and down the lane after approval, and into the air when an offer is kept
    flow = ease(flow, s.flow ? 1 : 0, 0.9, dt);
    stream.m.visible = flow > 0.02 && !still;
    if (stream.m.visible) {
      stream.seeds.forEach(([a, x, y, spin], i) => {
        const q = (a + t * 0.06) % 1, z = -48 + q * 48, high = 0.4 + y * 2 + Math.sin(t * 1.4 + spin) * 0.2, side = (x - 0.5) * 3.4 + Math.sin(q * 18 + spin) * 0.4;
        const size = i / stream.seeds.length < flow ? 0.13 * Math.min(1, q * 14, (1 - q) * 14) * clamp((Math.hypot(side - eye.x, high - eye.y, z - eye.z) - 2.6) / 2) : 0;
        put(stream.m, i, side, high, z, spin + t * 2.2, spin, t * 1.6, Math.max(0.0001, size), Math.max(0.0001, size * 0.2));
      });
      stream.m.instanceMatrix.needsUpdate = true;
    }
    let flying = 0;
    const step = dt;
    spray.forEach((c, i) => {
      const dt = step * (slowly < 1 ? 0.32 : 1);
      c.life = Math.max(0, c.life - dt);
      if (c.life) {
        flying++;
        c.vy -= 11 * dt;
        c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
        if (c.y < 0.04) { c.y = 0.04; c.vy *= -0.35; c.vx *= 0.6; c.vz *= 0.6; }
        const rolling = c.vy * c.vy > 0.3 ? 1 : 0;
        put(sparks.m, i, c.x, c.y, c.z, rolling * (c.spin + t * 9), c.spin, rolling * t * 5, 0.11 * Math.min(1, c.life * 3), 0.024);
      } else put(sparks.m, i, 0, -9, 0, 0, 0, 0, 0.0001, 0.0001);
    });
    sparks.m.visible = flying > 0;
    sparks.m.instanceMatrix.needsUpdate = true;
    if (s.burst !== seenBurst) { seenBurst = s.burst; burstAge = 0; }
    burstAge += dt;
    burst.m.visible = burstAge < 5 && !still;
    if (burst.m.visible) {
      burst.seeds.forEach(([a, u, o, spin], i) => {
        const far = (0.4 + o * 1.7) * Math.min(burstAge, 2.4), y = 0.6 + (4 + u * 4) * burstAge - 4.3 * burstAge * burstAge, size = 0.12 * clamp(5 - burstAge);
        put(burst.m, i, Math.cos(a * 6.28) * far, Math.max(0.03, y), -28.8 + Math.sin(a * 6.28) * far, y > 0.03 ? spin + burstAge * 7 : 0, spin, y > 0.03 ? burstAge * 5 : 0, size, size * 0.2);
      });
      burst.m.instanceMatrix.needsUpdate = true;
    }
    if (hud) hud.textContent = `${[eye.x, eye.y, eye.z].map((n) => (n < 0 ? "-" : "+") + Math.abs(n).toFixed(1).padStart(4, "0")).join(" ")}`;
    chooseLights(dt);
    beatNow = (beatNow + 1) % 2;
    renderer.shadowMap.needsUpdate = beatNow === 0 && eye.z > -4 && eye.y < 12;
    const pace2 = still ? 0 : clamp(eye.distanceTo(lastEye) / Math.max(dt, 0.008) / 26);
    lastEye.copy(eye);
    lens.uniforms.rush.value = ease(lens.uniforms.rush.value, age < 6.5 && !live ? pace2 * 0.25 : pace2, 5, dt);
    lens.uniforms.clock.value = (t * 7) % 1;
    if (!told) warm();
    if (!window.skipDrawing) {
      if (!dust.ready || dust.open) composer.render(dt);
      if (dust.ready) drawDust(dt, now);
    }
    if (window.slowTest) window.drawn = renderer.info.render;
    if (!told) { told = true; window.worldReady = true; document.dispatchEvent(new Event("world")); }
  }
  const hud = document.getElementById("coords");
  let told = false;

  function write(label, lines, state) {
    const key = lines.join("|");
    label.dataset.state = state;
    if (label.dataset.words === key) return;
    label.dataset.words = key;
    label.replaceChildren(...lines.map((line, i) => Object.assign(document.createElement(i ? "span" : "b"), { textContent: line })));
  }
  function float(label, at, w, h, wide, lean, free) { // free: this much room, right up to the top
    at.project(camera);
    const half = label.offsetWidth / 2 + 6, tall = label.offsetHeight, room = free || (wide ? w * 0.56 : w), hidden = wide ? 0 : Math.max(0, -host.getBoundingClientRect().top);
    const x = Math.min(room - half, Math.max(half, ((at.x + 1) / 2) * w + lean * half)), y = Math.max(hidden + tall + (free ? 12 : wide ? 196 : 134), ((1 - at.y) / 2) * h - 36);
    label.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
  }
  function points(count, color, size, make) {
    const seeds = Array.from({ length: count }, make), at = new Float32Array(count * 3);
    const cloud = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(at, 3)),
      new THREE.PointsMaterial({ color, size: size * 2.2, transparent: true, depthWrite: false, map: halo, blending: THREE.AdditiveBlending }));
    cloud.frustumCulled = false;
    cloud.layers.set(1);
    world.add(cloud);
    return { cloud, move(f) { seeds.forEach((p, i) => at.set(f(p, i), i * 3)); cloud.geometry.attributes.position.needsUpdate = true; } };
  }

  // How sharp and how rich the picture is. A slow device moves down the list, before the film starts if possible.
  const LEVELS = [[1.5, true], [1.15, true], [1, false], [0.75, false], [0.55, false]], lastEye = V();
  let level = phone ? 1 : 0, beatNow = 0;
  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    const ratio = behind() ? 0.5 : Math.min(devicePixelRatio, LEVELS[level][0]);
    if (wetStreet) wetStreet.visible = LEVELS[level][1];
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = w > h ? 40 : 46;
    camera.updateProjectionMatrix();
    draw();
  }

  // Draw only while the world can be seen. With animation paused, draw only when something changes.
  // On a slow device the picture gets softer instead of jerky. window.slowTest lets a test machine without a graphics card catch up, or step through the film by hand.
  let last = 0, seen = true, pending = false, slow = 0, frames = 0;
  let skipped = 0;
  function loop(ms) {
    pending = false;
    if (behind() && !still && skipped++ % 3) return draw(); // a third of the frames is plenty for a blur
    const now = ms / 1000, gap = now - last || 0.016, dt = Math.min(window.slowTest ? 0.6 : 0.05, gap);
    last = now;
    if (!window.slowTest && !behind() && gap < 0.5) { slow += gap; frames++; }
    if (frames === 24) { if (slow / 24 > 0.0225 && level < LEVELS.length - 1) { level++; resize(); } slow = frames = 0; }
    if (seen && !document.hidden) frame(now, dt);
    if (!still && seen && !document.hidden) draw();
  }
  if (window.slowTest === "steps") window.stepScene = frame;
  function draw() { if (window.slowTest !== "steps" && !pending) { pending = true; requestAnimationFrame(loop); } }
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; draw(); }).observe(host);
  new ResizeObserver(resize).observe(host);
  for (const name of ["visibilitychange", "scene"]) document.addEventListener(name, draw);
  document.addEventListener("focuspage", resize);
  document.addEventListener("motion", () => { still = window.calm; draw(); });
  addEventListener("scroll", draw, { passive: true });
  document.body.classList.add("solid");
  resize();
}

const URDU = { bakery: "تازہ بیکری", restaurant: "لذت ریسٹورنٹ", salon: "گلاب سیلون", clothing: "ریشم کپڑا ہاؤس", tea: "کوئٹہ چائے خانہ" };

function picture(w, h, draw, plain) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d"));
  const texture = new THREE.CanvasTexture(canvas);
  if (!plain) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
function surface(size, tint, draw) { // colour and height painted together
  let bump;
  const height = picture(size, size, (c) => { bump = c; c.fillStyle = "#999"; c.fillRect(0, 0, size, size); }, true);
  const map = picture(size, size, (c) => { c.fillStyle = tint; c.fillRect(0, 0, size, size); draw(c, bump); });
  for (const t of [map, height]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return { map, bump: height };
}
function blots(c, bump, count, size, small, large, strength) {
  for (let i = 0; i < count; i++) {
    const x = random() * size, y = random() * size, r = between(small, large), dark = random() > 0.42;
    for (const k of [c, bump]) { const g = k.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${dark ? "0,0,0" : "255,240,220"},${strength * (dark ? 3 : 1.4)})`); g.addColorStop(1, "rgba(0,0,0,0)"); k.fillStyle = g; k.fillRect(x - r, y - r, r * 2, r * 2); }
  }
  for (let i = 0; i < size * 6; i++) { c.fillStyle = random() > 0.5 ? "#ffffff0d" : "#0000001c"; c.fillRect(random() * size, random() * size, 1.6, 1.6); }
}
function round(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); }

// A hand-painted signboard with a flower border, the way shop painters do it
function signboard(urdu, back, shape, english) {
  const h = 256, w = Math.round(h * shape);
  return picture(w, h, (c) => {
    c.fillStyle = back; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) { c.fillStyle = random() > 0.5 ? "#ffffff09" : "#00000014"; c.fillRect(random() * w, random() * h, between(2, 40), 1.5); }
    c.strokeStyle = "#e9b44c"; c.lineWidth = 6; c.strokeRect(12, 12, w - 24, h - 24);
    c.lineWidth = 2; c.strokeRect(24, 24, w - 48, h - 48);
    for (const x of [58, w - 58]) for (let p = 0; p < 8; p++) {
      c.save(); c.translate(x, h / 2); c.rotate((p * Math.PI) / 4); c.beginPath(); c.ellipse(0, -21, 9, 19, 0, 0, 7); c.fillStyle = p % 2 ? "#e8e0cf" : "#d2561e"; c.fill(); c.restore();
      c.beginPath(); c.arc(x, h / 2, 9, 0, 7); c.fillStyle = "#e9b44c"; c.fill();
    }
    const room = w - 230, words = (text, font, size, y, color) => {
      do c.font = `${size -= 4}px ${font}`; while (c.measureText(text).width > room && size > 20);
      c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#0009"; c.fillText(text, w / 2 + 5, y + 6); c.fillStyle = color; c.fillText(text, w / 2, y);
    };
    const arabic = /[\u0600-\u06ff]/.test(urdu);
    c.direction = arabic ? "rtl" : "ltr";
    words(urdu, arabic ? 'Gulzar, "Noto Nastaliq Urdu", serif' : "Anton, sans-serif", english && arabic ? 128 : 140, english && arabic ? h * 0.4 : h * 0.47, "#f4ead2");
    if (english && arabic) { c.direction = "ltr"; words(english.toUpperCase(), 'Anton, "Arial Narrow", sans-serif', 46, h * 0.81, "#e9b44c"); }
    blots(c, c, 40, w, 20, 120, 0.05);
  });
}
function stripes() {
  return picture(1024, 256, (c) => {
    for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? "#cfc2a4" : "#5e1a14"; c.fillRect(i * 64, 0, 64, 256); }
    blots(c, c, 90, 1024, 20, 120, 0.06);
  });
}
function studio(gl) { // soft reflections for metal and ice
  const room = new THREE.Scene(), panel = (color, power, w, h, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  room.background = new THREE.Color(0x0a1016);
  panel(0xffc37a, 9, 1.6, 7, 6, 2.5, 3);
  panel(0xffb060, 7, 1, 6, -6, 2, 4);
  panel(0xa8d4e6, 3.5, 7, 2.5, 0, 7, -3);
  panel(0xffe0b8, 12, 0.5, 0.5, 2, 6, 5);
  const maker = new THREE.PMREMGenerator(gl), map = maker.fromScene(room, 0.02).texture;
  maker.dispose();
  return map;
}
function fracture(k) { // jagged lines over the front and sides of an ice block
  const at = [], walk = (x, y, z, dx, dy, dz, steps) => {
    for (let i = 0; i < steps; i++) {
      const a = x + dx * between(0.06, 0.2) + between(-0.05, 0.05), b = y + dy * between(0.06, 0.2) + between(-0.05, 0.05), c = z + dz * between(0.06, 0.2);
      if (Math.abs(a) > 0.6 || b < 0.05 || b > 2.1 || Math.abs(c) > 0.52) return;
      at.push(x, y, z, a, b, c);
      if (random() > 0.72) walk(a, b, c, dy, -dx, -dz, 4);
      [x, y, z] = [a, b, c];
    }
  };
  const x = Math.sin(k * 3) * 0.25, y = 1 + Math.cos(k * 5) * 0.4;
  for (let i = 0; i < 7; i++) walk(x, y, 0.56, Math.cos(i * 0.9), Math.sin(i * 0.9), 0, 9);
  return new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(at), 3));
}
