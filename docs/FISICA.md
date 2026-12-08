# Hipóteses da física atual (`src/simulation/FormulaVehicle.ts`)

Modelo **simplificado e calibrado a olho**, não validado com dados reais. Serve para dirigibilidade de jogo.

| Parâmetro | Valor | Observação |
|---|---|---|
| Massa | 800 kg | Ordem de grandeza de monoposto moderno com piloto |
| Potência | 650 kW | Limita aceleração por P/v |
| Entre-eixos | 3,6 m | Modelo de bicicleta |
| µ do pneu | 1,35 | Constante; sem temperatura/desgaste |
| Downforce | +0,0042·v² m/s² de aderência | Cerca de 5 g de capacidade em alta |
| Arrasto | 0,00085·v² m/s² | Velocidade máxima ~330 km/h |
| Rolagem | 0,2 m/s² | |
| Câmbio | 8 marchas por faixa de velocidade | Só para RPM/HUD e som |

## O que falta para um modelo "sério" (Marco 1)
Física por roda, transferência de carga, pneu com slip ratio/slip angle e envelope combinado, temperatura e desgaste,
freio com temperatura, diferencial, vácuo, dano. Cada um com teste de cenário (aceleração, frenagem, curva constante,
slalom).

## Testes atuais (`npm test`)
Velocidade máxima entre 300 e 360 km/h; 0–100 km/h entre 2 e 4 s; frenagem 300→100 km/h abaixo de 130 m;
D vira à direita; grama tem menos aderência; simulação determinística.
