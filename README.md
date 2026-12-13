# 👥 UserSoft Control

Sistema de controle de usuários e funcionários para a empresa, em português e com tema azul-marinho escuro e ciano.

![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat&logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?style=flat&logo=express&logoColor=white)
![Testes](https://img.shields.io/badge/testes-13%20passando-brightgreen?style=flat)

API REST em Node.js + Express, com painel web, dados salvos em arquivo e testes automatizados.

## O que faz

### Visão geral
- Quantos acessos estão liberados, suspensos e removidos agora
- Quebra por departamento e atividade recente

### Pessoas
- Cadastro completo: nome, e-mail, telefone, cargo, departamento, papel e status de acesso
- Busca e filtros por nome, papel e status
- No detalhe de cada pessoa: liberar, suspender ou remover o acesso, editar e excluir o cadastro

### Papéis
- Administrador, Gerente, Operador e Visualizador prontos, mais papéis novos que você criar
- Matriz de permissões — Sem acesso, Ver, Editar ou Total — para Visão geral, Pessoas, Papéis e Registro de acessos
- Papéis do sistema não podem ser excluídos; um papel com pessoas não pode ser excluído

### Acessos
- Registro automático de tudo: cadastros, liberações, suspensões, remoções e trocas de papel

## Como rodar

```bash
npm install
npm start
```

Abra http://localhost:3000 no navegador.

Os dados ficam salvos em `data.json` (criado na primeira vez que o servidor roda). O projeto começa vazio, só com os 4 papéis padrão, pronto para cadastrar a equipe de verdade.

## Testes

```bash
npm test
```

São 13 testes automatizados. Os testes usam o test runner do próprio Node: sobem o servidor numa porta de teste, com um arquivo de dados temporário, e apagam tudo no final.

## API

| Método | Rota | O que faz |
| --- | --- | --- |
| GET | `/api/health` | Verificação de saúde da API (para monitoramento) |
| GET | `/api/state` | Pessoas, papéis, eventos e resumo |
| GET | `/api/summary` | Contagens por status, por departamento e eventos recentes |
| GET | `/api/people` | Lista pessoas (filtros: `search`, `roleId`, `accessStatus`, `department`) |
| POST | `/api/people` | Cadastra uma pessoa |
| PUT | `/api/people/:id` | Edita uma pessoa |
| DELETE | `/api/people/:id` | Exclui uma pessoa |
| POST | `/api/people/:id/access` | Muda o acesso: `liberado`, `suspenso` ou `removido` |
| GET | `/api/roles` | Lista os papéis com a matriz de permissões |
| POST | `/api/roles` | Cria um papel |
| PUT | `/api/roles/:id` | Edita um papel |
| DELETE | `/api/roles/:id` | Exclui um papel (não vale para papéis do sistema nem em uso) |
| GET | `/api/events` | Registro de acessos (filtros: `type`, `personId`) |

## Tecnologias

Node.js, Express, HTML, CSS e JavaScript. Sem banco de dados externo: os dados ficam em `data.json`.

---

Willian Muller — [@WillMuller](https://github.com/WillMuller)
