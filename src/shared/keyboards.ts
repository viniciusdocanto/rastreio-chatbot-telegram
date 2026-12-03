import TelegramBot from 'node-telegram-bot-api';
import { REGEX_TRACKING } from './regex';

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

function formatButtonLabel(item: TrackingButtonItem): string {
  const cleanDesc = item.description?.trim();
  if (!cleanDesc) {
    return `📦 ${item.code}`;
  }
  const truncated =
    cleanDesc.length > MAX_LABEL_LENGTH
      ? `${cleanDesc.slice(0, MAX_LABEL_LENGTH - 3)}...`
      : cleanDesc;
  return `📦 ${truncated} (${item.code})`;
}

export function buildTrackingListKeyboard(
  tracks: TrackingButtonItem[],
): TelegramBot.InlineKeyboardMarkup {
  const inline_keyboard: TelegramBot.InlineKeyboardButton[][] = tracks.map(
    track => [
      {
        text: formatButtonLabel(track),
        callback_data: `${CALLBACK_PREFIX.TRACK}${track.code.toUpperCase()}`,
      },
    ],
  );

  return { inline_keyboard };
}

export function buildTrackingActionsKeyboard(
  code: string,
): TelegramBot.InlineKeyboardMarkup {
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
    return REGEX_TRACKING.test(code) ? { action: 'track', code } : null;
  }

  if (data.startsWith(CALLBACK_PREFIX.REMOVE)) {
    const code = data.slice(CALLBACK_PREFIX.REMOVE.length).trim().toUpperCase();
    return REGEX_TRACKING.test(code) ? { action: 'remove', code } : null;
  }

  return null;
}
