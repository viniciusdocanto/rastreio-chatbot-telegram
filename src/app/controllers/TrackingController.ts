import { messages } from '../../shared/messages';
import { LIMITS } from '../../shared/limits';
import { escapeHtml } from '../../shared/util/functions';
import { isDeliveredStatus } from '../../shared/util/trackingCode';

export type TrackingErrorKind = 'rate_limited' | 'invalid' | 'unavailable';

export interface TrackingResult {
  message: string;
  lastEventDate: string;
  description: string;
  isError: boolean;
  /** Motivo do erro, quando isError é true. */
  errorKind?: TrackingErrorKind;
  /** true quando o último evento é uma entrega concluída. */
  isDelivered?: boolean;
}

const WONCA_URL = 'https://api-labs.wonca.com.br/wonca.labs.v1.LabsService/Track';

function errorResult(message: string, errorKind: TrackingErrorKind): TrackingResult {
  return { message, lastEventDate: '', description: '', isError: true, errorKind };
}

class TrackingController {
  // Cache das consultas bem-sucedidas, por código.
  private cache = new Map<string, { expiresAt: number; result: TrackingResult }>();
  // Consultas em andamento: pedidos simultâneos do mesmo código compartilham a chamada.
  private inFlight = new Map<string, Promise<TrackingResult>>();
  // Pausa global após 429 (backoff exponencial).
  private pausedUntil = 0;
  private consecutive429 = 0;
  // Contador diário de chamadas reais à API, para acompanhar o consumo.
  private callsDay = '';
  private callsToday = 0;

  async index(trackingCode: string): Promise<string> {
    const result = await this.getRawData(trackingCode);
    return result.message;
  }

  /** true se o código tem resultado válido em cache (não consome a API). */
  isCached(trackingCode: string): boolean {
    const entry = this.cache.get(trackingCode.toUpperCase());
    return !!entry && entry.expiresAt > Date.now();
  }

  /** true enquanto a API está em pausa por causa de um 429. */
  isPaused(): boolean {
    return Date.now() < this.pausedUntil;
  }

  getCallsToday(): number {
    return this.callsDay === this.today() ? this.callsToday : 0;
  }

  /** Limpa cache, pausa e contadores (usado nos testes). */
  resetState(): void {
    this.cache.clear();
    this.inFlight.clear();
    this.pausedUntil = 0;
    this.consecutive429 = 0;
    this.callsDay = '';
    this.callsToday = 0;
  }

  async getRawData(trackingCode: string): Promise<TrackingResult> {
    const code = trackingCode.toUpperCase();

    const cached = this.cache.get(code);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
    if (cached) this.cache.delete(code);

    const pending = this.inFlight.get(code);
    if (pending) return pending;

    const request = this.fetchTracking(code).finally(() => {
      this.inFlight.delete(code);
    });
    this.inFlight.set(code, request);
    return request;
  }

  private async fetchTracking(code: string): Promise<TrackingResult> {
    try {
      const apiToken = process.env.TRACKING_API_TOKEN;

      if (!apiToken) {
        // FALLBACK: Mock para portfólio
        await new Promise(resolve => setTimeout(resolve, 800));

        const dataStr = new Date().toLocaleDateString('pt-BR');
        const horaStr = new Date().toLocaleTimeString('pt-BR');

        // lastEventDate vazio: o mock muda a cada chamada e, com uma data,
        // o cron enviaria uma notificação falsa a cada execução.
        return {
          message: `<b>Objeto em trânsito (Mock)</b>\nLocal: UNIDADE DE TRATAMENTO - SAO PAULO/SP\n${dataStr} ${horaStr}\n\n<i>(Insira seu TRACKING_API_TOKEN da Wonca no .env para dados reais)</i>`,
          lastEventDate: '',
          description: 'Objeto em trânsito (Mock)',
          isError: false,
        };
      }

      if (this.isPaused()) {
        return errorResult(messages.API_CONGESTED, 'rate_limited');
      }

      this.countCall();
      console.log(
        `[Wonca Request] ${code} (chamada ${this.callsToday} de hoje)`,
      );

      const response = (await fetch(WONCA_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Apikey ${apiToken}`,
        },
        body: JSON.stringify({ code }),
      })) as any;

      if (response.status === 429) {
        this.registerRateLimit();
        return errorResult(messages.API_CONGESTED, 'rate_limited');
      }
      this.consecutive429 = 0;

      if (!response.ok) {
        console.error('[Wonca API HTTP Error]', response.status, response.statusText);
        if ([400, 401, 403, 404].includes(response.status)) {
          return errorResult(messages.INVALID_CODE, 'invalid');
        }
        return errorResult(messages.GENERIC_ERROR, 'unavailable');
      }

      const data = await response.json();

      // A Wonca retorna o resultado principal dentro de uma string escapada no campo 'json'
      let innerData = data;
      if (typeof data.json === 'string') {
        try {
          innerData = JSON.parse(data.json);
        } catch (e) {
          console.error('[Wonca Parse Error]', e);
        }
      }

      const events = innerData.eventos || innerData.events || [];

      if (!events || events.length === 0) {
        const result: TrackingResult = {
          message: 'Ainda não há atualizações para este código de rastreamento.',
          lastEventDate: '',
          description: '',
          isError: false,
        };
        this.store(code, result);
        return result;
      }

      const track = events[0];

      // Mapeamento preciso para a estrutura da Wonca
      const description: string =
        track.descricao || track.description || track.status || 'Status não informado';
      const dateValue = track.dtHrCriado?.date || track.dtHrCriado || track.date || track.data || '';

      // Localização (Cidade/UF)
      let location = 'Local não informado';
      if (track.unidade && track.unidade.endereco) {
        const { cidade, uf } = track.unidade.endereco;
        location = `${cidade || ''}${uf ? ' / ' + uf : ''}`.trim() || location;
      }

      // Texto vindo da API é escapado: parse_mode HTML recusa '<' e '&' soltos.
      let message = `<b>${escapeHtml(String(description))}</b>\n`;
      message += `📍 ${escapeHtml(location.toUpperCase())}\n`;

      let cleanDate = '';
      if (dateValue) {
        cleanDate = typeof dateValue === 'string' ? dateValue.split('.')[0] : String(dateValue);
        message += `📅 ${escapeHtml(cleanDate)}\n`;
      }

      const result: TrackingResult = {
        message,
        lastEventDate: cleanDate,
        description,
        isError: false,
        isDelivered: isDeliveredStatus(description),
      };
      this.store(code, result);
      return result;
    } catch (error: any) {
      console.error('[TrackingController Error]', error.message || error);
      const fallbackMsg =
        error.cause && error.cause.code === 'ENOTFOUND'
          ? 'Infelizmente, o serviço público de rastreios está temporariamente fora do ar. 😔\nTente novamente mais tarde!'
          : messages.GENERIC_ERROR;
      return errorResult(fallbackMsg, 'unavailable');
    }
  }

  private store(code: string, result: TrackingResult): void {
    this.cache.set(code, { expiresAt: Date.now() + LIMITS.CACHE_TTL_MS, result });
    // Limpeza oportunista das entradas vencidas.
    if (this.cache.size > 1000) {
      const now = Date.now();
      for (const [key, entry] of this.cache) {
        if (entry.expiresAt <= now) this.cache.delete(key);
      }
    }
  }

  private registerRateLimit(): void {
    this.consecutive429 += 1;
    const pauseMs = Math.min(
      LIMITS.BACKOFF_BASE_MS * 2 ** (this.consecutive429 - 1),
      LIMITS.BACKOFF_MAX_MS,
    );
    this.pausedUntil = Date.now() + pauseMs;
    console.warn(
      `[Wonca] 429 recebido (${this.consecutive429} seguido(s)). API pausada por ${Math.round(pauseMs / 1000)}s.`,
    );
  }

  private countCall(): void {
    const today = this.today();
    if (this.callsDay !== today) {
      this.callsDay = today;
      this.callsToday = 0;
    }
    this.callsToday += 1;
  }

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }
}

export default new TrackingController();
