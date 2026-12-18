import assert from 'node:assert/strict';
import test from 'node:test';
import { present } from './assert-present.ts';
import { loadCampaignRegistry, loadInstalledCampaign } from '../apps/web/lib/campaign-library.ts';
import { campaignFetch } from './campaign-library-fixture.ts';
import { initialCampaign, dispatchCampaign, rosterFor } from '../packages/game/campaign.js';
import { completeTestTravel } from './campaign-test-helpers.ts';
import { isContractOperative } from '../packages/game/public/game-runtime-api.ts';
import { createBattle } from '../packages/game/tactical.js';
import { enterSector } from '../packages/game/world.js';
import { approachNPC } from './approach-npc.ts';
import { encodeSave, decodeSave } from '../packages/game/save.ts';

// The last chapter needs every sector, no live enemy group, and San Martín in
// the force. This reaches that final state through the actual orders:
// recruiting a squad, marching to Mendoza, and recruiting San Martín in his
// encounter, then clearing the remaining strategic conditions.
void test('the historical campaign reaches its victory state and ending', async () => {
  const entries = await loadCampaignRegistry({ reader: campaignFetch });
  const loaded = await loadInstalledCampaign(present(entries[0]), { reader: campaignFetch });
  let s = initialCampaign(1812, loaded.content);
  const order = (action: Parameters<typeof dispatchCampaign>[1]) => {
    const next = dispatchCampaign(s, action);
    assert.equal(next.lastError, null, `${action.type}: ${next.lastError ?? ''}`);
    s = next;
    return next;
  };
  // Start from the final chapter with the map already secured; the encounter
  // and the completion order below are the real ones.
  s.phase = 4;
  for (const sector of Object.values(s.sectors)) {
    sector.owner = 'patriot';
  }
  s.resources.treasury = 2_000_000;
  for (const operative of rosterFor(s)
    .filter((o) => isContractOperative(s, o) && o.marksmanship >= 75)
    .slice(0, 4)) {
    order({ type: 'recruitCombatant', id: operative.id, term: 'week', destination: 'retiro' });
  }
  s = completeTestTravel(s, { sector: 'mendoza' });
  order({ type: 'visitSector', sector: 'mendoza' });
  const request = {
    ...present(s.sectorEntryRequest),
    hour: s.hour,
    secondOfHour: s.secondOfHour ?? 0,
  };
  let battle = enterSector(request, s.sectorSnapshots['mendoza'] ?? null);
  const sanMartin = present(battle.npcs.find((n) => Number(n.operativeId) === 57));
  const unit = present(
    battle.units
      .filter((u) => u.side === 'player' && u.hp > 0)
      .sort((a, b) => (b.leadership ?? 0) - (a.leadership ?? 0))[0],
  );
  battle = approachNPC(battle, unit.id, sanMartin.id);
  s = order({
    type: 'talkNPC',
    npcId: sanMartin.id,
    unitId: unit.id,
    approach: 'recruit',
    term: 'day',
    sectorSession: battle,
  });
  assert.ok(s.forceRoster.includes(57), 'San Martín joins the force');
  const joined = present(s.sectorEntryRequest).squad.find((u) => u.id === 57);
  const record = present(
    createBattle([present(joined)], {
      width: battle.width,
      height: battle.height,
      enemies: [],
      exploration: true,
    }).units[0],
  );
  battle.npcs = battle.npcs.filter((n) => n.id !== sanMartin.id);
  battle.units.push({ ...record, x: sanMartin.x, y: sanMartin.y });
  s = order({
    type: 'leaveSector',
    battleId: request.id,
    sectorSession: battle,
    survivors: battle.units.filter((u) => u.side === 'player'),
  });
  s.blockade = false;
  s.enemyGroups = [];
  s = order({ type: 'wait', hours: 1 });
  assert.equal(s.completed, true);
  assert.equal(s.defeated, false);
  assert.ok(s.log.some((entry) => entry.text.includes('Campaña concluida')));
  assert.ok(s.log.some((entry) => entry.text.includes('Hemos preparado el camino')));
  const restored = decodeSave(encodeSave(s, null)).campaign;
  assert.equal(restored.completed, true);
});
