// World units are metres and seconds. This module has no browser or arena dependencies.
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const heading = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
export const offset = (p, a, r) => ({ x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r });
const turn = (b, a) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const TAU = Math.PI * 2;
const EPS = 1e-9;

export function manaCost(spell, maxMana, uses, half, scatter = false) {
  const start = spell.manaPct.start * (scatter ? spell.effects.scatter.startCostMultiplier : 1);
  const t = Math.log2(1 + uses / half);
  return maxMana * (start + (spell.manaPct.limit - start) * t / (1 + t)) / 100;
}

// Earliest intersection of the swept centre with a circle, expressed as a fraction of the step.
function crossing(from, to, at, radius) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const sx = from.x - at.x, sy = from.y - at.y;
  const c = sx * sx + sy * sy - radius * radius;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy, b = sx * dx + sy * dy;
  const disc = b * b - a * c;
  if (a === 0 || b >= 0 || disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) / a;
  return t <= 1 ? t : Infinity;
}

export function visible(world, from, to) {
  return world.solids.every(s => crossing(from, to, s, s.r) === Infinity);
}

export function insideDomain(field, point) {
  if (!field || distance(field, point) > field.r + EPS) return false;
  if (distance(field, point) < EPS) return field.eyes.some(eye => eye.live);
  return liveSector(field, point);
}

function liveSector(field, point) {
  const angle = heading(field, point);
  const index = Math.round((angle - field.offset) / TAU * field.eyes.length);
  return field.eyes[(index % field.eyes.length + field.eyes.length) % field.eyes.length].live;
}

export function createCombat(balance, world, player, enemy) {
  const makeActor = spec => ({
    ...spec, uses: { ...spec.uses }, hp: spec.maxHp, mana: spec.maxMana,
    facing: spec.facing ?? 0, locks: { yin: 0, yang: 0 }, readyAt: 0, dashReady: 0,
    cast: null, dash: null, ward: null, field: null, gate: null, aim: { x: spec.x, y: spec.y },
    movement: { x: 0, y: 0 }, guiding: false, scatter: false, flash: 0,
    mark: null, echo: null, history: [], reactAt: 0,
    stats: { casts: 0, hits: 0, intercepts: 0, selfDamage: 0 }
  });
  return { balance, world, actors: [makeActor(player), makeActor(enemy)], time: 0,
    balls: [], stars: [], meteors: [], rings: [], effects: [], events: [], result: null, engaged: true,
    outsideSince: null, exitedAt: 0, nextId: 1, freeze: null };
}

export function costFor(s, a, key) {
  return manaCost(s.balance.spells[key], a.maxMana, a.uses[key] || 0,
    s.balance.rules.combat.masteryUsesAtHalfGrowth, key === "sun_orb" && a.scatter);
}

function canStand(world, p, r) {
  return p.x >= world.left + r && p.x <= world.right - r &&
    p.y >= world.top + r && p.y <= world.bottom - r &&
    world.solids.every(o => distance(o, p) >= o.r + r);
}

function placement(s, a, target, range, radius) {
  const p = offset(a, heading(a, target), Math.min(range, distance(a, target)));
  return canStand(s.world, p, radius) && visible(s.world, a, p) ? p : null;
}

export function gateSiteError(s, a, site, inlet = null) {
  if (!site || !insideDomain(a.field, site) || !canStand(s.world, site, .1)) return "請在有效結界的空地放置門紋";
  if (inlet) {
    const d = distance(inlet, site), pair = s.balance.spells.gates.effects.portalPair;
    if (d > pair.maxSeparationM || d < EPS) return "請選擇另一個在雙門距離內的出口";
  }
  return "";
}

// The same aim assist serves a keyboard, the touch shortcut and a test opponent.
export function assistedAim(s, a, key, foe) {
  if ((key !== "gates" && key !== "echo") || !a.field) return foe;
  const direction = heading(a, foe);
  const sites = [offset(a, direction, 1.4), offset(a, direction + 1, 2.4),
    offset(a, direction - 1, 2.4), { x: a.x, y: a.y }, { x: a.field.x, y: a.field.y },
    ...a.field.eyes.filter(e => e.live).map(e => offset(a.field, heading(a.field, e), a.field.r * .55))];
  if (key === "echo") return sites.find(p => !unavailable(s, a, key, p)) ?? a;
  const inlet = sites.find(p => !gateSiteError(s, a, p));
  if (!inlet) return foe;
  const exit = sites.find(p => distance(inlet, p) >= 1 && !gateSiteError(s, a, p, inlet));
  return exit ? { ...inlet, exit, angle: heading(exit, foe) } : foe;
}

function markedTarget(s, caster, aim) {
  return s.actors.find(a => a !== caster && a.hp > 0 &&
    (aim.targetId ? a.id === aim.targetId : distance(a, aim) <= a.r + .7));
}

export function unavailable(s, a, key, target = null, releasing = false) {
  const spell = s.balance.spells[key];
  if (s.result || !a.spells.includes(key)) return "未裝備此術";
  if (s.freeze) return "時間停滯中，只能步行換位";
  if (!releasing && (a.cast || a.dash || s.time + EPS < a.readyAt)) return "動作尚未結束";
  if (s.time + EPS < a.locks[spell.school]) return "換系熔斷中";
  if (a.mana + EPS < costFor(s, a, key)) return "魔力不足";
  if (spell.tier === "advanced" && spell.school === "yin" && !insideDomain(a.field, a)) return "須在自己的有效結界內";
  if (key === "star" && target) {
    const orb = spell.effects.stationaryOrb;
    if (!placement(s, a, target, orb.placeRangeM, orb.radiusM)) return "請選擇沒有掩體的落點";
  }
  if (!target) return "";
  if (key === "gates") {
    return gateSiteError(s, a, target) || gateSiteError(s, a, target.exit, target) ||
      (Number.isFinite(target.angle) ? "" : "請指定出口方向");
  }
  if (key === "mark") {
    const foe = markedTarget(s, a, target);
    if (!foe || !insideDomain(a.field, foe) || distance(a, foe) > spell.effects.returnMark.rangeM)
      return "請瞄準有效結界內、印記射程中的對手";
  }
  if (key === "echo" && (!insideDomain(a.field, target) || distance(a, target) > spell.effects.decoy.placeRangeM ||
      !canStand(s.world, target, a.r))) return "請在有效結界內的空地放置影身";
  return "";
}

export function startCast(s, a, key, target) {
  if (!Number.isFinite(target?.x) || !Number.isFinite(target?.y)) return "請指定施法位置";
  const reason = unavailable(s, a, key, target);
  if (reason) return reason;
  a.guiding = false;
  a.facing = heading(a, target);
  const aim = { x: target.x, y: target.y };
  if (key === "gates") Object.assign(aim, { exit: { x: target.exit.x, y: target.exit.y }, angle: target.angle });
  if (key === "mark") aim.targetId = markedTarget(s, a, target).id;
  a.cast = { key, target: aim, end: s.time + s.balance.spells[key].castSeconds };
  return "";
}

export function stepDodge(s, a, direction) {
  if (s.result || s.freeze || a.dash || s.time + EPS < a.dashReady) return false;
  const p = s.balance.rules.player;
  const angle = Math.hypot(direction.x, direction.y) > .01 ? Math.atan2(direction.y, direction.x) : a.facing;
  a.cast = null;
  a.guiding = false;
  a.dash = { angle, remaining: p.stepSeconds, speed: p.stepDistanceM / p.stepSeconds };
  a.dashReady = s.time + p.stepCooldownSeconds;
  return true;
}

function visual(s, type, p, r, life, school = "yang") {
  s.effects.push({ type, x: p.x, y: p.y, r, life, maxLife: life, school });
}

function release(s, a) {
  const { key, target } = a.cast;
  a.cast = null;
  if (unavailable(s, a, key, target, true)) return;
  const { spells, rules, defaults } = s.balance, spell = spells[key], e = spell.effects;
  const cost = costFor(s, a, key);
  const power = Math.min(rules.combat.maxUtilityPowerRatio, cost * a.efficiency / (a.maxMana * spell.manaPct.start / 100));
  a.mana = Math.max(0, a.mana - cost);
  a.uses[key] = (a.uses[key] || 0) + 1;
  a.stats.casts++;
  a.readyAt = s.time + rules.combat.globalRecoverySeconds;
  const other = spell.school === "yang" ? "yin" : "yang";
  a.locks[other] = Math.max(a.locks[other], s.time + rules.combat.switchLockSeconds +
    (spell.extraLockSeconds ?? defaults.extraLockSeconds));
  s.events.push({ type: "cast", actor: a.id, key });
  visual(s, "release", a, .8, .22, spell.school);
  if (e.projectile) {
    const shot = e.projectile;
    const scatter = key === "sun_orb" && a.scatter ? e.scatter : null;
    const count = scatter?.count ?? 1;
    for (let i = 0; i < count; i++) {
      const spread = count > 1 ? (2 * i / (count - 1) - 1) * scatter.halfAngleDeg * Math.PI / 180 : 0;
      const angle = heading(a, target) + spread, origin = offset(a, angle, a.r + .04);
      s.balls.push({ ...origin, id: s.nextId++, owner: a, key, angle, speed: shot.speedMps,
        r: shot.radiusM, left: shot.rangeM, charge: cost / count, damagePerMana: shot.damagePerMana,
        guideEnd: e.steer ? s.time + e.steer.maxSeconds : 0, trail: [] });
    }
    a.guiding = !!e.steer && !!a.holding;
  } else if (e.domain) {
    const d = e.domain, rotation = -Math.PI / 2;
    a.gate = null;
    a.field = { x: a.x, y: a.y, r: d.radiusM, offset: rotation, end: s.time + d.durationBaseSeconds * power,
      slow: Math.min(e.slow.limitFraction, e.slow.baseFraction * power),
      eyes: Array.from({ length: d.eyes }, (_, i) => ({
        ...offset(a, rotation + i * TAU / d.eyes, d.radiusM), id: s.nextId++,
        owner: a, r: d.eyeRadiusM, charge: cost / d.eyes, live: true
      })) };
  } else if (e.stationaryOrb) {
    const orb = e.stationaryOrb;
    s.stars.push({ ...placement(s, a, target, orb.placeRangeM, orb.radiusM), id: s.nextId++,
      owner: a, r: orb.radiusM, charge: cost, end: s.time + orb.durationSeconds, live: true });
  } else if (e.nextHitGuard) {
    const w = e.nextHitGuard;
    a.ward = { end: s.time + w.durationSeconds, reduction: Math.min(w.maxReduction, w.baseReduction * power) };
  } else if (e.healSelf) {
    a.hp = Math.min(a.maxHp, a.hp + cost * a.efficiency * e.healSelf.healthPerMana);
    visual(s, "heal", a, 1.1, .5);
  } else if (e.piercing) {
    const shot = e.piercing, angle = heading(a, target);
    s.balls.push({ ...offset(a, angle, a.r + .04), owner: a, key, angle, speed: shot.speedMps,
      r: shot.widthM / 2, left: shot.rangeM, charge: cost, damagePerMana: shot.damagePerMana,
      pierced: new Set(), maxTargets: shot.maxTargets, retain: shot.retainPerHit, trail: [] });
  } else if (e.barrage) {
    const b = e.barrage;
    const centre = offset(a, heading(a, target), Math.min(b.rangeM, distance(a, target)));
    const radius = spells.sun_orb.effects.projectile.radiusM;
    for (let i = 0; i < b.count; i++) {
      const site = offset(centre, i * TAU / b.count, b.patternRadiusM);
      s.meteors.push({ x: clamp(site.x, s.world.left, s.world.right), y: clamp(site.y, s.world.top, s.world.bottom),
        owner: a, r: radius, charge: cost / b.count, damagePerMana: b.damagePerOrbMana,
        impactR: b.impactRadiusM, impactAt: s.time + b.firstDelaySeconds + i * b.intervalSeconds,
        fallSeconds: b.firstDelaySeconds });
    }
  } else if (e.ring) {
    const r = e.ring;
    s.rings.push({ x: a.x, y: a.y, owner: a, radius: 0, limit: r.maxRadiusM, speed: r.expandMps,
      width: r.widthM, charge: cost / r.segments, damage: cost * a.efficiency * r.damagePerCastMana,
      arcs: Array(r.segments).fill(true), hit: new Set() });
  } else if (e.portalPair) {
    a.gate = { x: target.x, y: target.y, exit: target.exit, angle: target.angle,
      r: e.portalPair.triggerRadiusM, end: s.time + e.portalPair.baseDurationSeconds * power };
  } else if (e.timeStop) {
    s.freeze = { owner: a, remaining: Math.min(e.timeStop.maxSeconds, e.timeStop.baseSeconds * power) };
  } else if (e.enclosure) {
    const seal = e.enclosure;
    a.field.seal = { ticks: seal.ticks, interval: seal.tickIntervalSeconds,
      next: s.time + seal.tickIntervalSeconds, damage: cost * a.efficiency * seal.damagePerManaPerTick };
  } else if (e.returnMark) {
    const foe = markedTarget(s, a, target);
    a.mark = { target: foe, x: foe.x, y: foe.y, end: s.time + e.returnMark.baseDurationSeconds * power,
      fallback: e.returnMark.fallbackSearchM };
  } else if (e.decoy) {
    a.echo = makeEcho(s, a, target, e.decoy.baseReplaySeconds * power);
  } else if (e.shiftDomain) {
    const shift = e.shiftDomain;
    a.field.shift = { angle: heading(a, target), speed: shift.baseDistanceM * power / shift.transitSeconds,
      remaining: shift.transitSeconds };
  }
  rememberPose(s, a, key, target);
  for (const owner of s.actors) {
    if (owner.mark?.target === a && owner.mark.end > s.time) triggerMark(s, owner);
  }
}

function hurt(s, a, amount) {
  if (a.ward) { amount *= 1 - a.ward.reduction; a.ward = null; }
  const actual = Math.min(a.hp, amount);
  a.hp = Math.max(0, a.hp - amount);
  a.flash = .22;
  s.events.push({ type: "hit", actor: a.id });
  return actual;
}

function annihilate(s, ball, yin, p) {
  const b = s.balance.rules.annihilation;
  yin.live = false;
  const r = Math.min(b.maxRadiusM, b.baseRadiusM + b.radiusMPerMana * (ball.charge + yin.charge));
  const peak = b.damagePerWeightedMana * (ball.charge * ball.owner.efficiency + yin.charge * yin.owner.efficiency);
  for (const a of s.actors) {
    const involved = a === ball.owner || a === yin.owner;
    if (involved) a.stats.intercepts++;
    const d = distance(a, p) / r;
    if (d > 1) continue;
    const fade = clamp((d - b.fullDamageRadiusFraction) / (1 - b.fullDamageRadiusFraction), 0, 1);
    const actual = hurt(s, a, peak * (1 - fade * (1 - b.edgeDamageMultiplier)));
    if (involved) a.stats.selfDamage += actual;
  }
  visual(s, "blast", p, r, .48);
  s.events.push({ type: "blast" });
}

function yinBodies(s) {
  return s.stars.concat(s.actors.flatMap(a => a.field?.eyes ?? [])).filter(o => o.live);
}

// A warning circle is intangible. Only the descending orb can touch a yin body.
export function meteorHeight(s, orb) {
  return Math.max(0, (orb.impactAt - s.time) / orb.fallSeconds) * orb.impactR * 2;
}

function descend(s, orb) {
  const height = meteorHeight(s, orb);
  for (const body of yinBodies(s)) {
    if (Math.hypot(distance(orb, body), height) <= orb.r + body.r) {
      annihilate(s, orb, body, orb);
      return false;
    }
  }
  if (s.time + EPS < orb.impactAt) return true;
  for (const actor of s.actors) {
    if (actor !== orb.owner && distance(orb, actor) <= orb.impactR + actor.r) {
      orb.owner.stats.hits++;
      hurt(s, actor, orb.charge * orb.owner.efficiency * orb.damagePerMana);
    }
  }
  visual(s, "impact", orb, orb.impactR, .25);
  return false;
}

// Intersect a growing arc with a body, including the two tips beside a broken segment.
function arcContact(ring, index, body, nextRadius) {
  const sector = TAU / ring.arcs.length;
  const centreAngle = (index + .5) * sector;
  const delta = turn(heading(ring, body), centreAngle);
  const angle = centreAngle + clamp(delta, -sector / 2, sector / 2);
  const reach = body.r + ring.width / 2;
  const d = distance(ring, body), deviation = turn(heading(ring, body), angle);
  const along = d * Math.cos(deviation), across = d * Math.sin(deviation);
  if (Math.abs(across) > reach) return null;
  const half = Math.sqrt(Math.max(0, reach * reach - across * across));
  const first = Math.max(ring.radius, along - half);
  if (first > Math.min(nextRadius, along + half)) return null;
  return { index, body, radius: first, point: offset(ring, angle, first) };
}

function expandRing(s, ring, dt) {
  const next = Math.min(ring.limit, ring.radius + ring.speed * dt);
  const bodies = [...yinBodies(s), ...s.actors.filter(a => a !== ring.owner && !ring.hit.has(a))];
  const contacts = [];
  ring.arcs.forEach((live, index) => {
    if (live) for (const body of bodies) {
      const contact = arcContact(ring, index, body, next);
      if (contact) contacts.push(contact);
    }
  });
  for (const { index, body, point } of contacts.sort((a, b) => a.radius - b.radius)) {
    if (!ring.arcs[index] || body.live === false || ring.hit.has(body)) continue;
    if (body.live) {
      ring.arcs[index] = false;
      annihilate(s, ring, body, point);
    } else {
      ring.hit.add(body);
      ring.owner.stats.hits++;
      hurt(s, body, ring.damage);
    }
  }
  ring.radius = next;
  return next < ring.limit && ring.arcs.some(Boolean);
}

function fly(s, ball, dt) {
  if (ball.owner.guiding && s.time < ball.guideEnd) {
    const maxTurn = s.balance.spells[ball.key].effects.steer.turnDegPerSecond * Math.PI / 180 * dt;
    ball.angle += clamp(turn(heading(ball, ball.owner.aim), ball.angle), -maxTurn, maxTurn);
  }
  const travel = Math.min(ball.left, ball.speed * dt), to = offset(ball, ball.angle, travel);
  let hit = null, first = Infinity;
  const test = (at, type, value = at) => {
    const t = crossing(ball, to, at, at.r + ball.r);
    if (t < first) { first = t; hit = { type, value }; }
  };
  for (const solid of s.world.solids) test(solid, "wall");
  for (const a of s.actors) {
    if (a.field) for (const eye of a.field.eyes) if (eye.live) test(eye, "yin");
    if (a.gate && !ball.pierced) test(a.gate, "gate", a);
  }
  for (const star of s.stars) if (star.live) test(star, "yin");
  for (const a of s.actors) if (a !== ball.owner && !ball.pierced?.has(a)) test(a, "actor");
  ball.trail.push({ x: ball.x, y: ball.y });
  if (ball.trail.length > 7) ball.trail.shift();
  const length = travel * (hit ? first : 1), p = offset(ball, ball.angle, length);
  ball.x = p.x; ball.y = p.y; ball.left -= length;
  if (!hit) return ball.left > EPS && canStand(s.world, ball, 0);
  if (hit.type === "gate") {
    const g = hit.value.gate;
    hit.value.gate = null;
    Object.assign(ball, g.exit, { angle: g.angle, trail: [] });
    const remainingSeconds = (travel - length) / ball.speed;
    return remainingSeconds > EPS ? fly(s, ball, remainingSeconds) : ball.left > EPS;
  }
  if (hit.type === "yin") annihilate(s, ball, hit.value, p);
  if (hit.type === "actor") {
    ball.owner.stats.hits++;
    hurt(s, hit.value, ball.charge * ball.owner.efficiency * ball.damagePerMana);
    if (ball.pierced) {
      ball.pierced.add(hit.value);
      if (ball.pierced.size < ball.maxTargets && ball.left > EPS) {
        ball.charge *= ball.retain;
        const remaining = (travel - length) / ball.speed;
        return remaining > EPS ? fly(s, ball, remaining) : true;
      }
    }
  }
  if (hit.type !== "yin") visual(s, "spark", p, .65, .23);
  if (ball.key === "guide") ball.owner.guiding = false;
  return false;
}

function vacant(s, actor, point) {
  return canStand(s.world, point, actor.r) &&
    s.actors.every(other => other === actor || distance(point, other) >= other.r + actor.r);
}

function triggerMark(s, owner) {
  const mark = owner.mark, actor = mark.target;
  owner.mark = null;
  let dest = vacant(s, actor, mark) ? mark : null;
  // Search outwards so an occupied footprint returns the actor to the closest free patch.
  const spacing = .05, rings = Math.ceil(mark.fallback / spacing);
  for (let i = 1; i <= rings && !dest; i++) {
    const radius = Math.min(mark.fallback, i * spacing), samples = Math.ceil(TAU * radius / spacing);
    for (let j = 0; j < samples; j++) {
      const point = offset(mark, j * TAU / samples, radius);
      if (vacant(s, actor, point)) { dest = point; break; }
    }
  }
  if (dest) {
    visual(s, "recall", actor, .7, .32, "yin");
    actor.x = dest.x;
    actor.y = dest.y;
    visual(s, "recall", actor, .7, .32, "yin");
  }
}

function rememberPose(s, a, released = null, target = null) {
  if (!a.spells.includes("echo")) return;
  const log = a.history;
  if (!released && log.length && s.time - log.at(-1).t < 1 / 30 - EPS) return;
  const duration = s.balance.spells.echo.effects.decoy.baseReplaySeconds * s.balance.rules.combat.maxUtilityPowerRatio;
  while (log.length > 1 && log[1].t < s.time - duration) log.shift();
  log.push({ t: s.time, x: a.x, y: a.y, facing: a.facing, cast: a.cast?.key, released,
    aimX: target ? target.x - a.x : 0, aimY: target ? target.y - a.y : 0 });
}

function makeEcho(s, a, target, duration) {
  const history = a.history.filter(frame => frame.t >= s.time - duration);
  const anchor = history[0] ?? { t: s.time, x: a.x, y: a.y, facing: a.facing };
  const frames = (history.length ? history : [anchor]).map(frame => ({
    ...frame, t: frame.t - anchor.t, x: target.x + frame.x - anchor.x, y: target.y + frame.y - anchor.y
  }));
  return { ...frames[0], frames, index: 0, start: s.time, end: s.time + (s.time - anchor.t), ghosts: [] };
}

function replayEcho(s, a) {
  const echo = a.echo;
  if (!echo) return;
  if (s.time >= echo.end) { a.echo = null; return; }
  const elapsed = s.time - echo.start;
  while (echo.index + 1 < echo.frames.length && echo.frames[echo.index + 1].t <= elapsed) echo.index++;
  const frame = echo.frames[echo.index], next = echo.frames[echo.index + 1] ?? frame;
  const fraction = next.t > frame.t ? (elapsed - frame.t) / (next.t - frame.t) : 0;
  echo.x = frame.x + (next.x - frame.x) * fraction;
  echo.y = frame.y + (next.y - frame.y) * fraction;
  echo.facing = frame.facing;
  echo.cast = frame.cast;
  echo.ghosts = [];
  for (const shot of echo.frames) {
    if (!shot.released || shot.t > elapsed) continue;
    const effect = s.balance.spells[shot.released].effects;
    if (effect.stationaryOrb) {
      const aim = { x: shot.x + shot.aimX, y: shot.y + shot.aimY };
      echo.ghosts.push(offset(shot, heading(shot, aim), Math.min(distance(shot, aim), effect.stationaryOrb.placeRangeM)));
    }
    const projectile = effect.projectile ?? effect.piercing;
    if (!projectile) continue;
    const travelled = (elapsed - shot.t) * projectile.speedMps;
    if (travelled <= projectile.rangeM) echo.ghosts.push(offset(shot, shot.facing, travelled));
  }
}

function crossesSeal(field, from, to) {
  if (!field?.seal) return false;
  const dx = to.x - from.x, dy = to.y - from.y, length2 = dx * dx + dy * dy;
  if (!length2) return false;
  const sx = from.x - field.x, sy = from.y - field.y, dot = dx * sx + dy * sy;
  const disc = dot * dot - length2 * (sx * sx + sy * sy - field.r * field.r);
  if (disc <= 0) return false;
  const root = Math.sqrt(disc);
  return [(-dot - root) / length2, (-dot + root) / length2].some(t =>
    t >= 0 && t <= 1 && liveSector(field, { x: from.x + t * dx, y: from.y + t * dy }));
}

function move(s, a, dx, dy) {
  const test = point => vacant(s, a, point) && !s.actors.some(owner => crossesSeal(owner.field, a, point));
  if (dx && test({ x: a.x + dx, y: a.y })) a.x += dx;
  if (dy && test({ x: a.x, y: a.y + dy })) a.y += dy;
}

function walk(s, a, speed, dt) {
  const m = a.movement, divisor = Math.max(1, Math.hypot(m.x, m.y));
  move(s, a, m.x / divisor * speed * dt, m.y / divisor * speed * dt);
}

function advanceField(s, a, dt) {
  const f = a.field;
  if (!f) return;
  if (s.time + EPS >= f.end || !f.eyes.some(eye => eye.live)) { a.field = null; a.gate = null; return; }
  if (f.shift) {
    const shift = f.shift, elapsed = Math.min(dt, shift.remaining);
    const end = offset(f, shift.angle, shift.speed * elapsed);
    const next = { x: clamp(end.x, s.world.left, s.world.right), y: clamp(end.y, s.world.top, s.world.bottom) };
    const hit = Math.min(1, ...s.world.solids.map(solid => crossing(f, next, solid, solid.r)));
    const fraction = hit < 1 ? Math.max(0, hit - EPS) : 1;
    const dx = (next.x - f.x) * fraction, dy = (next.y - f.y) * fraction;
    for (const part of [f, ...f.eyes]) { part.x += dx; part.y += dy; }
    shift.remaining -= elapsed;
    if (hit < 1 || next.x !== end.x || next.y !== end.y || shift.remaining < EPS) f.shift = null;
  }
  const seal = f.seal;
  while (seal && seal.ticks > 0 && s.time + EPS >= seal.next) {
    for (const foe of s.actors) if (foe !== a && insideDomain(f, foe)) {
      a.stats.hits++;
      hurt(s, foe, seal.damage);
      visual(s, "seal", foe, .7, .25, "yin");
    }
    seal.next += seal.interval;
    if (--seal.ticks === 0) f.seal = null;
  }
}

function advanceActor(s, a, foe, dt) {
  if (a.hp <= 0) return;
  if (a.mark && s.time >= a.mark.end) a.mark = null;
  replayEcho(s, a);
  if (a.gate && (!a.field || s.time >= a.gate.end)) a.gate = null;
  if (a.ward && s.time >= a.ward.end) a.ward = null;
  if (a.guiding && !s.balls.some(b => b.owner === a && b.guideEnd > s.time)) a.guiding = false;
  a.flash = Math.max(0, a.flash - dt);
  if (a.dash) {
    const d = a.dash, delta = Math.min(d.remaining, dt) * d.speed;
    move(s, a, Math.cos(d.angle) * delta, Math.sin(d.angle) * delta);
    d.remaining -= dt;
    if (d.remaining <= EPS) a.dash = null;
  } else {
    let speed = a.moveMps;
    if (insideDomain(foe.field, a)) speed *= 1 - foe.field.slow;
    if (a.cast) speed *= s.balance.spells[a.cast.key].castMoveMultiplier ?? s.balance.defaults.castMoveMultiplier;
    if (a.guiding) speed *= s.balance.spells.guide.effects.steer.moveMultiplier;
    walk(s, a, speed, dt);
  }
  if (a.cast && s.time + EPS >= a.cast.end) release(s, a);
}

export function advance(s, dt) {
  if (s.result) return;
  if (s.freeze) {
    const stop = s.freeze, elapsed = Math.min(stop.remaining, dt);
    walk(s, stop.owner, stop.owner.moveMps, elapsed);
    stop.remaining -= elapsed;
    if (stop.remaining > EPS) return;
    s.freeze = null;
    for (const actor of s.actors) if (actor !== stop.owner) actor.reactAt = s.time + (actor.reactionSeconds || 0);
    dt -= elapsed;
    if (dt <= EPS) return;
  }
  s.time += dt;
  const [player, enemy] = s.actors, c = s.balance.rules.combat;
  const d = distance(player, enemy), sight = visible(s.world, player, enemy);
  if (d <= c.spotDistanceM && sight) s.engaged = true;
  if (d > c.disengageDistanceM && !sight) {
    s.outsideSince ??= s.time;
    if (s.engaged && s.time - s.outsideSince >= c.lostSightSeconds) { s.engaged = false; s.exitedAt = s.time; }
  } else s.outsideSince = null;
  const fast = !s.engaged && s.time - s.exitedAt >= c.regenDelayAfterExitSeconds;
  const rate = fast ? c.restRegenMaxManaPctPerSecond : c.combatRegenMaxManaPctPerSecond;
  for (const a of s.actors) a.mana = Math.min(a.maxMana, a.mana + a.maxMana * rate * dt / 100);
  s.stars = s.stars.filter(star => star.live && star.end > s.time);
  for (const actor of s.actors) advanceField(s, actor, dt);
  for (const actor of s.actors) {
    advanceActor(s, actor, actor === player ? enemy : player, dt);
    rememberPose(s, actor);
    if (s.freeze) return;
  }
  s.balls = s.balls.filter(ball => fly(s, ball, dt));
  s.meteors = s.meteors.filter(orb => descend(s, orb));
  s.rings = s.rings.filter(ring => expandRing(s, ring, dt));
  for (const effect of s.effects) effect.life -= dt;
  s.effects = s.effects.filter(effect => effect.life > 0);
  if (player.hp <= 0 || enemy.hp <= 0) s.result = player.hp <= 0 ? (enemy.hp <= 0 ? "draw" : "loss") : "win";
}
