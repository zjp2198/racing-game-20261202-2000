// Track geometry: a closed Catmull-Rom spline through the control points,
// sampled into a dense polyline with cumulative distance, tangent angle
// and curvature per sample. Cars, AI, checkpoints, the minimap and the
// renderer all work off these samples.
import { TRACK_HALF_WIDTH } from './config.js';
import { clamp } from './random.js';

export class Track {
  constructor(def) {
    this.def = def;
    this.name = def.name;
    this.points = def.points;
    this.samples = this.sampleSpline(def.points, 720);
    this.length = this.samples[this.samples.length - 1].dist + this.samples[this.samples.length - 1].segLen;
    // Checkpoint distances: evenly spaced around the loop.
    this.checkpoints = [];
    for (let i = 0; i < 12; i++) {
      this.checkpoints.push((this.length * (i + 1)) / 12);
    }
    this.startSample = this.samples[0];
  }

  // Closed Catmull-Rom through control points, uniform samples.
  sampleSpline(points, count) {
    const n = points.length;
    const raw = [];
    for (let i = 0; i < count; i++) {
      const t = (i / count) * n;
      const seg = Math.floor(t) % n;
      const u = t - Math.floor(t);
      const p0 = points[(seg - 1 + n) % n];
      const p1 = points[seg];
      const p2 = points[(seg + 1) % n];
      const p3 = points[(seg + 2) % n];
      const u2 = u * u;
      const u3 = u2 * u;
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * u +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3);
      const y =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * u +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3);
      raw.push({ x, y });
    }
    // Tangent angle, cumulative distance and curvature per sample.
    const samples = raw.map((p, i) => {
      const prev = raw[(i - 1 + count) % count];
      const next = raw[(i + 1) % count];
      const angle = Math.atan2(next.y - prev.y, next.x - prev.x);
      return { ...p, angle, dist: 0, segLen: 0, curve: 0 };
    });
    let dist = 0;
    for (let i = 0; i < count; i++) {
      const a = samples[i];
      const b = samples[(i + 1) % count];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const segLen = Math.hypot(dx, dy);
      a.segLen = segLen;
      a.dist = dist;
      dist += segLen;
    }
    for (let i = 0; i < count; i++) {
      const prev = samples[(i - 1 + count) % count];
      const next = samples[(i + 1) % count];
      let d = next.angle - prev.angle;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d <= -Math.PI) d += Math.PI * 2;
      samples[i].curve = d / Math.max(1, prev.segLen + samples[i].segLen);
    }
    return samples;
  }

  // Nearest sample to a point (brute force over ~720 samples: cheap).
  nearest(x, y) {
    let best = 0;
    let bestD = Infinity;
    const s = this.samples;
    for (let i = 0; i < s.length; i++) {
      const dx = s[i].x - x;
      const dy = s[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const smp = s[best];
    return { index: best, dist: smp.dist, angle: smp.angle, lateral: Math.sqrt(bestD), sample: smp };
  }

  // Sample at a distance along the loop (wraps).
  sampleAt(dist) {
    const len = this.length;
    let d = ((dist % len) + len) % len;
    // Binary search on cumulative distance.
    let lo = 0;
    let hi = this.samples.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.samples[mid].dist <= d) lo = mid;
      else hi = mid - 1;
    }
    const a = this.samples[lo];
    const b = this.samples[(lo + 1) % this.samples.length];
    const seg = Math.max(0.0001, b.dist > a.dist ? b.dist - a.dist : this.length - a.dist);
    const t = clamp((d - a.dist) / seg, 0, 1);
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      angle: a.angle,
      dist: d,
      curve: a.curve + (b.curve - a.curve) * t,
    };
  }

  // Signed lateral offset of a point from the centerline (positive = left).
  lateralOffset(x, y) {
    const n = this.nearest(x, y);
    const dx = x - n.sample.x;
    const dy = y - n.sample.y;
    const nx = -Math.sin(n.angle);
    const ny = Math.cos(n.angle);
    return dx * nx + dy * ny;
  }

  // Mean absolute curvature in the stretch ahead of a distance — used by
  // AI to pick a cornering speed. 0 on a straight, ~0.02 on a hairpin.
  curvatureAhead(dist, lookAhead) {
    const steps = 8;
    let sum = 0;
    for (let i = 1; i <= steps; i++) {
      sum += Math.abs(this.sampleAt(dist + (lookAhead * i) / steps).curve ?? 0);
    }
    return sum / steps;
  }

  isOffTrack(x, y) {
    return this.nearest(x, y).lateral > TRACK_HALF_WIDTH;
  }
}
