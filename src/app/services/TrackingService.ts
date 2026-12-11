import { Tracking } from '@prisma/client';
import prisma from './PrismaService';

class TrackingService {
  async save(
    chatId: string,
    code: string,
    userName?: string,
    description?: string,
    lastEventDate?: string,
  ): Promise<Tracking> {
    const normalizedCode = code.toUpperCase();
    const trimmedDescription = description?.trim() || undefined;

    return await prisma.tracking.upsert({
      where: {
        chatId_code: {
          chatId,
          code: normalizedCode,
        },
      },
      update: {
        ...(trimmedDescription ? { description: trimmedDescription } : {}),
        ...(lastEventDate !== undefined ? { lastEventDate } : {}),
        ...(userName !== undefined ? { userName } : {}),
      },
      create: {
        chatId,
        code: normalizedCode,
        userName,
        description: trimmedDescription,
        lastEventDate,
      },
    });
  }

  async getAll(): Promise<Tracking[]> {
    return await prisma.tracking.findMany();
  }

  async getByUser(chatId: string): Promise<Tracking[]> {
    return await prisma.tracking.findMany({
      where: { chatId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async countByUser(chatId: string): Promise<number> {
    return await prisma.tracking.count({ where: { chatId } });
  }

  /** Remove todos os pacotes de um chat (ex.: usuário bloqueou o bot). */
  async deleteByUser(chatId: string): Promise<number> {
    const result = await prisma.tracking.deleteMany({ where: { chatId } });
    return result.count;
  }

  async getByUserAndCode(chatId: string, code: string): Promise<Tracking | null> {
    return await prisma.tracking.findUnique({
      where: {
        chatId_code: {
          chatId,
          code: code.toUpperCase(),
        },
      },
    });
  }

  async delete(chatId: string, code: string): Promise<Tracking | null> {
    try {
      return await prisma.tracking.delete({
        where: {
          chatId_code: {
            chatId,
            code: code.toUpperCase(),
          },
        },
      });
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: string }).code === 'P2025'
      ) {
        return null;
      }
      throw error;
    }
  }
}

export default new TrackingService();
