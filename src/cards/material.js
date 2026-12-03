// The cards' material: three's standard material (physical with a thin clearcoat on High), extended through onBeforeCompile so it
// reads each card's face from the texture array, bends the card in the vertex shader, cuts the corners round, and adds a glow
// (highlighted cards), a warm light on falling edges (High's shuffle) and a glint that sweeps across the backs.

import { MeshStandardMaterial, MeshPhysicalMaterial, DataTexture, RepeatWrapping, Vector2, Vector3, LinearMipmapLinearFilter, LinearFilter, NoColorSpace } from 'three';
import { CARD_W, CARD_H } from '../table/layout.js';
import { CORNER } from './geometry.js';
import { BACK_LAYER } from './atlas.js';

/** Embossed linen, the "air cushion" finish of real cards: a fine weave as a normal map, made in code */
export function linenNormalMap(size = 64) {
  const hgt = new Float32Array(size * size);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const weave = Math.sin((x / size) * Math.PI * 2 * 16) * 0.5 + Math.sin((y / size) * Math.PI * 2 * 16) * 0.5;
      hgt[y * size + x] = weave * 0.6 + rand() * 0.4;
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const h = (i, j) => hgt[((j + size) % size) * size + ((i + size) % size)];
      const dx = h(x + 1, y) - h(x - 1, y);
      const dy = h(x, y + 1) - h(x, y - 1);
      const n = new Vector3(-dx, -dy, 2.2).normalize();
      const o = (y * size + x) * 4;
      data[o] = (n.x * 0.5 + 0.5) * 255;
      data[o + 1] = (n.y * 0.5 + 0.5) * 255;
      data[o + 2] = (n.z * 0.5 + 0.5) * 255;
      data[o + 3] = 255;
    }
  }
  const t = new DataTexture(data, size, size);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(5, 7);
  t.colorSpace = NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function createCardMaterial({ quality, atlas }) {
  const uniforms = {
    uFaces: { value: atlas.texture },
    uClose: { value: atlas.closeTexture ?? atlas.texture },
    uHasClose: { value: atlas.closeTexture ? 1 : 0 },
    uBackLayer: { value: BACK_LAYER },
    uCard: { value: new Vector3(CARD_W / 2, CARD_H / 2, CORNER) },
    uBendOn: { value: quality.bend ? 1 : 0 },
    uGlint: { value: new Vector2(-1, 0) }
  };
  const params = { color: 0xffffff, roughness: 0.46, metalness: 0 };
  if (quality.normalMap) Object.assign(params, { normalMap: linenNormalMap(), normalScale: new Vector2(0.22, 0.22) });
  const material = quality.physical
    ? new MeshPhysicalMaterial({ ...params, clearcoat: 0.32, clearcoatRoughness: 0.22, roughness: 0.5 })
    : new MeshStandardMaterial(params);
  material.defines = { ...(material.defines ?? {}), CARD: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float side;
        attribute float iLayer;
        attribute vec2 iBend;
        attribute vec3 iFx;
        uniform vec3 uCard;
        uniform float uBendOn;
        varying vec2 vCardUv;
        varying float vSide;
        varying float vLayer;
        varying vec3 vFx;
        varying vec2 vLocal;
        float cardCoord() { return iBend.y < 0.5 ? clamp(position.z / uCard.y, -1.0, 1.0) : clamp(position.x / uCard.x, -1.0, 1.0); }
        float cardHalf() { return iBend.y < 0.5 ? uCard.y : uCard.x; }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        {
          float c = cardCoord();
          float k = iBend.x * uBendOn;
          vec3 tilt = iBend.y < 0.5 ? vec3(0.0, 0.0, 2.0 * k * c) : vec3(2.0 * k * c, 0.0, 0.0);
          if (abs(side) > 0.5) objectNormal = normalize(objectNormal + tilt * side);
        }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float c = cardCoord();
          float k = iBend.x * uBendOn;
          transformed.y += k * (1.0 - c * c) * cardHalf();
          vCardUv = uv;
          vSide = side;
          vLayer = iLayer;
          vFx = iFx;
          vLocal = position.xz;
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform highp sampler2DArray uFaces;
        uniform highp sampler2DArray uClose;
        uniform float uHasClose;
        uniform float uBackLayer;
        uniform vec3 uCard;
        uniform vec2 uGlint;
        varying vec2 vCardUv;
        varying float vSide;
        varying float vLayer;
        varying vec3 vFx;
        varying vec2 vLocal;`)
      .replace('#include <map_fragment>', `
        vec2 q = abs(vLocal) - (uCard.xy - uCard.z);
        float cornerDist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uCard.z;
        if (abs(vSide) > 0.5 && cornerDist > 0.0) discard;
        vec4 cardTex;
        if (vSide > 0.5) {
          if (uHasClose > 0.5 && vFx.z >= 0.0) cardTex = texture(uClose, vec3(vCardUv, vFx.z));
          else cardTex = texture(uFaces, vec3(vCardUv, vLayer));
        } else if (vSide < -0.5) {
          cardTex = texture(uFaces, vec3(vCardUv, uBackLayer));
        } else {
          cardTex = vec4(0.86, 0.84, 0.78, 1.0);
        }
        diffuseColor.rgb *= cardTex.rgb;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // The highlight: a warm border that fades inwards, so the face stays readable, and a faint warmth over the card
        float inner = smoothstep(0.0055, 0.0, -cornerDist);
        totalEmissiveRadiance += vec3(1.0, 0.72, 0.18) * vFx.x * (inner * 1.4 + 0.05);
        float rim = abs(vSide) < 0.5 ? 1.0 : smoothstep(-0.0025, 0.0, cornerDist + 0.0006);
        totalEmissiveRadiance += vec3(1.0, 0.55, 0.18) * vFx.y * rim * 3.0;
        if (vSide < -0.5 && uGlint.y > 0.0) {
          float band = exp(-pow((vCardUv.y + vCardUv.x * 0.35 - uGlint.x) * 9.0, 2.0));
          totalEmissiveRadiance += vec3(1.0, 0.95, 0.8) * band * uGlint.y * 0.55;
        }`);
  };
  material.customProgramCacheKey = () => `card-${quality.physical}-${quality.normalMap}`;
  return { material, uniforms };
}
