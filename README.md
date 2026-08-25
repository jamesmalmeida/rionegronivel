# RioMafra Alerta

> App para monitorar perigos de enchente em RioMafra (Rio Negro - PR e Mafra - SC).

Monitoramento em tempo real do nível do Rio Negro utilizando dados telemétricos oficiais da Agência Nacional de Águas (ANA) e SNIRH, com classificação de risco, simulador hidrológico e contatos de emergência da Defesa Civil.

## Funcionalidades

- **Nível em Tempo Real**: Leitura contínua da estação fluviométrica da ANA (Estação 65100001).
- **Classificação de Risco**: Alertas visuais (Normal, Atenção, Alerta, Emergência/Enchente).
- **Régua de Inundação**: Marcos críticos das cidades de Rio Negro (PR) e Mafra (SC).
- **Simulador Hidrológico Avançado**: 
  - **Espacialização de Chuvas (Multi-Ponto)**: Calcula a média da chuva abrangendo toda a bacia (Cabeceiras, Médio e Foz).
  - **Método SCS-CN**: Converte precipitação em escoamento superficial real com base na saturação hídrica do solo.
- **Gráficos e Estatísticas**: Histórico de cotas, chuvas e cálculo do período de retorno (Gumbel).
- **PWA**: Instalável no celular e computador como aplicativo nativo.

## Validação do modelo hidrológico

```bash
npm run backtest
```

Executa o motor de projeção contra os dados observados de 2026 (`docs/`) e o evento extremo de 2014, comparando com a persistência e reportando MAE/RMSE/viés por horizonte, cobertura da faixa de incerteza e acertos por limiar. Metodologia, calibração e comparação com a literatura em [docs/ANALISE_MODELO.md](docs/ANALISE_MODELO.md).

### Modo LSTM

```bash
npm run backtest:lstm          # persistência × conceitual × LSTM (1940–2026)
python3 scripts/baixar_series_treino.py   # (opcional) refaz data/rio_negro_diario.csv.gz
npm run train:lstm             # retreina o ensemble (5 sementes) e exporta src/data/lstm-weights.json (PyTorch, CPU)
npm run calibrate:bands        # recalibra as faixas de incerteza (quantis empíricos dos resíduos)
```

Ensemble de 5 redes LSTM treinado em 87 anos de cotas diárias da ANA + reanálise ERA5, com inferência em TypeScript puro (sem dependências); a banda de incerteza combina o espalhamento entre membros com os resíduos de teste. Ative com `GET /api/weather-forecast?model=lstm` ou `FORECAST_MODEL=lstm`. O padrão continua sendo o motor conceitual.

## Executando localmente

```bash
npm run dev
```

Acesse [http://localhost:3000](http://localhost:3000).
