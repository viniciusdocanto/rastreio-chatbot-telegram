# Changelog

## [1.3.2] - 2026-12-03
### Fixed
- Atualizada a action `tailscale/github-action` de `v3` para `v4` no workflow `.github/workflows/deploy.yml` para compatibilidade com runners Ubuntu 26.04 (`sudo-rs`).

## [1.3.1] - 2026-12-03
### Added
- Suporte opcional à conexão via Tailscale OAuth (`tailscale/github-action@v3`) no workflow `.github/workflows/deploy.yml` quando `TS_OAUTH_CLIENT_ID` e `TS_OAUTH_SECRET` estiverem configurados.

## [1.3.0] - 2026-12-03
### Added
- Deploy automatizado em servidor Linux (`systemd`) a cada push na `main`:
  - `scripts/deploy.sh`: script resiliente com lock (`flock`), carregamento automático de NVM, backup consistente do SQLite (`sqlite3 .backup` com fallback `cp`), `npm ci` condicional, `npx prisma migrate deploy`, `npm run build`, restart não-interativo (`sudo -n`), health check em `http://127.0.0.1:8080` e rollback automático (`trap EXIT`) com restauração do banco.
  - `.github/workflows/deploy.yml`: workflow encadeado após `lint`, `typecheck` e `test`, com `permissions: contents: read`, controle de concorrência (`cancel-in-progress: false`) e deploy via SSH (`appleboy/ssh-action@v1`).
  - `deploy/rastreio-bot.service.example` e `deploy/sudoers-rastreio-bot.example`: templates genéricos do serviço systemd e da regra restrita de `sudoers`.
### Changed
- Removido `prisma/dev.db` e `prisma/dev.db-journal` do índice do Git (`git rm --cached`) para desacoplar o banco SQLite do repositório e evitar conflitos no `git pull` em produção.
- Adicionado `.gitattributes` garantindo que scripts `.sh` sejam sempre commitados com quebra de linha LF.
- Substituídos códigos de rastreamento de exemplo nos testes e documentação por códigos fictícios (`AA123456789BR` / `BB987654321BR`).
- README atualizado com a seção "Deploy Automatizado (Linux / systemd)".

## [1.2.0] - 2026-12-03
### Added
- **Botões inline clicáveis**: o comando `/meus_rastreios` agora lista cada pacote como um botão que consulta o status atualizado na hora; as respostas de rastreamento exibem botões rápidos `🔄 Atualizar` e `🗑️ Remover` (`src/shared/keyboards.ts`, listener `callback_query` em `src/index.ts`).

### Fixed
- **Preservação da descrição personalizada**: o job automático (`NotificationService`) e novas consultas sem apelido não sobrescrevem mais a descrição customizada do pacote; as notificações automáticas agora exibem o apelido salvo.
- **Chamada duplicada eliminada**: a consulta manual em `src/index.ts` chama `TrackingController.getRawData()` apenas 1 vez por mensagem (antes eram 2 requisições HTTP à Wonca para o mesmo código).
- Tratamento de remoção de rastreio inexistente (erro `P2025` do Prisma) nos comandos `/remover` e no botão `🗑️ Remover`.

## [1.1.16] - 2026-12-03
### Changed
- Expandido `.gitignore` para ignorar arquivos `.md` locais (mantendo `README.md` e `CHANGELOG.md`), arquivos de banco SQLite local (`prisma/*.db*`), variáveis de ambiente extras, logs, arquivos temporários e configurações locais de IDE/SO.

## [1.1.15] - 2026-07-31
### Added
- Suporte a envio de descrições junto do código de rastreamento (ex: `AA123456789BR encomenda teste`), ajustando as expressões regulares no `regex.ts`, a extração no `intents.ts` e salvando o texto complementar como descrição do pacote no banco de dados.

## [1.1.14] - 2026-07-31
### Fixed
- Tratada a variável de ambiente `DATABASE_URL` no `PrismaService.ts` para garantir o prefixo `file:` e fallback automático para `"file:./prisma/dev.db"`, evitando o erro `Error validating datasource db: the URL must start with the protocol file:`.

## [1.1.13] - 2026-07-31
### Fixed
- Melhorado o tratamento e log de erros no `TrackingController` e `src/index.ts`, evitando a persistência indevida de mensagens de erro genérico no banco e adicionando tratamento para status 403 da API de rastreamento.

## [1.1.12] - 2026-07-31
### Fixed
- Bloqueada versão do Prisma para `~5.10.2` no `package.json` para evitar atualizações acidentais para o Prisma 7 no ambiente de produção.

## [1.1.11] - 2026-07-31
### Documentation
- Atualização completa do `README.md`: correção da URL do repositório, autor, inclusão da API Wonca, Prisma ORM, comandos do bot, scripts de execução e instruções atualizadas de deploy no Render.

## [1.1.10] - 2026-07-31
### Fixed
- Corrigido erro `TS7006: Parameter 't' implicitly has an 'any' type` adicionando anotação de tipo explícita no callback em `src/index.ts` e tipos de retorno no `TrackingService`.
- Atualizado o script `build` no `package.json` para executar `prisma generate` antes do `tsc`.

## [1.1.9] - 2026-04-09
### Fixed
- Melhoria no binding da porta no Render: alterado de `localhost` para `0.0.0.0` para garantir a detecção correta pelo health check da plataforma.
- Adicionado `Number(port)` explícito no servidor HTTP.

## [1.1.8] - 2026-04-09
### Fixed
- Corrigido erro `MODULE_NOT_FOUND` no Render causado pela ausência da compilação durante o deploy.
- Automatizado o processo de build através do script `postinstall` no `package.json`, garantindo que o compilador TypeScript (`tsc`) seja executado sempre que as dependências forem instaladas.

## [1.1.7] - 2026-04-09
### Fixed
- Corrigido erro de porta não detectada no Render (`Port scan timeout reached`).
- Reestruturado `index.ts` para usar importações dinâmicas (`await import()`): o servidor HTTP de health check agora sobe antes de qualquer código que possa lançar exceção (ex: `TOKEN` ausente).
- No modelo CommonJS gerado pelo `tsc`, as importações estáticas são elevadas (`require()` no topo), fazendo o processo encerrar antes do `.listen()` quando o bot falhava na inicialização. As importações dinâmicas garantem a ordem correta de execução.

## [1.1.6] - 2026-04-08
### Fixed
- Corrigido erro `TS2307: Cannot find module 'vitest'` durante o build de produção no Render.
- Adicionados padrões `**/__tests__/**`, `**/*.test.ts` e `**/*.spec.ts` ao array `exclude` do `tsconfig.json`, impedindo que arquivos de teste sejam incluídos na compilação TypeScript.

## [1.1.5] - 2026-04-08
### Fixed
- Corrigido definitivamente o erro `TS2688: Cannot find type definition file for 'node'` no build do Render.
- Adicionado `"types": ["node"]` explicitamente no `tsconfig.json` para garantir resolução correta dos tipos.
- Movidos `@types/node`, `@types/node-cron` e `@types/node-telegram-bot-api` para `dependencies`, assegurando instalação em ambientes de build que não instalam `devDependencies`.

## [1.1.4] - 2026-04-08
### Fixed
- Correção do erro `TS2688` no Render através da otimização da descoberta automática de tipos no `tsconfig.json`.

## [1.1.3] - 2026-04-08
### Fixed
- Correção de múltiplos erros de compilação TypeScript no Render (falta de reconhecimento de `fetch`, `console` e `process`).
- Correção da versão do `vitest` que estava incorreta no `package.json`.
- Mapeamento correto de `@types` para `devDependencies`.
- Inclusão da biblioteca `DOM` no `tsconfig.json` para garantir compatibilidade com `fetch` global.


## [1.1.2] - 2026-04-08
### Fixed
- Correção de erro de deploy no Render (módulo `dist/index.js` não encontrado).
- Correção de múltiplos erros de compilação TypeScript no Render (falta de `@types/node` e conflitos de modo estrito).
- Correção de timeout de porta no Render (adicionado servidor de health check).

### Added
- Script `render-build` para facilitar a configuração em ambientes de PaaS.


## [1.1.1] - 2026-04-08
### Fixed
- Correção de 15 vulnerabilidades de segurança (incluindo 2 críticas e 1 alta).
- Implementação de `overrides` no `package.json` para forçar versões seguras de dependências transitivas (`form-data`, `qs`, `tough-cookie`, `esbuild`).
- Atualização do `vitest` para v4.1.3.
- Ajuste no script de teste para excluir o diretório `dist`.


## [1.1.0] - 2026-04-08
### Changed
- Substituição da dependência queixosa `rastrojs` por chamadas diretas a API REST do `Link&Track`.
- Migração de `yarn` para `npm`.
- Atualização do motor de inferência de intents (`IntentsRunService`) para suporte à tipagem estrita de Promises e normalização de falas (acentuação e capitalização).
- Atualização global das dependências (Node 22, TypeScript 5, node-telegram-bot-api e outras libs base).
- Otimização do arquivo `tsconfig.json` voltado a ES2020.
- Tratativa de falhas via Try/Catch global previnido memory leaks e node crash-exits.

### Added
- Workflow de CI para Github Actions.
- Suite de testes com `vitest` focado em controlers e utilitários.
- Pipeline de tipagem com `@typescript-eslint`.
