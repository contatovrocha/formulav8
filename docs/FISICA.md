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

## Pneus (`src/simulation/tyres.ts`)

O carro do jogador roda com quatro pneus simulados (`TyreSet`), passados ao `FormulaVehicle`. Sem eles
(rivais e testes antigos) vale o modelo simples acima.

- **Carga vertical por roda**: `Fz = m·g·cosθ·(1 + compressão) + downforce`, dividida por peso (45% na
  frente) e aerodinâmica (45% na frente), mais transferência longitudinal `m·ax·h/L` (h = 0,30 m) e
  lateral `m·ay·h/bitola`. Compressão = curvatura vertical·v²/g (vale +, crista −). A gravidade é
  ajustável nos Ajustes (Terra 9,81; Marte 3,71; Lua 1,62; Júpiter 24,79 m/s²). Os rivais seguem a IA.
- **Força do pneu**: Magic Formula `F = μ·Fz·sin(C·atan(B·s − E·(B·s − atan(B·s))))`, pico ~6° de deriva
  e ~12% de slip ratio, elipse de atrito (a curva rouba parte da frenagem/tração), sensibilidade à carga
  `μ ∝ (Fz/4 kN)^−0,12` normalizada para o μ do carro.
- **Travar e patinar**: o pedal e o acelerador vão até o que um pneu bom aguenta; pneu frio, gasto, com
  bolha, molhado com slick ou balanço de freio errado passa do limite (+10%) e trava (ω = 0, força 78%,
  ponto chato) ou patina (ω > v/R). Pressão do freio sobe em ~60 ms; diferencial autoblocante.
- **Estado de cada pneu**: temperatura (trabalho de atrito e histerese, esfria com o vento), desgaste
  (∝ uso²·v e borracha arrastada; leve até 70%, depois "penhasco"), graining (frio arrastando, limpa
  na janela), bolhas (acima da janela, permanente).
- **Compostos** (`COMPOUNDS`): macio, médio, duro, intermediário e chuva com aderência, janela de
  temperatura, desgaste e comportamento na chuva próprios.

Visual: `tools/blender/tyre.py` (malha) e `tyre_textures.py` (flanco VR GRIP por composto, banda com
sulcos) → `src/game/tyreVisual.ts` gira a uv pela rotação física, achata embaixo pela carga e mostra
desgaste/graining/bolhas; `skidMarks.ts` deixa as marcas de travada e patinada.
