import cron from 'node-cron';
import type { Api } from 'node-telegram-bot-api';
import type { Tracking } from '@prisma/client';
import TrackingService from './TrackingService';
import TrackingController from '../controllers/TrackingController';
import { escapeHtml } from '../../shared/util/functions';
import { sleep } from '../../shared/util/rateLimiter';
import { LIMITS } from '../../shared/limits';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * true quando o erro do Telegram indica que o chat não existe mais para o bot
 * (usuário bloqueou, conta apagada, bot removido do grupo).
 *
 * A node-telegram-bot-api 2.x lança `TelegramApiError` com `errorCode` e
 * `description` no próprio erro. Os outros formatos (`error_code`,
 * `response.body`) são aceitos para não depender de uma única versão.
 */
export function isChatGoneError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as Record<string, any>;
  const code: number | undefined =
    e.errorCode ?? e.error_code ?? e.response?.body?.error_code ?? e.response?.error_code;
  const desc: string =
    e.description ?? e.response?.body?.description ?? e.response?.description ?? e.message ?? '';
  if (code === 403) return true;
  return code === 400 && /chat not found|user is deactivated/i.test(desc);
}

class NotificationService {
  private api: Api | null = null;
  private running = false;
  // Pausas configuráveis (zeradas nos testes).
  apiDelayMs: number = LIMITS.CRON_API_DELAY_MS;
  sendDelayMs: number = LIMITS.CRON_SEND_DELAY_MS;

  init(api: Api): void {
    this.api = api;

    // Agendar tarefa: Roda a cada 2 horas
    // Formato: '0 */2 * * *' (A cada 2 horas)
    // Para testes: '*/5 * * * *' (A cada 5 minutos)
    cron.schedule('0 */2 * * *', () => {
      console.log('[NotificationService] Iniciando checagem de atualizações...');
      void this.checkUpdates();
    });

    console.log('[NotificationService] Job de notificações agendado com sucesso.');
  }

  async checkUpdates(): Promise<void> {
    if (!this.api) return;
    // Evita duas rodadas simultâneas se uma demorar mais que o intervalo do cron.
    if (this.running) {
      console.warn('[NotificationService] Rodada anterior ainda em andamento; pulando.');
      return;
    }
    this.running = true;

    const stats = { codes: 0, notified: 0, removed: 0, goneChats: 0 };
    // Chats que bloquearam o bot nesta rodada: os outros pacotes deles são pulados.
    const goneChats = new Set<string>();

    try {
      const trackings = await TrackingService.getAll();

      // Uma consulta por código, mesmo que vários chats acompanhem o mesmo pacote.
      const byCode = new Map<string, Tracking[]>();
      for (const tracking of trackings) {
        const list = byCode.get(tracking.code) ?? [];
        list.push(tracking);
        byCode.set(tracking.code, list);
      }

      let first = true;
      for (const [code, group] of byCode) {
        if (TrackingController.isPaused()) {
          console.warn('[NotificationService] API em pausa (429). Rodada interrompida; continua na próxima.');
          break;
        }

        const cached = TrackingController.isCached(code);
        if (!first && !cached && this.apiDelayMs > 0) {
          await sleep(this.apiDelayMs);
        }
        first = false;

        let newData;
        try {
          newData = await TrackingController.getRawData(code);
        } catch (error) {
          console.error(`[NotificationService Item Error] Código ${code}:`, error);
          continue;
        }
        stats.codes += 1;

        if (newData.errorKind === 'rate_limited') {
          console.warn('[NotificationService] API retornou 429. Rodada interrompida; continua na próxima.');
          break;
        }

        for (const tracking of group) {
          if (goneChats.has(tracking.chatId)) continue;
          try {
            const result = await this.processTracking(tracking, newData);
            if (result === 'gone') {
              goneChats.add(tracking.chatId);
              const count = await TrackingService.deleteByUser(tracking.chatId);
              stats.goneChats += 1;
              stats.removed += count;
              console.log(
                `[NotificationService] Chat ${tracking.chatId} bloqueou o bot ou não existe mais: ${count} pacote(s) removido(s).`,
              );
            } else if (result === 'notified') {
              stats.notified += 1;
            } else if (result === 'removed') {
              stats.removed += 1;
            } else if (result === 'notified_removed') {
              stats.notified += 1;
              stats.removed += 1;
            }
          } catch (itemError) {
            console.error(
              `[NotificationService Item Error] Código ${tracking.code}:`,
              itemError,
            );
          }
        }
      }
    } catch (error) {
      console.error('[NotificationService Error]', error);
    } finally {
      this.running = false;
      console.log(
        `[NotificationService] Rodada concluída: ${stats.codes} código(s) consultado(s), ${stats.notified} notificação(ões), ${stats.removed} pacote(s) removido(s), ${stats.goneChats} chat(s) inativo(s). Chamadas à API hoje: ${TrackingController.getCallsToday()}.`,
      );
    }
  }

  private async processTracking(
    tracking: Tracking,
    newData: Awaited<ReturnType<typeof TrackingController.getRawData>>,
  ): Promise<'none' | 'notified' | 'removed' | 'notified_removed' | 'gone'> {
    const labelLine = tracking.description
      ? `🏷️ <b>${escapeHtml(tracking.description)}</b>\n`
      : '';
    const changed =
      !newData.isError &&
      !!newData.lastEventDate &&
      newData.lastEventDate !== tracking.lastEventDate;

    // Pacote entregue: avisa (se for novidade) e sai da lista.
    if (!newData.isError && newData.isDelivered) {
      if (changed) {
        const message = `📦 <b>Atualização de Rastreio!</b>\n${labelLine}Código: <code>${tracking.code}</code>\n\n${newData.message}\n✅ Pacote entregue! Ele saiu da sua lista de monitoramento.`;
        if (!(await this.send(tracking.chatId, message))) return 'gone';
      }
      await TrackingService.delete(tracking.chatId, tracking.code);
      return changed ? 'notified_removed' : 'removed';
    }

    if (changed) {
      const message = `📦 <b>Atualização de Rastreio!</b>\n${labelLine}Código: <code>${tracking.code}</code>\n\n${newData.message}`;
      if (!(await this.send(tracking.chatId, message))) return 'gone';

      // Mantém a descrição personalizada já salva (não sobrescreve com o status dos Correios)
      const preservedDescription = tracking.description || newData.description;

      // `?? undefined` preserva null no banco: string vazia sobrescreveria null.
      await TrackingService.save(
        tracking.chatId,
        tracking.code,
        tracking.userName ?? undefined,
        preservedDescription,
        newData.lastEventDate,
      );

      console.log(
        `[NotificationService] Notificação enviada para ${tracking.chatId} sobre o código ${tracking.code}`,
      );
      return 'notified';
    }

    // Expiração: só com resposta válida da API. Qualquer erro (rede, token,
    // 429) é tratado como temporário e não remove nada.
    if (newData.isError) return 'none';
    if (!process.env.TRACKING_API_TOKEN) return 'none'; // modo de teste: não expira

    const now = Date.now();
    const neverHadEvents = !tracking.lastEventDate && !newData.lastEventDate;
    const ageDays = (now - new Date(tracking.createdAt).getTime()) / DAY_MS;
    // updatedAt muda quando chega evento novo ou quando o usuário consulta o pacote.
    const inactiveDays = (now - new Date(tracking.updatedAt).getTime()) / DAY_MS;

    let reason = '';
    if (neverHadEvents && ageDays >= LIMITS.NO_EVENTS_EXPIRE_DAYS) {
      reason = `não teve nenhuma movimentação em ${LIMITS.NO_EVENTS_EXPIRE_DAYS} dias`;
    } else if (inactiveDays >= LIMITS.INACTIVE_EXPIRE_DAYS) {
      reason = `está sem atualização há ${LIMITS.INACTIVE_EXPIRE_DAYS} dias`;
    }
    if (!reason) return 'none';

    const message = `ℹ️ ${labelLine}O código <code>${tracking.code}</code> ${reason}, então parei de monitorá-lo. Se ainda quiser acompanhar, é só enviar o código de novo.`;
    if (!(await this.send(tracking.chatId, message))) return 'gone';
    await TrackingService.delete(tracking.chatId, tracking.code);
    console.log(
      `[NotificationService] Código ${tracking.code} do chat ${tracking.chatId} expirou (${reason}).`,
    );
    return 'removed';
  }

  /**
   * Envia com um intervalo mínimo entre mensagens (limite global do Telegram).
   * Retorna false quando o chat não existe mais para o bot.
   */
  private async send(chatId: string, text: string): Promise<boolean> {
    if (!this.api) return true;
    if (this.sendDelayMs > 0) await sleep(this.sendDelayMs);
    try {
      // v2: assinatura de objeto único ({ chat_id, text, ... }).
      await this.api.sendMessage({ chat_id: chatId, text, parse_mode: 'HTML' });
      return true;
    } catch (error) {
      if (isChatGoneError(error)) return false;
      throw error;
    }
  }
}

export default new NotificationService();
