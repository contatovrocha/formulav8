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
  { round: 1, name: 'Grande Prêmio do Vale Rubro', short: 'GP do Vale Rubro', place: 'Autódromo Vale Rubro', date: '5 a 7 de março de 2027', blurb: 'A arquibancada principal da reta dos boxes ganhou cobertura nova. Sol baixo no fim de tarde e zebras altas no grampo.', layout: 'vale', night: false },
  { round: 2, name: 'Grande Prêmio Costa Âmbar', short: 'GP Costa Âmbar', place: 'Circuito Costa Âmbar', date: '26 a 28 de março de 2027', blurb: 'Traçado de rua à beira-mar entre prédios cor de areia e palmeiras, com o mar azul ao lado e a cidade subindo a encosta.', layout: 'costa', night: false },
  { round: 3, name: 'Grande Prêmio da Serra Alta', short: 'GP da Serra Alta', place: 'Anel da Serra Alta', date: '23 a 25 de abril de 2027', blurb: 'Entre montanhas nevadas e pinheiros: a reta mais longa do campeonato, 1 km de pé embaixo, e curvas de alta.', layout: 'serra', night: false },
  { round: 4, name: 'Grande Prêmio das Dunas Douradas', short: 'GP das Dunas', place: 'Pista Nova Aurora', date: '21 a 23 de maio de 2027', blurb: 'No deserto, ao pôr do sol: dunas, pirâmides no horizonte e esses em sequência com muita ultrapassagem.', layout: 'planicie', night: false },
  { round: 5, name: 'Grande Prêmio do Lago Frio', short: 'GP do Lago Frio', place: 'Circuito Lago Frio', date: '18 a 20 de junho de 2027', blurb: 'Chance de chuva em todos os dias do fim de semana.', layout: 'lago', night: false },
  { round: 6, name: 'Grande Prêmio Final Noturno', short: 'GP Final Noturno', place: 'Arena Porto Vesper', date: '16 a 18 de julho de 2027', blurb: 'A decisão do campeonato sob as luzes da metrópole: arranha-céus, roda-gigante e a cúpula de vidro ao lado da reta.', layout: 'porto', night: true },
];
