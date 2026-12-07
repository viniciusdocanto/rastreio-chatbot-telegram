import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Api } from 'node-telegram-bot-api';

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
  const mockApi = {
    sendMessage: vi.fn(),
  } as unknown as Api;

  beforeEach(() => {
    vi.clearAllMocks();
    NotificationService.init(mockApi);
  });

  it('should preserve custom description and include it in notification message', async () => {
    vi.mocked(TrackingService.getAll).mockResolvedValue([
      {
        id: 1,
        chatId: '999',
        code: 'AA123456789BR',
        description: 'encomenda teste',
        lastEventDate: '2026-01-01 08:00:00',
        userName: 'Usuario',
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

    // v2: assinatura de objeto único ({ chat_id, text, ... }).
    expect(mockApi.sendMessage).toHaveBeenCalledWith({
      chat_id: '999',
      text: expect.stringContaining('encomenda teste'),
      parse_mode: 'HTML',
    });
    expect(TrackingService.save).toHaveBeenCalledWith(
      '999',
      'AA123456789BR',
      'Usuario',
      'encomenda teste',
      '2026-01-02 10:00:00',
    );
  });

  it('should not overwrite a null userName with an empty string', async () => {
    vi.mocked(TrackingService.getAll).mockResolvedValue([
      {
        id: 1,
        chatId: '999',
        code: 'AA123456789BR',
        description: 'encomenda teste',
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
      'AA123456789BR',
      undefined,
      'encomenda teste',
      '2026-01-02 10:00:00',
    );
  });

  it('should not notify when lastEventDate did not change', async () => {
    vi.mocked(TrackingService.getAll).mockResolvedValue([
      {
        id: 1,
        chatId: '999',
        code: 'AA123456789BR',
        description: 'encomenda teste',
        lastEventDate: '2026-01-01 08:00:00',
        userName: 'Usuario',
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

    expect(mockApi.sendMessage).not.toHaveBeenCalled();
    expect(TrackingService.save).not.toHaveBeenCalled();
  });
});
