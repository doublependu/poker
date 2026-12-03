// The living room round the table, built in idle chunks once the table is playable, so it never holds up the first deal. Everything is
// boxes, lathes and extrusions with textures drawn in code: a plank floor and a rug, panelled walls, a window onto a night city, a
// fireplace (shader flames on High), a sofa, a bookshelf of instanced books, a floor lamp, a plant and a framed maize.live poster.
// On Low ('basic') only the floor, rug, walls and window are built, with no extra lights.

import {
  Group, Mesh, BoxGeometry, PlaneGeometry, CylinderGeometry, SphereGeometry, LatheGeometry, MeshStandardMaterial, MeshBasicMaterial,
  CanvasTexture, SRGBColorSpace, RepeatWrapping, Vector2, PointLight, InstancedMesh, Object3D, Color, ShaderMaterial, AdditiveBlending,
  DoubleSide, ConeGeometry, Shape, ExtrudeGeometry
} from 'three';
import { woodTexture } from '../table/table-mesh.js';
import { drawLogo, FONT } from '../cards/faces.js';
import { FELT_Y } from '../table/layout.js';

export const ROOM = { halfX: 3.2, back: -2.7, front: 3.2, height: 2.7 };

const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 300 }) : setTimeout(r, 16)));

function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function plankTexture() {
  const t = canvas(512, 512, (ctx, w, h) => {
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      let x = -rand() * 300;
      while (x < w) {
        const len = 180 + rand() * 220;
        const shade = 0.82 + rand() * 0.3;
        ctx.fillStyle = `rgb(${Math.round(112 * shade)}, ${Math.round(72 * shade)}, ${Math.round(42 * shade)})`;
        ctx.fillRect(x, (r * h) / rows, len, h / rows);
        ctx.globalAlpha = 0.18;
        for (let k = 0; k < 6; k++) {
          ctx.strokeStyle = rand() < 0.5 ? '#3a2412' : '#a7774a';
          ctx.lineWidth = 0.6 + rand();
          const y = (r * h) / rows + rand() * (h / rows);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.bezierCurveTo(x + len * 0.3, y + (rand() - 0.5) * 6, x + len * 0.6, y + (rand() - 0.5) * 6, x + len, y);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#24150a';
        ctx.fillRect(x, (r * h) / rows, 2, h / rows);
        x += len;
      }
      ctx.fillStyle = '#20130a';
      ctx.fillRect(0, (r * h) / rows, w, 2);
    }
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(4, 4);
  return t;
}

function rugTexture() {
  return canvas(512, 384, (ctx, w, h) => {
    ctx.fillStyle = '#5b1d22';
    ctx.fillRect(0, 0, w, h);
    const band = (inset, color, width) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
    };
    band(14, '#d8a640', 10);
    band(30, '#1f3b2a', 8);
    band(44, '#d8a640', 3);
    // A field of small diamonds
    ctx.fillStyle = 'rgba(216, 166, 64, .22)';
    for (let y = 70; y < h - 60; y += 28) {
      for (let x = 70 + ((y / 28) % 2) * 14; x < w - 60; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 6, y);
        ctx.fill();
      }
    }
    // Wool: noise
    const img = ctx.getImageData(0, 0, w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rand() - 0.5) * 22;
      img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
  });
}

function wallpaperTexture() {
  const t = canvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#21352f';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#263d36';
    for (let x = 0; x < w; x += 32) ctx.fillRect(x, 0, 14, h);
    ctx.strokeStyle = 'rgba(216, 166, 64, .12)';
    ctx.lineWidth = 1;
    for (let x = 7; x < w; x += 32) {
      for (let y = 0; y < h; y += 32) {
        ctx.beginPath();
        ctx.arc(x, y + 16, 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(8, 3);
  return t;
}

function nightTexture() {
  return canvas(512, 384, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#060b1c');
    g.addColorStop(0.65, '#16244a');
    g.addColorStop(1, '#3b2c4a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = `rgba(255, 255, 255, ${0.3 + rand() * 0.6})`;
      ctx.fillRect(rand() * w, rand() * h * 0.6, rand() < 0.1 ? 2 : 1, rand() < 0.1 ? 2 : 1);
    }
    // The moon
    ctx.fillStyle = '#fff6d8';
    ctx.shadowColor = '#fff6d8';
    ctx.shadowBlur = 30;
    ctx.beginPath();
    ctx.arc(w * 0.78, h * 0.2, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    // Distant city: dark blocks with lit windows
    let x = 0;
    while (x < w) {
      const bw = 18 + rand() * 40, bh = 40 + rand() * 130;
      ctx.fillStyle = '#0a0f1c';
      ctx.fillRect(x, h - bh, bw, bh);
      for (let wy = h - bh + 6; wy < h - 4; wy += 9) {
        for (let wx = x + 4; wx < x + bw - 4; wx += 7) {
          if (rand() < 0.32) {
            ctx.fillStyle = rand() < 0.8 ? '#ffd27a' : '#9fd3ff';
            ctx.fillRect(wx, wy, 3, 4);
          }
        }
      }
      x += bw + rand() * 6;
    }
  });
}

function posterTexture() {
  return canvas(384, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#0c2a15');
    g.addColorStop(1, '#06190b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 6;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    drawLogo(ctx, w / 2, h * 0.38, w * 0.46, { plate: false });
    ctx.fillStyle = '#f3efe2';
    ctx.textAlign = 'center';
    ctx.font = `700 ${w * 0.12}px ${FONT}`;
    ctx.fillText('Maize.Live', w / 2, h * 0.72);
    ctx.fillStyle = '#ffd23f';
    ctx.font = `700 ${w * 0.06}px ${FONT}`;
    ctx.fillText('GAMES BY MAN & BOT', w / 2, h * 0.82);
  });
}

function bookSpineTexture() {
  return canvas(64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.fillRect(0, h * 0.12, w, h * 0.05);
    ctx.fillRect(0, h * 0.83, w, h * 0.05);
    ctx.fillStyle = 'rgba(255, 220, 120, .55)';
    ctx.fillRect(w * 0.2, h * 0.4, w * 0.6, h * 0.12);
  });
}

// --- flames: a few layered, scrolling noise sheets, drawn additively ---
const FLAME_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FLAME_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uSeed;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
void main() {
  vec2 uv = vUv;
  float n = noise(vec2(uv.x * 4.0 + uSeed, uv.y * 3.0 - uTime * 2.2)) * 0.6 + noise(vec2(uv.x * 9.0 - uSeed, uv.y * 7.0 - uTime * 3.4)) * 0.4;
  float shape = 1.0 - abs(uv.x - 0.5) * 2.0;
  shape = pow(max(shape, 0.0), 1.4);
  float body = shape * (1.0 - uv.y) * 1.6 - n * 0.75 * uv.y - uv.y * 0.35;
  float a = smoothstep(0.05, 0.5, body);
  vec3 col = mix(vec3(1.0, 0.25, 0.03), vec3(1.0, 0.82, 0.35), smoothstep(0.35, 0.95, body));
  gl_FragColor = vec4(col * a, a);
}`;

/** Builds the room in chunks; resolves with { group, update } */
export async function buildRoom(stage, quality) {
  const full = quality.room === 'full';
  const group = new Group();
  group.name = 'room';
  stage.scene.add(group);
  const shadows = quality.shadows > 0;
  const add = (mesh, { cast = false, receive = true } = {}) => {
    mesh.castShadow = cast && shadows;
    mesh.receiveShadow = receive && shadows;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    return mesh;
  };
  const done = () => { stage.shadowsDirty = true; stage.request(1); };
  const { halfX, back, front, height } = ROOM;
  const width = halfX * 2, depth = front - back;

  // Floor and rug
  const floor = new Mesh(new PlaneGeometry(width, depth), new MeshStandardMaterial({ map: plankTexture(), roughness: 0.62, metalness: 0 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, (front + back) / 2);
  add(floor);
  const rugShape = new Shape();
  const rw = 1.75, rd = 1.35, rr = 0.12;
  rugShape.moveTo(-rw + rr, -rd);
  rugShape.lineTo(rw - rr, -rd); rugShape.quadraticCurveTo(rw, -rd, rw, -rd + rr);
  rugShape.lineTo(rw, rd - rr); rugShape.quadraticCurveTo(rw, rd, rw - rr, rd);
  rugShape.lineTo(-rw + rr, rd); rugShape.quadraticCurveTo(-rw, rd, -rw, rd - rr);
  rugShape.lineTo(-rw, -rd + rr); rugShape.quadraticCurveTo(-rw, -rd, -rw + rr, -rd);
  const rugGeo = new ExtrudeGeometry(rugShape, { depth: 0.012, bevelEnabled: false, curveSegments: 4 });
  rugGeo.rotateX(-Math.PI / 2);
  const ruv = rugGeo.attributes.uv, rpos = rugGeo.attributes.position;
  for (let i = 0; i < ruv.count; i++) ruv.setXY(i, (rpos.getX(i) + rw) / (2 * rw), (rpos.getZ(i) + rd) / (2 * rd));
  add(new Mesh(rugGeo, new MeshStandardMaterial({ map: rugTexture(), roughness: 1 })));
  done();
  await idle();

  // Walls: wallpaper above, wooden panels below a chair rail, a skirting board
  const paper = new MeshStandardMaterial({ map: wallpaperTexture(), roughness: 0.9 });
  const panelWood = woodTexture(256, { base: '#3b2516', light: '#56351f', dark: '#26170c' });
  panelWood.repeat.set(4, 1);
  const panel = new MeshStandardMaterial({ map: panelWood, roughness: 0.55, color: '#c9a483' });
  const wall = (len, x, z, ry) => {
    const w = new Mesh(new PlaneGeometry(len, height), paper);
    w.position.set(x, height / 2, z);
    w.rotation.y = ry;
    add(w);
    const p = new Mesh(new BoxGeometry(len, 0.92, 0.03), panel);
    p.position.set(x, 0.46, z);
    p.rotation.y = ry;
    p.translateZ(0.015);
    add(p);
    const rail = new Mesh(new BoxGeometry(len, 0.05, 0.05), panel);
    rail.position.set(x, 0.94, z);
    rail.rotation.y = ry;
    rail.translateZ(0.03);
    add(rail);
  };
  wall(width, 0, back, 0);
  wall(depth, -halfX, (front + back) / 2, Math.PI / 2);
  wall(depth, halfX, (front + back) / 2, -Math.PI / 2);
  wall(width, 0, front, Math.PI);
  done();
  await idle();

  // The window on the left wall, onto the night
  const winZ = -0.6, winY = 1.45, winW = 1.5, winH = 1.15;
  const night = new Mesh(new PlaneGeometry(winW, winH), new MeshBasicMaterial({ map: nightTexture(), toneMapped: false }));
  night.position.set(-halfX + 0.02, winY, winZ);
  night.rotation.y = Math.PI / 2;
  add(night, { receive: false });
  const frameMat = new MeshStandardMaterial({ color: '#e8e0cf', roughness: 0.5 });
  // [length along the wall, height, y, z]
  for (const [w, h, y, z] of [[0.08, winH + 0.08, winY, winZ - winW / 2], [0.08, winH + 0.08, winY, winZ + winW / 2], [winW + 0.08, 0.08, winY + winH / 2, winZ], [winW + 0.2, 0.1, winY - winH / 2, winZ], [0.04, winH, winY, winZ], [winW, 0.04, winY, winZ]]) {
    const f = new Mesh(new BoxGeometry(0.08, h, w), frameMat);
    f.position.set(-halfX + 0.04, y, z);
    add(f);
  }
  if (full) {
    // Curtains: wavy extrusions either side
    const curtainMat = new MeshStandardMaterial({ color: '#6e2730', roughness: 0.85, side: DoubleSide });
    for (const side of [-1, 1]) {
      const geo = new PlaneGeometry(0.5, 2.3, 24, 1);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 38) * 0.035);
      geo.computeVertexNormals();
      const c = new Mesh(geo, curtainMat);
      c.position.set(-halfX + 0.09, 1.3, winZ + side * (winW / 2 + 0.22));
      c.rotation.y = Math.PI / 2;
      add(c);
    }
  }
  done();
  await idle();

  const update = [];
  if (full) {
    // The fireplace on the back wall: a stone surround, a mantel, a dark firebox, logs and flames
    const stone = new MeshStandardMaterial({ color: '#8b8277', roughness: 0.9 });
    const dark = new MeshStandardMaterial({ color: '#120c08', roughness: 1 });
    const fx = -1.25, fz = back + 0.2;
    for (const [w, h, x, y] of [[0.28, 1.05, -0.6, 0.525], [0.28, 1.05, 0.6, 0.525], [1.48, 0.3, 0, 0.9]]) {
      const b = new Mesh(new BoxGeometry(w, h, 0.4), stone);
      b.position.set(fx + x, y, fz);
      add(b);
    }
    const mantel = new Mesh(new BoxGeometry(1.7, 0.07, 0.48), panel);
    mantel.position.set(fx, 1.085, fz + 0.02);
    add(mantel, { cast: true });
    // The firebox: a dark recess behind the opening
    const box = new Mesh(new BoxGeometry(0.92, 0.75, 0.1), dark);
    box.position.set(fx, 0.375, fz - 0.15);
    add(box);
    const hearth = new Mesh(new BoxGeometry(1.8, 0.05, 0.7), stone);
    hearth.position.set(fx, 0.025, fz + 0.15);
    add(hearth);
    const logMat = new MeshStandardMaterial({ color: '#4a2e1a', roughness: 1, emissive: '#ff5a10', emissiveIntensity: 0.15 });
    for (const [x, ry] of [[-0.12, 0.3], [0.12, -0.35], [0, 0]]) {
      const log = new Mesh(new CylinderGeometry(0.045, 0.05, 0.5, 8), logMat);
      log.rotation.set(0, ry, Math.PI / 2);
      log.position.set(fx + x * 0.5, 0.1 + (x === 0 ? 0.07 : 0), fz - 0.02 + x * 0.1);
      add(log);
    }
    // Flames: shader sheets on High; a still glow elsewhere
    const flameMat = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uSeed: { value: 0 } }, vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT,
      transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide
    });
    const flames = [];
    for (let k = 0; k < 3; k++) {
      const m = flameMat.clone();
      m.uniforms.uSeed.value = k * 3.7;
      m.uniforms.uTime.value = k * 1.3;
      const f = new Mesh(new PlaneGeometry(0.62 - k * 0.1, 0.48 - k * 0.06), m);
      f.position.set(fx + (k - 1) * 0.08, 0.36 - k * 0.02, fz - 0.06 + k * 0.03);
      f.renderOrder = 2;
      f.matrixAutoUpdate = false;
      f.updateMatrix();
      group.add(f);
      flames.push(m);
    }
    const fireLight = new PointLight('#ff8a3a', 1.6, 4.5, 1.6);
    fireLight.position.set(fx, 0.45, fz + 0.45);
    group.add(fireLight);
    if (quality.fire) {
      // The flames move only while the fire is on screen, at a gentle 15 frames a second when nothing else is moving
      update.push((dt, t) => {
        for (const m of flames) m.uniforms.uTime.value += dt;
        fireLight.intensity = 1.5 + Math.sin(t * 7.3) * 0.12 + Math.sin(t * 13.1) * 0.08;
      });
      setInterval(() => { if (!document.hidden && stage.fireVisible?.()) stage.request(1); }, 66);
    }
    // The poster above the mantel
    const poster = new Mesh(new PlaneGeometry(0.6, 0.8), new MeshStandardMaterial({ map: posterTexture(), roughness: 0.6 }));
    poster.position.set(fx, 1.65, back + 0.03);
    add(poster);
    const frame = new Mesh(new BoxGeometry(0.68, 0.88, 0.03), new MeshStandardMaterial({ color: '#1a120b', roughness: 0.4 }));
    frame.position.set(fx, 1.65, back + 0.012);
    add(frame);
    done();
    await idle();

    // The sofa against the right wall, and a floor lamp beside it
    const fabric = new MeshStandardMaterial({ color: '#30485a', roughness: 0.95 });
    const sx = halfX - 0.5, sz = 0.3;
    for (const [w, h, d, x, y, z] of [
      [0.9, 0.42, 2.1, 0, 0.21, 0], [0.22, 0.8, 2.1, 0.34, 0.4, 0], [0.9, 0.62, 0.2, 0, 0.31, -1.05], [0.9, 0.62, 0.2, 0, 0.31, 1.05]
    ]) {
      const b = new Mesh(new BoxGeometry(w, h, d), fabric);
      b.position.set(sx + x, y, sz + z);
      add(b, { cast: true });
    }
    const cushion = new Mesh(new BoxGeometry(0.62, 0.12, 0.96), new MeshStandardMaterial({ color: '#3b5a70', roughness: 0.95 }));
    for (const dz of [-0.49, 0.49]) {
      const c = cushion.clone();
      c.position.set(sx - 0.06, 0.48, sz + dz);
      add(c);
    }
    const brass = new MeshStandardMaterial({ color: '#b08a3e', roughness: 0.35, metalness: 0.8 });
    const lx = halfX - 0.35, lz = -1.15;
    const pole = new Mesh(new CylinderGeometry(0.015, 0.015, 1.5, 8), brass);
    pole.position.set(lx, 0.75, lz);
    add(pole);
    const base = new Mesh(new CylinderGeometry(0.16, 0.18, 0.03, 20), brass);
    base.position.set(lx, 0.015, lz);
    add(base);
    const shade = new Mesh(new CylinderGeometry(0.16, 0.24, 0.28, 24, 1, true), new MeshStandardMaterial({ color: '#f2dfb5', emissive: '#ffcf8a', emissiveIntensity: 0.9, side: DoubleSide, roughness: 0.8 }));
    shade.position.set(lx, 1.55, lz);
    add(shade);
    const lampLight = new PointLight('#ffc77a', 0.9, 3.5, 1.8);
    lampLight.position.set(lx, 1.5, lz);
    group.add(lampLight);
    done();
    await idle();

    // The bookshelf on the left wall behind you, with instanced books
    const shelfMat = new MeshStandardMaterial({ map: panelWood, roughness: 0.55, color: '#a07a58' });
    const bx = -halfX + 0.2, bz = 1.4, bw = 1.2, bh = 2.0;
    const parts = [[0.36, bh, 0.03, 0, bh / 2, -bw / 2], [0.36, bh, 0.03, 0, bh / 2, bw / 2], [0.36, 0.03, bw, 0, bh, 0], [0.02, bh, bw, -0.17, bh / 2, 0]];
    for (let s = 0; s < 5; s++) parts.push([0.36, 0.025, bw, 0, 0.05 + s * 0.42, 0]);
    for (const [w, h, d, x, y, z] of parts) {
      const b = new Mesh(new BoxGeometry(w, h, d), shelfMat);
      b.position.set(bx + x, y, bz + z);
      add(b);
    }
    const books = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ map: bookSpineTexture(), roughness: 0.7 }), 120);
    const dummy = new Object3D();
    const colors = ['#7a2a2a', '#2a4a7a', '#2f6a3f', '#c9a14a', '#5a3a6a', '#d8d0c0', '#3a3a3a', '#8a5a2a'];
    let n = 0;
    for (let s = 0; s < 4; s++) {
      let z = bz - bw / 2 + 0.03;
      while (z < bz + bw / 2 - 0.05 && n < 120) {
        const t = 0.025 + rand() * 0.03, h = 0.24 + rand() * 0.12;
        if (rand() < 0.08) { z += 0.06; continue; }
        dummy.position.set(bx + 0.02, 0.0625 + s * 0.42 + h / 2, z + t / 2);
        dummy.rotation.set(rand() < 0.06 ? 0.2 : 0, 0, 0);
        dummy.scale.set(0.22 + rand() * 0.06, h, t);
        dummy.updateMatrix();
        books.setMatrixAt(n, dummy.matrix);
        books.setColorAt(n, new Color(colors[Math.floor(rand() * colors.length)]));
        n++;
        z += t + 0.002;
      }
    }
    books.count = n;
    books.receiveShadow = shadows;
    group.add(books);
    done();
    await idle();

    // A plant in the corner
    const pot = new Mesh(new LatheGeometry([new Vector2(0.12, 0), new Vector2(0.16, 0.05), new Vector2(0.2, 0.38), new Vector2(0.21, 0.4)], 20), new MeshStandardMaterial({ color: '#b5643c', roughness: 0.8 }));
    const px = halfX - 0.45, pz = back + 0.45;
    pot.position.set(px, 0, pz);
    add(pot);
    const leafMat = new MeshStandardMaterial({ color: '#2f6b35', roughness: 0.7, side: DoubleSide });
    const leafGeo = new SphereGeometry(0.1, 8, 6);
    leafGeo.scale(1, 0.25, 2.2);
    for (let k = 0; k < 14; k++) {
      const leaf = new Mesh(leafGeo, leafMat);
      const a = (k / 14) * Math.PI * 2 + rand();
      const r = 0.12 + rand() * 0.15;
      leaf.position.set(px + Math.cos(a) * r, 0.55 + rand() * 0.5, pz + Math.sin(a) * r);
      leaf.rotation.set(0.6 + rand() * 0.5, -a + Math.PI / 2, 0);
      add(leaf);
    }
    // The pendant over the table: the key light's lamp
    const pendant = new Mesh(new ConeGeometry(0.26, 0.2, 28, 1, true), new MeshStandardMaterial({ color: '#1d3a26', roughness: 0.4, metalness: 0.3, side: DoubleSide, emissive: '#ffb36b', emissiveIntensity: 0.05 }));
    pendant.position.set(0, FELT_Y + 1.45, 0.05);
    add(pendant, { receive: false });
    const cord = new Mesh(new CylinderGeometry(0.006, 0.006, height - FELT_Y - 1.5, 6), brass);
    cord.position.set(0, (height + FELT_Y + 1.5) / 2, 0.05);
    add(cord, { receive: false });
    done();
  }

  if (update.length) stage.beforeFrame.add((dt, t) => { for (const fn of update) fn(dt, t); });
  // Whether the fireplace is in view: its centre, projected
  stage.fireVisible = () => full && quality.fire && stage.camera.position.z > back && fireInView(stage);
  done();
  return { group };
}

const tmp = { x: -1.25, y: 0.4, z: ROOM.back + 0.3 };
function fireInView(stage) {
  const cam = stage.camera;
  const e = cam.matrixWorldInverse.elements, p = cam.projectionMatrix.elements;
  const x = tmp.x, y = tmp.y, z = tmp.z;
  const vx = e[0] * x + e[4] * y + e[8] * z + e[12];
  const vy = e[1] * x + e[5] * y + e[9] * z + e[13];
  const vz = e[2] * x + e[6] * y + e[10] * z + e[14];
  if (vz > 0) return false;
  const nx = (p[0] * vx) / -vz, ny = (p[5] * vy) / -vz;
  return Math.abs(nx) < 1.1 && Math.abs(ny) < 1.1;
}
