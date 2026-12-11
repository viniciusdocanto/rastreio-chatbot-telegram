/**
 * Rate limit em memória por chave (ex.: id do usuário), com janela deslizante.
 *
 * O bot roda em um único processo, então manter os contadores em memória é
 * suficiente; eles zeram em um restart, o que é aceitável para conter flood.
 */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly warned = new Map<string, number>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /**
   * Registra uma tentativa. Retorna true se ela está dentro do limite.
   * Tentativas recusadas não contam, para o usuário voltar a ser atendido assim
   * que a janela passar.
   */
  hit(key: string, now: number = Date.now()): boolean {
    const recent = this.prune(key, now);
    if (recent.length >= this.limit) {
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }

  /**
   * Retorna true só na primeira recusa de cada janela, para avisar o usuário
   * uma vez e depois ignorar as mensagens excedentes em silêncio.
   */
  shouldWarn(key: string, now: number = Date.now()): boolean {
    const lastWarn = this.warned.get(key);
    if (lastWarn !== undefined && now - lastWarn < this.windowMs) {
      return false;
    }
    this.warned.set(key, now);
    return true;
  }

  /** Remove chaves sem atividade recente, para a memória não crescer sem limite. */
  cleanup(now: number = Date.now()): void {
    for (const key of this.hits.keys()) {
      if (this.prune(key, now).length === 0) this.hits.delete(key);
    }
    for (const [key, at] of this.warned) {
      if (now - at >= this.windowMs) this.warned.delete(key);
    }
  }

  private prune(key: string, now: number): number[] {
    const recent = (this.hits.get(key) ?? []).filter(
      at => now - at < this.windowMs,
    );
    if (recent.length === 0) {
      this.hits.delete(key);
    } else {
      this.hits.set(key, recent);
    }
    return recent;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
