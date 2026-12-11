// Flying the drone yourself: keys and mouse, or two thumbs. It leans into turns like the film camera, and the
// rock is solid.
import * as THREE from 'three/webgpu';
import { column, islandSDF, groundHeight, villageWeight } from '../world/island.js';

const clamp = (v, a = -1, b = 1) => Math.min(b, Math.max(a, v));
const sdf = (x, y, z) => islandSDF(x, y, z, column(x, z));

export class FreeFlight {
  constructor(surface) {
    this.surface = surface;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.turn = 0;
    this.pace = 1;
    this.lift = 0;
    this.stick = { x: 0, y: 0 };
    this.keys = new Set();
    this.enabled = false;
    this.moved = false;
    this.lookAt([262, 13, 178], [168, 17, 62]);

    addEventListener('keydown', (e) => {
      // browsers release a locked mouse on Esc by themselves; this covers any that leave it to the page
      if (e.code === 'Escape' && document.pointerLockElement === surface) document.exitPointerLock();
      if (!this.enabled || e.target.closest?.('button, a')) return;
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.release());

    const pointers = new Map();
    // A mouse click locks the pointer, so it can steer for ever without running into the edge of the screen. Esc,
    // which the browser handles itself, gives it back. Fingers and pens never lock.
    const locked = () => document.pointerLockElement === surface;
    let press = null; // where the left mouse button went down
    surface.addEventListener('pointerdown', (e) => {
      if (!this.enabled || locked()) return;
      press = e.pointerType === 'mouse' && e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
      const move = e.pointerType === 'touch' && e.clientX < innerWidth * 0.45;
      pointers.set(e.pointerId, { move, x: e.clientX, y: e.clientY });
      surface.setPointerCapture(e.pointerId);
    });
    surface.addEventListener('click', (e) => {
      const from = press;
      press = null;
      // letting go after a drag is a click too, but that was someone looking around
      if (!from || !this.enabled || locked() || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 6) return;
      // browsers refuse if asked again straight after Esc; the next click gets it
      surface.requestPointerLock?.()?.catch(() => {});
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.enabled || !locked()) return;
      const dx = e.movementX * 0.0024;
      this.yaw += dx;
      this.pitch = clamp(this.pitch + e.movementY * 0.0022, -1.35, 1.35);
      this.turn += dx;
      this.moved = true;
    });
    surface.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      if (p.move) {
        this.stick.x = clamp((e.clientX - p.x) / 60);
        this.stick.y = clamp((e.clientY - p.y) / 60);
      } else {
        const k = e.pointerType === 'touch' ? 1.5 : 1;
        const dx = (e.clientX - p.x) * 0.0036 * k;
        this.yaw += dx;
        this.pitch = clamp(this.pitch + (e.clientY - p.y) * 0.003 * k, -1.35, 1.35);
        this.turn += dx;
        p.x = e.clientX;
        p.y = e.clientY;
      }
      this.moved = true;
    });
    const end = (e) => {
      if (pointers.get(e.pointerId)?.move) this.stick.x = this.stick.y = 0;
      pointers.delete(e.pointerId);
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
    surface.addEventListener('wheel', (e) => {
      if (this.enabled) this.pace = clamp(this.pace * Math.exp(-e.deltaY * 0.001), 0.3, 3.5);
    }, { passive: true });
  }

  release() {
    this.keys.clear();
    this.stick.x = this.stick.y = this.lift = 0;
    if (document.pointerLockElement === this.surface) document.exitPointerLock();
  }

  lookAt(from, to) {
    this.pos.set(...from);
    const d = new THREE.Vector3(...to).sub(this.pos).normalize();
    // yaw is measured so that dragging right turns right: forward = (sin yaw, _, -cos yaw)
    this.yaw = Math.atan2(d.x, -d.z);
    this.pitch = -Math.asin(d.y);
    this.vel.set(0, 0, 0);
  }

  forward(out = new THREE.Vector3()) {
    const c = Math.cos(this.pitch);
    return out.set(Math.sin(this.yaw) * c, -Math.sin(this.pitch), -Math.cos(this.yaw) * c);
  }

  update(dt) {
    const k = (...codes) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    const ahead = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') - this.stick.y;
    const side = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft') + this.stick.x;
    const rise = k('Space', 'KeyE') - k('KeyC', 'KeyQ') + this.lift;
    if (ahead || side || rise) this.moved = true;

    const f = this.forward();
    const want = f.clone().multiplyScalar(ahead);
    want.x += Math.cos(this.yaw) * side;
    want.z += Math.sin(this.yaw) * side;
    want.y += rise;
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(24 * this.pace * (k('ShiftLeft', 'ShiftRight') ? 2.6 : 1));
    this.vel.lerp(want, 1 - Math.exp(-dt * 2.6));
    this.pos.addScaledVector(this.vel, dt);
    this.collide();

    const lean = clamp((this.turn / Math.max(dt, 0.001)) * 6, -16, 16) + side * 7;
    this.roll += (lean - this.roll) * (1 - Math.exp(-dt * 4));
    this.turn = 0;
  }

  collide() {
    const p = this.pos;
    p.y = Math.max(p.y, 1.5);
    for (let i = 0; i < 3; i++) {
      const d = sdf(p.x, p.y, p.z);
      if (d >= 1.8) break;
      const e = 0.7;
      const n = new THREE.Vector3(
        sdf(p.x + e, p.y, p.z) - sdf(p.x - e, p.y, p.z),
        sdf(p.x, p.y + e, p.z) - sdf(p.x, p.y - e, p.z),
        sdf(p.x, p.y, p.z + e) - sdf(p.x, p.y, p.z - e),
      ).normalize();
      p.addScaledVector(n, Math.min(3, 1.8 - d));
    }
    // over the houses, not through them
    if (villageWeight(p.x, p.z) > 0.55) {
      const ground = groundHeight(p.x, p.z, 70);
      if (ground > 1.6) p.y = Math.max(p.y, ground + 10);
    }
    // and inside the glass
    p.x = clamp(p.x, -700, 470);
    const r = Math.hypot(p.y - 100, p.z);
    if (r > 285) {
      p.y = 100 + ((p.y - 100) * 285) / r;
      p.z *= 285 / r;
    }
  }

  pose(aspect) {
    const fov = aspect < 1.2 ? Math.min(96, (Math.atan(Math.tan((66 * Math.PI) / 360) * 1.25 / Math.max(aspect, 0.45)) * 360) / Math.PI) : 66;
    return { pos: this.pos.clone(), look: this.forward().multiplyScalar(100).add(this.pos), roll: -this.roll, fov };
  }
}
