import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { BuildingMap, Job } from '../shared/types';
import { pillarPosition, parsePillar } from '../shared/route';
import { clamp, statusColor } from '../lib/utils';
import type { WorkerPos } from '../lib/store';

const FLOOR_W = 12;
const FLOOR_H = 8;
const FLOOR_GAP = 1.42;

const ZONE_COLORS = ['#0F766E', '#0E7490', '#155E75', '#1D4ED8', '#4338CA', '#6D28D9'];

export interface Map3DProps {
  building: BuildingMap;
  jobs: Job[];
  currentJobId?: string | null;
  workerPos?: WorkerPos | null;
  focusFloor?: string | null;
  onFocusFloor?: (floor: string | null) => void;
  onSelectJob?: (job: Job) => void;
  height?: number;
  showFloorChips?: boolean;
  lang?: string;
}

function w2x(nx: number) { return (nx - 0.5) * FLOOR_W; }
function w2z(ny: number) { return (ny - 0.5) * FLOOR_H; }

function makeLabel(text: string, opts: { color?: string; bg?: string; border?: string; w?: number; h?: number; font?: number } = {}): THREE.Sprite {
  const cw = 256;
  const ch = 96;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d')!;
  const r = 26;
  ctx.fillStyle = opts.bg || 'rgba(11,15,20,0.82)';
  ctx.strokeStyle = opts.border || 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(6, 10, cw - 12, ch - 20, r);
  ctx.fill();
  ctx.stroke();
  ctx.font = `800 ${opts.font || 44}px -apple-system, BlinkMacSystemFont, "Noto Sans KR", sans-serif`;
  ctx.fillStyle = opts.color || '#F2F6FA';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cw / 2, ch / 2 + 2, cw - 28);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set((opts.w || 1.7), (opts.h || 0.64), 1);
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

interface FloorVis {
  code: string;
  group: THREE.Group;
  baseY: number;
  slabMat: THREE.MeshStandardMaterial;
  zoneMats: THREE.MeshStandardMaterial[];
  fill: number;
}

interface PinVis {
  jobId: string;
  mesh: THREE.Mesh;
  ring?: THREE.Mesh;
  baseScale: number;
}

export function Map3D(props: Map3DProps) {
  const { building, jobs, currentJobId, workerPos, focusFloor, onFocusFloor, onSelectJob, height = 360, showFloorChips = true } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'pending' | 'webgl' | 'canvas2d'>('pending');
  const [webglError, setWebglError] = useState<string | null>(null);

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const contentRef = useRef<THREE.Group | null>(null);
  const floorsRef = useRef<FloorVis[]>([]);
  const pinsRef = useRef<PinVis[]>([]);
  const routePointsRef = useRef<THREE.Vector3[]>([]);
  const workerRef = useRef<THREE.Group | null>(null);
  const focusRef = useRef<string | null>(null);
  const currentJobRef = useRef<string | null>(null);
  const callbacks = useRef({ onFocusFloor, onSelectJob });
  callbacks.current = { onFocusFloor, onSelectJob };

  const orbit = useRef({ theta: -0.72, phi: 0.98, radius: 19.5, targetY: 2.2, tx: 0, tRange: 19.5, tTargetY: 2.2 });
  const pointer = useRef({ down: false, moved: false, x: 0, y: 0, startX: 0, startY: 0, pinch: 0, pointers: new Map<number, { x: number; y: number }>(), count: 0 });

  focusRef.current = focusFloor ?? null;
  currentJobRef.current = currentJobId ?? null;

  const floorsSorted = [...building.floors].sort((a, b) => a.level_order - b.level_order);
  const floorIndex = (code: string) => Math.max(0, floorsSorted.findIndex((f) => f.code === code));

  // ── init WebGL once ─────────────────────────────────────────────────────
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(wrap.clientWidth || 360, height, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = `${height}px`;
      wrap.appendChild(renderer.domElement);
    } catch (e: any) {
      setWebglError(String(e?.message || e));
      setMode('canvas2d');
      return;
    }
    rendererRef.current = renderer;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, (wrap.clientWidth || 360) / height, 0.1, 200);
    sceneRef.current = scene;
    cameraRef.current = camera;

    const hemi = new THREE.HemisphereLight(0xbfe9ff, 0x0a1017, 1.1);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 1.3);
    dir.position.set(9, 16, 8);
    scene.add(dir);
    const cyan = new THREE.PointLight(0x22d3ee, 30, 30);
    cyan.position.set(-8, 6, -6);
    scene.add(cyan);
    const green = new THREE.PointLight(0x22c55e, 26, 28);
    green.position.set(8, 4, 7);
    scene.add(green);

    const content = new THREE.Group();
    scene.add(content);
    contentRef.current = content;

    // pointer / camera controls
    const el = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      el.setPointerCapture?.(e.pointerId);
      pointer.current.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      pointer.current.count = pointer.current.pointers.size;
      if (pointer.current.count === 1) {
        pointer.current.down = true;
        pointer.current.moved = false;
        pointer.current.startX = e.clientX;
        pointer.current.startY = e.clientY;
        pointer.current.x = e.clientX;
        pointer.current.y = e.clientY;
      } else if (pointer.current.count === 2) {
        const pts = [...pointer.current.pointers.values()];
        pointer.current.pinch = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        pointer.current.moved = true;
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!pointer.current.pointers.has(e.pointerId)) return;
      pointer.current.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointer.current.count === 2) {
        const pts = [...pointer.current.pointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (pointer.current.pinch > 0) {
          orbit.current.tRange = clamp(orbit.current.tRange * (pointer.current.pinch / Math.max(1, d)), 8, 32);
        }
        pointer.current.pinch = d;
        return;
      }
      if (!pointer.current.down) return;
      const dx = e.clientX - pointer.current.x;
      const dy = e.clientY - pointer.current.y;
      pointer.current.x = e.clientX;
      pointer.current.y = e.clientY;
      if (Math.hypot(e.clientX - pointer.current.startX, e.clientY - pointer.current.startY) > 6) pointer.current.moved = true;
      if (pointer.current.moved) {
        orbit.current.theta -= dx * 0.0085;
        orbit.current.phi = clamp(orbit.current.phi - dy * 0.0065, 0.22, 1.42);
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      const wasTap = pointer.current.down && !pointer.current.moved && pointer.current.count === 1;
      pointer.current.pointers.delete(e.pointerId);
      pointer.current.count = pointer.current.pointers.size;
      if (pointer.current.count === 0) pointer.current.down = false;
      if (!wasTap) return;
      // raycast tap → pin or floor
      const rect = el.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
      const hits = ray.intersectObjects(content.children, true);
      for (const h of hits) {
        const ud: any = h.object.userData;
        if (ud?.type === 'pin') {
          const job = jobs.find((j) => j.id === ud.jobId);
          if (job && callbacks.current.onSelectJob) { callbacks.current.onSelectJob(job); return; }
          if (job) { callbacks.current.onFocusFloor?.(job.floor_code); return; }
        }
      }
      for (const h of hits) {
        const ud: any = h.object.userData;
        if (ud?.type === 'slab' || ud?.type === 'zone') {
          const code = ud.floor as string;
          callbacks.current.onFocusFloor?.(focusRef.current === code ? null : code);
          return;
        }
      }
    };
    const onPointerCancel = (e: PointerEvent) => {
      pointer.current.pointers.delete(e.pointerId);
      pointer.current.count = pointer.current.pointers.size;
      pointer.current.down = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      orbit.current.tRange = clamp(orbit.current.tRange * (1 + e.deltaY * 0.0012), 8, 32);
    };
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerCancel);
    el.addEventListener('wheel', onWheel, { passive: false });

    const ro = new ResizeObserver(() => {
      const w = wrap.clientWidth || 360;
      renderer!.setSize(w, height, false);
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
    });
    ro.observe(wrap);

    let raf = 0;
    const t0 = performance.now();
    const loop = () => {
      const t = (performance.now() - t0) / 1000;
      const o = orbit.current;
      const focused = focusRef.current;
      o.radius += (o.tRange - o.radius) * 0.08;
      if (focused) {
        o.phi += (0.86 - o.phi) * 0.012;
      } else {
        o.theta += 0.0008;
      }
      // camera spherical
      const fy = o.targetY;
      const cx = o.radius * Math.sin(o.phi) * Math.sin(o.theta);
      const cy = fy + o.radius * Math.cos(o.phi);
      const cz = o.radius * Math.sin(o.phi) * Math.cos(o.theta);
      camera.position.set(cx, cy, cz);
      camera.lookAt(o.tx, fy, 0);

      // floor focus animation
      let targetFloorY = 2.2;
      for (const f of floorsRef.current) {
        const isFocus = !focused || f.code === focused;
        const targetLift = focused && f.code === focused ? 0.85 : 0;
        f.group.position.y += ((f.baseY + targetLift) - f.group.position.y) * 0.12;
        if (focused && f.code === focused) targetFloorY = f.baseY + 0.85 + 0.6;
        const targetOpacity = isFocus ? 0.88 : 0.18;
        f.slabMat.opacity += (targetOpacity - f.slabMat.opacity) * 0.12;
        for (const m of f.zoneMats) m.opacity += ((isFocus ? 0.5 : 0.1) - m.opacity) * 0.12;
      }
      o.targetY += (targetFloorY - o.targetY) * 0.08;

      // pulse next pin + worker dot
      const s = 1 + Math.sin(t * 4) * 0.12;
      for (const p of pinsRef.current) {
        if (p.jobId === currentJobRef.current) {
          p.mesh.scale.setScalar(s * 1.15);
          if (p.ring) { p.ring.scale.setScalar(1 + ((t * 1.6) % 1) * 1.6); (p.ring.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - ((t * 1.6) % 1)); }
        }
      }
      if (workerRef.current) {
        workerRef.current.scale.setScalar(1 + Math.sin(t * 5) * 0.1);
        workerRef.current.rotation.y = t * 1.2;
      }
      renderer!.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    setMode('webgl');
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerCancel);
      el.removeEventListener('wheel', onWheel);
      try { renderer!.dispose(); } catch { /* ignore */ }
      if (el.parentElement) el.parentElement.removeChild(el);
      rendererRef.current = null;
      sceneRef.current = null;
      // clear content refs
      floorsRef.current = [];
      pinsRef.current = [];
      workerRef.current = null;
      routePointsRef.current = [];
      contentRef.current = null;
    };
  }, [height]);

  // ── build scene content when data changes ────────────────────────────────
  useEffect(() => {
    if (mode !== 'webgl') return;
    const content = contentRef.current;
    if (!content) return;
    // clear previous
    for (const child of [...content.children]) {
      content.remove(child);
      disposeObject(child);
    }
    floorsRef.current = [];
    pinsRef.current = [];
    workerRef.current = null;
    routePointsRef.current = [];

    const zonesByFloor: Record<string, typeof building.floors[number]['zones']> = {};
    for (const f of building.floors) zonesByFloor[f.code] = f.zones;

    floorsSorted.forEach((floor, idx) => {
      const baseY = idx * FLOOR_GAP;
      const group = new THREE.Group();
      group.position.y = baseY;
      const slabMat = new THREE.MeshStandardMaterial({
        color: 0x131c27, roughness: 0.82, metalness: 0.15, transparent: true, opacity: 0.88,
      });
      const slab = new THREE.Mesh(new THREE.BoxGeometry(FLOOR_W + 0.7, 0.22, FLOOR_H + 0.7), slabMat);
      slab.position.y = -0.13;
      slab.userData = { type: 'slab', floor: floor.code };
      group.add(slab);
      // slab outline
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(FLOOR_W + 0.7, 0.22, FLOOR_H + 0.7)),
        new THREE.LineBasicMaterial({ color: 0x2a3a4d, transparent: true, opacity: 0.9 }),
      );
      edges.position.y = -0.13;
      group.add(edges);

      // floor label on the left edge
      const fl = makeLabel(floor.code, { color: '#22D3EE', border: 'rgba(34,211,238,0.55)', w: 1.05, h: 0.44, font: 48, bg: 'rgba(11,15,20,0.9)' });
      fl.position.set(-FLOOR_W / 2 - 0.75, 0.55, 0);
      group.add(fl);

      const zoneMats: THREE.MeshStandardMaterial[] = [];
      floor.zones.forEach((z, zi) => {
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(ZONE_COLORS[zi % ZONE_COLORS.length]), transparent: true, opacity: 0.5,
          roughness: 0.7, metalness: 0.05, emissive: new THREE.Color(ZONE_COLORS[zi % ZONE_COLORS.length]), emissiveIntensity: 0.12,
        });
        const plane = new THREE.Mesh(new THREE.BoxGeometry(z.w * FLOOR_W, 0.05, z.h * FLOOR_H), mat);
        plane.position.set(w2x(z.x + z.w / 2), 0.0, w2z(z.y + z.h / 2));
        plane.userData = { type: 'zone', floor: floor.code, zone: z.code };
        group.add(plane);
        zoneMats.push(mat);
        const zl = makeLabel(z.code, { color: '#E6FFFB', bg: 'rgba(8,20,26,0.55)', border: 'rgba(255,255,255,0.08)', w: 0.52, h: 0.26, font: 52 });
        zl.position.set(w2x(z.x + 0.045), 0.32, w2z(z.y + 0.055));
        group.add(zl);

        // pillar ticks (sparse visual grid along the long axis)
        const zpp = parsePillar(z.pillar_start).num;
        const zpe = parsePillar(z.pillar_end).num;
        const lo = Math.min(zpp, zpe);
        const hi = Math.max(zpp, zpe);
        const count = hi - lo + 1;
        const step = Math.max(1, Math.ceil(count / 10));
        const horizontal = z.w >= z.h;
        const tickMat = new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.5 });
        for (let pn = lo; pn <= hi; pn += step) {
          const t = count > 1 ? (pn - lo) / (count - 1) : 0.5;
          const px = horizontal ? z.x + z.w * (0.08 + 0.84 * t) : z.x + z.w * 0.5;
          const py = horizontal ? z.y + z.h * 0.5 : z.y + z.h * (0.08 + 0.84 * t);
          const tick = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.42, 0.07), tickMat);
          tick.position.set(w2x(px), 0.2, w2z(py));
          group.add(tick);
        }
      });

      // pins for this floor's cars
      const floorJobs = jobs.filter((j) => j.floor_code === floor.code);
      for (const j of floorJobs) {
        const pos = pillarPosition(floor.zones, j.pillar_code);
        const isNext = j.id === currentJobId;
        const color = isNext ? 0x22D3EE : j.status === 'done' ? 0x22C55E : j.status === 'issue' ? 0xFF5A5F : j.status === 'cant_find' ? 0xFFB020 : j.status === 'skipped' ? 0x5B6B7F : 0xE5EDF5;
        const h = isNext ? 0.95 : j.status === 'done' ? 0.42 : 0.68;
        const r = isNext ? 0.2 : 0.14;
        const pinMat = new THREE.MeshStandardMaterial({
          color, emissive: color, emissiveIntensity: isNext ? 0.9 : 0.35, roughness: 0.35, metalness: 0.2,
          transparent: true, opacity: j.status === 'done' ? 0.55 : 1,
        });
        const pin = new THREE.Mesh(new THREE.ConeGeometry(r, h, 16), pinMat);
        // Cone points up by default; rotate 180° so it points down like a map pin (tip at the floor)
        pin.rotation.z = Math.PI;
        pin.position.set(w2x(pos.x), 0.28 + h / 2, w2z(pos.y));
        pin.userData = { type: 'pin', jobId: j.id, floor: floor.code };
        group.add(pin);
        const ball = new THREE.Mesh(new THREE.SphereGeometry(r * 1.05, 14, 14), pinMat);
        ball.position.set(w2x(pos.x), 0.28 + h + r * 0.4, w2z(pos.y));
        ball.userData = { type: 'pin', jobId: j.id, floor: floor.code };
        group.add(ball);

        let ring: THREE.Mesh | undefined;
        if (isNext) {
          ring = new THREE.Mesh(
            new THREE.RingGeometry(0.28, 0.36, 32),
            new THREE.MeshBasicMaterial({ color: 0x22D3EE, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(w2x(pos.x), 0.12, w2z(pos.y));
          group.add(ring);
        }
        // label: plate or pillar code, highlighted for next car
        const labelText = isNext ? `${j.pillar_code} ${j.plate || ''}`.trim() : `${j.pillar_code}`;
        const lbl = makeLabel(labelText, {
          color: isNext ? '#0B0F14' : j.status === 'done' ? '#22C55E' : '#F2F6FA',
          bg: isNext ? '#22D3EE' : 'rgba(11,15,20,0.78)',
          border: isNext ? '#22D3EE' : j.status === 'done' ? 'rgba(34,197,94,0.4)' : 'rgba(255,255,255,0.14)',
          w: isNext ? 1.55 : 0.95, h: isNext ? 0.5 : 0.32, font: isNext ? 46 : 44,
        });
        lbl.position.set(w2x(pos.x), 0.28 + h + 0.72, w2z(pos.y));
        lbl.visible = isNext || j.status !== 'done' || floorJobs.length <= 12;
        group.add(lbl);
        pinsRef.current.push({ jobId: j.id, mesh: pin, ring, baseScale: 1 });
      }
      content.add(group);
      floorsRef.current.push({ code: floor.code, group, baseY, slabMat, zoneMats, fill: idx });
    });

    // route line through queued / in-progress / cant_find jobs in route order
    const routed = [...jobs]
      .filter((j) => j.status === 'queued' || j.status === 'in_progress' || j.status === 'cant_find')
      .sort((a, b) => a.route_order - b.route_order);
    const pts: THREE.Vector3[] = [];
    for (const j of routed) {
      const fi = floorIndex(j.floor_code);
      const zones = zonesByFloor[j.floor_code] || [];
      const pos = pillarPosition(zones, j.pillar_code);
      pts.push(new THREE.Vector3(w2x(pos.x), fi * FLOOR_GAP + 0.22, w2z(pos.y)));
    }
    if (pts.length >= 2) {
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x22D3EE, transparent: true, opacity: 0.85 }));
      content.add(line);
      const lineGlow = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x22C55E, transparent: true, opacity: 0.25 }));
      lineGlow.scale.y = 1.001;
      content.add(lineGlow);
      for (const p of pts) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshBasicMaterial({ color: 0x22D3EE }));
        dot.position.copy(p);
        content.add(dot);
      }
    }
    routePointsRef.current = pts;

    // worker position dot
    if (workerPos) {
      const fi = floorIndex(workerPos.floor_code);
      const zones = zonesByFloor[workerPos.floor_code] || [];
      const pos = pillarPosition(zones, workerPos.pillar_code);
      const wg = new THREE.Group();
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.26, 18, 18), new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 1.4 }));
      core.position.y = 0.55;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 32), new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.14;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.12, 1.6, 12), new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.35 }));
      beam.position.y = 0.85;
      wg.add(core, ring, beam);
      wg.position.set(w2x(pos.x), fi * FLOOR_GAP, w2z(pos.y));
      content.add(wg);
      workerRef.current = wg;
      // focus worker floor when no explicit focus
    }
    // camera framing
    const focusIdx = focusFloor ? floorIndex(focusFloor) : 0;
    orbit.current.targetY = focusFloor ? focusIdx * FLOOR_GAP + 1.45 : (floorsSorted.length * FLOOR_GAP) / 2 - 0.1;
    orbit.current.tRange = focusFloor ? 13.5 : 19.5;
  }, [mode, building, jobs, currentJobId, workerPos, focusFloor, floorsSorted.length]);

  // focus change → camera tRange
  useEffect(() => {
    if (mode !== 'webgl') return;
    if (focusFloor) {
      orbit.current.tRange = 13.5;
      orbit.current.tx = 0;
    } else {
      orbit.current.tRange = 19.5;
    }
  }, [focusFloor, mode]);

  const floorCounts = floorsSorted.map((f) => ({ code: f.code, count: jobs.filter((j) => j.floor_code === f.code).length }));

  if (mode === 'canvas2d') {
    return (
      <div className="relative">
        <Map2D building={building} jobs={jobs} currentJobId={currentJobId} workerPos={workerPos} focusFloor={focusFloor} height={height} lang={props.lang} />
        {showFloorChips && (
          <FloorChips floors={floorsSorted.map((f) => f.code)} counts={floorCounts} focusFloor={focusFloor} onFocusFloor={onFocusFloor} />
        )}
        {webglError ? null : null}
      </div>
    );
  }

  return (
    <div className="relative" data-testid="map3d">
      <div ref={wrapRef} className="map-canvas-wrap bg-[#0a121b] border border-line" style={{ height }} data-testid="map3d-canvas-wrap" data-renderer={mode} />
      {mode === 'pending' ? (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-muted rounded-3xl">3D…</div>
      ) : null}
      <div className="absolute top-3 left-3 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-cyan/90 bg-obsidian/70 border border-cyan/30 rounded-full px-2.5 py-1 pointer-events-none">
        <span className="w-1.5 h-1.5 rounded-full bg-cyan animate-pulse" /> 3D · B1–B{floorsSorted.length}
      </div>
      {showFloorChips && (
        <FloorChips floors={floorsSorted.map((f) => f.code)} counts={floorCounts} focusFloor={focusFloor} onFocusFloor={onFocusFloor} />
      )}
    </div>
  );
}

function FloorChips({ floors, counts, focusFloor, onFocusFloor }: {
  floors: string[]; counts: Array<{ code: string; count: number }>; focusFloor?: string | null; onFocusFloor?: (f: string | null) => void;
}) {
  return (
    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5 max-w-full overflow-x-auto no-scrollbar px-1">
      {[...floors].reverse().map((code) => {
        const c = counts.find((x) => x.code === code)?.count ?? 0;
        const active = focusFloor === code;
        return (
          <button
            key={code}
            data-testid={`floor-chip-${code}`}
            onClick={(e) => { e.stopPropagation(); onFocusFloor?.(active ? null : code); }}
            className={`min-w-[52px] px-2.5 py-1.5 rounded-xl text-xs font-extrabold border transition ${active ? 'bg-cyan text-obsidian border-cyan' : 'bg-obsidian/80 text-ink border-line hover:border-cyan/50'}`}
          >
            {code}<span className={`ml-1 text-[10px] ${active ? 'text-obsidian/70' : 'text-muted'}`}>{c}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Isometric Canvas-2D fallback for devices without WebGL. Same geometry, no GPU needed. */
function Map2D({ building, jobs, currentJobId, workerPos, focusFloor, height = 360 }: {
  building: BuildingMap; jobs: Job[]; currentJobId?: string | null; workerPos?: WorkerPos | null;
  focusFloor?: string | null; height?: number; lang?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 360;
    canvas.width = w * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, height);
    const floors = [...building.floors].sort((a, b) => a.level_order - b.level_order);
    const idxOf = (code: string) => floors.findIndex((f) => f.code === code);
    const sx = w * 0.052;
    const sy = w * 0.024;
    const cx = w / 2;
    const baseCy = height - 62;
    const iso = (nx: number, ny: number, fi: number) => {
      const yOff = fi * 46 + (focusFloor && floors[fi]?.code === focusFloor ? 26 : 0);
      return { x: cx + (nx - 0.5) * 12 * sx + (0.5 - ny) * 8 * sx * 0.55, y: baseCy - yOff + (nx - 0.5) * 8 * sy + (ny - 0.5) * 4 * sy - (focusFloor && floors[fi]?.code === focusFloor ? 10 : 0) };
    };
    floors.forEach((floor, fi) => {
      const dim = !!focusFloor && focusFloor !== floor.code;
      ctx.globalAlpha = dim ? 0.28 : 1;
      // slab
      const c = [iso(0, 0, fi), iso(1, 0, fi), iso(1, 1, fi), iso(0, 1, fi)];
      ctx.beginPath();
      ctx.moveTo(c[0].x, c[0].y); for (const p of c.slice(1)) ctx.lineTo(p.x, p.y); ctx.closePath();
      ctx.fillStyle = '#131c27'; ctx.fill();
      ctx.strokeStyle = focusFloor === floor.code ? '#22D3EE' : '#2a3a4d'; ctx.lineWidth = focusFloor === floor.code ? 2 : 1; ctx.stroke();
      // zones
      floor.zones.forEach((z, zi) => {
        const p = [iso(z.x, z.y, fi), iso(z.x + z.w, z.y, fi), iso(z.x + z.w, z.y + z.h, fi), iso(z.x, z.y + z.h, fi)];
        ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y); for (const q of p.slice(1)) ctx.lineTo(q.x, q.y); ctx.closePath();
        ctx.fillStyle = ZONE_COLORS[zi % ZONE_COLORS.length] + (dim ? '22' : '88'); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; ctx.stroke();
        const cen = iso(z.x + 0.06, z.y + 0.12, fi);
        ctx.fillStyle = 'rgba(230,255,251,0.85)'; ctx.font = '700 11px -apple-system, sans-serif'; ctx.fillText(z.code, cen.x, cen.y);
      });
      // floor label
      const fl = iso(-0.06, 0.5, fi);
      ctx.fillStyle = '#22D3EE'; ctx.font = '800 13px -apple-system, sans-serif'; ctx.textAlign = 'right'; ctx.fillText(floor.code, fl.x - 8, fl.y);
      ctx.textAlign = 'left';
      // route
      const routed = jobs.filter((j) => j.floor_code === floor.code && j.status !== 'done' && j.status !== 'skipped').sort((a, b) => a.route_order - b.route_order);
      if (routed.length > 1) {
        ctx.beginPath();
        routed.forEach((j, i) => {
          const pos = pillarPosition(floor.zones, j.pillar_code);
          const pt = iso(pos.x, pos.y, fi);
          if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
        });
        ctx.strokeStyle = 'rgba(34,211,238,0.85)'; ctx.lineWidth = 2; ctx.stroke();
      }
      jobs.filter((j) => j.floor_code === floor.code).forEach((j) => {
        const pos = pillarPosition(floor.zones, j.pillar_code);
        const pt = iso(pos.x, pos.y, fi);
        const isNext = j.id === currentJobId;
        ctx.beginPath(); ctx.arc(pt.x, pt.y - 4, isNext ? 6 : 4, 0, Math.PI * 2);
        ctx.fillStyle = isNext ? '#22D3EE' : statusColor(j.status); ctx.fill();
        if (isNext) { ctx.strokeStyle = '#22D3EE'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(pt.x, pt.y - 4, 10, 0, Math.PI * 2); ctx.stroke(); }
        if (isNext || j.status === 'queued') {
          ctx.fillStyle = isNext ? '#0B0F14' : 'rgba(242,246,250,0.85)'; ctx.font = '700 10px -apple-system, sans-serif';
          const label = `${j.pillar_code}${j.plate ? ' ' + j.plate : ''}`;
          const tw = ctx.measureText(label).width + 8;
          ctx.fillStyle = isNext ? '#22D3EE' : 'rgba(11,15,20,0.8)';
          ctx.beginPath(); ctx.roundRect(pt.x - tw / 2, pt.y - 24, tw, 14, 5); ctx.fill();
          ctx.fillStyle = isNext ? '#0B0F14' : '#F2F6FA'; ctx.fillText(label, pt.x - tw / 2 + 4, pt.y - 13.5);
        }
      });
    });
    if (workerPos) {
      const fi = idxOf(workerPos.floor_code);
      if (fi >= 0) {
        const floor = floors[fi];
        const pos = pillarPosition(floor.zones, workerPos.pillar_code);
        const pt = iso(pos.x, pos.y, fi);
        ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(pt.x, pt.y - 6, 8, 0, Math.PI * 2); ctx.fillStyle = 'rgba(34,211,238,0.25)'; ctx.fill();
        ctx.beginPath(); ctx.arc(pt.x, pt.y - 6, 4, 0, Math.PI * 2); ctx.fillStyle = '#22D3EE'; ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }, [building, jobs, currentJobId, workerPos, focusFloor, height]);
  return <canvas ref={ref} className="w-full rounded-3xl border border-line bg-[#0a121b]" style={{ height }} data-testid="map2d-fallback" />;
}
