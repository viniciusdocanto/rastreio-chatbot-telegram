import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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
    delete: vi.fn(),
    deleteByUser: vi.fn(),
  },
}));

vi.mock('../../controllers/TrackingController', () => ({
  default: {
    getRawData: vi.fn(),
    isPaused: vi.fn(() => false),
    isCached: vi.fn(() => false),
    getCallsToday: vi.fn(() => 0),
  },
}));

import TrackingService from '../TrackingService';
import TrackingController from '../../controllers/TrackingController';
import NotificationService, { isChatGoneError } from '../NotificationService';

describe('isChatGoneError', () => {
  it('should detect the flat format (node-telegram-bot-api 2.x TelegramApiError)', () => {
    expect(isChatGoneError({ errorCode: 403 })).toBe(true);
    expect(
      isChatGoneError({ errorCode: 400, description: 'Bad Request: user is deactivated' }),
    ).toBe(true);
  });

  it('should detect the response.body format', () => {
    expect(
      isChatGoneError({
        response: { body: { error_code: 400, description: 'Bad Request: chat not found' } },
      }),
    ).toBe(true);
    expect(
      isChatGoneError({
        response: { body: { error_code: 400, description: 'Bad Request: message is too long' } },
      }),
    ).toBe(false);
  });

  it('should return false for a generic error', () => {
    expect(isChatGoneError(new Error('socket hang up'))).toBe(false);
    expect(isChatGoneError(null)).toBe(false);
    expect(isChatGoneError('403')).toBe(false);
  });
});

describe('NotificationService', () => {
  const mockApi = {
    sendMessage: vi.fn(),
  } as unknown as Api;

  const originalToken = process.env.TRACKING_API_TOKEN;

  afterEach(() => {
    if (originalToken === undefined) delete process.env.TRACKING_API_TOKEN;
    else process.env.TRACKING_API_TOKEN = originalToken;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    // Com token: comportamento de produção (a expiração roda).
    process.env.TRACKING_API_TOKEN = 'test-token';
    NotificationService.apiDelayMs = 0;
    NotificationService.sendDelayMs = 0;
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
  const baseTracking = {
    id: 1,
    chatId: '999',
    code: 'AA123456785BR',
    description: null,
    lastEventDate: '2026-01-01 08:00:00',
    userName: 'Usuario',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it('should query each code only once even when several chats track it', async () => {
    vi.mocked(TrackingService.getAll).mockResolvedValue([
      { ...baseTracking, id: 1, chatId: '1' },
      { ...baseTracking, id: 2, chatId: '2' },
    ]);
    vi.mocked(TrackingController.getRawData).mockResolvedValue({
      message: '<b>Em trânsito</b>',
      lastEventDate: '2026-01-02 10:00:00',
      description: 'Em trânsito',
      isError: false,
    });

    await NotificationService.checkUpdates();

    expect(TrackingController.getRawData).toHaveBeenCalledTimes(1);
    expect(mockApi.sendMessage).toHaveBeenCalledTimes(2);
  });

  it('should notify and remove a delivered package', async () => {
    vi.mocked(TrackingService.getAll).mockResolvedValue([baseTracking]);
    vi.mocked(TrackingController.getRawData).mockResolvedValue({
      message: '<b>Objeto entregue ao destinatário</b>',
      lastEventDate: '2026-01-02 10:00:00',
      description: 'Objeto entregue ao destinatário',
      isError: false,
      isDelivered: true,
    });

    await NotificationService.checkUpdates();

    expect(mockApi.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining('Pacote entregue') }),
    );
    expect(TrackingService.delete).toHaveBeenCalledWith('999', 'AA123456785BR');
    expect(TrackingService.save).not.toHaveBeenCalled();
  });

  it('should remove every package of a chat that blocked the bot (403)', async () => {
    vi.mocked(TrackingService.getAll).mockResolvedValue([baseTracking]);
    vi.mocked(TrackingController.getRawData).mockResolvedValue({
      message: '<b>Em trânsito</b>',
      lastEventDate: '2026-01-02 10:00:00',
      description: 'Em trânsito',
      isError: false,
    });
    vi.mocked(mockApi.sendMessage).mockRejectedValueOnce(
      Object.assign(new Error('Forbidden'), {
        errorCode: 403,
        description: 'Forbidden: bot was blocked by the user',
      }),
    );

    await NotificationService.checkUpdates();

    expect(TrackingService.deleteByUser).toHaveBeenCalledWith('999');
    expect(TrackingService.save).not.toHaveBeenCalled();
  });

  it('should expire a package without any event after 7 days', async () => {
    const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    vi.mocked(TrackingService.getAll).mockResolvedValue([
      { ...baseTracking, lastEventDate: null, createdAt: old, updatedAt: old },
    ]);
    vi.mocked(TrackingController.getRawData).mockResolvedValue({
      message: 'Ainda não há atualizações para este código de rastreamento.',
      lastEventDate: '',
      description: '',
      isError: false,
    });

    await NotificationService.checkUpdates();

    expect(TrackingService.delete).toHaveBeenCalledWith('999', 'AA123456785BR');
    expect(mockApi.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining('parei de monitorá-lo') }),
    );
  });

  it('should not expire packages in test mode (no TRACKING_API_TOKEN)', async () => {
    delete process.env.TRACKING_API_TOKEN;
    const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    vi.mocked(TrackingService.getAll).mockResolvedValue([
      { ...baseTracking, lastEventDate: null, createdAt: old, updatedAt: old },
    ]);
    vi.mocked(TrackingController.getRawData).mockResolvedValue({
      message: 'Ainda não há atualizações para este código de rastreamento.',
      lastEventDate: '',
      description: '',
      isError: false,
    });

    await NotificationService.checkUpdates();

    expect(TrackingService.delete).not.toHaveBeenCalled();
    expect(mockApi.sendMessage).not.toHaveBeenCalled();
  });

  it('should not expire anything when the API returns an error', async () => {
    const old = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    vi.mocked(TrackingService.getAll).mockResolvedValue([
      { ...baseTracking, createdAt: old, updatedAt: old },
    ]);
    vi.mocked(TrackingController.getRawData).mockResolvedValue({
      message: 'erro',
      lastEventDate: '',
      description: '',
      isError: true,
      errorKind: 'unavailable',
    });

    await NotificationService.checkUpdates();

    expect(TrackingService.delete).not.toHaveBeenCalled();
    expect(mockApi.sendMessage).not.toHaveBeenCalled();
  });

  it('should stop the run when the API answers 429', async () => {
    vi.mocked(TrackingService.getAll).mockResolvedValue([
      { ...baseTracking, code: 'AA123456785BR' },
      { ...baseTracking, id: 2, code: 'BB000000000BR' },
    ]);
    vi.mocked(TrackingController.getRawData).mockResolvedValue({
      message: 'congestionado',
      lastEventDate: '',
      description: '',
      isError: true,
      errorKind: 'rate_limited',
    });

    await NotificationService.checkUpdates();

    expect(TrackingController.getRawData).toHaveBeenCalledTimes(1);
  });
});
