import type {
  InlineKeyboardButton,
  InlineKeyboardMarkup,
} from 'node-telegram-bot-api';

export const CALLBACK_PREFIX = {
  TRACK: 'track:',
  REMOVE: 'remove:',
} as const;

export type CallbackAction =
  | { action: 'track'; code: string }
  | { action: 'remove'; code: string };

export interface TrackingButtonItem {
  code: string;
  description?: string | null;
}

const MAX_LABEL_LENGTH = 40;

// Código de rastreio exato (ancorado), para validar callback_data sem aceitar texto extra.
const TRACKING_CODE_EXACT = /^[A-Z]{2}[0-9]{9}[A-Z]{2}$/;

// Limite da API do Telegram: no máximo 100 botões inline por mensagem.
const MAX_INLINE_BUTTONS = 100;

function formatButtonLabel(item: TrackingButtonItem): string {
  const cleanDesc = item.description?.trim();
  if (!cleanDesc) {
    return `📦 ${item.code}`;
  }
  // Array.from itera por code points, evitando cortar emojis (pares surrogates) ao meio.
  const chars = Array.from(cleanDesc);
  const truncated =
    chars.length > MAX_LABEL_LENGTH
      ? `${chars.slice(0, MAX_LABEL_LENGTH - 3).join('')}...`
      : cleanDesc;
  return `📦 ${truncated} (${item.code})`;
}

export function buildTrackingListKeyboard(
  tracks: TrackingButtonItem[],
): InlineKeyboardMarkup {
  const inline_keyboard: InlineKeyboardButton[][] = tracks
    .slice(0, MAX_INLINE_BUTTONS)
    .map(track => [
      {
        text: formatButtonLabel(track),
        callback_data: `${CALLBACK_PREFIX.TRACK}${track.code.toUpperCase()}`,
      },
    ]);

  return { inline_keyboard };
}

export function buildTrackingActionsKeyboard(
  code: string,
): InlineKeyboardMarkup {
  const normalizedCode = code.toUpperCase();
  return {
    inline_keyboard: [
      [
        {
          text: '🔄 Atualizar',
          callback_data: `${CALLBACK_PREFIX.TRACK}${normalizedCode}`,
        },
        {
          text: '🗑️ Remover',
          callback_data: `${CALLBACK_PREFIX.REMOVE}${normalizedCode}`,
        },
      ],
    ],
  };
}

export function parseCallbackData(data?: string): CallbackAction | null {
  if (!data) return null;

  if (data.startsWith(CALLBACK_PREFIX.TRACK)) {
    const code = data.slice(CALLBACK_PREFIX.TRACK.length).trim().toUpperCase();
    return TRACKING_CODE_EXACT.test(code) ? { action: 'track', code } : null;
  }

  if (data.startsWith(CALLBACK_PREFIX.REMOVE)) {
    const code = data.slice(CALLBACK_PREFIX.REMOVE.length).trim().toUpperCase();
    return TRACKING_CODE_EXACT.test(code) ? { action: 'remove', code } : null;
  }

  return null;
}
