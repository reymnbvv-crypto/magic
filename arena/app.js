import { advance, assistedAim, clamp, costFor, gateSiteError, heading, startCast, stepDodge, unavailable } from "../combat/core.js";
import { enemyTurn } from "../combat/enemy-ai.js";
import { buildBudget, court, initialBuild, judgeExhaustion, loadoutChoices, makeDuel } from "./duel.js";
import { drawCourt, paintGlyphs } from "./art.js";

const $ = (id) => document.getElementById(id);
const modal = $("modal"),
  canvas = $("field-canvas"),
  keys = new Set();
const copy = {
  sun_orb: "直線發射一顆陽球。碰上實體陰術時會引爆，爆炸也會傷害自己。",
  field: "腳下展開減速結界。三個實體界眼各維持一側，站在有效區域內才可用高階陰術。",
  star: "在瞄準位置留下晦星。等待換系熔斷結束，再用陽球引爆。",
  ward: "以陽光護身，減輕下一次命中的傷害。也可抵擋湮滅爆炸。",
  guide: "按住施法鍵後移動準星，引導陽球轉向。放手後沿目前方向直飛。",
  scatter: "學會後按 F 或「切換球形」在單球與三球扇射間切換。共用陽球熟練度。",
  meteor: "指定地面，四顆陽球依序轟擊落點。每顆都可能單獨與陰術湮滅。",
  heal: "凝聚暖光回復自己的生命。施法期間移動較慢，回復量由耗魔與效率決定。",
  pierce: "站定蓄力後發出一道直線光芒。每次貫穿都會減弱，碰上實體陰術就會截斷。",
  ring: "從腳下放出向外擴張的日輪。被陰術攔截的弧段會留下缺口。",
  freeze: "停住飛行中的法術、敵人與所有計時。這段時間你只能步行換位。",
  seal: "以暗幕封住結界邊緣，持續傷害域內對手。雙方都能從被擊破的扇區離開。",
  gates: "依序點入口、出口與出射方向。第一顆入門的球會改道。按 J 或「瞄準對手」可自動設門。",
  mark: "瞄準有效結界內的對手留下印記。對方下次成功施法後回到原處，已發出的法術繼續前進。",
  echo: "在有效結界內選一處空地。影身重演你剛才的移動與施法，可誘使對手朝它出手。",
  move_field: "指定方向平移結界。界眼、封界與缺口一起移動，施法者需要自行跟上。",
};
const tactics = {
  guard: "善用陽衣抵擋第一擊，再以直線陽球反擊。利用石柱躲開他的射線。",
  adept: "先展界再放晦星。瞄準界眼能拆開結界，靠近陰球時要留意雙方的陽術。",
};
const storageKey = "eclipse-court.play.v1";
const defaultProfile = () => ({ enemy: "guard", build: [...initialBuild], uses: {}, sound: false });
let data,
  playable,
  choices,
  sim,
  profile = defaultProfile(),
  debug = { level: 1, region: "early", uses: {}, enemy: "guard", testSpell: "", build: [...initialBuild] };
let mode = "play",
  screen = "lobby",
  page = "",
  selection = "sun_orb",
  touchMove = { x: 0, y: 0 };
let previous = 0,
  debt = 0,
  lastHud = 0,
  noticeUntil = 0,
  soundContext,
  gateDraft = null,
  roundConfig;
let holdKey = "",
  stickId = null;
let savedLocally = true;
const playing = () => screen === "fight";
const selectedConfig = () => (mode === "debug" ? debug : profile);
const spellName = (key) =>
  ({ sun_orb: "陽球", field: "陰結界", scatter: "散星術" })[key] || data.spells[key]?.name || key;
const node = (key) => data.learning.nodes.find((n) => n.id === key);
const glyph = (key) => '<i data-glyph="' + key + '"></i>';
const sigil = (key) =>
  '<span class="sigil ' + (data.spells[key]?.school || "yang") + '">' + glyph(key) + "</span>";
const fmt = (n) => Number(n.toFixed(2)).toString();
const number = (value, min, max) =>
  clamp(Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : min, min, max);
const cleanUses = (obj) => Object.fromEntries(playable.map((k) => [k, number(obj?.[k], 0, 1000000000)]));
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(profile));
    savedLocally = true;
  } catch {
    savedLocally = false;
  }
}
function restore() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey));
    if (!value || typeof value !== "object") return;
    const build = Array.isArray(value.build)
      ? [...new Set(value.build)].filter((k) => choices.includes(k))
      : initialBuild;
    profile = {
      enemy: value.enemy === "adept" ? "adept" : "guard",
      build: buildBudget(data, build).valid ? build : [...initialBuild],
      uses: cleanUses(value.uses),
      sound: value.sound === true,
    };
  } catch {
    profile = defaultProfile();
  }
}
function getConfig() {
  const c = selectedConfig();
  return {
    enemy: c.enemy,
    build: [...c.build],
    uses: { ...c.uses },
    level: mode === "debug" ? c.level : 1,
    region: mode === "debug" ? c.region : "early",
    debug: mode === "debug",
    testSpell: mode === "debug" ? c.testSpell : "",
  };
}
function sound(kind) {
  if (!profile.sound || !soundContext || soundContext.state !== "running") return;
  const osc = soundContext.createOscillator(),
    v = soundContext.createGain(),
    t = soundContext.currentTime;
  const base = { blast: 110, hit: 155, start: 270, yin: 310, yang: 510, select: 400 }[kind] || 240;
  osc.type = kind === "blast" ? "triangle" : "sine";
  osc.frequency.setValueAtTime(base, t);
  osc.frequency.exponentialRampToValueAtTime(base * (kind === "start" ? 1.5 : 0.56), t + 0.16);
  v.gain.setValueAtTime(0.0001, t);
  v.gain.exponentialRampToValueAtTime(0.08, t + 0.012);
  v.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  osc.connect(v);
  v.connect(soundContext.destination);
  osc.start(t);
  osc.stop(t + 0.23);
}
function enableAudio() {
  if (!profile.sound) return;
  try {
    soundContext ??= new (window.AudioContext || window.webkitAudioContext)();
    soundContext.resume().catch(() => {});
  } catch {
    /* Silent play still works. */
  }
}
function audioButton() {
  const b = $("audio"),
    label = profile.sound ? "關閉音效" : "開啟音效";
  b.title = label;
  b.setAttribute("aria-label", label);
  b.setAttribute("aria-pressed", String(profile.sound));
  b.innerHTML = glyph(profile.sound ? "sound" : "muted");
  paintGlyphs(b);
}
function setDialog(id, title, html) {
  page = id;
  $("dialog-title").textContent = title;
  $("modal-body").innerHTML = html;
  paintGlyphs(modal);
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function dismiss() {
  const last = page;
  page = "";
  modal.close();
  if (last === "pause") resume();
  if (last === "result") lobby();
}
function escapeDialog(e) {
  e.preventDefault();
  dismiss();
}
modal.addEventListener("cancel", escapeDialog);
$("close").onclick = dismiss;
modal.addEventListener("click", (e) => {
  if (e.target !== modal) return;
  const r = modal.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dismiss();
});
function message(text) {
  $("notice").textContent = text;
  noticeUntil = performance.now() + 1400;
}
function renderBar() {
  const actor = sim.actors[0];
  if (!actor.spells.includes(selection)) selection = actor.spells[0];
  $("spellbar").innerHTML = actor.spells
    .map((key, i) => {
      const school = data.spells[key].school === "yin" ? "陰" : "陽";
      return (
        '<button class="slot" data-spell="' +
        key +
        '" aria-pressed="false" title="選擇' +
        spellName(key) +
        '"><span class="key">' +
        (i + 1) +
        "</span>" +
        sigil(key) +
        '<span class="words"><strong>' +
        spellName(key) +
        "</strong><small>" +
        school +
        "系 · " +
        (i < 2 ? "初階" : "高階") +
        "</small></span></button>"
      );
    })
    .join("");
  if (selectedConfig().build.includes("scatter")) {
    $("spellbar").insertAdjacentHTML(
      "afterend",
      '<button id="shape" class="text-button">切換球形 · 單球（F）</button>',
    );
  }
  for (const b of $("spellbar").children) b.onclick = () => selectSpell(b.dataset.spell);
  if ($("shape")) $("shape").onclick = toggleShape;
  paintGlyphs($("loadout"));
  hud();
}
function selectSpell(k) {
  if (!sim.actors[0].spells.includes(k)) return;
  if (k !== selection) gateDraft = null;
  selection = k;
  if (playing() && k === "gates") message("點選入口，或用 J 自動設門");
  hud();
  sound("select");
}
function toggleShape() {
  if (!selectedConfig().build.includes("scatter") || sim.actors[0].cast || sim.freeze) return;
  sim.actors[0].scatter = !sim.actors[0].scatter;
  $("shape").textContent = "切換球形 · " + (sim.actors[0].scatter ? "三球" : "單球") + "（F）";
  hud();
}
function hud() {
  const [p, e] = sim.actors;
  for (const [id, ratio] of [
    ["php", p.hp / p.maxHp],
    ["pmp", p.mana / p.maxMana],
    ["ehp", e.hp / e.maxHp],
    ["emp", e.mana / e.maxMana],
  ]) {
    $(id).style.transform = "scaleX(" + clamp(ratio, 0, 1) + ")";
  }
  for (const b of $("spellbar").children) {
    const k = b.dataset.spell,
      chosen = k === selection;
    b.classList.toggle("current", chosen);
    b.setAttribute("aria-pressed", String(chosen));
    b.classList.toggle("locked", screen !== "lobby" && !!unavailable(sim, p, k));
  }
}
function lobby() {
  if (modal.open) modal.close();
  page = "";
  screen = "lobby";
  keys.clear();
  resetInput();
  document.body.classList.remove("playing");
  $("hud").hidden = $("touch").hidden = true;
  $("notice").textContent = "";
  $("shape")?.remove();
  const c = getConfig();
  sim = makeDuel(data, c);
  $("page-title").textContent = mode === "debug" ? "調試競技場" : "試煉競技場";
  $("subtitle").textContent =
    mode === "debug" ? "重現固定的等級、熟練度與敵人配置。" : "選擇對手與術式，踏入古庭展開即時魔法對決。";
  $("mode-label").textContent = mode === "debug" ? "調試模式" : "遊玩模式";
  for (const id of ["arena-nav", "debug-nav"]) {
    const on = id === (mode === "debug" ? "debug-nav" : "arena-nav");
    $(id).classList.toggle("active", on);
    if (on) $(id).setAttribute("aria-current", "page");
    else $(id).removeAttribute("aria-current");
  }
  for (const b of document.querySelectorAll("[data-enemy]")) {
    const on = b.dataset.enemy === c.enemy;
    b.classList.toggle("chosen", on);
    b.setAttribute("aria-pressed", String(on));
  }
  $("tactic").textContent = c.testSpell ? "本場對手會先嘗試「" + spellName(c.testSpell) + "」，之後使用陽球。" : tactics[c.enemy];
  $("start").querySelector("span").textContent = mode === "debug" ? "開始調試對決" : "進入對決";
  renderBar();
  drawCourt(canvas, sim, false, 0);
}
function startRound(retry = false) {
  if (!data) return;
  enableAudio();
  if (modal.open) modal.close();
  page = "";
  if (!retry || mode === "play") roundConfig = getConfig();
  sim = makeDuel(data, roundConfig);
  const [p, e] = sim.actors;
  p.aim = { x: e.x, y: e.y };
  resetInput();
  screen = "fight";
  debt = 0;
  previous = performance.now();
  document.body.classList.add("playing");
  $("page-title").textContent = "月蝕庭 · " + e.name + "對決";
  $("foe-name").textContent = e.name;
  $("hud").hidden = $("touch").hidden = false;
  $("shape")?.remove();
  renderBar();
  $("notice").textContent = "";
  canvas.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  sound("start");
}
function resetInput() {
  keys.clear();
  touchMove = { x: 0, y: 0 };
  stickId = null;
  holdKey = "";
  gateDraft = null;
  $("stick").firstElementChild.style.transform = "";
  if (sim) {
    sim.actors[0].guiding = false;
    sim.actors[0].holding = false;
    sim.actors[0].movement = { x: 0, y: 0 };
  }
}
function castAt(point, source) {
  if (!playing()) return;
  const p = sim.actors[0];
  p.aim = { x: point.x, y: point.y };
  p.holding = true;
  holdKey = source;
  let target = p.aim;
  if (selection === "gates" && source === "pointer") {
    const blocked = unavailable(sim, p, selection);
    if (blocked) { gateDraft = null; message(blocked); return; }
    if (!gateDraft?.exit) {
      const reason = gateSiteError(sim, p, target, gateDraft);
      if (reason) { message(reason); return; }
      if (gateDraft) gateDraft.exit = target;
      else gateDraft = { ...target };
      message(gateDraft.exit ? "點選出口朝向" : "點選出口位置");
      return;
    }
    target = { ...gateDraft, angle: heading(gateDraft.exit, target) };
    gateDraft = null;
  } else if (source !== "pointer") {
    target = assistedAim(sim, p, selection, point);
    gateDraft = null;
  }
  const reason = startCast(sim, p, selection, target);
  if (reason) message(reason);
  hud();
}
function releaseHold(source) {
  if (sim && holdKey === source) {
    sim.actors[0].holding = false;
    sim.actors[0].guiding = false;
    holdKey = "";
  }
}
function aimAt(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: clamp((e.clientX - r.left) / r.width, 0, 1) * court.width,
    y: clamp((e.clientY - r.top) / r.height, 0, 1) * court.height,
  };
}
canvas.addEventListener("pointerdown", (e) => {
  if (!playing() || e.button !== 0) return;
  e.preventDefault();
  canvas.focus({ preventScroll: true });
  canvas.setPointerCapture(e.pointerId);
  castAt(aimAt(e), "pointer");
});
canvas.addEventListener("pointermove", (e) => {
  if (playing()) sim.actors[0].aim = aimAt(e);
});
for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
  canvas.addEventListener(type, () => releaseHold("pointer"));
function movement() {
  return {
    x:
      Number(keys.has("KeyD") || keys.has("ArrowRight")) -
      Number(keys.has("KeyA") || keys.has("ArrowLeft")) +
      touchMove.x,
    y:
      Number(keys.has("KeyS") || keys.has("ArrowDown")) -
      Number(keys.has("KeyW") || keys.has("ArrowUp")) +
      touchMove.y,
  };
}
function dodge() {
  if (playing()) {
    gateDraft = null;
    if (!stepDodge(sim, sim.actors[0], movement())) message(sim.freeze ? "時間停滯中，只能步行換位" : "步閃尚未恢復");
  }
}
function pause() {
  if (!playing()) return;
  screen = "paused";
  resetInput();
  setDialog(
    "pause",
    "對決暫停",
    '<p class="intro">雙方動作與法術時間已暫停。</p><div class="actions"><button class="alt" id="forfeit">結束本場</button><button class="primary" id="resume">繼續對決</button></div>',
  );
  $("resume").onclick = dismiss;
  $("forfeit").onclick = () => {
    sim.result = "retreat";
    finish();
  };
}
function resume() {
  screen = "fight";
  previous = performance.now();
  debt = 0;
  canvas.focus({ preventScroll: true });
}
function finish() {
  screen = "result";
  resetInput();
  hud();
  const p = sim.actors[0],
    labels = {
      win: "試煉勝利",
      loss: "試煉落敗",
      draw: "雙方同時倒下",
      spent: "雙方魔力耗盡",
      retreat: "已退出對決",
    };
  const stat = [
    ["成功施法", p.stats.casts + " 次"],
    ["直接命中", p.stats.hits + " 次"],
    ["參與湮滅", p.stats.intercepts + " 次"],
    ["爆炸自傷", fmt(p.stats.selfDamage)],
    ["剩餘魔力", fmt(p.mana) + " / " + p.maxMana],
  ];
  const progress =
    mode === "debug"
      ? "調試數值可重現"
      : savedLocally
        ? "遊玩熟練度已在本機保存"
        : "此瀏覽器只在本次遊玩保留熟練度";
  let html = '<p class="intro">' + sim.actors[1].name + " · " + progress + '</p><div class="report">';
  for (const [key, value] of stat) html += "<div><span>" + key + "</span><b>" + value + "</b></div>";
  html +=
    '</div><div class="actions"><button class="alt" id="prepare">返回配招</button><button class="primary" id="retry">再次挑戰</button></div>';
  setDialog("result", labels[sim.result], html);
  $("prepare").onclick = lobby;
  $("retry").onclick = () => startRound(true);
}
function showHelp() {
  if (playing()) {
    pause();
    return;
  }
  setDialog(
    "help",
    "操作指南",
    '<ul class="help-list"><li><b>移動與步閃</b>　WASD 或方向鍵移動，空白鍵步閃。</li><li><b>選術與施放</b>　按卡上的數字或點卡選術，左鍵瞄準施放，J 鍵自動瞄準。</li><li><b>陰陽換系</b>　施法後會暫時封住另一系。七招高階陰術都要在自己的有效結界內發動。</li><li><b>折徑雙門</b>　依序點選入口、出口與方向，改選術式即可取消。J 鍵也可自動設門。</li><li><b>觸控</b>　拖曳方向盤移動，點場地施法。「瞄準對手」可自動選點。</li><li><b>暫停</b>　按 Esc、P 或場上的暫停鍵。雙方魔力耗盡且場上攻擊消散後，會以平局收場。</li></ul>',
  );
}
function showCodex() {
  if (!data || screen !== "lobby") return;
  const s = sim,
    p = s.actors[0];
  const body = playable
    .map((key) => {
      const sp = data.spells[key],
        cost = costFor(s, p, key);
      const e = sp.effects, details = [];
      const physical = e.domain || e.enclosure || e.shiftDomain ? "界眼為實體" :
        e.projectile || e.barrage || e.piercing || e.ring || e.stationaryOrb ? "實體" : "非實體";
      const duration = e.stationaryOrb?.durationSeconds ?? e.nextHitGuard?.durationSeconds ?? e.domain?.durationBaseSeconds ??
        e.timeStop?.baseSeconds ?? e.portalPair?.baseDurationSeconds ?? e.returnMark?.baseDurationSeconds ??
        e.decoy?.baseReplaySeconds;
      if (duration) details.push("基礎時長 " + duration + " 秒");
      if (e.barrage) details.push(e.barrage.count + " 個落點，間隔 " + e.barrage.intervalSeconds + " 秒");
      if (e.piercing) details.push("最多穿過 " + e.piercing.maxTargets + " 人");
      if (e.ring) details.push(e.ring.segments + " 段光弧，半徑 " + e.ring.maxRadiusM + " 公尺");
      if (e.enclosure) details.push("每 " + e.enclosure.tickIntervalSeconds + " 秒一次，共 " + e.enclosure.ticks + " 次");
      if (e.shiftDomain) details.push("基礎移動 " + e.shiftDomain.baseDistanceM + " 公尺");
      return (
        '<div class="entry">' +
        sigil(key) +
        "<div><strong>" +
        sp.name +
        "</strong> · " + (sp.school === "yin" ? "陰術" : "陽術") + " · " + physical + "<p>" +
        copy[key] +
        "</p><p>使用 " +
        (p.uses[key] || 0) +
        " 次 · 下次耗魔 " +
        fmt(cost) +
        " · 上界 " +
        sp.manaPct.limit +
        "%" +
        " · " + sp.poolUnits + " 格 · 起手 " + sp.castSeconds + " 秒" +
        (details.length ? " · " + details.join(" · ") : "") +
        "</p></div></div>"
      );
    })
    .join("");
  setDialog(
    "codex",
    "術式典籍",
    '<p class="intro">收錄兩招初階與十三招高階術式，耗魔依目前等級與各招熟練度試算。</p><div class="list">' +
      body +
      "</div>",
  );
}
function pickerMarkup(isDebug) {
  const groups = [
    ["高階陽術", choices.filter(k => data.spells[k]?.school === "yang")],
    ["高階陰術", choices.filter(k => data.spells[k]?.school === "yin")],
    ["初階形態", ["scatter"]],
  ];
  const sections = groups.map(([title, ids]) => {
    const cards = ids.map(k => {
      const units = data.spells[k]?.poolUnits ?? 0;
      const price = units + " 格" + (isDebug ? "" : " · " + node(k).points + " 點");
      return `<button type="button" class="entry" data-pick="${k}" title="${copy[k]}" aria-describedby="pick-detail" aria-pressed="false">
        ${sigil(k)}<span><strong>${spellName(k)}</strong><small>${price}</small></span><span class="mark" aria-hidden="true"></span></button>`;
    }).join("");
    return `<section aria-label="${title}"><h3>${title}</h3><div class="pick-grid">${cards}</div></section>`;
  }).join("");
  return `<div class="pool-editor"><div class="pool-head"><h3>本場配招</h3><button type="button" id="clear-build" class="text-button">清空配招</button></div>
    <p class="intro">陽球與陰結界隨身攜帶。${isDebug ? "調試可借用全部高階術式，依本場等級計算技能池格數。" : "選擇要在本場學習並攜帶的術式。"}</p>
    ${sections}<p id="pick-detail" class="intro"></p></div>`;
}
function pickerFooter(action) {
  return `<div class="picker-footer"><div><strong id="pool-budget"></strong><p id="budget-error" class="error" role="status"></p></div>
    <button id="build-save" type="submit" class="primary">${action}</button></div>`;
}
function bindPicker(initial, options) {
  let picked = [...initial];
  const sync = () => {
    const settings = options(), b = buildBudget(data, picked, settings);
    $("pool-budget").textContent = "技能池 " + b.slots + " / " + b.maxSlots + " 格" +
      (settings.debug ? "" : " · 學習點 " + b.points + " / " + b.maxPoints);
    $("build-save").disabled = !b.valid;
    $("budget-error").textContent = b.valid ? "" : "此等級的技能池容量不足，請卸下術式。";
    for (const button of modal.querySelectorAll("[data-pick]")) {
      const on = picked.includes(button.dataset.pick);
      button.classList.toggle("selected", on);
      button.setAttribute("aria-pressed", String(on));
      button.querySelector(".mark").textContent = on ? "✓" : "＋";
    }
  };
  for (const button of modal.querySelectorAll("[data-pick]")) {
    const describe = () => { $("pick-detail").textContent = spellName(button.dataset.pick) + "　" + copy[button.dataset.pick]; };
    button.onfocus = describe;
    button.onclick = () => {
      describe();
      const key = button.dataset.pick, removing = picked.includes(key);
      const next = removing ? picked.filter(id => id !== key) : [...picked, key];
      if (!removing && !buildBudget(data, next, options()).valid) {
        $("budget-error").textContent = options().debug ? "技能池格數不足，請先卸下一招。" : "學習點或技能池格數不足，請先卸下一項。";
        return;
      }
      picked = next;
      sync();
    };
  }
  $("clear-build").onclick = () => { picked = []; sync(); };
  sync();
  return { sync, read: () => [...picked] };
}
function editBuild() {
  if (!data || screen !== "lobby") return;
  const isDebug = mode === "debug";
  setDialog("build", "調整配招", '<form id="build-form">' + pickerMarkup(isDebug) + pickerFooter("套用配招") + '</form>');
  const picks = bindPicker(selectedConfig().build, () => ({ level: isDebug ? debug.level : 1, debug: isDebug }));
  $("build-form").onsubmit = e => {
    e.preventDefault();
    if ($("build-save").disabled) return;
    selectedConfig().build = picks.read();
    if (!isDebug) save();
    lobby();
  };
}
function editDebug() {
  if (!data || screen !== "lobby") return;
  if (mode !== "debug") debug.enemy = profile.enemy;
  const input = (id, v, max, min = 0) =>
    `<input name="${id}" type="number" step="1" min="${min}" max="${max}" value="${v}" required>`;
  const fields = playable.map(k =>
    "<label>" + spellName(k) + "使用次數" + input(k, debug.uses[k] || 0, 1000000000) + "</label>").join("");
  const option = (key, label, value) => `<option value="${key}" ${key === value ? "selected" : ""}>${label}</option>`;
  const regions = data.rules.world.regions.map(r => option(r.id, r.name, debug.region)).join("");
  const tests = [option("", "沿用對手原本招式", debug.testSpell),
    ...playable.map(k => option(k, spellName(k), debug.testSpell))].join("");
  setDialog("debug", "調試台", `<p class="intro">固定雙方條件重試同一場。調試的施法次數獨立於遊玩紀錄。</p>
    <form id="debug-form"><div class="formrows"><label>角色等級${input("level", debug.level, data.rules.player.maxLevel, 1)}</label>
    <label>敵人區域強度<select name="region">${regions}</select></label>
    <label>對手試招<select name="testSpell">${tests}</select></label></div>
    ${pickerMarkup(true)}<details class="mastery"><summary>逐招熟練度</summary><div class="formrows">${fields}</div></details>
    ${pickerFooter("套用調試條件")}</form>`);
  const form = $("debug-form");
  const settings = () => ({ level: number(form.elements.level.value, 1, data.rules.player.maxLevel), debug: true });
  const picks = bindPicker(debug.build, settings);
  form.elements.level.oninput = picks.sync;
  form.onsubmit = e => {
    e.preventDefault();
    const build = picks.read();
    if (!buildBudget(data, build, settings()).valid) { picks.sync(); return; }
    const f = new FormData(form);
    debug = { ...debug, level: settings().level, region: f.get("region"), testSpell: f.get("testSpell"),
      build, uses: cleanUses(Object.fromEntries(f)) };
    mode = "debug";
    lobby();
  };
}
window.addEventListener("keydown", (e) => {
  if (!data || e.altKey || e.ctrlKey || e.metaKey) return;
  if (playing()) {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Enter", "Escape"].includes(e.code))
      e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    if (e.code === "Escape" || e.code === "KeyP") pause();
    else if (e.code === "Space") dodge();
    else if (e.code === "KeyJ") castAt(sim.actors[1], "key");
    else if (e.code === "KeyF") toggleShape();
    else if (/^Digit[1-9]$/.test(e.code)) selectSpell(sim.actors[0].spells[Number(e.code.slice(-1)) - 1]);
  } else if (screen === "paused" && e.code === "KeyP" && !e.repeat) dismiss();
});
window.addEventListener("keyup", (e) => {
  keys.delete(e.code);
  if (e.code === "KeyJ") releaseHold("key");
});
window.addEventListener("blur", () => {
  if (playing()) pause();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && playing()) pause();
});
const stick = $("stick");
function dragStick(e) {
  if (e.pointerId !== stickId) return;
  const rect = stick.getBoundingClientRect(),
    x = (e.clientX - rect.left - rect.width / 2) / (rect.width * 0.38),
    y = (e.clientY - rect.top - rect.height / 2) / (rect.height * 0.38),
    d = Math.max(1, Math.hypot(x, y));
  touchMove = { x: x / d, y: y / d };
  stick.firstElementChild.style.transform =
    "translate(" + touchMove.x * 17 + "px," + touchMove.y * 17 + "px)";
}
stick.onpointerdown = (e) => {
  if (!playing()) return;
  e.preventDefault();
  stickId = e.pointerId;
  stick.setPointerCapture(stickId);
  dragStick(e);
};
stick.onpointermove = dragStick;
stick.onlostpointercapture = () => {
  stickId = null;
  touchMove = { x: 0, y: 0 };
  stick.firstElementChild.style.transform = "";
};
$("touch-dodge").onclick = dodge;
$("touch-cast").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  e.currentTarget.setPointerCapture(e.pointerId);
  castAt(sim.actors[1], "touch");
});
for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
  $("touch-cast").addEventListener(type, () => releaseHold("touch"));
$("pause").onclick = pause;
$("help").onclick = showHelp;
$("audio").onclick = () => {
  profile.sound = !profile.sound;
  save();
  enableAudio();
  audioButton();
  sound("select");
};
$("start").onclick = () => startRound();
$("edit-build").onclick = editBuild;
$("codex-nav").onclick = showCodex;
$("debug-nav").onclick = editDebug;
$("arena-nav").onclick = () => {
  if (data && screen === "lobby") {
    mode = "play";
    lobby();
  }
};
for (const b of document.querySelectorAll("[data-enemy]"))
  b.onclick = () => {
    if (!data || screen !== "lobby") return;
    selectedConfig().enemy = b.dataset.enemy;
    if (mode === "play") save();
    lobby();
    sound("select");
  };
function frame(now) {
  const elapsed = Math.min(0.12, (now - (previous || now)) / 1000);
  previous = now;
  if (playing()) {
    debt += elapsed;
    while (debt >= 1 / 120 && playing()) {
      sim.actors[0].movement = movement();
      enemyTurn(sim);
      advance(sim, 1 / 120);
      judgeExhaustion(sim);
      debt -= 1 / 120;
      for (const ev of sim.events) {
        if (ev.type === "cast" && ev.actor === "player" && mode === "play") {
          profile.uses = { ...sim.actors[0].uses };
          save();
        }
        sound(ev.type === "cast" ? data.spells[ev.key].school : ev.type);
      }
      sim.events.length = 0;
      if (sim.result) finish();
    }
    if (now - lastHud > 75) {
      hud();
      lastHud = now;
    }
    if (gateDraft && gateSiteError(sim, sim.actors[0], gateDraft)) gateDraft = null;
    if (now > noticeUntil) $("notice").textContent = gateDraft ? (gateDraft.exit ? "點選出口朝向" : "點選出口位置") : "";
  }
  if (sim && (screen === "fight" || screen === "lobby" || screen === "result"))
    drawCourt(canvas, sim, screen === "fight", screen === "lobby" ? now / 1000 : sim.time, gateDraft);
  requestAnimationFrame(frame);
}
paintGlyphs();
audioButton();
try {
  const [rules, book, learning] = await Promise.all(
    ["rules", "spells", "learning"].map(async (name) => {
      const res = await fetch(new URL("../data/balance/" + name + ".json", import.meta.url));
      if (!res.ok) throw Error(name);
      return res.json();
    }),
  );
  data = { rules, ...book, learning };
  playable = Object.keys(data.spells);
  choices = loadoutChoices(data);
  restore();
  audioButton();
  lobby();
  $("start").disabled = false;
  $("load-status").textContent = "";
  requestAnimationFrame(frame);
} catch (error) {
  $("load-status").textContent = "無法載入戰鬥資料，請重新整理。";
  console.error("載入競技場失敗", error);
}
