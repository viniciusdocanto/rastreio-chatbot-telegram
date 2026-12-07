import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import { normalizeSqliteFileUrl } from './src/shared/util/sqlite-url';

// Normaliza caminhos relativos legados (Prisma 5 resolvia `file:./dev.db`
// a partir da pasta prisma/; o Prisma 7 resolve a partir de process.cwd()).
// Sem isso, um .env antigo criaria um banco vazio na raiz do projeto.
const dbUrl = normalizeSqliteFileUrl(
  process.env.DATABASE_URL || 'file:./prisma/dev.db',
);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: dbUrl,
  },
});
