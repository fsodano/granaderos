import { present } from './assert-present.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { initialCampaign } from './legacy-campaign-fixture.ts';
import { dispatchCampaign } from '../packages/game/campaign.js';
import { advanceCampaignWorld } from '../packages/game/military-remains.js';
import { visit, leave } from './local-contract-fixture.ts';

void test('a transferred auxiliary does not suffer condition changes in its archived departure sector', () => {
  let campaign = initialCampaign(12);
  present(campaign.sectors['retiro']).militia = [1, 0, 0];
  campaign = leave(visit(campaign));
  const militiaId = present(present(campaign.garrisons['retiro'])[0]).id;
  const field = campaign.sectorSnapshots['retiro'];
  const archive = present(field).units.find((unit) => String(unit.id) === String(militiaId));
  present(archive).hp = 5;
  present(archive).bleeding = 1;
  present(archive).bandaged = 0;
  campaign = dispatchCampaign(campaign, {
    type: 'transferMilitia',
    from: 'retiro',
    to: 'buenos_aires',
    rank: 0,
    count: 1,
  });
  assert.equal(campaign.lastError, null);
  const beforeArchive = structuredClone(
    present(campaign.sectorSnapshots['retiro']).units.find(
      (unit) => String(unit.id) === String(militiaId),
    ),
  );
  const beforeCurrent = structuredClone(present(campaign.garrisons['buenos_aires'])[0]);
  campaign.hour += 1;
  advanceCampaignWorld(campaign);
  assert.deepEqual(
    present(campaign.sectorSnapshots['retiro']).units.find(
      (unit) => String(unit.id) === String(militiaId),
    ),
    beforeArchive,
  );
  assert.deepEqual(present(campaign.garrisons['buenos_aires'])[0], beforeCurrent);
  assert.equal(
    (present(campaign.sectorSnapshots['retiro']).deathHistory ?? []).some(
      (death) => String(death.actor.id) === String(militiaId),
    ),
    false,
  );
});

void test('saved wound clocks ahead of the world timeline resume without moving time backwards', () => {
  let campaign = initialCampaign(12);
  campaign = leave(visit(campaign));
  const field = present(campaign.sectorSnapshots['retiro']);
  const timeline = (field.startSeconds ?? 0) + (field.elapsedSeconds ?? 0);
  field.worldTimeline = { ...present(field.worldTimeline), currentSecond: timeline };
  // A snapshot saved mid-combat can carry clocks past its last world event.
  field.militaryConditionSecond = timeline + 100;
  field.residentConditionSecond = timeline + 100;
  field.residentRoutine = {
    startedAtSecond: timeline,
    advancedThroughSecond: timeline + 24,
  };
  campaign.hour += 1;
  advanceCampaignWorld(campaign);
  const resumed = present(campaign.sectorSnapshots['retiro']);
  assert.ok(present(resumed.militaryConditionSecond) >= timeline + 100);
  assert.ok(present(resumed.residentConditionSecond) >= timeline + 100);
  assert.ok(present(present(resumed.residentRoutine).advancedThroughSecond) >= timeline + 100);
});
