import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BuildingMap, Zone } from '../shared/types';
import { defaultZones } from '../shared/catalog';
import { useApp } from '../lib/store';
import { clamp, cls } from '../lib/utils';

const ZONE_TINT = ['bg-teal-600/40 border-teal-400/60', 'bg-accent-700/40 border-accent-400/60', 'bg-sky-700/40 border-sky-400/60', 'bg-blue-700/40 border-blue-400/60', 'bg-indigo-700/40 border-indigo-400/60', 'bg-route-700/40 border-route-400/60'];

export function Calibrator({ building, onClose }: { building: BuildingMap; onClose: () => void }) {
  const { t, lang, saveCalibration } = useApp();
  const floors = building.floors;
  const [floorCode, setFloorCode] = useState(floors[floors.length - 1]?.code ?? 'B1');
  const floor = floors.find((f) => f.code === floorCode) ?? floors[0];
  const [zones, setZones] = useState<Zone[]>(() => JSON.parse(JSON.stringify(floor?.zones ?? defaultZones())));
  const [saving, setSaving] = useState(false);
  const boardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ code: string; mode: 'move' | 'resize'; startX: number; startY: number; z: Zone; rect: DOMRect } | null>(null);

  useEffect(() => {
    const f = floors.find((x) => x.code === floorCode);
    setZones(JSON.parse(JSON.stringify(f?.zones ?? defaultZones())));
  }, [floorCode, floors]);

  const onPointerDown = (e: React.PointerEvent, z: Zone, mode: 'move' | 'resize') => {
    e.preventDefault();
    e.stopPropagation();
    const rect = boardRef.current!.getBoundingClientRect();
    dragRef.current = { code: z.code, mode, startX: e.clientX, startY: e.clientY, z: { ...z }, rect };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / d.rect.width;
    const dy = (e.clientY - d.startY) / d.rect.height;
    setZones((prev) => prev.map((z) => {
      if (z.code !== d.code) return z;
      if (d.mode === 'move') {
        return { ...z, x: clamp(d.z.x + dx, 0, 1 - z.w), y: clamp(d.z.y + dy, 0, 1 - z.h) };
      }
      return { ...z, w: clamp(d.z.w + dx, 0.1, 1 - z.x), h: clamp(d.z.h + dy, 0.1, 1 - z.y) };
    }));
  };
  const onPointerUp = () => { dragRef.current = null; };

  const updateField = (code: string, field: 'pillar_start' | 'pillar_end', value: string) => {
    setZones((prev) => prev.map((z) => (z.code === code ? { ...z, [field]: value.toUpperCase() } : z)));
  };

  const save = async () => {
    setSaving(true);
    await saveCalibration(floorCode, zones);
    setSaving(false);
    onClose();
  };

  const sortedZones = useMemo(() => [...zones].sort((a, b) => a.sort_order - b.sort_order), [zones]);

  if (!floor) return null;

  return (
    <div className="fixed inset-0 z-[90] bg-canvas/95 backdrop-blur-md overflow-y-auto no-scrollbar">
      <div className="max-w-3xl mx-auto p-4 pb-28 safe-top">
        <div className="flex items-center justify-between mb-3 sticky top-0 z-10 py-2 bg-canvas/90">
          <div>
            <div className="text-[12px] font-semibold text-route">{t('bld.calibrating')}</div>
            <h2 className="text-xl font-bold">{building.name_ko || building.name}</h2>
          </div>
          <button className="btn-quiet" onClick={onClose} data-testid="calibrator-close">{t('common.close')}</button>
        </div>

        <div className="flex gap-2 mb-3 overflow-x-auto no-scrollbar">
          {[...floors].reverse().map((f) => (
            <button
              key={f.code}
              data-testid={`cal-floor-${f.code}`}
              onClick={() => setFloorCode(f.code)}
              className={cls('min-h-[44px] rounded-btn border px-4 text-[13px] font-semibold', floorCode === f.code ? 'border-accent bg-accent text-white' : 'border-hairline bg-inset text-ink')}
            >
              {f.code}
            </button>
          ))}
        </div>

        <p className="text-sm text-ink2 mb-3">{t('bld.drag_hint')}</p>

        <div
          ref={boardRef}
          className="relative w-full rounded-3xl border border-hairline bg-[#0d141d] overflow-hidden select-none touch-none"
          style={{ aspectRatio: '3 / 2', backgroundImage: 'linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px)', backgroundSize: '8% 8%' }}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          data-testid="calibrator-board"
        >
          {sortedZones.map((z, i) => (
            <div
              key={z.code}
              data-testid={`cal-zone-${z.code}`}
              className={cls('absolute rounded-xl border-2 backdrop-blur-[1px] cursor-grab active:cursor-grabbing flex items-start justify-start', ZONE_TINT[i % ZONE_TINT.length])}
              style={{ left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.w * 100}%`, height: `${z.h * 100}%`, touchAction: 'none' }}
              onPointerDown={(e) => onPointerDown(e, z, 'move')}
            >
              <span className="m-1.5 px-2 py-0.5 rounded-lg bg-[#0d141d]/85 text-sm font-bold text-white pointer-events-none">{z.code}</span>
              <span className="absolute bottom-1 left-2 text-[10px] font-semibold text-white/80 pointer-events-none">{z.pillar_start}–{z.pillar_end}</span>
              <div
                role="button"
                className="absolute -right-3 -bottom-3 grid h-11 w-11 cursor-nwse-resize place-items-center"
                onPointerDown={(e) => onPointerDown(e, z, 'resize')}
                aria-label={lang === 'ko' ? `${z.code} 구역 크기 조절` : `${z.code} zonasini o‘lchash`}
              >
                <span className="block h-8 w-8 rounded-full border-2 border-canvas bg-accent pointer-events-none" aria-hidden />
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2">
          {sortedZones.map((z) => (
            <div key={z.code} className="card-inset p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="font-bold text-route">{z.code}</span>
                <span className="text-[10px] text-ink2 tabular">{Math.round(z.x * 100)},{Math.round(z.y * 100)} · {Math.round(z.w * 100)}×{Math.round(z.h * 100)}</span>
              </div>
              <label className="label block mb-1">{t('bld.pillar_range')}</label>
              <div className="flex gap-1.5">
                <input className="field !min-h-[44px] !px-2" aria-label={`${z.code} ${t('bld.pillar_range')} start`} value={z.pillar_start} onChange={(e) => updateField(z.code, 'pillar_start', e.target.value)} />
                <input className="field !min-h-[44px] !px-2" aria-label={`${z.code} ${t('bld.pillar_range')} end`} value={z.pillar_end} onChange={(e) => updateField(z.code, 'pillar_end', e.target.value)} />
              </div>
            </div>
          ))}
        </div>

        <p className="text-xs text-ink2 mt-3">{t('bld.calibration_note')}</p>

        <div className="fixed left-0 right-0 bottom-0 p-4 glassbar border-t border-hairline safe-bottom">
          <div className="max-w-3xl mx-auto flex gap-2">
            <button className="btn-quiet flex-1" onClick={() => setZones(JSON.parse(JSON.stringify(defaultZones())))}>{t('bld.reset_zones')}</button>
            <button className="btn-primary flex-[1.4]" onClick={save} disabled={saving} data-testid="calibrator-save">
              {saving ? '…' : t('bld.save_calibration')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
