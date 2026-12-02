import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { advance, createCombat, costFor, insideDomain, manaCost, startCast, stepDodge } from "../combat/core.js";
import { createEnemyBrain, enemyTurn } from "../combat/enemy-ai.js";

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

function openField(s) {
  const p = s.actors[0];
  assert.equal(startCast(s, p, "field", p), "");
  run(s, .8);
  return p.field;
}

test("停晷定住落羽、魔力與全場時鐘，只容許步行；復時依對手反應延遲", () => {
  const s = duel({ x: 16, reactionSeconds: .55 }), [p, foe] = s.actors;
  openField(s);
  startCast(s, foe, "meteor", p); run(s, .3);
  startCast(s, p, "freeze", p); run(s, .4);
  assert.ok(s.freeze);
  const at = s.time, mana = p.mana, foeMana = foe.mana, eyeEnd = p.field.end, original = foe.x;
  const brain = createEnemyBrain(foe);
  p.movement = { x: -1, y: 0 };
  foe.movement = { x: 1, y: 0 };
  assert.ok(startCast(s, p, "field", p));
  assert.equal(stepDodge(s, p, p.movement), false);
  enemyTurn(s, brain); run(s, 1);
  assert.equal(s.time, at); assert.equal(p.mana, mana); assert.equal(foe.mana, foeMana);
  assert.equal(foe.x, original); assert.equal(p.field.end, eyeEnd);
  assert.equal(s.meteors.length, 4); assert.ok(p.x < 6);
  run(s, .2); assert.equal(s.freeze, null);
  enemyTurn(s, brain); assert.equal(brain.nextDecision, .55);
  p.movement.x = 0; run(s, .56);
  assert.ok(s.meteors.length < 4); assert.equal(p.hp, 100);
  enemyTurn(s, brain); assert.ok(brain.nextDecision > s.time);
});

test("鎖月庭封住雙向步行與步閃，只傷域內敵人；界眼失效可從缺口離開", () => {
  const s = duel({ x: 14 }), [p, foe] = s.actors;
  const field = openField(s);
  startCast(s, p, "seal", p); run(s, .5);
  foe.movement.x = 1;
  stepDodge(s, foe, foe.movement); run(s, 1.1);
  assert.ok(foe.x <= 15); assert.equal(foe.hp, 90.5); assert.equal(p.hp, 100);
  p.x = 16; p.y = 11; p.movement.x = -1; run(s, .55);
  assert.ok(p.x > 14.8);
  field.eyes[1].live = false; run(s, 1);
  assert.ok(foe.x > 16 && p.x < 14.7); assert.equal(foe.hp, 90.5);
  run(s, 2); assert.equal(field.seal, null); assert.equal(foe.hp, 90.5);
});

test("雙門由玩家指定兩端與方向，穿門的來球保留承載、剩餘射程及所有者", () => {
  const s = duel({ x: 17 }), [p, foe] = s.actors;
  openField(s);
  const inlet = { x: 13, y: 10, exit: { x: 10, y: 13 }, angle: Math.PI / 2 };
  assert.ok(startCast(s, p, "gates", { ...inlet, exit: { x: 20, y: 10 } }));
  assert.equal(p.uses.gates, undefined);
  assert.equal(startCast(s, p, "gates", inlet), ""); run(s, .4);
  startCast(s, foe, "sun_orb", p); run(s, .55);
  assert.equal(p.gate, null);
  const ball = s.balls[0];
  assert.equal(ball.owner, foe); assert.equal(ball.charge, 24);
  assert.ok(ball.left < 10 && ball.left > 6 && ball.y > 13);
  assert.equal(ball.x, 10);
});

test("返影印在成功出手後傳回，法球仍從出手處發出；被占的位置就近落腳", () => {
  const s = duel({ x: 13 }), [p, foe] = s.actors;
  openField(s); assert.equal(startCast(s, p, "mark", foe), ""); run(s, .4);
  const markX = foe.x;
  foe.x = 16;
  startCast(s, foe, "sun_orb", p); stepDodge(s, foe, { x: 1, y: 0 }); run(s, .5);
  assert.ok(p.mark); assert.equal(foe.uses.sun_orb, undefined);
  p.x = markX;
  const origin = foe.x;
  startCast(s, foe, "sun_orb", { x: 25, y: 10 }); run(s, .2);
  assert.equal(p.mark, null);
  assert.ok(s.balls[0].x > origin);
  const d = Math.hypot(foe.x - p.x, foe.y - p.y);
  assert.ok(d >= .6 && d <= 1);
});

test("留影戲重演路徑且能誘使守衛朝影身出手，影身無碰撞與施法經驗", () => {
  const s = duel({ x: 16, id: "guard", reactionSeconds: .1, recognizeIllusionSeconds: 1.2,
    minReleaseIntervalSeconds: 1 }), [p, foe] = s.actors;
  openField(s); p.movement.y = 1; run(s, .3); p.movement.y = 0;
  assert.equal(startCast(s, p, "echo", { x: 12, y: 8 }), ""); run(s, .25);
  const echo = p.echo, used = { ...p.uses };
  assert.ok(echo);
  const brain = createEnemyBrain(foe); brain.phase = 1;
  enemyTurn(s, brain); assert.ok(foe.cast);
  assert.ok(Math.abs(foe.cast.target.y - echo.y) < .05);
  run(s, 1); assert.ok(echo.y > 8);
  assert.equal(p.hp, 100); assert.equal(foe.stats.hits, 0);
  run(s, .8); assert.equal(p.echo, null); assert.deepEqual(p.uses, used);
});

test("移宮平移界眼與封界、保留已破扇區，碰到石柱時停止", () => {
  const s = duel(), [p] = s.actors;
  s.world = { ...s.world, solids: [{ x: 12, y: 10, r: .5 }] };
  const f = openField(s), end = f.end, oldX = f.eyes.map(eye => eye.x);
  f.eyes[0].live = false;
  startCast(s, p, "seal", p); run(s, .9);
  assert.equal(startCast(s, p, "move_field", { x: 18, y: 10 }), ""); run(s, 1.3);
  assert.ok(Math.abs(f.x - 11.5) < 1e-6);
  assert.equal(f.end, end); assert.ok(f.seal);
  assert.equal(f.eyes[0].live, false);
  f.eyes.forEach((eye, i) => assert.ok(Math.abs(eye.x - oldX[i] - 1.5) < 1e-6));
});

test("指定試招的對手能逐一施展全部十五招，高階陰術先展界", () => {
  for (const [key, spell] of Object.entries(balance.spells)) {
    const s = duel({ x: 17, id: "guard", reactionSeconds: .55, minReleaseIntervalSeconds: 1.7,
      recognizeIllusionSeconds: 1.2, testSpell: key, uses: { [key]: 10 } });
    const foe = s.actors[1], brain = createEnemyBrain(foe);
    for (let i = 0; i < 1600 && foe.uses[key] === 10 && !s.result; i++) {
      enemyTurn(s, brain);
      advance(s, 1 / 120);
    }
    assert.equal(foe.uses[key], 11, key);
    if (spell.school === "yin" && spell.tier === "advanced") assert.equal(foe.uses.field, 1, key);
  }
});
