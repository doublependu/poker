// The renderer, the scene, the camera and the loop. A frame is drawn only when something asks for one: a tween running, a resize, a
// texture arriving. An idle table costs nothing, which matters on phone batteries and weak GPUs. Shadows are re-rendered only on frames
// where something moved.

import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, SRGBColorSpace, ACESFilmicToneMapping, PCFShadowMap, PCFSoftShadowMap,
  Vector3, MathUtils
} from 'three';
import { tick, onWake, running } from './anim.js';
import { FrameWatcher } from '../quality.js';
import { fitCamera, roomPose, topPose } from './camera.js';

export function createStage(canvas, quality) {
  const renderer = new WebGLRenderer({
    canvas, antialias: quality.msaa, alpha: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false
  });
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = quality.shadows > 0;
  renderer.shadowMap.type = quality.shadows >= 2048 ? PCFSoftShadowMap : PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  scene.background = new Color('#0b0f0c');
  const camera = new PerspectiveCamera(42, 1, 0.05, 40);
  const rig = { target: new Vector3(), from: null, to: null, t: 1, parallax: { x: 0, y: 0 } };

  const stage = {
    renderer, scene, camera, quality, canvas,
    width: 1, height: 1, aspect: 1, portrait: false,
    /** Things to run before each drawn frame: (dt, seconds) => void */
    beforeFrame: new Set(),
    /** Called after a resize, once the camera is fitted: labels reproject, the hand's anchor moves */
    onResize: new Set(),
    /** Called after the camera moves for any reason */
    onCamera: new Set(),
    frames: 0,
    lastFrameMs: 0,
    shadowsDirty: true,
    contextLost: false,
    request,
    watcher: null,
    hold: 0,
    /** 'table': your seat; 'room': the wide view behind the menu */
    view: 'table'
  };
  const poseFor = () => (stage.view === 'room' ? roomPose(stage) : stage.view === 'top' ? topPose(stage) : fitCamera(camera, stage));

  let scheduled = false;
  let lastTime = 0;
  let lastWasAnimating = false;
  // Keeps drawing for a short while after a request, so a one-off change (a hover) settles
  let extra = 0;

  function request(frames = 1) {
    extra = Math.max(extra, frames);
    if (!scheduled && !stage.contextLost) {
      scheduled = true;
      requestAnimationFrame(frame);
    }
  }
  onWake(() => request(1));

  function frame(ms) {
    scheduled = false;
    const seconds = ms / 1000;
    const dt = lastTime ? Math.min(0.1, seconds - lastTime) : 0;
    lastTime = seconds;
    const animating = tick(seconds);
    for (const fn of stage.beforeFrame) fn(dt, seconds);
    updateCameraTween(dt);
    if (renderer.shadowMap.enabled && (animating || stage.shadowsDirty)) {
      renderer.shadowMap.needsUpdate = true;
      stage.shadowsDirty = false;
    }
    const t0 = performance.now();
    renderer.render(scene, camera);
    stage.lastFrameMs = performance.now() - t0;
    stage.frames++;
    if (animating && lastWasAnimating) stage.watcher?.update(dt);
    lastWasAnimating = animating;
    if (extra > 0) extra--;
    if (animating || extra > 0 || stage.hold > 0 || running()) request(0);
    else lastTime = 0;
  }

  // --- size and camera ---
  let resizeQueued = false;
  function queueResize() {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => {
      resizeQueued = false;
      resize();
    });
  }

  function resize(animate = true) {
    const vv = window.visualViewport;
    const w = Math.max(1, Math.round(document.documentElement.clientWidth || vv?.width || window.innerWidth));
    const h = Math.max(1, Math.round(document.documentElement.clientHeight || vv?.height || window.innerHeight));
    const changedShape = stage.portrait !== h > w;
    stage.width = w;
    stage.height = h;
    stage.aspect = w / h;
    stage.portrait = h > w;
    renderer.setSize(w, h, false);
    camera.aspect = stage.aspect;
    camera.updateProjectionMatrix();
    const pose = poseFor();
    // A rotation glides to the new view; a window drag snaps, so the table never sits wrongly scaled
    if (animate && changedShape && stage.frames > 0) startCameraTween(pose, 0.45);
    else setCameraPose(pose);
    for (const fn of stage.onResize) fn();
    request(2);
  }

  function setCameraPose(pose) {
    rig.to = pose;
    rig.t = 1;
    applyPose(pose);
  }

  function startCameraTween(pose, seconds) {
    rig.from = { position: camera.position.clone(), target: rig.target.clone(), fov: camera.fov };
    rig.to = pose;
    rig.t = 0;
    rig.duration = seconds;
    stage.hold++;
    request(1);
  }

  function updateCameraTween(dt) {
    if (rig.t >= 1 || !rig.from) return;
    rig.t = Math.min(1, rig.t + dt / rig.duration);
    const k = rig.t < 0.5 ? 2 * rig.t * rig.t : 1 - (-2 * rig.t + 2) ** 2 / 2;
    const pos = rig.from.position.clone().lerp(rig.to.position, k);
    const target = rig.from.target.clone().lerp(rig.to.target, k);
    applyPose({ position: pos, target, fov: MathUtils.lerp(rig.from.fov, rig.to.fov, k) });
    if (rig.t >= 1) { rig.from = null; stage.hold = Math.max(0, stage.hold - 1); }
  }

  function applyPose(pose) {
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
    const p = rig.parallax;
    camera.position.copy(pose.position);
    camera.position.x += p.x * 0.05;
    camera.position.y += p.y * 0.03;
    rig.target.copy(pose.target);
    camera.lookAt(rig.target);
    camera.updateMatrixWorld();
    for (const fn of stage.onCamera) fn();
    stage.shadowsDirty = true;
  }

  /** Moves the camera to another pose (showdown dolly) and back; resolves when it arrives */
  stage.moveCamera = (pose, seconds = 0.8) => new Promise((resolve) => {
    startCameraTween(pose, seconds);
    const check = () => (rig.t >= 1 ? resolve() : requestAnimationFrame(check));
    check();
  });
  stage.homePose = () => (stage.view === 'top' ? topPose(stage) : fitCamera(camera, stage));
  /** Glides to the room view or back to your seat */
  stage.setView = (view, seconds = 1.1) => {
    if (stage.view === view && rig.t >= 1) return Promise.resolve();
    stage.view = view;
    if (stage.frames === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) { setCameraPose(poseFor()); request(2); return Promise.resolve(); }
    return stage.moveCamera(poseFor(), seconds);
  };
  stage.setParallax = (x, y) => {
    rig.parallax.x = x;
    rig.parallax.y = y;
    if (rig.t >= 1 && rig.to) applyPose(rig.to);
    request(1);
  };
  stage.resize = resize;

  window.addEventListener('resize', queueResize);
  window.visualViewport?.addEventListener('resize', queueResize);
  window.addEventListener('orientationchange', queueResize);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    stage.contextLost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    stage.contextLost = false;
    stage.shadowsDirty = true;
    request(2);
  });

  if (quality.choice === 'auto') {
    stage.watcher = new FrameWatcher(quality, {
      storage: localStorage,
      onPixelScale: (scale) => {
        renderer.setPixelRatio(quality.basePixelRatio * scale);
        resize(false);
      },
      onOffer: (level) => stage.onOffer?.(level)
    });
  }

  resize(false);
  return stage;
}
