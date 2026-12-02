import { createCombat, costFor, manaCost } from "../combat/core.js";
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
export const initialBuild = ["star", "ward"];

export function loadoutChoices(data) {
  return [...Object.keys(data.spells).filter(key => data.spells[key].tier === "advanced"), "scatter"];
}

export function buildBudget(data, chosen, { level = 1, debug = false } = {}) {
  const allowed = loadoutChoices(data);
  const validKeys = new Set(chosen).size === chosen.length && chosen.every(key => allowed.includes(key));
  const points = chosen.reduce((sum, key) => sum + (data.learning.nodes.find(n => n.id === key)?.points ?? 0), 0);
  const slots = chosen.reduce((sum, key) => sum + (data.spells[key]?.poolUnits || 0), 0);
  const p = data.rules.progression;
  const maxSlots = Math.max(...p.capacityByLevel.filter(row => row.level <= level).map(row => row.units));
  const maxPoints = p.startingPoints + (level - 1) * p.pointsPerLevelUp;
  return {
    points, slots, maxPoints, maxSlots,
    valid: validKeys && slots <= maxSlots && (debug || points <= maxPoints),
  };
}

export function makeDuel(data, config) {
  if (!buildBudget(data, config.build, config).valid) throw new Error("配招超出本場容量或含有未知術式");
  const basic = data.learning.startingSpells;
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
  const testSpell = config.debug && data.spells[config.testSpell] ? config.testSpell : null;
  const enemySpells = testSpell ? [...new Set([...basic, testSpell])] : template.spells;
  const enemy = {
    ...template,
    testSpell, spells: enemySpells,
    x: 16.6,
    y: 7.3,
    r: p.bodyRadiusM,
    facing: Math.PI,
    maxHp: Math.round(template.health * region.enemyVitalityScale),
    maxMana: Math.round(template.mana * region.enemyVitalityScale),
    uses: Object.fromEntries(enemySpells.map((id) => [id, region.enemyStartingUses])),
  };
  const s = createCombat(data, court, player, enemy);
  s.brain = createEnemyBrain(enemy);
  s.exhaustedSince = null;
  return s;
}

// A mutual exhaustion draw belongs to this arena, not to an RPG encounter.
export function judgeExhaustion(s) {
  const pending = s.freeze || s.balls.length || s.meteors.length || s.rings.length ||
    s.stars.some(o => o.live) || s.actors.some(a => a.cast || a.field?.seal);
  const canAttack = a => a.spells.some(key => {
    const spell = s.balance.spells[key], fx = spell.effects;
    if (!fx.projectile && !fx.barrage && !fx.ring && !fx.piercing && !fx.stationaryOrb && !fx.enclosure) return false;
    const fieldCost = spell.school === "yin" && !a.field ? costFor(s, a, "field") : 0;
    const attackCost = key === "sun_orb" && a.scatter
      ? manaCost(spell, a.maxMana, a.uses[key] || 0, s.balance.rules.combat.masteryUsesAtHalfGrowth)
      : costFor(s, a, key);
    return attackCost + fieldCost <= a.mana;
  });
  if (pending || s.actors.some(canAttack)) s.exhaustedSince = null;
  else s.exhaustedSince ??= s.time;
  if (!s.result && s.exhaustedSince !== null && s.time - s.exhaustedSince >= 3) s.result = "spent";
}
