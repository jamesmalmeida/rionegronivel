# Análise do Método de Predição de Enchentes e Confronto com o Estado da Arte

**Escopo.** Este documento avalia o motor de projeção hidrológica do RioMafra Alerta (`src/lib/hydrological-forecast.ts`) e a análise de frequência (`src/lib/statistics.ts`), confronta-os com a literatura recente de previsão de cheias e registra as mudanças introduzidas na versão 2 do motor, com verificação reproduzível (`npm run backtest`).

**Dados usados na avaliação.**

| Conjunto | Fonte | Uso |
|---|---|---|
| 18/02–18/08/2026, horário (4.345 leituras; 182 dias) | SNIRH/ANA, estação 65100001 (`docs/dados_rio_negro_18_fev_a_18_ago_2026.xls`) | Calibração e resíduos |
| Junho/2014 (30 dias; pico 13,60 m) | John (2021)/ANA (`src/data/flood-event-2014.ts`) | Validação independente (evento extremo) |
| Chuva e umidade do solo ERA5/ERA5-Land, média de 3 pontos da bacia | Open-Meteo Historical API (`docs/chuva_bacia_era5_2026.json`) | Diagnóstico da representatividade da chuva do posto |

---

## 1. Diagnóstico do motor original (v1)

### 1.1 Estrutura

O motor v1 era um modelo conceitual chuva-nível com passo diário: SCS-CN (CN função da umidade do solo Open-Meteo), hidrograma unitário de 7 dias com pesos `[0,05 0,15 0,25 0,25 0,15 0,10 0,05]`, coeficiente escoamento→cota de 0,13 m/mm, recessão `min(0,50; 0,035·excesso + 0,02)` m/dia sobre um piso de 1,63 m, mescla ad hoc entre tendência recente e recessão, banda de incerteza fixa por horizonte e probabilidade por tabela discreta de z-score.

A arquitetura é adequada ao problema (um modelo conceitual agregado é a escolha operacional correta para uma bacia com uma única estação e sem série longa de treino), mas os parâmetros nunca foram verificados contra dados. O único script de calibração (`calibrate-2014.ts`) testava uma versão diferente do modelo e não era executável contra o motor real.

### 1.2 Backtest do motor v1 (chuva observada, 2026)

| Horizonte | MAE v1 | Viés v1 | MAE persistência* |
|---|---|---|---|
| +1 d | 0,481 m | +0,38 m | 0,208 m |
| +2 d | 0,595 m | +0,39 m | 0,381 m |
| +3 d | 0,695 m | +0,40 m | 0,510 m |
| +5 d | 0,865 m | +0,42 m | 0,685 m |

\* Persistência = "amanhã o rio estará como hoje". É o *baseline* mínimo de qualquer sistema operacional (Pappenberger et al., 2015); um modelo que não o supera é pior do que não ter modelo.

**O motor v1 era pior que a persistência em todos os horizontes.**

> **Nota sobre o modelo intermediário (commits `2dc924d`–`5ef60b1`, "modelo físico exponencial").** Enquanto esta análise era feita, o autor substituiu o motor por uma variante com kernel de 5 dias [0,40 0,30 0,15 0,10 0,05], recessão exponencial no domínio da vazão (k = 0,90) e curva-chave Q = 23·H^1,38. A direção é a mesma desta análise (resposta mais rápida, recessão exponencial), mas o backtest com os mesmos dados de 2026 dá MAE de **0,481 / 0,590 / 0,668 / 0,758 m** (+1/2/3/5 d) com viés +0,36 m — ainda pior que a persistência, porque o piso de 1,63 m foi mantido e os coeficientes não foram verificados contra dados. Este PR substitui essa variante; o `npm run backtest` permite comparar qualquer versão futura do motor com o mesmo protocolo.

Causas identificadas no v1, em ordem de impacto:

1. **Piso de 1,63 m.** A "cota média" histórica foi usada como nível mínimo. Em 2026 o rio esteve abaixo de 0,92 m em 25% dos dias (mínimo 0,45 m). O piso sozinho explica o viés de +0,4 m.
2. **Recessão 3× lenta.** Para o rio a 5 m, a v1 previa queda de 0,14 m/dia; observado: 0,45 m/dia. Em dias sem chuva de 2026, a razão `(h−0,9)/(h_ant−0,9)` foi 0,80–0,88 em todas as faixas de cota — comportamento de reservatório linear.
3. **Kernel com pico atrasado.** Correlação chuva×Δnível em 2026: 0,56 (lag 0), 0,60 (lag 1), 0,10 (lag 2), negativa a partir de lag 3. A v1 colocava 60% da resposta nos lags 2–4, atrasando o início das cheias em ~2 dias (29/06/2026: observado 4,56 m em +2, previsto 3,02 m). A "ascensão de 7 a 15 dias" citada da dissertação refere-se ao intervalo entre cruzar a cota média e o pico em eventos com múltiplos dias de chuva (Quadro 9 de John, 2021), não ao tempo de resposta a uma chuva.
4. **Umidade do solo mal escalada.** O campo `soil_moisture_7_to_28cm` do Open-Meteo para a bacia varia entre 0,41 e 0,51 m³/m³ (ERA5-Land, fev–ago/2026; previsão atual ≈ 0,43). O mapeamento `CN = 45 + 110·θ` saturava (CN ≈ 95–98) o ano inteiro, e o card "Fatores Agravantes" classificava o solo como "Crítico" (> 0,35) permanentemente.
5. **Probabilidade por tabela discreta** e bandas não calibradas: a banda "±σ" não correspondia a nenhum quantil verificado.
6. **Dados fabricados apresentados como medição** (corrigido — ver §7): `generateFallbackForecast()` inventava uma semana com 35 mm de chuva a 95% de probabilidade, `generateMockRiverData()` gerava uma senoide entre 4,0 m e 7,5 m servida como "Nível do Rio em Tempo Real", e a rota de projeção usava 4,85 m fixos com um histórico sintético quando a telemetria falhava.

---

## 2. Confronto com o estado da arte

### 2.1 Modelos chuva-vazão: conceituais vs. aprendizado profundo

O estado da arte em previsão de vazão/nível em bacias monitoradas é o **LSTM** treinado em muitas bacias (Kratzert et al., 2018; 2019), que supera sistematicamente modelos conceituais calibrados (SAC-SMA, GR4J, etc.) — Lees et al. (2021) reportam NSE mediano de 0,88 contra 0,75–0,80 dos conceituais em 669 bacias britânicas. O sistema operacional do Google (Nevo et al., 2022; Nearing et al., 2024, *Nature*) usa LSTM para previsão de nível com 0–7 dias de antecedência e cobre o Brasil no [Flood Hub](https://sites.research.google/floods/).

**Aplicabilidade aqui.** Um LSTM exige série longa de chuva+nível (idealmente décadas) e, para uso operacional, previsões meteorológicas históricas para treinar o horizonte. A estação 65100000/65100001 tem 90+ anos de cota diária na ANA, o que viabiliza um LSTM *single-basin* como trabalho futuro; mas com os dados hoje no repositório (6 meses horários + 1 evento), um modelo conceitual calibrado é a escolha correta e é o que os próprios benchmarks recomendam como *baseline* obrigatório (Fathi et al., 2025, mostram que conceituais deixam de melhorar após ~15 anos de dados, enquanto LSTM continuam).

**Ação neste PR:** manter o modelo conceitual, mas (i) calibrá-lo por backtest, (ii) validá-lo fora da amostra, (iii) reportar skill contra persistência — o protocolo mínimo de verificação da literatura.

### 2.2 Umidade antecedente

A v1 usava apenas umidade do solo modelada. A prática consolidada em modelos operacionais é o **Índice de Precipitação Antecedente** (API; Kohler & Linsley, 1951), ainda usado como preditor de estado em sistemas modernos, e a atualização do CN por condição de umidade antecedente (AMC I/II/III do próprio método SCS). A v2 adota API com decaimento 0,85/dia calculado da chuva do pluviômetro da estação (a rota da API passou a buscar 12 dias de telemetria) e o combina com um prior sazonal — justificado pela climatologia local: todas as seis cheias > 10 m da série (1954–2014) ocorreram entre abril e setembro (John, 2021, Quadro 9), e em 2026 chuvas semelhantes (44–49 mm) produziram +0,2 m em março e +3,9 m em junho.

### 2.3 Previsão probabilística

O paradigma atual é **previsão por conjunto (ensemble)**: propagar os membros do modelo meteorológico pelo modelo hidrológico e derivar a probabilidade de superação empiricamente (Cloke & Pappenberger, 2009; Wu et al., 2020), com pós-processamento estatístico (HUP/BMA; Han et al., 2019; Cui et al., 2024) e verificação por CRPS, diagramas de confiabilidade e ROC. Komma et al. (2007) mostram que o espalhamento do ensemble de chuva é *amplificado* pela não-linearidade da bacia e que, mesmo assim, subestima o erro total — é preciso somar a incerteza hidrológica.

A v1 usava uma banda fixa e uma tabela de z-score. A v2:

- estima σ por horizonte a partir dos **resíduos do backtest** (incerteza hidrológica) e o amplia com a chuva prevista (proxy da incerteza meteorológica, que cresce com o volume);
- calcula P(h ≥ limiar) com a **CDF Normal** propriamente dita;
- exibe **percentis 10–90** em vez de "min/max".

O Open-Meteo oferece a [Ensemble API](https://open-meteo.com/en/docs/ensemble-api) (ICON-EPS 40 membros, GFS-ENS 31, ECMWF-ENS 51) para as mesmas coordenadas — o passo seguinte natural é rodar o motor por membro e substituir a Normal pela distribuição empírica (ver §4).

### 2.4 Análise de frequência (Gumbel)

O uso de Gumbel por método dos momentos é o padrão didático brasileiro, mas a literatura recente recomenda cautela: a distribuição **GEV** com estimação por **L-momentos** (Hosking & Wallis, 1997) é a escolha padrão em análise de frequência de cheias; Anghel (2024) revisa sistematicamente os casos em que Gumbel é inadequada (parâmetro de forma da GEV significativamente ≠ 0); Diop et al. (2025) e Kousar et al. (2020) encontram GEV/LN3 por L-momentos como melhores ajustes na maioria das estações. A série de Rio Negro tem cauda pesada (14,57 m em 1983 e 14,39 m em 1992 contra mediana ≈ 5 m), exatamente o caso em que Gumbel subestima quantis raros.

A decisão de descartar dados anteriores a 1990 para capturar não-estacionariedade é defensável na intenção (Gado et al., 2016; Yegin et al., 2025), mas a prática recomendada é **modelar** a não-estacionariedade (GEV com parâmetro de posição dependente do tempo) ou testá-la formalmente (Mann-Kendall) em vez de truncar a série, o que reduz a amostra para ~35 anos e aumenta a variância dos quantis de 50–100 anos. Não alterado neste PR (ver §4).

### 2.5 Propagação de montante

O maior ganho estrutural disponível — e o mais barato — é assimilar uma **estação fluviométrica a montante**. Para bacias com tempo de viagem de 1–2 dias, o nível de montante observado praticamente determina o de jusante no dia seguinte (routing de Muskingum ou mesmo regressão com defasagem), e Komma et al. (2007) mostram que nesse horizonte a previsão passa a ser controlada pela observação de montante, não pela chuva prevista. A assinatura do motor já prevê `upstreamTrendRate`, mas a rota passa sempre `0`. Os replays de 29/06 e 14/08/2026 (ver `npm run backtest`) mostram o padrão que só uma estação de montante resolve: o rio continua subindo 2–3 dias após a chuva cessar, alimentado pela onda das cabeceiras.

---

## 3. Motor v2 — o que mudou e resultados

### 3.1 Mudanças

| Componente | v1 | v2 |
|---|---|---|
| Nível de base da recessão | piso rígido 1,63 m | reservatório linear, base 0,90 m, k = 0,86/dia |
| Kernel | 7 dias, pico em +2/+3 | 4 dias `[0,40 0,40 0,15 0,05]` |
| Escoamento → cota | 0,13 m/mm | 0,05 m/mm |
| Umidade | só solo Open-Meteo (mal escalada) | máx(API da chuva ANA, prior sazonal, solo reescalado) |
| CN | 45 + 110·θ | 60 → 98 em função de w |
| Inércia | mescla exponencial ad hoc | 50% da subida recente, decaindo 50%/dia |
| Incerteza | fixa, ±σ | σ por horizonte dos resíduos × fator de chuva; p10–p90 |
| Probabilidade | tabela de 9 degraus | CDF Normal |
| Dia 0 | 99% se acima do limiar | 100%/0% (já observado) |
| Verificação | nenhuma executável | `npm run backtest` (2026 + 2014, persistência, POD por limiar) |

Interface pública (`calculateHydrologicalForecast`, `HydrologicalProjectionResult`) preservada; um 8º argumento opcional `{ antecedentDailyRain, rainTodaySoFar }` foi adicionado e a rota `/api/weather-forecast` passou a preenchê-lo.

### 3.2 Protocolo de calibração

Busca em grade sobre (k, C_v, API_sat, kernel, inércia, prior sazonal) minimizando a média do MAE relativo à persistência **nos dois conjuntos simultaneamente**; verificou-se antes que a calibração em cada conjunto isoladamente convergia para o mesmo ponto (k, C_v, CN e kernel idênticos; apenas API_sat variava entre 60 e 100 mm). σ por horizonte foi extraído dos resíduos de 2026 após fixar os parâmetros. Não há, portanto, um conjunto totalmente "cego"; a evidência de generalização é a coincidência das duas calibrações independentes e o desempenho no evento de 2014, que tem dinâmica (224 mm em um dia, pico 13,6 m) sem nenhum análogo em 2026.

### 3.3 Resultados (chuva observada = "previsão perfeita")

| Horizonte | 2026: MAE v2 | viés | persistência | skill | 2014: MAE v2 | persistência | skill |
|---|---|---|---|---|---|---|---|
| +1 d | 0,145 m | +0,02 | 0,208 m | 30% | 0,62 m | 1,06 m | 42% |
| +2 d | 0,241 m | +0,02 | 0,381 m | 37% | 0,98 m | 2,12 m | 54% |
| +3 d | 0,309 m | +0,02 | 0,510 m | 39% | 1,05 m | 3,16 m | 67% |
| +5 d | 0,397 m | −0,02 | 0,685 m | 42% | 1,18 m | 4,99 m | 76% |
| +6 d | 0,424 m | −0,05 | 0,717 m | 41% | 1,36 m | 5,77 m | 77% |

Replay de 2014 a partir de 06/06 (nível 1,57 m): previsto 7,4 → 11,6 → 12,4 m para 08–10/06 (observado 8,7 → 11,7 → 13,1 m); P(≥ 6 m) de 84% já em +2 d. A v1 previa 1,8 → 7,8 → 14,2 m com o mesmo input — errava o dia de cruzar a cota de inundação.

**Detecção por limiar (2026, +1 d):** ≥ 3 m POD 78% (14 acertos, 4 falhas, 3 falsos alarmes); ≥ 4 m POD 75%. Em +3 d o POD para ≥ 4 m cai a 25%: a previsibilidade em 3 dias depende de chuva que ainda não caiu e da onda de montante.

### 3.4 Limitações que permanecem

- **Subestimação de picos de inverno alimentados por montante.** 29/06/2026: 54 mm no posto (49 mm ERA5 na bacia) → observado 5,38 m em +3 d, previsto 2,8 m. A chuva local não explica o volume; a onda das cabeceiras, sim.
- **Backtest com chuva observada.** Em operação soma-se o erro do Open-Meteo; os skills acima são limites superiores. Para verificar o sistema completo é preciso arquivar as previsões emitidas (ver §4).
- **Amostra curta.** Um semestre com 3 cheias moderadas e um evento extremo. Os parâmetros devem ser re-estimados quando houver ≥ 2 anos de telemetria (basta rodar `npm run backtest` com o novo arquivo).
- **Não-linearidade da conversão vazão→cota.** C_v constante ignora a curva-chave; acima de ~10 m a planície de inundação se expande e a cota cresce menos por m³/s. O viés negativo em 2014 (+5 d: −0,75 m) pode ter esta origem.

---

## 4. Roteiro de melhorias recomendado

Ordenado por razão ganho/esforço.

1. **Arquivar previsões emitidas** (`projection` + `weather` a cada execução, em KV/Blob) para permitir verificação operacional real: Brier score e diagrama de confiabilidade de `alertProbability`, CRPS da banda. Sem isso, nenhuma afirmação sobre a qualidade do sistema em produção é verificável.
2. **Estação de montante.** Identificar no inventário ANA (`HidroInventarioEstacoes`) a estação telemétrica mais próxima a montante no rio Negro/Negrinho, estimar defasagem por correlação cruzada e alimentar `upstreamTrendRate` (ou, melhor, substituir a inércia por regressão com defasagem do nível de montante).
3. **Ensemble Open-Meteo.** Rodar o motor para cada membro de ICON-EPS/GFS-ENS e derivar `alertProbability` como fração de membros acima do limiar; manter σ hidrológico dos resíduos somado em quadratura.
4. ~~Fallback honesto~~ — **implementado (§7)**.
5. **Análise de frequência.** Adotar GEV por L-momentos na série completa 1930–2025, testar tendência (Mann-Kendall) e, se significativa, GEV não-estacionária; apresentar Gumbel como comparação. Reportar intervalos de confiança (bootstrap) dos quantis de 50–100 anos.
6. ~~LSTM single-basin~~ — **implementado como modo opcional (§5)**. Próximos passos do LSTM: entrada de estação de montante, treino com chuva *prevista* arquivada (em vez de ERA5) para absorver o erro meteorológico.

---

## 5. Modo LSTM (implementado)

### 5.1 Dados e reprodução

`scripts/baixar_series_treino.py` monta `data/rio_negro_diario.csv.gz` (31.644 dias, 1940–2026):

| Variável | Fonte | Período |
|---|---|---|
| Cota diária | ANA SOAP `HidroSerieHistorica`, estação convencional 65100000 | 1930–jun/2017 |
| Cota diária (mediana das leituras horárias, 0 < h < 20 m) | ANA SOAP `DadosHidrometeorologicos`, telemétrica 65100001 | jul/2017–ago/2026 |
| Chuva, temperatura média, ET0 FAO | ERA5/ERA5-Land via Open-Meteo Historical API, média ponderada dos 3 pontos da bacia | 1940–2026 |

As duas estações são o mesmo datum: as cotas de junho/2014 no repositório (John, 2021) coincidem centímetro a centímetro com a série 65100000 baixada. A telemetria contém códigos de erro do sensor (leituras de 326 m e 2.489 m em 2022–2025) que são descartados na agregação.

`scripts/train_lstm.py` (`npm run train:lstm`; PyTorch, CPU, ~3 min por semente) treina um **ensemble de 5 sementes** e exporta `src/data/lstm-weights.json` (230 KB, 5 membros). `src/lib/lstm-forecast.ts` implementa o forward pass em TypeScript puro — sem dependência de runtime, < 5 ms por previsão — e reproduz o PyTorch com os mesmos erros até a 3ª casa.

### 5.2 Arquitetura

Sequência única de 90 dias passados + 7 futuros → `nn.LSTM(8, 32)` → `Linear(32, 1)` nas 7 posições futuras. Entradas: log1p(chuva), temperatura, ET0, sen/cos do dia do ano, asinh(nível) e flag "nível conhecido" (0 nos dias futuros e nos dias mascarados), flag "dia futuro". Alvo: variação de asinh(nível) em relação a hoje (a variante "nível absoluto" foi testada e perdeu na validação: MAE +1 d 0,200 vs 0,168). Durante o treino o histórico de nível é truncado aleatoriamente (10–90 dias conhecidos) para que o modelo funcione com os 30–90 dias de telemetria disponíveis em operação. Chuva futura no treino = ERA5 observada ("previsão perfeita"), mesma convenção do backtest conceitual. Early stopping na validação, 5.921 parâmetros por membro.

**Ensemble de sementes.** Cinco redes idênticas treinadas com inicializações diferentes (sementes 42–46). A previsão é a média dos membros; o desvio-padrão entre eles (*spread*) mede a incerteza **do modelo** (pesos). O spread sozinho subestima o erro total — no teste ele vale 0,04–0,08 m contra um σ de resíduos de 0,26–0,70 m, e em 16/10/2023 os cinco membros concordam num erro de 6 m com spread de 0,14 m (Komma et al., 2007 descrevem exatamente essa subdispersão). Por isso a banda usa σ² = σ_resíduos(média)² + spread², com σ_resíduos re-estimado nos erros da média do ensemble.

Divisão temporal: **treino 1940–2009 · validação 2010–jun/2017 (contém 2010 e 2014) · teste jul/2017–ago/2026** (estação telemétrica — nunca vista no treino nem na validação).

### 5.3 Resultados: persistência × conceitual v2 × LSTM (mesmo input, chuva ERA5)

`npm run backtest:lstm`

| Conjunto | Horiz. | Persistência | Conceitual v2 | LSTM 1 semente | LSTM ensemble (5) | spread |
|---|---|---|---|---|---|---|
| **Teste 2017–2026** (3.223 prev.) | +1 d | 0,173 | 0,136 (21%) | 0,131 | **0,122 (29%)** | 0,04 |
| | +2 d | 0,313 | 0,242 (23%) | 0,214 | **0,205 (35%)** | 0,04 |
| | +3 d | 0,420 | 0,314 (25%) | 0,267 | **0,259 (38%)** | 0,05 |
| | +5 d | 0,568 | 0,400 (30%) | 0,335 | **0,325 (43%)** | 0,06 |
| **Telemetria 2026** (177 prev.) | +1 d | 0,212 | 0,151 (29%) | 0,130 | **0,127 (40%)** | 0,04 |
| | +3 d | 0,543 | 0,348 (36%) | **0,308** | 0,314 (42%) | 0,05 |
| | +5 d | 0,727 | 0,449 (38%) | **0,395** | 0,406 (44%) | 0,07 |
| **Validação 2010–2017** (2.526 prev.) | +1 d | 0,236 | 0,177 (25%) | 0,168 | **0,165 (30%)** | 0,06 |
| | +3 d | 0,583 | 0,424 (27%) | 0,355 | **0,356 (39%)** | 0,07 |
| | +5 d | 0,806 | 0,563 (30%) | 0,456 | **0,455 (44%)** | 0,10 |
| **Junho/2014** (30 prev.) | +1 d | 0,896 | 0,610 (32%) | **0,369** | 0,435 (51%) | 0,26 |
| | +3 d | 2,576 | 1,657 (36%) | **1,427** | 1,562 (39%) | 0,28 |
| **Outubro/2023** (95 prev.) | +1 d | 0,298 | **0,247 (17%)** | 0,400 | 0,290 (3%) | 0,14 |
| | +2 d | 0,577 | 0,462 (20%) | 0,537 | **0,441 (24%)** | 0,15 |
| | +5 d | 1,224 | 0,887 (28%) | 0,775 | **0,742 (39%)** | 0,18 |

MAE em metros; entre parênteses, skill sobre persistência; "1 semente" = membro 42 (o modelo do commit anterior); spread = desvio-padrão médio entre membros. Nota de honestidade: o v2 foi calibrado usando 2026 e 2014, portanto nesses dois conjuntos a comparação favorece o v2 — e ainda assim o LSTM vence. No conjunto de teste de 9 anos, que nenhum dos dois viu, o ensemble reduz o MAE em 10–19% em relação ao v2, 3–7% em relação à semente única e 29–43% em relação à persistência. Em 2014 a semente 42 isolada sai melhor que a média — variação de sorte entre sementes (o spread ali é 0,26–0,30 m), justamente o que o ensemble existe para neutralizar.

Replay de 2014 (+2 d, ensemble): 08/06 → 12,04 m (obs. 13,08; v2 11,15); 09/06 → 11,77 m (obs. 13,53; v2 10,86). O LSTM sustenta o pico melhor que o v2, cuja recessão linear puxa a projeção para baixo.

### 5.4 Limitações específicas do LSTM

- **Extrapolação em cotas extremas.** Em 16/10/2023 (rio a 10,5 m + 51 mm previstos) a rede previu 17 m para +2 d (observado 9,7 m); o ensemble prevê 15,9 m com spread de apenas 0,14 m — os cinco membros erram juntos, o que mostra que é uma falha sistemática de extrapolação, não ruído de inicialização. Redes recorrentes não têm garantia física fora do envelope de treino; a inferência aplica um teto de 16 m e o v2 permanece o modelo padrão até que o LSTM seja avaliado em mais eventos > 10 m.
- **Deslocamento de distribuição em operação.** Treino com chuva ERA5 (reanálise, ~9–25 km); em operação, o passado vem da análise do modelo de previsão Open-Meteo (`past_days`) e o futuro da previsão determinística — ambos com estatísticas ligeiramente diferentes. A solução definitiva é arquivar as previsões emitidas e re-treinar com elas (item 1 do roteiro).
- **Sem estação de montante** — mesma limitação estrutural do v2.

### 5.5 Como usar

- `GET /api/weather-forecast?model=lstm` — projeção do LSTM (média do ensemble; bandas p10–p90 com σ_resíduos ⊕ spread; campo `model: "lstm"` no payload; se o histórico de nível tiver < 10 dias válidos ou a API falhar, cai para o conceitual com `modelNote`).
- `FORECAST_MODEL=lstm` no ambiente torna o LSTM o padrão. **O padrão do repositório continua `conceptual`.**
- Recalibrar/retreinar: `python3 scripts/baixar_series_treino.py && npm run train:lstm && npm run backtest:lstm`.

---

## 6. Calibração empírica das faixas de incerteza

### 6.1 O defeito

A versão anterior derivava a faixa de uma hipótese gaussiana: `SIGMA_BY_HORIZON` (desvio-padrão de **todos** os resíduos do backtest), multiplicado por um fator de chuva e aplicado como ±1,28σ. Medindo a cobertura real dessa faixa no teste 2017–2026:

| Horizonte | Cobertura | Alvo | Largura |
|---|---|---|---|
| +1 d | 91,1% | 80% | 0,76 m |
| +2 d | 92,7% | 80% | 1,37 m |
| +3 d | 92,2% | 80% | 1,63 m |
| +5 d | 91,7% | 80% | 1,92 m |
| +6 d | 91,6% | 80% | 1,99 m |

Cerca do dobro da largura necessária. A causa é estatística: a distribuição de resíduos é **de cauda pesada e assimétrica** — na maioria dos dias o erro é de centímetros, nos dias de cheia é de metros. O desvio-padrão fica inflado pela cauda, de modo que ±1,28σ num dia comum é muito mais largo que o p10–p90 real.

Separando por chuva prevista (horizonte +3 d), o defeito aparece invertido nos extremos:

| Chuva em 3 dias | n | Cobertura | Largura necessária |
|---|---|---|---|
| < 5 mm | 1.454 | 95,2% | 0,44 m (a faixa tinha 1,37 m) |
| 5–20 mm | 1.046 | 95,2% | 0,85 m |
| 20–50 mm | 675 | 85,0% | 1,81 m |
| > 50 mm | 99 | **65,6%** | 3,05 m |

**A faixa era larga demais justamente quando não havia risco, e estreita demais quando havia** — em chuva forte ela deixava o observado de fora em um terço dos casos.

Há ainda assimetria: os resíduos são p10 = −0,24 / p90 = +0,17 em +1 d, ou seja, o modelo erra mais **para baixo** (subestima subidas). O alargamento fixo de 20% para cima ia na direção certa, com a base errada.

### 6.2 A correção

`src/lib/uncertainty.ts` substitui σ gaussiano por **quantis empíricos dos resíduos**, condicionados a horizonte e chuva prevista em 3 dias (faixas < 5, 5–20, 20–50, > 50 mm, interpoladas linearmente). Sendo `e = previsto − observado`:

$$h_{\min} = h - q_{90}(e), \qquad h_{\max} = h - q_{10}(e)$$
$$\Pr(h_{\text{obs}} \ge L) = F_e(h - L)$$

com `F_e` a distribuição acumulada empírica interpolada. A assimetria da faixa deixa de ser um fator arbitrário e passa a vir dos dados. É a abordagem padrão de pós-processamento estatístico em previsão operacional (Weerts et al., 2011; Han et al., 2019), no lugar de uma normal assumida.

A tabela vive em `src/data/band-calibration.json`, gerada por `npm run calibrate:bands` (`scripts/calibrate_bands.ts`), com os dois modelos calibrados separadamente.

### 6.3 Verificação do método em dados retidos

Calibrando em 2017–2023 e medindo a cobertura em **2024–2026** (~925 previsões por horizonte, nunca usadas na calibração):

| Horizonte | Conceitual: cobertura / largura | LSTM: cobertura / largura |
|---|---|---|
| +1 d | 81,0% / 0,44 m | 79,9% / 0,37 m |
| +2 d | 79,6% / 0,75 m | 79,1% / 0,65 m |
| +3 d | 79,7% / 0,98 m | 78,6% / 0,79 m |
| +5 d | 80,3% / 1,21 m | 80,2% / 0,98 m |
| +6 d | 80,6% / 1,30 m | 79,7% / 1,06 m |
| +7 d | — | 79,0% / 1,09 m |

Cobertura entre 78,4% e 81,0% contra um alvo de 80%, com faixas ~45% mais estreitas. A tabela publicada é reajustada com todo o período 2017–2026 depois dessa verificação.

Efeito prático na projeção em produção (25/08/2026, rio a 2,17 m):

| Dia | Chuva prevista | Largura antes | Largura depois |
|---|---|---|---|
| +1 | 0,4 mm | 0,68 m | **0,20 m** |
| +2 | 0 mm | 1,19 m | **0,29 m** |
| +4 | 1,2 mm | 1,63 m | **0,55 m** |
| +5 | 22,5 mm | 2,44 m | **1,37 m** |
| +6 | 35,4 mm | 3,85 m | **2,81 m** |

A faixa passa a estreitar em tempo seco e abrir com a chuva prevista — que é a informação que ela deve transmitir.

### 6.4 O espalhamento do ensemble carrega informação?

Sim, moderadamente: a correlação entre o espalhamento das 5 sementes e o erro absoluto da média é **0,42 (+1 d), 0,49 (+3 d), 0,53 (+5 d)**. Mas o espalhamento é pequeno em valor absoluto (0,036–0,064 m contra erros de 0,12–0,33 m) e somá-lo por cima de uma faixa já calibrada degradaria a cobertura. A escolha atual é deixá-lo embutido nos quantis empíricos e **não** somá-lo separadamente; condicionar os quantis também no espalhamento é o refinamento natural (exige mais dados por célula). `predictiveBand()` aceita um parâmetro `extraSigma` para essa evolução, hoje não utilizado.

### 6.5 Limitações

- A calibração usa **chuva observada** (ERA5). Em operação, o erro da previsão meteorológica se soma, então a cobertura real tende a ser um pouco menor que a nominal.
- A faixa > 50 mm tem só 100 amostras (+3 d); nela os quantis herdam a forma da faixa anterior escalada, sinalizado em `n` na própria tabela.
- No backtest de 2026 (`npm run backtest`, que usa a chuva do pluviômetro da estação, não a de bacia) a cobertura fica em 74–79% — coerente, mas indica que a condicionante de chuva é sensível à fonte usada.

---

## 7. Fallbacks honestos: nenhum número fabricado

O app tinha três pontos que apresentavam dados inventados como se fossem medição:

| Onde | O que fabricava | Consequência |
|---|---|---|
| `api/river-data` → `generateMockRiverData()` | senoide entre 4,0 m e 7,5 m em torno de 4,85 m, com chuva fictícia | numa falha da ANA, o cartão "Nível do Rio em Tempo Real" exibia esse valor — podendo passar da cota de emergência (7,00 m) |
| `api/weather-forecast` | `currentLevel = 4,85 m` fixo + histórico sintético (`nível − i × 0,15`) | projeção completa construída sobre um estado inventado, com tendência de alta falsa |
| `weather-api` → `generateFallbackForecast()` | semana com até 35 mm/dia a 95% de probabilidade | indisponibilidade do Open-Meteo virava previsão de cheia |

Esse comportamento foi observado em produção em 25/08/2026: a API servia `currentLevel: 4.85` com histórico 4,40 / 4,55 / 4,70 (exatamente a rampa sintética) enquanto o rio real estava em 2,17 m.

**Correção.** Nenhum dado é fabricado. Em vez disso:

- `api/river-data` devolve `dataStatus: 'live' | 'cached' | 'unavailable'`. Sem leitura nova, serve a última recebida **rotulada com a idade** (`dataAgeMinutes`) ou responde HTTP 503 com `notice`.
- `api/weather-forecast` responde 503 com `dataStatus: 'river_unavailable'` ou `'weather_unavailable'` e **não** emite projeção.
- `fetchWeatherForecast()` lança `WeatherUnavailableError` em vez de inventar uma semana de chuva.
- A interface (`DataUnavailableNotice`) mostra um aviso explícito no lugar do número, com o telefone da Defesa Civil, e a aba de projeção informa a indisponibilidade em vez de "Carregando..." indefinido.

Verificado ponta a ponta apontando os endpoints da ANA para um host inacessível: ambas as rotas retornam 503 com aviso, e a interface exibe o cartão de indisponibilidade sem nenhum valor numérico.

**Pendência conhecida:** o selo "AO VIVO" no cabeçalho é estático (`layout.tsx`, server component) e continua verde durante uma indisponibilidade; torná-lo reativo exige mover o estado de dados para um contexto compartilhado.

---

## 8. Defeitos de apresentação (faixa e diagnóstico)

Três problemas faziam a interface contradizer o próprio modelo.

### 8.1 A faixa preenchia até o fundo do gráfico

O comentário no código dizia "Área Sombreada da Faixa de Incerteza (Min a Max)", mas havia uma única `<Area dataKey="maxLevel">`. No Recharts, uma área com `dataKey` simples preenche **do valor até a base do eixo** — o `minLevel` sequer chegava ao desenho (aparecia só no tooltip). O sombreado exibido era "tudo abaixo do cenário máximo", sugerindo que o rio poderia estar em qualquer ponto entre o fundo do gráfico e o topo da área.

Correção: a série passa a carregar `uncertaintyBand: [minLevel, maxLevel]` e a `<Area>` desenha uma faixa real, com preenchimento uniforme (o gradiente vertical existia para o efeito "área que desvanece até o eixo" e deixou de fazer sentido).

### 8.2 "Nível máximo estimado" era o p90, não o esperado

`maxProjectedLevel` acumulava `maxLevel` — o topo da faixa de incerteza — e era apresentado como "Nível máximo estimado". Com o rio em 2,17 m e trajetória esperada chegando a 2,53 m, o painel anunciava "pico previsto (4,57 m)": o cenário pessimista do pior dia, exibido como expectativa.

Correção: `maxProjectedLevel` passa a ser o pico da trajetória **esperada**; o cenário pessimista continua disponível em `maxScenarioLevel`, rotulado como tal. Os gatilhos por nível da categoria de risco passam a usar o pico esperado — a cauda entra pelas probabilidades, agora calibradas (§6).

### 8.3 O diagnóstico não correspondia ao gráfico

Dois defeitos somados:

- A classificação usava `levelDiff = p90 − nível atual ≥ 0,35 m`. Como a faixa abre bem mais que 35 cm com qualquer chuva prevista, o app declarava "Tendência de Aumento" quase sempre — inclusive em vazante evidente. E o critério alternativo comparava apenas o último dia com hoje, ignorando o formato da trajetória (cair quatro dias e subir no quinto virava só "alta").
- Os dois gráficos da aba Projeção — o de 7 dias e o de curto prazo — liam o mesmo `projection.overallTrend`. O gráfico horário, em queda clara, exibia o resumo de 7 dias.

Correção: `src/lib/trend-summary.ts` descreve a trajetória pelo seu formato real, e cada gráfico descreve **a série que desenha** (`describePlottedSeries`), com a janela de curto prazo deduzida da granularidade — 48 h na série diária, o dia plotado na horária. O helper é compartilhado pelo motor conceitual e pelo LSTM, que antes duplicavam a lógica.

Exemplo real (25/08/2026, rio a 2,17 m em vazante, com chuva prevista para domingo):

| | Antes | Depois |
|---|---|---|
| 7 dias | "tendência de elevação com pico previsto em Seg (4,57 m)" | "O rio está baixando até Sáb (1,58 m), mas a chuva prevista deve elevá-lo em seguida, com pico esperado de 2,53 m em Seg." |
| Curto prazo | "Tendência de Aumento" | "Tendência de Redução — vazante contínua" |

---

## Referências

- Anghel, C. G. (2024). Revisiting the use of the Gumbel distribution: a comprehensive statistical analysis regarding modeling extremes and rare events. *Mathematics*, 12(16), 2466. https://doi.org/10.3390/math12162466
- Cloke, H. L.; Pappenberger, F. (2009). Ensemble flood forecasting: a review. *Journal of Hydrology*, 375(3–4), 613–626.
- Cui, Z. et al. (2024). Quantifying and reducing flood forecast uncertainty by the CHUP-BMA method. *Hydrology and Earth System Sciences*, 28, 2809–2829.
- Diop, S. B. et al. (2025). Flood frequency analysis in West Africa. *Journal of Flood Risk Management*, 18(1).
- Fathi, M. M. et al. (2025). Evaluation of LSTM vs. conceptual models for hourly rainfall-runoff simulations with varied training period lengths. *Scientific Reports*, 15.
- Gado, T. A.; Nguyen, V.-T.-V. (2016). An at-site flood estimation method in the context of nonstationarity I. A simulation study. *Journal of Hydrology*, 535, 710–721.
- Han, S.; Coulibaly, P.; Biondi, D. (2019). Probabilistic flood forecasting using hydrologic uncertainty processor with ensemble weather forecasts. *Journal of Hydrometeorology*, 20(7), 1379–1398.
- Hosking, J. R. M.; Wallis, J. R. (1997). *Regional Frequency Analysis: An Approach Based on L-Moments*. Cambridge University Press.
- John, M. M. L. (2021). *Inundações urbanas no aglomerado Rio Negro–Mafra*. Dissertação (Mestrado), UTFPR, Curitiba.
- Kohler, M. A.; Linsley, R. K. (1951). Predicting the runoff from storm rainfall. *US Weather Bureau Research Paper*, 34.
- Komma, J. et al. (2007). Ensemble prediction of floods – catchment non-linearity and forecast probabilities. *Natural Hazards and Earth System Sciences*, 7, 431–444.
- Kousar, S. et al. (2020). Some best-fit probability distributions for at-site flood frequency analysis of the Ume River. *Journal of Flood Risk Management*, 13(3).
- Kratzert, F. et al. (2018). Rainfall–runoff modelling using Long Short-Term Memory (LSTM) networks. *Hydrology and Earth System Sciences*, 22, 6005–6022.
- Kratzert, F. et al. (2019). Towards learning universal, regional, and local hydrological behaviors via machine learning applied to large-sample datasets. *Hydrology and Earth System Sciences*, 23, 5089–5110.
- Lees, T. et al. (2021). Benchmarking data-driven rainfall–runoff models in Great Britain: a comparison of LSTM-based models with four lumped conceptual models. *Hydrology and Earth System Sciences*, 25, 5517–5534.
- Nearing, G. et al. (2024). Global prediction of extreme floods in ungauged watersheds. *Nature*, 627, 559–563.
- Nevo, S. et al. (2022). Flood forecasting with machine learning models in an operational framework. *Hydrology and Earth System Sciences*, 26, 4013–4032.
- Pappenberger, F. et al. (2015). How do I know if my forecasts are better? Using benchmarks in hydrological ensemble prediction. *Journal of Hydrology*, 522, 697–713.
- Tucci, C. E. M. (2005). *Hidrologia: Ciência e Aplicação*. 3ª ed. UFRGS/ABRH.
- Weerts, A. H.; Winsemius, H. C.; Verkade, J. S. (2011). Estimation of predictive hydrological uncertainty using quantile regression. *Hydrology and Earth System Sciences*, 15, 255–265.
- Wu, W. et al. (2020). Ensemble flood forecasting: current status and future opportunities. *WIREs Water*, 7(3), e1432.
- Yegin, M. et al. (2025). Nonstationary frequency analysis of annual maximum flow series: climate change versus land use/land cover change. *Water Resources Management*.
