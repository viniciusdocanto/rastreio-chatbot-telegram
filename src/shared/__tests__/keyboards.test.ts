import { describe, it, expect } from 'vitest';
import {
  buildTrackingListKeyboard,
  buildTrackingActionsKeyboard,
  parseCallbackData,
} from '../keyboards';

describe('keyboards', () => {
  it('should build one inline button per tracking item with callback_data within 64 bytes', () => {
    const markup = buildTrackingListKeyboard([
      { code: 'AA123456789BR', description: 'encomenda teste' },
      { code: 'BB987654321BR', description: null },
    ]);

    expect(markup.inline_keyboard).toHaveLength(2);
    expect(markup.inline_keyboard[0][0]).toEqual({
      text: '📦 encomenda teste (AA123456789BR)',
      callback_data: 'track:AA123456789BR',
    });
    expect(markup.inline_keyboard[1][0]).toEqual({
      text: '📦 BB987654321BR',
      callback_data: 'track:BB987654321BR',
    });
    expect(Buffer.byteLength(markup.inline_keyboard[0][0].callback_data || '')).toBeLessThanOrEqual(64);
  });

  it('should build track and remove action buttons', () => {
    const markup = buildTrackingActionsKeyboard('aa123456789br');

    expect(markup.inline_keyboard).toHaveLength(1);
    expect(markup.inline_keyboard[0]).toEqual([
      { text: '🔄 Atualizar', callback_data: 'track:AA123456789BR' },
      { text: '🗑️ Remover', callback_data: 'remove:AA123456789BR' },
    ]);
  });

  it('should parse valid callback_data and reject invalid ones', () => {
    expect(parseCallbackData('track:AA123456789BR')).toEqual({
      action: 'track',
      code: 'AA123456789BR',
    });
    expect(parseCallbackData('remove:aa123456789br')).toEqual({
      action: 'remove',
      code: 'AA123456789BR',
    });
    expect(parseCallbackData('track:INVALIDO')).toBeNull();
    expect(parseCallbackData('unknown:AA123456789BR')).toBeNull();
    expect(parseCallbackData(undefined)).toBeNull();
  });

  it('should reject callback_data with extra text after the code', () => {
    expect(parseCallbackData('track:AA123456789BR texto extra')).toBeNull();
    expect(parseCallbackData('remove:AA123456789BR texto extra')).toBeNull();
  });

  it('should not split surrogate pairs when truncating long descriptions', () => {
    const markup = buildTrackingListKeyboard([
      { code: 'AA123456789BR', description: '📦'.repeat(45) },
    ]);

    const label = markup.inline_keyboard[0][0].text || '';
    expect(label).toContain('...');
    expect(label).not.toContain('\uFFFD');
  });

  it('should cap the tracking list at the Telegram limit of 100 inline buttons', () => {
    const tracks = Array.from({ length: 130 }, (_, i) => ({
      code: `AA${String(i).padStart(9, '0')}BR`,
    }));

    const markup = buildTrackingListKeyboard(tracks);

    expect(markup.inline_keyboard).toHaveLength(100);
  });
});
