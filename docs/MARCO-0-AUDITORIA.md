# Marco 0: auditoria e decisão de stack

## Estado inicial (starter recebido)
| Item | Situação |
|---|---|
| Stack | React 19 + TypeScript 5.7 + Vite 6 + Three.js 0.172 |
| `npm install` | OK |
| `npm run typecheck` | **Falhava**: `animationId` declarado e não usado em `RaceScene.ts` |
| `npm run build` | Falhava pelo mesmo motivo (o `vite build` isolado funcionava) |
| Carro | Primitivas (caixa, cone, esfera) |
| Física | `PrototypeVehicle` cinemático; direção invertida (D virava à esquerda); máxima real ~89 km/h |
| Pista | Anel plano; carro nascia virado para o gramado |
| Carreira | Perfil em localStorage; regra `canPromote` não era usada |
| Backend, multiplayer, áudio, testes | Inexistentes |

## Estado atual (após as rodadas 1 e 2)
- `typecheck`, `build` e `npm test` (11 testes) passam.
- Circuito original fechado (~2 km) em spline, zebras, escapes, muros, alambrado, arquibancada, boxes, pórtico.
- Monoposto procedural mais detalhado (asas, halo, suspensão, rodas que giram e esterçam, volante com tela).
- Física nova `FormulaVehicle`: modelo de bicicleta com limite de aderência e downforce. **Não é física por roda ainda.**
- Cronometragem `LapTimer` independente do Three.js: 24 checkpoints, 3 setores, volta inválida por corte, limites de pista ou largada queimada.
- Procedimento de largada com 5 luzes e intervalo aleatório; detecção de largada queimada.
- Áudio V8 sintetizado (Web Audio), sem arquivos; motor, vento e pneu.
- Câmeras: atrás, TV baixa e cockpit. Pausa, reinício, ajustes (gráficos Leve/Alta, som).
- Save com versão e migração v1 → v2.
- Bundle: menu ~85 KB gzip; Three.js (~125 KB gzip) só baixa quando a cena 3D é aberta.

## Web × Unreal Engine 5
| Critério | A: Web (Three.js) | B: Unreal Engine 5 |
|---|---|---|
| Custo inicial | Baixo; já existe | Alto; refazer cliente |
| Complexidade | Média | Alta (C++/Blueprints, pipeline de build) |
| Qualidade visual | "Premium em navegador" | Próxima de AAA (Lumen/Nanite) |
| Física | Modelo próprio em TS; roda no servidor Node | Chaos Vehicles ou física própria em C++ |
| Multiplayer | Colyseus (Node), mesmo código de simulação no servidor | Servidor dedicado UE; hospedagem mais cara |
| Publicação | Link no navegador, sem instalação | Download/instalador por plataforma |
| Reaproveitamento | Tudo | Só regras de carreira, dados, backend e UI de referência |
| Peso para o jogador | ~0,3 MB hoje | Vários GB |

**Recomendação: seguir na web para o primeiro lançamento.** É o único caminho que entrega multiplayer jogável por link,
leve, reaproveitando o que já existe. O limite precisa ficar claro: o teto é "visual premium em navegador", não
ultrarrealismo AAA. Se no futuro o objetivo virar AAA, a migração para UE5 reaproveita o domínio (carreira, regras
de sessão, backend e banco), e o cliente é refeito.

## Próximos marcos e o que cada um exige de você
| Marco | Entrega | Precisa conectar |
|---|---|---|
| 1 (restante) | Física por roda (pneu com slip, carga e temperatura), garagem 3D, setup básico, modelo GLB do carro | Blender ou asset GLB com licença comercial |
| 2 | Servidor Colyseus autoritativo, lobby, convidado, 2 jogadores reais, reconexão | Hospedagem Node (ex.: Colyseus Cloud, Fly.io, Railway) e Supabase para contas |
| 3 | Classificação online: saída dos boxes, checkpoints no servidor, live timing, grid | O mesmo do Marco 2 |
| 4 | Corrida online: grid, semáforo sincronizado pelo servidor, falsa largada, resultado | O mesmo |
| 5 | Pré-corrida cinematográfica, mecânicos animados, áudio espacial | Assets de personagens com licença |
| 6 | Carreira na nuvem, campeonatos, domínio, monitoramento, testes de carga | Domínio, Sentry |

`LapTimer` e `FormulaVehicle` não dependem do Three.js de propósito: no Marco 2 o mesmo código roda no servidor,
que passa a ser a autoridade sobre tempos e resultados.
