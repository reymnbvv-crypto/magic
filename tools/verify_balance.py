"""從專案的 JSON 驗算技能樹與普通難度的代表戰鬥。"""

import json
from collections import Counter
from fractions import Fraction
from itertools import repeat
from math import log2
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


def mana_cost(spell, mana_max, uses, half_growth, *, start_multiplier=1):
    start = spell["manaPct"]["start"] * start_multiplier
    limit = spell["manaPct"]["limit"]
    # 對數取近似值，其後保留小數精度，扣費與比較共用同一數值。
    log_growth = Fraction(log2(1 + Fraction(uses, half_growth)))
    percent = start + (limit - start) * log_growth / (1 + log_growth)
    return mana_max * percent / 100


def affordable_costs(spells, sequence, mana_max, starting_uses, half_growth):
    """滿魔起手，依序結算付得起的施法。各招只增加自己的使用次數。"""
    mana_left = mana_max
    uses_by_spell = starting_uses.copy()
    costs = []
    for key in sequence:
        uses = uses_by_spell.get(key, 0)
        cost = mana_cost(spells[key], mana_max, uses, half_growth)
        if cost > mana_left:
            break
        costs.append(cost)
        mana_left -= cost
        uses_by_spell[key] = uses + 1
    return costs


def check_mastery(rules, spells):
    player = rules["player"]
    half = rules["combat"]["masteryUsesAtHalfGrowth"]
    assert half > 0 and player["manaPerLevel"] > 0, "熟練半程與每級魔力成長須為正"
    maxima = [
        player["manaAtLevel1"] + (level - 1) * player["manaPerLevel"]
        for level in range(1, player["maxLevel"] + 1)
    ]
    samples = (0, 1, half, 2 * half, 3 * half, 1_000_000 * half)
    for key, spell in spells.items():
        limit = Fraction(spell["manaPct"]["limit"], 100)
        multipliers = [1]
        if "scatter" in spell["effects"]:
            multipliers.append(spell["effects"]["scatter"]["startCostMultiplier"])
        for multiplier in multipliers:
            start = Fraction(spell["manaPct"]["start"] * multiplier, 100)
            assert 0 < start < limit <= 1, (key, "起始費率須低於該技能上界")
            rates = [mana_cost(spell, 1, x, half, start_multiplier=multiplier) for x in samples]
            fresh, once, halfway, twice, triple, veteran = rates
            assert fresh == start and halfway == (start + limit) / 2, key
            assert triple == start + (limit - start) * Fraction(2, 3), key
            assert fresh < once < limit and fresh < halfway < twice < triple < veteran < limit, key
            assert halfway - fresh > twice - halfway > triple - twice, (key, "熟練增幅應逐漸遞減")
            for mana_max in maxima:
                costs = [mana_cost(spell, mana_max, x, half, start_multiplier=multiplier) for x in samples]
                assert costs == [mana_max * rate for rate in rates], (key, mana_max, "費用須隨上限同比例成長")

    print(f"{len(spells)} 招逐一驗算第 1–{len(maxima)} 級耗魔、熟練增幅及各招上界。"
          f"每招成功施放 {half} 次後達到起始與上界的中點。")
    sequence = ("field", "star", "sun_orb")
    mixed = affordable_costs(spells, sequence, maxima[-1], {"field": half, "sun_orb": half}, half)
    assert mixed == [mana_cost(spells[key], maxima[-1], x, half) for key, x in zip(sequence, (half, 0, half))]
    amounts = "、".join(f"{float(cost):.2f}" for cost in mixed)
    print(f"第 {len(maxima)} 級，展界／晦星／陽球各已用 {half}／0／{half} 次，連段各扣 {amounts}。")

    # 兩次展界之間放一次晦星，第二次展界應只比起初多一筆經驗。
    recasts = affordable_costs(spells, ("field", "star", "field"), maxima[-1], {"field": half}, half)
    assert recasts[:2] == mixed[:2] and len(recasts) == 3, "穿插同系法術的費用不符"
    assert recasts[2] == mana_cost(spells["field"], maxima[-1], half + 1, half), "使用次數應按法術累計"


def check_encounters(rules, spells, defaults):
    player, combat = rules["player"], rules["combat"]
    half = combat["masteryUsesAtHalfGrowth"]
    regions = {region["id"]: region for region in rules["world"]["regions"]}
    enemies = {enemy["id"]: enemy for enemy in rules["enemies"]}
    for enemy in enemies.values():
        assert set(enemy["spells"]) <= spells.keys(), enemy["id"]
    for key, spell in spells.items():
        assert spell["castSeconds"] > 0, key
        assert (spell["tier"] == "basic") == (spell["poolUnits"] == 0), key

    orb = spells["sun_orb"]
    orb_damage_per_mana = orb["effects"]["projectile"]["damagePerMana"]
    base_mana = player["manaAtLevel1"]
    base_efficiency = player["efficiencyAtLevel1"]
    for level, uses in ((1, 0), (5, 20), (player["maxLevel"], 60)):
        mana_max = base_mana + (level - 1) * player["manaPerLevel"]
        costs = affordable_costs(spells, repeat("sun_orb"), mana_max, {"sun_orb": uses}, half)
        amounts = "、".join(f"{float(cost):.2f}" for cost in costs)
        print(f"第 {level} 級滿魔 {mana_max}，陽球從 {uses} 次起可連放 {len(costs)} 顆，各耗 {amounts}。")

    guard = enemies["guard"]
    early = regions["early"]
    guard_mana = int(guard["mana"] * early["enemyVitalityScale"] + Fraction(1, 2))
    retaliation = affordable_costs(spells, repeat("sun_orb"), guard_mana, {"sun_orb": early["enemyStartingUses"]}, half)
    health_left = player["healthAtLevel1"]
    for hits, cost in enumerate(retaliation, start=1):
        health_left -= cost * orb_damage_per_mana * guard["efficiency"]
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
        costs = affordable_costs(spells, repeat("sun_orb"), mana_max, {"sun_orb": uses}, half)
        total_damage, spent = 0, 0
        for index, cost in enumerate(costs, start=1):
            damage = cost * orb_damage_per_mana * efficiency
            if index == 2 and enemy_id == "warden":
                damage *= enemy["openingHitMultiplier"]
            total_damage += damage
            spent += cost
            if total_damage >= health:
                print(f"第 {level} 級對{enemy['name']}（生命 {health}），{index} 發命中，"
                      f"傷害 {float(total_damage):.2f}，剩餘魔力 {float(mana_max - spent):.2f}。")
                break
        else:
            raise AssertionError(f"第 {level} 級以一條魔力無法完成 {enemy['name']} 情境")

    combo = ("field", "star", "sun_orb")
    assert sum(spells[key]["manaPct"]["limit"] for key in combo) <= 100, "熟練後整條魔力不足以自引晦星"
    field_cost, star_cost, orb_cost = affordable_costs(spells, combo, base_mana, {}, half)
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
    check_mastery(rules, spell_data["spells"])
    check_encounters(rules, spell_data["spells"], spell_data["defaults"])
