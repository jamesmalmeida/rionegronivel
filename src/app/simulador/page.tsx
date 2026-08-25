"use client";

import React, { useState, useEffect, useRef } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Bar, ComposedChart } from 'recharts';
import { Play, RotateCcw, Pause } from 'lucide-react';
import { lstmPredictLevels, type LstmDayInput } from '@/lib/lstm-forecast';

const FLOOD_2014_DATA = [
  { day: 1, date: "01/jun", rain: 16.2, actualCota: 1.45, actualFlow: 64 },
  { day: 2, date: "02/jun", rain: 0.0, actualCota: 1.60, actualFlow: 71 },
  { day: 3, date: "03/jun", rain: 0.0, actualCota: 1.47, actualFlow: 65 },
  { day: 4, date: "04/jun", rain: 0.0, actualCota: 1.33, actualFlow: 58 },
  { day: 5, date: "05/jun", rain: 0.0, actualCota: 1.23, actualFlow: 53 },
  { day: 6, date: "06/jun", rain: 44.1, actualCota: 1.57, actualFlow: 69 },
  { day: 7, date: "07/jun", rain: 16.0, actualCota: 3.29, actualFlow: 157 },
  { day: 8, date: "08/jun", rain: 224.8, actualCota: 8.69, actualFlow: 469 },
  { day: 9, date: "09/jun", rain: 30.5, actualCota: 11.65, actualFlow: 678 },
  { day: 10, date: "10/jun", rain: 10.3, actualCota: 13.08, actualFlow: 788 },
  { day: 11, date: "11/jun", rain: 0.0, actualCota: 13.53, actualFlow: 827 },
  { day: 12, date: "12/jun", rain: 0.0, actualCota: 13.53, actualFlow: 827 },
  { day: 13, date: "13/jun", rain: 0.0, actualCota: 13.60, actualFlow: 758 },
  { day: 14, date: "14/jun", rain: 0.0, actualCota: 11.79, actualFlow: 695 },
  { day: 15, date: "15/jun", rain: 1.2, actualCota: 11.05, actualFlow: 633 },
  { day: 16, date: "16/jun", rain: 0.0, actualCota: 10.08, actualFlow: 563 },
  { day: 17, date: "17/jun", rain: 0.0, actualCota: 8.95, actualFlow: 485 },
  { day: 18, date: "18/jun", rain: 12.7, actualCota: 7.66, actualFlow: 402 },
  { day: 19, date: "19/jun", rain: 7.2, actualCota: 6.53, actualFlow: 332 },
  { day: 20, date: "20/jun", rain: 0.3, actualCota: 5.79, actualFlow: 289 },
  { day: 21, date: "21/jun", rain: 0.0, actualCota: 4.88, actualFlow: 238 },
  { day: 22, date: "22/jun", rain: 0.0, actualCota: 4.03, actualFlow: 194 },
  { day: 23, date: "23/jun", rain: 0.0, actualCota: 3.31, actualFlow: 158 },
  { day: 24, date: "24/jun", rain: 0.0, actualCota: 2.98, actualFlow: 142 },
];

const FLOOD_1992_DATA = [
  { day: 1, date: "18/mai", rain: 12.7, actualCota: 1.65, actualFlow: 65.27 },
  { day: 2, date: "19/mai", rain: 0.1, actualCota: 3.30, actualFlow: 144.54 },
  { day: 3, date: "20/mai", rain: 0.1, actualCota: 3.10, actualFlow: 133.87 },
  { day: 4, date: "21/mai", rain: 0, actualCota: 2.33, actualFlow: 96.58 },
  { day: 5, date: "22/mai", rain: 0.1, actualCota: 2.05, actualFlow: 82.96 },
  { day: 6, date: "23/mai", rain: 43.1, actualCota: 2.58, actualFlow: 108.12 },
  { day: 7, date: "24/mai", rain: 0, actualCota: 3.40, actualFlow: 149.15 },
  { day: 8, date: "25/mai", rain: 0, actualCota: 3.13, actualFlow: 135.89 },
  { day: 9, date: "26/mai", rain: 0.2, actualCota: 2.52, actualFlow: 105.21 },
  { day: 10, date: "27/mai", rain: 51.2, actualCota: 2.83, actualFlow: 120.38 },
  { day: 11, date: "28/mai", rain: 73.9, actualCota: 4.66, actualFlow: 201.15 },
  { day: 12, date: "29/mai", rain: 194.3, actualCota: 9.08, actualFlow: 436.23 },
  { day: 13, date: "30/mai", rain: 44.3, actualCota: 12.03, actualFlow: 674.35 },
  { day: 14, date: "31/mai", rain: 68.5, actualCota: 13.68, actualFlow: 842.92 },
  { day: 15, date: "01/jun", rain: 0.2, actualCota: 14.33, actualFlow: 916.99 },
  { day: 16, date: "02/jun", rain: 1, actualCota: 14.39, actualFlow: 925.24 },
  { day: 17, date: "03/jun", rain: 0.1, actualCota: 14.02, actualFlow: 881.10 },
  { day: 18, date: "04/jun", rain: 0.1, actualCota: 13.39, actualFlow: 811.31 },
  { day: 19, date: "05/jun", rain: 0.2, actualCota: 12.65, actualFlow: 734.53 },
  { day: 20, date: "06/jun", rain: 0, actualCota: 11.58, actualFlow: 658.50 },
  { day: 21, date: "07/jun", rain: 0.3, actualCota: 11.01, actualFlow: 584.06 },
  { day: 22, date: "08/jun", rain: 0.1, actualCota: 10.04, actualFlow: 505.11 },
  { day: 23, date: "09/jun", rain: 2.4, actualCota: 8.92, actualFlow: 425.33 },
  { day: 24, date: "10/jun", rain: 13.8, actualCota: 7.67, actualFlow: 346.84 },
  { day: 25, date: "11/jun", rain: 0.1, actualCota: 6.45, actualFlow: 280.88 },
  { day: 26, date: "12/jun", rain: 0.1, actualCota: 5.30, actualFlow: 227.47 },
  { day: 27, date: "13/jun", rain: 0.2, actualCota: 4.35, actualFlow: 188.85 },
];

export default function SimulatorPage() {
  const [activeEvent, setActiveEvent] = useState<'2014' | '1992'>('2014');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentDay, setCurrentDay] = useState(0);
  const [data, setData] = useState<any[]>([]);

  const activeDataset = activeEvent === '2014' ? FLOOD_2014_DATA : FLOOD_1992_DATA;

  // Algoritmo Antigo (Linear)
  const oldState = useRef({ level: 1.45, rainBuffer: new Array(7).fill(0) });
  // Algoritmo Novo (Curva Exponencial + Routing Físico + CN Dinâmico)
  const newState = useRef({ flow: 64, rainBuffer: new Array(7).fill(0) });
  // Modelo LSTM
  const lstmPast = useRef<LstmDayInput[]>([]);

  const calculateOldAlgorithm = (rain: number, dayIdx: number) => {
    const CN = 72;
    const S = (25400 / CN) - 254;
    const Ia = 0.2 * S;
    const Pe = rain > Ia ? Math.pow(rain - Ia, 2) / (rain + 0.8 * S) : 0;

    const weights = [0.05, 0.15, 0.25, 0.25, 0.15, 0.10, 0.05];
    for (let w = 0; w < weights.length; w++) {
      if (dayIdx + w < 30) {
        oldState.current.rainBuffer[w] = (oldState.current.rainBuffer[w] || 0) + (Pe * weights[w] * 0.13);
      }
    }

    const inflow = oldState.current.rainBuffer.shift() || 0;
    oldState.current.rainBuffer.push(0);

    const excess = Math.max(0, oldState.current.level - 1.63);
    const recession = excess > 0 ? Math.min(0.50, excess * 0.035 + 0.02) : 0;
    
    oldState.current.level = Math.max(1.63, oldState.current.level - recession + inflow);
    return Number(oldState.current.level.toFixed(2));
  };

  const calculateNewAlgorithm = (rain: number, rainLast5Days: number, dayIdx: number) => {
    let CN = 72;
    if (rainLast5Days > 50) CN = 90;
    else if (rainLast5Days < 20) CN = 60;

    const S = (25400 / CN) - 254;
    const Ia = 0.2 * S;
    const Pe = rain > Ia ? Math.pow(rain - Ia, 2) / (rain + 0.8 * S) : 0;

    const weights = [0.40, 0.30, 0.15, 0.10, 0.05, 0.0, 0.0];
    const basinAreaCoef = 4.5;
    
    for (let w = 0; w < weights.length; w++) {
      if (dayIdx + w < 30) {
        newState.current.rainBuffer[w] = (newState.current.rainBuffer[w] || 0) + (Pe * weights[w] * basinAreaCoef);
      }
    }

    const inflowFlow = newState.current.rainBuffer.shift() || 0;
    newState.current.rainBuffer.push(0);

    newState.current.flow = (newState.current.flow * 0.90) + inflowFlow;

    const newLevel = Math.pow(Math.max(10, newState.current.flow) / 23.0, 0.724);
    return Number(newLevel.toFixed(2));
  };

  const calculateLstmAlgorithm = (dayData: any, currentDay: number, eventChoice: string) => {
    if (currentDay === 0) return lstmPast.current[0].level;
    
    const year = eventChoice === '2014' ? '2014' : '1992';
    const monthMap: any = { 'mai': '05', 'jun': '06' };
    const [d, m] = dayData.date.split('/');
    const dateStr = `${year}-${monthMap[m]}-${d}`;

    const future = [];
    for (let i = 0; i < 7; i++) {
        future.push({ date: dateStr, rain: i === 0 ? dayData.rain : 0, temp: 15, et0: 2.5 });
    }
    const predictions = lstmPredictLevels(lstmPast.current, future);
    const predictedLevel = Number(predictions[0].toFixed(2));

    lstmPast.current.push({
      date: dateStr,
      rain: dayData.rain,
      temp: 15,
      et0: 2.5,
      level: predictedLevel
    });

    return predictedLevel;
  };

  const step = () => {
    if (currentDay >= activeDataset.length) {
      setIsPlaying(false);
      return;
    }

    const dayData = activeDataset[currentDay];
    
    let rain5 = 0;
    for(let i=Math.max(0, currentDay-5); i<=currentDay; i++) {
        rain5 += activeDataset[i].rain;
    }

    const oldLevel = calculateOldAlgorithm(dayData.rain, currentDay);
    const newLevel = calculateNewAlgorithm(dayData.rain, rain5, currentDay);
    const lstmLevel = calculateLstmAlgorithm(dayData, currentDay, activeEvent);

    setData(prev => [...prev, {
      ...dayData,
      oldAlg: oldLevel,
      newAlg: newLevel,
      lstmAlg: lstmLevel,
    }]);

    setCurrentDay(prev => prev + 1);
  };

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (isPlaying) {
      timer = setTimeout(step, 800);
    }
    return () => clearTimeout(timer);
  }, [isPlaying, currentDay]);

  const reset = (eventChoice = activeEvent) => {
    setIsPlaying(false);
    setActiveEvent(eventChoice);
    setCurrentDay(0);
    setData([]);
    
    const activeData = eventChoice === '2014' ? FLOOD_2014_DATA : FLOOD_1992_DATA;
    const initialCota = eventChoice === '2014' ? 1.45 : 1.65;
    const initialFlow = eventChoice === '2014' ? 64 : 65.27;

    oldState.current = { level: initialCota, rainBuffer: new Array(7).fill(0) };
    newState.current = { flow: initialFlow, rainBuffer: new Array(7).fill(0) };
    
    const year = eventChoice === '2014' ? '2014' : '1992';
    const monthMap: any = { 'mai': '05', 'jun': '06' };
    const [d, m] = activeData[0].date.split('/');
    lstmPast.current = [{
      date: `${year}-${monthMap[m]}-${d}`,
      rain: activeData[0].rain,
      temp: 15,
      et0: 2.5,
      level: initialCota
    }];
  };

  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <div className="max-w-6xl mx-auto bg-white rounded-xl shadow-lg p-6">
        <div className="flex justify-between items-center mb-6 border-b pb-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">Simulador Hidrológico Físico</h1>
            <p className="text-gray-500">
              Reconstrução das Grandes Enchentes (Rio Negro/Mafra)
            </p>
          </div>
          <div className="flex space-x-3 items-center">
            <select 
              value={activeEvent}
              onChange={(e) => reset(e.target.value as any)}
              className="bg-gray-100 border border-gray-300 text-gray-700 py-2 px-4 rounded-lg outline-none font-medium focus:ring-2 focus:ring-blue-500"
            >
              <option value="2014">Enchente de Junho de 2014</option>
              <option value="1992">Enchente de Junho de 1992</option>
            </select>
            
            <button 
              onClick={() => setIsPlaying(!isPlaying)}
              className={`flex items-center px-4 py-2 rounded-lg font-medium text-white transition-colors ${isPlaying ? 'bg-amber-500 hover:bg-amber-600' : 'bg-blue-600 hover:bg-blue-700'}`}
            >
              {isPlaying ? <><Pause className="w-5 h-5 mr-2"/> Pausar</> : <><Play className="w-5 h-5 mr-2"/> Simular</>}
            </button>
            <button 
              onClick={() => reset(activeEvent)}
              className="flex items-center px-4 py-2 bg-gray-200 text-gray-700 rounded-lg font-medium hover:bg-gray-300 transition-colors"
            >
              <RotateCcw className="w-5 h-5 mr-2"/> Reiniciar
            </button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-6 mb-6">
          <div className="bg-blue-50 p-4 rounded-lg border border-blue-100">
            <div className="text-blue-600 text-sm font-semibold mb-1">Dia Atual</div>
            <div className="text-2xl font-bold">{data.length > 0 ? data[data.length-1].date : '--/--'}</div>
            <div className="text-sm text-gray-500">Chuva: {data.length > 0 ? data[data.length-1].rain : 0} mm</div>
          </div>
          <div className="bg-red-50 p-4 rounded-lg border border-red-100">
            <div className="text-red-600 text-sm font-semibold mb-1">Algoritmo Antigo</div>
            <div className="text-2xl font-bold">{data.length > 0 ? data[data.length-1].oldAlg : '--'} m</div>
            <div className="text-sm text-gray-500">Coeficiente fixo de 0.13</div>
          </div>
          <div className="bg-emerald-50 p-4 rounded-lg border border-emerald-100">
            <div className="text-emerald-600 text-sm font-semibold mb-1">Algoritmo Físico</div>
            <div className="text-2xl font-bold">{data.length > 0 ? data[data.length-1].newAlg : '--'} m</div>
            <div className="text-sm text-gray-500">Curva Exponencial</div>
          </div>
          <div className="bg-purple-50 p-4 rounded-lg border border-purple-100">
            <div className="text-purple-600 text-sm font-semibold mb-1">IA LSTM (Ensemble)</div>
            <div className="text-2xl font-bold">{data.length > 0 ? data[data.length-1].lstmAlg : '--'} m</div>
            <div className="text-sm text-gray-500">Rede Neural Recorrente</div>
          </div>
        </div>

        <div className="h-[500px] w-full mt-8">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="date" />
              <YAxis yAxisId="left" domain={[0, 15]} tickCount={8} label={{ value: 'Nível do Rio (m)', angle: -90, position: 'insideLeft' }} />
              <YAxis yAxisId="right" orientation="right" domain={[0, 250]} reversed opacity={0.3} />
              
              <Tooltip 
                contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                formatter={(value: any, name: any) => {
                  if (name === "rain") return [`${value} mm`, "Chuva Diária"];
                  if (name === "actualCota") return [`${value} m`, "Cota REAL Registrada"];
                  if (name === "oldAlg") return [`${value} m`, "Algoritmo Antigo (Linear)"];
                  if (name === "newAlg") return [`${value} m`, "Algoritmo Físico"];
                  if (name === "lstmAlg") return [`${value} m`, "IA LSTM (Ensemble)"];
                  return [value, name];
                }}
              />
              <Legend />
              
              <Bar yAxisId="right" dataKey="rain" name="Chuva (mm)" fill="#93c5fd" opacity={0.5} barSize={20} />
              
              <Line yAxisId="left" type="monotone" dataKey="actualCota" name="Cota REAL (ANA)" stroke="#1f2937" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
              <Line yAxisId="left" type="monotone" dataKey="oldAlg" name="Algoritmo Antigo" stroke="#ef4444" strokeWidth={2} strokeDasharray="5 5" dot={false} />
              <Line yAxisId="left" type="monotone" dataKey="newAlg" name="Algoritmo Físico" stroke="#10b981" strokeWidth={3} dot={false} />
              <Line yAxisId="left" type="monotone" dataKey="lstmAlg" name="IA LSTM" stroke="#a855f7" strokeWidth={3} dot={false} />
              
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        
        <div className="mt-6 bg-yellow-50 p-4 rounded-lg border border-yellow-200">
            <h3 className="font-semibold text-yellow-800 mb-2">Por que o modelo antigo falha?</h3>
            <p className="text-sm text-yellow-700">Com temporais contínuos o solo satura completamente. No modelo antigo, com curva linear e abstração estática, ele prevê apenas uma subidinha contínua. Já no modelo real e no novo algoritmo, o solo satura e a água escoa toda para o rio em formato exponencial, causando o aumento na cota em poucos dias.</p>
        </div>
      </div>
    </div>
  );
}
