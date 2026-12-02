import { createCombat, costFor, distance, heading, offset, visible, startCast, insideDomain } from "../combat/core.js";

export const court = { width: 24, height: 16, left: 1.0, right: 23.0, top: 1.6, bottom: 14.4,
  solids: [{ x: 7.5, y: 5.6, r: .68 }, { x: 16.5, y: 10.4, r: .68 }] };
export const basic = ["sun_orb", "field"];
export const choices = ["star", "ward", "guide", "scatter"];
export const playable = [...basic, "star", "ward", "guide"];
export const initialBuild = ["star", "ward"];

export function buildBudget(data, chosen) {
  const nodes = data.learning.nodes;
  const points = chosen.reduce((sum, key) => sum + nodes.find(n => n.id === key).points, 0);
  const slots = chosen.reduce((sum, key) => sum + (data.spells[key]?.poolUnits || 0), 0);
  const p = data.rules.progression;
  return { points, slots, maxPoints: p.startingPoints, maxSlots: p.capacityByLevel[0].units,
    valid: points <= p.startingPoints && slots <= p.capacityByLevel[0].units };
}

export function makeDuel(data, config) {
  const p = data.rules.player;
  const template = data.rules.enemies.find(e => e.id === config.enemy);
  const region = data.rules.world.regions.find(r => r.id === config.region);
  const player = { id: "player", x: 7.4, y: 8.7, r: p.bodyRadiusM, facing: -.13,
    maxHp: p.healthAtLevel1 + (config.level - 1) * p.healthPerLevel,
    maxMana: p.manaAtLevel1 + (config.level - 1) * p.manaPerLevel,
    efficiency: p.efficiencyAtLevel1 + (config.level - 1) * p.efficiencyPerLevel,
    moveMps: p.moveMps, spells: [...basic, ...config.build.filter(id => id !== "scatter")], uses: config.uses };
  const enemy = { ...template, x: 16.6, y: 7.3, r: p.bodyRadiusM, facing: Math.PI,
    maxHp: Math.round(template.health * region.enemyVitalityScale), maxMana: Math.round(template.mana * region.enemyVitalityScale),
    uses: Object.fromEntries(template.spells.map(id => [id, region.enemyStartingUses])) };
  const s = createCombat(data, court, player, enemy);
  s.brain = { nextDecision: enemy.reactionSeconds, nextCast: .85, phase: 0, idleSince: null };
  return s;
}

function approach(world, actor, target, strength) {
  const angle = heading(actor, target);
  for (const shift of [0, .58, -.58, 1.14, -1.14, 1.57, -1.57]) {
    const a = angle + shift, probe = offset(actor, a, .7);
    if (probe.x < world.left + .35 || probe.x > world.right - .35 ||
        probe.y < world.top + .35 || probe.y > world.bottom - .35 ||
        world.solids.some(o => distance(o, probe) < o.r + actor.r)) continue;
    return { x: Math.cos(a) * strength, y: Math.sin(a) * strength };
  }
  return { x: 0, y: 0 };
}

export function enemyTurn(s) {
  const [p, e] = s.actors, b = s.brain;
  if (s.time < b.nextDecision || s.result) return;
  b.nextDecision = s.time + e.reactionSeconds;
  const d = distance(p, e), sight = visible(s.world, e, p);
  const a = heading(e, p);
  const nearStar = s.stars.find(o => o.live && distance(o, p) < 2.8 && distance(o, e) > 3.3 && visible(s.world, e, o));
  e.facing = e.cast ? e.facing : a;
  if (!sight || d > 7.0) e.movement = approach(s.world, e, p, .74);
  else if (d < 3.6) e.movement = approach(s.world, e, offset(e, a + Math.PI, 3), .7);
  else e.movement = { x: Math.cos(a + Math.PI / 2) * Math.sin(s.time * .85) * .23,
    y: Math.sin(a + Math.PI / 2) * Math.sin(s.time * .85) * .23 };
  if (e.id === "adept" && e.field && distance(e, e.field) > e.field.r * .72 && e.locks.yang > s.time) {
    e.movement = approach(s.world, e, e.field, .5);
  }
  if (e.cast || s.time < b.nextCast) return;
  const tryCast = (key, target) => {
    if (startCast(s, e, key, target)) return false;
    b.nextCast = s.time + s.balance.spells[key].castSeconds + e.minReleaseIntervalSeconds;
    return true;
  };
  if (e.id === "guard") {
    if (!e.ward && (p.cast || e.hp < e.maxHp * .65) && e.mana >= costFor(s, e, "ward") + costFor(s, e, "sun_orb") &&
        b.phase === 0 && tryCast("ward", e)) { b.phase++; return; }
  } else {
    if (!e.field && e.mana >= costFor(s, e, "field") + costFor(s, e, "star") && tryCast("field", e)) return;
    if (!nearStar && e.field && insideDomain(e.field, e) && sight && d < 8 && e.locks.yang > s.time &&
        !s.stars.some(o => o.owner === e && o.live) && tryCast("star", offset(p, a + Math.PI, .95))) return;
    if (e.field && !e.gate && !nearStar && s.balls.some(o => o.owner === p && distance(o, e) < 4)) {
      const inlet = offset(e, a, 1.3), exit = offset(e, a + .9, 2.4);
      if (tryCast("gates", { ...inlet, exit, angle: heading(exit, p) })) return;
    }
  }
  if (sight && d < s.balance.spells.sun_orb.effects.projectile.rangeM) tryCast("sun_orb", nearStar || p);
}

// A mutual exhaustion draw belongs to this arena, not to an RPG encounter.
export function judgeExhaustion(s) {
  const exhausted = s.actors.every(a => !a.cast && a.mana < costFor(s, a, "sun_orb"));
  if (!exhausted || s.balls.length || s.stars.some(o => o.live)) s.brain.idleSince = null;
  else s.brain.idleSince ??= s.time;
  if (!s.result && s.brain.idleSince !== null && s.time - s.brain.idleSince >= 3) s.result = "spent";
}
