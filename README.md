<img src="assets/logo.svg" width="56" alt="Cockpit Marketplace">

# Cockpit Marketplace

**🔗 Acesse:** https://project-lab-byte.github.io/cockpit-marketplace/

Painel web para diretoria e gerência acompanharem os pedidos de **marketplace** a partir da extração do **Senior WMS**.

- **Escopo:** pedidos marketplace identificados pelo cruzamento do WMS com a transação SAP **ZSD377** pela Remessa (`Esc. Vendas` B152/B154/B155 = Marketplace 1, 2 e 3 · `Centro` B123/B125). Pedidos com `Canal de Venda = MARKETPLACE` no WMS também entram.
- **Canal de venda:** coluna `Equipe Vendas` da ZSD377 (Mercado Livre, Magazine Luiza, Shopee, Amazon…).

- **Data de referência:** `Emitido em` (data de emissão do pedido de e-commerce) — todos os filtros de período usam esse campo.
- **SLA:** 48h / **D+2** — o pedido deve ser expedido até o fim do dia D+2 contado da emissão (dias corridos, com opção de dias úteis).
- **100% estático e local:** HTML + JavaScript puro, sem dependências e sem backend. A extração é lida no navegador; nada é enviado para servidores.

## Acesso

Tela de login com **e-mail corporativo @mideacarrier.com** (pode digitar só `nome.sobrenome`). No primeiro acesso em cada computador a pessoa cria a própria senha (mín. 8 caracteres, letras e números) e o navegador oferece salvá-la. A sessão dura 12 h, ou 7 dias com *Manter conectado*. *Esqueci a senha* redefine a senha naquele computador.

> **Limite:** o site é estático (GitHub Pages, sem servidor). A senha fica como hash (PBKDF2) só no navegador de cada pessoa e o login funciona como **portão de acesso**, não como autenticação central: não há cadastro único de usuários, e a base publicada continua acessível por quem souber o endereço do arquivo. Para controle de acesso real é preciso um provedor de identidade (ex.: Microsoft Entra ID da empresa, Cloudflare Access ou Supabase Auth).

## Telas

| Tela | O que responde |
|---|---|
| **Visão geral** | KPIs (emitidos, SLA D+2, expedidos, backlog, prazo médio D+n, cancelamento, corte), pedidos por dia × situação do SLA, SLA diário vs meta, distribuição D+n, ranking de transportadoras, onde está o backlog e uma **leitura automática** com os principais sinais. |
| **Canais de venda** | Pedidos, faturamento (GMV), ticket médio, SLA D+2 e concentração por canal; participação e SLA por canal, pedidos por dia × canal, tabela por canal e por escritório (Marketplace 1/2/3). Exporta CSV. |
| **SLA D+2** | SLA por dia da semana da emissão, distribuição D+n, evolução semanal, SLA por operação (classificação). |
| **Expedição & Capacidade** | Semana navegável com emitidos × vencimentos D+2 × expedidos × capacidade (ocupação), expedições diárias vs capacidade, mapas de calor de entrada e saída por dia/hora. Capacidade editável. |
| **Transportadoras** | Ranking completo (volume, participação, SLA, prazo médio, lead time, atrasos) e composição do SLA por transportadora. Exporta CSV. |
| **Operação & Etapas** | Tempo mediano/P90 por etapa do fluxo WMS (Cadastro → Onda → Separação → Conferência → Faturamento → Expedição), status no WMS, visão por operação e perfil de pedidos (unidades e SKUs). |
| **Backlog & Atrasos** | Em aberto, atrasados, vencem hoje/amanhã, aging, gargalo por etapa e transportadora, **lista acionável de pedidos** com busca e exportação. |
| **Base & Metodologia** | Tratamento da base (linhas lidas × mantidas), upload de nova extração e definição de cada indicador. |

**Filtros globais:** período (Emitido em) com atalhos, canal de venda, operação (classificação), transportadora e regra do SLA (dias corridos/úteis). Clique em barras/linhas para filtrar.

## Regras de negócio

| Indicador | Definição |
|---|---|
| Prazo D+2 | 23:59:59 do dia `Emitido em + 2` (em dias úteis, sáb/dom não contam) |
| SLA D+2 (OTD) | expedidos no prazo ÷ (expedidos + em aberto com prazo vencido) · meta 95% |
| Prazo médio | média de D+n (dias entre emissão e expedição) |
| Lead time | `Cadastrada em` → `Expedido em`, mediana (P50) e P90 |
| Backlog atrasado | não expedido, não cancelado e com prazo vencido na data/hora da extração |
| Escopo | remessa na ZSD377 tratada (Marketplace 1/2/3, centros B123/B125) ou `Canal de Venda = MARKETPLACE` no WMS |
| Faturamento | `Val.total incl.imp.` da ZSD377, pedidos não cancelados |

## Atualizar a base para o time

1. Clique no ícone de planilha (menu lateral) e escolha o CSV exportado do Senior WMS **e** a ZSD377 do SAP (.xlsx ou .csv) — juntos ou um de cada vez, de preferência extraídos no mesmo momento. O painel cruza as bases, descarta dados pessoais (Destinatário; nome, CPF/CNPJ e endereço do cliente) e mostra na hora, **só para você**.
2. Na janela que abre, clique em **Publicar para o time**. A base tratada é gravada em `data/publicado/marketplace.json` e o GitHub Pages republica o site em cerca de 1 minuto. Cada publicação substitui a anterior.
3. Quem estiver com o painel aberto recebe o aviso **"Nova base disponível · Atualizar agora"**. Quem abrir depois já vê a base nova.

**Selo de atualização (topo):** mostra há quanto tempo a base foi extraída do WMS. 🟢 até 2 h · 🟡 até 4 h · 🔴 acima disso. O horário vem do número no nome `Exportacao_<número>.csv`; sem ele, vale a última data/hora encontrada na base. A aba do navegador também mostra a cor. Abaixo do selo aparece quem publicou e quando. Clicar no selo procura uma base mais nova.

### Token de publicação (uma vez por computador)
Publicar exige um token do GitHub com escrita **só** neste repositório:

1. Logado como dono do repositório, abra **[Fine-grained tokens › Generate new token](https://github.com/settings/personal-access-tokens/new)**.
2. **Repository access:** *Only select repositories* → `project-lab-byte/cockpit-marketplace`.
3. **Permissions › Repository permissions › Contents:** *Read and write* (nada além disso).
4. Defina a validade, gere e cole o token na janela de publicação. Ele fica salvo **só naquele navegador** (pode ser removido pela mesma janela).

Quem só consulta o painel não precisa de token.

> O repositório é público: a base publicada fica visível no GitHub (pedido, NF, transportadora, datas). Ela nunca contém o Destinatário nem colunas fora da lista usada pelo painel.

## Uso local (desenvolvimento)

Requer apenas **Node.js 18+** (sem `npm install`).

```bash
# 1. coloque a extração do WMS e a ZSD377 em data/raw/ (arquivos ignorados pelo git)
npm run build:data     # gera data/dataset.json (só marketplace, sem dados pessoais)
npm start              # http://localhost:5173
npm test               # testes das regras de SLA
```

Ordem de carga ao abrir o painel: base publicada (`data/publicado/marketplace.json`) → base importada neste navegador e ainda não publicada, se for mais nova → `data/dataset.json` local.

### Site (GitHub Pages)

`Settings → Pages → Deploy from a branch → main / (root)`. Cada publicação de base é um commit em `data/publicado/`, que dispara a atualização do site.

> **Privacidade:** o CSV bruto e `data/dataset.json` ficam fora do git (`.gitignore`). Na leitura, só as colunas usadas pelo painel são mantidas e o **Destinatário** é descartado.

## Estrutura

```
index.html          layout e navegação
css/styles.css      tema claro/escuro
js/parser.js        leitura do CSV e normalização (navegador + Node)
js/sap.js           tratamento da ZSD377 e cruzamento pela Remessa
js/xlsx.js          leitor de .xlsx sem dependências
js/metrics.js       regras de SLA D+2 e agregações
js/charts.js        gráficos SVG (sem dependências)
js/app.js           estado, filtros e telas
js/publish.js       publicação no GitHub, selo de atualização e aviso de base nova
js/auth.js          tela de login (domínio, senha local, sessão)
scripts/            build da base e servidor local
tests/              testes das regras de negócio
```
