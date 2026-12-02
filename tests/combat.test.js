import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { advance, createCombat, costFor, insideDomain, manaCost, startCast, stepDodge } from "../combat/core.js";

const read = key => JSON.parse(readFileSync(new URL("../data/balance/" + key + ".json", import.meta.url)));
const balance = { rules: read("rules"), ...read("spells") };
const world = { left: 0, top: 0, right: 30, bottom: 20, solids: [] };
const base = { x: 10, y: 10, r: .3, moveMps: 4.2, maxMana: 100, maxHp: 100, efficiency: 1,
  spells: ["sun_orb", "field", "star", "ward", "guide", "gates"], uses: {} };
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
