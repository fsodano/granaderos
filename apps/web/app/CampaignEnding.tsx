'use client';

import type { CampaignSnapshot } from '../../../packages/game/public/campaign-types.ts';
import {
  campaignEndingLines,
  campaignPresentation,
  campaignStory,
  historicalLossReason,
  mentorDispatch,
} from '../../../packages/game/public/game-runtime-api.ts';
import { campaignUI } from '../lib/campaign-ui';
import './campaign-ending.css';

export default function CampaignEnding({
  state: s,
  onDismiss,
  onMenu,
}: {
  state: CampaignSnapshot;
  onDismiss: () => void;
  onMenu?: (() => void) | undefined;
}) {
  const victory = s.completed && !s.defeated;
  const presentation = campaignPresentation(s),
    ui = campaignUI(s);
  const day = Math.floor(s.hour / 24) + 1;
  const sectors = Object.values(s.sectors),
    controlled = sectors.filter((sector) => sector.owner === 'patriot').length;
  const serving = s.forceRoster.filter((id) => s.characters[id]?.alive).length;
  const text = victory
    ? (campaignStory(s)?.victory ??
      ui.victoryText ??
      'Los objetivos de la campaña están cumplidos.')
    : (campaignStory(s)?.defeat ??
      historicalLossReason(s) ??
      'La campaña no puede continuar. Reuní una nueva fuerza desde el cuartel o empezá otra campaña.');
  const speeches = campaignEndingLines(s),
    mentor = mentorDispatch(s)?.text ?? null,
    lines = speeches.length ? speeches : mentor ? [mentor] : [];
  return (
    <dialog
      className="campaign-ending"
      open
      aria-modal="true"
      aria-labelledby="campaign-ending-title"
    >
      <article className="campaign-ending-card">
        <p className="eyebrow">
          {victory ? 'CAMPAÑA CONCLUIDA' : 'CAMPAÑA TERMINADA'} · DÍA {day}
        </p>
        <h2 id="campaign-ending-title">
          {victory ? 'La independencia se conquista' : 'El ejército debe reorganizarse'}
        </h2>
        <p className="campaign-ending-lead">{text}</p>
        <dl className="campaign-ending-record">
          <div>
            <dt>Sectores bajo control</dt>
            <dd>
              {controlled} de {sectors.length}
            </dd>
          </div>
          <div>
            <dt>Combatientes en servicio</dt>
            <dd>{serving}</dd>
          </div>
          <div>
            <dt>Fondos</dt>
            <dd>{s.resources.treasury.toLocaleString('es-AR')} pesos</dd>
          </div>
        </dl>
        {lines.length > 0 && (
          <ul className="campaign-ending-voices">
            {lines.map((line) => (
              <li key={line}>
                <blockquote>{line}</blockquote>
              </li>
            ))}
          </ul>
        )}
        <p className="campaign-ending-signature">
          {presentation.footer ?? 'PROVINCIAS UNIDAS DEL RÍO DE LA PLATA'}
        </p>
        <div className="campaign-ending-actions">
          <button className="gold-button" onClick={onDismiss}>
            Seguir administrando
          </button>
          {onMenu && (
            <button className="line-button" onClick={onMenu}>
              Volver al menú
            </button>
          )}
        </div>
      </article>
    </dialog>
  );
}
