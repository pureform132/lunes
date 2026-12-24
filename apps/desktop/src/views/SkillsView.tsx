import { useEffect, useState } from 'react';
import { appStore, useClient } from '../store/app-store';
import { useResource } from '../lib/use-resource';
import type { Skill, SkillProposal } from '../lib/types';
import { timeAgo } from '../lib/format';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  PageHeader,
  Skeleton,
  Tabs,
} from '../components/ui';
import { Icon } from '../components/Icons';
import { RichText } from '../components/RichText';
import '../styles/skills.css';

export function SkillsView() {
  const client = useClient();
  const skillsResource = useResource((c) => c.skills(), []);
  const proposalsResource = useResource((c) => c.skillProposals(), []);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [proposals, setProposals] = useState<SkillProposal[]>([]);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [detail, setDetail] = useState<Skill | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'detail' | 'proposals'>('detail');
  const [discovering, setDiscovering] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (skillsResource.data) {
      setSkills(skillsResource.data);
      setSelectedName((current) => current ?? skillsResource.data?.[0]?.name ?? null);
    }
  }, [skillsResource.data]);

  useEffect(() => {
    if (proposalsResource.data) setProposals(proposalsResource.data);
  }, [proposalsResource.data]);

  useEffect(() => {
    if (!selectedName) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    client
      .skill(selectedName)
      .then((skill) => {
        if (!cancelled) setDetail(skill);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          appStore.toast('No se pudo cargar la skill', error instanceof Error ? error.message : '', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedName, client]);

  const filtered = skills.filter((skill) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return (
      skill.name.toLowerCase().includes(needle) ||
      (skill.description ?? '').toLowerCase().includes(needle)
    );
  });

  const discover = async (): Promise<void> => {
    setDiscovering(true);
    try {
      await client.discoverSkills();
      proposalsResource.reload();
      setTab('proposals');
      appStore.toast('Escaneo completado', 'Revisa las propuestas generadas.');
    } catch (error) {
      appStore.toast('No se pudo escanear', error instanceof Error ? error.message : '', 'error');
    } finally {
      setDiscovering(false);
    }
  };

  const decide = async (proposal: SkillProposal, approve: boolean): Promise<void> => {
    setBusyId(proposal.id);
    try {
      if (approve) await client.approveProposal(proposal.id);
      else await client.rejectProposal(proposal.id);
      setProposals((previous) => previous.filter((item) => item.id !== proposal.id));
      appStore.toast(
        approve ? 'Propuesta aprobada' : 'Propuesta rechazada',
        proposal.name ?? proposal.id,
      );
      if (approve) skillsResource.reload();
    } catch (error) {
      appStore.toast('No se pudo decidir', error instanceof Error ? error.message : '', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const copyContent = async (): Promise<void> => {
    if (!detail?.content) return;
    try {
      await navigator.clipboard.writeText(detail.content);
      appStore.toast('SKILL.md copiado');
    } catch {
      appStore.toast('El portapapeles no está disponible', undefined, 'error');
    }
  };

  return (
    <div className="view skills-view">
      <PageHeader
        meta="Sistema"
        title="Skills"
        description="Instrucciones reutilizables que Luna carga cuando la tarea encaja."
        actions={
          <Button
            variant="primary"
            icon={<Icon name="refresh" size={15} />}
            loading={discovering}
            onClick={() => void discover()}
          >
            Re-escanear
          </Button>
        }
      />

      <div className="skills-layout">
        <aside className="skills-list card" aria-label="Lista de skills">
          <div className="skills-list-head">
            <div>
              <h2>Biblioteca</h2>
              <p>{skills.length} skills · {skills.filter((skill) => skill.enabled).length} activas</p>
            </div>
            <Badge tone="neutral">{skills.length}</Badge>
          </div>
          <label className="search-field search-field-flat">
            <Icon name="search" size={14} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar skill"
              aria-label="Buscar skill"
            />
          </label>
          <div className="skills-list-items">
            {skillsResource.loading && skills.length === 0 ? (
              <>
                <Skeleton className="skeleton-skill" />
                <Skeleton className="skeleton-skill" />
                <Skeleton className="skeleton-skill" />
              </>
            ) : skillsResource.error && skills.length === 0 ? (
              <ErrorState message={skillsResource.error} onRetry={skillsResource.reload} />
            ) : filtered.length === 0 ? (
              <p className="skills-list-empty">Ninguna skill coincide.</p>
            ) : (
              filtered.map((skill) => (
                <button
                  key={skill.name}
                  type="button"
                  className={`skill-item ${selectedName === skill.name ? 'is-active' : ''}`.trim()}
                  onClick={() => {
                    setSelectedName(skill.name);
                    setTab('detail');
                  }}
                  aria-current={selectedName === skill.name ? 'true' : undefined}
                >
                  <span className={`skill-dot ${skill.enabled ? 'is-on' : ''}`.trim()} aria-hidden="true" />
                  <span className="skill-item-copy">
                    <span className="skill-item-name">{skill.name}</span>
                    <span className="skill-item-description">{skill.description ?? 'Sin descripción'}</span>
                    <span className="skill-item-meta">
                      <span>v{skill.version ?? '0.0.0'}</span>
                      <span className="meta-sep" />
                      <span>{skill.uses ?? 0} usos</span>
                      {!skill.enabled ? (
                        <>
                          <span className="meta-sep" />
                          <span>inactiva</span>
                        </>
                      ) : null}
                    </span>
                  </span>
                  <Icon name="chevronRight" size={14} className="skill-item-chevron" />
                </button>
              ))
            )}
          </div>
          <div className="skills-list-foot">
            <span className="status-dot" />
            <span>Las skills se descubren en el workspace del servidor.</span>
          </div>
        </aside>

        <section className="skill-detail card" aria-label="Detalle de la skill">
          <div className="skill-detail-tabs">
            <Tabs
              value={tab}
              onChange={setTab}
              items={[
                { value: 'detail', label: 'SKILL.md' },
                { value: 'proposals', label: 'Propuestas', count: proposals.length },
              ]}
            />
            {tab === 'detail' && detail?.content ? (
              <IconButton
                icon={<Icon name="copy" size={14} />}
                label="Copiar SKILL.md"
                size="sm"
                onClick={() => void copyContent()}
              />
            ) : null}
          </div>

          {tab === 'proposals' ? (
            <div className="proposals">
              {proposals.length === 0 ? (
                <EmptyState
                  icon="spark"
                  title="No hay propuestas pendientes"
                  description="Cuando el servidor detecte patrones repetidos propondrá skills nuevas aquí."
                  action={
                    <Button variant="secondary" size="sm" onClick={() => void discover()}>
                      Buscar ahora
                    </Button>
                  }
                />
              ) : (
                proposals.map((proposal) => (
                  <article className="proposal-card" key={proposal.id}>
                    <div className="proposal-head">
                      <div>
                        <h3>{proposal.name ?? proposal.id}</h3>
                        <p>{proposal.description ?? 'Sin descripción'}</p>
                      </div>
                      <Badge tone="accent" dot>
                        pendiente
                      </Badge>
                    </div>
                    <div className="proposal-meta">
                      <span className="mono">{proposal.id}</span>
                      <span className="meta-sep" />
                      <span>{timeAgo(proposal.createdAt)}</span>
                    </div>
                    {proposal.content ? (
                      <details className="proposal-content">
                        <summary>
                          Ver contenido propuesto
                          <Icon name="chevronDown" size={13} />
                        </summary>
                        <pre>{proposal.content}</pre>
                      </details>
                    ) : null}
                    <div className="proposal-actions">
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Icon name="close" size={12} />}
                        loading={busyId === proposal.id}
                        onClick={() => void decide(proposal, false)}
                      >
                        Rechazar
                      </Button>
                      <Button
                        size="sm"
                        variant="accent"
                        icon={<Icon name="check" size={13} />}
                        loading={busyId === proposal.id}
                        onClick={() => void decide(proposal, true)}
                      >
                        Aprobar
                      </Button>
                    </div>
                  </article>
                ))
              )}
            </div>
          ) : detailLoading ? (
            <div className="skill-content-loading">
              <Skeleton className="skeleton-line skeleton-line-lg" />
              <Skeleton className="skeleton-line" />
              <Skeleton className="skeleton-line" />
              <Skeleton className="skeleton-line skeleton-line-sm" />
            </div>
          ) : !detail ? (
            <EmptyState
              icon="skills"
              title="Elige una skill"
              description="Selecciona una skill de la biblioteca para leer su SKILL.md."
            />
          ) : (
            <div className="skill-content-wrap">
              <header className="skill-detail-head">
                <div className="skill-detail-title-row">
                  <h2>{detail.name}</h2>
                  <Badge tone={detail.enabled ? 'accent' : 'neutral'} dot>
                    {detail.enabled ? 'activa' : 'inactiva'}
                  </Badge>
                </div>
                <p>{detail.description ?? 'Sin descripción'}</p>
                <div className="skill-detail-meta">
                  <span>v{detail.version ?? '0.0.0'}</span>
                  <span className="meta-sep" />
                  <span>{detail.uses ?? 0} usos</span>
                  {detail.path ? (
                    <>
                      <span className="meta-sep" />
                      <span className="mono">{detail.path}</span>
                    </>
                  ) : null}
                  {detail.updatedAt ? (
                    <>
                      <span className="meta-sep" />
                      <span>actualizada {timeAgo(detail.updatedAt)}</span>
                    </>
                  ) : null}
                </div>
              </header>
              <div className="skill-content">
                {detail.content ? (
                  <RichText text={detail.content.replace(/^#\s+[^\n]*\n+/, '')} />
                ) : (
                  <p className="skill-content-empty">Esta skill no expone contenido SKILL.md.</p>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
