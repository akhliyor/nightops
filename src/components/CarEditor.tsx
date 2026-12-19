import React, { useEffect, useState } from 'react';
import { useApp } from '../lib/store';
import type { Vehicle } from '../shared/types';
import { Sheet } from './ui';
import { cls } from '../lib/utils';
import { normalizePlate } from '../shared/parser';

const MODEL_CHIPS = ['BMW 5', 'Grandeur', 'Sonata', 'K5', 'Avante', 'G80', 'Tesla Y', 'SUV', 'Truck'];
const COLOR_KEYS: Array<{ ko: string; key: string; hex: string }> = [
  { ko: '검은색', key: 'cars.color_black', hex: '#111827' },
  { ko: '흰색', key: 'cars.color_white', hex: '#F8FAFC' },
  { ko: '은색', key: 'cars.color_silver', hex: '#CBD5E1' },
  { ko: '회색', key: 'cars.color_grey', hex: '#64748B' },
  { ko: '파란색', key: 'cars.color_blue', hex: '#3B82F6' },
  { ko: '빨간색', key: 'cars.color_red', hex: '#EF4444' },
];
const NOTE_CHIPS = ['엘리베이터 옆', '램프 근처', '기둥 가림', '작은 차', '차 키 있음'];

export function CarEditor({ open, onClose, vehicle, defaultPlate, onSaved }: {
  open: boolean; onClose: () => void; vehicle?: Partial<Vehicle> | null; defaultPlate?: string;
  onSaved?: (v: Vehicle) => void;
}) {
  const { t, saveVehicle, showToast } = useApp();
  const [plate, setPlate] = useState('');
  const [model, setModel] = useState('');
  const [color, setColor] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPlate(vehicle?.plate_display || defaultPlate || '');
    setModel(vehicle?.model || '');
    setColor(vehicle?.color || '');
    setNotes(vehicle?.notes || '');
    setErr(null);
  }, [open, vehicle, defaultPlate]);

  const save = async () => {
    if (!plate.trim()) { setErr(t('cars.plate_required')); return; }
    const np = normalizePlate(plate);
    const v = await saveVehicle({
      ...(vehicle?.id ? { id: vehicle.id } : {}),
      plate_display: np.display,
      plate_key: np.key,
      model: model.trim(),
      color: color.trim(),
      notes: notes.trim(),
    });
    showToast(t('cars.saved'));
    onSaved?.(v);
    onClose();
  };

  const appendNote = (chip: string) => {
    setNotes((prev) => (prev.includes(chip) ? prev : prev ? `${prev} · ${chip}` : chip));
  };

  return (
    <Sheet open={open} onClose={onClose} title={vehicle?.id ? t('cars.edit') : t('cars.add')}>
      <div className="space-y-4">
        <div>
          <label className="label block mb-1.5">{t('cars.plate')}</label>
          <input
            className="field text-xl font-extrabold tracking-wide"
            data-testid="car-plate-input"
            placeholder={t('cars.plate_ph')}
            value={plate}
            onChange={(e) => setPlate(e.target.value)}
            autoFocus
          />
        </div>
        <div>
          <label className="label block mb-1.5">{t('cars.model')}</label>
          <input
            className="field"
            data-testid="car-model-input"
            placeholder={t('cars.model_ph')}
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
          <div className="flex flex-wrap gap-1.5 mt-2">
            {MODEL_CHIPS.map((m) => (
              <button key={m} onClick={() => setModel(m)} className={cls('rounded-full px-3 py-1.5 text-xs font-semibold border', model === m ? 'bg-accent/20 border-accent/60 text-route' : 'bg-inset border-hairline text-ink2')}>{m}</button>
            ))}
          </div>
        </div>
        <div>
          <label className="label block mb-1.5">{t('cars.color')}</label>
          <div className="flex flex-wrap gap-2">
            {COLOR_KEYS.map((c) => (
              <button
                key={c.key}
                onClick={() => setColor(c.ko)}
                className={cls('flex items-center gap-1.5 rounded-full pl-1.5 pr-3 py-1.5 text-xs font-semibold border', color === c.ko ? 'border-accent/70 bg-accent/10 text-route' : 'border-hairline bg-inset text-ink')}
              >
                <span className="w-4 h-4 rounded-full border border-white/20" style={{ background: c.hex }} />
                {t(c.key as any)}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label block mb-1.5">{t('cars.notes')}</label>
          <input
            className="field"
            data-testid="car-notes-input"
            placeholder={t('cars.notes_ph')}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <div className="flex flex-wrap gap-1.5 mt-2">
            {NOTE_CHIPS.map((n) => (
              <button key={n} onClick={() => appendNote(n)} className="rounded-full px-3 py-1.5 text-xs font-semibold border bg-inset border-hairline text-ink2">{n}</button>
            ))}
          </div>
        </div>
        {err && <p className="text-bad text-sm">{err}</p>}
        <div className="flex gap-2 pt-1">
          <button className="btn-quiet flex-1" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn-primary flex-[1.4]" data-testid="car-save" onClick={save}>{t('cars.save')}</button>
        </div>
      </div>
    </Sheet>
  );
}
