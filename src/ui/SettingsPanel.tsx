import { Volume2, VolumeX } from 'lucide-react';
import { GRAVITIES, type Settings } from '../settings';

export function SettingsPanel({ settings, onChange }: { settings: Settings; onChange: (s: Settings) => void }) {
  return (
    <div className="settings">
      <span className="lbl">Gráficos</span>
      <div className="seg">
        {(['leve', 'alta'] as const).map((q) => (
          <button type="button" key={q} className={settings.quality === q ? 'on' : ''} onClick={() => onChange({ ...settings, quality: q })}>{q === 'leve' ? 'LEVE' : 'ALTA'}</button>
        ))}
      </div>
      <span className="lbl">Adversários</span>
      <div className="seg">
        {(['facil', 'medio', 'dificil'] as const).map((d) => (
          <button type="button" key={d} className={settings.difficulty === d ? 'on' : ''} onClick={() => onChange({ ...settings, difficulty: d })}>{d === 'facil' ? 'FÁCIL' : d === 'medio' ? 'MÉDIO' : 'DIFÍCIL'}</button>
        ))}
      </div>
      <span className="lbl">Setas de frenagem</span>
      <div className="seg">
        {[true, false].map((v) => (
          <button type="button" key={String(v)} className={settings.brakeArrows === v ? 'on' : ''} onClick={() => onChange({ ...settings, brakeArrows: v })}>{v ? 'LIGADAS' : 'DESLIGADAS'}</button>
        ))}
      </div>
      <span className="lbl">Auxílio de frenagem (tecla F na corrida)</span>
      <div className="seg">
        {[true, false].map((v) => (
          <button type="button" key={String(v)} className={settings.brakeAssist === v ? 'on' : ''} onClick={() => onChange({ ...settings, brakeAssist: v })}>{v ? 'LIGADO' : 'DESLIGADO'}</button>
        ))}
      </div>
      <span className="lbl">Vibração (celular)</span>
      <div className="seg">
        {[true, false].map((v) => (
          <button type="button" key={String(v)} className={settings.vibration === v ? 'on' : ''} onClick={() => onChange({ ...settings, vibration: v })}>{v ? 'LIGADA' : 'DESLIGADA'}</button>
        ))}
      </div>
      <span className="lbl">Gravidade</span>
      <div className="seg">
        {GRAVITIES.map((g) => (
          <button type="button" key={g.id} className={Math.abs(settings.gravity - g.g) < 0.01 ? 'on' : ''} onClick={() => onChange({ ...settings, gravity: g.g })}>{g.label}</button>
        ))}
      </div>
      <span className="lbl">Som</span>
      <div className="vol">
        <button type="button" className="icon" onClick={() => onChange({ ...settings, sound: !settings.sound })} aria-label="Som">
          {settings.sound ? <Volume2 size={20} /> : <VolumeX size={20} />}
        </button>
        <input type="range" min={0} max={1} step={0.05} value={settings.volume} disabled={!settings.sound}
          onChange={(e) => onChange({ ...settings, volume: Number(e.target.value) })} aria-label="Volume" />
      </div>
    </div>
  );
}
