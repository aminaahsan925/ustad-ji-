// The 3D tank. It only draws what app.js puts in window.scene:
//   level   0 to 1, sales now compared with the better period
//   from    the level it falls or rises from when a business is opened
//   leaks   { id: { label, amount, size 0 to 1, state: open | testing | fixed } }
//   rain    true when the weather is being tested or is to blame
//   scan    true while the agent is working
//   focus   the leak the camera should move to, or null for the whole tank
//   days    goes up when time passes, which sends the sun once around the sky
// Scrolling the opening screen moves the camera from far across the dunes to the tank.
import * as THREE from "./vendor/three.module.min.js";

const host = document.getElementById("stage");
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const GOLD = 0xf2a51a, NIGHT = 0x14142b, GREEN = 0x6fe0a8;
const TALL = 3.4, WIDE = 1.25, FLOOR = -1.9;
const PLACES = { // where each kind of leak appears on the glass: angle, height
  lost_customers: [-0.62, -0.35], discounts: [0.68, -0.85], quiet_day: [0.08, -1.3],
};
const COINS = 46;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
} catch {
  document.body.classList.add("flat"); // no WebGL: the page works without the tank
}
if (renderer) start();

function start() {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.prepend(renderer.domElement);
  const story = document.querySelector("main"), title = document.querySelector("header");
  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 160);
  const tank = new THREE.Group();
  world.add(tank);
  world.environment = studio(renderer);

  const key = new THREE.DirectionalLight(0xffd2a0, 3);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 60 });
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.05;
  const air = new THREE.HemisphereLight(0xffe2cc, 0x7a4a5a, 0.9);
  world.add(key, air);

  // Sky, dunes and dust
  world.fog = new THREE.Fog(0xf7bd8b, 20, 74);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(58, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { high: { value: new THREE.Color() }, low: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() },
      glow: { value: new THREE.Color() } },
    vertexShader: "varying vec3 d; void main() { d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 high, low, sun, glow; varying vec3 d;
      void main() {
        vec3 n = normalize(d);
        float near = max(dot(n, normalize(sun)), 0.0);
        vec3 c = mix(low, high, smoothstep(-0.02, 0.62, n.y));
        c += glow * (pow(near, 6.0) * 0.28 + pow(near, 60.0) * 0.4 + smoothstep(0.9975, 0.9985, near) * 1.4);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }` }));
  world.add(sky);
  const phone = Math.min(innerWidth, innerHeight) < 600, detail = phone ? 110 : 180;
  const sand = new THREE.PlaneGeometry(116, 116, detail, detail);
  sand.rotateX(-Math.PI / 2);
  const spots = sand.attributes.position;
  for (let i = 0; i < spots.count; i++) spots.setY(i, dune(spots.getX(i), spots.getZ(i)));
  sand.computeVertexNormals();
  const ground = new THREE.Mesh(sand, new THREE.MeshStandardMaterial({ color: 0xcf8a5c, roughness: 1, metalness: 0, envMapIntensity: 0.25 }));
  ground.position.y = FLOOR - 0.24;
  ground.receiveShadow = true;
  world.add(ground);
  const GRAINS = phone ? 180 : 420, grains = new Float32Array(GRAINS * 3);
  const grainSeeds = Array.from({ length: GRAINS }, () => [Math.random() * 30, Math.random() * 6, (Math.random() - 0.5) * 26, Math.random() * 6]);
  const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(grains, 3)),
    new THREE.PointsMaterial({ color: 0xfff1dc, size: 0.05, transparent: true, opacity: 0.7, depthWrite: false }));
  dust.frustumCulled = false;
  world.add(dust);

  // Platform
  const metal = new THREE.MeshStandardMaterial({ color: 0x3a2540, metalness: 0.6, roughness: 0.4 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.3, 0.22, 96), metal);
  base.position.y = FLOOR - 0.12;
  const edge = new THREE.Mesh(new THREE.TorusGeometry(3.12, 0.025, 8, 128), new THREE.MeshBasicMaterial({ color: GOLD }));
  edge.rotation.x = Math.PI / 2;
  edge.position.y = FLOOR - 0.01;
  base.castShadow = base.receiveShadow = true;
  world.add(base, edge);

  // Glass, rims and the liquid inside
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(WIDE, WIDE, TALL, 72, 1, true),
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, roughness: 0.04, metalness: 0,
      clearcoat: 1, envMapIntensity: 2.4, side: THREE.DoubleSide, depthWrite: false }));
  glass.renderOrder = 5;
  tank.add(glass);
  for (const y of [-TALL / 2, TALL / 2]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(WIDE + 0.02, 0.07, 16, 96), metal);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = y;
    tank.add(rim);
  }
  tank.position.y = FLOOR + TALL / 2 + 0.06;

  const liquidLook = new THREE.MeshPhysicalMaterial({ color: GOLD, emissive: 0xb35a00, emissiveIntensity: 0.55,
    roughness: 0.16, metalness: 0.35, clearcoat: 1 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(WIDE - 0.05, WIDE - 0.05, 1, 72, 1, true), liquidLook);
  const surface = new THREE.Mesh(new THREE.RingGeometry(0, WIDE - 0.05, 72, 14), liquidLook.clone());
  surface.material.side = THREE.DoubleSide;
  surface.rotation.x = -Math.PI / 2;
  body.castShadow = true;
  tank.add(body, surface);
  const flat = surface.geometry.attributes.position.array.slice();

  // The agent's scanner
  const scanner = new THREE.Mesh(new THREE.TorusGeometry(WIDE + 0.17, 0.028, 12, 96),
    new THREE.MeshBasicMaterial({ color: 0x5b2a86, transparent: true, opacity: 0, depthWrite: false }));
  scanner.rotation.x = Math.PI / 2;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(WIDE + 0.12, WIDE + 0.12, 0.5, 72, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x7a45ad, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  tank.add(scanner, beam);

  // One hole, one plate, one stream of coins and one label for each kind of leak
  const coin = new THREE.CylinderGeometry(0.075, 0.075, 0.022, 18);
  const coinLook = new THREE.MeshStandardMaterial({ color: 0xffc04d, emissive: 0x7a4300, emissiveIntensity: 0.6,
    metalness: 0.9, roughness: 0.25 });
  const leaks = Object.fromEntries(Object.entries(PLACES).map(([id, [angle, height]]) => {
    const out = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));
    const at = out.clone().multiplyScalar(WIDE + 0.015).setY(height);
    const spot = new THREE.Group();
    spot.position.copy(at);
    spot.lookAt(at.clone().add(out));
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.15, 32), new THREE.MeshBasicMaterial({ color: 0x160a00 }));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.026, 12, 40), new THREE.MeshBasicMaterial({ color: 0xff7a5c }));
    spot.add(hole, ring);
    const plate = new THREE.Group();
    const plateLook = new THREE.MeshStandardMaterial({ color: GOLD, emissive: GOLD, emissiveIntensity: 0.5, metalness: 0.7, roughness: 0.3 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.06, 6), plateLook);
    disc.rotation.x = Math.PI / 2;
    plate.add(disc);
    for (let i = 0; i < 6; i++) {
      const bolt = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), metal);
      bolt.position.set(Math.cos((i * Math.PI) / 3) * 0.2, Math.sin((i * Math.PI) / 3) * 0.2, 0.04);
      plate.add(bolt);
    }
    spot.add(plate);
    const stream = new THREE.InstancedMesh(coin, coinLook, COINS);
    stream.frustumCulled = false;
    const label = document.createElement("div");
    label.className = "leak-label";
    host.append(label);
    tank.add(spot, stream);
    return [id, { id, at, out, spot, plate, plateLook, stream, label, flow: 0, hold: 0, fall: 9, was: null,
      seeds: Array.from({ length: COINS }, () => [Math.random(), Math.random() - 0.5, Math.random() - 0.5, Math.random() * 6]) }];
  }));

  // Rain
  const DROPS = 260, drops = new Float32Array(DROPS * 6);
  const seeds = Array.from({ length: DROPS }, () => [(Math.random() - 0.5) * 9, Math.random() * 8, (Math.random() - 0.5) * 7]);
  const rain = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(drops, 3)),
    new THREE.LineBasicMaterial({ color: 0x4f5570, transparent: true, opacity: 0 }));
  rain.frustumCulled = false;
  world.add(rain);

  // Turning by drag, with a gentle sway when left alone
  let turn = 0, wanted = 0, held = null, px = 0, py = 0;
  host.addEventListener("pointerdown", (e) => { held = e.clientX; });
  addEventListener("pointerup", () => { held = null; });
  addEventListener("pointercancel", () => { held = null; });
  addEventListener("pointermove", (e) => {
    px = e.clientX / innerWidth - 0.5;
    py = e.clientY / innerHeight - 0.5;
    if (held !== null) { wanted += (e.clientX - held) * 0.008; held = e.clientX; draw(); }
  });

  let level = 0.02, scan = 0, wet = 0, opened = null, near = 0, day = 0, zoom = 0, aim = 0, aimY = 0;
  const DUSK = palette(0x7d5f97, 0xf7bd8b, 0xffa85c, 0xffc890), DARK = palette(0x1b1838, 0x4a3560, 0x8f9adf, 0x9fa8ff);
  const STORM = palette(0x747487, 0xa9a3aa, 0x8c8c98, 0xc9ccd8), mixed = palette(0, 0, 0, 0);
  const dummy = new THREE.Object3D(), point = new THREE.Vector3();
  const ease = (from, to, speed, dt) => still ? to : from + (to - from) * (1 - Math.exp(-speed * dt));

  function frame(now, dt) {
    const s = window.scene || { level: 0.8, leaks: {} };
    const t = still ? 1.7 : now;
    if (s.name !== opened) { opened = s.name; level = s.from ?? s.level; }
    level = ease(level, s.level, 0.9, dt);

    // Camera: far across the dunes on the opening screen, at the tank after scrolling, close to a leak when it matters
    const tall = innerHeight, side = innerWidth >= 960;
    const travel = Math.min(1, scrollY / (tall * 0.75));
    near = ease(near, travel * travel * (3 - 2 * travel), 5, dt);
    title.style.opacity = Math.max(0, 1 - travel * 2.2);
    title.style.visibility = travel > 0.45 ? "hidden" : "";
    const place = s.focus && s.leaks[s.focus] ? PLACES[s.focus] : null;
    zoom = ease(zoom, place ? 1 : 0, 1.5, dt);
    if (place) { aim = ease(aim, -place[0], 1.8, dt); aimY = ease(aimY, tank.position.y + place[1], 1.8, dt); }
    else aim = ease(aim, 0, 1.8, dt);
    if (held === null) wanted *= Math.exp(-0.25 * dt); // drifts back so the leaks face the viewer
    turn = ease(turn, wanted, 8, dt);
    tank.rotation.y = turn + aim + (still ? 0 : Math.sin(t * 0.35) * 0.12 * (1 - zoom * 0.7)) + px * 0.16;

    const away = side ? 9.4 : 8.8, close = side ? 6.4 : 5.8;
    const reach = away + (close - away) * zoom, lookY = -0.15 + (aimY + 0.1 + 0.15) * zoom;
    const swing = (1 - near) * 0.5 + (still ? 0 : Math.sin(t * 0.11) * 0.05);
    const far = reach + (1 - near) * (side ? 13 : 17);
    camera.position.set(Math.sin(swing) * far, 1.35 + (1 - near) * 2.3 - py * 0.5 - zoom * 0.55, Math.cos(swing) * far);
    camera.lookAt(0, lookY + (1 - near) * (side ? 0.9 : 1.2), 0);

    // Keep the tank in the free part of the screen: left on wide screens, the visible strip on phones
    const w = host.clientWidth, h = host.clientHeight;
    if (side) camera.setViewOffset(w, h, near * w * 0.22, 0, w, h);
    else {
      const top = Math.max(0, -host.getBoundingClientRect().top); // hidden above the screen
      const strip = h - top, scale = 1 + near * (strip / h - 1); // the whole view shrinks to fit the strip
      camera.setViewOffset(w * scale, h * scale, (w * scale - w) / 2, (h * scale) / 2 - near * (top + strip / 2) - (1 - near) * (h / 2), w, h);
    }

    // The sun: low at dusk, once around the sky when time passes
    day = still ? s.days || 0 : day + Math.min((s.days || 0) - day, dt * 0.42);
    if (day > (s.days || 0)) day = s.days || 0;
    const spin = day * Math.PI * 2 + 0.36, height = Math.sin(spin);
    key.position.set(-Math.cos(spin) * 11, Math.max(1.6, Math.abs(height) * 14), -7 + near * 13);
    const night = Math.min(1, Math.max(0, -height * 2.2));
    for (const k of ["high", "low", "glow", "lamp"]) mixed[k].copy(DUSK[k]).lerp(DARK[k], night).lerp(STORM[k], wet * 0.85);
    sky.material.uniforms.high.value.copy(mixed.high);
    sky.material.uniforms.low.value.copy(mixed.low);
    sky.material.uniforms.glow.value.copy(mixed.glow).multiplyScalar(1 - wet * 0.8);
    sky.material.uniforms.sun.value.set(-0.2 + (Math.cos(spin) - 0.936) * 1.3, height * 0.3, -1);
    sky.position.copy(camera.position);
    world.fog.color.copy(mixed.low);
    key.color.copy(mixed.lamp);
    key.intensity = 3.2 - night * 2.2 - wet * 1.6;
    air.intensity = 1.05 - night * 0.55;
    world.environmentIntensity = 0.95 - night * 0.4;

    grainSeeds.forEach(([x, y, z, k], i) => {
      grains[i * 3] = ((x + t * (0.5 + k * 0.08)) % 30) - 15;
      grains[i * 3 + 1] = FLOOR + y + Math.sin(t * 0.7 + k) * 0.25;
      grains[i * 3 + 2] = z;
    });
    dust.geometry.attributes.position.needsUpdate = true;

    // Liquid
    const deep = Math.max(0.03, level * (TALL - 0.3)), bottom = -TALL / 2 + 0.05;
    body.scale.y = deep;
    body.position.y = bottom + deep / 2;
    surface.position.y = bottom + deep;
    const p = surface.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = flat[i * 3], y = flat[i * 3 + 1];
      p.array[i * 3 + 2] = Math.sin(x * 3.1 + t * 1.9) * 0.028 + Math.sin(y * 4.3 - t * 1.5) * 0.022;
    }
    p.needsUpdate = true;
    surface.geometry.computeVertexNormals();

    // Scanner
    scan = ease(scan, s.scan ? 1 : 0, 4, dt);
    scanner.position.y = beam.position.y = Math.sin(t * 1.6) * (TALL / 2 - 0.25);
    scanner.visible = beam.visible = scan > 0.02;
    scanner.material.opacity = scan;
    beam.material.opacity = scan * 0.16;

    for (const leak of Object.values(leaks)) drawLeak(leak, s.leaks[leak.id], t, dt);

    // Rain
    wet = ease(wet, s.rain ? 1 : 0, 2, dt);
    rain.material.opacity = wet * 0.7;
    rain.visible = wet > 0.02;
    if (rain.visible) {
      seeds.forEach(([x, y, z], i) => {
        const top = 5 - ((y + t * 7) % 8);
        drops.set([x, top, z, x - 0.03, top - 0.32, z], i * 6);
      });
      rain.geometry.attributes.position.needsUpdate = true;
    }
    renderer.render(world, camera);
  }

  function drawLeak(leak, state, t, dt) {
    const status = state?.state ?? null;
    if (leak.was === "testing" && status === "open") leak.fall = 0; // the fix failed: the plate drops off
    leak.was = status;
    leak.fall += dt;
    leak.spot.visible = Boolean(status);

    // Some coins still escape after a fix, because no fix wins everything back.
    const flowing = { open: 1, testing: 0.45, fixed: 0.12 }[status] ?? 0;
    leak.flow = ease(leak.flow, flowing * (0.35 + 0.65 * (state?.size ?? 0)), 2.5, dt);
    leak.hold = ease(leak.hold, status === "testing" || status === "fixed" ? 1 : 0, 6, dt);

    const falling = leak.fall < 1.4 && !still;
    leak.plate.visible = leak.hold > 0.02 || falling;
    if (falling) {
      leak.plate.position.set(0, -3.2 * leak.fall * leak.fall, 0.1 + leak.fall * 0.9);
      leak.plate.rotation.set(leak.fall * 6, leak.fall * 3, 0);
      leak.plate.scale.setScalar(1);
    } else {
      leak.plate.position.set(0, 0, 0.03 + (1 - leak.hold) * 1.4);
      leak.plate.rotation.set(0, 0, (1 - leak.hold) * 5);
      leak.plate.scale.setScalar(Math.max(0.01, leak.hold));
    }
    const colour = status === "fixed" ? GREEN : GOLD;
    leak.plateLook.color.lerp(point2colour.set(colour), 0.1);
    leak.plateLook.emissive.copy(leak.plateLook.color);
    leak.plateLook.emissiveIntensity = status === "testing" ? 0.45 + Math.sin(t * 5) * 0.3 : 0.35;

    // Coins fly out of the hole, fall and land on the platform
    const floor = FLOOR - tank.position.y + 0.02, high = leak.at.y - floor;
    leak.seeds.forEach(([start, sx, sy, spin], i) => {
      const show = i / COINS < leak.flow;
      const push = 0.95 + sx * 0.35, up = 0.25 + sy * 0.3, pull = 3.2;
      const land = (up + Math.sqrt(up * up + 2 * pull * high)) / pull, life = land + 0.9;
      const age = (start * life + t) % life, air = Math.min(age, land);
      dummy.position.copy(leak.at).addScaledVector(leak.out, air * push + 0.05);
      dummy.position.x += leak.out.z * sx * 0.3 * air;
      dummy.position.z -= leak.out.x * sx * 0.3 * air;
      dummy.position.y += up * air - (pull * air * air) / 2;
      if (age < land) dummy.rotation.set(spin + age * 7, spin, age * 5);
      else dummy.rotation.set(0, spin, 0);
      dummy.scale.setScalar(show ? Math.min(1, (life - age) * 3) : 0.0001);
      dummy.updateMatrix();
      leak.stream.setMatrixAt(i, dummy.matrix);
    });
    leak.stream.visible = leak.flow > 0.02;
    leak.stream.instanceMatrix.needsUpdate = true;

    // Label, hidden when its side of the tank turns away
    if (!status) { leak.label.hidden = true; return; }
    tank.updateMatrixWorld();
    point.copy(leak.at).applyMatrix4(tank.matrixWorld);
    const facing = point.z > 0.2;
    point.project(camera);
    // Close up, only the leak in question is named
    leak.label.hidden = !facing || near < 0.6 || (zoom > 0.4 && window.scene.focus !== leak.id);
    leak.label.dataset.state = status;
    const words = `${state.label}|${state.amount}`;
    if (leak.label.dataset.words !== words) {
      leak.label.dataset.words = words;
      leak.label.replaceChildren(Object.assign(document.createElement("b"), { textContent: state.amount }),
        Object.assign(document.createElement("span"), { textContent: state.label }));
    }
    const half = leak.label.offsetWidth / 2 + 6, w = host.clientWidth;
    const side = { lost_customers: -1, discounts: 1, quiet_day: 0 }[leak.id];
    const room = innerWidth >= 960 ? story.getBoundingClientRect().left - 8 : w; // the story covers the right side
    const x = Math.min(room - half, Math.max(half, ((point.x + 1) / 2) * w + side * (half + 14 + zoom * 26)));
    leak.label.style.transform = `translate(-50%, ${side ? "-50%" : "24px"}) translate(${x}px, ${((1 - point.y) / 2) * host.clientHeight}px)`;
  }
  const point2colour = new THREE.Color();

  function palette(high, low, glow, lamp) {
    return { high: new THREE.Color(high), low: new THREE.Color(low), glow: new THREE.Color(glow), lamp: new THREE.Color(lamp) };
  }

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    draw();
  }

  // Draw only while the tank can be seen. With reduced motion, draw only when something changes.
  let last = 0, seen = true, pending = false;
  function loop(ms) {
    pending = false;
    const now = ms / 1000, dt = Math.min(0.05, now - last || 0.016);
    last = now;
    if (seen && !document.hidden) frame(now, dt);
    if (!still && seen && !document.hidden) draw();
  }
  function draw() { if (!pending) { pending = true; requestAnimationFrame(loop); } }
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; draw(); }).observe(host);
  new ResizeObserver(resize).observe(host);
  document.addEventListener("visibilitychange", draw);
  document.addEventListener("scene", draw);
  addEventListener("scroll", draw, { passive: true });
  document.body.classList.add("solid");
  resize();
}

// Rolling dunes, flat around the tank and along the camera's path
function dune(x, z) {
  const away = Math.hypot(x, z), path = z > 0 ? Math.min(1, Math.abs(x - z * 0.45) / 9) : 1;
  const clear = Math.min(1, Math.max(0, (away - 5) / 14)) * path;
  const wave = Math.sin(x * 0.16 + Math.sin(z * 0.11) * 1.7) + Math.sin(z * 0.21 - x * 0.07 + 2) * 0.8;
  const crest = Math.pow(1 - Math.abs(Math.sin(x * 0.075 + z * 0.13 + Math.sin(x * 0.05) * 1.4)), 1.6) * 3.4;
  const ripple = Math.sin(x * 1.9 + z * 3.1 + Math.sin(x * 0.7) * 1.3) * 0.018;
  return clear * clear * (wave * 0.9 + crest) + ripple;
}

// Soft studio reflections, made here so nothing has to be downloaded
function studio(gl) {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x6a4a5c);
  const panel = (colour, power, w, h, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  panel(0xffffff, 7, 2, 8, 6, 2, 3);
  panel(0xffd9a0, 5, 1.2, 8, -6, 1, 3.5);
  panel(0x8f8fff, 4, 8, 3, 0, 6, -5);
  const maker = new THREE.PMREMGenerator(gl);
  const map = maker.fromScene(room, 0.03).texture;
  maker.dispose();
  return map;
}
