# Formula V8 — Sistema da corrida (documento geral)

Dec 15, 2026 · @Victor Rocha

## Visão geral

A corrida do Formula V8 roda uma física própria, a 120 passos por segundo, para o carro do jogador e para os 21 rivais. Todos usam o mesmo modelo de carro. O que muda entre eles é a equipe (aderência e arrasto), o piloto (ritmo e estilo), os pneus, o combustível e o dano. Este documento descreve o jogo como está no `main` em 15/12/2026 (commit 419b803).

### Sessões

| Sessão | Duração | Como começa | Observações |
| --- | --- | --- | --- |
| Treino livre | livre | na pista | sozinho, sem rivais |
| Classificação | 4 min 30 s | na baia da equipe, sai pelo pit lane | a volta em andamento no fim do tempo ainda vale; pode trocar de pneu no box (tecla B) |
| Corrida | 5 voltas | grid com 22 carros, luzes vermelhas | 5 voltas valem por um GP de 71: pneu e combustível gastam 14,2 vezes mais rápido |

Antes de toda classificação e corrida aparece a tela de escolha de pneu. Na corrida, ela já vem marcada com o pneu do fim da classificação.

### Ciclo de um passo de física (1/120 s)

1. Lê a pista sob o carro (asfalto, zebra, grama, brita, pit lane).
2. Lê o controle (teclado, toque ou controle). O freio tem prioridade sobre o acelerador.
3. Monta o ambiente: chuva, vácuo e ar sujo, aerodinâmica ativa, gravidade 3D, temperatura dos pneus e freios, dano, combustível e temperatura do motor.
4. Calcula o carro (modelo de bicicleta com pneus de Pacejka, em subpassos de 2 ms).
5. Aplica a zebra inclinada, a linha invisível da borda, os muros e as batidas entre todos os carros.
6. Atualiza a volta, as posições e os rivais (cada um com a mesma física e um piloto virtual).

### Onde fica cada coisa no código

| Parte | Arquivo |
| --- | --- |
| Números do carro (fonte única) | `src/simulation/params.ts` |
| Carro (motor, freio, pneus de eixo, volante) | `src/simulation/FormulaVehicle.ts`, `tyre.ts` |
| Pneus por roda (carga, temperatura, desgaste) | `src/simulation/tyres.ts` |
| Freios e temperatura | `src/simulation/thermal.ts` |
| Gravidade 3D e relevo | `src/simulation/gravity3d.ts`, `track/layoutProfile.ts` |
| Linha invisível da borda | `src/simulation/trackGuard.ts` |
| Rivais: piloto virtual e estilo | `src/simulation/ai/driver.ts`, `ai/persona.ts`, `ai/racingLine.ts` |
| Batidas e dano | `src/simulation/contact.ts`, `damage.ts` |
| Combustível, pit lane e estratégia | `src/simulation/fuel.ts`, `pitLane.ts`, `strategy.ts` |
| Pit stop (tempo por equipe, erros, coreografia) | `src/simulation/pitCrew.ts`, `src/game/pitBoxes.ts`, clipes em `tools/blender/humans/clips.py` |
| Controles | `src/game/InputController.ts` |
| Corrida inteira (junta tudo) | `src/game/RaceScene.ts` |
| Carreira, pontos e categorias simuladas | `src/career/world.ts`, `scoring.ts` |

## Carro (EVO-26)

O carro é um monoposto de 800 kg (com piloto) e 750 cv, simulado como modelo de bicicleta dinâmico com pneus de Pacejka. Ele acelera e chega à velocidade final como um F1. Ele é mais grudado que um F1 nas curvas lentas e nas de alta, como pedido.

### Ficha

| Item | Valor |
| --- | --- |
| Massa | 800 kg com piloto, mais até 70 kg de combustível |
| Potência | 552 kW (750 cv), 8 marchas, corte a 12.000 rpm |
| Entre-eixos / comprimento | 3,40 m / 5,63 m |
| Peso na frente / balanço aero na frente | 45% / 42% |
| Aderência do slick (μ) | 1,55, mais 20% parado que some até \~200 km/h (curvas lentas mais grudadas) |
| Downforce | 0,0052 × v² por kg (≈ 3,7 g a 300 km/h) |
| Arrasto | 0,00085 × v² (≈ 0,6 g a 300 km/h) |
| Traseira | 10% mais aderente que a frente: o carro tende a sair de frente, não de traseira |

### Motor, câmbio e freio

- **Motor:** potência constante; a força é potência ÷ velocidade. A largada patina nas traseiras e o controle de tração segura o escorregamento no pico.
- **Câmbio:** a marcha sai da velocidade. A 8ª é longa e leva a \~346 km/h no limitador com vácuo; sozinho o arrasto segura em \~333 km/h.
- **Freio:** tem prioridade sobre o acelerador (no celular dá para apertar os dois). A divisão é 56% na frente. O ABS dá prioridade à curva: freando e virando, a frente só usa o que sobra do círculo de atrito. Uma roda só trava quando o pneu real é pior que o pedido (frio, gasto, chuva).
- **Freios de carbono:** esquentam com a energia da freada. Abaixo de \~250 °C mordem menos; acima de \~950 °C perdem atrito.

### Aerodinâmica

- **Aero ativa (regra 2026):** na reta, com o pé no fundo e o volante reto acima de \~180 km/h, as asas abrem: −28% de arrasto e −40% de downforce. Qualquer freada, esterço ou curva fecha na hora. Só o carro do jogador usa a aero ativa (ver Pendências).
- **Vácuo:** atrás de outro carro na mesma linha, até 28 m, o arrasto cai até 18% (+12 a 18 km/h no fim da reta).
- **Ar sujo:** colado em outro carro na curva, até 7% menos aderência.

### Relevo, zebra e fora da pista

- **Gravidade 3D:** na subida a gravidade freia e na descida empurra. No fundo de uma depressão o carro comprime e ganha carga; na crista fica até 40% mais leve, nunca mais que isso.
- **Zebra:** dá 110% de aderência e tem a borda inclinada (0,15 rad) que empurra o carro de volta para dentro. Os degraus vibram (18 a 28 Hz).
- **Linha invisível da borda:** quando a roda de fora chega na linha branca e o carro vai para fora, o rumo é dobrado para dentro sem perder velocidade (até \~4 g). Segura por inteiro até 15% acima da velocidade da curva e cede até 42% acima. Fica desligada na entrada do box e depois de batida forte.
- **Fora da pista:** a área de escape asfaltada tem 90% de aderência. A grama tem 72% e freia pouco. A brita tem 68% e freia um pouco mais, sem travar o carro.
- **Chuva:** 84% de aderência no asfalto.

### Números medidos (simulador, 120 Hz)

| Medida | Jogo |
| --- | --- |
| 0–100 / 0–200 / 0–300 km/h | 2,45 s / 4,5 s / 10,2 s |
| Velocidade final | 333 km/h (341 com aero ativa) |
| Freada 300→80 km/h | 74 m, pico de 7,9 g |
| Freada 100→0 km/h | 20 m |
| Aderência lateral | \~2,0 g a 70 km/h, 3,9 g a 200 km/h, 6,5 g a 300 km/h |

## Pneus

Cada uma das 4 rodas tem pneu próprio: carga, temperatura, desgaste, granulação, bolha, ponto chato e rotação. A aderência do carro vem desses 4 pneus. Os rivais usam o mesmo modelo. A marca é fictícia (VR GRIP).

### Compostos

| Composto | Aderência (seco) | Janela ideal | Desgaste relativo | Duração na corrida (atualização de 15/12) |
| --- | --- | --- | --- | --- |
| Macio (vermelho) | 104% | 100 °C | 1,45 | cai na 3ª ou 4ª volta |
| Médio (amarelo) | 100% | 104 °C | 1,0 | cai na 5ª volta |
| Duro (branco) | 96,5% | 110 °C | 0,85 | \~60% gasto na 4ª volta |
| Intermediário (verde) | 90% (99% no molhado) | 78 °C | 1,0 | a corrida inteira no molhado (\~13% por volta) |
| Chuva (azul) | 84% (89% no molhado) | 62 °C | 1,05 | a corrida inteira no molhado (\~13% por volta) |

A escala de desgaste da corrida é 4,4 (cada volta do jogo vale várias de um GP). Slick em pista molhada rende 80% do composto. Os pneus saem do cobertor a \~80 °C (intermediário a 60 °C e chuva a 50 °C).

### Como o pneu muda a aderência

- **Carga de cada roda:** peso, downforce, transferência na freada, na aceleração e na curva, e o relevo. Pneu mais carregado rende menos por quilo (sensibilidade à carga).
- **Temperatura:** fora da janela a aderência cai até \~18%. O pneu esquenta com o trabalho (curva, freio, tração, escorregamento) e esfria com o vento.
- **Desgaste:** até 40% de vida perde no máximo 6%. De 40% a 15% cai mais rápido, até −14%. Abaixo de 15% vem o "cliff": até −34% e o carro "samba".
- **Granulação (frio arrastado), bolha (superaquecimento) e ponto chato (travada em alta):** tiram mais 7%, 10% e 3%, respectivamente.
- **Travamento:** o pedal pede o que um pneu bom daria. Se o pneu real tem menos, a roda trava, arrasta a 78% e quase não segura de lado, com fumaça.

### Estratégia

Nenhuma parada é obrigatória. Cada equipe calcula o custo de todos os planos (sem parar, ou parar na 2ª, 3ª ou 4ª volta) com a degradação medida e escolhe pelo seu perfil (agressiva, conservadora ou aposta), a partir da posição no grid. Cada parada custa \~22 s. O ritmo do pneu novo é: macio 0, médio +0,8 s e duro +2,0 s por volta.

## Controles e ajudas

No teclado do PC o volante é "inteligente": nas curvas ele vai sozinho até o giro que a curva pede, e na reta o efeito cresce com o tempo de tecla. No celular há volante na tela ou inclinação do aparelho. Controle (gamepad) também funciona.

### Teclado (PC)

- **Curva:** segurando a seta para o lado da curva, o volante vai em \~0,15 s até o giro que a curva à frente pede (lido nos próximos \~0,45 s de pista, curvas de raio até 1.500 m). Ele acompanha a curva enquanto a tecla está apertada, e segurando mais fecha até +60%.
- **Reta:** o efeito é medido em aceleração lateral. Começa em \~1 g no toque, soma \~3,4 g por segundo segurando e para em \~4,8 g, em qualquer velocidade. Na prática: 0,15 s de tecla desloca \~1,5 m, 0,3 s \~3,4 m e 0,6 s \~7 m.
- **Trocar de lado:** passa pelo centro em 0,08 s. Soltar a tecla volta ao centro em 0,12 s.
- **Teclas:** setas ou WASD (acelerar, frear, virar), espaço freia, B pede o box (1 a 4 escolhem o pneu), M troca o modo do combustível, C troca a câmera, R recoloca o carro, P ou Esc pausa.

### Celular e controle

- **Botões de toque:** o volante entra aos poucos (\~0,3 s até o batente) e volta mais rápido.
- **Volante na tela ou inclinação:** valor proporcional, só suavizado.
- **Controle:** analógico esquerdo para virar, gatilhos para acelerar e frear.

### Ajudas que ficam sempre ligadas

- **Limite do volante:** nas rodas da frente o volante para logo abaixo do pico do pneu, como um piloto que sente o limite.
- **Contra-esterço:** com a traseira escapando, o volante para o lado da derrapagem alinha as rodas com a trajetória e segura o carro (drift controlável).
- **Estabilidade:** o giro do carro não passa de \~115% do que a aderência aguenta. Fica desligada por \~1,2 s depois de uma batida forte, para o carro rodar de verdade.
- **Volante perto da borda:** a \~2,6 m da linha branca, o giro para fora vai sendo limitado, mas nunca abaixo do que a curva pede.
- **Reta sem balanço:** com o volante solto, o giro que sobra da curva é amortecido em \~0,2 s.
- **Linha invisível da borda:** ver Carro.

### Auxílio de frenagem (Ajustes, ligado por padrão)

Olha a pista à frente e, se o carro não vai conseguir frear a tempo, tira o pé e freia sozinho; o pé do piloto sempre pode frear mais. Desde 16/12, **na linha de corrida ele usa o mesmo limite e o mesmo ponto de freada dos rivais** (curva pela linha a 102% da fórmula, freada a 88% da desaceleração máxima): um piloto que freia certo perde menos de 0,5% da volta com ele ligado (antes perdia até 5,5%). Fora da linha (meio da pista) a curva é mais fechada e ele freia antes, com folga (95% da curva, 72% da freada). Código: `simulation/brakeAssist.ts` (`followLine` mede há quanto tempo o carro segue a linha).

Rivais e jogador usam o mesmo carro (FormulaVehicle, mesmos pneus e freio). Medido em 16/12 nos 6 circuitos: o rival mais rápido chega a 6,8 g de lado e 7,5 g de freada; o carro do jogador aguenta o mesmo. A diferença nas curvas vem da trajetória (os rivais usam a pista toda: fora–dentro–fora) e da equipe/piloto.

## Rivais

Os 21 rivais têm o mesmo carro físico do jogador, com pneus, combustível e dano. Cada um é dirigido por um piloto virtual que só mexe no volante, no acelerador e no freio. Nada empurra o carro para a linha: quem chega rápido demais escorrega, e quem leva um toque roda ou sai da pista.

### Ritmo: equipe, piloto e dificuldade

- **Equipe:** o déficit de ritmo vem dos dados de 2026 (0 a 4,1% de volta). Cada 1% vira 1,6% menos aderência e 2,4% mais arrasto.
- **Piloto:** quanto do limite ele usa. Cai 1,45% para cada 1% de déficit para o melhor piloto. Na carreira vem da força (0 a 100) e da idade.
- **Dificuldade:** difícil 0, médio −4% e fácil −9% no limite usado.
- **Pneu e combustível:** o piloto sente o pneu (macio deixa ir mais rápido; gasto ou frio, mais devagar).

### Como o piloto virtual dirige

- Persegue um ponto da própria linha à frente, mais longe quanto mais rápido, e amortece o giro para não serpentear.
- Freia pelo perfil de velocidade da própria linha, olhando à frente o tempo de reação.
- Com a traseira saindo, faz contra-esterço. Atravessado ou de ré, tira o pé e volta devagar. Preso no muro por mais de 1,5 s, dá ré virando para a pista.
- Erra às vezes: atrasa uma freada e pode sair largo de verdade.

### Estilo de cada piloto

Cada piloto tem um perfil fixo, tirado do id dele e temperado pela idade e pela força. O jovem arrisca e erra mais. O veterano é constante, espera o ápice e cuida do pneu. O forte fica perto da linha ideal.

| Traço | Variação |
| --- | --- |
| Largada | vai por dentro da 1ª curva, por fora ou segura a faixa do grid; quem arrisca mais muda de faixa mais cedo |
| Reação às luzes | 0,15 a 0,35 s; 6% a 10% das largadas são ruins (0,45 a 0,7 s) |
| Linha | ápice mais cedo ou mais tarde e uso de 80% a 100% da largura; muda um pouco de volta para volta (±0,4 m) |
| Zebra e freada | quanto sobe na zebra (até 0,7 m para dentro no ápice) e freada ±0,1 s |
| Ataque | lado preferido (por dentro, por fora ou tanto faz), distância em que começa a tentar (24 a 52 m) e agressividade; atacando, freia mais tarde |
| Defesa | fecha a linha de dentro com carro colado atrás antes da curva |
| Constância e erros | variação de volta para volta e erros por minuto |
| Pneu | gasta de 12% a menos até 12% a mais |

### Pelotão, ultrapassagem e vácuo

- **Lado a lado:** cada um guarda só a sua margem (0,38 a 0,60 m entre as rodas) e não fecha o outro.
- **Carro à frente:** se o rival é mais lento, ele sai da linha pelo lado com espaço. Sem espaço, segue colado (\~1 carro de distância) e espera a próxima reta ou freada. Nunca entra na traseira de propósito.
- **Vácuo e ar sujo:** o mesmo do jogador (−18% de arrasto até 28 m na reta, −7% de aderência colado na curva).
- **Retardatário:** o carro uma volta atrás conta como carro de verdade na pista.

## Batidas e dano por peça

Cada carro tem peças com vida própria: asa dianteira esquerda e direita, bico, quatro suspensões, laterais (sidepods), assoalho, asa traseira, retrovisores e unidade de potência. O dano vem da energia de esmagamento da batida, não só da velocidade.

- **Toque leve não quebra nada.** Abaixo de cerca de 3,5 g não há dano. Encostar a menos de 2,5 m/s é só um toque.
- **Faixa elástica:** a peça entorta e volta (asa 15 g, asa traseira 6 g, retrovisor 4 g, suspensão 10 g).
- **Quebra e solta:** acima de asa 40 g, asa traseira 14 g, retrovisor 10 g, suspensão 30 g a peça sai do carro.
- **Estrutura reforçada:** limites de energia 3,2 vezes a base (asa 40 mil a 120 mil J, suspensão dianteira 40 mil a 100 mil, traseira 45 mil a 110 mil). A asa dianteira ficou quase inquebrável a pedido do Victor.
- **Efeito na pilotagem:** asa danificada tira pressão aerodinâmica de um lado, suspensão quebrada puxa o carro, assoalho gasto na zebra perde aderência.
- **Roda com roda:** com diferença de velocidade vertical acima de 3,5 m/s o carro decola.
- **Detritos:** no máximo 4 pedaços soltos por batida.
- **Reparo no box:** asa e suspensão são trocadas com tempo extra na parada.
- **Carro reserva:** eixo quebrado que chega ao box vira troca de carro, 24 s parado.
- **Câmera:** tranco só em batida forte.

## Combustível, motor, pit stop e estratégia

**Combustível.** Tanque de 70 kg; o peso cai volta a volta e o carro fica mais rápido. Tecla M troca o modo: padrão 0,175 do tanque por volta, ataque 0,21 (+3% de potência), economia 0,135 (−4%). Abaixo de 5% o motor entra em modo de sobrevivência (−25%). Não há reabastecimento.

**Temperatura do motor.** Andar no vácuo ou em ataque esquenta a unidade de potência. Aviso a 124 °C; acima de 128 °C corta 7% da potência até esfriar.

**Pit lane.** Faixa azul de entrada manual, limitador de 80 km/h de 170 m antes a 190 m depois da baia, placa PIT OPEN, borracha no chão. Garagens construídas com mecânicos, macacos dianteiro e traseiro, pistolas e pneus com cobertor. A parada segue os estados: na pista → entrada automática → serviço na baia → saída aberta → devolve o controle com bipe. Câmera baixa durante a parada. A classificação começa dentro da garagem e sai pelo pit lane.

**Pit stop real (parado 2 a 3,5 s).** Cada parada é sorteada em `src/simulation/pitCrew.ts` (`rollPitStop`) com a ordem real: o carro para em cima do macaco dianteiro, a frente sobe (~0,1 s), o macaco traseiro entra e sobe (~0,25 s), as 4 pistolas soltam a porca, quem tira puxa o pneu velho, quem põe encaixa o novo, a pistola aperta, o mecânico levanta o braço (roda pronta); com as 4 prontas os macacos descem e acende a luz verde. Cada mecânico tem um clipe do Blender (`tools/blender/humans/clips.py`: `mech_gun`, `mech_tyre_off`, `mech_tyre_on`, `mech_jack`, `mech_stab`, `mech_signal`) tocado preso ao cronômetro da parada (`Human.scrub`), então o movimento sempre bate com o tempo real; o pneu velho sai nas mãos de quem tira e o novo vem nas mãos de quem põe; cada roda some do carro só enquanto está fora.

- **Duração por equipe:** média pela força do carro (2,35 s a melhor, ~3,3 s a pior) + a fase da temporada. Cada dia varia um pouco (equipe afiada varia menos).
- **Erros reais:** roda presa no cubo (+0,4 a 2,8 s, o mais comum), pistola falhando e trocada pela reserva (+1 a 2,6 s), porca espanada (+3 a 8 s, raro), macaco traseiro escorregando (+0,4 a 1 s). Equipe em má fase erra até ~3× mais. O engenheiro avisa na hora ("Roda traseira esquerda presa!").
- **Troca de bico/asa dianteira:** +5 a 8 s (bico velho sai pela frente, o novo vem da garagem). Suspensão: +8 s. Eixo quebrado: carro reserva (24 s).
- **Ao sair:** o painel mostra "PARADO x s · PNEUS y s".
- **Combustível:** não tem reabastecimento (regra da F1 desde 2010).

**Temporada (carreira).** Cada equipe tem a sua fase de pit stop (`CareerWorld.pitCrew`): depois de cada etapa a fase anda (volta devagar para a média da equipe, com sorte); parada com erro abala, parada abaixo da média dá confiança. Ano novo zera as paradas e guarda metade da fase. Todas as paradas contam: as da corrida jogada (jogador e rivais na pista) e as sorteadas nas categorias simuladas (1 a 2 por carro). O troféu **Pit Stop Mais Rápido** vai para a menor média do ano dessas paradas (só tempo de pneus, como na F1). A mesma média é desempate na tabela de equipes.

**Custo da parada.** O carro fica parado só 2 a 3,5 s; o resto (cerca de 18 a 20 s) é atravessar o pit lane a 80 km/h, como na F1 real (perda total ~20 a 24 s). Desgaste de peças aparece no painel (OLED/HUD).

**Estratégia.** Parada não é obrigatória. Antes de toda sessão o jogador escolhe o pneu (tela de pneus; na corrida já vem marcado o pneu do fim da classificação). Cada equipe rival escolhe na largada o pneu e a volta da parada (2, 3, 4 ou nenhuma) pela posição no grid e pelo seu perfil (undercut, padrão ou overcut); o piloto antecipa se o pneu vai passar de 86% de desgaste. O engenheiro anuncia o plano no grid e avisa na volta da parada ou quando o pneu cai. Tecla B (ou botão BOX) pede o box, também na classificação; apertar B de novo não cancela. Para desistir: tecla N ou botão CANCELAR.

## Corrida, classificação e carreira F4–F1

**Classificação.** 4 min 30 s, saindo da garagem. A volta em andamento quando o relógio zera ainda vale.

**Corrida.** 5 voltas, largada parada com detecção de queima de largada. Cada rival reage às luzes no seu tempo (0,15 a 0,35 s; 8% largam mal, 0,45 a 0,7 s) e segue seu plano para a primeira curva (por dentro, por fora ou segura).

**Circuitos.** Seis traçados com nomes próprios: vale (estilo Interlagos), costa (estilo Mônaco), serra (estilo Spa), planície (estilo Monza), lago e porto. Placas amarelas de velocidade em cada curva.

**Carreira.** Começa na F4. Etapas por ano: F4 6, F3 6, F2 8, F1 10. Sobem e descem as EQUIPES, pela média dos 2 carros (os dois precisam ficar até o 11º): F4→F3 3 equipes, F3→F2 2, F2→F1 1, e caem as piores médias na mesma quantidade. Desempate: média, soma, prêmios do ano, pit stop médio, vitórias, pódios. A marca viaja com nome, cores, fãs e histórico; quem sobe começa entre os 3 carros mais fracos e se reforça trocando o piloto mais fraco. Pilotos mudam de categoria por propostas no fim do ano (top 3 sempre recebe proposta da categoria de cima). Dinheiro por corrida, salário por etapa, luvas ao assinar, prêmios do ano, histórico completo salvo.

**Mercado, diretoria e torcida.** Cada equipe tem fãs e prestígio (1 a 5 estrelas); cada piloto tem fãs próprios (30% vão junto quando troca de equipe). Cada piloto tem Diretoria % (lenta, olha a temporada) e Torcida % (rápida, emocional); torcida acima de 80% por 2 anos = ídolo. Renovação no fim do ano, igual para todos, inclusive o jogador: confiança = 70% diretoria + 30% torcida (+10 se ídolo); 60 ou mais renova, 50 a 59 talvez, abaixo de 50 (ou torcida abaixo de 25) não renova. Aviso abaixo de 30% de diretoria. Sem renovação, o jogador escolhe uma proposta antes da 1ª etapa. Telas: PROPOSTAS (analisar/aceitar) e MERCADO (projeção "se acabasse hoje", transferências, notícias), destaques da rodada e arquivo de temporadas.

**Categorias simuladas.** O jogador corre a dele na pista; as outras três são simuladas com carro + força do piloto + estilo (persona) + sorte, sempre iguais para a mesma semente. Os pilotos envelhecem, evoluem, aposentam e trocam de equipe.

**Pontuação v3.** P1 50, P2 32, P3 26 … P22 1. Pole +5, ponta a ponta +15, bônus pequenos de remontada. Quem vence sempre faz mais que qualquer não vencedor.

**Piloto Estrela** em cada etapa de todas as categorias. **Desempate:** vitórias → pódios → ultrapassagens → maior ganho numa corrida → melhor volta → ranking geral. **Ranking geral:** só pontos conquistados, sem multiplicar pela categoria, mais troféus do ano por nível.

## Números de referência e pendências

| Medida | Jogo | F1 real |
| --- | --- | --- |
| 0–100 km/h | 2,45 s | \~2,5 s |
| Frenagem 300→80 km/h | 74 m, 7,9 g | 120–137 m, 5–5,8 g |
| Curva de alta | 6,5 g | 5–6 g |
| Grampo estilo Mônaco | \~50 km/h | \~48 km/h |
| Vácuo | até 28 m | efeito até \~1 s atrás |
| Desaceleração tirando o pé | 0,6 g | \~1 g ou mais |

**Pendências conhecidas (não aplicadas por escolha do Victor ou ainda em aberto):**

- Aerodinâmica ativa só no carro do jogador; rivais não usam.
- Aderência em alta acima da real. O Victor decidiu não reduzir.
- Frenagem mais curta que a real.
- Vácuo curto e sem ERS de 2026 (modo ultrapassagem elétrico).
- Derrapagem lateral ainda pode dar um pouco de velocidade.
- Pneu liso na chuva com 67% da aderência (real seria bem menos).
- Pistas fora de escala (serra com 5,3 km; a real tem 7,0 km).

**Fontes:** dados de frenagem da Brembo para Monza; regulamento 2026 da F1 (aerodinâmica ativa e ERS); relatório de auditoria de 14/12 (https://claude.ai/artifact/6qDZYcUFCkmgzZ6EmFXRYL).

---
Versão viva (editável): https://claude.ai/artifact/3D1xcy7WWcxL8KxA7YcEWS
