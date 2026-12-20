import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useApp } from '../lib/store';
import { deleteAccountApi } from '../lib/api';
import { Sheet } from './ui';

const PLACEHOLDER_EMAIL_SUFFIX = '@login.nightops.app';
const realEmailOf = (e?: string | null): string | null => (e && !String(e).includes(PLACEHOLDER_EMAIL_SUFFIX) ? String(e) : null);
const normWord = (s: string) => s.trim().toLowerCase().replace(/[‘’ʻ'`´]/g, "'").replace(/\s+/g, '');

/** Account termination — deletes the person across D1/R2 (identities, sessions, codes, chats, photos). */
export function DeleteAccountCard() {
  const { t, authToken, authUser, leaveAll } = useApp();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!authToken) return null;
  const real = realEmailOf(authUser?.email);
  const word = t('me.delete_word');
  const what = real || word;
  const matches = real
    ? typed.trim().toLowerCase() === real.trim().toLowerCase()
    : ['ochirish', "o'chirish", 'delete', '삭제'].includes(normWord(typed));

  const close = () => { if (!busy) { setOpen(false); setTyped(''); setErr(null); } };

  const confirm = async () => {
    if (!matches || busy) return;
    setBusy(true); setErr(null);
    try {
      await deleteAccountApi(authToken, typed.trim());
      setOpen(false);
      await leaveAll();
    } catch (e: any) {
      setErr(e?.status === 400 ? t('me.delete_confirm_label', { what }) : (e?.message || t('me.delete_error')));
      setBusy(false);
    }
  };

  return (
    <>
      <div className="card mb-3 p-4" data-testid="delete-account-card">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[14px] font-bold text-bad"><Trash2 size={14} /> {t('me.delete_account')}</div>
            <p className="t-caption mt-1 text-ink2">{t('me.delete_account_sub')}</p>
          </div>
          <button
            type="button"
            className="btn-quiet shrink-0 !min-h-[40px] !border-bad/30 !px-3 text-[12.5px] !text-bad"
            data-testid="delete-account-open"
            onClick={() => { setOpen(true); setTyped(''); setErr(null); }}
          >
            {t('me.delete_account')}
          </button>
        </div>
      </div>

      <Sheet open={open} onClose={close} title={t('me.delete_title')}>
        <div data-testid="delete-account-sheet">
          <div className="mb-3 rounded-[14px] border border-bad/30 bg-badSoft p-3 text-[13px] font-semibold leading-relaxed text-bad">
            {t('me.delete_warn')}
          </div>
          <label className="label" htmlFor="delete-account-confirm">{t('me.delete_confirm_label', { what })}</label>
          <input
            id="delete-account-confirm"
            data-testid="delete-account-confirm-input"
            className="field mb-1"
            autoComplete="off"
            placeholder={what}
            value={typed}
            onChange={(e) => { setTyped(e.target.value); setErr(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') void confirm(); }}
          />
          {err && <p className="mt-1 text-[12.5px] font-semibold text-bad" data-testid="delete-account-error">{err}</p>}
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn-quiet flex-1" data-testid="delete-account-cancel" disabled={busy} onClick={close}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn-danger flex-1"
              data-testid="delete-account-confirm-btn"
              disabled={busy || !matches}
              onClick={() => void confirm()}
            >
              <Trash2 size={14} /> {busy ? t('common.loading') : t('me.delete_confirm_btn')}
            </button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
