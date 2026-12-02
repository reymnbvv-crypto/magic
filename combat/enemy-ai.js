import { assistedAim, costFor, distance, heading, offset, visible, startCast, insideDomain } from "./core.js";

export function createEnemyBrain(enemy) {
  return { nextDecision: enemy.reactionSeconds, nextCast: 0.85, phase: 0, seenEcho: null, recognizeAt: 0,
    startingTestUses: enemy.uses?.[enemy.testSpell] ?? 0 };
}

function approach(world, actor, target, strength) {
  const angle = heading(actor, target);
  for (const shift of [0, 0.58, -0.58, 1.14, -1.14, 1.57, -1.57]) {
    const a = angle + shift,
      probe = offset(actor, a, 0.7);
    if (
      probe.x < world.left + 0.35 ||
      probe.x > world.right - 0.35 ||
      probe.y < world.top + 0.35 ||
      probe.y > world.bottom - 0.35 ||
      world.solids.some((o) => distance(o, probe) < o.r + actor.r)
    )
      continue;
    return { x: Math.cos(a) * strength, y: Math.sin(a) * strength };
  }
  return { x: 0, y: 0 };
}

export function enemyTurn(s, b = s.brain) {
  const [player, e] = s.actors;
  if (s.freeze || s.result || s.time < Math.max(b.nextDecision, e.reactAt)) return;
  b.nextDecision = s.time + e.reactionSeconds;
  const echo = player.echo;
  let p = player;
  if (echo && visible(s.world, e, echo)) {
    if (b.seenEcho !== echo) {
      b.seenEcho = echo;
      b.recognizeAt = s.time + e.recognizeIllusionSeconds;
    }
    if (s.time < b.recognizeAt && (!visible(s.world, e, player) || distance(e, echo) <= distance(e, player))) p = echo;
  } else b.seenEcho = null;
  const d = distance(p, e),
    sight = visible(s.world, e, p);
  const a = heading(e, p);
  const nearStar = s.stars.find(
    (o) => o.live && distance(o, p) < 2.8 && distance(o, e) > 3.3 && visible(s.world, e, o),
  );
  e.facing = e.cast ? e.facing : a;
  if (!sight || d > 7.0) e.movement = approach(s.world, e, p, 0.74);
  else if (d < 3.6) e.movement = approach(s.world, e, offset(e, a + Math.PI, 3), 0.7);
  else
    e.movement = {
      x: Math.cos(a + Math.PI / 2) * Math.sin(s.time * 0.85) * 0.23,
      y: Math.sin(a + Math.PI / 2) * Math.sin(s.time * 0.85) * 0.23,
    };
  if (e.id === "adept" && e.field && distance(e, e.field) > e.field.r * 0.72 && e.locks.yang > s.time) {
    e.movement = approach(s.world, e, e.field, 0.5);
  }
  if (e.cast || s.time < b.nextCast) return;
  const tryCast = (key, target) => {
    if (startCast(s, e, key, target)) return false;
    b.nextCast = s.time + s.balance.spells[key].castSeconds + e.minReleaseIntervalSeconds;
    return true;
  };
  if (e.testSpell) {
    const key = e.testSpell, spell = s.balance.spells[key];
    if ((e.uses[key] || 0) > b.startingTestUses) {
      if (sight) tryCast("sun_orb", nearStar || p);
      return;
    }
    const needsField = spell.school === "yin" && spell.tier === "advanced";
    const needsCloseTarget = spell.effects.returnMark || spell.effects.enclosure || spell.effects.ring;
    if (needsCloseTarget && d > s.balance.spells.field.effects.domain.radiusM * .75) {
      e.movement = approach(s.world, e, p, 1);
      return;
    }
    if (needsField && !e.field) { tryCast("field", e); return; }
    if (needsField && !insideDomain(e.field, e)) {
      const eye = e.field.eyes.find(eye => eye.live);
      if (eye) e.movement = approach(s.world, e, offset(e.field, heading(e.field, eye), e.field.r / 2), 1);
      return;
    }
    if (key === "guide") e.holding = true;
    e.aim = { x: p.x, y: p.y };
    tryCast(key, assistedAim(s, e, key, p));
    return;
  }
  if (e.id === "guard") {
    if (
      !e.ward &&
      (p.cast || e.hp < e.maxHp * 0.65) &&
      e.mana >= costFor(s, e, "ward") + costFor(s, e, "sun_orb") &&
      b.phase === 0 &&
      tryCast("ward", e)
    ) {
      b.phase++;
      return;
    }
  } else {
    if (!e.field && e.mana >= costFor(s, e, "field") + costFor(s, e, "star") && tryCast("field", e)) return;
    if (
      !nearStar &&
      e.field &&
      insideDomain(e.field, e) &&
      sight &&
      d < 8 &&
      e.locks.yang > s.time &&
      !s.stars.some((o) => o.owner === e && o.live) &&
      tryCast("star", offset(p, a + Math.PI, 0.95))
    )
      return;
    if (e.field && !e.gate && !nearStar && s.balls.some((o) => o.owner === player && distance(o, e) < 4)) {
      const inlet = offset(e, a, 1.3),
        exit = offset(e, a + 0.9, 2.4);
      if (tryCast("gates", { ...inlet, exit, angle: heading(exit, p) })) return;
    }
  }
  if (sight && d < s.balance.spells.sun_orb.effects.projectile.rangeM) tryCast("sun_orb", nearStar || p);
}
