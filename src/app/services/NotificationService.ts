import cron from 'node-cron';
import type { Api } from 'node-telegram-bot-api';
import TrackingService from './TrackingService';
import TrackingController from '../controllers/TrackingController';
import { escapeHtml } from '../../shared/util/functions';

class NotificationService {
  private api: Api | null = null;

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

    try {
      const trackings = await TrackingService.getAll();

      for (const tracking of trackings) {
        try {
          const newData = await TrackingController.getRawData(tracking.code);

          // Se houver uma nova data de atualização, notifica o usuário
          if (newData.lastEventDate && newData.lastEventDate !== tracking.lastEventDate) {
            const labelLine = tracking.description
              ? `🏷️ <b>${escapeHtml(tracking.description)}</b>\n`
              : '';
            const message = `📦 <b>Atualização de Rastreio!</b>\n${labelLine}Código: <code>${tracking.code}</code>\n\n${newData.message}`;

            // v2: assinatura de objeto único ({ chat_id, text, ... }).
            await this.api.sendMessage({
              chat_id: tracking.chatId,
              text: message,
              parse_mode: 'HTML',
            });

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
          }
        } catch (itemError) {
          console.error(
            `[NotificationService Item Error] Código ${tracking.code}:`,
            itemError,
          );
        }
      }
    } catch (error) {
      console.error('[NotificationService Error]', error);
    }
  }
}

export default new NotificationService();
