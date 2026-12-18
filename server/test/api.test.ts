import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type Database } from '../src/db/client.js';
import { buildApp } from '../src/app.js';

// Banco PostgreSQL real (PGlite) em memória, com as migrações de verdade.
let database: Database;
let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  database = await createDatabase({});
  app = await buildApp({ db: database.db, jwtSecret: 'x'.repeat(40), rateLimit: false, passwordParams: { N: 2 ** 10, r: 8, p: 1 } });
});
afterAll(async () => {
  await app.close();
  await database.close();
});

type Json = Record<string, any>;
async function call(method: string, url: string, token?: string, body?: unknown) {
  const res = await app.inject({ method: method as 'GET', url, payload: body as Json, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.body ? (res.json() as Json) : ({} as Json) };
}

let counter = 0;
async function newUser() {
  const email = `user${++counter}@teste.com`;
  const r = await call('POST', '/auth/register', undefined, { name: `Usuário ${counter}`, email, password: 'senha-forte-123' });
  expect(r.status).toBe(201);
  const cats = await call('GET', '/categories', r.body.accessToken);
  const cat = (name: string) => cats.body.find((c: Json) => c.name === name).id as string;
  return { ...r.body, email, token: r.body.accessToken as string, cat };
}

describe('autenticação', () => {
  it('cria conta com e-mail normalizado e categorias padrão', async () => {
    const r = await call('POST', '/auth/register', undefined, { name: 'Wagner', email: '  Wagner@Teste.COM ', password: 'senha-forte-123' });
    expect(r.status).toBe(201);
    expect(r.body.user.email).toBe('wagner@teste.com');
    expect(r.body.user).not.toHaveProperty('passwordHash');
    const cats = await call('GET', '/categories', r.body.accessToken);
    expect(cats.body).toHaveLength(8);
  });

  it('recusa e-mail duplicado e senha fraca', async () => {
    expect((await call('POST', '/auth/register', undefined, { name: 'X', email: 'wagner@teste.com', password: 'senha-forte-123' })).status).toBe(409);
    expect((await call('POST', '/auth/register', undefined, { name: 'X', email: 'novo@teste.com', password: '123' })).status).toBe(400);
  });

  it('login: mesma mensagem para e-mail inexistente e senha errada', async () => {
    const a = await call('POST', '/auth/login', undefined, { email: 'nao-existe@teste.com', password: 'qualquer-coisa' });
    const b = await call('POST', '/auth/login', undefined, { email: 'wagner@teste.com', password: 'senha-errada!!' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error).toBe(b.body.error);
    expect((await call('POST', '/auth/login', undefined, { email: 'WAGNER@teste.com', password: 'senha-forte-123' })).status).toBe(200);
  });

  it('bloqueia rotas protegidas sem token ou com token falso', async () => {
    expect((await call('GET', '/me')).status).toBe(401);
    expect((await call('GET', '/me', 'token.falso.aqui')).status).toBe(401);
  });

  it('refresh token é rotativo e reuso derruba todas as sessões', async () => {
    const u = await newUser();
    const r1 = await call('POST', '/auth/refresh', undefined, { refreshToken: u.refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.refreshToken).not.toBe(u.refreshToken);
    // Reapresentar o token antigo (como faria um atacante) invalida também o novo.
    expect((await call('POST', '/auth/refresh', undefined, { refreshToken: u.refreshToken })).status).toBe(401);
    expect((await call('POST', '/auth/refresh', undefined, { refreshToken: r1.body.refreshToken })).status).toBe(401);
  });

  it('logout revoga o refresh token', async () => {
    const u = await newUser();
    expect((await call('POST', '/auth/logout', undefined, { refreshToken: u.refreshToken })).status).toBe(204);
    expect((await call('POST', '/auth/refresh', undefined, { refreshToken: u.refreshToken })).status).toBe(401);
  });
});

describe('isolamento entre usuários', () => {
  it('um usuário não vê, edita nem apaga dados de outro', async () => {
    const a = await newUser();
    const b = await newUser();
    const inc = await call('POST', '/incomes', a.token, { description: 'Salário A', amountCents: 500000, date: '2026-12-05' });
    const exp = await call('POST', '/expenses', a.token, { description: 'Gasto A', amountCents: 1000, date: '2026-12-05', method: 'pix', categoryId: a.cat('Lazer') });

    expect((await call('GET', '/incomes', b.token)).body).toHaveLength(0);
    expect((await call('GET', '/expenses', b.token)).body).toHaveLength(0);
    expect((await call('PATCH', `/incomes/${inc.body.id}`, b.token, { amountCents: 1 })).status).toBe(404);
    expect((await call('DELETE', `/incomes/${inc.body.id}`, b.token)).status).toBe(404);
    expect((await call('DELETE', `/expenses/${exp.body[0].id}`, b.token)).status).toBe(404);
    // B não pode lançar gasto usando categoria de A.
    expect((await call('POST', '/expenses', b.token, { description: 'X', amountCents: 100, date: '2026-12-05', method: 'pix', categoryId: a.cat('Lazer') })).status).toBe(404);
    expect((await call('GET', '/summary?month=2026-12', b.token)).body.balanceCents).toBe(0);
    expect((await call('GET', '/incomes', a.token)).body[0].amountCents).toBe(500000);
  });
});

describe('gastos, parcelas e faturas', () => {
  it('fluxo completo: parcelas, pagamento de fatura, bloqueios e resumo', async () => {
    const u = await newUser();
    await call('POST', '/incomes', u.token, { description: 'Salário', amountCents: 300000, date: '2026-12-05' });
    await call('POST', '/expenses', u.token, { description: 'Mercado', amountCents: 15000, date: '2026-12-06', method: 'debito', categoryId: u.cat('Alimentação') });

    // R$ 1.000 em 3x, comprado dia 26 (depois do fechamento dia 25) → começa na fatura de janeiro.
    const parc = await call('POST', '/expenses', u.token, { description: 'Notebook', amountCents: 100000, date: '2026-12-26', method: 'credito', categoryId: u.cat('Educação'), installments: 3 });
    expect(parc.status).toBe(201);
    expect(parc.body.map((e: Json) => e.amountCents)).toEqual([33334, 33333, 33333]);
    expect(parc.body.map((e: Json) => e.invoiceMonth)).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(parc.body.map((e: Json) => e.date)).toEqual(['2026-12-26', '2027-01-26', '2027-02-26']);

    let s = (await call('GET', '/summary?month=2026-12', u.token)).body;
    expect(s.balanceCents).toBe(300000 - 15000);
    expect(s.pendingCreditCents).toBe(100000);
    expect(s.month.byMethod).toEqual({ debito: 15000, credito: 33334, dinheiro: 0, pix: 0 });

    const inv = (await call('GET', '/invoices', u.token)).body;
    expect(inv.open.map((i: Json) => i.month)).toEqual(['2027-01', '2027-02', '2027-03']);

    expect((await call('POST', '/invoices/2027-01/pay', u.token)).status).toBe(201);
    expect((await call('POST', '/invoices/2027-01/pay', u.token)).status).toBe(409);
    expect((await call('POST', '/invoices/2030-01/pay', u.token)).status).toBe(404);

    s = (await call('GET', '/summary?month=2026-12', u.token)).body;
    expect(s.balanceCents).toBe(300000 - 15000 - 33334);
    expect(s.pendingCreditCents).toBe(66666);

    // Lançar em fatura paga, editar valor da parcela ou excluir a compra: bloqueado.
    expect((await call('POST', '/expenses', u.token, { description: 'X', amountCents: 500, date: '2026-12-20', method: 'credito', categoryId: u.cat('Lazer') })).status).toBe(201); // dez → fatura 2026-12, aberta
    expect((await call('POST', '/expenses', u.token, { description: 'Y', amountCents: 500, date: '2026-12-27', method: 'credito', categoryId: u.cat('Lazer') })).status).toBe(409); // fatura 2027-01, paga
    expect((await call('PATCH', `/expenses/${parc.body[1].id}`, u.token, { amountCents: 1 })).status).toBe(400);
    expect((await call('DELETE', `/expenses/${parc.body[1].id}`, u.token)).status).toBe(409);

    // Renomear compra parcelada vale para todas as parcelas.
    const ren = await call('PATCH', `/expenses/${parc.body[2].id}`, u.token, { description: 'Notebook Dell' });
    expect(ren.body).toHaveLength(3);
    expect(ren.body.every((e: Json) => e.description === 'Notebook Dell')).toBe(true);

    // Desfazer pagamento libera a exclusão do grupo inteiro.
    expect((await call('DELETE', '/invoices/2027-01/pay', u.token)).status).toBe(204);
    expect((await call('DELETE', `/expenses/${parc.body[0].id}`, u.token)).body.deleted).toBe(3);
  });

  it('valida entrada e regras de categoria', async () => {
    const u = await newUser();
    const base = { description: 'A', amountCents: 100, date: '2026-12-01', method: 'pix', categoryId: u.cat('Lazer') };
    expect((await call('POST', '/expenses', u.token, { ...base, amountCents: -5 })).status).toBe(400);
    expect((await call('POST', '/expenses', u.token, { ...base, amountCents: 10.5 })).status).toBe(400);
    expect((await call('POST', '/expenses', u.token, { ...base, date: '2026-02-30' })).status).toBe(400);
    expect((await call('POST', '/expenses', u.token, { ...base, installments: 3 })).status).toBe(400); // parcelar só no crédito
    expect((await call('POST', '/expenses', u.token, base)).status).toBe(201);
    expect((await call('DELETE', `/categories/${u.cat('Lazer')}`, u.token)).status).toBe(409);
    expect((await call('POST', '/categories', u.token, { name: 'Lazer' })).status).toBe(409);
    expect((await call('DELETE', `/categories/${u.cat('Saúde')}`, u.token)).status).toBe(204);
  });

  it('editar gasto à vista para crédito recalcula a fatura pelo dia de fechamento', async () => {
    const u = await newUser();
    await call('PATCH', '/me/settings', u.token, { closingDay: 10 });
    const [e] = (await call('POST', '/expenses', u.token, { description: 'TV', amountCents: 200000, date: '2026-12-15', method: 'debito', categoryId: u.cat('Lazer') })).body;
    expect(e.invoiceMonth).toBeNull();
    const [ed] = (await call('PATCH', `/expenses/${e.id}`, u.token, { method: 'credito' })).body;
    expect(ed.invoiceMonth).toBe('2027-01');
  });
});

describe('sincronização', () => {
  const backup = {
    app: 'crimsonfinance',
    version: 1,
    data: {
      categories: [{ id: 1, name: 'Casa' }, { id: 7, name: 'Jogos' }],
      incomes: [{ id: 1, description: 'Freela', amountCents: 80000, date: '2026-11-10' }],
      expenses: [
        { id: 1, description: 'Steam', amountCents: 9990, date: '2026-11-12', method: 'credito', categoryId: 7, invoiceMonth: '2026-11' },
        { id: 2, description: 'Aluguel', amountCents: 50000, date: '2026-11-05', method: 'pix', categoryId: 1 },
      ],
      paidInvoices: [{ month: '2026-11', amountCents: 9990, paidAt: '2026-11-30' }],
      settings: [{ key: 'closingDay', value: 20 }],
    },
  };

  it('envia, baixa no mesmo formato do backup e detecta conflito', async () => {
    const u = await newUser();
    const v0 = (await call('GET', '/me', u.token)).body.dataVersion;

    const put = await call('PUT', '/sync', u.token, { baseVersion: v0, backup });
    expect(put.status).toBe(200);
    expect(put.body.counts).toEqual({ categories: 2, incomes: 1, expenses: 2, paidInvoices: 1 });

    const got = (await call('GET', '/sync', u.token)).body;
    expect(got.app).toBe('crimsonfinance');
    expect(got.serverVersion).toBe(put.body.serverVersion);
    expect(got.data.settings).toEqual([{ key: 'closingDay', value: 20 }]);
    const steam = got.data.expenses.find((e: Json) => e.description === 'Steam');
    expect(got.data.categories.find((c: Json) => c.id === steam.categoryId).name).toBe('Jogos');
    expect((await call('GET', '/summary?month=2026-11', u.token)).body.balanceCents).toBe(80000 - 50000 - 9990);

    // Outro "dispositivo" altera os dados → envio com versão antiga é recusado.
    await call('POST', '/incomes', u.token, { description: 'Outro PC', amountCents: 100, date: '2026-12-01' });
    const stale = await call('PUT', '/sync', u.token, { baseVersion: put.body.serverVersion, backup });
    expect(stale.status).toBe(409);
    expect(stale.body.serverVersion).toBeGreaterThan(put.body.serverVersion);

    // Forçar substitui.
    expect((await call('PUT', '/sync', u.token, { baseVersion: 0, force: true, backup })).status).toBe(200);
    expect((await call('GET', '/incomes', u.token)).body).toHaveLength(1);

    // O que foi baixado pode ser reenviado sem perdas (ida e volta).
    const again = await call('PUT', '/sync', u.token, { baseVersion: (await call('GET', '/me', u.token)).body.dataVersion, backup: { app: got.app, version: got.version, data: got.data } });
    expect(again.status).toBe(200);
    expect(again.body.counts).toEqual({ categories: 2, incomes: 1, expenses: 2, paidInvoices: 1 });
  });

  it('rejeita backup com categoria inexistente sem apagar nada', async () => {
    const u = await newUser();
    const bad = { ...backup, data: { ...backup.data, expenses: [{ ...backup.data.expenses[0], categoryId: 99 }] } };
    expect((await call('PUT', '/sync', u.token, { baseVersion: 0, force: true, backup: bad })).status).toBe(400);
    expect((await call('GET', '/categories', u.token)).body).toHaveLength(8);
  });
});

describe('conta (LGPD)', () => {
  it('exclusão exige senha e apaga tudo', async () => {
    const u = await newUser();
    await call('POST', '/incomes', u.token, { description: 'S', amountCents: 100, date: '2026-12-01' });
    expect((await call('DELETE', '/me', u.token, { password: 'errada-errada' })).status).toBe(401);
    expect((await call('DELETE', '/me', u.token, { password: 'senha-forte-123' })).status).toBe(204);
    expect((await call('POST', '/auth/login', undefined, { email: u.email, password: 'senha-forte-123' })).status).toBe(401);
    expect((await call('GET', '/me', u.token)).status).toBe(401);
  });
});
