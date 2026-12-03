// Light for the table: a warm 2700 K pendant over the middle, the key light and the only shadow caster; a cool fill from the window; a
// hemisphere for the room. On Medium and High a reflection environment, made once, gives the clearcoat and the chips something to show.

import { SpotLight, HemisphereLight, DirectionalLight, PMREMGenerator, Object3D } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { FELT_Y } from '../table/layout.js';

export function addLights(stage, quality) {
  const { scene, renderer } = stage;
  const key = new SpotLight('#ffb36b', 9.5, 6, Math.PI * 0.3, 0.55, 1.6);
  key.position.set(0, FELT_Y + 1.35, 0.05);
  const target = new Object3D();
  target.position.set(0, FELT_Y, -0.02);
  scene.add(target);
  key.target = target;
  if (quality.shadows > 0) {
    key.castShadow = true;
    key.shadow.mapSize.set(quality.shadows, quality.shadows);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.002;
    key.shadow.radius = 3;
    key.shadow.camera.near = 0.3;
    key.shadow.camera.far = 3;
  }
  scene.add(key);
  const hemi = new HemisphereLight('#ffe8cf', '#2a1b10', 0.55);
  scene.add(hemi);
  const fill = new DirectionalLight('#9db8ff', 0.35);
  fill.position.set(-3, 2.5, -2);
  scene.add(fill);
  if (quality.env) {
    const pmrem = new PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.28;
    pmrem.dispose();
  }
  return { key, hemi, fill };
}
