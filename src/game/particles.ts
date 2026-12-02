import * as THREE from 'three';

export class ParticlePool {
  private readonly n: number;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly vel: THREE.Vector3[];
  private readonly life: Float32Array;
  private readonly max: Float32Array;
  private readonly base: THREE.Color[];
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.PointsMaterial;
  private readonly points: THREE.Points;
  private readonly additive: boolean;
  private readonly fadeColor = new THREE.Color(0xa07850);
  private head = 0;

  constructor(scene: THREE.Scene, count: number, size: number, additive: boolean) {
    this.n = count;
    this.additive = additive;
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);
    this.vel = [];
    this.life = new Float32Array(count);
    this.max = new Float32Array(count);
    this.base = [];

    for (let i = 0; i < count; i++) {
      this.vel.push(new THREE.Vector3());
      this.base.push(new THREE.Color());
      this.pos[i * 3 + 1] = -999;
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));

    this.mat = new THREE.PointsMaterial({
      size,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      sizeAttenuation: true,
      fog: false,
    });

    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(px: number, py: number, pz: number, vx: number, vy: number, vz: number, hexColor: number, lifetime: number): void {
    const i = this.head;
    this.head = (this.head + 1) % this.n;
    this.pos[i * 3] = px;
    this.pos[i * 3 + 1] = py;
    this.pos[i * 3 + 2] = pz;
    this.vel[i].set(vx, vy, vz);
    this.base[i].setHex(hexColor);
    this.life[i] = this.max[i] = lifetime;
  }

  update(dt: number, gravity: number): void {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        this.pos[i * 3 + 1] = -999;
        continue;
      }
      this.life[i] -= dt;
      const v = this.vel[i];
      v.y -= gravity * dt;
      this.pos[i * 3] += v.x * dt;
      this.pos[i * 3 + 1] += v.y * dt;
      this.pos[i * 3 + 2] += v.z * dt;

      const f = Math.max(0, Math.min(1, this.life[i] / this.max[i]));
      if (this.additive) {
        this.col[i * 3] = this.base[i].r * f;
        this.col[i * 3 + 1] = this.base[i].g * f;
        this.col[i * 3 + 2] = this.base[i].b * f;
      } else {
        this.col[i * 3] = this.fadeColor.r + (this.base[i].r - this.fadeColor.r) * f;
        this.col[i * 3 + 1] = this.fadeColor.g + (this.base[i].g - this.fadeColor.g) * f;
        this.col[i * 3 + 2] = this.fadeColor.b + (this.base[i].b - this.fadeColor.b) * f;
      }

      if (this.pos[i * 3 + 1] < 0.1 && v.y < 0) {
        v.y *= -0.3;
        this.pos[i * 3 + 1] = 0.1;
      }
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
