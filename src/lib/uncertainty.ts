// ============================================================
// RioMafra Alerta — Incerteza preditiva empírica
// ============================================================
//
// Substitui a hipótese gaussiana (±1,28σ sobre o desvio-padrão de todos os
// resíduos) por QUANTIS EMPÍRICOS dos resíduos, condicionados ao horizonte e
// à chuva prevista.
//
// Motivo: a distribuição de resíduos do modelo é de cauda pesada e assimétrica
// — na maioria dos dias o erro é de centímetros, nos dias de cheia é de metros.
// O desvio-padrão fica inflado pela cauda, de modo que ±1,28σ num dia calmo
// produz uma faixa muito mais larga que o p10–p90 real. Medido no teste
// 2017–2026, a faixa gaussiana cobria 91–93% dos casos (alvo: 80%) e, pior,
// cobria só 66% nos dias de chuva > 50 mm — larga onde não há risco e estreita
// onde há.
//
// A tabela em src/data/band-calibration.json é gerada por
// `npm run calibrate:bands` (scripts/calibrate_bands.ts).

import calibration from '../data/band-calibration.json';

export type ForecastModelId = 'conceptual' | 'lstm';

interface ModelCalibration {
  /** Níveis de probabilidade dos quantis (ex.: [0.05, 0.10, ...]). */
  levels: number[];
  /** Chuva de referência (mm em 3 dias) de cada faixa de calibração. */
  rainAnchors: number[];
  /** quantiles[horizonte-1][faixaDeChuva][nível] = resíduo (previsto − observado), em m. */
  quantiles: number[][][];
  /** Nº de amostras por horizonte e faixa (transparência). */
  n: number[][];
}

interface CalibrationFile {
  meta: Record<string, unknown>;
  conceptual: ModelCalibration;
  lstm: ModelCalibration;
}

const CAL = calibration as unknown as CalibrationFile;

/** Chuva ponderada acumulada nos 3 dias que terminam no horizonte pedido. */
export function rain3dForHorizon(weightedDailyRain: number[], horizon: number): number {
  let sum = 0;
  for (let d = Math.max(0, horizon - 2); d <= horizon; d++) sum += weightedDailyRain[d] ?? 0;
  return sum;
}

/** Vetor de quantis de resíduo para (modelo, horizonte, chuva), interpolado entre as faixas. */
function residualQuantiles(model: ForecastModelId, horizon: number, rain3d: number): number[] {
  const c = CAL[model];
  const h = Math.min(Math.max(1, horizon), c.quantiles.length) - 1;
  const byRain = c.quantiles[h];
  const anchors = c.rainAnchors;

  if (rain3d <= anchors[0]) return byRain[0];
  if (rain3d >= anchors[anchors.length - 1]) return byRain[anchors.length - 1];

  let k = 0;
  while (k < anchors.length - 2 && rain3d > anchors[k + 1]) k++;
  const t = (rain3d - anchors[k]) / (anchors[k + 1] - anchors[k]);
  return byRain[k].map((q, i) => q + (byRain[k + 1][i] - q) * t);
}

/** Interpola a função de distribuição acumulada empírica dos resíduos em `x`. */
function residualCdf(levels: number[], q: number[], x: number): number {
  if (x <= q[0]) {
    // Extrapolação linear na cauda inferior, usando a inclinação do primeiro intervalo
    const slope = (levels[1] - levels[0]) / Math.max(1e-6, q[1] - q[0]);
    return Math.max(0.005, levels[0] + (x - q[0]) * slope);
  }
  const last = q.length - 1;
  if (x >= q[last]) {
    const slope = (levels[last] - levels[last - 1]) / Math.max(1e-6, q[last] - q[last - 1]);
    return Math.min(0.995, levels[last] + (x - q[last]) * slope);
  }
  for (let i = 0; i < last; i++) {
    if (x <= q[i + 1]) {
      const t = (x - q[i]) / Math.max(1e-6, q[i + 1] - q[i]);
      return levels[i] + (levels[i + 1] - levels[i]) * t;
    }
  }
  return 0.5;
}

/** Quantil do resíduo no nível de probabilidade `p` (interpolado). */
function residualAt(levels: number[], q: number[], p: number): number {
  if (p <= levels[0]) return q[0];
  const last = levels.length - 1;
  if (p >= levels[last]) return q[last];
  for (let i = 0; i < last; i++) {
    if (p <= levels[i + 1]) {
      const t = (p - levels[i]) / (levels[i + 1] - levels[i]);
      return q[i] + (q[i + 1] - q[i]) * t;
    }
  }
  return q[Math.floor(last / 2)];
}

export interface PredictiveBand {
  min: number;
  max: number;
  /** Largura da faixa (m) — exposta para diagnóstico. */
  width: number;
}

/**
 * Faixa preditiva p10–p90 em torno do nível esperado.
 *
 * Se o resíduo e = previsto − observado tem quantis q, então
 * observado = previsto − e fica entre (previsto − q₉₀) e (previsto − q₁₀)
 * em 80% dos casos. A assimetria vem dos dados: o modelo erra mais para baixo
 * (subestima subidas), então a faixa é naturalmente mais larga para cima.
 */
export function predictiveBand(
  model: ForecastModelId,
  horizon: number,
  rain3d: number,
  expectedLevel: number,
  floorLevel: number,
  extraSigma: number = 0
): PredictiveBand {
  const c = CAL[model];
  const q = residualQuantiles(model, horizon, rain3d);
  // Meias-larguras empíricas: q₉₀ do resíduo empurra o limite INFERIOR do nível,
  // q₁₀ empurra o SUPERIOR (observado = previsto − resíduo).
  let lower = Math.max(0, residualAt(c.levels, q, 0.9));
  let upper = Math.max(0, -residualAt(c.levels, q, 0.1));
  if (extraSigma > 0) {
    // Incerteza específica desta previsão (ex.: espalhamento do ensemble),
    // somada em quadratura a cada meia-largura.
    lower = Math.sqrt(lower * lower + extraSigma * extraSigma);
    upper = Math.sqrt(upper * upper + extraSigma * extraSigma);
  }
  const min = Math.max(floorLevel, expectedLevel - lower);
  const max = Math.max(min, expectedLevel + upper);
  return { min: Number(min.toFixed(2)), max: Number(max.toFixed(2)), width: Number((max - min).toFixed(2)) };
}

/**
 * Probabilidade (%) de o nível observado igualar ou superar `threshold`.
 * P(obs ≥ L) = P(previsto − e ≥ L) = P(e ≤ previsto − L) = F_e(previsto − L).
 */
export function exceedanceProbability(
  model: ForecastModelId,
  horizon: number,
  rain3d: number,
  expectedLevel: number,
  threshold: number
): number {
  const c = CAL[model];
  const q = residualQuantiles(model, horizon, rain3d);
  const p = residualCdf(c.levels, q, expectedLevel - threshold);
  return Math.min(99, Math.max(1, Math.round(100 * p)));
}

/** Nº de amostras usadas na calibração de (modelo, horizonte, faixa de chuva mais próxima). */
export function calibrationSampleSize(model: ForecastModelId, horizon: number, rain3d: number): number {
  const c = CAL[model];
  const h = Math.min(Math.max(1, horizon), c.n.length) - 1;
  let k = 0;
  for (let i = 1; i < c.rainAnchors.length; i++) {
    if (Math.abs(rain3d - c.rainAnchors[i]) < Math.abs(rain3d - c.rainAnchors[k])) k = i;
  }
  return c.n[h][k];
}

export const calibrationMeta = CAL.meta;
