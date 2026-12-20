'use client';

import type {
  BattleUnit,
  GroupMovementReport,
  TacticalPoint,
} from '../../../packages/game/public/compatibility-types.ts';
import type { GroupMovePreview } from '../lib/battle-preview';

type Props = {
  members: Pick<BattleUnit, 'id' | 'name'>[];
  anchorId?: string | undefined;
  available?: boolean;
  candidates?: string[];
  preview?: GroupMovePreview | null | undefined;
  previewOpen?: boolean;
  previewWorking?: boolean;
  onPreviewOpenChange?: (open: boolean) => void;
  report?: (GroupMovementReport & { names: Record<string, string> }) | null | undefined;
  busy: boolean;
  onAddAll?: () => void;
  onRemove: (id: string) => void;
  onClear: () => void;
};
const cell = (point: TacticalPoint | null | undefined) =>
  point ? `${String.fromCharCode(65 + point.y)}${point.x + 1}` : 'sin destino';

export default function JA2GroupMovePanel({
  members,
  anchorId,
  available = false,
  candidates = [],
  preview,
  previewOpen,
  previewWorking = false,
  onPreviewOpenChange,
  report,
  busy,
  onAddAll,
  onRemove,
  onClear,
}: Props) {
  const memberIds = new Set(members.map((member) => member.id)),
    missing = candidates.filter((id) => !memberIds.has(id)),
    canAddAll = Boolean(available && onAddAll && missing.length);
  if (!members.length && !report && !canAddAll) {
    return null;
  }
  const name = (id: string) =>
    members.find((member) => member.id === id)?.name || report?.names?.[id] || id;
  return (
    <section className="ja2-group-move" aria-label="Movimiento del grupo">
      {available && (
        <span>
          Marcha en grupo: Mayús+clic suma o quita combatientes. Una casilla libre mueve el grupo.
        </span>
      )}
      {canAddAll && (
        <button className="line-button" disabled={busy} onClick={onAddAll}>
          Sumar todos los disponibles · {missing.length}
        </button>
      )}
      {members.length > 0 && (
        <>
          <strong>Grupo · {members.length}</strong>
          <div className="ja2-group-members">
            {members.map((member) => (
              <button
                key={member.id}
                className="line-button"
                disabled={busy}
                aria-label={`Quitar a ${member.name} del grupo`}
                onClick={() => onRemove(member.id)}
              >
                {member.name}
                {member.id === anchorId ? ' · referencia' : ''} ×
              </button>
            ))}
          </div>
        </>
      )}
      {members.length > 0 && (
        <details
          className="ja2-group-preview"
          aria-label="Ruta del grupo"
          open={previewOpen}
          onToggle={(event) => onPreviewOpenChange?.(event.currentTarget.open)}
        >
          <summary>Ruta del grupo</summary>
          {previewWorking ? (
            <p>
              <output>Calculando rutas…</output>
            </p>
          ) : !preview ? (
            <p>Señalá una casilla libre para ver la ruta.</p>
          ) : !preview.ok ? (
            <p>{preview.reason}</p>
          ) : (
            <ul>
              {preview.members.map((member) => (
                <li key={member.unitId}>
                  {name(member.unitId)}:{' '}
                  {member.destination
                    ? `${cell(member.destination)} · ${member.path.length} pasos`
                    : member.reason}
                  {member.destination && member.reason ? ` · ${member.reason}` : ''}
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
      {report && (
        <div aria-live="polite" aria-atomic="true">
          <p>
            {report.reason ||
              (report.status === 'moving'
                ? 'El grupo está en marcha.'
                : 'El grupo alcanzó sus puestos.')}{' '}
            · {report.elapsedSeconds} s.
          </p>
          {report.status !== 'moving' &&
            report.members.some((member) => member.status !== 'arrived') && (
              <ul>
                {report.members
                  .filter((member) => member.status !== 'arrived')
                  .map((member) => (
                    <li key={member.unitId}>
                      {name(member.unitId)}: {member.reason}
                    </li>
                  ))}
              </ul>
            )}
        </div>
      )}
      {(members.length > 0 || report) && (
        <button className="line-button" disabled={busy} onClick={onClear}>
          {members.length ? 'Volver a órdenes individuales' : 'Cerrar parte de marcha'}
        </button>
      )}
    </section>
  );
}
