/**
 * Identidade Formula V8 (marca do jogo, original): três cortes de velocidade + "V8" em itálico
 * pesado dentro de um paralelogramo, e "FORMULA" espaçado em Michroma. Cores: vermelho-pistão
 * #ff3a12 → laranja V8 #ff7a1a sobre grafite.
 */
export function V8Mark({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <svg className={`v8mark ${className}`} viewBox="0 0 120 56" height={size} aria-hidden>
      <defs>
        <linearGradient id="v8g" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#ff2e12" /><stop offset="1" stopColor="#ff7a1a" />
        </linearGradient>
      </defs>
      <path d="M2 54 18 2h10L12 54z" fill="url(#v8g)" opacity=".55" />
      <path d="M16 54 32 2h10L26 54z" fill="url(#v8g)" opacity=".8" />
      <path d="M30 54 46 2h72l-16 52z" fill="url(#v8g)" />
      <text x="74" y="45" textAnchor="middle" fontFamily="'Barlow Condensed',sans-serif" fontStyle="italic" fontWeight="900" fontSize="50" fill="#fff" letterSpacing="-2">V8</text>
    </svg>
  );
}

export function Logo({ size = 28, sub = true }: { size?: number; sub?: boolean }) {
  return (
    <span className="fv8-logo" style={{ ['--s' as string]: `${size}px` }}>
      <V8Mark size={size} />
      <span className="fv8-word"><b>FORMULA</b>{sub && <small>CAMPEONATO MUNDIAL 2027</small>}</span>
    </span>
  );
}
