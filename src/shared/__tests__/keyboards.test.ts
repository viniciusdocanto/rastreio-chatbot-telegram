import { describe, it, expect } from 'vitest';
import {
  buildTrackingListKeyboard,
  buildTrackingActionsKeyboard,
  parseCallbackData,
} from '../keyboards';

describe('keyboards', () => {
  it('should build one inline button per tracking item with callback_data within 64 bytes', () => {
    const markup = buildTrackingListKeyboard([
      { code: 'NN331583959BR', description: 'relogio termometro' },
      { code: 'NN331581330BR', description: null },
    ]);

    expect(markup.inline_keyboard).toHaveLength(2);
    expect(markup.inline_keyboard[0][0]).toEqual({
      text: '📦 relogio termometro (NN331583959BR)',
      callback_data: 'track:NN331583959BR',
    });
    expect(markup.inline_keyboard[1][0]).toEqual({
      text: '📦 NN331581330BR',
      callback_data: 'track:NN331581330BR',
    });
    expect(Buffer.byteLength(markup.inline_keyboard[0][0].callback_data || '')).toBeLessThanOrEqual(64);
  });

  it('should build track and remove action buttons', () => {
    const markup = buildTrackingActionsKeyboard('nn331583959br');

    expect(markup.inline_keyboard).toHaveLength(1);
    expect(markup.inline_keyboard[0]).toEqual([
      { text: '🔄 Atualizar', callback_data: 'track:NN331583959BR' },
      { text: '🗑️ Remover', callback_data: 'remove:NN331583959BR' },
    ]);
  });

  it('should parse valid callback_data and reject invalid ones', () => {
    expect(parseCallbackData('track:NN331583959BR')).toEqual({
      action: 'track',
      code: 'NN331583959BR',
    });
    expect(parseCallbackData('remove:nn331583959br')).toEqual({
      action: 'remove',
      code: 'NN331583959BR',
    });
    expect(parseCallbackData('track:INVALIDO')).toBeNull();
    expect(parseCallbackData('unknown:NN331583959BR')).toBeNull();
    expect(parseCallbackData(undefined)).toBeNull();
  });

  it('should reject callback_data with extra text after the code', () => {
    expect(parseCallbackData('track:NN331583959BR texto extra')).toBeNull();
    expect(parseCallbackData('remove:NN331583959BR texto extra')).toBeNull();
  });

  it('should not split surrogate pairs when truncating long descriptions', () => {
    const markup = buildTrackingListKeyboard([
      { code: 'NN331583959BR', description: '📦'.repeat(45) },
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
