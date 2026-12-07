import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';

let dbUrl = process.env.DATABASE_URL || 'file:./prisma/dev.db';
if (!dbUrl.startsWith('file:')) {
    dbUrl = `file:${dbUrl}`;
}
process.env.DATABASE_URL = dbUrl;

class PrismaService {
    public client: PrismaClient;

    constructor() {
        const adapter = new PrismaBetterSqlite3({ url: dbUrl });
        this.client = new PrismaClient({ adapter });
    }
}

export default new PrismaService().client;
