import { describe, expect, it } from 'vitest';
import { generateEmailCode, isAccountDeleteConfirm, normaliseEmail, signTgOpenPayload, tgOpenUrl, verifyTgOpenSig } from '../worker/src/index';
import { MESSAGES } from '../src/i18n/messages';

describe('v3.0.13 — Email 6-digit verification codes', () => {
  it('normalises and validates real email addresses', () => {
    expect(normaliseEmail('  Ali.Test@Gmail.COM ')).toBe('ali.test@gmail.com');
    expect(normaliseEmail('not-an-email')).toBeNull();
    expect(normaliseEmail('')).toBeNull();
    expect(normaliseEmail('a@b')).toBeNull();
    expect(normaliseEmail('x@login.nightops.app')).toBeNull(); // synthetic placeholder is never a linkable email
  });

  it('generates exactly six digits', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateEmailCode();
      expect(code).toMatch(/^\d{6}$/);
    }
  });

  it('has both Korean and Uzbek copy for the Email sign-in and link flows', () => {
    for (const lang of ['ko', 'uz'] as const) {
      for (const key of ['auth.email', 'auth.email_title', 'me.email_link_title', 'me.email_code_ph', 'me.email_taken'] as const) {
        expect(MESSAGES[lang][key as keyof typeof MESSAGES[typeof lang]]?.length).toBeGreaterThan(2);
      }
    }
  });
});

describe('v3.0.13 — Delete Account confirmation', () => {
  it('requires the real account email when one exists', () => {
    expect(isAccountDeleteConfirm('ali@example.com', 'ali@example.com')).toBe(true);
    expect(isAccountDeleteConfirm('  ALI@Example.com ', 'ali@example.com')).toBe(true);
    expect(isAccountDeleteConfirm('delete', 'ali@example.com')).toBe(false);
    expect(isAccountDeleteConfirm('', 'ali@example.com')).toBe(false);
  });

  it('accepts O‘CHIRISH / O\'CHIRISH / 삭제 for provider-only accounts (placeholder email)', () => {
    for (const word of ['OʻCHIRISH', 'O‘chirish', "o'chirish", 'DELETE', '삭제', ' ochirish ']) {
      expect(isAccountDeleteConfirm(word, '')).toBe(true);
    }
    expect(isAccountDeleteConfirm('yes', '')).toBe(false);
  });
});

describe('v3.0.13 — Telegram app-open one-time handoff tokens', () => {
  it('signs a payload that verifies only with the right secret', async () => {
    const payload = 'us_demo.1797740000000.abc123';
    const sig = await signTgOpenPayload('secret-a', payload);
    expect(sig).toMatch(/^[0-9a-f]{32}$/);
    expect(await verifyTgOpenSig('secret-a', payload, sig)).toBe(true);
    expect(await verifyTgOpenSig('secret-b', payload, sig)).toBe(false);
    expect(await verifyTgOpenSig('secret-a', payload + 'x', sig)).toBe(false);
    expect(await verifyTgOpenSig('', payload, sig)).toBe(false);
  });

  it('builds the https app URL with ?tg_open= encoding', () => {
    const url = tgOpenUrl('https://nightops.useclasspilot.com/', 'us_1.123.abc.sig');
    expect(url).toBe('https://nightops.useclasspilot.com/?tg_open=us_1.123.abc.sig');
  });
});
