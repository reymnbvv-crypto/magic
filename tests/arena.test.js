import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { advance, startCast } from "../combat/core.js";
import { enemyTurn } from "../combat/enemy-ai.js";
import { buildBudget, initialBuild, judgeExhaustion, makeDuel } from "../arena/duel.js";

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
