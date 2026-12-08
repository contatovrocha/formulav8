/**
 * Cronometragem independente do Three.js (pode rodar no cliente hoje e no servidor no futuro).
 * A pista é dividida em `checkpointCount` portões em ordem; a cada terço fecha um setor.
 * Volta válida = passou por todos os checkpoints em ordem e não excedeu os limites de pista.
 */
export interface LapEvent {
  type: 'lap';
  lapTime: number;
  sectors: [number, number, number];
  valid: boolean;
  invalidReason?: 'checkpoint' | 'track-limits' | 'jump-start';
}

export interface SectorEvent {
  type: 'sector';
  sector: 0 | 1 | 2;
  time: number;
}

export type TimerEvent = LapEvent | SectorEvent;

export class LapTimer {
  lap = 0;
  lapStart: number | null = null;
  bestLap: number | null = null;
  bestSectors: [number | null, number | null, number | null] = [null, null, null];
  lastLap: number | null = null;
  currentSectors: (number | null)[] = [null, null, null];
  valid = true;
  invalidReason: LapEvent['invalidReason'];
  private nextCheckpoint = 0;
  private sectorStart = 0;
  private offTrackTime = 0;

  constructor(private readonly checkpointCount = 24, private readonly offTrackTolerance = 1.0) {}

  /** progress: fração 0..1 a partir da linha de chegada. */
  update(progress: number, time: number, offTrack: boolean, dt: number): TimerEvent[] {
    const events: TimerEvent[] = [];
    const cpIndex = Math.floor(progress * this.checkpointCount) % this.checkpointCount;

    if (offTrack && this.lapStart !== null) {
      this.offTrackTime += dt;
      if (this.offTrackTime > this.offTrackTolerance && this.valid) this.invalidate('track-limits');
    } else {
      this.offTrackTime = 0;
    }

    // linha de chegada = checkpoint 0
    if (cpIndex === 0 && this.nextCheckpoint === 0 && this.lapStart === null) {
      this.startLap(time);
      return events;
    }
    if (this.lapStart === null) return events;

    if (cpIndex === this.nextCheckpoint) {
      if (cpIndex === 0) {
        events.push(...this.finishLap(time));
      } else {
        const sectorSize = this.checkpointCount / 3;
        if (cpIndex % sectorSize === 0) {
          const s = (cpIndex / sectorSize - 1) as 0 | 1;
          const t = time - this.sectorStart;
          this.currentSectors[s] = t;
          this.sectorStart = time;
          events.push({ type: 'sector', sector: s, time: t });
        }
        this.nextCheckpoint = (this.nextCheckpoint + 1) % this.checkpointCount;
      }
    } else if (cpIndex === (this.nextCheckpoint + 1) % this.checkpointCount || cpIndex === (this.nextCheckpoint + 2) % this.checkpointCount) {
      // pulou um portão (corte de pista): segue cronometrando, mas a volta é inválida
      this.invalidate('checkpoint');
      this.nextCheckpoint = (cpIndex + 1) % this.checkpointCount;
      if (cpIndex === 0) events.push(...this.finishLap(time));
    }
    return events;
  }

  invalidate(reason: LapEvent['invalidReason']): void {
    if (!this.valid) return;
    this.valid = false;
    this.invalidReason = reason;
  }

  private startLap(time: number) {
    this.lap += 1;
    this.lapStart = time;
    this.sectorStart = time;
    this.currentSectors = [null, null, null];
    this.nextCheckpoint = 1;
    this.valid = true;
    this.invalidReason = undefined;
  }

  private finishLap(time: number): TimerEvent[] {
    const lapTime = time - (this.lapStart ?? time);
    const s3 = time - this.sectorStart;
    this.currentSectors[2] = s3;
    const sectors = this.currentSectors.map((s) => s ?? 0) as [number, number, number];
    const ev: LapEvent = { type: 'lap', lapTime, sectors, valid: this.valid, invalidReason: this.invalidReason };
    this.lastLap = lapTime;
    if (this.valid) {
      if (this.bestLap === null || lapTime < this.bestLap) this.bestLap = lapTime;
      sectors.forEach((s, i) => { const b = this.bestSectors[i]; if (s > 0 && (b === null || s < b)) this.bestSectors[i] = s; });
    }
    const sectorEv: SectorEvent = { type: 'sector', sector: 2, time: s3 };
    this.startLap(time);
    return [sectorEv, ev];
  }
}
