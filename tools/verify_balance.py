"""從專案的 JSON 驗算技能樹與普通難度的代表戰鬥。"""

import json
from collections import Counter
from fractions import Fraction
from pathlib import Path


BALANCE_DIR = Path(__file__).resolve().parents[1] / "data" / "balance"


def read_data(filename):
    with (BALANCE_DIR / filename).open(encoding="utf-8") as source:
        return json.load(source, parse_float=Fraction)


def check_learning(rules, spells, tree):
    nodes = {node["id"]: node for node in tree["nodes"]}
    starting = set(tree["startingSpells"])
    assert len(nodes) == len(tree["nodes"]) and not starting.intersection(nodes), "重複節點"
    assert starting == {key for key, spell in spells.items() if spell["tier"] == "basic"}, "初階清單不符"
    advanced = {key for key, spell in spells.items() if spell["tier"] == "advanced"}
    grants = {key for key, node in nodes.items() if node["kind"] == "spell"}
    assert grants == advanced, "高階法術未對應到解鎖節點"
    refinements = Counter(
        req for node in nodes.values() if node["kind"] == "refinement" for req in node["requires"]
    )
    assert refinements == Counter({key: 1 for key in advanced}), "各招應各有一項精修"

    max_level = rules["player"]["maxLevel"]
    for key, node in nodes.items():
        assert 1 <= node["level"] <= max_level and node["points"] > 0, key
        for req in node["requires"]:
            assert req in starting or (req in nodes and nodes[req]["level"] <= node["level"]), (key, req)
        effect = node["effect"]
        if node["kind"] == "spell":
            assert effect == {"grantSpell": key}, key
        elif "poolCapacityBonus" in effect:
            assert type(effect["poolCapacityBonus"]) is int and effect["poolCapacityBonus"] > 0, key
        else:
            assert effect["modifiers"], key
            for change in effect["modifiers"]:
                base = {"rules": rules, "spells": spells}
                for field in change["target"].split("."):
                    base = base[field]
                if change["op"] == "set":
                    assert type(base) is type(change["value"]), key
                else:
                    assert change["op"] == "add", key
                    assert all(type(v) in (int, Fraction) for v in (base, change["value"])), key

    learned = starting.copy()
    pending = set(nodes)
    while pending:
        ready = {key for key in pending if set(nodes[key]["requires"]) <= learned}
        assert ready, f"技能前置成環或無法學得 {sorted(pending)}"
        learned.update(ready)
        pending -= ready

    progression = rules["progression"]
    regions = len(rules["world"]["regions"])
    levels = regions * progression["milestonesPerRegion"]
    assert levels == max_level - 1, "區域里程碑與等級上限不符"
    main_points = progression["startingPoints"] + levels * progression["pointsPerLevelUp"]
    side_points = regions * progression["optionalLearningSitesPerRegion"] * progression["pointsPerSite"]
    total_cost = sum(node["points"] for node in nodes.values())
    assert main_points + side_points == total_cost, "取得全部學習點與學齊整樹的費用不符"
    print(f"技能樹 {len(nodes)} 個可達節點。主進度 {main_points} 點、探索 {side_points} 點、全樹 {total_cost} 點。")


def mana_cost(spell, mana_max, uses, half_growth):
    start = spell["manaPct"]["start"]
    growth = spell["manaPct"]["limit"] - start
    percent = start + growth * Fraction(uses, uses + half_growth)
    return max(1, int(mana_max * percent / 100))


def affordable_orbs(spell, mana_max, efficiency, uses, half_growth):
    mana_left = mana_max
    casts = []
    while True:
        cost = mana_cost(spell, mana_max, uses, half_growth)
        if cost > mana_left:
            return casts
        damage = cost * spell["effects"]["projectile"]["damagePerMana"] * efficiency
        casts.append((cost, damage))
        mana_left -= cost
        uses += 1


def check_encounters(rules, spells, defaults):
    player, combat = rules["player"], rules["combat"]
    half = combat["masteryUsesAtHalfGrowth"]
    regions = {region["id"]: region for region in rules["world"]["regions"]}
    enemies = {enemy["id"]: enemy for enemy in rules["enemies"]}
    for enemy in enemies.values():
        assert set(enemy["spells"]) <= spells.keys(), enemy["id"]
    for key, spell in spells.items():
        start, limit = (spell["manaPct"][field] for field in ("start", "limit"))
        assert 0 < start <= limit <= 100 and spell["castSeconds"] > 0, key
        assert (spell["tier"] == "basic") == (spell["poolUnits"] == 0), key

    orb = spells["sun_orb"]
    base_mana = player["manaAtLevel1"]
    base_efficiency = player["efficiencyAtLevel1"]
    for uses in (0, 20, 60):
        shots = affordable_orbs(orb, base_mana, base_efficiency, uses, half)
        print(f"初階陽球從 {uses} 次起算，滿魔可連放 {len(shots)} 顆，各耗 {[c for c, _ in shots]}。")

    guard = enemies["guard"]
    early = regions["early"]
    guard_mana = int(guard["mana"] * early["enemyVitalityScale"] + Fraction(1, 2))
    retaliation = affordable_orbs(orb, guard_mana, guard["efficiency"], early["enemyStartingUses"], half)
    health_left = player["healthAtLevel1"]
    for hits, (_, damage) in enumerate(retaliation, start=1):
        health_left -= damage
        if health_left <= 0:
            print(f"滿血開局角色連吃守衛 {hits} 發陽球後倒下。")
            break
    else:
        raise AssertionError("守衛一條魔力都命中仍無法擊倒開局角色")

    # 區域首領的第二發試算命中破綻，其餘都計普通直擊。
    cases = [(1, 0, "early", "scout"), (1, 0, "early", "guard"),
             (5, 20, "middle", "guard"), (player["maxLevel"], 60, "late", "warden")]
    for level, uses, region_id, enemy_id in cases:
        enemy = enemies[enemy_id]
        mana_max = base_mana + (level - 1) * player["manaPerLevel"]
        efficiency = base_efficiency + (level - 1) * player["efficiencyPerLevel"]
        health = int(enemy["health"] * regions[region_id]["enemyVitalityScale"] + Fraction(1, 2))
        casts = affordable_orbs(orb, mana_max, efficiency, uses, half)
        total_damage, spent = 0, 0
        for index, (cost, damage) in enumerate(casts, start=1):
            if index == 2 and enemy_id == "warden":
                damage *= enemy["openingHitMultiplier"]
            total_damage += damage
            spent += cost
            if total_damage >= health:
                print(f"第 {level} 級對{enemy['name']}（生命 {health}），{index} 發命中，"
                      f"傷害 {float(total_damage):.2f}，剩餘魔力 {mana_max - spent}。")
                break
        else:
            raise AssertionError(f"第 {level} 級以一條魔力無法完成 {enemy['name']} 情境")

    combo = [spells[key] for key in ("field", "star", "sun_orb")]
    assert sum(spell["manaPct"]["limit"] for spell in combo) <= 100, "熟練後整條魔力不足以自引晦星"
    field_cost, star_cost, orb_cost = [mana_cost(spell, base_mana, 0, half) for spell in combo]
    amount = star_cost + orb_cost
    blast = rules["annihilation"]
    radius = min(blast["maxRadiusM"], blast["baseRadiusM"] + blast["radiusMPerMana"] * amount)
    center_damage = amount * base_efficiency * blast["damagePerWeightedMana"]
    edge_damage = center_damage * blast["edgeDamageMultiplier"]
    star = spells["star"]
    ball = star["effects"]["stationaryOrb"]
    projectile = orb["effects"]["projectile"]
    assert projectile["rangeM"] >= ball["placeRangeM"], "陽球無法到達晦星最遠放置點"
    lock = combat["switchLockSeconds"] + star.get("extraLockSeconds", defaults["extraLockSeconds"])
    slack = ball["durationSeconds"] - max(lock, combat["globalRecoverySeconds"]) - orb["castSeconds"]
    slack -= Fraction(ball["placeRangeM"], projectile["speedMps"])
    assert slack > 0, "熔斷結束後，陽球來不及引爆最遠處的晦星"
    print(f"開局自引晦星，耗 {field_cost}+{star_cost}+{orb_cost}，湮滅量 {amount}，"
          f"半徑 {float(radius):.2f} 公尺，中心／邊緣傷害 {float(center_damage):g}／{float(edge_damage):g}，"
          f"最遠處餘裕 {float(slack):.2f} 秒。")


if __name__ == "__main__":
    rules = read_data("rules.json")
    spell_data = read_data("spells.json")
    tree = read_data("learning.json")
    assert rules["version"] == spell_data["version"] == tree["version"], "資料版本不一致"
    check_learning(rules, spell_data["spells"], tree)
    check_encounters(rules, spell_data["spells"], spell_data["defaults"])
