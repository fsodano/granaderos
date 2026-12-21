'use client';
import type { BattleSnapshot } from '../../../../packages/game/public/compatibility-types.ts';

import { useState } from 'react';
import { OUTFITS } from '../../../../packages/game/public/game-runtime-api.ts';
import { sitePath } from '../../lib/site-path';
import Battlefield from '../Battlefield';
import { createRendererSandboxBattle } from '../renderer-sandbox/fixtures';
import './review.css';

const scenes = [
  { id: 'characters', name: 'Personajes' },
  { id: 'postures', name: 'Posturas' },
  { id: 'combat', name: 'Armas' },
  { id: 'terrain-detail', name: 'Terreno' },
  { id: 'furnishings-detail', name: 'Mobiliario' },
] as const;
const bodySlots = ['headwear', 'outfit', 'legwear'] as const;
type BodySlot = (typeof bodySlots)[number];
const slotNames: Record<BodySlot, string> = {
  headwear: 'Sombrero',
  outfit: 'Prenda',
  legwear: 'Pantalón',
};
/** What hired mercs wear in the campaign; the review must show the same layer. */
const mercenaryOutfit: Record<BodySlot, string> = {
  headwear: 'hat',
  outfit: 'poncho',
  legwear: 'trousers',
};

/** Worn garments are the layer the game shows on mercs. Set them on every
 * sandbox body so the first rendered view matches the selected outfit. */
function dress(battle: BattleSnapshot, worn: Record<BodySlot, string>): BattleSnapshot {
  for (const unit of battle.units ?? []) {
    for (const slot of bodySlots) {
      const outfit = worn[slot],
        definition = OUTFITS[outfit];
      unit[slot] =
        outfit && definition
          ? { kind: 'outfit', outfit, count: 1, weight: definition.weight, condition: 100 }
          : null;
    }
  }
  return battle;
}

/** Compact review surface; all orders and presentation use the real battlefield. */
export default function GraphicsReview() {
  const [scene, setScene] = useState('characters');
  const [stance, setStance] = useState('standing');
  const [gear, setGear] = useState('family');
  const [facing, setFacing] = useState('3');
  const [worn, setWorn] = useState<Record<BodySlot, string>>(mercenaryOutfit);
  const [version, setVersion] = useState(0);
  const [battle, setBattle] = useState<BattleSnapshot>(() =>
    dress(createRendererSandboxBattle('characters'), mercenaryOutfit),
  );
  function reset(
    id: string,
    nextStance = stance,
    nextGear = gear,
    nextFacing = facing,
    nextWorn = worn,
  ) {
    setScene(id);
    setStance(nextStance);
    setGear(nextGear);
    setFacing(nextFacing);
    setWorn(nextWorn);
    setBattle(
      dress(
        createRendererSandboxBattle(
          id === 'characters' ? `characters:${nextStance}:${nextGear}:${nextFacing}` : id,
        ),
        nextWorn,
      ),
    );
    setVersion((value) => value + 1);
  }
  return (
    <main className="game-shell graphics-review">
      <nav aria-label="Revisión gráfica">
        <strong>Revisión gráfica</strong>
        {scenes.map((item) => (
          <button
            className="line-button"
            key={item.id}
            aria-pressed={scene === item.id}
            onClick={() => reset(item.id)}
          >
            {item.name}
          </button>
        ))}
        <button className="line-button" onClick={() => reset(scene)}>
          Reiniciar
        </button>
        <a href={sitePath('/renderer-sandbox')}>Más escenas</a>
        {scene === 'characters' && (
          <>
            <label>
              Postura{' '}
              <select
                aria-label="Postura de los personajes"
                value={stance}
                onChange={(event) => reset(scene, event.target.value)}
              >
                <option value="standing">De pie</option>
                <option value="crouched">Agachados</option>
                <option value="prone">Cuerpo a tierra</option>
              </select>
            </label>
            <label>
              Equipo{' '}
              <select
                aria-label="Equipo de los personajes"
                value={gear}
                onChange={(event) => reset(scene, stance, event.target.value)}
              >
                <option value="family">Por familia</option>
                <option value="unarmed">Sin arma</option>
                <option value="rifle">Fusil</option>
                <option value="pistol">Pistola</option>
                <option value="sabre">Sable</option>
                <option value="knife">Cuchillo</option>
                <option value="paired-pistols">Dos pistolas</option>
              </select>
            </label>
            {bodySlots.map((slot) => (
              <label key={slot}>
                {slotNames[slot]}{' '}
                <select
                  aria-label={`Vestimenta: ${slotNames[slot]}`}
                  value={worn[slot]}
                  onChange={(event) =>
                    reset(scene, stance, gear, facing, { ...worn, [slot]: event.target.value })
                  }
                >
                  <option value="">Nada</option>
                  {Object.entries(OUTFITS)
                    .filter(([, definition]) => definition.slot === slot)
                    .map(([id, definition]) => (
                      <option key={id} value={id}>
                        {definition.name}
                      </option>
                    ))}
                </select>
              </label>
            ))}
            <label>
              Vista{' '}
              <select
                aria-label="Vista de los personajes"
                value={facing}
                onChange={(event) => reset(scene, stance, gear, event.target.value)}
              >
                <option value="3">Frente</option>
                <option value="5">Perfil</option>
                <option value="7">Espalda</option>
              </select>
            </label>
          </>
        )}
      </nav>
      <Battlefield
        key={version}
        battle={battle}
        onChange={(next) => {
          setBattle(next);
          return next;
        }}
        onFinish={() => {}}
      />
    </main>
  );
}
