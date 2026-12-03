import type { JSX } from 'react';
import { useGame } from '../gameContext.ts';
import { formatAge, formatGameDate } from '../format.ts';
import { EmptyState, Panel } from './ui.tsx';

/**
 * Flux minimal des textes générés hors tick. Quand le LLM est éteint, le
 * composant ne rend rien : l'interface reste identique au Sprint 8.
 */
export function LlmFeed({
  kind,
  title,
  subtitle,
  emptyTitle,
  emptyText,
  limit = 8,
  className,
}: {
  kind: 'diplomacy' | 'news';
  title: string;
  subtitle: string;
  emptyTitle: string;
  emptyText: string;
  limit?: number;
  className?: string;
}): JSX.Element | null {
  const { view } = useGame();
  const state = view.llm;
  if (state === undefined || !state.enabled) return null;
  const messages = (kind === 'diplomacy' ? state.diplomacy : state.news).slice(0, limit);
  return (
    <Panel title={title} subtitle={subtitle} className={className}>
      {messages.length === 0 ? (
        <EmptyState title={emptyTitle} icon="reports">{emptyText}</EmptyState>
      ) : (
        <div className="timeline">
          {messages.map((message) => (
            <div className="timeline__item" key={message.key}>
              <span className="muted">{formatGameDate(message.atGameMs)}</span> · {message.text}{' '}
              <span className="small muted">
                ({formatAge(view.world.nowMs - message.atGameMs)}
                {message.source === 'fallback' ? ', repli déterministe' : ''})
              </span>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
