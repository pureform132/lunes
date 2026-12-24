import { useEffect, useState } from 'react';
import { appStore, useClient } from '../store/app-store';
import { useResource } from '../lib/use-resource';
import { useLunesEvents } from '../lib/sse';
import type { PermissionModeInfo, PermissionRequest, PermissionRule } from '../lib/types';
import { timeAgo } from '../lib/format';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
} from '../components/ui';
import { Icon } from '../components/Icons';
import '../styles/permissions.css';

function ruleAction(rule: PermissionRule): 'allow' | 'ask' | 'deny' {
  const value = String(rule.action ?? 'ask').toLowerCase();
  if (value.includes('allow') || value === 'permitir') return 'allow';
  if (value.includes('deny') || value.includes('block') || value === 'denegar') return 'deny';
  return 'ask';
}

const ACTION_LABEL: Record<'allow' | 'ask' | 'deny', string> = {
  allow: 'Permitir',
  ask: 'Preguntar',
  deny: 'Denegar',
};

const ACTION_ICON = {
  allow: 'checkCircle',
  ask: 'clock',
  deny: 'lock',
} as const;

const FALLBACK_MODES: PermissionModeInfo[] = [
  { id: 'ask', label: 'Preguntar siempre', description: 'Pide confirmación en cada acción que no sea de solo lectura.' },
  { id: 'intermediate', label: 'Intermedio (solo los peligrosos)', description: 'Lecturas, ediciones y comandos normales se ejecutan; lo peligroso o externo pide confirmación.' },
  { id: 'full', label: 'Completos', description: 'Acceso completo: nunca pide confirmación.' },
];

export function PermissionsView() {
  const client = useClient();
  const resource = useResource((c) => c.permissions(), []);
  const [rules, setRules] = useState<PermissionRule[]>([]);
  const [pending, setPending] = useState<PermissionRequest[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modes, setModes] = useState<PermissionModeInfo[]>(FALLBACK_MODES);
  const [mode, setMode] = useState('intermediate');
  const [changingMode, setChangingMode] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void client
      .permissionMode()
      .then((payload) => {
        if (!alive) return;
        if (payload.modes.length > 0) setModes(payload.modes);
        setMode(payload.mode);
      })
      .catch(() => {
        // Servidor antiguo sin /api/permissions/mode: se conservan los modos por defecto.
      });
    return () => {
      alive = false;
    };
  }, [client]);

  const changeMode = async (next: string): Promise<void> => {
    if (next === mode || changingMode) return;
    setChangingMode(next);
    try {
      const result = await client.setPermissionMode(next);
      setMode(result.mode);
      appStore.toast('Modo de permisos', modes.find((item) => item.id === result.mode)?.label ?? result.mode);
    } catch (error) {
      appStore.toast('No se pudo cambiar el modo', error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setChangingMode(null);
    }
  };

  useEffect(() => {
    if (!resource.data) return;
    setRules(resource.data.rules);
    setPending(resource.data.pending);
  }, [resource.data]);

  useLunesEvents((event) => {
    if (event.type === 'permission.request') {
      const props = event.properties;
      const id = String(props.id ?? `req-${Date.now()}`);
      const request: PermissionRequest = {
        id,
        tool: String(props.tool ?? 'herramienta'),
        pattern: typeof props.pattern === 'string' ? props.pattern : undefined,
        description: typeof props.description === 'string' ? props.description : undefined,
        action: typeof props.action === 'string' ? props.action : 'ask',
        createdAt: typeof props.createdAt === 'string' ? props.createdAt : Date.now(),
      };
      setPending((previous) =>
        previous.some((item) => item.id === id) ? previous : [request, ...previous],
      );
    }
    if (event.type === 'permission.decided') {
      const id = typeof event.properties.id === 'string' ? event.properties.id : '';
      if (id) setPending((previous) => previous.filter((item) => item.id !== id));
    }
    if (event.type === 'permission.mode' && typeof event.properties.mode === 'string') {
      setMode(event.properties.mode);
    }
  });

  const decide = async (request: PermissionRequest, approved: boolean): Promise<void> => {
    setBusyId(request.id);
    try {
      await client.decidePermission(request.id, approved);
      setPending((previous) => previous.filter((item) => item.id !== request.id));
      appStore.toast(approved ? 'Permiso aprobado' : 'Permiso denegado', `${request.tool} · ${request.pattern ?? '*'}`);
    } catch (error) {
      appStore.toast('No se pudo registrar la decisión', error instanceof Error ? error.message : '', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const counts = {
    allow: rules.filter((rule) => ruleAction(rule) === 'allow').length,
    ask: rules.filter((rule) => ruleAction(rule) === 'ask').length,
    deny: rules.filter((rule) => ruleAction(rule) === 'deny').length,
  };

  return (
    <div className="view permissions-view">
      <PageHeader
        meta="Sistema"
        title="Permisos"
        description="Qué puede hacer Luna sin preguntar y qué decisiones te esperan ahora."
        actions={<Badge tone="outline">{rules.length} reglas</Badge>}
      />

      <section className="permission-modes card" aria-label="Modo de permisos">
        <header className="panel-head">
          <div>
            <h2>Modo de permisos</h2>
            <p>Cambia en caliente con un clic. Se aplica a todas las herramientas del agente.</p>
          </div>
          <Badge tone="accent">{modes.find((item) => item.id === mode)?.label ?? mode}</Badge>
        </header>
        <div className="permission-mode-grid">
          {modes.map((item) => {
            const active = item.id === mode;
            return (
              <button
                key={item.id}
                type="button"
                className={`permission-mode ${active ? 'is-active' : ''}`.trim()}
                aria-pressed={active}
                disabled={changingMode !== null}
                onClick={() => void changeMode(item.id)}
              >
                <span className="permission-mode-head">
                  <span className="permission-mode-glyph" aria-hidden="true">
                    {active ? '❀' : '○'}
                  </span>
                  <strong>{item.label}</strong>
                  {active ? <span className="permission-mode-now">activo</span> : null}
                </span>
                <span className="permission-mode-desc">{item.description}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="permission-summary">
        <span className="summary-chip summary-allow">
          <Icon name="checkCircle" size={13} /> {counts.allow}{' '}
          {counts.allow === 1 ? 'permitida' : 'permitidas'}
        </span>
        <span className="summary-chip summary-ask">
          <Icon name="clock" size={13} /> {counts.ask} {counts.ask === 1 ? 'pregunta' : 'preguntan'}
        </span>
        <span className="summary-chip summary-deny">
          <Icon name="lock" size={13} /> {counts.deny}{' '}
          {counts.deny === 1 ? 'denegada' : 'denegadas'}
        </span>
        <span className="summary-note">
          <Icon name="lock" size={12} />
          Solo lectura: las reglas se editan en la configuración del servidor.
        </span>
      </div>

      {resource.loading && rules.length === 0 ? (
        <div className="permissions-layout">
          <Skeleton className="skeleton-table" />
          <Skeleton className="skeleton-pending" />
        </div>
      ) : resource.error && rules.length === 0 ? (
        <ErrorState message={resource.error} onRetry={resource.reload} />
      ) : (
        <div className="permissions-layout">
          <section className="permission-rules card" aria-label="Reglas de permisos">
            <header className="panel-head">
              <div>
                <h2>Reglas por herramienta</h2>
                <p>Del servidor local. Se aplican en este orden.</p>
              </div>
              <span className="panel-count">{rules.length}</span>
            </header>
            {rules.length === 0 ? (
              <EmptyState
                icon="permissions"
                title="Sin reglas"
                description="El servidor no declaró reglas: todo pasará por la bandeja."
                compact
              />
            ) : (
              <div className="rules-table" role="table" aria-label="Reglas de permisos">
                <div className="rules-row rules-head" role="row">
                  <span role="columnheader">Herramienta</span>
                  <span role="columnheader">Patrón</span>
                  <span role="columnheader">Acción</span>
                </div>
                {rules.map((rule, index) => {
                  const action = ruleAction(rule);
                  const tool = String(rule.tool ?? (rule as Record<string, unknown>).name ?? 'todas');
                  const pattern = String(rule.pattern ?? (rule as Record<string, unknown>).match ?? '*');
                  return (
                    <div className="rules-row" role="row" key={`${tool}-${pattern}-${index}`}>
                      <span className="rule-tool" role="cell">
                        <Icon name="tool" size={13} />
                        {tool}
                      </span>
                      <span className="rule-pattern mono" role="cell" title={pattern}>
                        {pattern}
                      </span>
                      <span role="cell">
                        <span className={`action-pill action-${action}`}>
                          <Icon name={ACTION_ICON[action]} size={12} />
                          {ACTION_LABEL[action]}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="permission-tray card" aria-label="Solicitudes pendientes">
            <header className="panel-head">
              <div>
                <h2>Bandeja de solicitudes</h2>
                <p>Decisiones que Luna espera ahora mismo.</p>
              </div>
              <span className={`panel-count ${pending.length > 0 ? 'is-accent' : ''}`.trim()}>
                {pending.length}
              </span>
            </header>
            {pending.length === 0 ? (
              <EmptyState
                icon="checkCircle"
                title="Todo en orden"
                description="No hay solicitudes esperando. Las nuevas aparecerán aquí en vivo."
                compact
              />
            ) : (
              <div className="pending-list">
                {pending.map((request) => (
                  <article className="pending-card" key={request.id}>
                    <div className="pending-top">
                      <span className="pending-tool">
                        <Icon name="tool" size={13} />
                        {request.tool}
                      </span>
                      <span className="pending-time">{timeAgo(request.createdAt)}</span>
                    </div>
                    <p className="pending-pattern mono">{request.pattern ?? '*'}</p>
                    {request.description ? (
                      <p className="pending-description">{request.description}</p>
                    ) : null}
                    <div className="pending-foot">
                      <span className="pending-action">
                        <Icon name="clock" size={11} /> requiere decisión
                      </span>
                      <div className="pending-actions">
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Icon name="close" size={12} />}
                          loading={busyId === request.id}
                          onClick={() => void decide(request, false)}
                        >
                          Denegar
                        </Button>
                        <Button
                          size="sm"
                          variant="accent"
                          icon={<Icon name="check" size={13} />}
                          loading={busyId === request.id}
                          onClick={() => void decide(request, true)}
                        >
                          Aprobar
                        </Button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
