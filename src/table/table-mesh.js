// The table, built first and in the most detail: an oval for six, green felt with a fibre texture, a betting line and a faint
// Maize.Live mark in the middle, a wooden racetrack, a padded leather rail and a dark wooden apron on a pedestal. Textures are drawn in
// code.

import {
  Group, Shape, ShapeGeometry, ExtrudeGeometry, Mesh, MeshStandardMaterial, CanvasTexture, SRGBColorSpace, RepeatWrapping,
  CatmullRomCurve3, TubeGeometry, Vector3, CylinderGeometry, LinearMipmapLinearFilter
} from 'three';
import { edge, FELT, FELT_Y } from './layout.js';
import { drawLogo, FONT } from '../cards/faces.js';

function outline(offset, n = 160) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const e = edge(i / n);
    pts.push([e.x - e.nx * offset, e.z - e.nz * offset]);
  }
  return pts;
}

// A Shape in the x/-z plane: shapes are drawn in x/y, then laid flat with a rotation of -90° about x (y → -z)
function shapeFrom(pts) {
  const s = new Shape();
  pts.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)));
  s.closePath();
  return s;
}

export function feltTexture(size) {
  const w = size, h = Math.round(size * (FELT.b / FELT.a));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(w / 2, h / 2, h * 0.1, w / 2, h / 2, w * 0.6);
  g.addColorStop(0, '#2f7a45');
  g.addColorStop(1, '#1d5530');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Fibres: short random strokes, light and dark
  const img = ctx.getImageData(0, 0, w, h);
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 18;
    img.data[i] += n; img.data[i + 1] += n * 1.2; img.data[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
  ctx.globalAlpha = 0.05;
  for (let i = 0; i < w * 3; i++) {
    const x = rand() * w, y = rand() * h, a = rand() * Math.PI;
    ctx.strokeStyle = rand() < 0.5 ? '#000' : '#9fe0a8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 3, y + Math.sin(a) * 3);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // The betting line, an oval in from the edge
  const toPx = (x, z) => [((x + FELT.a) / (2 * FELT.a)) * w, ((z + FELT.b) / (2 * FELT.b)) * h];
  ctx.beginPath();
  for (let i = 0; i <= 160; i++) {
    const e = edge(i / 160);
    const [px, py] = toPx(e.x + e.nx * 0.26, e.z + e.nz * 0.26);
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.strokeStyle = 'rgba(255, 226, 140, .28)';
  ctx.lineWidth = Math.max(1, w * 0.0025);
  ctx.stroke();
  // The mark in the middle, faint
  ctx.globalAlpha = 0.13;
  const [mx, my] = toPx(0, -0.2);
  drawLogo(ctx, mx, my - h * 0.04, h * 0.13, { plate: false });
  ctx.fillStyle = '#ffe9a6';
  ctx.textAlign = 'center';
  ctx.font = `700 ${h * 0.05}px ${FONT}`;
  ctx.fillText('MAIZE.LIVE', mx, my + h * 0.08);
  ctx.globalAlpha = 1;
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  t.minFilter = LinearMipmapLinearFilter;
  return t;
}

export function woodTexture(size = 256, { base = '#5a3418', light = '#7a4a24', dark = '#3a200d' } = {}) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  let seed = 3;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const y = rand() * size;
    ctx.strokeStyle = rand() < 0.5 ? light : dark;
    ctx.globalAlpha = 0.25 + rand() * 0.35;
    ctx.lineWidth = 0.5 + rand() * 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= size; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.03 + i) * 3 + (rand() - 0.5) * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

export function buildTable(quality) {
  const group = new Group();
  group.name = 'table';
  // Felt
  const feltGeo = new ShapeGeometry(shapeFrom(outline(0)), 1);
  feltGeo.rotateX(-Math.PI / 2);
  const pos = feltGeo.attributes.position, uv = feltGeo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + FELT.a) / (2 * FELT.a), 1 - (pos.getZ(i) + FELT.b) / (2 * FELT.b));
  const felt = new Mesh(feltGeo, new MeshStandardMaterial({ map: feltTexture(quality.cardSize >= 256 ? 1024 : 512), roughness: 0.95, metalness: 0 }));
  felt.position.y = FELT_Y;
  felt.receiveShadow = true;
  felt.name = 'felt';
  group.add(felt);

  const wood = woodTexture(256);
  wood.repeat.set(6, 1);
  const woodMat = new MeshStandardMaterial({ map: wood, roughness: 0.38, metalness: 0, color: '#d9b08a' });
  // The racetrack: a wooden strip round the felt
  const track = shapeFrom(outline(0.04));
  track.holes.push(shapeFrom(outline(-0.0005).reverse()));
  const trackGeo = new ExtrudeGeometry(track, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1, curveSegments: 4 });
  trackGeo.rotateX(-Math.PI / 2);
  const trackMesh = new Mesh(trackGeo, woodMat);
  trackMesh.position.y = FELT_Y - 0.008;
  trackMesh.receiveShadow = true;
  group.add(trackMesh);

  // The padded rail: a tube round the table, squashed
  const railPts = outline(0.085, 96).map(([x, z]) => new Vector3(x, 0, z));
  const curve = new CatmullRomCurve3(railPts, true, 'centripetal');
  const railGeo = new TubeGeometry(curve, quality.room === 'full' ? 240 : 120, 0.052, quality.room === 'full' ? 14 : 8, true);
  const rail = new Mesh(railGeo, new MeshStandardMaterial({ color: '#2a1810', roughness: 0.48, metalness: 0.05 }));
  rail.scale.y = 0.62;
  rail.position.y = FELT_Y + 0.028;
  rail.castShadow = quality.shadows > 0;
  rail.receiveShadow = true;
  rail.name = 'rail';
  group.add(rail);

  // The apron under the rail, and the pedestal
  const apron = shapeFrom(outline(0.13, 96));
  const apronGeo = new ExtrudeGeometry(apron, { depth: 0.1, bevelEnabled: false, curveSegments: 4 });
  apronGeo.rotateX(-Math.PI / 2);
  const apronMat = new MeshStandardMaterial({ map: woodTexture(256, { base: '#3a2212', light: '#55331b', dark: '#24140a' }), roughness: 0.5, color: '#b08a6a' });
  const apronMesh = new Mesh(apronGeo, apronMat);
  apronMesh.position.y = FELT_Y - 0.11;
  group.add(apronMesh);
  for (const x of [-0.5, 0.5]) {
    const leg = new Mesh(new CylinderGeometry(0.07, 0.11, FELT_Y - 0.12, 16), apronMat);
    leg.position.set(x, (FELT_Y - 0.12) / 2, 0);
    leg.castShadow = quality.shadows > 0;
    group.add(leg);
    const foot = new Mesh(new CylinderGeometry(0.26, 0.28, 0.04, 24), apronMat);
    foot.position.set(x, 0.02, 0);
    foot.scale.z = 0.6;
    group.add(foot);
  }
  return group;
}
