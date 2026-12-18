# CrimsonFinance API

API REST do CrimsonFinance: contas de usuário, lançamentos, parcelas, faturas, resumo financeiro e sincronização com o app.

**Stack:** Node.js · TypeScript · Fastify 5 · PostgreSQL · Drizzle ORM · Zod · JWT · Vitest

## Rodar no seu computador

Não precisa instalar PostgreSQL: sem `DATABASE_URL`, a API usa o **PGlite** (PostgreSQL de verdade, compilado para WebAssembly) e guarda os dados em `server/.data/`.

```bash
cd server
npm install
npm run dev
```

- API: http://localhost:3333
- Documentação interativa (Swagger): http://localhost:3333/docs

> **Windows:** se o PowerShell bloquear o `npm`, use `npm.cmd` (ex.: `npm.cmd run dev`).

Para usar um PostgreSQL de verdade, copie `.env.example` para `.env` e preencha `DATABASE_URL`.

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm run dev` | API com recarga automática ao salvar. |
| `npm test` | 13 testes de integração contra um PostgreSQL em memória, usando as migrações reais. |
| `npm run typecheck` | Verificação de tipos. |
| `npm run build` / `npm start` | Compila e roda a versão de produção. |
| `npm run db:generate` | Gera uma nova migração depois de alterar `src/db/schema.ts`. |

## Endpoints

| Método | Rota | Descrição |
| --- | --- | --- |
| POST | `/auth/register` · `/auth/login` | Criar conta / entrar |
| POST | `/auth/refresh` · `/auth/logout` | Renovar sessão / sair |
| GET · PATCH · DELETE | `/me` · `/me/settings` | Conta, dia de fechamento, exclusão da conta |
| GET · POST · PATCH · DELETE | `/categories` | Categorias |
| GET · POST · PATCH · DELETE | `/incomes` | Rendas (`?month=AAAA-MM`) |
| GET · POST · PATCH · DELETE | `/expenses` | Gastos e parcelas (`?month=` `&method=`) |
| GET | `/invoices` | Faturas em aberto e pagas |
| POST · DELETE | `/invoices/:month/pay` | Pagar / desfazer pagamento |
| GET | `/summary?month=AAAA-MM` | Saldo, crédito pendente, totais por categoria e método |
| GET · PUT | `/sync` | Baixar / enviar todos os dados (formato do backup do app) |

Os detalhes de cada rota, com exemplos e validações, estão em `/docs`.

## Segurança

- **Senhas:** hash com `scrypt` (nativo do Node, parâmetros da recomendação OWASP), salt aleatório e comparação em tempo constante.
- **Login sem vazamento de informação:** a mesma mensagem e o mesmo tempo de resposta para e-mail inexistente e para senha errada, então não dá para descobrir quem tem conta.
- **Sessão:**
  - JWT de acesso com validade de 15 minutos.
  - Refresh token aleatório de 256 bits, **rotativo** a cada uso e guardado no banco **só como hash** SHA-256.
  - **Detecção de roubo:** se um refresh token já usado aparecer de novo, todas as sessões do usuário são derrubadas.
- **Isolamento:** toda consulta filtra por `user_id`. Os testes verificam que um usuário não lê, edita nem apaga dados de outro.
- **Limite de tentativas** no login e no cadastro, contado pelo IP real do cliente mesmo atrás de proxy.
- **Integridade no banco:** chaves estrangeiras, `CHECK` de valor positivo, `CHECK` "crédito ⇔ tem fatura" e unicidade de categoria por usuário.
- **LGPD:** `DELETE /me` (com confirmação de senha) apaga a conta e todos os dados em cascata.
- **Produção:** a API não inicia sem um `JWT_SECRET` de pelo menos 32 caracteres.

## Decisões de arquitetura

| Decisão | Motivo |
| --- | --- |
| Dinheiro em centavos inteiros (`integer`) | Sem erro de ponto flutuante; somas exatas no SQL. |
| Agregações do resumo no PostgreSQL (`SUM`, `GROUP BY`) | O banco faz o cálculo e não é preciso carregar todos os lançamentos na memória. |
| Filtro por mês como intervalo de datas | Aproveita o índice `(user_id, date)`. |
| Sincronização por snapshot com **controle de concorrência otimista** (`data_version` + `SELECT … FOR UPDATE`) | Dois dispositivos não sobrescrevem um ao outro em silêncio: a API responde `409` e o usuário decide. |
| Mesmo formato do backup JSON do app | Um arquivo baixado da nuvem também serve de backup local, e vice-versa. |
| PGlite nos testes e no desenvolvimento | Os testes rodam num PostgreSQL de verdade, sem Docker. |

## Deploy grátis (Render + Neon)

1. **Banco:** crie um projeto no [Neon](https://neon.com) e copie a *connection string* (ela termina com `?sslmode=require`).
2. **API:** no [Render](https://render.com), vá em **New → Blueprint** e selecione o repositório. O arquivo `render.yaml` na raiz configura tudo. Quando o Render pedir, cole a connection string em `DATABASE_URL`. O `JWT_SECRET` é gerado automaticamente.
3. As migrações rodam sozinhas quando a API inicia. Teste em `https://SEU-SERVICO.onrender.com/health`.

> ⚠️ **Plano gratuito:** a API "dorme" depois de 15 minutos sem uso, e o primeiro acesso seguinte leva cerca de 1 minuto. O app avisa quando isso acontece.
