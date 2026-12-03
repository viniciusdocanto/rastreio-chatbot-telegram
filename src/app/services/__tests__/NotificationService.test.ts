import { describe, it, expect, vi, beforeEach } from 'vitest';
import TelegramBot from 'node-telegram-bot-api';

vi.mock('node-cron', () => ({
  default: {
    schedule: vi.fn(),
  },
}));

vi.mock('../TrackingService', () => ({
  default: {
    getAll: vi.fn(),
    save: vi.fn(),
  },
}));

vi.mock('../../controllers/TrackingController', () => ({
  default: {
    getRawData: vi.fn(),
  },
}));

import TrackingService from '../TrackingService';
import TrackingController from '../../controllers/TrackingController';
import NotificationService from '../NotificationService';

describe('NotificationService', () => {
  const mockBot = {
    sendMessage: vi.fn(),
  } as unknown as TelegramBot;

  beforeEach(() => {
    vi.clearAllMocks();
    NotificationService.init(mockBot);
  });

  it('should preserve custom description and include it in notification message', async () => {
    vi.mocked(TrackingService.getAll).mockResolvedValue([
      {
        id: 1,
        chatId: '999',
        code: 'NN331583959BR',
        description: 'relogio termometro',
        lastEventDate: '2026-01-01 08:00:00',
        userName: 'Vinicius',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    vi.mocked(TrackingController.getRawData).mockResolvedValue({
      message: '<b>Objeto entregue</b>\n📍 SAO PAULO / SP\n📅 2026-01-02 10:00:00\n',
      lastEventDate: '2026-01-02 10:00:00',
      description: 'Objeto entregue',
      isError: false,
    });

    await NotificationService.checkUpdates();

    expect(mockBot.sendMessage).toHaveBeenCalledWith(
      '999',
      expect.stringContaining('relogio termometro'),
      { parse_mode: 'HTML' },
    );
    expect(TrackingService.save).toHaveBeenCalledWith(
      '999',
      'NN331583959BR',
      'Vinicius',
      'relogio termometro',
      '2026-01-02 10:00:00',
    );
  });

  it('should not overwrite a null userName with an empty string', async () => {
    vi.mocked(TrackingService.getAll).mockResolvedValue([
      {
        id: 1,
        chatId: '999',
        code: 'NN331583959BR',
        description: 'relogio termometro',
        lastEventDate: '2026-01-01 08:00:00',
        userName: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    vi.mocked(TrackingController.getRawData).mockResolvedValue({
      message: '<b>Objeto entregue</b>',
      lastEventDate: '2026-01-02 10:00:00',
      description: 'Objeto entregue',
      isError: false,
    });

    await NotificationService.checkUpdates();

    expect(TrackingService.save).toHaveBeenCalledWith(
      '999',
      'NN331583959BR',
      undefined,
      'relogio termometro',
      '2026-01-02 10:00:00',
    );
  });

  it('should not notify when lastEventDate did not change', async () => {
    vi.mocked(TrackingService.getAll).mockResolvedValue([
      {
        id: 1,
        chatId: '999',
        code: 'NN331583959BR',
        description: 'relogio termometro',
        lastEventDate: '2026-01-01 08:00:00',
        userName: 'Vinicius',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    vi.mocked(TrackingController.getRawData).mockResolvedValue({
      message: '<b>Em trânsito</b>',
      lastEventDate: '2026-01-01 08:00:00',
      description: 'Em trânsito',
      isError: false,
    });

    await NotificationService.checkUpdates();

    expect(mockBot.sendMessage).not.toHaveBeenCalled();
    expect(TrackingService.save).not.toHaveBeenCalled();
  });
});
