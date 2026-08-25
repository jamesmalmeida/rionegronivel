import re

file_path = "/Users/ramirobs/Documents/antigravity/Hidro/hidro-simulator/DOCUMENTACAO_TECNICA.md"
with open(file_path, "r", encoding="utf-8") as f:
    text = f.read()

# Substituir Secao 5.3
old_53 = """### 5.3 Kernel de Propagação Hidrológica (Hidrograma Unitário de 7 Dias)

Conforme demonstrado por John (2021, pág. 106), as cheias na bacia do Rio Negro apresentam uma fase de ascensão longa (média de **7 a 15 dias**), resultante do relevo de baixa declividade e do extenso percurso fluvial.

O modelo distribui o impacto de cada chuva ao longo de 7 dias através do kernel de pesos $W$:

| Defasagem Temporal | Peso ($W_w$) | Fase Hidrológica |
|---|---|---|
| **Dia 0** (mesmo dia) | 5% | Escoamento superficial direto imediato |
| **Dia +1** (dia seguinte) | 15% | Chegada dos tributários próximos |
| **Dia +2** | 25% | **Pico do hidrograma** principal na régua de Mafra/Rio Negro |
| **Dia +3** | 25% | Sustentação do pico da bacia intermediária |
| **Dia +4** | 15% | Contribuição das cabeceiras mais distantes |
| **Dia +5** | 10% | Cauda do hidrograma (escoamento subsuperficial) |
| **Dia +6** | 5% | Fluxo de base tardio |

$$h_{\\text{contribuição, chuva}}(t) = \sum_{w=0}^{6} P_{e}(t-w) \\times W_w \\times C_v$$"""

new_53 = """### 5.3 Kernel de Propagação Hidrológica (Routing na Bacia)

O modelo distribui o impacto de cada chuva ao longo de 5 dias através do kernel de pesos $W$. A resposta para eventos intensos ocorre muito mais rápido do que estimativas lineares longas, convertendo chuva $P_e$ em Vazão ($m^3/s$) através de uma Constante de Escala da Bacia ($C_{bacia} = 4{,}5$):

| Defasagem Temporal | Peso ($W_w$) | Dinâmica |
|---|---|---|
| **Dia 0** (mesmo dia) | 40% | Resposta rápida do escoamento direto urbano e sub-bacias próximas |
| **Dia +1** (dia seguinte) | 30% | Pico do aporte dos grandes tributários vizinhos |
| **Dia +2** | 15% | Chegada do pulso da bacia intermediária |
| **Dia +3** | 10% | Aporte tardio das cabeceiras distantes |
| **Dia +4** | 5% | Encerramento do pulso hidrológico direto |

$$Q_{\\text{inflow}}(t) = \sum_{w=0}^{4} P_{e}(t-w) \\times W_w \\times C_{bacia}$$"""

text = text.replace(old_53, new_53)

old_57 = """### 5.7 Recessão Natural do Nível

A drenagem da bacia é lenta (levando de 21 a 52 dias para retornar aos níveis basais, cerca de 4,4x mais lenta que a subida). A curva de recessão diária opera sobre o excesso acima do nível médio de estiagem ($h_{\\text{base}} = 1{,}63\\text{ m}$):

$$\\text{Excesso} = \max(0;\\; h_{i-1} - 1{,}63)$$

$$R_{\\text{diária}} = \min\\left(0{,}50;\\; \\text{Excesso} \\times 0{,}035 + 0{,}02\\right)$$

### 5.8 Inércia da Tendência Recente

No primeiro dia de projeção ($D+1$), a taxa horária recente de variação local ($\\dot{h}_{\\text{recente}}$ em m/h) é incorporada como fator de inércia, limitada entre $-0{,}15\\text{ m}$ e $+0{,}25\\text{ m}$:

$$I = \max(-0{,}15;\\; \min(0{,}25;\\; \\dot{h}_{\\text{recente}} \\times 12))$$

### 5.9 Equação de Atualização do Nível

Para cada dia projetado $i \in [1, n-1]$ (onde o Dia 0 é o nível medido atual):

$$h_i = \max\\left(1{,}63;\\; h_{i-1} - R_i + h_{\\text{contribuição}}(i) + I_i\\right)$$

Onde $I_i$ só atua em $i = 1$ e $h_{\\text{contribuição}}(i)$ soma a chuva local prevista, a chuva residual de 24h e o trânsito da onda de montante de Piên."""

new_57 = """### 5.7 Conversão Vazão-Cota (Curva-Chave Exponencial) e Recessão

Com base nos dados de John (2021, pág. 106), a relação teórica de Vazão vs. Cota para a calha do Rio Negro em Mafra não é linear (o espalhamento na planície de inundação exige muito mais vazão para subir 1 metro de rio).

O algoritmo calcula a Cota a partir da Vazão (Curva de Rating):
$$Q = 23 \\times H^{1{,}38}$$
$$H = \\left(\\frac{Q}{23}\\right)^{\\frac{1}{1{,}38}}$$

A cada novo dia, a física de esvaziamento do rio perde água logaritmicamente por uma **constante de decaimento de 10%** ($K = 0{,}90$), somando-se à nova água da chuva que entra:

$$Q_i = Q_{i-1} \\times 0{,}90 + Q_{\\text{inflow}}(i)$$

### 5.8 Suavização da Inércia Recente

Para evitar "saltos" da régua devido a micro-flutuações (e evitar falsos alertas), os dias iniciais da projeção fundem a equação física teórica com a tendência inercial real captada pelos sensores ($\dot{h}$ em m/dia), usando um decaimento rápido de inércia ($0{,}40^i$):

$$H_{\\text{linear}}(i) = H_{\\text{atual}} + (\\dot{h} \\times i)$$
$$H_{\\text{final}}(i) = (H_{\\text{linear}} \\times 0{,}40^i) + (H_{\\text{fisico}} \\times (1 - 0{,}40^i))$$"""

text = text.replace(old_57, new_57)

with open(file_path, "w", encoding="utf-8") as f:
    f.write(text)

print("Doc updated!")
