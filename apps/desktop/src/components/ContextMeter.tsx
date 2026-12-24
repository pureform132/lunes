import { formatTokenCount } from '../lib/format';

export const DEFAULT_CONTEXT_WINDOW = 1_048_576;

interface ContextMeterProps {
  tokens?: number;
  /** Tokens of the last request served from the provider's prompt cache. */
  cachedTokens?: number;
  contextWindow?: number;
  className?: string;
}

/**
 * Barra de contexto: ancho proporcional a `tokens / contextWindow`, en color
 * sakura, con el texto `12.3K / 1.0M · 3%` y, si el proveedor reportó caché,
 * `· caché 99%`. Sin sesión o sin tokens → 0 %.
 */
export function ContextMeter({
  tokens = 0,
  cachedTokens = 0,
  contextWindow = DEFAULT_CONTEXT_WINDOW,
  className = '',
}: ContextMeterProps) {
  const safeWindow = contextWindow > 0 ? contextWindow : DEFAULT_CONTEXT_WINDOW;
  const safeTokens = Math.max(0, Number.isFinite(tokens) ? tokens : 0);
  const safeCached = Math.max(0, Number.isFinite(cachedTokens) ? cachedTokens : 0);
  const ratio = Math.min(1, safeTokens / safeWindow);
  const percent = safeTokens <= 0 ? 0 : Math.max(0, Math.min(100, Math.round(ratio * 100)));
  const cachePercent = safeTokens > 0 && safeCached > 0 ? Math.round(Math.min(1, safeCached / safeTokens) * 100) : 0;
  const text = `${formatTokenCount(safeTokens)} / ${formatTokenCount(safeWindow)} · ${percent}%${cachePercent > 0 ? ` · caché ${cachePercent}%` : ''}`;

  return (
    <div
      className={`context-meter ${className}`.trim()}
      role="progressbar"
      aria-label="Uso de la ventana de contexto"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={text}
    >
      <span className="context-meter-text">{text}</span>
      <span className="context-meter-track" aria-hidden="true">
        <span
          className="context-meter-fill"
          style={{ width: `${(ratio * 100).toFixed(2)}%` }}
        />
      </span>
    </div>
  );
}
