// ============================================================
// Calibração empírica das faixas de incerteza — RioMafra Alerta
//
// Uso:  npm run calibrate:bands
//
// Gera src/data/band-calibration.json: quantis dos resíduos (previsto − observado)
// por modelo, horizonte e faixa de chuva prevista em 3 dias.
//
// Por que quantis e não σ: a distribuição de resíduos é de cauda pesada e
// assimétrica. Usar ±1,28σ sobre o desvio-padrão marginal produzia faixas com
// 91–93% de cobertura (alvo 80%) nos dias calmos e apenas 66% nos dias de chuva
// forte. Ver docs/ANALISE_MODELO.md §6.
//
// Protocolo: o MÉTODO é verificado num recorte temporal retido
// (calibra em 2017–2023, mede cobertura em 2024–2026); a tabela publicada é
// depois reajustada com todo o período 2017–2026.
// ============================================================

import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { calculateHydrologicalForecast, MODEL_PARAMS } from '../src/lib/hydrological-forecast';
import { lstmPredictEnsemble, type LstmDayInput } from '../src/lib/lstm-forecast';
import type { DailyWeatherForecast } from '../src/lib/weather-api';

const LEVELS = [0.05, 0.10, 0.25, 0.50, 0.75, 0.90, 0.95];
const RAIN_EDGES = [5, 20, 50]; // limites das faixas (mm em 3 dias)
const RAIN_ANCHORS = [2.5, 12.5, 35.0, 75.0]; // chuva representativa de cada faixa
const HORIZONS = 7;
const PAST = 90;

interface Day { date: string; level: number; rain: number; temp: number; et0: number }
interface Sample { e: number; rain3d: number; date: string; spread?: number }

function loadSeries(): Day[] {
  const file = path.join(__dirname, '..', 'data', 'rio_negro_diario.csv.gz');
  return zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').trim().split('\n').slice(1)
    .map((l) => { const [date, level, , rain, temp, et0] = l.split(','); return { date, level: level ? +level : NaN, rain: +rain, temp: +temp, et0: +et0 }; })
    .filter((r) => !isNaN(r.level));
}

function rainBand(rain3d: number): number {
  let b = 0;
  while (b < RAIN_EDGES.length && rain3d >= RAIN_EDGES[b]) b++;
  return b;
}

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
}

/** Roda os dois modelos e coleta resíduos por horizonte. */
function collectResiduals(series: Day[]) {
  const out = {
    conceptual: Array.from({ length: HORIZONS }, () => [] as Sample[]),
    lstm: Array.from({ length: HORIZONS }, () => [] as Sample[]),
  };
  for (let t = PAST; t < series.length - HORIZONS - 1; t++) {
    const d = series[t];
    const tg = series.slice(t + 1, t + 1 + HORIZONS);
    if (tg.length < HORIZONS) continue;
    // exige dias consecutivos
    let ok = true;
    for (let j = 0; j < HORIZONS; j++) {
      const exp = new Date(Date.parse(d.date + 'T00:00:00Z') + (j + 1) * 864e5).toISOString().slice(0, 10);
      if (tg[j].date !== exp) { ok = false; break; }
    }
    if (!ok) continue;

    const forecastDaily: DailyWeatherForecast[] = [d, ...tg].slice(0, HORIZONS).map((x) => ({
      date: x.date, dateFormatted: x.date.slice(5), dayOfWeek: '', weatherCode: 0, tempMax: x.temp + 4, tempMin: x.temp - 4,
      windSpeedMax: 0, precipitationSum: x.rain, precipitationProbability: 100, weatherDescription: '', weatherIcon: '',
    }));
    const antecedent = series.slice(Math.max(0, t - 15), t).map((x) => x.rain).reverse();
    const conc = calculateHydrologicalForecast(d.level, (d.level - series[t - 1].level) / 24, forecastDaily, series[t - 1].rain, 0.25, 0, undefined, { antecedentDailyRain: antecedent });

    const past: LstmDayInput[] = series.slice(t - PAST + 1, t + 1).map((x) => ({ date: x.date, rain: x.rain, temp: x.temp, et0: x.et0, level: x.level }));
    const future: LstmDayInput[] = tg.map((x) => ({ date: x.date, rain: x.rain, temp: x.temp, et0: x.et0 }));
    const ens = lstmPredictEnsemble(past, future);

    const dailyRain = [d, ...tg].map((x) => x.rain);
    for (let h = 1; h <= HORIZONS; h++) {
      let rain3d = 0;
      for (let k = Math.max(0, h - 2); k <= h; k++) rain3d += dailyRain[k] ?? 0;
      const obs = tg[h - 1].level;
      if (h < conc.projectedDays.length) out.conceptual[h - 1].push({ e: conc.projectedDays[h].expectedLevel - obs, rain3d, date: tg[h - 1].date });
      out.lstm[h - 1].push({ e: ens.mean[h - 1] - obs, rain3d, date: tg[h - 1].date, spread: ens.spread[h - 1] });
    }
  }
  return out;
}

function buildTable(samplesByH: Sample[][], filter: (s: Sample) => boolean) {
  const quantiles: number[][][] = [];
  const n: number[][] = [];
  for (let h = 0; h < HORIZONS; h++) {
    const rows: number[][] = [];
    const counts: number[] = [];
    for (let b = 0; b < RAIN_ANCHORS.length; b++) {
      const vals = samplesByH[h].filter((s) => filter(s) && rainBand(s.rain3d) === b).map((s) => s.e).sort((x, y) => x - y);
      counts.push(vals.length);
      // Faixas com poucas amostras herdam a forma da faixa anterior, escalada pela
      // razão de dispersão observada — evita quantis instáveis em eventos raros.
      if (vals.length < 40 && rows.length > 0) {
        const prev = rows[rows.length - 1];
        const scale = vals.length > 5
          ? Math.max(1, (quantile(vals, 0.9) - quantile(vals, 0.1)) / Math.max(1e-6, prev[LEVELS.indexOf(0.9)] - prev[LEVELS.indexOf(0.1)]))
          : 1.4;
        rows.push(prev.map((q) => Number((q * scale).toFixed(3))));
        continue;
      }
      rows.push(LEVELS.map((p) => Number(quantile(vals, p).toFixed(3))));
    }
    quantiles.push(rows);
    n.push(counts);
  }
  return { levels: LEVELS, rainAnchors: RAIN_ANCHORS, quantiles, n };
}

/** Cobertura empírica da faixa p10–p90 construída com `table`. */
function coverage(samplesByH: Sample[][], table: ReturnType<typeof buildTable>, filter: (s: Sample) => boolean) {
  const rep: { h: number; cov: number; width: number; n: number }[] = [];
  for (let h = 0; h < HORIZONS; h++) {
    let inside = 0, width = 0, count = 0;
    for (const s of samplesByH[h]) {
      if (!filter(s)) continue;
      const q = table.quantiles[h][rainBand(s.rain3d)];
      const lo = q[LEVELS.indexOf(0.9)];   // meia-largura inferior do nível
      const hi = -q[LEVELS.indexOf(0.1)];  // meia-largura superior do nível
      // observado dentro de [previsto − lo, previsto + hi]  ⟺  resíduo e ∈ [−hi, lo]
      if (s.e >= -hi && s.e <= lo) inside++;
      width += lo + hi; count++;
    }
    if (count) rep.push({ h: h + 1, cov: (100 * inside) / count, width: width / count, n: count });
  }
  return rep;
}

function main() {
  const series = loadSeries().filter((d) => d.date >= '2017-01-01');
  console.log(`série: ${series.length} dias (${series[0].date} → ${series[series.length - 1].date})`);
  console.log('rodando os dois modelos...');
  const res = collectResiduals(series);

  const inCal = (s: Sample) => s.date < '2024-01-01';
  const inVer = (s: Sample) => s.date >= '2024-01-01';

  console.log('\n===== VERIFICAÇÃO DO MÉTODO (calibra 2017–2023, mede em 2024–2026) =====');
  for (const model of ['conceptual', 'lstm'] as const) {
    const tbl = buildTable(res[model], inCal);
    const cov = coverage(res[model], tbl, inVer);
    console.log(`\n${model} — cobertura da faixa p10–p90 em dados retidos (alvo 80%):`);
    console.log('  horiz | cobertura | largura média |    n');
    for (const r of cov) console.log(`   +${r.h}d  |     ${r.cov.toFixed(1)}% |       ${r.width.toFixed(2)} m | ${String(r.n).padStart(4)}`);
  }

  console.log('\n===== Diagnóstico: o espalhamento do ensemble carrega informação extra? =====');
  for (const h of [1, 3, 5]) {
    const s = res.lstm[h - 1].filter((x) => x.spread !== undefined);
    const sp = s.map((x) => x.spread as number);
    const ae = s.map((x) => Math.abs(x.e));
    const mu = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    const [ms, ma] = [mu(sp), mu(ae)];
    const cov = mu(sp.map((v, i) => (v - ms) * (ae[i] - ma)));
    const sd = (a: number[], m: number) => Math.sqrt(mu(a.map((v) => (v - m) ** 2)));
    console.log(`  +${h}d: corr(spread, |erro|) = ${(cov / (sd(sp, ms) * sd(ae, ma))).toFixed(2)}  | spread médio ${ms.toFixed(3)} m vs |erro| médio ${ma.toFixed(3)} m`);
  }

  console.log('\n===== TABELA PUBLICADA (reajustada em todo o período 2017–2026) =====');
  const all = () => true;
  const out = {
    meta: {
      gerado_em: new Date().toISOString().slice(0, 10),
      fonte: 'scripts/calibrate_bands.ts (npm run calibrate:bands)',
      periodo: `${series[0].date} → ${series[series.length - 1].date}`,
      chuva_faixas_mm: RAIN_EDGES,
      nota: 'Quantis do resíduo (previsto − observado) em metros, por horizonte e faixa de chuva de 3 dias. Backtest com chuva observada (ERA5); em operação soma-se o erro da previsão meteorológica.',
      parametros_modelo_conceitual: MODEL_PARAMS,
    },
    conceptual: buildTable(res.conceptual, all),
    lstm: buildTable(res.lstm, all),
  };
  for (const model of ['conceptual', 'lstm'] as const) {
    const cov = coverage(res[model], out[model], all);
    console.log(`\n${model} (em amostra):`);
    console.log('  horiz | cobertura | largura média |    n');
    for (const r of cov) console.log(`   +${r.h}d  |     ${r.cov.toFixed(1)}% |       ${r.width.toFixed(2)} m | ${String(r.n).padStart(4)}`);
    console.log(`  amostras por faixa de chuva (+3d): ${out[model].n[2].join(' / ')}`);
  }
  const dest = path.join(__dirname, '..', 'src', 'data', 'band-calibration.json');
  fs.writeFileSync(dest, JSON.stringify(out));
  console.log(`\ntabela escrita em ${dest}`);
}

main();
