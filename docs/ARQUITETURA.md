# EVO-26 · Arquitetura do jogo (Etapa 1 do plano: auditoria e módulos)

Mapa dos sistemas, quem é dono de quê e onde ficam os números. Estrutura do jogo mantida
(circuitos, carreira, corrida); o próximo ciclo é o gráfico novo.

## Sistemas e arquivos

| Sistema | Arquivos | Responsabilidade |
|---|---|---|
| Parâmetros físicos (fonte única) | `src/simulation/params.ts` → `public/models/evo26-params.json` (`npm run params`) | geometria travada (5630 = 1229 + 3400 + 1001, pneus 720 mm 365/405, discos 270 mm), veículo, superfícies, colisão |
| Física do carro | `src/simulation/FormulaVehicle.ts`, `types.ts` | passo do veículo, marchas/rpm, setup |
| IA e corrida | `src/simulation/ai/field.ts`, `racingLine.ts`, `track/LapTimer.ts` | rivais, traçado, voltas e tempos |
| Orquestração da corrida | `src/game/RaceScene.ts` | laço de simulação, superfícies, colisões, câmeras, efeitos, rádio, fases (grid, largada, pódio) |
| Carro e cockpit (render) | `src/game/CarModel.ts`, `evoGlb.ts`, `cockpit.ts`, `aero.ts` | carroceria GLB, materiais, volante, piloto (braços IK), tela OLED |
| Pista e cenário | `src/game/Track.ts`, `Scenery.ts`, `Ambience.ts`, `textures.ts`, `people.ts` | traçado, asfalto, zebras, arquibancadas, céu, partículas |
| Render / cor | `src/game/visual.ts` (+ `look.json`) | PBR calibrado, tone mapping AgX, pós-processamento |
| Áudio | `src/game/audio/EngineAudio.ts`, `FxAudio.ts` | motor granular (dentro/fora do cockpit), rivais com Doppler, efeitos |
| Interface | `src/ui/*` | menus, HUD, carreira |
| Blender | `tools/blender/evo26.py` (carro), `cockpit_*.py` (scripts do dono), `wheel_board.py` (volante da prancha), `run_cockpit.py` (execução sem interface e exportação) | modelos e renders |

## Nomes estáveis (contrato Blender ↔ jogo)

`Body`, `Wheel_FL/FR/RL/RR`, `Corner_*`, `FrontFlap`, `RearFlap` (evo26.glb) ·
`EVO26_SteeringWheel_Root`, `EVO26_SW_OLED_Screen` (material `Man_OLED`, UV 0..1),
`EVO26_SW_RPM_LED_01..15` (materiais `Man_LED_*`), `EVO26_SW_Badge_26` (cockpit.glb).

Carros das equipes (`tools/blender/teamcar.py` + `carkit.py` → `public/models/teams/<id>.glb` e `<id>-lod.glb`, Draco):
`Body` (filho `Halo`, retirado no modelo completo), `FrontFlap`, `RearFlap`; rodas e cantos vêm do evo26.glb.
Extras do `Body`: `podDecal`, `wingDecal`, `noseNumber`, `sideNumber`, `mirror` (pontos medidos na carroceria).
`CarLook.model` = id da equipe; `evoGlb.carGlb/loadTeamGlb` carregam, com o EVO-26 como reserva.

## Achados da auditoria

- Números físicos estavam espalhados em três arquivos: agora vêm de `params.ts` (teste trava geometria e JSON).
- `RaceScene.ts` (≈1.600 linhas) concentra superfícies, colisões, câmeras e efeitos: candidatos a
  módulos próprios quando forem reescritos (colisões na etapa de batidas, câmeras no gráfico).
- `tools/blender/cockpit_sculpt.py`: `sculpt_wheel` foi substituído por `wheel_board.py`; segue só
  pela câmera de estúdio (`wheel_camera`).
- Duas sessões do Claude publicaram no mesmo repositório em paralelo: risco de conflito em `RaceScene.ts`.

## Ciclo do gráfico real (Etapas 2–7)

- `src/game/realAssets.ts`: céus HDRI (`public/hdri`, um por tema + chuva/noite) e texturas PBR fotografadas (`public/textures`), todos CC0 do Poly Haven (ver `public/textures/CREDITOS.md`). Carregam depois da largada e trocam o procedural; o sol direcional é alinhado ao pixel mais forte do HDRI.
- Árvores: impostores (`public/models/trees.webp`) renderizados de modelos 3D reais.
- Pista: placas 300/200/100/50 m (`EVO26_BrakeBoard_*`) e marcas de freada antes de cada freada forte.
- `src/simulation/thermal.ts`: freios e pneus em °C → aderência e eficiência de freio; OLED mostra BRK/TYR.
- `src/simulation/impacts.ts`: matriz de batidas (energia, impulso, pico de G), integridade do chassi (perde downforce) e som por tipo.
