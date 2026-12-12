// UserSoft Control — painel web.
// Fala com a API REST em /api e desenha as 4 abas:
// Visão geral, Pessoas, Papéis e Acessos.

const MODULOS = [
  { id: 'visao_geral', nome: 'Visão geral' },
  { id: 'pessoas', nome: 'Pessoas' },
  { id: 'papeis', nome: 'Papéis' },
  { id: 'acessos', nome: 'Acessos' },
];

const NIVEIS = [
  { id: 'none', nome: 'Sem acesso' },
  { id: 'view', nome: 'Ver' },
  { id: 'edit', nome: 'Editar' },
  { id: 'full', nome: 'Total' },
];

let estado = { people: [], roles: [], events: [], summary: null };
let pessoaEditando = null;
let papelEditando = null;
let pessoaDetalhe = null;

const $ = (id) => document.getElementById(id);

async function api(caminho, opcoes) {
  const res = await fetch(caminho, opcoes);
  if (res.status === 204) return null;
  const dados = await res.json();
  if (!res.ok) throw new Error(dados.error || 'Erro na requisição.');
  return dados;
}

function formatarDataCurta(isoDate) {
  if (!isoDate) return '';
  const [ano, mes, dia] = isoDate.split('-');
  return `${dia}/${mes}/${ano}`;
}

// Texto do prazo do acesso temporário para tabela e detalhe.
function textoExpiracao(p) {
  if (!p.accessExpiresAt) return '';
  const hoje = new Date().toISOString().slice(0, 10);
  if (p.accessExpiresAt < hoje) return `temporário expirado em ${formatarDataCurta(p.accessExpiresAt)}`;
  return `temporário até ${formatarDataCurta(p.accessExpiresAt)}`;
}

function formatarData(iso) {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function carregar() {
  estado = await api('/api/state');
  desenharVisao();
  desenharPessoas();
  desenharPapeis();
  desenharAcessos();
}

// ---------- Abas ----------

document.querySelectorAll('.aba').forEach((botao) => {
  botao.addEventListener('click', () => {
    document.querySelectorAll('.aba').forEach((b) => b.classList.remove('ativa'));
    botao.classList.add('ativa');
    document.querySelectorAll('.painel').forEach((p) => p.classList.add('escondido'));
    $('aba-' + botao.dataset.aba).classList.remove('escondido');
  });
});

// ---------- Visão geral ----------

function desenharVisao() {
  const s = estado.summary;
  $('total-pessoas').textContent = s.totalPeople;
  $('total-liberados').textContent = s.byStatus.liberado || 0;
  $('total-suspensos').textContent = s.byStatus.suspenso || 0;
  $('total-removidos').textContent = s.byStatus.removido || 0;

  const vencendo = s.expiringSoon || [];
  $('lista-vencendo').innerHTML = vencendo.length
    ? vencendo
        .map(
          (p) =>
            `<li>⏳ <strong>${p.name}</strong> — acesso temporário vence em ${formatarDataCurta(p.accessExpiresAt)}<small>Depois dessa data o acesso é suspenso automaticamente.</small></li>`,
        )
        .join('')
    : '<li>Nenhum acesso temporário vencendo nos próximos 7 dias.</li>';

  const deps = Object.entries(s.byDepartment).sort((a, b) => b[1] - a[1]);
  $('lista-departamentos').innerHTML = deps.length
    ? deps.map(([nome, total]) => `<li>${nome} — <strong>${total}</strong> pessoa(s)</li>`).join('')
    : '<li>Nenhum departamento com pessoas ainda.</li>';

  $('atividade-recente').innerHTML = s.recentEvents.length
    ? s.recentEvents.map((e) => `<li>${e.detail}<small>${formatarData(e.createdAt)}</small></li>`).join('')
    : '<li>Nenhuma atividade registrada ainda.</li>';
}

// ---------- Pessoas ----------

function preencherSelectsPapel() {
  $('pessoa-papel').innerHTML = estado.roles
    .map((r) => `<option value="${r.id}">${r.name}</option>`)
    .join('');
  $('filtro-papel').innerHTML =
    '<option value="">Todos os papéis</option>' +
    estado.roles.map((r) => `<option value="${r.id}">${r.name}</option>`).join('');
}

function pessoasFiltradas() {
  const busca = $('busca').value.trim().toLowerCase();
  const papel = $('filtro-papel').value;
  const status = $('filtro-status').value;
  return estado.people.filter((p) => {
    if (busca && ![p.name, p.email, p.department || ''].some((v) => v.toLowerCase().includes(busca))) return false;
    if (papel && p.roleId !== Number(papel)) return false;
    if (status && p.accessStatus !== status) return false;
    return true;
  });
}

function desenharPessoas() {
  preencherSelectsPapel();
  const lista = pessoasFiltradas();
  $('sem-pessoas').classList.toggle('escondido', lista.length > 0);
  $('tabela-pessoas').innerHTML = lista
    .map(
      (p) => `<tr data-id="${p.id}">
        <td>${p.name}</td>
        <td>${p.email}</td>
        <td>${p.roleName || '—'}</td>
        <td>${p.department || '—'}</td>
        <td><span class="etiqueta ${p.accessStatus}">${p.accessStatus}</span>${p.accessExpiresAt ? `<small class="prazo">${textoExpiracao(p)}</small>` : ''}</td>
        <td><button type="button" data-editar="${p.id}">Editar</button></td>
      </tr>`,
    )
    .join('');
  if (pessoaDetalhe) desenharDetalhe();
}

function desenharDetalhe() {
  const p = estado.people.find((x) => x.id === pessoaDetalhe);
  const caixa = $('detalhe-pessoa');
  if (!p) {
    caixa.classList.add('escondido');
    pessoaDetalhe = null;
    return;
  }
  caixa.classList.remove('escondido');
  caixa.innerHTML = `
    <h3>${p.name}</h3>
    <p>${p.email}${p.phone ? ' · ' + p.phone : ''}</p>
    <p>${p.position || 'Sem cargo'} · ${p.department || 'Sem departamento'} · Papel: ${p.roleName || '—'}</p>
    <p>Acesso atual: <span class="etiqueta ${p.accessStatus}">${p.accessStatus}</span>${p.accessExpiresAt ? ' · ' + textoExpiracao(p) : ' · sem prazo (permanente)'}</p>
    <div class="botoes">
      <button type="button" data-acesso="liberado">Liberar acesso</button>
      <button type="button" class="aviso" data-acesso="suspenso">Suspender acesso</button>
      <button type="button" class="perigo" data-acesso="removido">Remover acesso</button>
      <button type="button" class="perigo" data-excluir="${p.id}">Excluir cadastro</button>
    </div>`;
}

$('tabela-pessoas').addEventListener('click', (evento) => {
  const botaoEditar = evento.target.closest('[data-editar]');
  if (botaoEditar) {
    iniciarEdicaoPessoa(Number(botaoEditar.dataset.editar));
    return;
  }
  const linha = evento.target.closest('tr[data-id]');
  if (linha) {
    pessoaDetalhe = Number(linha.dataset.id);
    desenharDetalhe();
  }
});

$('detalhe-pessoa').addEventListener('click', async (evento) => {
  const botaoAcesso = evento.target.closest('[data-acesso]');
  if (botaoAcesso) {
    await api(`/api/people/${pessoaDetalhe}/access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: botaoAcesso.dataset.acesso }),
    });
    await carregar();
    return;
  }
  const botaoExcluir = evento.target.closest('[data-excluir]');
  if (botaoExcluir && confirm('Excluir o cadastro dessa pessoa?')) {
    await api(`/api/people/${botaoExcluir.dataset.excluir}`, { method: 'DELETE' });
    pessoaDetalhe = null;
    $('detalhe-pessoa').classList.add('escondido');
    await carregar();
  }
});

['busca', 'filtro-papel', 'filtro-status'].forEach((id) => {
  $(id).addEventListener('input', desenharPessoas);
});

function iniciarEdicaoPessoa(id) {
  const p = estado.people.find((x) => x.id === id);
  if (!p) return;
  pessoaEditando = id;
  $('titulo-form-pessoa').textContent = 'Editar pessoa';
  $('pessoa-nome').value = p.name;
  $('pessoa-email').value = p.email;
  $('pessoa-telefone').value = p.phone || '';
  $('pessoa-cargo').value = p.position || '';
  $('pessoa-departamento').value = p.department || '';
  $('pessoa-papel').value = p.roleId;
  $('pessoa-expira').value = p.accessExpiresAt || '';
  $('cancelar-edicao').classList.remove('escondido');
  $('form-pessoa').scrollIntoView({ behavior: 'smooth' });
}

$('cancelar-edicao').addEventListener('click', () => {
  pessoaEditando = null;
  $('form-pessoa').reset();
  $('titulo-form-pessoa').textContent = 'Cadastrar pessoa';
  $('cancelar-edicao').classList.add('escondido');
});

$('form-pessoa').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  $('erro-pessoa').textContent = '';
  const corpo = {
    name: $('pessoa-nome').value,
    email: $('pessoa-email').value,
    phone: $('pessoa-telefone').value,
    position: $('pessoa-cargo').value,
    department: $('pessoa-departamento').value,
    roleId: Number($('pessoa-papel').value),
    accessExpiresAt: $('pessoa-expira').value || null,
  };
  try {
    if (pessoaEditando) {
      await api(`/api/people/${pessoaEditando}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
      });
      pessoaEditando = null;
      $('titulo-form-pessoa').textContent = 'Cadastrar pessoa';
      $('cancelar-edicao').classList.add('escondido');
    } else {
      await api('/api/people', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
      });
    }
    $('form-pessoa').reset();
    await carregar();
  } catch (erro) {
    $('erro-pessoa').textContent = erro.message;
  }
});

// ---------- Papéis ----------

function matrizHtml(prefixo, permissoes) {
  return MODULOS.map((m) => {
    const nivel = permissoes ? (permissoes.find((p) => p.module === m.id) || {}).level || 'none' : 'none';
    return `<label>${m.nome}
      <select data-modulo="${m.id}" data-prefixo="${prefixo}">
        ${NIVEIS.map((n) => `<option value="${n.id}" ${n.id === nivel ? 'selected' : ''}>${n.nome}</option>`).join('')}
      </select>
    </label>`;
  }).join('');
}

function lerMatriz(prefixo) {
  return MODULOS.map((m) => ({
    module: m.id,
    level: document.querySelector(`select[data-modulo="${m.id}"][data-prefixo="${prefixo}"]`).value,
  }));
}

function desenharPapeis() {
  $('matriz-novo-papel').innerHTML = matrizHtml('novo', null);
  $('lista-papeis').innerHTML = estado.roles
    .map((r) => {
      const permissoes = MODULOS.map((m) => {
        const nivel = (r.permissions.find((p) => p.module === m.id) || {}).level || 'none';
        return `<li>${m.nome}: <strong>${(NIVEIS.find((n) => n.id === nivel) || {}).nome || nivel}</strong></li>`;
      }).join('');
      return `<div class="papel-cartao">
        <h3>${r.name} ${r.is_system ? '<small>(papel do sistema)</small>' : ''}</h3>
        <p>${r.description || ''} · ${r.people_count} pessoa(s) com este papel</p>
        <ul class="lista">${permissoes}</ul>
        <div class="botoes">
          <button type="button" data-editar-papel="${r.id}">Editar permissões</button>
          ${r.is_system ? '' : `<button type="button" class="perigo" data-excluir-papel="${r.id}">Excluir papel</button>`}
        </div>
        <div class="matriz-edicao escondido" id="editar-papel-${r.id}">
          <div class="matriz">${matrizHtml('editar-' + r.id, r.permissions)}</div>
          <div class="botoes" style="margin-top:10px">
            <button type="button" data-salvar-papel="${r.id}">Salvar permissões</button>
          </div>
        </div>
      </div>`;
    })
    .join('');
}

$('lista-papeis').addEventListener('click', async (evento) => {
  const botaoEditar = evento.target.closest('[data-editar-papel]');
  if (botaoEditar) {
    const caixa = $('editar-papel-' + botaoEditar.dataset.editarPapel);
    caixa.classList.toggle('escondido');
    return;
  }
  const botaoSalvar = evento.target.closest('[data-salvar-papel]');
  if (botaoSalvar) {
    const id = Number(botaoSalvar.dataset.salvarPapel);
    const papel = estado.roles.find((r) => r.id === id);
    try {
      await api(`/api/roles/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: papel.name,
          description: papel.description,
          permissions: lerMatriz('editar-' + id),
        }),
      });
      await carregar();
    } catch (erro) {
      alert(erro.message);
    }
    return;
  }
  const botaoExcluir = evento.target.closest('[data-excluir-papel]');
  if (botaoExcluir && confirm('Excluir este papel?')) {
    try {
      await api(`/api/roles/${botaoExcluir.dataset.excluirPapel}`, { method: 'DELETE' });
      await carregar();
    } catch (erro) {
      alert(erro.message);
    }
  }
});

$('form-papel').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  $('erro-papel').textContent = '';
  try {
    await api('/api/roles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: $('papel-nome').value,
        description: $('papel-descricao').value,
        permissions: lerMatriz('novo'),
      }),
    });
    $('form-papel').reset();
    await carregar();
  } catch (erro) {
    $('erro-papel').textContent = erro.message;
  }
});

// ---------- Acessos ----------

function desenharAcessos() {
  $('sem-eventos').classList.toggle('escondido', estado.events.length > 0);
  $('lista-eventos').innerHTML = estado.events
    .map((e) => `<li>${e.detail}<small>${formatarData(e.createdAt)}</small></li>`)
    .join('');
}

carregar();
