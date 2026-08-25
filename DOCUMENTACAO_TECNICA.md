# Documentação Técnica — RioMafra Alerta

> **Sistema de Monitoramento Hidrológico e Alerta de Enchentes para Rio Negro (PR) e Mafra (SC)**

---

## 1. Visão Geral do Projeto

O **RioMafra Alerta** é uma aplicação web progressiva (PWA) desenvolvida em **Next.js 16 / React 19** para monitoramento em tempo real do nível do **Rio Negro** na região de Rio Negro (PR) e Mafra (SC), com base nos dados oficiais da **Agência Nacional de Águas e Saneamento Básico (ANA)**.

### 1.1 Objetivos

| Objetivo | Descrição |
|---|---|
| Monitoramento em tempo real | Leitura contínua da cota fluviométrica da Estação ANA 65100001 |
| Classificação de risco | Alertas visuais escalonados (Normal → Atenção → Alerta → Emergência) |
| Projeção hidrológica | Estimativa do comportamento do rio para os próximos 7 dias |
| Análise estatística de extremos | Distribuição de Gumbel e cálculo de Períodos de Retorno |
| Mapa de inundação | Manchas de inundação georreferenciadas por faixa de nível |
| Alertas preventivos | Notificações push para a população com base em limiares críticos |

### 1.2 Estações de Monitoramento da Bacia

O sistema integra múltiplas estações da bacia hidrográfica do Rio Negro para compor o diagnóstico em tempo real e as projeções futuras:

| Estação | Código ANA | Rio | Município / UF | Coordenadas | Função no Sistema |
|---|---|---|---|---|---|
| **Rio Negro (Principal)** | `65100001` | Rio Negro | Rio Negro – PR | -26.1114°S, -49.8044°W | Referência telemétrica de nível e vazão urbana (Mafra/Rio Negro) |
| **Rio Negro (Pluviométrica)**| `02649006` | Rio Negro | Rio Negro – PR | -26.1000°S, -49.8000°W | Medição local de precipitação pluviométrica |
| **Rio Negro (Convencional Histórica)**| `65100000` | Rio Negro | Rio Negro – PR | -26.1114°S, -49.8044°W | Série histórica de longo prazo (1930–2020) para Gumbel |

> [!NOTE]
> A estação telemétrica principal `65100001` é a referência oficial em tempo real para a régua urbana de Mafra e Rio Negro. A dinâmica hidrológica a montante e o tempo de propagação (tempo de concentração de 7 a 15 dias) são modelados via previsão espacial de chuva e saturação do solo (Open-Meteo) convoluídos com o kernel de resposta da bacia.

---

## 2. Arquitetura e Fluxo de Dados

```mermaid
graph TD
    A["ANA API REST (JSON)"] -->|"Token OAuth"| B["Cliente ana-api.ts"]
    C["ANA API SOAP (Legado)"] -->|"Fallback XML"| B
    D["Open-Meteo API"] -->|"Previsão 7d + Umidade do Solo"| E["Cliente weather-api.ts"]
    F["SNIRH Hidrotelemetria"] -->|"Scraping XLS"| G["Script baixar_snirh.py"]

    B -->|"Telemetria Rio Negro"| H["data-processing.ts"]
    H -->|"Limpeza e Tendência Recente"| I["API Routes (Next.js)"]
    E --> I
    H --> J["statistics.ts"]
    J -->|"Gumbel / TR"| I
    H -->|"Nível Atual + Tendência"| K["hydrological-forecast.ts"]
    E -->|"Chuva + Umidade do Solo"| K
    K -->|"Projeção 7 dias"| I
    I --> L["Dashboard (React)"]
    L --> M["Usuário Final"]
```

### 2.1 Pipeline de Dados

O sistema opera em **três camadas de aquisição de dados** com mecanismo de fallback automático:

1. **API REST da ANA** (prioritária): Autenticação via token OAuth, retorna JSON. Endpoint `HidroinfoanaSerieTelemetricaAdotada/v1`.
2. **API SOAP da ANA** (legado/fallback): Sem autenticação, retorna XML. Endpoints `ServiceANA.asmx`.
3. **SNIRH Hidrotelemetria** (complementar): Exportação via scraping web da série histórica em formato `.xls`.

> [!IMPORTANT]
> A API REST da ANA é limitada a 30 dias de dados por requisição. Para séries históricas longas (análise de Gumbel), o sistema automaticamente utiliza a API SOAP legada que suporta décadas de registros.

### 2.2 Normalização de Cotas

A cota (nível d'água) fornecida pela ANA pode vir em **centímetros** ou **metros** dependendo do endpoint e da época de registro. A função `normalizeLevelToMeters()` em [ana-api.ts](src/lib/ana-api.ts#L167-L183) padroniza todos os valores para **metros**:

- Valores > 30 são interpretados como centímetros e divididos por 100
- Valores sentinela (8888, 9999) são descartados como dados inválidos
- Valores > 15m (após conversão) são descartados como espúrios

---

## 3. Classificação de Risco

### 3.1 Limiares Operacionais

A classificação de risco segue os protocolos da **Defesa Civil** de Rio Negro (PR) e Mafra (SC), baseados nos marcos históricos de inundação locais:

| Nível do Rio | Classificação | Cor | Significado |
|---|---|---|---|
| < 5,00 m | 🟢 **Normal** | Verde | Nível dentro da faixa operacional. Sem risco. |
| ≥ 5,00 m | 🟡 **Atenção** | Amarelo | Nível elevado. Monitoramento ativo recomendado. |
| ≥ 6,00 m | 🟠 **Alerta** | Laranja | Risco de alagamento em áreas baixas e ribeirinhas. |
| ≥ 7,00 m | 🔴 **Emergência** | Vermelho | Enchente confirmada. Áreas ribeirinhas alagadas. |

Implementação em [statistics.ts](src/lib/statistics.ts#L47-L63) e [constants.ts](src/lib/constants.ts#L48-L53).

### 3.2 Marcos Críticos Georreferenciados (Régua de Inundação)

Os dados de [flood-map-data.ts](src/data/flood-map-data.ts) mapeiam pontos de infraestrutura e bairros com seus respectivos limiares de inundação:

| Ponto Crítico | Cidade | Cota de Inundação | Cota de Evacuação |
|---|---|---|---|
| Bairro Passa Três | Rio Negro (PR) | 6,50 m | 7,00 m |
| Rua São João / Volta Grande | Rio Negro (PR) | 6,80 m | 7,20 m |
| Vila Argentina | Mafra (SC) | 7,20 m | 7,50 m |
| Vila Ivete (Baixada) | Mafra (SC) | 7,60 m | 8,00 m |
| Bairro Buenos Aires | Mafra (SC) | 8,00 m | 8,50 m |
| Estação Nova | Rio Negro (PR) | 8,20 m | 8,80 m |
| Ponte Metálica | Intermunicipal | 8,50 m | — |
| Av. Frederico Heyse (Centro Mafra) | Mafra (SC) | 8,80 m | 9,20 m |
| Centro Histórico / Praça João Pessoa | Rio Negro (PR) | 10,20 m | 10,50 m |
| Ponte Cel. Severiano Maia | Intermunicipal | 10,50 m | — |
| Ponte Rodrigo Ajuz | Intermunicipal | 11,00 m | — |

### 3.3 Faixas da Mancha de Inundação (Polígonos Geoespaciais)

| Faixa | Nível | Severidade | Áreas Atingidas |
|---|---|---|---|
| Faixa 1 | 6,50 m – 7,50 m | Atenção | Várzeas, Passa Três, Rua São João, Baixada Vila Argentina |
| Faixa 2 | 7,50 m – 9,00 m | Alerta | Vila Argentina, Vila Ivete, acesso Ponte Metálica, Av. Frederico Heyse |
| Faixa 3 | 9,00 m – 11,00 m | Emergência | Centro de Mafra, Volta Grande, Buenos Aires, Estação Nova |
| Faixa 4 | > 11,00 m | Catastrófica | Praça João Pessoa, centros históricos, interdição total viária |

---

## 4. Análise Estatística de Extremos — Distribuição de Gumbel

### 4.1 Fundamentação Teórica

A análise de eventos extremos de cheia utiliza a **Distribuição de Gumbel (Tipo I para Máximos)**, também conhecida como *Generalized Extreme Value Type I (GEV-I)*. Essa distribuição é a mais amplamente utilizada na hidrologia brasileira para modelar máximas anuais de vazão e cota fluviométrica.

A função de distribuição acumulada (CDF) é:

$$F(x) = \exp\left(-\exp\left(-\frac{x - \mu}{\beta}\right)\right)$$

Onde:
- $\mu$ = **parâmetro de localização** (moda da distribuição)
- $\beta$ = **parâmetro de escala** (dispersão)
- $x$ = nível da água (variável de interesse)

### 4.2 Estimação dos Parâmetros — Método dos Momentos

O projeto utiliza o **Método dos Momentos** para estimar os parâmetros de Gumbel, conforme descrito em Naghettini & Pinto (2007) e Tucci (2009):

1. **Média amostral**:

$$\bar{x} = \frac{1}{n} \sum_{i=1}^{n} x_i$$

2. **Desvio padrão amostral** (estimador não-tendencioso com divisor $n-1$):

$$s = \sqrt{\frac{1}{n-1} \sum_{i=1}^{n} (x_i - \bar{x})^2}$$

3. **Parâmetro de escala**:

$$\beta = \frac{s \cdot \sqrt{6}}{\pi}$$

4. **Parâmetro de localização**:

$$\mu = \bar{x} - \gamma \cdot \beta$$

Onde $\gamma = 0{,}5772156649\ldots$ é a **constante de Euler-Mascheroni**.

Implementação em [statistics.ts](src/lib/statistics.ts#L98-L137) — função `calculateGumbel()`.

### 4.3 Probabilidade de Excedência

A **probabilidade anual de excedência** (probabilidade de que o nível $x$ seja igualado ou superado em qualquer ano) é:

$$P(X > x) = 1 - F(x) = 1 - \exp\left(-\exp\left(-\frac{x - \mu}{\beta}\right)\right)$$

Implementação em [statistics.ts](src/lib/statistics.ts#L162-L168) — função `calculateExceedanceProbability()`.

### 4.4 Período de Retorno (Tempo de Recorrência)

O **Período de Retorno** $T_R$ é o inverso da probabilidade de excedência:

$$T_R = \frac{1}{P(X > x)} = \frac{1}{1 - F(x)}$$

**Interpretação**: Se $T_R = 50$ anos para um nível de 10,00 m, significa que, *em média*, esse nível é igualado ou superado **uma vez a cada 50 anos** (ou seja, em qualquer ano há 2% de probabilidade de ocorrência).

Implementação em [statistics.ts](src/lib/statistics.ts#L178-L187) — função `returnPeriod()`.

### 4.5 Função Quantil (Inversa de Gumbel)

Para calcular **qual nível corresponde a um dado Período de Retorno**, utiliza-se a função quantil inversa:

$$x = \mu + \beta \cdot y_T$$

Onde a **variável reduzida de Gumbel** $y_T$ é:

$$y_T = -\ln\left(-\ln\left(1 - \frac{1}{T_R}\right)\right)$$

Implementação em [statistics.ts](src/lib/statistics.ts#L199-L216) — função `gumbelQuantile()`.

### 4.6 Tabela de Períodos de Retorno Padrão

O sistema gera automaticamente a tabela para os períodos padrão da hidrologia brasileira:

| $T_R$ (anos) | Probabilidade Anual | Uso Típico |
|---|---|---|
| 2 | 50,00% | Capacidade do leito menor |
| 5 | 20,00% | Drenagem urbana pluvial |
| 10 | 10,00% | Pontes e bueiros |
| 25 | 4,00% | Obras hidráulicas de médio porte |
| 50 | 2,00% | Barragens e proteção de áreas urbanas |
| 100 | 1,00% | Projetos de alta responsabilidade |

Implementação em [statistics.ts](src/lib/statistics.ts#L225-L241) — função `generateReturnPeriodTable()`.

### 4.7 Série Histórica Consolidada e Base Local Permanente

Para garantir **100% de disponibilidade, robustez e velocidade instantânea (0 ms)** na análise estatística de Gumbel, o sistema armazena a série histórica completa de 96 anos (1930 a 2025) localmente no arquivo [historical-annual-maxima.ts](src/data/historical-annual-maxima.ts).

- **Base de Dados**: Contém as 96 máximas anuais (1930 a 2025) e o catálogo com todos os 78 eventos históricos de inundação registrados em RioMafra (incluindo 1983 com 14,57 m, 1992 com 14,39 m, 2014 com 13,68 m e 2023 com 14,00 m).
- **Filtro da Tendência Recente (1990–2025)**: Para os cálculos de probabilidade e Período de Retorno (Gumbel), o sistema filtra automaticamente os registros a partir de 1990 (36 anos de dados), capturando o aumento na frequência das cheias urbanas apontado por John (2021).
- **Integração Dinâmica do Ano Corrente (2026)**: A rota [statistics/route.ts](src/app/api/statistics/route.ts) consulta apenas a telemetria recente do ano em curso. Se a cota atingida em 2026 for relevante, ela é incorporada em tempo de execução à série histórica.

---

## 5. Motor de Projeção Hidrológica (Forecast Engine)

> Versão 2 do motor (calibrada por backtest). A análise completa, a confrontação com a
> literatura e os resultados de validação estão em [docs/ANALISE_MODELO.md](docs/ANALISE_MODELO.md).
> Reproduza os números com `npm run backtest`.

### 5.1 Modelo Conceitual

O módulo [hydrological-forecast.ts](src/lib/hydrological-forecast.ts) implementa um **modelo chuva-nível conceitual agregado de passo diário**, da família dos modelos de reservatório (Tucci, 2005), com quatro componentes:

1. **Estado de umidade da bacia** $w \in [0,1]$ — máximo entre o Índice de Precipitação Antecedente (API), um prior sazonal e a umidade do solo Open-Meteo.
2. **Geração de escoamento SCS-CN** com $CN$ dinâmico em função de $w$.
3. **Hidrograma unitário de 4 dias** (convolução) + inércia da onda em trânsito.
4. **Recessão por reservatório linear** para o nível de base.

Todos os parâmetros estão em `MODEL_PARAMS` (exportado) para permitir recalibração.

### 5.2 Umidade da bacia

$$\text{API}_t = 0{,}85\,\text{API}_{t-1} + P_{t-1} \qquad w_{\text{API}} = \min(1,\ \text{API}/60)$$

$$w = \max\big(w_{\text{API}},\ w_{\text{sazonal}}(\text{mês}),\ 0{,}5\,w_{\text{solo}}\big)$$

com $w_{\text{sazonal}} = 1$ em jun–ago, $0{,}6$ em mai/set, $0{,}3$ em abr/out e $0{,}15$ nos demais meses (substitui a evapotranspiração não simulada; em 2026, 49 mm em junho elevaram o rio 3,9 m e 44 mm em março apenas 0,2 m). A umidade do solo Open-Meteo (7–28 cm) é mapeada linearmente de 0,38 → 0 a 0,50 → 1, pois sua faixa observada na bacia é estreita (0,41–0,51 m³/m³).

### 5.3 Escoamento efetivo (SCS-CN)

$$CN = 60 + 38\,w \qquad S = \frac{25400}{CN} - 254 \qquad I_a = 0{,}2S$$

$$P_e = \begin{cases} 0 & P \le I_a \\ \dfrac{(P - I_a)^2}{P + 0{,}8S} & P > I_a \end{cases}$$

A chuva prevista é ponderada pela probabilidade: $P = P_{\text{bruta}}(0{,}3 + 0{,}7\,p)$. Após cada dia projetado o API é atualizado com a própria chuva prevista, de modo que sequências de dias chuvosos saturam progressivamente a bacia.

### 5.4 Hidrograma unitário e inércia

$$\Delta h_{\text{chuva}}(t) = C_v \sum_{w=0}^{3} P_e(t-w)\,W_w, \qquad W = [0{,}40;\ 0{,}40;\ 0{,}15;\ 0{,}05], \quad C_v = 0{,}05\ \text{m/mm}$$

A correlação entre chuva diária e variação de nível em 2026 é 0,56 (lag 0), 0,60 (lag 1) e 0,10 (lag 2): a resposta da bacia até a régua ocorre em 24–48 h. O antigo kernel de 7 dias com pico em +2/+3 atrasava o início das cheias em ~2 dias. A "ascensão de 7–15 dias" de John (2021) mede o intervalo entre cruzar a cota média e o pico em eventos com vários dias de chuva, não o tempo de resposta a uma chuva.

Inércia (apenas em subida): $I_i = 0{,}5\,\Delta h_{\text{recente}}\,0{,}5^{\,i-1}$, representando a onda ainda em trânsito vinda de montante.

### 5.5 Recessão (reservatório linear)

$$h_{i} = h_b + k\,(h_{i-1} - h_b) + \Delta h_{\text{chuva}}(i) + I_i, \qquad h_b = 0{,}90\ \text{m},\ k = 0{,}86$$

Em dias sem chuva de 2026, a razão $(h_{t+1}-h_b)/(h_t-h_b)$ foi 0,80–0,88 em todas as faixas de cota. O piso anterior de 1,63 m (cota *média*, não mínima) mantinha a projeção acima do rio real em 25% dos dias e produzia viés de +0,4 m; a recessão anterior (máx. 0,035·excesso + 0,02 m/dia) era 3× mais lenta que a observada.

### 5.6 Incerteza e probabilidade (quantis empíricos)

A faixa não vem mais de uma normal ajustada por σ, e sim dos **quantis empíricos dos resíduos**, condicionados ao horizonte e à chuva prevista em 3 dias ([uncertainty.ts](src/lib/uncertainty.ts), tabela em `src/data/band-calibration.json` gerada por `npm run calibrate:bands`). Sendo $e = h_{\text{previsto}} - h_{\text{observado}}$:

$$h_{\min} = h - q_{90}(e \mid i, P_{3d}), \qquad h_{\max} = h - q_{10}(e \mid i, P_{3d})$$

$$\Pr(h_{\text{obs}} \ge L) = F_e\!\left(h - L \mid i, P_{3d}\right)$$

A hipótese gaussiana anterior produzia cobertura de 91–93% (alvo 80%) em dias calmos e apenas 66% em chuva > 50 mm. Com os quantis empíricos, a cobertura verificada em dados retidos (calibra 2017–2023, mede 2024–2026) fica entre 78,4% e 81,0% nos dois modelos, com faixas ~45% mais estreitas. Detalhes e tabelas em [docs/ANALISE_MODELO.md §6](docs/ANALISE_MODELO.md).

### 5.7 Verificação (chuva observada, "previsão perfeita")

| Horizonte | MAE modelo (2026) | MAE persistência | Skill | MAE modelo (2014) | MAE persistência | Skill |
|---|---|---|---|---|---|---|
| +1 d | 0,145 m | 0,208 m | 30% | 0,62 m | 1,06 m | 42% |
| +2 d | 0,241 m | 0,381 m | 37% | 0,98 m | 2,12 m | 54% |
| +3 d | 0,309 m | 0,510 m | 39% | 1,05 m | 3,16 m | 67% |
| +5 d | 0,397 m | 0,685 m | 42% | 1,18 m | 4,99 m | 76% |

O motor anterior tinha MAE de 0,48 / 0,60 / 0,70 / 0,87 m nos mesmos horizontes de 2026 — pior que a persistência em todos eles. Limitação conhecida: em eventos de inverno com chuva concentrada a montante, o modelo subestima o pico (ver `npm run backtest`, replays de 29/06 e 14/08/2026); a solução estrutural é integrar uma estação fluviométrica de montante (parâmetro `upstreamTrendRate`, já previsto na assinatura).

### 5.8 Modo LSTM (opcional)

[lstm-forecast.ts](src/lib/lstm-forecast.ts) implementa, em TypeScript puro, a inferência de um ensemble de 5 redes LSTM (1 camada, 32 unidades, 5.921 parâmetros cada; sementes diferentes) treinado por [scripts/train_lstm.py](scripts/train_lstm.py) sobre 1940–2009 (cota diária ANA + reanálise ERA5), validada em 2010–2017 e testada em 2017–2026. Entrada: janela de 90 dias passados (chuva, temperatura, ET0, sazonalidade, nível) + 7 dias de previsão; saída: média dos membros em +1..+7 d, com incerteza σ² = σ_resíduos² + spread² entre membros. Ativação: `?model=lstm` na rota `/api/weather-forecast` ou `FORECAST_MODEL=lstm`. No teste de 9 anos fora da amostra reduz o MAE em 29–43% vs. persistência e 10–19% vs. o motor conceitual (detalhes e limitações em [docs/ANALISE_MODELO.md §5](docs/ANALISE_MODELO.md)). O padrão permanece o motor conceitual.

### 5.9 Descrição da tendência

[trend-summary.ts](src/lib/trend-summary.ts) é compartilhado pelo motor conceitual e pelo LSTM. `maxProjectedLevel` é o pico da trajetória **esperada** (o cenário pessimista fica em `maxScenarioLevel`), e a direção vem do curto prazo da trajetória, não do topo da faixa de incerteza. Cada gráfico descreve a série que desenha via `describePlottedSeries()`. Ver [docs/ANALISE_MODELO.md §8](docs/ANALISE_MODELO.md).

### 5.10 Indisponibilidade de dados (sem fabricação)

O sistema nunca substitui dado ausente por valor inventado. `api/river-data` responde com `dataStatus: 'live' | 'cached' | 'unavailable'` (servindo a última leitura rotulada com a idade quando a ANA falha, ou HTTP 503); `api/weather-forecast` responde 503 com `river_unavailable`/`weather_unavailable` e não emite projeção; `fetchWeatherForecast()` lança `WeatherUnavailableError`. A interface exibe [data-unavailable-notice.tsx](src/components/dashboard/data-unavailable-notice.tsx) no lugar do número. Ver [docs/ANALISE_MODELO.md §7](docs/ANALISE_MODELO.md).

### 5.11 Painel de Fatores Agravantes do Dashboard

O componente [aggravating-factors-card.tsx](src/components/dashboard/aggravating-factors-card.tsx) resume esses sensores físicos para o público geral:

| Sensor Físico | Variável | Faixas e Limiares | Mensagem no Painel |
|---|---|---|---|
| **Chuva Prevista (7d)** | $P_{\text{7d}}$ (mm) | $> 100\text{ mm}$ (Alto) / $> 40\text{ mm}$ (Médio) / Baixo | Volume acumulado previsto na bacia |
| **Saturação do Solo** | $\theta_{\text{solo}}$ ($\text{m}^3/\text{m}^3$) | $> 0{,}47$ (Crítico) / $> 0{,}43$ (Atenção) / Seguro | Escala ajustada à faixa real do Open-Meteo na bacia (0,41–0,51) |
| **Onda de Cheia (Montante)** | $\dot{h}_{\text{montante}}$ (m/h) | $> 5\text{ cm/h}$ (Risco Alto) / $> 1\text{ cm/h}$ (Atenção) / Estável | Velocidade de subida do rio a montante |

---

## 6. Processamento de Dados Hidrológicos

### 6.1 Limpeza e Validação

A função `cleanRiverData()` em [data-processing.ts](src/lib/data-processing.ts#L58-L98) realiza:

1. Remoção de registros nulos, indefinidos ou com data inválida
2. Limitação de valores negativos a zero
3. Deduplicação por chave temporal (data/hora)
4. Ordenação cronológica crescente

### 6.2 Cálculo de Tendência

A função `calculateTrend()` em [data-processing.ts](src/lib/data-processing.ts#L107-L184) calcula a **taxa de variação do nível** em uma janela temporal:

$$\dot{h} = \frac{h_{atual} - h_{anterior}}{\Delta t_{horas}} \quad [\text{m/h}]$$

Classificação:

| Taxa (m/h) | Direção |
|---|---|
| > +0,02 | 📈 Subindo (*rising*) |
| -0,02 a +0,02 | ➡️ Estável (*stable*) |
| < -0,02 | 📉 Descendo (*falling*) |

### 6.3 Agregação Diária

A função `aggregateByDay()` em [data-processing.ts](src/lib/data-processing.ts#L218-L294) agrupa leituras horárias/telemétricas em resumos diários:

- **Nível médio diário**: $\bar{h}_{dia} = \frac{1}{n}\sum h_i$
- **Nível máximo do dia**: $h_{max} = \max(h_i)$
- **Nível mínimo do dia**: $h_{min} = \min(h_i)$
- **Vazão média diária**: $\bar{Q}_{dia} = \frac{1}{n}\sum Q_i$
- **Precipitação acumulada**: $P_{total} = \sum P_i$

### 6.4 Curva-Chave Simplificada (Nível → Vazão)

Nos dados simulados de contingência, a relação nível-vazão segue uma **potência** calibrada para o Rio Negro:

$$Q = 8{,}8 \times h^{2,4} + \epsilon$$

Onde $\epsilon$ é um ruído oscilatório de baixa amplitude. Essa formulação é consistente com curvas-chave típicas de rios de planície.

### 6.5 Estatísticas Descritivas

A função `calculateSummaryStatistics()` em [statistics.ts](src/lib/statistics.ts#L246-L282) calcula:

- Contagem de observações válidas ($n$)
- Média aritmética ($\bar{x}$)
- Desvio padrão amostral ($s$, com divisor $n-1$)
- Mínimo e Máximo
- Mediana (percentil 50)

---

## 7. Previsão Meteorológica

### 7.1 Fonte de Dados

A previsão do tempo e os dados ambientais de solo são obtidos da **API Open-Meteo**, um serviço aberto que fornece previsões numéricas do tempo (NWP) baseadas em modelos globais e regionais (como ECMWF, GFS e ICON):

- **URL Base**: `https://api.open-meteo.com/v1/forecast`
- **Coordenadas Multi-ponto (Espacialização)**: O modelo captura a dinâmica da chuva em toda a bacia através de média espacial ponderada entre três sub-bacias:
  1. **Foz/Centro Rio Negro** (-26.1114°S, -49.8044°W) — *Peso 35%*
  2. **Médio Rio Negro** (-26.2500°S, -49.5200°W) — *Peso 35%*
  3. **Cabeceiras/Campo Alegre** (-26.2000°S, -49.3000°W) — *Peso 30%*
- **Horizonte**: 7 dias
- **Variáveis diárias**: código WMO, temperatura máx/mín, precipitação acumulada (`precipitation_sum`), probabilidade de precipitação (`precipitation_probability_max`), velocidade máxima do vento
- **Variáveis horárias**: precipitação horária, probabilidade horária de chuva, temperatura a 2m, **umidade volumétrica do solo na camada 7 a 28 cm** (`soil_moisture_7_to_28cm`)
- **Timezone**: America/Sao_Paulo

Implementação em [weather-api.ts](src/lib/weather-api.ts#L188-L289).

### 7.2 Códigos Meteorológicos WMO

Os códigos de tempo seguem a padronização da **World Meteorological Organization (WMO)**, traduzidos para português em [weather-api.ts](src/lib/weather-api.ts#L48-L100).

### 7.3 Mecanismo de Fallback

Caso a API Open-Meteo esteja temporariamente indisponível, o sistema gera uma **previsão calibrada de fallback** baseada no padrão climatológico típico do **Planalto Norte Catarinense**, com chuvas alternadas e temperaturas entre 10°C e 24°C.

---

## 8. APIs e Fontes de Dados da ANA

### 8.1 Nova API REST (JSON)

| Endpoint | Função |
|---|---|
| `HidroInventarioEstacoes/v1` | Inventário de estações |
| `HidroinfoanaSerieTelemetricaAdotada/v1` | Dados telemétricos adotados (últimos 30 dias) |
| `HidroinfoanaSerieTelemetricaDetalhada/v1` | Dados telemétricos detalhados |
| `OAUth/v1` | Autenticação (token de 60 min) |

Autenticação via headers `Identificador` e `Senha`. Token renovado a cada 45 minutos.

### 8.2 API SOAP Legada

| Endpoint | Função |
|---|---|
| `ServiceANA.asmx/HidroInventario` | Inventário de estações |
| `ServiceANA.asmx/HidroSerieHistorica` | Série histórica (décadas de dados) |
| `ServiceANA.asmx/DadosHidrometeorologicos` | Telemetria em tempo real |
| `ServiceANA.asmx/ListaEstacoesTelemetricas` | Lista de estações telemétricas |

Formato de resposta: XML. Parsing por regex de tags.

### 8.3 SNIRH Hidrotelemetria (Scraping)

O script [baixar_snirh.py](scripts/baixar_snirh.py) faz download automatizado da série histórica da estação via interface web do SNIRH, exportando para formato `.xls` (Excel).

---

## 9. Estrutura de Arquivos do Projeto

```
hidro-simulator/
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── river-data/route.ts          ← Dados telemétricos em tempo real
│   │   │   ├── precipitation/route.ts        ← Dados de precipitação acumulada
│   │   │   ├── statistics/route.ts           ← Análise de Gumbel e TR
│   │   │   ├── weather-forecast/route.ts     ← Previsão do tempo + Projeção hidrológica
│   │   │   ├── cron/check-alerts/route.ts    ← Verificação periódica e disparo de alertas
│   │   │   └── notifications/
│   │   │       ├── subscribe/route.ts        ← Inscrição de notificações Web Push
│   │   │       └── test/route.ts             ← Teste de envio de push
│   │   ├── page.tsx                          ← Dashboard principal e controle de abas
│   │   ├── layout.tsx                        ← Layout raiz + metadados SEO + PWA
│   │   └── globals.css                       ← Estilos globais e Tailwind v4
│   ├── lib/
│   │   ├── ana-api.ts                        ← Cliente ANA (REST JSON + SOAP legada)
│   │   ├── weather-api.ts                   ← Cliente Open-Meteo (NWP + umidade do solo)
│   │   ├── data-processing.ts               ← Limpeza, deduplicação, agregação e tendência
│   │   ├── statistics.ts                    ← Gumbel, Período de Retorno e estatísticas
│   │   ├── hydrological-forecast.ts         ← Motor de projeção hidrológica contínua (7d)
│   │   ├── constants.ts                     ← Estações, limiares de risco e endpoints
│   │   ├── push-service.ts                  ← Envio de notificações VAPID/Web Push
│   │   ├── push-storage.ts                  ← Persistência de assinaturas de moradores
│   │   └── utils.ts                         ← Utilitários auxiliares e formatação
│   ├── components/dashboard/                ← 22 componentes React modulares do dashboard
│   │   ├── hero-section.tsx                 ← Nível atual, status e data da última leitura
│   │   ├── dynamic-alert-banner.tsx         ← Faixa de alerta responsiva e dinâmica
│   │   ├── stats-cards.tsx                  ← Cards rápidos de métricas (taxa, chuva, pico)
│   │   ├── aggravating-factors-card.tsx     ← Sensores físicos (Chuva, Solo e Piên)
│   │   ├── friendly-summary.tsx             ← Resumo em linguagem natural para o cidadão
│   │   ├── river-level-chart.tsx            ← Gráfico interativo com histórico de cotas
│   │   ├── precipitation-chart.tsx          ← Gráfico de barras de precipitação
│   │   ├── forecast-trend-chart.tsx         ← Projeção com bandas de incerteza e histórico
│   │   ├── forecast-daily-cards.tsx         ← Previsão do tempo diária e risco por dia
│   │   ├── flood-map.tsx / flood-map-client ← Mapa Leaflet com manchas e pontos críticos
│   │   ├── flood-ruler.tsx                  ← Régua física vertical com cotas de referência
│   │   ├── return-period.tsx                ← Tabela e análise estatística de Gumbel
│   │   ├── interactive-simulator.tsx        ← Simulador de cenários hipotéticos de chuva
│   │   ├── notification-dialog.tsx          ← Modal de inscrição de push notifications
│   │   └── ... (outros componentes de apoio)
│   └── data/
│       ├── flood-map-data.ts                ← Polígonos de inundação e marcos críticos
│       └── historical-annual-maxima.ts      ← Série histórica consolidada de 1930 a 2025 (96 anos)
├── worker/
│   └── index.ts                             ← Service Worker customizado (PWA + cache)
├── docs/
│   ├── METODOLOGIA.md                       ← Resumo da fundamentação metodológica
│   └── dados_rio_negro_18_fev_a_18_ago_2026.xls ← Planilha com dados históricos SNIRH
└── scripts/
    └── baixar_snirh.py                      ← Script auxiliar para download da telemetria SNIRH
```

---

## 10. Referências Bibliográficas e Técnicas

### Fonte Principal (Base de Dados e Metodologia)

1. **JOHN, Micheli Maclin Liebel.** *Inundações urbanas no aglomerado Rio Negro - Mafra: contribuições à compreensão da dinâmica hidrológica e dos impactos na gestão urbana*. 2021. 142 f. Dissertação (Mestrado em Engenharia Civil) – Universidade Tecnológica Federal do Paraná (UTFPR), Curitiba, 2021.
   - O presente projeto utilizou como base primária o levantamento histórico (1930 a 2020), as análises estatísticas da aplicação do Método de Gumbel para obtenção do Tempo de Retorno (TR), a organização da topologia dos marcos críticos georreferenciados e as tabelas e recortes de inundação propostas por esta pesquisa.

### Hidrologia e Estatística de Extremos

1. **NAGHETTINI, M.; PINTO, E. J. A.** *Hidrologia Estatística*. Belo Horizonte: CPRM (Serviço Geológico do Brasil), 2007. 552 p. ISBN 978-85-7499-023-1.
   - Referência principal para Distribuição de Gumbel, Método dos Momentos e Períodos de Retorno.

2. **TUCCI, C. E. M.** *Hidrologia: Ciência e Aplicação*. 4ª ed. Porto Alegre: Editora da UFRGS/ABRH, 2009. 943 p. ISBN 978-85-7025-924-5.
   - Referência para hidrogramas unitários, tempos de concentração e modelagem chuva-vazão.

3. **CHOW, V. T.; MAIDMENT, D. R.; MAYS, L. W.** *Applied Hydrology*. New York: McGraw-Hill, 1988. ISBN 0-07-010810-2.
   - Referência internacional para análise de frequência de cheias e distribuições de valores extremos.

4. **GUMBEL, E. J.** *Statistics of Extremes*. New York: Columbia University Press, 1958. (Reimpresso por Dover Publications, 2004). ISBN 978-0-486-43604-7.
   - Obra original do autor da distribuição, fundamentando a teoria de valores extremos.

5. **KITE, G. W.** *Frequency and Risk Analyses in Hydrology*. Fort Collins: Water Resources Publications, 1977. 224 p. ISBN 978-0-918334-64-0.
   - Análise de frequência e risco em hidrologia com aplicações práticas.

### Normas Técnicas Brasileiras

6. **ABNT NBR 10844:1989** — *Instalações prediais de águas pluviais*. Associação Brasileira de Normas Técnicas.
   - Períodos de retorno para projetos de drenagem urbana.

7. **ANA — Agência Nacional de Águas e Saneamento Básico.** *Orientações para consistência de dados fluviométricos*. Brasília: ANA/SGH, 2012.
   - Procedimentos de consistência e validação de dados hidrológicos.

8. **ANA — Agência Nacional de Águas e Saneamento Básico.** *Manual de procedimentos técnicos em hidrometria*. Brasília: ANA, 2014.
   - Procedimentos de medição de nível d'água e vazão em estações fluviométricas.

### Fontes de Dados

9. **SNIRH — Sistema Nacional de Informações sobre Recursos Hídricos.** Disponível em: <https://www.snirh.gov.br/hidrotelemetria/>. Acesso contínuo.
   - Portal oficial da ANA para dados de telemetria hídrica em tempo real.

10. **ANA — Hidrowebservice.** API REST e SOAP para dados hidrométricos. Disponível em: <https://www.ana.gov.br/hidrowebservice/>.
    - Webservice oficial da ANA para acesso programático a dados de estações.

11. **Open-Meteo.** *Free Weather API*. Disponível em: <https://open-meteo.com/>. Acesso contínuo.
    - API aberta para previsão numérica do tempo (NWP) baseada em modelos como GFS, ECMWF, ICON.

12. **WMO — World Meteorological Organization.** *Manual on Codes — International Codes, Volume I.1*. WMO-No. 306. Geneva: WMO, 2019.
    - Padronização dos códigos de tempo (weather codes) utilizados na API Open-Meteo.

### Defesa Civil e Gestão de Riscos

13. **BRASIL. Ministério da Integração e do Desenvolvimento Regional.** *Sistema Nacional de Proteção e Defesa Civil — SINPDEC*. Lei nº 12.608/2012.
    - Marco legal para classificação de riscos e alertas de desastres naturais.

14. **CENAD — Centro Nacional de Gerenciamento de Riscos e Desastres.** *Protocolo de Ações para Eventos Hidrológicos Críticos*. Brasília: MI/SEDEC, 2016.
    - Protocolos de alerta para eventos hidrológicos, incluindo limiares de risco.

### Tecnologias Utilizadas

15. **Next.js 16** — Framework React com SSR/ISR. <https://nextjs.org/>
16. **React 19** — Biblioteca de interfaces. <https://react.dev/>
17. **Recharts 3** — Biblioteca de gráficos. <https://recharts.org/>
18. **Leaflet 1.9** — Biblioteca de mapas interativos. <https://leafletjs.com/>
19. **Web Push API** — Notificações push para PWA. <https://developer.mozilla.org/en-US/docs/Web/API/Push_API>
20. **Tailwind CSS 4** — Framework de estilização utility-first. <https://tailwindcss.com/>

---

## 11. Glossário de Termos Hidrológicos

| Termo | Definição |
|---|---|
| **Cota** | Nível da água medido em metros na régua da estação fluviométrica |
| **Vazão** | Volume de água que passa por uma seção transversal do rio por unidade de tempo (m³/s) |
| **Curva-chave** | Relação empírica entre cota e vazão, específica para cada seção de medição |
| **Período de Retorno ($T_R$)** | Intervalo médio de recorrência (em anos) de um evento igual ou mais extremo |
| **Hidrograma unitário** | Resposta hidrológica da bacia a uma unidade de precipitação efetiva |
| **Tempo de concentração** | Tempo necessário para a água do ponto mais distante da bacia atingir a seção de medição |
| **Recessão** | Fase descendente do hidrograma, quando o escoamento diminui após cessar a chuva |
| **Máxima anual** | Maior cota (ou vazão) registrada em cada ano hidrológico |
| **Distribuição de Gumbel** | Distribuição de probabilidade para modelagem de extremos (máximas ou mínimas) |
| **Constante de Euler-Mascheroni (γ)** | Constante matemática ≈ 0,5772, utilizada na relação entre média e moda da Distribuição de Gumbel |

---

> [!TIP]
> Esta documentação reflete o estado do código-fonte em **agosto de 2026**. Para a versão mais atualizada de cada cálculo, consulte os arquivos-fonte referenciados via links ao longo do documento.
