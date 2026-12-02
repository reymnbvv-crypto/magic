import { createCombat, costFor } from "../combat/core.js";
import { createEnemyBrain } from "../combat/enemy-ai.js";

export const court = {
  width: 24,
  height: 16,
  left: 1.0,
  right: 23.0,
  top: 1.6,
  bottom: 14.4,
  solids: [
    { x: 7.5, y: 5.6, r: 0.68 },
    { x: 16.5, y: 10.4, r: 0.68 },
  ],
};
export const basic = ["sun_orb", "field"];
export const choices = ["star", "ward", "guide", "scatter"];
export const playable = [...basic, "star", "ward", "guide"];
export const initialBuild = ["star", "ward"];

export function buildBudget(data, chosen) {
  const nodes = data.learning.nodes;
  const points = chosen.reduce((sum, key) => sum + nodes.find((n) => n.id === key).points, 0);
  const slots = chosen.reduce((sum, key) => sum + (data.spells[key]?.poolUnits || 0), 0);
  const p = data.rules.progression;
  return {
    points,
    slots,
    maxPoints: p.startingPoints,
    maxSlots: p.capacityByLevel[0].units,
    valid: points <= p.startingPoints && slots <= p.capacityByLevel[0].units,
  };
}

export function makeDuel(data, config) {
  const p = data.rules.player;
  const template = data.rules.enemies.find((e) => e.id === config.enemy);
  const region = data.rules.world.regions.find((r) => r.id === config.region);
  const player = {
    id: "player",
    x: 7.4,
    y: 8.7,
    r: p.bodyRadiusM,
    facing: -0.13,
    maxHp: p.healthAtLevel1 + (config.level - 1) * p.healthPerLevel,
    maxMana: p.manaAtLevel1 + (config.level - 1) * p.manaPerLevel,
    efficiency: p.efficiencyAtLevel1 + (config.level - 1) * p.efficiencyPerLevel,
    moveMps: p.moveMps,
    spells: [...basic, ...config.build.filter((id) => id !== "scatter")],
    uses: config.uses,
  };
  const enemy = {
    ...template,
    x: 16.6,
    y: 7.3,
    r: p.bodyRadiusM,
    facing: Math.PI,
    maxHp: Math.round(template.health * region.enemyVitalityScale),
    maxMana: Math.round(template.mana * region.enemyVitalityScale),
    uses: Object.fromEntries(template.spells.map((id) => [id, region.enemyStartingUses])),
  };
  const s = createCombat(data, court, player, enemy);
  s.brain = createEnemyBrain(enemy);
  s.exhaustedSince = null;
  return s;
}

// A mutual exhaustion draw belongs to this arena, not to an RPG encounter.
export function judgeExhaustion(s) {
  const exhausted = s.actors.every((a) => !a.cast && a.mana < costFor(s, a, "sun_orb"));
  if (!exhausted || s.balls.length || s.stars.some((o) => o.live)) s.exhaustedSince = null;
  else s.exhaustedSince ??= s.time;
  if (!s.result && s.exhaustedSince !== null && s.time - s.exhaustedSince >= 3) s.result = "spent";
}
