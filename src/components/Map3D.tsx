import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { BuildingMap, Job } from '../shared/types';
import { pillarPosition, parsePillar } from '../shared/route';
import { clamp } from '../lib/utils';
import type { WorkerPos } from '../lib/store';

const FLOOR_W = 12;
const FLOOR_H = 8;

const ZONE_TINTS = ['#0E7490', '#0891B2', '#38BDF8', '#2563EB', '#6366F1', '#8B5CF6'];

export interface Map3DProps {
  building: BuildingMap;
  jobs: Job[];
  currentJobId?: string | null;
  workerPos?: WorkerPos | null;
  floor?: string | null;
  onFloorChange?: (floor: string) => void;
  onSelectJob?: (job: Job) => void;
  height?: number;
  showFloorSelector?: boolean;
  lang?: string;
  testid?: string;
}

function w2x(nx: number) { return (nx - 0.5) * FLOOR_W; }
function w2z(ny: number) { return (ny - 0.5) * FLOOR_H; }

function statusColor(status: Job['status']): string {
  switch (status) {
    case 'done': return '#34D399';
    case 'in_progress': return '#10E5A3';
    case 'issue': return '#F43F5E';
    case 'cant_find': return '#F59E0B';
    case 'skipped': return '#64748B';
    default: return '#64748B';
  }
}

function makeLabel(text: string, opts: { color?: string; bg?: string; border?: string; w?: number; h?: number; font?: number; bold?: boolean } = {}): THREE.Sprite {
  const cw = 256;
  const ch = 96;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d')!;
  const r = 28;
  ctx.fillStyle = opts.bg || 'rgba(15,22,30,0.86)';
  ctx.strokeStyle = opts.border || 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(6, 10, cw - 12, ch - 20, r);
  ctx.fill();
  ctx.stroke();
  ctx.font = `${opts.bold === false ? 600 : 800} ${opts.font || 44}px -apple-system, BlinkMacSystemFont, "Noto Sans KR", sans-serif`;
  ctx.fillStyle = opts.color || '#F1F4F8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cw / 2, ch / 2 + 2, cw - 30);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(opts.w || 1.7, opts.h || 0.64, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function disposeObject(obj: THREE.Object3D) {
  obj.traverse((o: any) => {
    if (o.geometry) o.geometry.dispose?.();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m.map) m.map.dispose?.();
        m.dispose?.();
      }
    }
  });
}

export function Map3D(props: Map3DProps) {
  const { building, jobs, currentJobId, workerPos, onSelectJob, height = 380, showFloorSelector = true, lang } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'webgl' | 'svg'>('webgl');
  const floorsSorted = useMemo(() => [...building.floors].sort((a, b) => b.level_order - a.level_order), [building]);

  const jobsByFloor = useMemo(() => {
    const m: Record<string, Job[]> = {};
    for (const f of building.floors) m[f.code] = [];
    for (const j of jobs) { (m[j.floor_code] ||= []).push(j); }
    for (const k of Object.keys(m)) m[k].sort((a, b) => a.route_order - b.route_order);
    return m;
  }, [jobs, building]);

  const currentJob = jobs.find((j) => j.id === currentJobId) || null;
  const autoFloor = useMemo(() => {
    if (currentJob) return currentJob.floor_code;
    const withQueued = floorsSorted.find((f) => (jobsByFloor[f.code] || []).some((j) => j.status === 'queued' || j.status === 'in_progress'));
    if (withQueued) return withQueued.code;
    const withAny = floorsSorted.find((f) => (jobsByFloor[f.code] || []).length > 0);
    return withAny?.code || floorsSorted[0]?.code || building.floors[0]?.code || 'B1';
  }, [currentJob, floorsSorted, jobsByFloor, building]);

  const [innerFloor, setInnerFloor] = useState<string>(autoFloor);
  const activeFloor = props.floor ?? innerFloor;
  useEffect(() => { if (props.floor == null) setInnerFloor(autoFloor); }, [autoFloor, props.floor]);
  const setFloor = (code: string) => {
    if (props.floor == null) setInnerFloor(code);
    props.onFloorChange?.(code);
  };

  const floorDef = building.floors.find((f) => f.code === activeFloor) || building.floors[0];
  const zones = floorDef?.zones || [];
  const floorJobs = jobsByFloor[activeFloor] || [];

  // refs for animation
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const contentRef = useRef<THREE.Group | null>(null);
  const animRef = useRef<number | null>(null);
  const pulseRefs = useRef<{ mesh: THREE.Object3D; base: number; speed: number; min: number; max: number }[]>([]);
  const pinsRef = useRef<Array<{ job: Job; x: number; z: number; world: THREE.Object3D }>>([]);
  const orbit = useRef({ theta: -0.62, phi: 0.98, radius: 19.5, tRadius: 19.5 });
  const callbacks = useRef({ onSelectJob });
  callbacks.current = { onSelectJob };
  const activeFloorRef = useRef(activeFloor);
  activeFloorRef.current = activeFloor;

  // ── init renderer once ──
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      setMode('svg');
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(wrap.clientWidth || 360, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = `${height}px`;
    wrap.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    sceneRef.current = scene;
    const camera = new THREE.PerspectiveCamera(38, (wrap.clientWidth || 360) / height, 0.1, 120);
    cameraRef.current = camera;

    const hemi = new THREE.HemisphereLight(0xd7f3ff, 0x0b1218, 1.15);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 1.35);
    dir.position.set(8, 16, 6);
    scene.add(dir);
    const rim = new THREE.PointLight(0x10E5A3, 26, 34);
    rim.position.set(-8, 6, -6);
    scene.add(rim);
    const content = new THREE.Group();
    scene.add(content);
    contentRef.current = content;

    const el = renderer.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    const ptr = { down: false, moved: false, x: 0, y: 0, sx: 0, sy: 0, pinch: 0 };
    const onDown = (e: PointerEvent) => {
      el.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) { ptr.down = true; ptr.moved = false; ptr.sx = ptr.x = e.clientX; ptr.sy = ptr.y = e.clientY; }
      else if (pointers.size === 2) {
        const p = [...pointers.values()];
        ptr.pinch = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        ptr.moved = true;
      }
    };
    const onMove = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const p = [...pointers.values()];
        const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        if (ptr.pinch > 0) orbit.current.tRadius = clamp(orbit.current.tRadius * (ptr.pinch / Math.max(1, d)), 11, 30);
        ptr.pinch = d;
        return;
      }
      if (!ptr.down) return;
      const dx = e.clientX - ptr.x;
      const dy = e.clientY - ptr.y;
      ptr.x = e.clientX; ptr.y = e.clientY;
      if (Math.hypot(e.clientX - ptr.sx, e.clientY - ptr.sy) > 6) ptr.moved = true;
      if (ptr.moved) {
        orbit.current.theta = clamp(orbit.current.theta - dx * 0.007, -1.2, 1.2);
        orbit.current.phi = clamp(orbit.current.phi - dy * 0.006, 0.45, 1.35);
      }
    };
    const onUp = (e: PointerEvent) => {
      const wasTap = ptr.down && !ptr.moved && pointers.size === 1;
      pointers.delete(e.pointerId);
      ptr.down = pointers.size > 0;
      if (!wasTap) return;
      // raycast pins
      const rect = el.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const my = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(mx, my), camera);
      const hit = ray.intersectObjects(pinsRef.current.map((p) => p.world).filter(Boolean) as THREE.Object3D[], true)[0];
      if (hit) {
        let obj: any = hit.object;
        while (obj && !obj.userData?.jobId) obj = obj.parent;
        const job = pinsRef.current.find((p) => p.job.id === obj?.userData?.jobId)?.job;
        if (job) callbacks.current.onSelectJob?.(job);
      }
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', (ev) => { ev.preventDefault(); orbit.current.tRadius = clamp(orbit.current.tRadius + ev.deltaY * 0.012, 11, 30); }, { passive: false });

    const clock = new THREE.Clock();
    const loop = () => {
      const t = clock.getElapsedTime();
      const o = orbit.current;
      o.radius += (o.tRadius - o.radius) * 0.09;
      // On portrait phones the floor is wider than the viewport — pull the camera back so all zones fit.
      const aspectBoost = Math.max(1, 1.32 / Math.max(0.35, camera.aspect));
      const r = o.radius * aspectBoost;
      const targetY = Math.sin(o.phi) * r * 0.6;
      const flat = Math.cos(o.phi) * r;
      camera.position.set(Math.sin(o.theta) * flat * 0.92, 4.2 + targetY, Math.cos(o.theta) * flat * 0.92);
      camera.lookAt(0, 0.3, 0.4);
      for (const p of pulseRefs.current) {
        const k = 1 + Math.sin(t * p.speed) * (p.max - p.min) * 0.5;
        p.mesh.scale.setScalar(p.base * k);
      }
      renderer.render(scene, camera);
      animRef.current = requestAnimationFrame(loop);
    };
    animRef.current = requestAnimationFrame(loop);

    const ro = new ResizeObserver(() => {
      const w = wrap.clientWidth || 360;
      renderer.setSize(w, height, false);
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
    });
    ro.observe(wrap);

    return () => {
      ro.disconnect();
      if (animRef.current) cancelAnimationFrame(animRef.current);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      if (contentRef.current) disposeObject(contentRef.current);
      renderer.dispose();
      renderer.domElement.remove();
      rendererRef.current = null;
    };
  }, [height]);

  // ── rebuild the active floor's 3D scene whenever floor/jobs/worker change ──
  useEffect(() => {
    if (mode !== 'webgl') return;
    const content = contentRef.current;
    if (!content) return;
    while (content.children.length) {
      const c = content.children.pop()!;
      disposeObject(c);
    }
    pulseRefs.current = [];
    pinsRef.current = [];

    const floorGroup = new THREE.Group();
    floorGroup.name = `floor-${activeFloor}`;
    content.add(floorGroup);

    // slab
    const slabMat = new THREE.MeshStandardMaterial({ color: 0x111824, roughness: 0.92, metalness: 0.05 });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(FLOOR_W + 0.9, 0.28, FLOOR_H + 0.9), slabMat);
    slab.position.y = -0.18;
    floorGroup.add(slab);
    const slabEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(FLOOR_W + 0.9, 0.28, FLOOR_H + 0.9)),
      new THREE.LineBasicMaterial({ color: 0x1E293B, transparent: true, opacity: 0.85 }),
    );
    slabEdge.position.y = -0.18;
    floorGroup.add(slabEdge);

    // lanes grid (driving lanes between zones)
    const gridMat = new THREE.LineBasicMaterial({ color: 0x1E293B, transparent: true, opacity: 0.5 });
    const grid: THREE.Vector3[] = [];
    for (let i = -6; i <= 6; i++) { grid.push(new THREE.Vector3(i * 1.0, 0.02, -FLOOR_H / 2), new THREE.Vector3(i * 1.0, 0.02, FLOOR_H / 2)); }
    for (let j = -4; j <= 4; j++) { grid.push(new THREE.Vector3(-FLOOR_W / 2, 0.02, j * 1.0), new THREE.Vector3(FLOOR_W / 2, 0.02, j * 1.0)); }
    const gridLines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(grid), gridMat);
    gridLines.position.y = 0.005;
    floorGroup.add(gridLines);

    // zones: floor plates + borders + zone letters + pillar ticks
    zones.forEach((z, zi) => {
      const zx = w2x(z.x + z.w / 2);
      const zz = w2z(z.y + z.h / 2);
      const zw = z.w * FLOOR_W - 0.22;
      const zh = z.h * FLOOR_H - 0.22;
      const tint = new THREE.Color(ZONE_TINTS[zi % ZONE_TINTS.length]);
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(zw, 0.08, zh),
        new THREE.MeshStandardMaterial({ color: tint, transparent: true, opacity: 0.34, roughness: 0.85, emissive: tint, emissiveIntensity: 0.12 }),
      );
      plate.position.set(zx, 0.0, zz);
      floorGroup.add(plate);
      const border = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(zw, 0.08, zh)),
        new THREE.LineBasicMaterial({ color: tint.clone().offsetHSL(0, -0.1, 0.18), transparent: true, opacity: 0.95 }),
      );
      border.position.set(zx, 0.001, zz);
      floorGroup.add(border);

      // zone letter
      const letter = makeLabel(z.code, { font: 56, w: 1.1, h: 0.7, bg: 'rgba(6,10,18,0.78)', border: `rgba(56,189,248,0.5)`, color: '#BAE6FD', bold: true });
      letter.position.set(w2x(z.x + 0.035), 0.55, w2z(z.y + 0.06));
      floorGroup.add(letter);

      // pillar ticks along the long axis
      const [lo, hi] = [parsePillar(z.pillar_start).num, parsePillar(z.pillar_end).num];
      const n = Math.max(1, Math.abs(hi - lo) + 1);
      const horizontal = z.w >= z.h;
      const tickGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.5, 6);
      const tickMat = new THREE.MeshStandardMaterial({ color: 0x64748B, roughness: 0.6 });
      for (let i = 0; i < n; i++) {
        const tt = n === 1 ? 0.5 : i / (n - 1);
        const px = horizontal ? z.x + z.w * (0.08 + 0.84 * tt) : z.x + z.w * 0.5;
        const py = horizontal ? z.y + z.h * 0.5 : z.y + z.h * (0.08 + 0.84 * tt);
        const tick = new THREE.Mesh(tickGeo, tickMat);
        tick.position.set(w2x(px), 0.25, w2z(py));
        floorGroup.add(tick);
      }
    });

    // walking route on this floor: worker pos -> queued/in_progress jobs in route order
    const activeJobs = floorJobs.filter((j) => j.status === 'queued' || j.status === 'in_progress');
    const routePts: THREE.Vector3[] = [];
    if (activeJobs.length) {
      const wp = workerPos && workerPos.floor_code === activeFloor ? pillarPosition(zones, workerPos.pillar_code) : null;
      if (wp) routePts.push(new THREE.Vector3(w2x(wp.x), 0.14, w2z(wp.y)));
      for (const j of activeJobs) {
        const p = pillarPosition(zones, j.pillar_code);
        routePts.push(new THREE.Vector3(w2x(p.x), 0.14, w2z(p.y)));
      }
    }
    for (let i = 0; i < routePts.length - 1; i++) {
      const a = routePts[i];
      const b = routePts[i + 1];
      const len = a.distanceTo(b);
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, len, 8),
        new THREE.MeshStandardMaterial({ color: 0x38BDF8, emissive: 0x38BDF8, emissiveIntensity: 1.1, transparent: true, opacity: 0.92 }),
      );
      seg.position.copy(a).lerp(b, 0.5);
      seg.lookAt(b);
      seg.rotateX(Math.PI / 2);
      floorGroup.add(seg);
    }

    // car pins
    for (const job of floorJobs) {
      const pos = pillarPosition(zones, job.pillar_code);
      const px = w2x(pos.x);
      const pz = w2z(pos.y);
      const isNext = job.id === currentJobId;
      const color = new THREE.Color(statusColor(job.status));
      const pin = new THREE.Group();
      pin.position.set(px, 0, pz);
      pin.userData.jobId = job.id;

      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, isNext ? 1.35 : 0.95, 8),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35 }),
      );
      stem.position.y = isNext ? 0.7 : 0.5;
      pin.add(stem);
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(isNext ? 0.28 : 0.2, 20, 16),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: isNext ? 0.85 : 0.25, roughness: 0.35 }),
      );
      head.position.y = isNext ? 1.42 : 1.0;
      head.userData.jobId = job.id;
      pin.add(head);

      if (isNext) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.5, 0.035, 8, 36),
          new THREE.MeshStandardMaterial({ color: 0x10E5A3, emissive: 0x10E5A3, emissiveIntensity: 1.2, transparent: true, opacity: 0.9 }),
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.08;
        pin.add(ring);
        pulseRefs.current.push({ mesh: ring, base: 1, speed: 3.2, min: 0.78, max: 1.28 });
      }

      const plateTxt = job.plate || job.pillar_code || '—';
      const label = makeLabel(plateTxt, {
        font: 46, w: isNext ? 1.9 : 1.45, h: isNext ? 0.72 : 0.54,
        bg: isNext ? 'rgba(8,58,46,0.95)' : 'rgba(13,19,26,0.85)',
        border: isNext ? 'rgba(16,229,163,0.9)' : 'rgba(255,255,255,0.16)',
        color: job.status === 'done' ? '#9FE8C4' : '#F1F4F8',
      });
      label.position.y = isNext ? 2.15 : 1.55;
      pin.add(label);

      floorGroup.add(pin);
      pinsRef.current.push({ job, x: px, z: pz, world: pin });
    }

    // worker dot (on this floor)
    if (workerPos && workerPos.floor_code === activeFloor) {
      const wp = pillarPosition(zones, workerPos.pillar_code);
      const dot = new THREE.Group();
      dot.position.set(w2x(wp.x), 0.12, w2z(wp.y));
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 18, 14),
        new THREE.MeshStandardMaterial({ color: 0x0E9F78, emissive: 0x10E5A3, emissiveIntensity: 1.2 }),
      );
      core.position.y = 0.25;
      dot.add(core);
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.04, 8, 32),
        new THREE.MeshStandardMaterial({ color: 0x7DD3FC, emissive: 0x10E5A3, emissiveIntensity: 1.0, transparent: true, opacity: 0.9 }),
      );
      halo.rotation.x = Math.PI / 2;
      dot.add(halo);
      pulseRefs.current.push({ mesh: halo, base: 1, speed: 2.6, min: 0.8, max: 1.5 });
      floorGroup.add(dot);
    }

    // floor slab stamp (e.g. B5) floating at corner
    const stamp = makeLabel(`${activeFloor}  ·  ${floorDef?.zones.length || 0} ${lang === 'ko' ? '구역' : 'zona'}`, {
      font: 38, w: 2.5, h: 0.62, bg: 'rgba(10,16,22,0.8)', border: 'rgba(56,189,248,0.4)', color: '#A8E6DC',
    });
    stamp.position.set(-FLOOR_W / 2 + 1.1, 1.7, -FLOOR_H / 2 - 0.1);
    floorGroup.add(stamp);

    // auto-frame the camera to the floor
    orbit.current.tRadius = clamp(19.5 - floorJobs.length * 0.2, 15.5, 20.5);

    return () => { /* rebuilt on next effect run */ };
  }, [mode, activeFloor, floorJobs, zones, currentJobId, workerPos, floorDef, lang]);

  const totalOnFloor = floorJobs.length;
  const remainingOnFloor = floorJobs.filter((j) => j.status === 'queued' || j.status === 'in_progress').length;

  return (
    <div data-testid={props.testid || 'map3d'} data-floor={activeFloor} className="w-full min-w-0">
      {showFloorSelector && (
        <div className="mb-2 flex gap-1.5 overflow-x-auto scrollbar-none pb-0.5" role="tablist" aria-label="Floor selector">
          {floorsSorted.map((f) => {
            const list = jobsByFloor[f.code] || [];
            const done = list.filter((j) => j.status === 'done').length;
            const on = f.code === activeFloor;
            return (
              <button
                key={f.code}
                type="button"
                role="tab"
                aria-selected={on}
                data-testid={`floor-chip-${f.code}`}
                onClick={() => setFloor(f.code)}
                className={[
                  'tap flex min-w-[62px] shrink-0 flex-col items-center rounded-[16px] border px-3 py-1.5',
                  on ? 'border-accent bg-accent text-white shadow-pill' : 'border-hairline bg-card text-ink',
                ].join(' ')}
              >
                <span className="num text-[15px] font-extrabold leading-none">{f.code}</span>
                <span className={`num mt-0.5 text-[10px] font-semibold leading-none ${on ? 'text-white/80' : 'text-ink3'}`}>
                  {done}/{list.length} {lang === 'ko' ? '대' : 'ta'}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="map-canvas-wrap" style={{ height }}>
        {mode === 'webgl' ? (
          <div ref={wrapRef} className="absolute inset-0" />
        ) : (
          <SvgFloorPlan zones={zones} jobs={floorJobs} currentJobId={currentJobId} workerPos={workerPos} activeFloor={activeFloor} onSelectJob={onSelectJob} />
        )}
        {/* corner HUD */}
        <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5">
          <span className="chip bg-accent text-white shadow-pill">{activeFloor}</span>
          <span className="chip bg-card/90 text-ink2">
            {lang === 'ko' ? `${totalOnFloor}대 · 남은 ${remainingOnFloor}` : `${totalOnFloor} ta · qoldi ${remainingOnFloor}`}
          </span>
        </div>
        {totalOnFloor === 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
            <span className="chip chip-grey bg-card/90">{lang === 'ko' ? '이 층에는 차량이 없습니다' : "Bu qavatda mashina yo'q"}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Canvas-free SVG fallback (rare devices without WebGL) — same floor data, still clean. */
function SvgFloorPlan({ zones, jobs, currentJobId, workerPos, activeFloor, onSelectJob }: {
  zones: BuildingMap['floors'][number]['zones']; jobs: Job[]; currentJobId?: string | null;
  workerPos?: WorkerPos | null; activeFloor: string; onSelectJob?: (j: Job) => void;
}) {
  const W = 1000, H = 660;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" role="img" aria-label={`${activeFloor} map`}>
      <rect width={W} height={H} fill="#0C121C" />
      {zones.map((z, i) => (
        <g key={z.code}>
          <rect x={z.x * W} y={z.y * H} width={z.w * W} height={z.h * H} rx={18} fill={ZONE_TINTS[i % ZONE_TINTS.length]} fillOpacity={0.3} stroke={ZONE_TINTS[i % ZONE_TINTS.length]} strokeWidth={3} />
          <text x={z.x * W + 22} y={z.y * H + 46} fontSize={40} fontWeight={800} fill="#BAE6FD">{z.code}</text>
        </g>
      ))}
      {jobs.map((j) => {
        const p = pillarPosition(zones, j.pillar_code);
        const on = j.id === currentJobId;
        return (
          <g key={j.id} onClick={() => onSelectJob?.(j)} style={{ cursor: 'pointer' }}>
            <circle cx={p.x * W} cy={p.y * H} r={on ? 20 : 13} fill={statusColor(j.status)} stroke="#fff" strokeWidth={on ? 4 : 2} />
            <text x={p.x * W} y={p.y * H - 26} textAnchor="middle" fontSize={on ? 28 : 20} fontWeight={800} fill="#F1F4F8">{j.plate || j.pillar_code}</text>
          </g>
        );
      })}
      {workerPos && workerPos.floor_code === activeFloor && (() => {
        const p = pillarPosition(zones, workerPos.pillar_code);
        return <circle cx={p.x * W} cy={p.y * H} r={15} fill="#10E5A3" stroke="#fff" strokeWidth={3} />;
      })()}
    </svg>
  );
}
