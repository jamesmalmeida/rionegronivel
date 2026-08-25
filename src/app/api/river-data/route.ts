import { NextResponse } from 'next/server';
import { fetchTelemetricData, fetchHistoricalData } from '@/lib/ana-api';
import { cleanRiverData, calculateTrend, getLatestReading } from '@/lib/data-processing';
import { PRIMARY_STATION, type RiverDataPoint } from '@/lib/constants';

export const dynamic = 'force-dynamic';

/**
 * NUNCA fabricar dados. Se a telemetria da ANA estiver indisponível, o app
 * devolve o último dado em cache (rotulado com a idade) ou declara a
 * indisponibilidade — jamais um nível inventado apresentado como medição.
 *
 * Antes deste arquivo existia generateMockRiverData(), que gerava uma senoide
 * entre 4,0 m e 7,5 m em torno de 4,85 m. Numa falha da ANA o painel exibia
 * esse valor como "Nível do Rio em Tempo Real" — inclusive acima da cota de
 * emergência (7,00 m), com chuva fictícia.
 */

interface CachedRiverEntry {
  data: RiverDataPoint[];
  latest: RiverDataPoint | null;
  trend: { rate: number; direction: 'rising' | 'stable' | 'falling' };
  timestamp: number;
}

const riverCache = new Map<number, CachedRiverEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos de cache no servidor

/**
 * Formata data no padrão brasileiro DD/MM/YYYY esperado pela ANA.
 */
function formatAnaDate(date: Date): string {
  const day = date.getDate().toString().padStart(2, '0');
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

export async function GET(request: Request) {
  // Fora do try: o catch precisa de `days` para servir o cache correspondente.
  const { searchParams } = new URL(request.url);
  const daysParam = searchParams.get('days');
  const parsedDays = parseInt(daysParam || '7', 10);
  const days = isNaN(parsedDays) || parsedDays <= 0 ? 7 : Math.min(parsedDays, 365);
  const forceRefresh = searchParams.get('refresh') === 'true';

  try {
    const now = Date.now();
    const cached = riverCache.get(days);
    if (!forceRefresh && cached && now - cached.timestamp < CACHE_TTL_MS) {
      return NextResponse.json(
        {
          data: cached.data,
          latest: cached.latest,
          trend: cached.trend,
          dataStatus: 'live' as const,
        },
        {
          headers: {
            'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300',
          },
        }
      );
    }

    const endDate = new Date();
    const startDate = new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000);

    const startStr = formatAnaDate(startDate);
    const endStr = formatAnaDate(endDate);

    let rawData: RiverDataPoint[] = [];

    try {
      // Tenta sempre a telemétrica primeiro (funciona bem para dados recentes)
      rawData = await fetchTelemetricData(PRIMARY_STATION.code, startStr, endStr);

      // Se telemétrica retornou pouco ou nada para períodos longos, tenta a série histórica
      if (rawData.length < 5 && days > 14) {
        const historicalData = await fetchHistoricalData(PRIMARY_STATION.code, '1', startStr, endStr);
        if (historicalData.length > rawData.length) {
          rawData = historicalData;
        }
      }
    } catch (fetchErr) {
      console.warn('[API river-data] Falha na consulta à ANA:', fetchErr);
      // Tenta o outro endpoint como fallback
      try {
        if (rawData.length === 0) {
          rawData = days <= 14
            ? await fetchHistoricalData(PRIMARY_STATION.code, '1', startStr, endStr)
            : await fetchTelemetricData(PRIMARY_STATION.code, startStr, endStr);
        }
      } catch {
        rawData = [];
      }
    }

    const cleanData = cleanRiverData(rawData);

    const latest = getLatestReading(cleanData) || cleanData[cleanData.length - 1];
    const trendResult = calculateTrend(cleanData);

    const responsePayload = {
      data: cleanData,
      latest,
      dataStatus: 'live' as const,
      trend: {
        rate: trendResult.rateOfChange,
        direction: trendResult.direction,
      },
    };

    if (cleanData.length > 0) {
      riverCache.set(days, {
        ...responsePayload,
        timestamp: Date.now(),
      });
    }

    if (cleanData.length === 0) {
      return staleOrUnavailable(days, 'A telemetria da ANA não retornou leituras para o período.');
    }

    return NextResponse.json(responsePayload, {
      headers: {
        'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300',
      },
    });
  } catch (error) {
    console.error('[API river-data] Erro na consulta à ANA:', error);
    return staleOrUnavailable(days, 'Falha ao consultar a telemetria da ANA.');
  }
}

/**
 * Resposta quando não há leitura nova: devolve o cache em memória rotulado com
 * a idade, ou declara indisponibilidade com HTTP 503. Nunca inventa números.
 */
function staleOrUnavailable(days: number, reason: string) {
  const cached = riverCache.get(days);
  if (cached && cached.data.length > 0) {
    const ageMinutes = Math.round((Date.now() - cached.timestamp) / 60000);
    return NextResponse.json({
      data: cached.data,
      latest: cached.latest,
      trend: cached.trend,
      dataStatus: 'cached' as const,
      dataAgeMinutes: ageMinutes,
      notice: `${reason} Exibindo a última leitura recebida, de ${ageMinutes} min atrás.`,
    }, { headers: { 'Cache-Control': 'no-store' } });
  }

  return NextResponse.json({
    data: [],
    latest: null,
    trend: { rate: 0, direction: 'stable' as const },
    dataStatus: 'unavailable' as const,
    notice: `${reason} Nenhum dado recente disponível — consulte a Defesa Civil ou o SNIRH.`,
  }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}
