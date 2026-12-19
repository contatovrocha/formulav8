import type { LayoutId } from '../game/Track';

export interface RaceEvent {
  round: number;
  name: string;
  short: string;
  place: string;
  date: string;
  blurb: string;
  layout: LayoutId;
  night: boolean;
}

// Etapas fictícias da temporada 2027.
export const SEASON: RaceEvent[] = [
  { round: 1, name: 'Grande Prêmio do Vale Rubro', short: 'GP do Vale Rubro', place: 'Autódromo Vale Rubro', date: '5 a 7 de março de 2027', blurb: 'Traçado anti-horário com 43 m de desnível: S em descida logo depois da largada, reta oposta em declive, miolo travado e a subida longa de pé cravado até os boxes. Sol baixo no fim de tarde.', layout: 'vale', night: false },
  { round: 2, name: 'Grande Prêmio Costa Âmbar', short: 'GP Costa Âmbar', place: 'Circuito Costa Âmbar', date: '26 a 28 de março de 2027', blurb: 'Rua estreita (9,5 a 11 m) com guard-rail colado: subida forte até o cassino, grampo lentíssimo, túnel rápido em curva e chicane apertada na saída, à beira-mar.', layout: 'costa', night: false },
  { round: 3, name: 'Grande Prêmio da Serra Alta', short: 'GP da Serra Alta', place: 'Anel da Serra Alta', date: '23 a 25 de abril de 2027', blurb: 'Entre montanhas e pinheiros, 102 m de desnível: descida até a depressão de compressão máxima, subida cega de pé cravado, dupla de esquerda a 265+ km/h e a volta longa subindo até a chicane.', layout: 'serra', night: false },
  { round: 4, name: 'Grande Prêmio das Dunas Douradas', short: 'GP das Dunas', place: 'Pista Nova Aurora', date: '21 a 23 de maio de 2027', blurb: 'O templo da velocidade no deserto: retas de 345+ km/h no vácuo, chicanes de freada brutal (345 → 85 km/h), curva grande, duas de média, a esquerda-direita-esquerda rápida e a parabólica.', layout: 'planicie', night: false },
  { round: 5, name: 'Grande Prêmio do Lago Frio', short: 'GP do Lago Frio', place: 'Circuito Lago Frio', date: '18 a 20 de junho de 2027', blurb: 'Chance de chuva em todos os dias do fim de semana.', layout: 'lago', night: false },
  { round: 6, name: 'Grande Prêmio Final Noturno', short: 'GP Final Noturno', place: 'Arena Porto Vesper', date: '16 a 18 de julho de 2027', blurb: 'A decisão do campeonato sob as luzes da metrópole: arranha-céus, roda-gigante e a cúpula de vidro ao lado da reta.', layout: 'porto', night: true },
];

/**
 * Circuitos novos das etapas 7–10 (F2 corre a 7 e a 8; F1 corre as quatro). Conceitos próprios:
 * pontes sobre a baía e o canal, torres mirabolantes, desfiladeiro e a final noturna na metrópole.
 */
export const NEW_CIRCUITS: RaceEvent[] = [
  { round: 7, name: 'Grande Prêmio da Baía Celeste', short: 'GP da Baía Celeste', place: 'Circuito Baía Celeste', date: '6 a 8 de agosto de 2027', blurb: 'Rua larga no cais, esses subindo entre torres em forma de vela e a Ponte Celeste: 830 m de reta estaiada a 18 m sobre a baía até o grampo do Farol, a melhor freada do ano. A volta é pela Ponte do Arco.', layout: 'baia', night: false },
  { round: 8, name: 'Grande Prêmio da Cidade Jardim', short: 'GP da Cidade Jardim', place: 'Anel da Cidade Jardim', date: '3 a 5 de setembro de 2027', blurb: 'Torres-floresta com árvores em todos os andares. Esses rápidos depois da largada, a Espiral (curvão de 210° subindo 24 m em volta da Torre Jardim), o viaduto em arco sobre o canal e a descida até o grampo do Mirante. Pôr do sol.', layout: 'jardim', night: false },
  { round: 9, name: 'Grande Prêmio da Cachoeira', short: 'GP da Cachoeira', place: 'Autódromo Cachoeira da Selva', date: '1 a 3 de outubro de 2027', blurb: 'Dentro da floresta amazônica: mergulho de 66 m até o rio, ponte em arco sobre a grota com a cachoeira de 60 m ao lado, lago com peixes saltando, jacarés na margem e barcos de recreio passando por baixo. Dupla rápida subindo às cegas e reta terminando no grampo.', layout: 'selva', night: false },
  { round: 10, name: 'Grande Prêmio Final da Metrópole Aurora', short: 'GP Final Aurora', place: 'Circuito Metrópole Aurora', date: '12 a 14 de novembro de 2027', blurb: 'A decisão sob as luzes: ponte pênsil iluminada para a ilha, curvão do Anel de Luz, Ponte do Arco de volta e a avenida de 1 km entre torres torcidas e o Portal, terminando no grampo da Catedral de Vidro.', layout: 'neon', night: true },
];

/** Todos os circuitos (os 6 da temporada base + os 4 novos), para telas e corrida rápida. */
export const ALL_CIRCUITS: RaceEvent[] = [...SEASON, ...NEW_CIRCUITS];

/** Calendário da categoria: F4/F3 com 6 etapas; F2 com 8 e F1 com 10 (etapas 7+ nos circuitos novos). */
export function calendarFor(rounds: number): RaceEvent[] {
  return [...SEASON, ...NEW_CIRCUITS].slice(0, rounds).map((e, i) => ({ ...e, round: i + 1 }));
}
