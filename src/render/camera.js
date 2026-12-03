// The camera sits at your seat and looks down at the table. On every resize it moves back and up until the table, the rail and every
// other seat's name plate fit the screen both ways, leaving the bottom of the screen for your cards and the action bar. A portrait phone
// gets a steeper view from higher up; landscape gets the wide one.

import { Vector3, PerspectiveCamera, MathUtils } from 'three';
import { seatSpot, SPOTS, FELT_Y, TARGET, SEATS } from '../table/layout.js';

const probe = new PerspectiveCamera();
const v = new Vector3();

function fitPoints() {
  // What has to be seen: every seat's cards and chips, the far rail as a frame, your own bet, the board and the pot. The rail's ends may
  // crop on a narrow screen; the side seats' plates keep themselves on screen.
  const pts = [];
  for (let s = 1; s < SEATS; s++) {
    for (const spot of [SPOTS.hole(s), SPOTS.stack(s), SPOTS.bet(s)]) pts.push(new Vector3(spot.x, FELT_Y + 0.02, spot.z));
  }
  const far = seatSpot(3, -0.08);
  pts.push(new Vector3(far.x, FELT_Y + 0.05, far.z));
  const mine = SPOTS.bet(0);
  pts.push(new Vector3(mine.x, FELT_Y, mine.z + 0.03));
  return pts;
}
const POINTS = fitPoints();

/** The bands of the screen (NDC) the table must stay inside, for this shape of screen */
export function bands(stage) {
  const portrait = stage.aspect < 0.9;
  return { xMax: portrait ? 0.9 : 0.86, yMin: portrait ? -0.3 : -0.3, yMax: portrait ? 0.72 : 0.72 };
}

// The table screen sees every seat, its own included, from high over the table
const TOP_POINTS = (() => {
  const pts = [];
  for (let s = 0; s < SEATS; s++) {
    for (const spot of [SPOTS.hole(s), SPOTS.stack(s), seatSpot(s, -0.1)]) pts.push(new Vector3(spot.x, FELT_Y + 0.02, spot.z));
  }
  return pts;
})();

export function topPose(stage) {
  const portrait = stage.aspect < 0.9;
  return fitCamera(null, stage, { pitch: MathUtils.degToRad(portrait ? 80 : 66), fov: portrait ? 50 : 40, points: TOP_POINTS, band: { xMax: 0.92, yMin: -0.88, yMax: 0.8 } });
}

export function fitCamera(camera, stage, options = {}) {
  const aspect = stage.aspect;
  const a = MathUtils.clamp((1.25 - aspect) / (1.25 - 0.5), 0, 1);
  const pitch = options.pitch ?? MathUtils.degToRad(MathUtils.lerp(42, 62, a));
  const fov = options.fov ?? MathUtils.lerp(40, 50, a);
  const band = options.band ?? bands(stage);
  const points = options.points ?? POINTS;
  probe.fov = fov;
  probe.aspect = aspect;
  probe.near = 0.05;
  probe.far = 40;
  probe.updateProjectionMatrix();
  const dir = new Vector3(0, Math.sin(pitch), Math.cos(pitch));
  let best = null;
  for (let dz = -0.3; dz <= 0.301; dz += 0.05) {
    const target = new Vector3(TARGET.x, TARGET.y, TARGET.z + dz);
    let lo = 0.4, hi = 8;
    if (!fits(target, dir, hi, band, points)) continue;
    for (let k = 0; k < 28; k++) {
      const mid = (lo + hi) / 2;
      if (fits(target, dir, mid, band, points)) hi = mid; else lo = mid;
    }
    if (!best || hi < best.distance) best = { distance: hi, target };
  }
  if (!best) best = { distance: 3, target: new Vector3(TARGET.x, TARGET.y, TARGET.z) };
  return { position: best.target.clone().addScaledVector(dir, best.distance), target: best.target, fov, pitch };
}

function fits(target, dir, distance, band, points) {
  probe.position.copy(target).addScaledVector(dir, distance);
  probe.lookAt(target);
  probe.updateMatrixWorld();
  for (const p of points) {
    v.copy(p).project(probe);
    if (v.z > 1 || Math.abs(v.x) > band.xMax || v.y < band.yMin || v.y > band.yMax) return false;
  }
  return true;
}

/** A closer look at the board for the showdown, from the same side */
export function showdownPose(stage, home) {
  const target = new Vector3(TARGET.x, TARGET.y, -0.05);
  const dir = home.position.clone().sub(home.target).normalize();
  const dist = home.position.distanceTo(home.target) * 0.78;
  return { position: target.clone().addScaledVector(dir, dist), target, fov: home.fov };
}

/** The wide view of the room behind the menu: from the doorway side, over your empty chair */
export function roomPose(stage) {
  const a = MathUtils.clamp((1.25 - stage.aspect) / (1.25 - 0.5), 0, 1);
  return {
    position: new Vector3(0, MathUtils.lerp(2.0, 2.4, a), MathUtils.lerp(2.75, 2.95, a)),
    target: new Vector3(0, MathUtils.lerp(0.78, 0.6, a), -0.7),
    fov: MathUtils.lerp(48, 72, a)
  };
}
