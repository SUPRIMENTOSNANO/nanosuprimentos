# Nano Suprimentos — Gestão de Custos, Compras e Orçamento Hoteleiro

Sistema web (mini ERP de consulta e inteligência gerencial) para os hotéis da rede Nano:
ALOHA VILLAGE, D8 HOTEL, ISLA HOTEL, MORIA HOTEL e ZEBRA HOTEL.
Ele é alimentado pela planilha **Relatório Geral (.xlsm/.xlsx)**, guarda o histórico em banco de dados,
recalcula os indicadores a cada importação e gera alertas automaticamente.

> ⚠️ **Este repositório é público.** Planilhas, banco de dados, backups e arquivos `.env` estão no `.gitignore`
> e **nunca** devem ser versionados (contêm CNPJs e dados comerciais). Recomenda-se tornar o repositório privado
> em *Settings → General → Danger Zone → Change visibility*.

---

## Como abrir o sistema (GitHub Pages + Google Sheets) — gratuito

**Link do painel:** https://suprimentosnano.github.io/nanosuprimentos/

O painel fica hospedado no GitHub Pages e os dados vêm da planilha **Relatorio Geral** no Google Sheets.
Nada de dado fica no GitHub: a cada acesso o painel busca a planilha (com uma chave de acesso) e calcula tudo no navegador,
com as mesmas regras validadas contra a planilha original (R$ CUSTO, orçamento, curva ABC, alertas).

### Configuração (uma vez só, ~10 minutos)

1. **Planilha no Google:** suba o `Relatório Geral ….xlsm` para o Google Drive, abra com o Google Planilhas e use
   *Arquivo → Salvar como Planilhas Google*. Renomeie para **Relatorio Geral**. Ela precisa ter as abas BASE, ORCAMENTO e CADASTROS
   (PARAMETROS, PAINEL ORÇAMENTO e REVISÃO são usadas para conferência e tolerância).
2. **Script de acesso:** na planilha, *Extensões → Apps Script*. Apague o conteúdo, cole o arquivo
   [`google-apps-script/Codigo.gs`](google-apps-script/Codigo.gs) e troque `TROQUE-ESTA-CHAVE` por uma chave sua (mín. 8 caracteres).
   Salve.
3. **Publicar o script:** *Implantar → Nova implantação → engrenagem → App da Web*.
   *Executar como:* **Eu** · *Quem pode acessar:* **Qualquer pessoa** → *Implantar* → autorize com sua conta Google.
   Copie o **URL do app da Web** (termina em `/exec`).
4. **Abrir o painel:** acesse o link do painel, cole o URL do passo 3, digite a chave e clique em *Entrar*.
   Marque *Lembrar neste computador* para não digitar de novo.
   (Opcional: para não precisar colar o URL, cadastre-o no GitHub em *Settings → Secrets and variables → Actions → Variables*
   com o nome `SHEETS_URL` e rode o workflow *Publicar painel no GitHub Pages* de novo.)

### Atualizar os dados

Atualize as abas na planilha Google (mesmos títulos de coluna) e clique em **Fonte de Dados (Google) → Recarregar da planilha**.

### O que muda em relação à versão com servidor

- A planilha Google é a fonte única: não há tela de importação com prévia, detecção de duplicidade nem reversão — o histórico é o que está na aba BASE.
- Acesso por **chave compartilhada** (sem usuários individuais). Sem a chave, o link do Apps Script devolve só um erro.
- Status dos alertas e parâmetros ficam salvos **no navegador** de quem usa.
- O código do painel é público (repositório público), os dados não.

A versão completa com servidor (importação com prévia, histórico, usuários, backups) continua neste repositório e está descrita abaixo.

---

## Versão completa com servidor (opcional)

O GitHub Pages não executa servidor. Para a versão completa, use uma das opções:

### Testar pelo GitHub (Codespaces)

[![Abrir no GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/SUPRIMENTOSNANO/nanosuprimentos)

1. Clique no botão acima (ou em **Code → Codespaces → Create codespace on main**). Aguarde 2–3 minutos na primeira vez.
2. No terminal, crie seu usuário: `npm run create-admin -- admin "Seu Nome"`.
3. Aba **Portas (Ports)** → porta **3001** → ícone do globo.

### Hospedar (Render)

[![Deploy no Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/SUPRIMENTOSNANO/nanosuprimentos)

O `render.yaml` configura servidor, disco persistente e HTTPS; o Render pede só `ADMIN_PASSWORD` (usuário `admin`).
Plano *Starter* com disco (≈ US$ 7/mês + US$ 0,25/GB); o plano gratuito não guarda o banco.

---

## Arquitetura

Versão GitHub Pages: o mesmo código de `server/services` e `server/finance.js` roda no navegador sobre um SQLite em WebAssembly
(`client/src/static/`), alimentado pelo Apps Script da planilha. Compilação: `VITE_STATIC=true npx vite build`.

Versão com servidor:

```
Navegador (React + Recharts)  ──HTTPS──►  Servidor Node.js (Express)  ──►  SQLite (arquivo data/nano.db, modo WAL)
                                             │
                                             ├─ server/finance.js        regras financeiras (isoladas da interface)
                                             ├─ server/excel.js          leitura streaming de .xlsx/.xlsm (macros não executadas)
                                             ├─ server/services/parser.js     interpreta as abas pelo nome das colunas
                                             ├─ server/services/importer.js   prévia, validação, deduplicação, gravação transacional, reversão
                                             ├─ server/services/analytics.js  consultas gerenciais com filtros globais
                                             ├─ server/services/budget.js     painel do orçamento, versões e projeções
                                             ├─ server/services/intelligence.js  alertas e tendências
                                             ├─ server/auth.js           login (bcrypt + cookie httpOnly JWT), perfis e mascaramento de CNPJ
                                             └─ server/backup.js         backup online do SQLite
```

| Camada | Tecnologia | Por quê |
|---|---|---|
| Banco | SQLite (better-sqlite3) | persistente, transacional, um único arquivo fácil de copiar/fazer backup; suficiente para centenas de milhares de lançamentos |
| API | Node 20+ / Express 5 | um só runtime para servidor e build |
| Interface | React 19 + Vite + Recharts + lucide-react | painel responsivo, sem aparência de planilha |

### Banco de dados (`server/schema.sql`)
`entries` (lançamentos da BASE) · `hotels` · `hotel_aliases` (como o hotel aparece nas notas: CNPJ/nome) · `cost_groups` · `cost_subgroups` ·
`purchase_types` (efeito no custo) · `units` · `suppliers` · `products` · `budget_versions` + `budget_lines` (orçamento versionado) ·
`imports` (histórico de importações) · `entry_history` (cada inclusão/alteração/reversão de lançamento) · `alerts` + `alert_events` (tratamento) ·
`users` · `settings` · `audit_log`.

## Regra financeira (obrigatória)

Reproduz exatamente as fórmulas da aba BASE (`server/finance.js`):

```
EFEITO CUSTO = "ABATE" se SUBGRUPO = "DEVOLUÇÃO"; senão o EFEITO NO CUSTO do TIPO COMPRA (cadastro); se não houver, "ENTRA"
R$ CUSTO     = ENTRA → R$/TOTAL   ·   ABATE → −|R$/TOTAL|   ·   NÃO ENTRA → 0      (texto/vazio = 0)
```

Todos os indicadores somam **R$ CUSTO** (nunca R$/TOTAL). Valores negativos e devoluções são preservados. Nada é arredondado nos cálculos —
só na exibição. O R$ CUSTO lido da planilha é guardado em `sheet_cost` e a importação avisa se ele divergir da regra.

## Como iniciar (desenvolvimento)

Pré-requisito: Node.js 20 ou superior.

```bash
npm install
npm run create-admin -- admin "Seu Nome"      # pede a senha (mín. 8 caracteres, letras e números)
npm run build                                  # compila a interface
npm start                                      # http://localhost:3001
```

Para desenvolver com recarga automática: `npm run dev` (interface em http://localhost:5173, API em 3001).

Carga inicial pela linha de comando (opcional — também pode ser feita pela tela de Importação):

```bash
npm run import -- "Relatório Geral - Até dia 11 de Dezembro.xlsm"              # só prévia
npm run import -- "Relatório Geral - Até dia 11 de Dezembro.xlsm" --confirmar  # importa
npm run validate -- "Relatório Geral - Até dia 11 de Dezembro.xlsm"            # confere com os painéis da planilha
```

## Como importar uma nova planilha

1. Menu **Importação de Dados** → arraste o arquivo `.xlsx`/`.xlsm` → **Ler e validar planilha**.
2. O sistema lê as abas BASE, ORCAMENTO, CADASTROS, PARAMETROS, PAINEL ORÇAMENTO e REVISÃO e mostra a **prévia**:
   lançamentos encontrados, novos, já existentes, alterados, possíveis duplicidades, erros, novos fornecedores/produtos,
   cadastros novos, alterações de orçamento e período da planilha. **Nada é gravado nesta etapa.**
3. Escolha as opções e clique em **Confirmar importação**:
   - *Atualizar o orçamento* — cria uma nova versão; as anteriores ficam guardadas (aba *Versões do orçamento*).
   - *Atualizar registros existentes que vieram diferentes* — exige justificativa; o valor anterior fica no histórico.
   - *Importar registros para revisão manual* — só depois de conferir que não são duplicados.
4. Antes de gravar, o sistema faz **backup automático** do banco. A gravação ocorre em **uma única transação**:
   se algo falhar, nada fica parcialmente gravado.
5. Os indicadores e alertas são recalculados e aparece o relatório (importados, atualizados, ignorados, erros, período).

Importações anteriores **nunca são apagadas**: meses antigos continuam no banco mesmo que a planilha nova traga só o mês atual.

### Identificação de duplicidades

Não usa apenas o número da NF. A chave de cada linha é:
**hotel (CNPJ) + CNPJ do fornecedor + NF + emissão + produto normalizado + nº da ocorrência do produto na nota.**
A ocorrência existe porque a mesma nota pode trazer o mesmo item mais de uma vez (a planilha inicial tem 510 linhas assim, todas legítimas).

| Situação | Tratamento |
|---|---|
| chave nova | **novo** |
| chave existe e conteúdo igual | **já existente** — ignorado |
| chave existe e conteúdo diferente (valor, grupo, tipo...) | **alterado** — só atualiza com confirmação + justificativa |
| mesma NF do mesmo fornecedor já existe com outro hotel/data, ou item novo numa nota já importada | **revisão manual** — por padrão não importa |

### Reverter uma importação

**Histórico de Importações** → abra a importação → **Reverter** (perfil administrador). Remove o que ela incluiu e restaura o que ela alterou,
inclusive a versão de orçamento. Fica bloqueada se uma importação posterior alterou os mesmos registros (reverta as mais recentes primeiro).

## Validação com a planilha original

`npm run validate -- planilha.xlsm` lê os valores esperados da própria planilha (nada fixo no código) e compara com o banco.
Resultado com `Relatório Geral - Até dia 11 de Dezembro.xlsm`: **57/57 verificações OK**.

| Verificação | Planilha | Sistema |
|---|---|---|
| Lançamentos | 23.051 | 23.051 |
| Custos totais (R$ CUSTO) | 1.697.674,46 | 1.697.674,46 |
| Orçamento anual | 1.976.294,94 | 1.976.294,94 |
| Saldo orçamentário | 278.620,48 | 278.620,48 |
| Hotéis / grupos / subgrupos | 5 / 14 / 166 | 5 / 14 / 166 |
| Linhas negativas / sem valor | 148 / 70 | 148 / 70 |
| Total por grupo e por mês (RESUMO MENSAL) | 14 grupos, 12 meses | idênticos |
| Orçado e realizado por hotel (ORCAMENTO) | 5 hotéis | idênticos |
| Situação por hotel (PAINEL ORÇAMENTO) | Moriá ⚠, demais ✔ | idêntica |
| Curva ABC (CAD_FORNECEDORES) | 758 fornecedores | total e classe idênticos |

Diferenças só na 11ª casa decimal (ordem de soma em ponto flutuante); a tolerância usada é 0,000001.

## Funcionalidades

- **Visão Geral** — total de custos, orçamento, saldo, % consumido, média mensal, lançamentos; gastos por hotel e grupo; evolução mensal × orçado; rankings.
- **Análise por Hotel** — indicadores do hotel, grupos, subgrupos, fornecedores, produtos, evolução; comparativo grupo × hotel; **preços do mesmo produto entre hotéis**.
- **Orçamento** — réplica do PAINEL ORÇAMENTO (acumulado, mês, ano, situação), semáforo hotel × mês, comparativo anual, projeção de fechamento, versões e diferenças entre versões.
  Situação: verde até o orçado · amarelo acima até a tolerância (5%) **ou** consumo ≥ 95% · vermelho acima da tolerância.
- **Grupos e Subgrupos** — total, participação, ranking, evolução, variação entre períodos, comparação entre hotéis; clique no grupo para os subgrupos.
- **Fornecedores** — curva ABC com a metodologia da planilha (A ≤ 80% acumulado, B ≤ 95%, C restante; por NOME FANTASIA), notas, hotéis, histórico completo.
- **Produtos e Compras** — quantidade, preço médio, mín/máx, evolução de preço, fornecedores e hotéis de cada produto, histórico.
- **Inteligência de Custos** — alertas automáticos (orçamento, projeção, grupos/subgrupos em alta, fora do histórico, aumento de preço, aumento recorrente,
  preço entre hotéis, preço entre fornecedores, concentração em fornecedor, hotel acima da média), prioridade alta/média/baixa, status Novo/Em análise/Resolvido
  com anotações e histórico; projeção e tendência por grupo.
- **Consulta de Lançamentos** — busca por NF, fornecedor, produto, CNPJ; filtros; ordenação; paginação no servidor; detalhe com rastreabilidade; exportação CSV (Excel BR).
- **Importação / Histórico** — descritos acima.
- **Configurações** — parâmetros dos alertas e do orçamento, cadastros, usuários e perfis, backups, auditoria.
- **Filtros globais** — ano, mês, período (de/até), hotel, grupo, subgrupo, fornecedor, produto; botão *Limpar filtros*.

### Como os alertas são calculados (sem inventar economia)
- Comparações de preço só entre linhas com **mesma descrição normalizada e mesma unidade**, efeito ENTRA, quantidade e valor positivos.
- O mês corrente parcial é excluído das comparações mensais.
- “Diferença observada” = (preço maior − preço menor) × quantidade comprada; o texto sempre pede conferência de especificação, qualidade e condições comerciais.
- Não há dados de ocupação; comparações entre hotéis usam participação percentual e isso é informado no alerta.
- Projeção: média diária dos 3 últimos meses completos aplicada aos dias restantes. Com 12 meses do ano anterior, usa sazonalidade. Sempre marcada como **PROJEÇÃO**.

## Segurança

- Login obrigatório; senhas com **bcrypt** (custo 12); sessão em cookie `httpOnly`, `SameSite=Strict` (e `Secure` em produção); limite de tentativas de login.
- Perfis: **admin** (tudo), **gestor** (importa e trata alertas), **leitor** (consulta; CNPJs mascarados).
- Todas as rotas `/api` (exceto login) exigem sessão; consultas SQL parametrizadas; cabeçalhos de segurança (helmet/CSP); `noindex`.
- Arquivos importados ficam em `data/uploads`, fora da pasta pública; o CSV exportado neutraliza fórmulas.
- Operações importantes registradas em `audit_log` (login, importação, reversão, exportação, usuários, parâmetros, backups).

## Backups e recuperação

- Backup automático antes de cada importação e reversão; manual em *Configurações → Backups*; via cron: `npm run backup` (mantém 30).
- Restaurar: pare o sistema, copie o backup escolhido de `data/backups/` para `data/nano.db` (apague `nano.db-wal` e `nano.db-shm`) e inicie novamente.

## Publicação

O sistema precisa de um **disco persistente** para a pasta `DATA_DIR` (banco, uploads, backups). Opções:

**Docker (VPS, servidor da empresa):**
```bash
docker build -t nano-suprimentos .
docker run -d --name nano -p 3001:3001 -v nano_data:/data \
  -e JWT_SECRET="$(openssl rand -hex 48)" -e TRUST_PROXY=true -e COOKIE_SECURE=true nano-suprimentos
docker exec -it nano npm run create-admin -- admin "Seu Nome"
```
Coloque um proxy HTTPS na frente (Nginx/Caddy) — o cookie de sessão exige HTTPS em produção.

**Render / Railway / Fly.io:** crie o serviço a partir deste repositório usando o `Dockerfile`, adicione um **volume/disco persistente montado em `/data`**,
defina `JWT_SECRET`, `TRUST_PROXY=true`, `COOKIE_SECURE=true` e rode `npm run create-admin` pelo shell do serviço.
Serviços sem disco persistente (Vercel, Netlify) **não** servem, pois o banco seria apagado.

Variáveis: veja `.env.example`.

## Testes

```bash
npm test         # regra financeira, curva ABC, situação do orçamento e fluxo completo de importação/reversão (planilhas sintéticas)
npm run validate -- planilha.xlsm   # conferência com a planilha real
```

## Limitações conhecidas

- A planilha não tem orçamento por grupo; o orçamento é acompanhado por hotel × mês (o sistema informa isso na tela).
- Ao reverter uma importação, linhas que uma importação posterior também trazia (e que foram ignoradas lá por já existirem) deixam de existir — reimporte o arquivo mais recente.
- Mudanças de “efeito no custo” de um tipo de compra vindas da planilha não são aplicadas automaticamente (para não alterar o histórico); a prévia as mostra.
- `npm audit` aponta alertas moderados em dependências de **escrita** de zip do `exceljs` (archiver/glob); o sistema só **lê** planilhas.
