import { Bot } from 'node-telegram-bot-api';
import dotenv from 'dotenv';

dotenv.config();
const token = process.env.TOKEN;

if (!token) {
  throw new Error('TOKEN is not set in environment variables');
}

// v2: o cliente é separado em Bot (middleware/handlers) e Api (chamadas diretas,
// acessível via bot.api). O polling NÃO é iniciado aqui: isso acontece
// explicitamente em src/index.ts (bot.startPolling), depois que todos os
// middlewares foram registrados.
const bot = new Bot(token);

// Boundary de erros global (substitui o antigo evento 'polling_error').
// Erros de handler e falhas de rede no long-poll chegam aqui; o default da v2
// já loga e continua, mas deixamos o boundary explícito para logar com contexto.
bot.catch(error => {
  console.error('[TelegramBot Error]', error);
});

export default bot;
