import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { advance, assistedAim, startCast } from "../combat/core.js";
import { enemyTurn } from "../combat/enemy-ai.js";
import { buildBudget, initialBuild, judgeExhaustion, loadoutChoices, makeDuel } from "../arena/duel.js";

const read = key => JSON.parse(readFileSync(new URL("../data/balance/" + key + ".json", import.meta.url)));
const data = { rules: read("rules"), ...read("spells"), learning: read("learning") };
function fight(enemy, attacks) {
  const config = { enemy, level: 1, region: "early", build: initialBuild, uses: {} };
  const s = makeDuel(data, config), [p, e] = s.actors;
  for (let tick = 0; tick < 3600 && !s.result; tick++) {
    if (attacks && tick % 100 === 0) startCast(s, p, "sun_orb", e);
    enemyTurn(s); advance(s, 1 / 120); judgeExhaustion(s);
  }
  assert.deepEqual(config.uses, {});
  return { outcome: s.result, time: s.time, playerUses: p.uses, enemyUses: e.uses };
}
test("兩個試煉都能正常結束，調試條件重打可重現", () => {
  for (const id of ["guard","adept"]) {
    const win = fight(id,true);
    assert.equal(win.outcome,"win");
    assert.deepEqual(win,fight(id,true));
    const loss = fight(id,false);
    assert.equal(loss.outcome,"loss");
    if (id === "adept") assert.ok(loss.enemyUses.field && loss.enemyUses.star && loss.enemyUses.sun_orb);
  }
});
test("配招遵守開局點數與容量", () => {
  assert.equal(buildBudget(data, initialBuild).valid,true);
  assert.equal(buildBudget(data, ["star","guide"]).valid,false);
  assert.equal(buildBudget(data, ["scatter","guide"]).valid,true);
});

test("調試借用十三招，容量隨等級增加，重複、未知及超格配招均無效", () => {
  const high = Object.keys(data.spells).filter(k => data.spells[k].tier === "advanced");
  assert.equal(high.length, 13);
  assert.deepEqual(loadoutChoices(data), [...high, "scatter"]);
  for (const key of high) assert.ok(buildBudget(data, [key]).valid, key);
  const settings = level => ({ level, debug: true });
  for (const [level, slots] of [[1,2], [3,2], [4,3], [6,3], [7,4], [10,4]]) {
    assert.equal(buildBudget(data, [], settings(level)).maxSlots, slots);
  }
  assert.ok(buildBudget(data, ["star", "guide"], settings(1)).valid);
  assert.ok(!buildBudget(data, ["meteor", "freeze"], settings(4)).valid);
  assert.ok(buildBudget(data, ["meteor", "freeze", "scatter"], settings(7)).valid);
  assert.ok(!buildBudget(data, ["ward", "ward"], settings(7)).valid);
  assert.ok(!buildBudget(data, ["missing"], settings(7)).valid);
});

test("十五招均能由實際對決配招施放，陰術須先展界，重試保留原始熟練", () => {
  function tick(s, count) { for (let i = 0; i < count; i++) advance(s, 1 / 120); }
  for (const [key, spell] of Object.entries(data.spells)) {
    const config = { enemy: "guard", level: 1, region: "early", debug: true, testSpell: "meteor",
      build: spell.tier === "advanced" ? [key] : [], uses: { [key]: 32 } };
    const s = makeDuel(data, config), [p, e] = s.actors;
    Object.assign(e, { x: p.x + 3, y: p.y });
    assert.ok(p.spells.includes(key), key);
    assert.deepEqual(e.spells, ["sun_orb", "field", "meteor"]);
    if (spell.school === "yin" && spell.tier === "advanced") {
      assert.match(startCast(s, p, key, e), /結界/);
      assert.equal(startCast(s, p, "field", p), ""); tick(s, 90);
    }
    assert.equal(startCast(s, p, key, assistedAim(s, p, key, e)), "", key);
    tick(s, Math.ceil(spell.castSeconds * 120) + 1);
    assert.equal(p.uses[key], 33, key);
    assert.equal(makeDuel(data, config).actors[0].uses[key], 32);
  }
});

test("落羽和封界尚在場時不會提早耗盡平局，也會檢查可負擔的其他攻擊", () => {
  const s = makeDuel(data, { enemy: "guard", level: 1, region: "early", debug: true, build: ["ring"], uses: { sun_orb: 100000 } });
  const [p, e] = s.actors; p.mana = 34; e.mana = 0;
  judgeExhaustion(s); assert.equal(s.exhaustedSince, null);
  p.scatter = true; p.uses.sun_orb = 0; p.mana = 25;
  judgeExhaustion(s); assert.equal(s.exhaustedSince, null);
  p.mana = 0; s.meteors.push({}); s.time = 10; judgeExhaustion(s);
  assert.equal(s.exhaustedSince, null);
  s.meteors.length = 0; p.field = { seal: {} }; judgeExhaustion(s);
  assert.equal(s.exhaustedSince, null);
  p.field = null; judgeExhaustion(s); s.time += 3.1; judgeExhaustion(s); assert.equal(s.result, "spent");
});
