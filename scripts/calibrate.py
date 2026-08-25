import math

# 2014 data
data_2014 = [
  {"day": 1, "rain": 16.2, "flow": 64},
  {"day": 2, "rain": 0.0, "flow": 71},
  {"day": 3, "rain": 0.0, "flow": 65},
  {"day": 4, "rain": 0.0, "flow": 58},
  {"day": 5, "rain": 0.0, "flow": 53},
  {"day": 6, "rain": 44.1, "flow": 69},
  {"day": 7, "rain": 16.0, "flow": 157},
  {"day": 8, "rain": 224.8, "flow": 469},
  {"day": 9, "rain": 30.5, "flow": 678},
  {"day": 10, "rain": 10.3, "flow": 788},
  {"day": 11, "rain": 0.0, "flow": 827},
  {"day": 12, "rain": 0.0, "flow": 827},
  {"day": 13, "rain": 0.0, "flow": 758},
  {"day": 14, "rain": 0.0, "flow": 695},
  {"day": 15, "rain": 1.2, "flow": 633},
  {"day": 16, "rain": 0.0, "flow": 563},
  {"day": 17, "rain": 0.0, "flow": 485},
  {"day": 18, "rain": 12.7, "flow": 402},
  {"day": 19, "rain": 7.2, "flow": 332},
  {"day": 20, "rain": 0.3, "flow": 289},
  {"day": 21, "rain": 0.0, "flow": 238},
  {"day": 22, "rain": 0.0, "flow": 194},
  {"day": 23, "rain": 0.0, "flow": 158},
  {"day": 24, "rain": 0.0, "flow": 142},
]

def simulate(weights, coef, k):
    flow = 64
    buffer = [0]*7
    history = []
    
    for i, d in enumerate(data_2014):
        rain = d['rain']
        rain5 = sum(x['rain'] for x in data_2014[max(0, i-5):i+1])
        
        CN = 72
        if rain5 > 50: CN = 90
        elif rain5 < 20: CN = 60
        
        S = (25400 / CN) - 254
        Ia = 0.2 * S
        Pe = (rain - Ia)**2 / (rain + 0.8 * S) if rain > Ia else 0
        
        for w in range(len(weights)):
            if w < len(buffer):
                buffer[w] += Pe * weights[w] * coef
                
        inflow = buffer.pop(0)
        buffer.append(0)
        
        flow = flow * k + inflow
        history.append(flow)
        
    return history

def error(w, c, k):
    sim = simulate(w, c, k)
    err = sum(abs(sim[i] - data_2014[i]['flow']) for i in range(len(sim)))
    return err

best = None
best_err = float('inf')

weights_opts = [
    [0.4, 0.3, 0.15, 0.1, 0.05, 0, 0],
    [0.2, 0.4, 0.2, 0.1, 0.1, 0, 0],
    [0.1, 0.3, 0.4, 0.1, 0.1, 0, 0],
    [0.5, 0.2, 0.1, 0.1, 0.05, 0.05, 0],
    [0.3, 0.4, 0.2, 0.1, 0, 0, 0]
]

for w in weights_opts:
    for c in [1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0]:
        for k in [0.75, 0.8, 0.85, 0.9, 0.95]:
            e = error(w, c, k)
            if e < best_err:
                best_err = e
                best = (w, c, k)

print("Best fit:", best)
print("Best err:", best_err)
sim = simulate(*best)
for i in range(len(sim)):
    print(f"Day {i+1}: Real Flow {data_2014[i]['flow']} | Sim Flow {sim[i]:.1f}")
