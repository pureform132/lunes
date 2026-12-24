import { useEffect, useRef } from 'react';
import type { EffortLevel } from '../lib/types';
import { Icon } from './Icons';

export interface EffortPickerProps {
  effort: string | null;
  levels: EffortLevel[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (effort: string | null) => void | Promise<void>;
}

/** Reasoning effort selector ("effort" / "variants"): sends reasoning_effort to the model. */
export function EffortPicker({ effort, levels, open, onOpenChange, onSelect }: EffortPickerProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const current = levels.find((level) => level.id === effort);
  const currentLabel = current?.label ?? 'Por defecto';

  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (event: MouseEvent): void => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) onOpenChange(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onOpenChange(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onOpenChange]);

  const choose = (value: string | null): void => {
    onOpenChange(false);
    void onSelect(value);
  };

  return (
    <div className={`effort-picker ${open ? 'is-open' : ''}`.trim()} ref={wrapRef}>
      <button
        type="button"
        className="effort-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Esfuerzo de razonamiento · actual: ${currentLabel}`}
        title="Cambiar el effort del modelo (reasoning_effort)"
        onClick={() => onOpenChange(!open)}
      >
        <span className="effort-glyph" aria-hidden="true">
          ✧
        </span>
        <span className="effort-button-label">Esfuerzo</span>
        <span className="effort-button-value">{currentLabel}</span>
        <Icon name="chevronDown" size={12} className="effort-chevron" />
      </button>
      {open ? (
        <div className="effort-popover" role="listbox" aria-label="Esfuerzo de razonamiento">
          <div className="effort-popover-head">
            <strong>Effort</strong>
            <span>se envía como reasoning_effort</span>
          </div>
          <button
            type="button"
            role="option"
            aria-selected={!effort}
            className={`effort-option ${!effort ? 'is-active' : ''}`.trim()}
            onClick={() => choose(null)}
          >
            <span className="effort-option-check" aria-hidden="true">
              {!effort ? '❀' : '○'}
            </span>
            <span className="effort-option-copy">
              <span className="effort-option-name">Por defecto</span>
              <span className="effort-option-desc">No se envía reasoning_effort: el proveedor decide.</span>
            </span>
          </button>
          {levels.map((level) => (
            <button
              key={level.id}
              type="button"
              role="option"
              aria-selected={effort === level.id}
              className={`effort-option ${effort === level.id ? 'is-active' : ''}`.trim()}
              onClick={() => choose(level.id)}
            >
              <span className="effort-option-check" aria-hidden="true">
                {effort === level.id ? '❀' : '○'}
              </span>
              <span className="effort-option-copy">
                <span className="effort-option-name">
                  {level.label} <code>{level.id}</code>
                </span>
                <span className="effort-option-desc">{level.description}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
