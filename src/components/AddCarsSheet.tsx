import React from 'react';
import { useApp } from '../lib/store';
import { Sheet } from './ui';
import { ParsePanel } from './ParsePanel';

/** v3.0.14 — "+ Mashina qo'shish": paste the boss's next batch and APPEND it to today's shift
 *  (or create today's shift when there is none yet). Existing done cars are never reset. */
export function AddCarsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, shift, jobs, session } = useApp();
  const hasActiveShift = !!shift && jobs.length > 0;
  return (
    <Sheet open={open} onClose={onClose} title={hasActiveShift ? t('append.mode_title') : t('today.paste_dispatch')} maxW="max-w-xl">
      <div data-testid="add-cars-sheet">
        {hasActiveShift && shift ? (
          <ParsePanel
            mode="append"
            shiftId={shift.id}
            onSaved={() => onClose()}
          />
        ) : (
          <ParsePanel onSaved={() => onClose()} />
        )}
        {session?.demo && !hasActiveShift ? null : null}
      </div>
    </Sheet>
  );
}
