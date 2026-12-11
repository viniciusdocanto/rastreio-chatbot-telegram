// Limites de uso do bot público. Ajuste aqui para afrouxar ou apertar.
export const LIMITS = {
  /** Mensagens e cliques por usuário a cada minuto. */
  MESSAGES_PER_MINUTE: 15,
  /** Consultas à API de rastreio por usuário a cada minuto (cache não conta). */
  API_QUERIES_PER_MINUTE: 5,
  /** Pacotes monitorados ao mesmo tempo por chat. */
  MAX_TRACKINGS_PER_CHAT: 20,
  /** Tamanho máximo do apelido salvo junto com o código. */
  MAX_DESCRIPTION_LENGTH: 60,
  /** Mensagens mais antigas que isso (acumuladas durante uma queda) são ignoradas. */
  MAX_MESSAGE_AGE_SECONDS: 120,
  /** Por quanto tempo uma consulta bem-sucedida fica em cache. */
  CACHE_TTL_MS: 10 * 60 * 1000,
  /** Pausa inicial após um 429 da API (dobra a cada 429 seguido). */
  BACKOFF_BASE_MS: 60 * 1000,
  /** Pausa máxima após 429 seguidos. */
  BACKOFF_MAX_MS: 30 * 60 * 1000,
  /** Intervalo entre chamadas à API de rastreio no cron. */
  CRON_API_DELAY_MS: 1500,
  /** Intervalo entre envios no Telegram no cron (limite global ~30/s). */
  CRON_SEND_DELAY_MS: 50,
  /** Pacote sem nenhum evento depois desse prazo é removido. */
  NO_EVENTS_EXPIRE_DAYS: 7,
  /** Pacote sem atualização nem interação do usuário nesse prazo é removido. */
  INACTIVE_EXPIRE_DAYS: 30,
} as const;
