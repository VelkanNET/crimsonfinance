# CrimsonFinance

**CrimsonFinance** é um gerenciador de gastos pessoal **offline-first**. Com ele você:

- registra rendas e despesas por método de pagamento (débito, crédito, dinheiro ou Pix);
- parcela compras no cartão;
- acompanha cada fatura antes de pagar;
- vê em gráficos para onde vai o seu dinheiro.

O app é **offline-first**: os dados ficam no próprio navegador via **IndexedDB** (com **Dexie**), e ele funciona sem internet e sem cadastro. Quem quiser pode criar uma conta e sincronizar os dados com a **API própria** (Node + PostgreSQL), para usar em outro dispositivo.

> Desenvolvido por **Wagner Marques** · Crimson Genesis Studio
>
> 🔗 **Demo:** https://SEU-USUARIO.github.io/crimsonfinance/
>
> ![CI](https://github.com/SEU-USUARIO/crimsonfinance/actions/workflows/ci.yml/badge.svg)

## 🏗️ Arquitetura

```
┌──────────────────────────┐        HTTPS + JWT        ┌─────────────────────────┐      ┌──────────────┐
│  App (React + TS)        │ ───────────────────────▶ │  API (Fastify + TS)      │ ───▶ │  PostgreSQL   │
│  Web · Desktop (Electron)│   /auth  /sync  /summary  │  Zod · Drizzle · scrypt │      │  (Neon)       │
│  IndexedDB (offline)     │ ◀─────────────────────── │  Render                 │      └──────────────┘
└──────────────────────────┘                           └─────────────────────────┘
       GitHub Pages                                           server/
```

---

## ✨ Funcionalidades

- **Rendas e gastos** com descrição, valor, data, categoria e método de pagamento (débito, crédito, dinheiro e **Pix**).
- **Edição e exclusão** de qualquer lançamento.
- **Compras parceladas** no crédito, de 2x a 24x.
  - Cada parcela cai na fatura do mês certo.
  - Os centavos que sobram da divisão vão para a 1ª parcela (ex.: R$ 1.000 em 3x = R$ 333,34 + R$ 333,33 + R$ 333,33).
  - Excluir a compra remove todas as parcelas.
- **Saldo real**: gastos no crédito só saem do saldo quando a fatura é paga, como acontece na vida real.
- **Faturas do cartão**
  - Dia de fechamento configurável: compras feitas depois dele entram na fatura do mês seguinte.
  - Faturas em aberto (atuais e futuras) com a lista de compras de cada uma.
  - Botão para marcar a fatura como paga, com opção de desfazer.
- **Gráficos interativos** (Recharts)
  - Total gasto por categoria.
  - Total gasto por método de pagamento.
- **Filtro por mês** e por tipo ou método na lista de lançamentos.
- **Configurações**
  - Criar e remover categorias (a remoção é bloqueada se houver gastos usando a categoria).
  - **Backup**: exportar e importar todos os dados em JSON.
  - Resetar rendas, gastos e faturas (é preciso digitar `RESETAR` para confirmar).
- **Conta na nuvem (opcional)**
  - Criar conta, entrar e sair, com sessão renovada automaticamente.
  - Enviar e baixar os dados, com **detecção de conflito** quando outro dispositivo alterou os dados antes.
  - Excluir a conta e todos os dados da nuvem (LGPD).
  - Aviso quando o servidor gratuito está "acordando".

## 🛠️ Tecnologias

- [React 19](https://react.dev/)
- [TypeScript](https://www.typescriptlang.org/) (modo `strict`)
- [Vite](https://vite.dev/)
- [Tailwind CSS v4](https://tailwindcss.com/)
- [Dexie](https://dexie.org/) + `dexie-react-hooks` (IndexedDB reativo)
- [Recharts](https://recharts.org/)
- [Electron](https://www.electronjs.org/) (app desktop para Windows)
- **Back-end:** Node.js, [Fastify](https://fastify.dev/), PostgreSQL, [Drizzle ORM](https://orm.drizzle.team/), [Zod](https://zod.dev/), JWT. Veja o [README da API](server/README.md).
- **Testes:** [Vitest](https://vitest.dev/), com 20 testes de lógica no app e 13 testes de integração na API.
- GitHub Actions + GitHub Pages (deploy automático)

## 🧠 Decisões técnicas

| Decisão | Motivo |
| --- | --- |
| Valores em **centavos inteiros** (`amountCents`) | Evita erros de ponto flutuante (`0.1 + 0.2 !== 0.3`) em somas de dinheiro. |
| `useLiveQuery` do Dexie | A interface reage automaticamente a qualquer escrita no banco, sem estado global extra. |
| Parcela = 1 registro por fatura, ligado por `installmentGroup` | Gráficos e faturas de cada mês mostram só a parcela daquele mês, e a compra inteira continua sendo apagada de uma vez. |
| Mês da fatura gravado na compra (`invoiceMonth`) | Mudar o dia de fechamento depois não bagunça faturas antigas. |
| Fatura paga guarda um **snapshot** do valor | O histórico de pagamentos não muda se algo for editado depois. |
| Alterações em fatura já paga são bloqueadas | O saldo e a fatura nunca ficam inconsistentes. Para mexer, é preciso desfazer o pagamento. |
| Diálogos próprios em vez de `confirm()`/`prompt()` | Visual consistente, e funcionam também em ambientes que bloqueiam os diálogos nativos (iframes com sandbox). |
| Backup em JSON validado antes de apagar | Um arquivo inválido nunca apaga seus dados atuais. |
| Nuvem opcional, app continua offline-first | Ninguém é obrigado a criar conta; sem internet, tudo segue funcionando. |
| Sincronização usa o mesmo formato do backup | Uma única validação e um único caminho de escrita (`replaceAllData`), testados dos dois lados. |
| Renovação de sessão compartilhada entre requisições | Várias chamadas que recebem 401 ao mesmo tempo disparam **uma** renovação só, sem "queimar" o refresh token rotativo. |
| Migração de esquema versionada (Dexie `version(2)`) | Quem já usava a v1 é atualizado sem perder nada. |

## 🗂️ Estrutura

```
src/
├── db.ts                  # Esquema Dexie e migrações
├── lib/api.ts             # Cliente da API (sessão, refresh automático, sync)
├── lib/
│   ├── money.ts           # Conversão BRL ⇄ centavos
│   ├── dates.ts           # Datas locais, mês da fatura, soma de meses
│   ├── installments.ts    # Divisão em parcelas
│   ├── summary.ts         # Saldo, crédito pendente, recortes por mês
│   ├── backup.ts          # Exportar / importar / resetar
│   └── useFinance.ts      # Hook reativo com todos os dados
└── components/            # Painel, formulários, gráficos, lançamentos, crédito, configurações, diálogos
server/                    # API REST (ver server/README.md)
electron/                  # App desktop
.github/workflows/         # CI (testes) e deploy no GitHub Pages
render.yaml                # Deploy da API no Render
```

## 🚀 Como rodar o projeto

Requisito: **Node.js 20.19 ou mais novo** ([baixe a versão LTS](https://nodejs.org/)). O `npm` já vem junto.

```bash
# Clonar o repositório
git clone https://github.com/SEU-USUARIO/crimsonfinance.git

# Acessar a pasta
cd crimsonfinance

# Instalar as dependências
npm install

# Rodar em modo de desenvolvimento (abre em http://localhost:5173)
npm run dev
```

Outros comandos:

| Comando | O que faz |
| --- | --- |
| `npm run build` | Gera a versão de produção em `dist/`. |
| `npm run build:single` | Gera **um único `index.html`** em `dist-single/` que abre com dois cliques, sem servidor. |
| `npm run preview` | Serve a versão de produção localmente. |
| `npm test` | Roda os testes do app. |

Para usar a nuvem localmente, rode a API em outro terminal (`cd server`, `npm install`, `npm run dev`). O app procura a API em `http://localhost:3333` por padrão.

### 🪟 Windows: erro "a execução de scripts foi desabilitada"

O PowerShell bloqueia o `npm.ps1` por padrão. Há duas saídas:

- usar `npm.cmd` no lugar de `npm` (ex.: `npm.cmd install`); ou
- liberar uma vez para o seu usuário: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

## 🖥️ App desktop (Windows)

O CrimsonFinance também roda como programa de computador, com [Electron](https://www.electronjs.org/).

| Comando | O que faz |
| --- | --- |
| `npm run desktop` | Abre o app numa janela própria (para testar). |
| `npm run dist:win` | Gera a pasta `release/CrimsonFinance-win32-x64/` com o `CrimsonFinance.exe`. |

No app desktop, os dados ficam em `%APPDATA%\CrimsonFinance`, separados dos dados da versão web. Use Exportar/Importar backup para levar seus lançamentos de uma versão para a outra.

## 🌐 Publicar online (grátis)

**1. API e banco:** siga o [passo a passo do README da API](server/README.md#deploy-grátis-render--neon). São uns 10 minutos, com o Render hospedando a API e o Neon hospedando o banco.

**2. App no GitHub Pages:** o workflow em `.github/workflows/deploy.yml` publica o app sozinho a cada `push` na `main`.

1. No repositório, vá em **Settings → Pages → Source** e escolha **GitHub Actions**.
2. Em **Settings → Secrets and variables → Actions → Variables**, crie `VITE_API_URL` com o endereço da sua API (ex.: `https://crimsonfinance-api.onrender.com`).
3. Vá em **Actions → Deploy no GitHub Pages → Run workflow**. O app fica em `https://SEU-USUARIO.github.io/crimsonfinance/`.

Sem conta, cada visitante tem os **próprios** dados, salvos no navegador dele.

## ⚠️ Limitações conhecidas

- Os dados ficam **só no navegador onde foram criados**. Limpar os dados do site ou trocar de navegador/computador apaga tudo, então exporte backups com frequência.
- Numa compra parcelada só dá para editar a descrição e a categoria. Para mudar valor, data ou número de parcelas, exclua e lance de novo.
- A sincronização é manual e por "foto completa" (enviar/baixar), não em tempo real. Em caso de conflito, o usuário escolhe qual versão fica; não há mescla automática de alterações.
- No plano gratuito, a API leva cerca de 1 minuto para responder depois de 15 minutos sem uso.

## 📄 Licença

MIT © Wagner Marques
