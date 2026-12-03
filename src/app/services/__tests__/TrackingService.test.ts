import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../PrismaService', () => ({
  default: {
    tracking: {
      upsert: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

import prisma from '../PrismaService';
import TrackingService from '../TrackingService';

describe('TrackingService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should not include description in update payload when description is empty or undefined', async () => {
    vi.mocked(prisma.tracking.upsert).mockResolvedValue({} as never);

    await TrackingService.save('123', 'aa123456789br', 'Vinicius', undefined, '2026-01-01 10:00:00');

    expect(prisma.tracking.upsert).toHaveBeenCalledWith({
      where: { chatId_code: { chatId: '123', code: 'AA123456789BR' } },
      update: {
        lastEventDate: '2026-01-01 10:00:00',
        userName: 'Vinicius',
      },
      create: {
        chatId: '123',
        code: 'AA123456789BR',
        userName: 'Vinicius',
        description: undefined,
        lastEventDate: '2026-01-01 10:00:00',
      },
    });
  });

  it('should update description when a non-empty custom description is provided', async () => {
    vi.mocked(prisma.tracking.upsert).mockResolvedValue({} as never);

    await TrackingService.save('123', 'AA123456789BR', 'Vinicius', 'relogio termometro', '2026-01-01 10:00:00');

    expect(prisma.tracking.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          description: 'relogio termometro',
        }),
      }),
    );
  });

  it('should return null when deleting a non-existent tracking (P2025)', async () => {
    vi.mocked(prisma.tracking.delete).mockRejectedValue({ code: 'P2025' });

    const result = await TrackingService.delete('123', 'AA123456789BR');
    expect(result).toBeNull();
  });

  it('should fetch a single tracking by user and normalized code', async () => {
    vi.mocked(prisma.tracking.findUnique).mockResolvedValue(null);

    await TrackingService.getByUserAndCode('123', 'aa123456789br');

    expect(prisma.tracking.findUnique).toHaveBeenCalledWith({
      where: { chatId_code: { chatId: '123', code: 'AA123456789BR' } },
    });
  });
});
