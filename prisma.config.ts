import 'dotenv/config';
import { defineConfig } from 'prisma/config';

const rawUrl = process.env.DATABASE_URL || 'file:./prisma/dev.db';
const dbUrl = rawUrl.startsWith('file:') ? rawUrl : `file:${rawUrl}`;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: dbUrl,
  },
});
