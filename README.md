# Formula Career

Jogo 3D de corrida de monopostos com modo carreira, no navegador. React + TypeScript + Vite + Three.js.

## Rodar
```bash
npm install
npm run dev
```

## Comandos
```bash
npm run typecheck   # checagem de tipos
npm test            # testes de física, cronometragem e migração de save
npm run build       # build de produção em dist/
npm run preview     # servir o build
```

## Controles
W/↑ acelera · S/↓ freia/ré · A D/← → esterça · C câmera · R volta à pista · Esc pausa. Controle (gamepad) suportado.

## O que existe
- Menu, criação de piloto (nome, número, cor), calendário fictício.
- Circuito original "Autódromo Vale Rubro" com zebras, muros, arquibancada, boxes e pórtico.
- Monoposto procedural com halo, asas, suspensão, volante com tela digital.
- Física simplificada (ver `docs/FISICA.md`), cronometragem com 3 setores e validação de volta.
- Semáforo de largada com detecção de largada queimada.
- Som V8 sintetizado (classe fictícia; não é gravação de carro real).
- Câmeras: atrás, TV e cockpit. Pausa e ajustes (gráficos Leve/Alta, som).
- Save local com versão e migração.

## O que ainda não existe
Multiplayer, contas, garagem 3D, setup, física por roda, modelo GLB do carro, IA. Plano em `docs/MARCO-0-AUDITORIA.md`.

## Estrutura
- `src/simulation`: física e cronometragem, sem dependência do Three.js (prontas para rodar no servidor).
- `src/game`: cenas 3D, pista, carro, câmeras, input e áudio.
- `src/career`: perfil, calendário e salvamento.
- `src/ui`: interface React.

Todas as equipes, pistas, nomes e marcas são fictícios.


## Novidades 0.3: experiência de fim de semana

- **Modos:** Corrida rápida, Campeonato (6 etapas, pontos 25-18-15…), Treino livre. *Duelo online* aparece como "em breve", porque o multiplayer ainda não existe.
- **Fluxo:** seleção de carro (estúdio branco, 6 equipes fictícias), seleção de piloto (figura 3D), acerto (asas, balanço de freio, pneus), abertura da etapa, classificação cronometrada, grid com mecânicos, largada com 5 luzes, corrida e resultado.
- **Adversários:** 11 bots controlados pelo computador, que seguem a linha de corrida e o perfil de velocidade calculado da pista. Eles não são jogadores reais.
- **3 traçados originais:** Vale Rubro, Costa Âmbar e Serra Alta, com opção de corrida noturna.
- **Setas de frenagem** no asfalto (verde, amarelo e vermelho) e **controles de toque** no celular.
- **FC01:** carro oficial preto e laranja, com dimensões e motor do dossiê em `docs/FC01-DOSSIE.md`. A prancha técnica fica em `/prancha.html`.
