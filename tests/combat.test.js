import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { advance, createCombat, costFor, insideDomain, manaCost, startCast, stepDodge } from "../combat/core.js";

const read = key => JSON.parse(readFileSync(new URL("../data/balance/" + key + ".json", import.meta.url)));
const balance = { rules: read("rules"), ...read("spells") };
const world = { left: 0, top: 0, right: 30, bottom: 20, solids: [] };
const base = { x: 10, y: 10, r: .3, moveMps: 4.2, maxMana: 100, maxHp: 100, efficiency: 1,
  spells: Object.keys(balance.spells), uses: {} };
const duel = (opponent = {}) => createCombat(balance, world, { ...base, id: "player" }, { ...base, x: 21, id: "enemy", ...opponent });
function run(s, seconds) { for (let n = 0; n < Math.round(seconds * 120); n++) advance(s, 1 / 120); }

test("每招按當級上限及自己次數扣費，散射共用上界", () => {
  for (const spell of Object.values(balance.spells)) {
    const half = balance.rules.combat.masteryUsesAtHalfGrowth;
    assert.equal(manaCost(spell, 136, half, half), 136 * (spell.manaPct.start + spell.manaPct.limit) / 200);
  }
  const s = duel(), p = s.actors[0];
  p.uses.sun_orb = 32;
  assert.equal(costFor(s, p, "sun_orb"), 32);
  assert.equal(costFor(s, p, "star"), 36);
  p.scatter = true;
  assert.equal(costFor(s, p, "sun_orb"), 38);
});

test("結界與晦星各自扣費，熔斷後自己的陽球可以引爆", () => {
  const s = duel({ x: 17.5 }), [p, foe] = s.actors;
  assert.ok(startCast(s, p, "star", foe));
  assert.equal(startCast(s, p, "field", p), "");
  run(s, .75);
  assert.equal(startCast(s, p, "star", { x: 16, y: 10 }), "");
  run(s, .75);
  assert.match(startCast(s, p, "sun_orb", foe), /熔斷/);
  run(s, 3);
  assert.equal(startCast(s, p, "sun_orb", foe), "");
  run(s, .95);
  assert.equal(p.stats.intercepts, 1);
  assert.ok(foe.hp < 100 && p.hp === 100);
  assert.deepEqual(p.uses, { field: 1, star: 1, sun_orb: 1 });
});

test("界眼分攤耗魔、開出缺口，爆炸可傷及自己", () => {
  const s = duel(), [p] = s.actors;
  startCast(s, p, "field", p); run(s, 3.6);
  const eye = p.field.eyes[0];
  assert.equal(eye.charge, 6);
  p.y = 6;
  assert.equal(startCast(s, p, "sun_orb", eye), ""); run(s, .8);
  assert.equal(eye.live, false);
  assert.equal(insideDomain(p.field, p), false);
  assert.ok(p.stats.selfDamage > 0);
  assert.equal(p.field.eyes.filter(e => e.live).length, 2);
});

test("步閃中止起手；陽衣只抵下一擊", () => {
  const s = duel({ x: 14 }), [p, foe] = s.actors;
  startCast(s, p, "sun_orb", foe);
  stepDodge(s, p, { x: 0, y: 1 }); run(s, .4);
  assert.deepEqual(p.uses, {});
  startCast(s, p, "ward", foe); run(s, .35);
  startCast(s, foe, "sun_orb", p); run(s, 1);
  assert.ok(Math.abs(p.hp - (100 - 36 * .58)) < 1e-6);
  assert.equal(p.ward, null);
});

test("煦光入懷依實扣與效率治療，不會超過自身上限", () => {
  const s = duel(), [p, foe] = s.actors;
  p.hp = 12; p.efficiency = 1.2;
  assert.equal(startCast(s, p, "heal", p), ""); run(s, 1.1);
  assert.equal(p.hp, 57);
  assert.equal(foe.hp, 100);
  p.hp = 95;
  startCast(s, p, "heal", p); run(s, 1);
  assert.equal(p.hp, 100);
  assert.equal(p.uses.heal, 2);
});

test("金烏落羽逐顆落下，其中一顆遇晦星只湮滅該顆承載", () => {
  const s = duel({ x: 17 }), [p, foe] = s.actors;
  startCast(s, p, "meteor", foe); run(s, .6);
  assert.equal(s.meteors.length, 4);
  assert.ok(s.meteors.every(orb => orb.charge === 10));
  const [site] = s.meteors;
  s.stars.push({ x: site.x, y: site.y, owner: foe, r: .42, charge: 5, live: true, end: 5 });
  run(s, .12);
  assert.equal(p.stats.intercepts, 0);
  run(s, .3);
  assert.equal(p.stats.intercepts, 1);
  assert.equal(s.meteors.length, 3);
  assert.ok(s.effects.some(fx => fx.type === "blast" && Math.abs(fx.r - 1.525) < 1e-7));
  run(s, 1.1);
  assert.equal(s.meteors.length, 0);
  assert.equal(p.stats.hits, 3);
});

test("貫日只擊中同一人一次，剩餘承載遞減且能被陰術截斷", () => {
  const s = duel({ x: 13 }), [p, foe] = s.actors;
  const third = duel({ x: 15 }).actors[1];
  s.actors.push(third);
  s.stars.push({ x: 17, y: 10, r: .42, charge: 5, owner: foe, live: true, end: 3 });
  startCast(s, p, "pierce", foe); run(s, 1.3);
  assert.ok(Math.abs(foe.hp - 39.2) < 1e-7);
  assert.equal(p.stats.hits, 2);
  assert.equal(p.stats.intercepts, 1);
  const radius = 1 + .035 * (38 * .7 ** 2 + 5);
  assert.ok(s.effects.some(fx => fx.type === "blast" && Math.abs(fx.r - radius) < 1e-7));
});

test("日輪弧段各自湮滅，缺口不再命中，其餘弧段對每人只掃一次", () => {
  const s = duel(), [p, foe] = s.actors;
  const angle = Math.PI / 6;
  Object.assign(foe, { x: p.x + 4.5 * Math.cos(angle), y: p.y + 4.5 * Math.sin(angle) });
  const other = duel({ x: 6 }).actors[1]; s.actors.push(other);
  s.stars.push({ x: p.x + 2 * Math.cos(angle), y: p.y + 2 * Math.sin(angle),
    r: .42, charge: 5, owner: p, live: true, end: 3 });
  startCast(s, p, "ring", foe); run(s, .75);
  assert.deepEqual(s.rings[0].arcs, [false, true, true, true, true, true]);
  assert.equal(p.stats.intercepts, 1);
  run(s, 1);
  assert.equal(foe.hp, 100);
  assert.equal(other.hp, 64);
  assert.equal(p.stats.hits, 1);
});
