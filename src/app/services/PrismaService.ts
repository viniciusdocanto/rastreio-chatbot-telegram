import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { normalizeSqliteFileUrl } from '../../shared/util/sqlite-url';

// Normaliza caminhos relativos legados (mesma regra do prisma.config.ts):
// um .env com `file:./dev.db` (comportamento do Prisma 5) continuaria
// apontando para prisma/dev.db em vez de criar um banco vazio na raiz.
const dbUrl = normalizeSqliteFileUrl(
  process.env.DATABASE_URL || 'file:./prisma/dev.db',
);
process.env.DATABASE_URL = dbUrl;

class PrismaService {
    public client: PrismaClient;

    constructor() {
        const adapter = new PrismaBetterSqlite3({ url: dbUrl });
        this.client = new PrismaClient({ adapter });
    }
}

export default new PrismaService().client;
