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

## Pneus por roda (`src/simulation/tyres.ts`)

O carro do jogador passa um `TyreSet` ao `FormulaVehicle` (modelo bicicleta com Pacejka de
`tyre.ts`). Sem ele (rivais e testes antigos) a capacidade de cada eixo vem só do μ do acerto.

- **Carga vertical por roda**: `Fz = m·g·cosθ·(1 + compressão) + downforce`, dividida por peso e
  balanço aerodinâmico (`params.chassis`), mais transferência longitudinal `m·ax·h/L` e lateral
  `m·ay·h/bitola`. Compressão = curvatura vertical·v²/g (vale +, crista −). A gravidade é ajustável nos
  Ajustes (Terra 9,81; Marte 3,71; Lua 1,62; Júpiter 24,79 m/s²). Os rivais seguem a IA.
- **Capacidade**: `μ·Fz` por roda com sensibilidade à carga `μ ∝ (Fz/4 kN)^−0,12` (normalizada para o μ
  do carro) vezes composto e estado do pneu. As forças (Pacejka, círculo de atrito) são as do
  `FormulaVehicle`, que recebe a capacidade de cada eixo.
- **Travar**: o pedal pede o que um pneu bom daria (com a curva já em uso); se o pneu real tem 10% a
  menos (frio, gasto, bolha, slick na chuva, balanço de freio fora), a roda menos carregada trava:
  ω = 0, força de 78%, só 40% de força lateral (sai de frente), ponto chato e fumaça.
- **Patinar**: a tração e o κ das traseiras vêm do `FormulaVehicle`; as rodas giram a `v·(1+κ)/R`.
- **Estado de cada pneu**: temperatura (trabalho de atrito e histerese, esfria com o vento), desgaste
  (∝ uso²·v e borracha arrastada; leve até 70%, depois "penhasco"), graining (frio arrastando, limpa
  na janela), bolhas (acima da janela, permanente).
- **Compostos** (`COMPOUNDS`): macio, médio, duro, intermediário e chuva com aderência, janela de
  temperatura, desgaste e comportamento na chuva próprios.

Visual: `tools/blender/tyre.py` (malha) e `tyre_textures.py` (flanco VR GRIP por composto, banda com
sulcos) → `src/game/tyreVisual.ts` gira a uv pela rotação física, achata embaixo pela carga e mostra
desgaste/graining/bolhas; `skidMarks.ts` deixa as marcas de travada e patinada.
