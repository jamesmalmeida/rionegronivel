// ============================================================
// RioMafra Alerta — Descrição qualitativa da tendência projetada
// ============================================================
//
// Compartilhado pelo motor conceitual e pelo modo LSTM para que os dois
// descrevam a projeção da mesma forma.
//
// Corrige três defeitos da versão anterior:
//
// 1. "Nível máximo estimado" reportava o LIMITE SUPERIOR da faixa de incerteza
//    (p90 do pior dia), não o pico esperado. Com o rio em 2,17 m e trajetória
//    esperada chegando a 2,53 m, o painel anunciava "pico previsto (4,57 m)".
// 2. A classificação de tendência usava esse mesmo p90: bastava a faixa abrir
//    35 cm acima do nível atual — o que acontece com qualquer chuva prevista —
//    para o app declarar "Tendência de Aumento", mesmo em vazante clara.
// 3. Comparar apenas o último dia com hoje ignora o formato da trajetória: uma
//    série que cai por quatro dias e sobe no quinto era descrita só como "alta".

export interface ProjectedPoint {
  expectedLevel: number;
  maxLevel: number;
  dayOfWeek: string;
  date: string;
}

export interface TrendDescription {
  direction: 'rising' | 'falling' | 'stable';
  label: string;
  summary: string;
  /** Pico da trajetória ESPERADA (m). */
  maxProjectedLevel: number;
  /** Pico do cenário pessimista, topo da faixa de incerteza (m). */
  maxScenarioLevel: number;
  peakDate: string;
  peakDayOfWeek: string;
  /** Diferença entre o pico esperado e o nível atual (m). */
  levelDiffFromNow: number;
}

/** Variação (m) considerada relevante para declarar subida ou vazante. */
const NEAR_TERM_THRESHOLD = 0.15;

export interface TrendOptions {
  /**
   * Quantos pontos à frente definem o "curto prazo". Numa série diária, 2 pontos
   * são ~48 h; numa série horária, 2 pontos são 2 h — por isso cada gráfico
   * informa a própria janela.
   */
  nearTermPoints?: number;
  /** Variação mínima (m) para declarar subida ou vazante nessa janela. */
  threshold?: number;
}
/** Elevação (m) a partir do vale que caracteriza uma segunda onda de subida. */
const SECOND_RISE_THRESHOLD = 0.30;

const fmt = (v: number) => `${v.toFixed(2).replace('.', ',')} m`;

/**
 * Descreve a trajetória projetada em linguagem natural, fiel ao seu formato.
 * `days[0]` é hoje (nível medido); os demais são a projeção.
 */
export function describeProjectedTrend(
  currentLevel: number,
  days: ProjectedPoint[],
  options: TrendOptions = {}
): TrendDescription {
  const future = days.slice(1);
  if (future.length === 0) {
    return {
      direction: 'stable', label: 'Estável',
      summary: 'Sem projeção disponível para os próximos dias.',
      maxProjectedLevel: currentLevel, maxScenarioLevel: currentLevel,
      peakDate: days[0]?.date ?? '', peakDayOfWeek: days[0]?.dayOfWeek ?? '', levelDiffFromNow: 0,
    };
  }

  // Pico e vale da trajetória ESPERADA
  let peakIdx = 0;
  let troughIdx = 0;
  future.forEach((d, i) => {
    if (d.expectedLevel > future[peakIdx].expectedLevel) peakIdx = i;
    if (d.expectedLevel < future[troughIdx].expectedLevel) troughIdx = i;
  });
  const peak = future[peakIdx];
  const trough = future[troughIdx];
  const maxScenarioLevel = future.reduce((m, d) => Math.max(m, d.maxLevel), currentLevel);

  // Direção pelo curto prazo — janela informada por quem chama, porque o
  // significado de "2 pontos à frente" muda entre série diária e horária.
  const threshold = options.threshold ?? NEAR_TERM_THRESHOLD;
  const nearTermIdx = Math.min((options.nearTermPoints ?? 2) - 1, future.length - 1);
  const nearTerm = future[Math.max(0, nearTermIdx)].expectedLevel - currentLevel;

  let direction: 'rising' | 'falling' | 'stable' = 'stable';
  if (nearTerm >= threshold) direction = 'rising';
  else if (nearTerm <= -threshold) direction = 'falling';

  // Existe uma segunda onda de subida depois do vale?
  const laterRise =
    peakIdx > troughIdx && peak.expectedLevel - trough.expectedLevel >= SECOND_RISE_THRESHOLD;

  let label: string;
  let summary: string;

  if (direction === 'rising') {
    label = 'Tendência de Aumento';
    summary = `O rio está subindo, com pico esperado de ${fmt(peak.expectedLevel)} em ${peak.dayOfWeek}.`;
  } else if (direction === 'falling' && laterRise) {
    label = 'Vazante, com nova elevação prevista';
    summary =
      `O rio está baixando até ${trough.dayOfWeek} (${fmt(trough.expectedLevel)}), ` +
      `mas a chuva prevista deve elevá-lo em seguida, com pico esperado de ${fmt(peak.expectedLevel)} em ${peak.dayOfWeek}.`;
  } else if (direction === 'falling') {
    label = 'Tendência de Redução';
    summary = 'O rio apresenta vazante contínua, com escoamento das águas.';
  } else if (laterRise) {
    label = 'Estável, com elevação prevista';
    summary = `O rio deve oscilar próximo do nível atual e subir a partir de ${peak.dayOfWeek}, com pico esperado de ${fmt(peak.expectedLevel)}.`;
  } else {
    label = 'Estável';
    summary = 'O nível do rio deve oscilar próximo da estabilidade nos próximos dias.';
  }

  return {
    direction,
    label,
    summary,
    maxProjectedLevel: Number(peak.expectedLevel.toFixed(2)),
    maxScenarioLevel: Number(maxScenarioLevel.toFixed(2)),
    peakDate: peak.date,
    peakDayOfWeek: peak.dayOfWeek,
    levelDiffFromNow: Number((peak.expectedLevel - currentLevel).toFixed(2)),
  };
}

/** Ponto genérico de série plotada (diário ou horário). */
export interface PlottedPoint {
  expectedLevel?: number;
  maxLevel?: number;
  observedLevel?: number;
  isForecast?: boolean;
  isToday?: boolean;
  dayOfWeek?: string;
  dateFormatted?: string;
}

/**
 * Descreve a tendência da série que um gráfico realmente desenha.
 *
 * Antes, tanto o gráfico de 7 dias quanto o de curto prazo exibiam o resumo de
 * 7 dias vindo de `projection.overallTrend` — de modo que o gráfico horário,
 * em vazante evidente, anunciava "Tendência de Aumento". Cada gráfico passa a
 * descrever a própria série.
 */
export function describePlottedSeries(points: PlottedPoint[], options: TrendOptions = {}): TrendDescription {
  // O mesmo componente de gráfico desenha tanto a série diária (7 dias) quanto a
  // horária (hoje). "Dois pontos à frente" significa 48 h numa e 2 h na outra,
  // então a janela de curto prazo é deduzida do próprio eixo quando não vier
  // explícita: rótulos no formato HH:MM indicam série horária.
  const isHourly = points.some((p) => /^\d{2}:\d{2}$/.test(p.dateFormatted ?? ''));
  const anchorIdx = points.findIndex((p) => p.isToday);
  const anchor = anchorIdx >= 0 ? points[anchorIdx] : undefined;
  const current = anchor?.expectedLevel ?? anchor?.observedLevel ?? 0;

  const future = points
    .slice(anchorIdx >= 0 ? anchorIdx + 1 : 0)
    .filter((p) => p.isForecast && typeof p.expectedLevel === 'number')
    .map((p) => ({
      expectedLevel: p.expectedLevel as number,
      maxLevel: p.maxLevel ?? (p.expectedLevel as number),
      dayOfWeek: p.dayOfWeek || p.dateFormatted || '',
      date: p.dateFormatted || '',
    }));

  const resolved: TrendOptions = isHourly
    ? { nearTermPoints: options.nearTermPoints ?? future.length, threshold: options.threshold ?? 0.05 }
    : options;

  return describeProjectedTrend(
    current,
    [
      { expectedLevel: current, maxLevel: current, dayOfWeek: anchor?.dayOfWeek || 'hoje', date: anchor?.dateFormatted || '' },
      ...future,
    ],
    resolved
  );
}
