// The 3D cutaway of a chess edit: for one moment (a brilliant move, the mate)
// the video cuts to a low shot of a real 3D board, the way the viral edits do.
// Pieces are Poly Haven's "Chess Set" (CC0, by Riley Queen), fetched with
//   node scripts/social/edit/scene3d.ts --fetch
// into the gitignored data/social-3d/. Rendered with three.js (MIT) in
// Playwright's Chromium; the board itself is ours (brand cream and gold).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { Chess } from 'chess.js';
import { chromium, type Browser, type Page } from 'playwright';

const ROOT = join(import.meta.dirname, '../../..');
const MODEL_DIR = join(ROOT, 'data/social-3d/chess_set');
const GLTF = 'chess_set_1k.gltf';
const THREE_DIR = join(ROOT, 'node_modules/three');
const ORIGIN = 'http://scene.local';

/** Model coordinates: h1's centre and the square pitch. White sits at -z looking towards +z, so the h-file is at -x. */
const H1 = { x: -0.20301, z: -0.20261 };
const PITCH = 0.05801;
const BOARD_Y = 0.01739;

export interface CutawaySpec {
  fen: string;
  orientation: 'white' | 'black';
  /** Square the camera looks at. */
  focus: string;
  /** Square whose piece glows. */
  glow?: string;
  /** #rrggbb; teal for a brilliant, red for the mate. */
  glowColor?: string;
  /** Squares outlined in the glow colour. */
  rings?: string[];
  /** Board colours, light and dark squares. */
  light: string;
  dark: string;
  frames: number;
  width: number;
  height: number;
  /** Degrees the camera orbits over the shot. */
  orbit?: number;
}

export interface CutawayFrame {
  jpeg: Buffer;
  /** Screen point just above the glowing piece, and its on-screen height, for overlays. */
  anchor: { x: number; y: number; size: number } | null;
}

export async function fetchModel(): Promise<void> {
  if (existsSync(join(MODEL_DIR, GLTF))) return;
  mkdirSync(join(MODEL_DIR, 'textures'), { recursive: true });
  const files = (await (await fetch('https://api.polyhaven.com/files/chess_set')).json()) as {
    gltf: Record<string, { gltf: { url: string; include: Record<string, { url: string }> } }>;
  };
  const g = files.gltf['1k'].gltf;
  writeFileSync(join(MODEL_DIR, GLTF), Buffer.from(await (await fetch(g.url)).arrayBuffer()));
  for (const [path, { url }] of Object.entries(g.include)) {
    writeFileSync(join(MODEL_DIR, path), Buffer.from(await (await fetch(url)).arrayBuffer()));
  }
}

const squareXZ = (s: string): [number, number] => [H1.x + (104 - s.charCodeAt(0)) * PITCH, H1.z + (Number(s[1]) - 1) * PITCH];

// ---- the page (runs in Chromium) ------------------------------------------------
const PAGE = String.raw`<!doctype html><html><head>
<script type="importmap">{ "imports": { "three": "/three/build/three.module.js", "three/addons/": "/three/examples/jsm/" } }</script>
</head><body style="margin:0;background:#000">
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

let renderer, scene, camera, composer, bloomComposer, templates = {}, dynamic = [], glowLight;
const BLOOM = 1; // layer of the things that glow
const DARK = new THREE.MeshBasicMaterial({ color: 0x000000 });

window.init = async ({ width, height, H1, PITCH, BOARD_Y }) => {
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(width, height);
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);
  scene = new THREE.Scene(); scene.background = new THREE.Color(0x000000);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  camera = new THREE.PerspectiveCamera(32, width / height, 0.01, 10);

  const key = new THREE.DirectionalLight(0xfff1e0, 2.6);
  key.position.set(-0.35, 0.9, -0.3); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 6; key.shadow.bias = -0.0004;
  Object.assign(key.shadow.camera, { left: -0.32, right: 0.32, top: 0.32, bottom: -0.32, near: 0.1, far: 3 });
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xbfd8ff, 1.2); rim.position.set(0.5, 0.4, 0.6); scene.add(rim);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x222222, 0.5));
  glowLight = new THREE.PointLight(0x20d8b0, 0, 0.35, 1.5); scene.add(glowLight);

  // our board: 64 squares on a dark frame, top at BOARD_Y
  const squares = document.createElement('canvas'); squares.width = squares.height = 1024;
  window.boardCanvas = squares;
  const boardTex = new THREE.CanvasTexture(squares); boardTex.colorSpace = THREE.SRGBColorSpace; boardTex.anisotropy = 8;
  window.boardTex = boardTex;
  const size = PITCH * 8;
  const top = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.32, metalness: 0 }));
  top.rotation.x = -Math.PI / 2; top.position.set(H1.x + 3.5 * PITCH, BOARD_Y, H1.z + 3.5 * PITCH); top.receiveShadow = true;
  scene.add(top);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(size + 0.03, 0.03, size + 0.03), new THREE.MeshStandardMaterial({ color: 0x2b2010, roughness: 0.45 }));
  frame.position.set(top.position.x, BOARD_Y - 0.0151, top.position.z); frame.receiveShadow = true;
  scene.add(frame);

  const gltf = await new GLTFLoader().loadAsync('/model/chess_set_1k.gltf');
  gltf.scene.traverse((o) => {
    const m = /^piece_(\w+)_(white|black)/.exec(o.name || '');
    if (!m || !(o.isMesh || o.isGroup)) return; // the bishops have two materials, so they load as groups
    const kind = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' }[m[1]] + m[2][0];
    if (!templates[kind]) templates[kind] = o;
  });

  // selective bloom (three's unreal_bloom_selective example): bloom a render where
  // everything but the BLOOM layer is black, then add it over the normal render
  bloomComposer = new EffectComposer(renderer);
  bloomComposer.renderToScreen = false;
  bloomComposer.addPass(new RenderPass(scene, camera));
  bloomComposer.addPass(new UnrealBloomPass(new THREE.Vector2(width, height), 1.25, 0.5, 0));
  const mix = new ShaderPass(new THREE.ShaderMaterial({
    uniforms: { baseTexture: { value: null }, bloomTexture: { value: bloomComposer.renderTarget2.texture } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D baseTexture; uniform sampler2D bloomTexture; varying vec2 vUv; void main(){ gl_FragColor = texture2D(baseTexture, vUv) + vec4(1.0) * texture2D(bloomTexture, vUv); }',
  }), 'baseTexture');
  mix.needsSwap = true;
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(mix);
  composer.addPass(new OutputPass());
};

window.setScene = (s) => {
  for (const o of dynamic) scene.remove(o);
  dynamic = [];
  // board squares
  const c = window.boardCanvas.getContext('2d'), u = 128;
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) {
    c.fillStyle = (f + r) % 2 === 0 ? s.light : s.dark; // canvas x 0 is the h-file: h1 is light
    c.fillRect(f * u, r * u, u, u); // the plane lies with the canvas's top edge at -z, which is rank 1
  }
  window.boardTex.needsUpdate = true;
  const glowColor = new THREE.Color(s.glowColor);
  for (const p of s.pieces) {
    const t = templates[p.kind]; if (!t) continue;
    const mesh = t.clone();
    if (p.glow) {
      const bloomMaterial = new THREE.MeshBasicMaterial({ color: glowColor.clone().multiplyScalar(1.4) });
      mesh.userData.bloomMaterial = bloomMaterial;
      mesh.traverse((o) => {
        if (!o.isMesh) return;
        o.material = o.material.clone();
        o.material.emissive = glowColor.clone();
        o.material.emissiveIntensity = 0.35;
        o.userData.bloomMaterial = bloomMaterial;
        o.layers.enable(BLOOM);
      });
      window.glowMesh = mesh;
      glowLight.position.set(p.x, s.boardY + 0.06, p.z);
    }
    mesh.position.set(p.x, s.boardY, p.z);
    mesh.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    scene.add(mesh); dynamic.push(mesh);
  }
  if (!s.pieces.some((p) => p.glow)) window.glowMesh = null;
  const ringMat = new THREE.MeshBasicMaterial({ color: glowColor.clone().multiplyScalar(1.6), toneMapped: false });
  for (const [x, z] of s.rings) {
    const h = s.pitch * 0.9, t = 0.0035;
    for (const [dx, dz, w, d] of [[0, -h / 2, h + t, t], [0, h / 2, h + t, t], [-h / 2, 0, t, h], [h / 2, 0, t, h]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.001, d), ringMat);
      bar.position.set(x + dx, s.boardY + 0.0006, z + dz);
      bar.layers.enable(BLOOM);
      scene.add(bar); dynamic.push(bar);
    }
  }
  glowLight.color = glowColor; glowLight.intensity = s.pieces.some((p) => p.glow) ? 0.004 : 0; // physical units: candela at a few cm
  window.shot = s;
};

window.renderFrame = (k) => {
  const s = window.shot;
  const ease = 1 - Math.pow(1 - k, 2.2);
  const az = (s.azimuth + s.orbit * ease) * Math.PI / 180;
  const dist = 0.5 - 0.1 * ease, elev = (38 - 12 * ease) * Math.PI / 180;
  const target = new THREE.Vector3(s.focus[0], s.boardY + 0.028, s.focus[1]);
  camera.position.set(target.x + Math.sin(az) * Math.cos(elev) * dist, target.y + Math.sin(elev) * dist, target.z + Math.cos(az) * Math.cos(elev) * dist);
  camera.lookAt(target);
  if (window.glowMesh) window.glowMesh.userData.bloomMaterial.color.copy(new THREE.Color(s.glowColor)).multiplyScalar(0.75 + 0.3 * Math.sin(k * Math.PI * 4));
  // bloom pass: non-glowing meshes black, glowing ones flat colour
  const saved = new Map();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    saved.set(o, o.material);
    o.material = o.layers.test(bloomLayer) ? (o.userData.bloomMaterial ?? o.material) : DARK;
  });
  const bg = scene.background; scene.background = null;
  bloomComposer.render();
  for (const [o, m] of saved) o.material = m;
  scene.background = bg;
  composer.render();
  let anchor = null;
  if (window.glowMesh) {
    const box = new THREE.Box3().setFromObject(window.glowMesh);
    const W = renderer.domElement.width, H = renderer.domElement.height;
    const toScreen = (v) => { const p = v.clone().project(camera); return [(p.x * 0.5 + 0.5) * W, (1 - (p.y * 0.5 + 0.5)) * H]; };
    const topP = toScreen(new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2));
    const baseP = toScreen(new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2));
    anchor = { x: topP[0], y: topP[1], size: Math.abs(baseP[1] - topP[1]) };
  }
  return { jpeg: renderer.domElement.toDataURL('image/jpeg', 0.93), anchor };
};
const bloomLayer = new THREE.Layers(); bloomLayer.set(BLOOM);
window.ready = true;
</script></body></html>`;

let browser: Browser | null = null;
let page: Page | null = null;
let pageSize = '';

const TYPES: Record<string, string> = { '.js': 'text/javascript', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.jpg': 'image/jpeg', '.png': 'image/png' };

function serve(root: string, rel: string): { body: Buffer; contentType: string } | null {
  const path = normalize(join(root, rel));
  if (!path.startsWith(root) || !existsSync(path)) return null;
  return { body: readFileSync(path), contentType: TYPES[extname(path)] ?? 'application/octet-stream' };
}

async function getPage(width: number, height: number): Promise<Page> {
  if (page && pageSize === `${width}x${height}`) return page;
  await closeScene();
  if (!existsSync(join(MODEL_DIR, GLTF))) await fetchModel();
  browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  page = await browser.newPage({ viewport: { width: 64, height: 64 } });
  page.on('pageerror', (e) => console.error(`scene3d: ${e.message}`));
  await page.route(`${ORIGIN}/**`, (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    const file =
      path === '/' ? { body: Buffer.from(PAGE), contentType: 'text/html' }
      : path.startsWith('/three/') ? serve(THREE_DIR, path.slice('/three/'.length))
      : path.startsWith('/model/') ? serve(MODEL_DIR, path.slice('/model/'.length))
      : null;
    return file ? route.fulfill({ status: 200, body: file.body, contentType: file.contentType }) : route.fulfill({ status: 404, body: '' });
  });
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
  await page.evaluate((d) => (window as unknown as { init: (d: unknown) => Promise<void> }).init(d), { width, height, H1, PITCH, BOARD_Y });
  pageSize = `${width}x${height}`;
  return page;
}

export async function closeScene(): Promise<void> {
  await browser?.close();
  browser = null;
  page = null;
  pageSize = '';
}

export async function renderCutaway(spec: CutawaySpec): Promise<CutawayFrame[]> {
  const p = await getPage(spec.width, spec.height);
  const board = new Chess(spec.fen).board();
  const pieces: { kind: string; x: number; z: number; glow: boolean }[] = [];
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const pc = board[r][f];
    if (!pc) continue;
    const sq = `${'abcdefgh'[f]}${8 - r}`;
    const [x, z] = squareXZ(sq);
    pieces.push({ kind: `${pc.type}${pc.color}`, x, z, glow: sq === spec.glow });
  }
  const [fx, fz] = squareXZ(spec.focus);
  const orbit = spec.orbit ?? 26;
  // from behind the player's own pieces (white sits at -z), a little off-axis
  const behind = spec.orientation === 'white' ? 180 : 0;
  await p.evaluate((s) => (window as unknown as { setScene: (s: unknown) => void }).setScene(s), {
    pieces,
    focus: [fx, fz],
    azimuth: behind - orbit / 2 - 34,
    orbit,
    pitch: PITCH,
    boardY: BOARD_Y,
    light: spec.light,
    dark: spec.dark,
    glowColor: spec.glowColor ?? '#1FC7A8',
    rings: (spec.rings ?? []).map(squareXZ),
  });
  const out: CutawayFrame[] = [];
  for (let i = 0; i < spec.frames; i++) {
    const r = await p.evaluate(
      (k) => (window as unknown as { renderFrame: (k: number) => { jpeg: string; anchor: CutawayFrame['anchor'] } }).renderFrame(k),
      spec.frames > 1 ? i / (spec.frames - 1) : 0,
    );
    out.push({ jpeg: Buffer.from(r.jpeg.split(',')[1], 'base64'), anchor: r.anchor });
  }
  return out;
}

if (import.meta.main) {
  if (process.argv.includes('--fetch')) {
    await fetchModel();
    console.log(`model in ${MODEL_DIR}`);
  } else {
    // smoke test: the Stafford queen sac (6...Nxe4!), three frames into the given folder
    const t0 = Date.now();
    const frames = await renderCutaway({
      fen: (() => { const c = new Chess(); for (const m of 'e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6 d3 Bc5 Bg5 Nxe4'.split(' ')) c.move(m); return c.fen(); })(),
      orientation: 'black', focus: 'e4', glow: 'e4', rings: ['d8'], light: '#FBF3E1', dark: '#D6AE4A', frames: 3, width: 1080, height: 1920,
    });
    const dir = process.argv[2] ?? '.';
    frames.forEach((f, i) => writeFileSync(join(dir, `cutaway-${i}.jpg`), f.jpeg));
    console.log(frames.map((f) => f.anchor), `${Date.now() - t0}ms`);
    await closeScene();
  }
}
