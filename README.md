# Cockpit Marketplace · E-commerce

**🔗 Acesse:** https://project-lab-byte.github.io/cockpit-marketplace/

Painel web para diretoria e gerência acompanharem os pedidos de **e-commerce / marketplace** a partir da extração do **Senior WMS**.

- **Data de referência:** `Emitido em` (data de emissão do pedido de e-commerce) — todos os filtros de período usam esse campo.
- **SLA:** 48h / **D+2** — o pedido deve ser expedido até o fim do dia D+2 contado da emissão (dias corridos, com opção de dias úteis).
- **100% estático e local:** HTML + JavaScript puro, sem dependências e sem backend. A extração é lida no navegador; nada é enviado para servidores.

## Telas

| Tela | O que responde |
|---|---|
| **Visão geral** | KPIs (emitidos, SLA D+2, expedidos, backlog, prazo médio D+n, cancelamento, corte), pedidos por dia × situação do SLA, SLA diário vs meta, distribuição D+n, ranking de transportadoras, onde está o backlog e uma **leitura automática** com os principais sinais. |
| **SLA D+2** | SLA por dia da semana da emissão, distribuição D+n, evolução semanal, SLA por operação (classificação) e por canal de venda. |
| **Expedição & Capacidade** | Semana navegável com emitidos × vencimentos D+2 × expedidos × capacidade (ocupação), expedições diárias vs capacidade, mapas de calor de entrada e saída por dia/hora. Capacidade editável. |
| **Transportadoras** | Ranking completo (volume, participação, SLA, prazo médio, lead time, atrasos) e composição do SLA por transportadora. Exporta CSV. |
| **Operação & Etapas** | Tempo mediano/P90 por etapa do fluxo WMS (Cadastro → Onda → Separação → Conferência → Faturamento → Expedição), status no WMS, visão por operação, segmento e perfil de pedidos. |
| **Backlog & Atrasos** | Em aberto, atrasados, vencem hoje/amanhã, aging, gargalo por etapa e transportadora, **lista acionável de pedidos** com busca e exportação. |
| **Base & Metodologia** | Qualidade da base, cobertura do campo Canal de Venda, upload de nova extração e definição de cada indicador. |

**Filtros globais:** período (Emitido em) com atalhos, segmento, canal de venda, operação (classificação), transportadora e regra do SLA (dias corridos/úteis). Clique em barras/linhas para filtrar.

## Regras de negócio

| Indicador | Definição |
|---|---|
| Prazo D+2 | 23:59:59 do dia `Emitido em + 2` (em dias úteis, sáb/dom não contam) |
| SLA D+2 (OTD) | expedidos no prazo ÷ (expedidos + em aberto com prazo vencido) · meta 95% |
| Prazo médio | média de D+n (dias entre emissão e expedição) |
| Lead time | `Cadastrada em` → `Expedido em`, mediana (P50) e P90 |
| Backlog atrasado | não expedido, não cancelado e com prazo vencido na data/hora da extração |
| Segmento | B110 (MIDEA) e B149 (Emb. alt. livre) = E-commerce · B412/B413 = Garantia · B114/B130 = Peças & Lojas · B416 = Blue Service · B137 = Avaria/Rejeito |
| Canal de venda | coluna `Canal de Venda`; vazio = NÃO INFORMADO |

## Como usar

Requer apenas **Node.js 18+** (sem `npm install`).

```bash
# 1. coloque a extração do WMS em data/raw/  (ex.: data/raw/Cockpit Marketplace.csv)
npm run build:data     # gera data/dataset.json (sem o campo Destinatário)
npm start              # http://localhost:5173
npm test               # testes das regras de SLA
```

Sem `data/dataset.json`, o painel abre a tela de upload: basta arrastar o CSV exportado do WMS. A base fica salva no navegador (IndexedDB) até a próxima carga.

### Publicação (GitHub Pages)

`Settings → Pages → Deploy from a branch → main / (root)`. O site publicado **não contém dados**: cada usuário carrega a extração no próprio navegador.

> **Privacidade:** o repositório é público, por isso `data/` está no `.gitignore` e o campo **Destinatário** (dado pessoal) é descartado na leitura.

## Estrutura

```
index.html          layout e navegação
css/styles.css      tema claro/escuro
js/parser.js        leitura do CSV e normalização (navegador + Node)
js/metrics.js       regras de SLA D+2 e agregações
js/charts.js        gráficos SVG (sem dependências)
js/app.js           estado, filtros e telas
scripts/            build da base e servidor local
tests/              testes das regras de negócio
```
