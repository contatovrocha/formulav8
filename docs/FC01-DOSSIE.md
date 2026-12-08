# FORMULA CAREER FC01: dossiê técnico (conceitual)

> Tudo neste documento é **CONCEITUAL / PENDENTE DE VALIDAÇÃO**. Nenhum CFD, cálculo estrutural ou cinemática
> de suspensão foi executado. As cotas são alvos de desenvolvimento do carro virtual, não de um veículo homologado.

## 1. Definições congeladas

| Sistema | Decisão | No jogo hoje |
|---|---|---|
| Dimensões | 5.200 × 1.950 × 1.050 mm, entre-eixos 3.150, bitolas 1.650 / 1.600 | modelo procedural medido: 5.210 × 1.990 × 1.065 mm |
| Massa | 720 kg com piloto | `MASS = 720` em `FormulaVehicle.ts` |
| Motor | V8 aspirado 3,5 L, 90°, cárter seco | som sintetizado V8 (Web Audio) |
| Potência | 750 cv (552 kW) | `POWER = 552_000` |
| Rotação | 11.500 rpm | corte de marcha a 11.500 rpm |
| Câmbio | sequencial 7 marchas, borboletas | 7 marchas automáticas (borboletas: pendente) |
| Tração | traseira, diferencial autoblocante | modelo de bicicleta (diferencial: pendente) |
| Pneus | slick 305/680 R18 D · 405/700 R18 T | raios 0,34 / 0,35 m, compostos macio/médio/duro/inter/chuva |
| Freios | carbono-carbono, 6 pistões D / 4 T | balanço de freio ajustável no acerto |
| Aero | asa dianteira multi-elemento, efeito solo, difusor, asa traseira | asas ajustáveis (downforce × arrasto) |
| Pintura | preto brilhante + laranja metálico + carbono | equipe **FC01 · FORMULA CAREER** (padrão do jogador) |

## 2. Prancha
`/prancha.html` é gerada a partir do **mesmo modelo 3D usado no jogo** e tem estes painéis: herói 3/4, lateral e superior com cotas,
frontal e traseira, vista explodida, cockpit, piloto, materiais e hierarquia de objetos.
Painéis da lista original que **ainda não existem**: croquis à mão (C), corte do monocoque (E),
powertrain explodido com motor interno (F), detalhes de suspensão (G) e diagrama de fluxo de ar (H).
Esses painéis dependem do modelo Blender detalhado (item 4).

## 3. Hierarquia de objetos (contrato para o GLB)
O jogo vai procurar estes nomes de nó ao carregar um `fc01.glb`. Use metros, +Y para cima, frente em +Z e origem no chão,
no centro entre os eixos.

```
FC01
├─ Monocoque ─ Cockpit ─ SteeringWheel (pivô: eixo da coluna) ─ WheelDisplay (material "Screen")
│              Halo · Driver (pivô: quadril)
├─ Bodywork ─ Sidepod_L/R · EngineCover · Airbox · Mirror_L/R
├─ FrontWing (pivô do flap: FrontWingFlap) · RearWing (pivô: RearWingFlap / DRS conceitual)
├─ Floor ─ Diffuser
├─ Powertrain ─ Engine · Gearbox · Exhaust · Radiator_L/R
├─ Upright_FL/FR (pivô: eixo de esterço) ─ Wheel_FL/FR (pivô: cubo) ─ Brake_FL/FR
├─ Upright_RL/RR ─ Wheel_RL/RR (pivô: cubo) ─ Brake_RL/RR
├─ Suspension_F/R (braços, push-rods, rockers: só visual)
├─ RainLight (material emissivo "RainLight")
└─ Cam_Cockpit · Cam_Chase · Cam_TV (empties)
```

Orçamento para web (jogo online, leve): ≤ 60 mil triângulos no carro do jogador e ≤ 8 mil no LOD dos adversários,
≤ 8 materiais, texturas 2K em KTX2 e malhas comprimidas com Draco ou Meshopt.

## 4. Próximos passos
1. **Modelo Blender** seguindo a hierarquia acima, a partir das imagens de referência preto/laranja do FC01.
2. **Carregador GLB** no jogo, com o carro procedural como fallback (já preparado: `CarModel` e `bakedCar`).
3. **Física por roda** (Pacejka simplificado, transferência de carga, diferencial), validada contra os testes de `src/simulation/__tests__`.
4. Painéis C/E/F/G/H da prancha depois do modelo detalhado.

As imagens de referência com marcas reais (equipes, patrocinadores, categorias) servem só como **linguagem visual**:
nenhuma marca, logo ou nome real entra no jogo.
