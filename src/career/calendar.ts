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

/** Etapas extras (repetem traçados com outro nome, horário e data) para a F2 (8) e a F1 (10). */
const EXTRA: Omit<RaceEvent, 'round'>[] = [
  { name: 'Grande Prêmio Noturno do Vale', short: 'GP Noturno do Vale', place: 'Autódromo Vale Rubro', date: '6 a 8 de agosto de 2027', blurb: 'O Vale Rubro sob refletores: a mesma subida longa até os boxes, agora com o asfalto frio da noite.', layout: 'vale', night: true },
  { name: 'Grande Prêmio da Riviera Âmbar', short: 'GP da Riviera', place: 'Circuito Costa Âmbar', date: '27 a 29 de agosto de 2027', blurb: 'Segunda visita às ruas da Costa Âmbar, no fim do verão: guard-rail colado e zero margem de erro.', layout: 'costa', night: false },
  { name: 'Grande Prêmio dos Pinheiros', short: 'GP dos Pinheiros', place: 'Anel da Serra Alta', date: '17 a 19 de setembro de 2027', blurb: 'A Serra Alta no outono: compressão, subida cega e a dupla de esquerda rápida.', layout: 'serra', night: false },
  { name: 'Grande Prêmio Aurora Noturno', short: 'GP Aurora Noturno', place: 'Pista Nova Aurora', date: '15 a 17 de outubro de 2027', blurb: 'As retas do deserto à noite: vácuo, chicanes de freada brutal e a parabólica iluminada.', layout: 'planicie', night: true },
];

/** Calendário da categoria: F4/F3 com 6 etapas, F2 com 8, F1 com 10 (a final noturna fica por último). */
export function calendarFor(rounds: number): RaceEvent[] {
  const base = SEASON.slice(0, 5);
  const extra = EXTRA.slice(0, Math.max(0, rounds - 6));
  return [...base, ...extra, SEASON[5]].slice(0, rounds).map((e, i) => ({ ...e, round: i + 1, date: i === rounds - 1 && rounds > 6 ? '12 a 14 de novembro de 2027' : e.date }));
}
