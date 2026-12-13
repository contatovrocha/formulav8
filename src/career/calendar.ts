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
