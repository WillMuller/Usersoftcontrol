// Testes da API do UserSoft Control — rodam com o test runner do próprio Node.
// Para rodar: npm test
// Os testes sobem o servidor numa porta de teste, com um arquivo de dados
// temporário, e apagam tudo no final.

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PORT = 3101;
const BASE = `http://localhost:${PORT}`;
const TEST_DATA = path.join(__dirname, 'data.test.json');

let server;

before(async () => {
  if (fs.existsSync(TEST_DATA)) fs.unlinkSync(TEST_DATA);
  server = spawn('node', ['server.js'], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(PORT), DATA_FILE: TEST_DATA },
  });
  // Espera o servidor subir
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`${BASE}/api/summary`);
      if (res.ok) return;
    } catch {
      // ainda subindo
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('O servidor de teste não subiu.');
});

after(() => {
  server.kill();
  if (fs.existsSync(TEST_DATA)) fs.unlinkSync(TEST_DATA);
});

async function post(route, body) {
  const res = await fetch(`${BASE}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

async function put(route, body) {
  const res = await fetch(`${BASE}${route}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

test('começa vazio, só com os 4 papéis padrão', async () => {
  const state = await (await fetch(`${BASE}/api/state`)).json();
  assert.strictEqual(state.people.length, 0);
  assert.strictEqual(state.roles.length, 4);
  assert.deepStrictEqual(
    state.roles.map((r) => r.name),
    ['Administrador', 'Gerente', 'Operador', 'Visualizador'],
  );
  assert.strictEqual(state.summary.totalPeople, 0);
});

test('cadastra uma pessoa e registra o evento', async () => {
  const { status, data } = await post('/api/people', {
    name: 'Ana Souza',
    email: 'ana@empresa.com',
    phone: '48999990000',
    position: 'Vendedora',
    department: 'Vendas',
    roleId: 3,
  });
  assert.strictEqual(status, 201);
  assert.strictEqual(data.name, 'Ana Souza');
  assert.strictEqual(data.roleName, 'Operador');
  assert.strictEqual(data.accessStatus, 'liberado');

  const events = await (await fetch(`${BASE}/api/events`)).json();
  assert.strictEqual(events.length, 1);
  assert.strictEqual(events[0].type, 'cadastro');
  assert.strictEqual(events[0].personName, 'Ana Souza');
});

test('rejeita pessoa sem e-mail válido e com e-mail repetido', async () => {
  const semEmail = await post('/api/people', { name: 'João', email: 'nao-e-email', roleId: 2 });
  assert.strictEqual(semEmail.status, 400);

  const repetido = await post('/api/people', { name: 'Ana 2', email: 'ana@empresa.com', roleId: 2 });
  assert.strictEqual(repetido.status, 400);
});

test('suspende o acesso e registra no log', async () => {
  const { status, data } = await post('/api/people/1/access', { status: 'suspenso' });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.accessStatus, 'suspenso');

  const summary = await (await fetch(`${BASE}/api/summary`)).json();
  assert.strictEqual(summary.byStatus.suspenso, 1);
  assert.strictEqual(summary.byStatus.liberado, 0);

  const events = await (await fetch(`${BASE}/api/events`)).json();
  assert.ok(events.some((e) => e.type === 'suspenso'));
});

test('troca o papel da pessoa e registra a troca', async () => {
  const { status, data } = await put('/api/people/1', {
    name: 'Ana Souza',
    email: 'ana@empresa.com',
    roleId: 2,
  });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.roleName, 'Gerente');

  const events = await (await fetch(`${BASE}/api/events`)).json();
  assert.ok(events.some((e) => e.type === 'troca_papel'));
});

test('não deixa excluir papel do sistema nem papel em uso', async () => {
  const sistema = await fetch(`${BASE}/api/roles/1`, { method: 'DELETE' });
  assert.strictEqual(sistema.status, 400);

  const emUso = await fetch(`${BASE}/api/roles/2`, { method: 'DELETE' });
  assert.strictEqual(emUso.status, 400);
});

test('cria um papel novo e depois exclui', async () => {
  const { status, data } = await post('/api/roles', {
    name: 'Financeiro',
    description: 'Cuida do caixa e das contas.',
    permissions: [
      { module: 'visao_geral', level: 'view' },
      { module: 'pessoas', level: 'view' },
      { module: 'papeis', level: 'none' },
      { module: 'acessos', level: 'view' },
    ],
  });
  assert.strictEqual(status, 201);
  assert.strictEqual(data.name, 'Financeiro');

  const del = await fetch(`${BASE}/api/roles/${data.id}`, { method: 'DELETE' });
  assert.strictEqual(del.status, 204);
});

test('filtra pessoas por busca e por status', async () => {
  await post('/api/people', { name: 'Carlos Lima', email: 'carlos@empresa.com', roleId: 4 });
  const busca = await (await fetch(`${BASE}/api/people?search=carlos`)).json();
  assert.strictEqual(busca.length, 1);
  const suspensos = await (await fetch(`${BASE}/api/people?accessStatus=suspenso`)).json();
  assert.strictEqual(suspensos.length, 1);
  assert.strictEqual(suspensos[0].name, 'Ana Souza');
});

// ---------- Acesso temporário com expiração ----------

function dataRelativa(dias) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

test('acesso temporário com data futura fica liberado e aparece como vencendo', async () => {
  const { status, data } = await post('/api/people', {
    name: 'Estagiária Temporária',
    email: 'estagiaria@empresa.com',
    roleId: 4,
    accessExpiresAt: dataRelativa(3),
  });
  assert.strictEqual(status, 201);
  assert.strictEqual(data.accessStatus, 'liberado');
  assert.strictEqual(data.accessExpiresAt, dataRelativa(3));

  const summary = await (await fetch(`${BASE}/api/summary`)).json();
  assert.strictEqual(summary.expiringSoonCount, 1);
  assert.strictEqual(summary.expiringSoon[0].name, 'Estagiária Temporária');
});

test('acesso temporário vencido é suspenso sozinho e registrado no log', async () => {
  const { status, data } = await post('/api/people', {
    name: 'Prestador Antigo',
    email: 'prestador@empresa.com',
    roleId: 3,
    accessExpiresAt: dataRelativa(-1), // venceu ontem
  });
  assert.strictEqual(status, 201);
  assert.strictEqual(data.accessStatus, 'suspenso');

  const events = await (await fetch(`${BASE}/api/events?type=expirado`)).json();
  assert.strictEqual(events.length, 1);
  assert.strictEqual(events[0].personName, 'Prestador Antigo');
});

test('renovar o prazo libera o acesso temporário de novo', async () => {
  const people = await (await fetch(`${BASE}/api/people?search=prestador`)).json();
  const { status, data } = await post(`/api/people/${people[0].id}/access`, {
    status: 'liberado',
    accessExpiresAt: dataRelativa(30),
  });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.accessStatus, 'liberado');
  assert.strictEqual(data.accessExpiresAt, dataRelativa(30));

  // Tirar o prazo deixa o acesso permanente
  const permanente = await post(`/api/people/${people[0].id}/access`, {
    status: 'liberado',
    accessExpiresAt: null,
  });
  assert.strictEqual(permanente.data.accessExpiresAt, null);
  assert.strictEqual(permanente.data.accessStatus, 'liberado');
});

test('rejeita data de expiração inválida', async () => {
  const invalida = await post('/api/people', {
    name: 'Data Errada',
    email: 'data@empresa.com',
    roleId: 4,
    accessExpiresAt: '31/12/2026',
  });
  assert.strictEqual(invalida.status, 400);

  const inexistente = await post('/api/people', {
    name: 'Data Errada',
    email: 'data@empresa.com',
    roleId: 4,
    accessExpiresAt: '2026-02-30',
  });
  assert.strictEqual(inexistente.status, 400);
});

test('health check responde ok sem expor dados de pessoas', async () => {
  const res = await fetch(`${BASE}/api/health`);
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(await res.json(), { status: 'ok', service: 'usersoft-control' });
});

test('eventos aceitam limite de resultados', async () => {
  const all = await (await fetch(`${BASE}/api/events`)).json();
  assert.ok(all.length >= 2);
  const limited = await (await fetch(`${BASE}/api/events?limit=1`)).json();
  assert.strictEqual(limited.length, 1);
});

test('filtros de pessoas inválidos retornam 400', async () => {
  const badStatus = await fetch(`${BASE}/api/people?accessStatus=desconhecido`);
  assert.strictEqual(badStatus.status, 400);

  const badRole = await fetch(`${BASE}/api/people?roleId=abc`);
  assert.strictEqual(badRole.status, 400);

  const ok = await fetch(`${BASE}/api/people?accessStatus=liberado&roleId=1`);
  assert.strictEqual(ok.status, 200);
});
