// UserSoft Control — API REST em Node.js + Express
// Controle de usuários e funcionários: pessoas, papéis com matriz de
// permissões e registro automático de acessos.
// Os dados ficam salvos em data.json, na mesma pasta.

const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// GET /api/health — verificação rápida de que a API está no ar
// (para monitoramento e Docker). Não expõe nenhum dado de pessoas.
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'usersoft-control' });
});

// ---------- Papéis padrão e módulos ----------

const MODULES = ['visao_geral', 'pessoas', 'papeis', 'acessos'];
const LEVELS = ['none', 'view', 'edit', 'full'];
const ACCESS_STATUSES = ['liberado', 'suspenso', 'removido'];

const DEFAULT_ROLES = [
  {
    id: 1,
    name: 'Administrador',
    description: 'Acesso total a todos os módulos do sistema.',
    is_system: true,
    permissions: [
      { module: 'visao_geral', level: 'full' },
      { module: 'pessoas', level: 'full' },
      { module: 'papeis', level: 'full' },
      { module: 'acessos', level: 'full' },
    ],
  },
  {
    id: 2,
    name: 'Gerente',
    description: 'Gerencia pessoas e acompanha o registro; só consulta os papéis.',
    is_system: true,
    permissions: [
      { module: 'visao_geral', level: 'edit' },
      { module: 'pessoas', level: 'full' },
      { module: 'papeis', level: 'view' },
      { module: 'acessos', level: 'view' },
    ],
  },
  {
    id: 3,
    name: 'Operador',
    description: 'Usa o dia a dia: cadastra e edita pessoas e consulta o registro.',
    is_system: true,
    permissions: [
      { module: 'visao_geral', level: 'view' },
      { module: 'pessoas', level: 'edit' },
      { module: 'papeis', level: 'none' },
      { module: 'acessos', level: 'view' },
    ],
  },
  {
    id: 4,
    name: 'Visualizador',
    description: 'Somente leitura da visão geral e das pessoas.',
    is_system: true,
    permissions: [
      { module: 'visao_geral', level: 'view' },
      { module: 'pessoas', level: 'view' },
      { module: 'papeis', level: 'none' },
      { module: 'acessos', level: 'none' },
    ],
  },
];

// ---------- Persistência (arquivo JSON) ----------

function defaultData() {
  return {
    people: [],
    roles: JSON.parse(JSON.stringify(DEFAULT_ROLES)),
    events: [],
    nextPersonId: 1,
    nextRoleId: 5,
    nextEventId: 1,
  };
}

function loadData() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (!Array.isArray(data.roles) || data.roles.length === 0) {
      data.roles = JSON.parse(JSON.stringify(DEFAULT_ROLES));
    }
    return data;
  } catch {
    return defaultData();
  }
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

// ---------- Acesso temporário (expiração) ----------

// Data de hoje no formato AAAA-MM-DD (UTC, mesmo padrão dos registros).
function todayString() {
  return new Date().toISOString().slice(0, 10);
}

// Aceita vazio/null (acesso sem prazo) ou uma data válida AAAA-MM-DD.
function isValidExpiry(value) {
  if (value === undefined || value === null || value === '') return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeExpiry(value) {
  return value ? value : null;
}

function formatDateBR(isoDate) {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

// Suspende automaticamente quem tinha acesso temporário já vencido
// (vale até o fim do dia da data escolhida) e registra no log.
// Retorna true se algo mudou.
function expireTemporaryAccess(data) {
  const today = todayString();
  let changed = false;
  for (const person of data.people) {
    if (person.accessStatus === 'liberado' && person.accessExpiresAt && person.accessExpiresAt < today) {
      person.accessStatus = 'suspenso';
      logEvent(
        data,
        'expirado',
        person.id,
        person.name,
        `Acesso temporário de ${person.name} expirou em ${formatDateBR(person.accessExpiresAt)} e foi suspenso automaticamente.`,
      );
      changed = true;
    }
  }
  return changed;
}

// Carrega os dados já aplicando as expirações vencidas (e salvando, se mudou).
function loadDataWithExpirations() {
  const data = loadData();
  if (expireTemporaryAccess(data)) saveData(data);
  return data;
}

function logEvent(data, type, personId, personName, detail) {
  const event = {
    id: data.nextEventId++,
    type,
    personId: personId || null,
    personName: personName || null,
    detail: detail || '',
    createdAt: new Date().toISOString(),
  };
  data.events.unshift(event);
  return event;
}

// ---------- Validação ----------

function validatePerson(body, data, ignoreId) {
  if (!body || typeof body.name !== 'string' || !body.name.trim()) {
    return 'A pessoa precisa de um nome.';
  }
  if (typeof body.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) {
    return 'Informe um e-mail válido.';
  }
  const email = body.email.trim().toLowerCase();
  if (data.people.some((p) => p.email.toLowerCase() === email && p.id !== ignoreId)) {
    return 'Já existe uma pessoa com esse e-mail.';
  }
  if (!Number.isInteger(body.roleId) || !data.roles.some((r) => r.id === body.roleId)) {
    return 'Escolha um papel válido.';
  }
  if (body.accessStatus && !ACCESS_STATUSES.includes(body.accessStatus)) {
    return 'Status de acesso inválido.';
  }
  if (!isValidExpiry(body.accessExpiresAt)) {
    return 'A data de expiração do acesso precisa ser uma data válida (AAAA-MM-DD) ou ficar vazia.';
  }
  return null;
}

function normalizePermissions(input) {
  if (!Array.isArray(input)) return null;
  const permissions = [];
  for (const module of MODULES) {
    const found = input.find((p) => p && p.module === module);
    if (!found || !LEVELS.includes(found.level)) return null;
    permissions.push({ module, level: found.level });
  }
  return permissions;
}

function validateRole(body, data, ignoreId) {
  if (!body || typeof body.name !== 'string' || !body.name.trim()) {
    return 'O papel precisa de um nome.';
  }
  const name = body.name.trim().toLowerCase();
  if (data.roles.some((r) => r.name.toLowerCase() === name && r.id !== ignoreId)) {
    return 'Já existe um papel com esse nome.';
  }
  if (!normalizePermissions(body.permissions)) {
    return 'A matriz de permissões precisa de um nível válido (none, view, edit ou full) para cada módulo.';
  }
  return null;
}

function withRoleName(data, person) {
  const role = data.roles.find((r) => r.id === person.roleId);
  return { ...person, roleName: role ? role.name : null };
}

// ---------- Resumo ----------

function buildSummary(data) {
  const byStatus = { liberado: 0, suspenso: 0, removido: 0 };
  const byDepartment = {};
  for (const person of data.people) {
    byStatus[person.accessStatus] = (byStatus[person.accessStatus] || 0) + 1;
    const dept = person.department && person.department.trim() ? person.department.trim() : 'Sem departamento';
    byDepartment[dept] = (byDepartment[dept] || 0) + 1;
  }
  // Acessos temporários vencendo nos próximos 7 dias (incluindo hoje)
  const today = todayString();
  const limit = new Date(`${today}T12:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + 7);
  const limitString = limit.toISOString().slice(0, 10);
  const expiringSoon = data.people
    .filter(
      (p) =>
        p.accessStatus === 'liberado' &&
        p.accessExpiresAt &&
        p.accessExpiresAt >= today &&
        p.accessExpiresAt <= limitString,
    )
    .map((p) => ({ id: p.id, name: p.name, accessExpiresAt: p.accessExpiresAt }))
    .sort((a, b) => a.accessExpiresAt.localeCompare(b.accessExpiresAt));
  return {
    totalPeople: data.people.length,
    byStatus,
    byDepartment,
    totalRoles: data.roles.length,
    recentEvents: data.events.slice(0, 5),
    expiringSoon,
    expiringSoonCount: expiringSoon.length,
  };
}

// ---------- Rotas: estado e resumo ----------

app.get('/api/state', (req, res) => {
  const data = loadDataWithExpirations();
  res.json({
    people: data.people.map((p) => withRoleName(data, p)),
    roles: data.roles.map((r) => ({
      ...r,
      people_count: data.people.filter((p) => p.roleId === r.id).length,
    })),
    events: data.events,
    summary: buildSummary(data),
  });
});

app.get('/api/summary', (req, res) => {
  res.json(buildSummary(loadDataWithExpirations()));
});

// ---------- Rotas: pessoas ----------

app.get('/api/people', (req, res) => {
  const data = loadDataWithExpirations();
  let people = data.people.map((p) => withRoleName(data, p));
  const { search, roleId, accessStatus, department } = req.query;
  if (accessStatus && !ACCESS_STATUSES.includes(accessStatus)) {
    return res.status(400).json({ error: 'Status de acesso inválido. Use liberado, suspenso ou removido.' });
  }
  if (roleId && !Number.isInteger(Number(roleId))) {
    return res.status(400).json({ error: 'O papel precisa ser um número inteiro.' });
  }
  if (search) {
    const term = String(search).toLowerCase();
    people = people.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        p.email.toLowerCase().includes(term) ||
        (p.department || '').toLowerCase().includes(term),
    );
  }
  if (roleId) people = people.filter((p) => p.roleId === Number(roleId));
  if (accessStatus) people = people.filter((p) => p.accessStatus === accessStatus);
  if (department) people = people.filter((p) => p.department === department);
  res.json(people);
});

app.post('/api/people', (req, res) => {
  const data = loadDataWithExpirations();
  const error = validatePerson(req.body, data);
  if (error) return res.status(400).json({ error });
  const person = {
    id: data.nextPersonId++,
    name: req.body.name.trim(),
    email: req.body.email.trim(),
    phone: typeof req.body.phone === 'string' ? req.body.phone.trim() : '',
    roleId: req.body.roleId,
    department: typeof req.body.department === 'string' ? req.body.department.trim() : '',
    position: typeof req.body.position === 'string' ? req.body.position.trim() : '',
    accessStatus: req.body.accessStatus || 'liberado',
    accessExpiresAt: normalizeExpiry(req.body.accessExpiresAt),
    createdAt: new Date().toISOString(),
  };
  data.people.push(person);
  logEvent(data, 'cadastro', person.id, person.name, `Pessoa cadastrada com o papel ${withRoleName(data, person).roleName}.`);
  expireTemporaryAccess(data); // data já vencida já nasce suspensa, com registro
  saveData(data);
  res.status(201).json(withRoleName(data, person));
});

app.put('/api/people/:id', (req, res) => {
  const data = loadDataWithExpirations();
  const person = data.people.find((p) => p.id === Number(req.params.id));
  if (!person) return res.status(404).json({ error: 'Pessoa não encontrada.' });
  const error = validatePerson(req.body, data, person.id);
  if (error) return res.status(400).json({ error });
  const oldRoleId = person.roleId;
  person.name = req.body.name.trim();
  person.email = req.body.email.trim();
  person.phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : '';
  person.roleId = req.body.roleId;
  person.department = typeof req.body.department === 'string' ? req.body.department.trim() : '';
  person.position = typeof req.body.position === 'string' ? req.body.position.trim() : '';
  if (req.body.accessStatus) person.accessStatus = req.body.accessStatus;
  if (req.body.accessExpiresAt !== undefined) {
    person.accessExpiresAt = normalizeExpiry(req.body.accessExpiresAt);
  }
  expireTemporaryAccess(data);
  if (oldRoleId !== person.roleId) {
    logEvent(data, 'troca_papel', person.id, person.name, `Papel alterado para ${withRoleName(data, person).roleName}.`);
  }
  saveData(data);
  res.json(withRoleName(data, person));
});

app.delete('/api/people/:id', (req, res) => {
  const data = loadDataWithExpirations();
  const index = data.people.findIndex((p) => p.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: 'Pessoa não encontrada.' });
  const [removed] = data.people.splice(index, 1);
  logEvent(data, 'remocao', removed.id, removed.name, 'Cadastro da pessoa excluído.');
  saveData(data);
  res.status(204).send();
});

app.post('/api/people/:id/access', (req, res) => {
  const data = loadDataWithExpirations();
  const person = data.people.find((p) => p.id === Number(req.params.id));
  if (!person) return res.status(404).json({ error: 'Pessoa não encontrada.' });
  const status = req.body && req.body.status;
  if (!ACCESS_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'Status de acesso inválido. Use liberado, suspenso ou removido.' });
  }
  // Renovar/definir o prazo do acesso temporário junto com a liberação:
  // { status: 'liberado', accessExpiresAt: 'AAAA-MM-DD' } ou null para sem prazo.
  const hasExpiry = req.body && req.body.accessExpiresAt !== undefined;
  if (hasExpiry && !isValidExpiry(req.body.accessExpiresAt)) {
    return res.status(400).json({ error: 'A data de expiração do acesso precisa ser uma data válida (AAAA-MM-DD) ou ficar vazia.' });
  }
  if (person.accessStatus === status && !hasExpiry) {
    return res.json(withRoleName(data, person));
  }
  person.accessStatus = status;
  if (hasExpiry) person.accessExpiresAt = normalizeExpiry(req.body.accessExpiresAt);
  logEvent(
    data,
    status,
    person.id,
    person.name,
    person.accessExpiresAt && status === 'liberado'
      ? `Acesso liberado para ${person.name} até ${formatDateBR(person.accessExpiresAt)} (temporário).`
      : `Acesso ${status} para ${person.name}.`,
  );
  expireTemporaryAccess(data);
  saveData(data);
  res.json(withRoleName(data, person));
});

// ---------- Rotas: papéis ----------

app.get('/api/roles', (req, res) => {
  const data = loadDataWithExpirations();
  res.json(
    data.roles.map((r) => ({
      ...r,
      people_count: data.people.filter((p) => p.roleId === r.id).length,
    })),
  );
});

app.post('/api/roles', (req, res) => {
  const data = loadDataWithExpirations();
  const error = validateRole(req.body, data);
  if (error) return res.status(400).json({ error });
  const role = {
    id: data.nextRoleId++,
    name: req.body.name.trim(),
    description: typeof req.body.description === 'string' ? req.body.description.trim() : '',
    is_system: false,
    permissions: normalizePermissions(req.body.permissions),
  };
  data.roles.push(role);
  saveData(data);
  res.status(201).json(role);
});

app.put('/api/roles/:id', (req, res) => {
  const data = loadDataWithExpirations();
  const role = data.roles.find((r) => r.id === Number(req.params.id));
  if (!role) return res.status(404).json({ error: 'Papel não encontrado.' });
  const error = validateRole(req.body, data, role.id);
  if (error) return res.status(400).json({ error });
  role.name = req.body.name.trim();
  role.description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  role.permissions = normalizePermissions(req.body.permissions);
  saveData(data);
  res.json(role);
});

app.delete('/api/roles/:id', (req, res) => {
  const data = loadDataWithExpirations();
  const index = data.roles.findIndex((r) => r.id === Number(req.params.id));
  if (index === -1) return res.status(404).json({ error: 'Papel não encontrado.' });
  if (data.roles[index].is_system) {
    return res.status(400).json({ error: 'Papéis do sistema não podem ser excluídos.' });
  }
  if (data.people.some((p) => p.roleId === data.roles[index].id)) {
    return res.status(400).json({ error: 'Não dá para excluir um papel que ainda tem pessoas.' });
  }
  data.roles.splice(index, 1);
  saveData(data);
  res.status(204).send();
});

// ---------- Rotas: registro de acessos ----------

app.get('/api/events', (req, res) => {
  const data = loadDataWithExpirations();
  let events = data.events;
  if (req.query.type) events = events.filter((e) => e.type === req.query.type);
  if (req.query.personId) events = events.filter((e) => e.personId === Number(req.query.personId));
  const limit = Number(req.query.limit);
  if (Number.isInteger(limit) && limit > 0) events = events.slice(0, Math.min(limit, 500));
  res.json(events);
});

// ---------- Servidor ----------

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`UserSoft Control rodando em http://localhost:${PORT}`);
  });
}

module.exports = app;
