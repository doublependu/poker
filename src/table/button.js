// The dealer button: a white puck that slides to the button's seat each hand.

import { CylinderGeometry, Mesh, MeshStandardMaterial, CanvasTexture, SRGBColorSpace } from 'three';
import { FELT_Y, SPOTS } from './layout.js';
import { FONT } from '../cards/faces.js';
import { tween } from '../render/anim.js';

export function createButton(quality) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f7f4ea';
  ctx.fillRect(0, 0, 128, 128);
  ctx.beginPath();
  ctx.arc(64, 64, 54, 0, Math.PI * 2);
  ctx.strokeStyle = '#1b1b1b';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#1b1b1b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 26px ${FONT}`;
  ctx.fillText('DEALER', 64, 66);
  const top = new CanvasTexture(c);
  top.colorSpace = SRGBColorSpace;
  const side = new MeshStandardMaterial({ color: '#e9e4d6', roughness: 0.3 });
  const face = new MeshStandardMaterial({ map: top, roughness: 0.3 });
  const mesh = new Mesh(new CylinderGeometry(0.024, 0.024, 0.009, 32), [side, face, face]);
  mesh.castShadow = quality.shadows > 0;
  mesh.position.set(0, FELT_Y + 0.0045, 0);
  mesh.name = 'dealer-button';
  mesh.visible = false;
  return {
    mesh,
    async moveTo(seat, animate = true) {
      const s = SPOTS.button(seat);
      if (!mesh.visible || !animate) {
        mesh.visible = true;
        mesh.position.set(s.x, FELT_Y + 0.0045, s.z);
        mesh.rotation.y = s.facing;
        return;
      }
      const fx = mesh.position.x, fz = mesh.position.z, fr = mesh.rotation.y;
      await tween(0.5, (k) => {
        mesh.position.x = fx + (s.x - fx) * k;
        mesh.position.z = fz + (s.z - fz) * k;
        mesh.rotation.y = fr + (s.facing - fr) * k;
      });
    }
  };
}
