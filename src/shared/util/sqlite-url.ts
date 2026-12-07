import path from 'path';

/**
 * Normaliza a URL do datasource SQLite.
 *
 * No Prisma 5, `url = env("DATABASE_URL")` no `schema.prisma` resolvia caminhos
 * relativos (`file:./dev.db`) a partir da pasta `prisma/`. No Prisma 7, com
 * `prisma.config.ts` na raiz e o adapter `PrismaBetterSqlite3`, caminhos
 * relativos passam a ser resolvidos a partir de `process.cwd()` (raiz do
 * projeto). Sem normalização, um `.env` legado com `file:./dev.db` criaria um
 * banco NOVO e vazio na raiz, em vez de usar `prisma/dev.db`.
 *
 * A normalização preserva o comportamento do Prisma 5: caminhos relativos que
 * não apontam para a pasta `prisma/` são rebaseados para ela. Caminhos
 * absolutos e parâmetros especiais do SQLite (ex.: `:memory:`) são mantidos.
 */
export function normalizeSqliteFileUrl(rawUrl: string): string {
  const value = rawUrl.startsWith('file:')
    ? rawUrl.slice('file:'.length)
    : rawUrl;

  // Parâmetros especiais da URI do SQLite (ex.: file::memory:) não são caminhos.
  if (value.startsWith(':')) {
    return `file:${value}`;
  }

  // Caminho absoluto (POSIX ou Windows): mantém como está.
  if (path.isAbsolute(value)) {
    return `file:${value}`;
  }

  // Separa o caminho de eventuais parâmetros de query (ex.: ?mode=ro).
  const normalized = value.replace(/\\/g, '/').replace(/^\.\//, '');
  const queryIndex = normalized.indexOf('?');
  const relPath = queryIndex === -1 ? normalized : normalized.slice(0, queryIndex);
  const rest = queryIndex === -1 ? '' : normalized.slice(queryIndex);

  if (relPath === '' || relPath.startsWith('prisma/')) {
    return `file:./${relPath}${rest}`;
  }

  return `file:./prisma/${relPath}${rest}`;
}
