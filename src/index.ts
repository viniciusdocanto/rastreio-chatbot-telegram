import http, { IncomingMessage, ServerResponse } from 'http';
import dotenv from 'dotenv';
import type { Context } from 'node-telegram-bot-api';

dotenv.config();

const port = process.env.PORT || 8080;

const server = http
  .createServer((_req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Bot is running!');
  })
  .listen(Number(port), '0.0.0.0', () => {
    console.log(`[HealthCheck] Server running on port ${port} (0.0.0.0)`);
    void initBot();
  });

async function initBot(): Promise<void> {
  try {
    const { default: bot } = await import('./app');
    const { default: NotificationService } = await import(
      './app/services/NotificationService'
    );
    const { default: IntentsRunService } = await import(
      './app/services/IntentsRunService'
    );
    const { default: TrackingService } = await import(
      './app/services/TrackingService'
    );
    const { default: TrackingController } = await import(
      './app/controllers/TrackingController'
    );
    const { REGEX_TRACKING } = await import('./shared/regex');
    const { escapeHtml } = await import('./shared/util/functions');
    const {
      buildTrackingListKeyboard,
      buildTrackingActionsKeyboard,
      parseCallbackData,
    } = await import('./shared/keyboards');
    const { messages } = await import('./shared/messages');
    const { LIMITS } = await import('./shared/limits');
    const { isValidTrackingCode } = await import('./shared/util/trackingCode');
    const { RateLimiter } = await import('./shared/util/rateLimiter');

    // Inicializa o serviço de notificações automáticas.
    // v2: NotificationService depende apenas do cliente Api.
    NotificationService.init(bot.api);

    // Bot público: limites por usuário contra flood e contra consumo da cota da API.
    const messageLimiter = new RateLimiter(LIMITS.MESSAGES_PER_MINUTE, 60_000);
    const apiLimiter = new RateLimiter(LIMITS.API_QUERIES_PER_MINUTE, 60_000);
    setInterval(() => {
      messageLimiter.cleanup();
      apiLimiter.cleanup();
    }, 5 * 60_000).unref();

    // Middleware de cliques em botões inline
    bot.on('callback_query', async (ctx: Context) => {
      let callbackAnswered = false;
      try {
        const query = ctx.callbackQuery;
        if (!query) return;

        const userKey = query.from.id.toString();
        if (!messageLimiter.hit(userKey)) {
          callbackAnswered = true;
          await ctx.answerCallbackQuery({
            text: 'Muitas ações seguidas. Aguarde um minuto.',
          });
          return;
        }

        const parsed = parseCallbackData(query.data);
        const chatId = query.message?.chat.id.toString();
        const firstName = query.from.first_name || 'Usuário';

        if (!parsed || !chatId) {
          callbackAnswered = true;
          await ctx.answerCallbackQuery({
            text: 'Ação inválida.',
          });
          return;
        }

        if (parsed.action === 'track') {
          // Respostas em cache não gastam a cota da API, então não contam no limite.
          if (
            !TrackingController.isCached(parsed.code) &&
            !apiLimiter.hit(userKey)
          ) {
            callbackAnswered = true;
            await ctx.answerCallbackQuery({
              text: 'Muitas consultas seguidas. Aguarde um minuto.',
            });
            return;
          }

          callbackAnswered = true;
          await ctx.answerCallbackQuery({
            text: `Consultando ${parsed.code}...`,
          });

          const rawData = await TrackingController.getRawData(parsed.code);
          const existing = await TrackingService.getByUserAndCode(
            chatId,
            parsed.code,
          );
          const labelLine = existing?.description
            ? `🏷️ <b>${escapeHtml(existing.description)}</b>\n`
            : '';
          const header = `${labelLine}📦 <code>${parsed.code}</code>\n\n`;

          // Mensagens de erro não recebem botões de ação (comportamento consistente
          // com o fluxo de mensagem manual).
          await ctx.api.sendMessage({
            chat_id: chatId,
            text: `${header}${rawData.message}`,
            parse_mode: 'HTML',
            ...(rawData.isError
              ? {}
              : { reply_markup: buildTrackingActionsKeyboard(parsed.code) }),
          });

          // Só persiste quando o pacote ainda existe no banco: um clique em
          // "Atualizar" numa mensagem antiga não deve re-cadastrar um pacote
          // que o usuário removeu.
          if (!rawData.isError && existing) {
            await TrackingService.save(
              chatId,
              parsed.code,
              firstName,
              undefined,
              rawData.lastEventDate,
            );
          }
          return;
        }

        if (parsed.action === 'remove') {
          const deleted = await TrackingService.delete(chatId, parsed.code);
          callbackAnswered = true;
          await ctx.answerCallbackQuery({
            text: deleted ? 'Pacote removido!' : 'Pacote já removido.',
          });

          const feedback = deleted
            ? `✅ O código <code>${parsed.code}</code> foi removido da sua lista de monitoramento.`
            : `ℹ️ O código <code>${parsed.code}</code> não estava na sua lista de monitoramento.`;

          await ctx.api.sendMessage({
            chat_id: chatId,
            text: feedback,
            parse_mode: 'HTML',
          });
        }
      } catch (error) {
        console.error('[INDEX Callback Error]', error);
        try {
          if (callbackAnswered) {
            // O callback já foi respondido: responder de novo retorna erro 400.
            // Envia o feedback de erro no chat em vez disso.
            const fallbackChatId = ctx.callbackQuery?.message?.chat.id;
            if (fallbackChatId) {
              await ctx.api.sendMessage({
                chat_id: fallbackChatId,
                text: '⚠️ Ocorreu um erro ao processar a ação. Tente novamente.',
              });
            }
          } else {
            await ctx.answerCallbackQuery({
              text: 'Erro ao processar ação. Tente novamente.',
            });
          }
        } catch (cbError) {
          console.error('Could not answer callback query', cbError);
        }
      }
    });

    // Middleware de mensagens: comandos, consulta por código e fallback de intents.
    // v2: um único handler de 'message' preserva a ordem de avaliação original
    // (comandos → código de rastreio → intents).
    bot.on('message', async (ctx: Context) => {
      try {
        const msg = ctx.message;
        if (!msg?.text) return;

        // Ignora mensagens acumuladas enquanto o bot estava fora do ar, para
        // não gerar uma rajada de consultas à API quando ele volta.
        if (Date.now() / 1000 - msg.date > LIMITS.MAX_MESSAGE_AGE_SECONDS) {
          return;
        }

        const userKey = (msg.from?.id ?? msg.chat.id).toString();
        if (!messageLimiter.hit(userKey)) {
          // Avisa uma vez por janela; o resto do flood é ignorado em silêncio.
          if (messageLimiter.shouldWarn(userKey)) {
            await ctx.reply(messages.USER_RATE_LIMITED);
          }
          return;
        }

        const chatId = msg.chat.id.toString();
        const client_response = msg.text.toString().trim();
        const firstName = msg.from?.first_name || 'Usuário';
        // O nome entra em mensagens com parse_mode HTML: precisa de escape.
        const safeName = escapeHtml(firstName);

        // Comando: Listar meus rastreios (com botões inline clicáveis)
        if (client_response === '/meus_rastreios') {
          const myTracks = await TrackingService.getByUser(chatId);
          if (myTracks.length === 0) {
            return await ctx.reply(
              'Você ainda não tem nenhum pacote sendo monitorado.',
            );
          }

          const listMsg =
            '<b>Seus Pacotes Monitorados:</b>\n\n' +
            '<i>Toque em um pacote abaixo para consultar o status atualizado:</i>';

          return await ctx.reply(listMsg, {
            parse_mode: 'HTML',
            reply_markup: buildTrackingListKeyboard(myTracks),
          });
        }

        // Comando: Remover rastreio
        if (client_response.startsWith('/remover')) {
          const codeMatch = client_response.match(REGEX_TRACKING);
          if (codeMatch) {
            const code = codeMatch[0].toUpperCase();
            const deleted = await TrackingService.delete(chatId, code);
            const feedback = deleted
              ? `✅ O código <code>${code}</code> foi removido da sua lista de monitoramento.`
              : `ℹ️ O código <code>${code}</code> não estava na sua lista de monitoramento.`;

            return await ctx.reply(feedback, {
              parse_mode: 'HTML',
            });
          }
          return await ctx.reply(
            'Por favor, digite o código que deseja remover. Ex: /remover AA123456789BR',
          );
        }

        // Consulta direta por código de rastreamento (apenas 1 chamada à API)
        const codeMatch = client_response.match(REGEX_TRACKING);
        if (codeMatch) {
          const trackingCode = codeMatch[0].toUpperCase();

          // Código digitado errado não chega a consumir a API.
          if (!isValidTrackingCode(trackingCode)) {
            return await ctx.reply(messages.INVALID_CHECK_DIGIT);
          }

          // Respostas em cache não gastam a cota da API, então não contam no limite.
          if (
            !TrackingController.isCached(trackingCode) &&
            !apiLimiter.hit(userKey)
          ) {
            return await ctx.reply(messages.USER_RATE_LIMITED);
          }

          // Apelido limitado em tamanho (Array.from para não cortar emojis ao meio).
          const customDescription = Array.from(
            client_response.replace(codeMatch[0], '').trim(),
          )
            .slice(0, LIMITS.MAX_DESCRIPTION_LENGTH)
            .join('')
            .trim();
          const rawData = await TrackingController.getRawData(trackingCode);

          const isError = rawData.isError;

          await ctx.reply(rawData.message, {
            parse_mode: 'HTML',
            ...(isError
              ? {}
              : { reply_markup: buildTrackingActionsKeyboard(trackingCode) }),
          });

          if (!isError) {
            const existing = await TrackingService.getByUserAndCode(
              chatId,
              trackingCode,
            );

            // Pacote entregue não precisa ser monitorado.
            if (rawData.isDelivered) {
              if (existing) {
                await TrackingService.delete(chatId, trackingCode);
              }
              await ctx.reply(
                '✅ Esse pacote já foi entregue, então ele não fica na sua lista de monitoramento.',
              );
              return;
            }

            if (!existing) {
              const count = await TrackingService.countByUser(chatId);
              if (count >= LIMITS.MAX_TRACKINGS_PER_CHAT) {
                await ctx.reply(
                  `Você já monitora ${count} pacotes, que é o limite. Para salvar este, remova algum com /remover CODIGO.`,
                );
                return;
              }
            }

            const descriptionToSave =
              customDescription ||
              (existing?.description ? undefined : rawData.description);

            await TrackingService.save(
              chatId,
              trackingCode,
              firstName,
              descriptionToSave,
              rawData.lastEventDate,
            );
            console.log(
              `[Persistence] Tracking salvo para ${firstName}: ${trackingCode} (${customDescription || existing?.description || rawData.description})`,
            );
          }
          return;
        }

        // Fluxo Normal: Intents (saudações, /start, despedidas, etc.)
        const match = await IntentsRunService.execute(client_response);

        if (typeof match === 'string') {
          const messageText = match.replace('{name}', safeName);
          await ctx.reply(messageText, { parse_mode: 'HTML' });
        } else if (match && typeof match === 'object' && match.answers) {
          const answers = match.answers;
          if (answers.length > 0) {
            if (match.buttons && match.buttons.length > 0) {
              const kbButtons = match.buttons.map((btn: string) => ({
                text: btn,
              }));
              await ctx.reply(answers[0].replace('{name}', safeName), {
                reply_markup: {
                  keyboard: [kbButtons],
                  resize_keyboard: true,
                  one_time_keyboard: true,
                },
                parse_mode: 'HTML',
              });
            } else {
              await ctx.reply(answers[0].replace('{name}', safeName), {
                parse_mode: 'HTML',
              });
            }
          }
        }
      } catch (error) {
        console.error('[INDEX Message Error]', error);
        try {
          if (ctx.chatId) {
            await ctx.reply(messages.GENERIC_ERROR);
          }
        } catch (e) {
          console.error('Could not send fallback error message', e);
        }
      }
    });

    // v2: polling inicia explicitamente APÓS o registro de todos os middlewares.
    // O long-poll da v2 já recupera automaticamente erros transitórios (rede,
    // timeout, 5xx, 429) e conflitos 409 (retry default: true).
    const pollingPromise = bot
      .startPolling(undefined, {
        onError: error => {
          console.error('[TelegramBot Polling Error]', error);
        },
      })
      .catch(error => {
        console.error('[FATAL] Polling parou inesperadamente:', error);
      });

    // Shutdown gracioso: aborta o polling, aguarda o loop em voo encerrar
    // (com timeout de segurança) e fecha o servidor HTTP antes de sair.
    let isShuttingDown = false;
    const shutdown = async (signal: string): Promise<void> => {
      if (isShuttingDown) return;
      isShuttingDown = true;

      console.log(`[Bot] ${signal} recebido: encerrando o polling...`);
      bot.stop();

      await Promise.race([
        pollingPromise,
        new Promise<void>(resolve => setTimeout(resolve, 5000)),
      ]);
      await bot.close().catch(error => {
        console.error('[Bot] Erro ao liberar recursos do bot:', error);
      });
      await Promise.race([
        new Promise<void>(resolve => {
          // Conexões keep-alive ociosas (health checks) impediriam o close de
          // resolver: encerra-as para permitir o desligamento limpo.
          server.closeIdleConnections();
          server.close(() => resolve());
        }),
        // Timeout de segurança caso alguma conexão ativa não encerre.
        new Promise<void>(resolve => setTimeout(resolve, 5000)),
      ]);

      process.exit(0);
    };
    process.once('SIGINT', () => {
      void shutdown('SIGINT');
    });
    process.once('SIGTERM', () => {
      void shutdown('SIGTERM');
    });

    console.log('[Bot] Telegram bot initialized successfully.');
  } catch (error) {
    console.error('[FATAL] Bot initialization failed:', error);
  }
}
