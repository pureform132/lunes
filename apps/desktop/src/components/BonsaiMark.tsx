import type { SVGProps } from 'react';

/**
 * Bonsái en maceta de cerámica, pixel-art en SVG.
 *
 * Rejilla lógica de 24×24 celdas sobre un viewBox de 48×48: cada celda son
 * rectángulos de 2–4 unidades sin curvas (`shape-rendering="crispEdges"`).
 * Los colores salen de tokens de `tokens.css` para que el bonsái se adapte al
 * tema washi (claro) y al ciruela nocturno (oscuro) sin duplicar el dibujo.
 */
export interface BonsaiMarkProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  /** Lado del cuadrado en px (la rejilla base es de 48×48). */
  size?: number;
  /** Texto accesible; si se omite, el icono es decorativo (`aria-hidden`). */
  title?: string;
}

interface BonsaiTone {
  fill: string;
  rects: ReadonlyArray<readonly [number, number, number, number]>;
}

const BONSAI_TONES: readonly BonsaiTone[] = [
  {
    fill: 'var(--moss-dark)',
    rects: [[30, 16, 2, 2], [36, 16, 2, 2], [8, 18, 2, 2], [14, 18, 2, 2]],
  },
  {
    fill: 'var(--moss-deep)',
    rects: [[32, 10, 2, 2], [38, 10, 2, 2], [8, 12, 2, 2], [14, 12, 2, 2], [30, 12, 2, 2], [40, 12, 2, 2], [6, 14, 2, 2], [30, 14, 4, 2], [38, 14, 4, 2], [6, 16, 4, 2], [14, 16, 4, 2], [32, 16, 4, 2], [10, 18, 4, 2], [18, 28, 2, 2], [26, 28, 2, 2]],
  },
  {
    fill: 'var(--moss)',
    rects: [[32, 12, 2, 2], [38, 12, 2, 2], [8, 14, 2, 2], [16, 14, 2, 2], [34, 14, 2, 2], [12, 16, 2, 2], [16, 28, 2, 2], [28, 28, 2, 2]],
  },
  {
    fill: 'var(--wood-dark)',
    rects: [[24, 18, 4, 2], [32, 18, 2, 2], [16, 20, 2, 2], [24, 20, 2, 2], [26, 22, 2, 2], [26, 24, 2, 2], [24, 26, 2, 2], [24, 28, 2, 2], [14, 28, 2, 2], [30, 28, 4, 2]],
  },
  {
    fill: 'var(--wood)',
    rects: [[22, 18, 2, 2], [28, 18, 4, 2], [18, 20, 4, 2], [22, 20, 2, 2], [24, 22, 2, 2], [24, 24, 2, 2], [22, 26, 2, 2], [20, 28, 4, 2]],
  },
  {
    fill: 'var(--sakura-deep)',
    rects: [[18, 2, 4, 2], [22, 2, 4, 2], [26, 2, 4, 2], [14, 4, 4, 2], [30, 4, 2, 2], [12, 6, 2, 2], [32, 6, 2, 2], [12, 8, 2, 2], [32, 8, 2, 2], [16, 10, 2, 2], [30, 10, 2, 2], [18, 12, 4, 2], [22, 12, 4, 2], [26, 12, 4, 2]],
  },
  {
    fill: 'var(--sakura)',
    rects: [[18, 4, 2, 2], [28, 4, 2, 2], [14, 6, 4, 2], [28, 6, 4, 2], [14, 8, 4, 2], [18, 8, 2, 2], [26, 8, 4, 2], [30, 8, 2, 2], [18, 10, 4, 2], [22, 10, 4, 2], [26, 10, 4, 2], [34, 10, 2, 2], [10, 12, 2, 2], [34, 12, 2, 2], [12, 14, 2, 2], [36, 14, 2, 2], [10, 16, 2, 2]],
  },
  {
    fill: 'var(--sakura-soft)',
    rects: [[20, 4, 4, 2], [24, 4, 4, 2], [18, 6, 4, 2], [22, 6, 4, 2], [26, 6, 2, 2], [20, 8, 4, 2], [24, 8, 2, 2], [36, 10, 2, 2], [12, 12, 2, 2], [36, 12, 2, 2], [10, 14, 2, 2], [14, 14, 2, 2], [44, 12, 2, 2], [4, 20, 2, 2], [44, 24, 2, 2]],
  },
  {
    fill: 'var(--ceramic-shade)',
    rects: [[10, 30, 2, 2], [36, 30, 2, 2], [10, 32, 2, 2], [36, 32, 2, 2], [12, 34, 2, 2], [34, 34, 2, 2], [12, 36, 2, 2], [32, 36, 4, 2], [14, 38, 2, 2], [28, 38, 4, 2], [32, 38, 2, 2], [14, 40, 4, 2], [18, 40, 4, 2], [22, 40, 4, 2], [26, 40, 4, 2], [30, 40, 4, 2], [16, 42, 4, 2], [28, 42, 4, 2]],
  },
  {
    fill: 'var(--ceramic)',
    rects: [[12, 32, 4, 2], [16, 32, 4, 2], [20, 32, 4, 2], [24, 32, 4, 2], [28, 32, 4, 2], [32, 32, 4, 2], [24, 34, 4, 2], [28, 34, 4, 2], [32, 34, 2, 2], [14, 36, 2, 2], [20, 36, 4, 2], [24, 36, 4, 2], [28, 36, 4, 2], [16, 38, 4, 2], [20, 38, 4, 2], [24, 38, 4, 2]],
  },
  {
    fill: 'var(--ceramic-light)',
    rects: [[12, 30, 4, 2], [16, 30, 4, 2], [20, 30, 4, 2], [24, 30, 4, 2], [28, 30, 4, 2], [32, 30, 4, 2], [14, 34, 4, 2], [18, 34, 4, 2], [22, 34, 2, 2], [16, 36, 4, 2]],
  },
  {
    fill: 'var(--ink-20)',
    rects: [[12, 44, 4, 2], [16, 44, 4, 2], [20, 44, 4, 2], [24, 44, 4, 2], [28, 44, 4, 2], [32, 44, 4, 2]],
  },
];

export function BonsaiMark({ size = 48, title, className = '', ...rest }: BonsaiMarkProps) {
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={`bonsai-mark ${className}`.trim()}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {BONSAI_TONES.map((tone) => (
        <g key={tone.fill} fill={tone.fill}>
          {tone.rects.map(([x, y, width, height], index) => (
            <rect key={index} x={x} y={y} width={width} height={height} />
          ))}
        </g>
      ))}
    </svg>
  );
}
