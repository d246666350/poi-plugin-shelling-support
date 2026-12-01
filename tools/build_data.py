# -*- coding: utf-8 -*-
"""把多源数据合并成项目用的数据层。

输入：
  kcwiki wiki/ship.json          （870 艘，含 Lv99 满值、槽位搭载）
  api_start2.json                （742 件装备的权威数值 + api_ctype）
  special-bonuses.nedb           （装备蓝字规则）
  wiki_enemy.json                （深海栖舰）
  improvement.nedb               （可改修装备）

先跑 fetch_sources.py 把源文件下到 tools/.cache/。

输出（projects/kancolle-support/）：
  data-ships.js  data-gear.js  data-bonus.js  data-meta.js
  data-equip.js  data-improve.js  data-enemy.js
"""
import json, io, os, collections

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, ".cache")   # 由 fetch_sources.py 下载
OUT = os.path.join(os.path.dirname(HERE), "lib")   # 插件的 lib/
log = []


def jload(name):
    with io.open(os.path.join(SRC, name), encoding="utf-8") as f:
        return json.load(f)


def jlines(name):
    with io.open(os.path.join(SRC, name), encoding="utf-8") as f:
        return [json.loads(x) for x in f if x.strip()]


wiki_ships = jload("wiki_ship.json")
api = jload("api_start2.json")
bonus_raw = jlines("special-bonuses.nedb")

# ---------- 名称表 ----------
stype_name = {x["api_id"]: x["api_name"] for x in api["api_mst_stype"]}
etype_name = {x["api_id"]: x["api_name"] for x in api["api_mst_slotitem_equiptype"]}

# ---------- 舰船 ----------
api_ship_by_id = {}
for s in api["api_mst_ship"]:
    api_ship_by_id.setdefault(s["api_id"], s)

# 未改造原形 id：沿 api_aftershipid 反向走到底
prev_map = {}
for _s in api["api_mst_ship"]:
    _af = _s.get("api_aftershipid")
    if _af:
        try: prev_map.setdefault(int(_af), _s["api_id"])
        except (TypeError, ValueError): pass

def base_id(x):
    seen = set()
    while x in prev_map and x not in seen:
        seen.add(x)
        x = prev_map[x]
    return x

# 舰船国籍（base id 列表，来源 noro6/kc-web constants/ships.ts，MIT）
COUNTRY_BASE = {
    'US': [65,69,83,84,87,91,93,95,99,102,105,106,107,110,114,116,118,121,122,125],
    'IT': [58,61,64,68,80,92,113,124],
    'GB': [67,78,82,88,108,112,134,135],
    'DE': [47,48,55,57,63],
    'FR': [70,79,128,129,138,139,141],
    'RU': [73,81,131],
    'SE': [89,140],
    'AU': [96],
    'NL': [98],
    'NO': [133],
    'TH': [137],
}
# 注意：noro6 的列表是「舰型 id（api_ctype）」，不是舰 id
COUNTRY_OF_TYPE = {}
for _c, _ids in COUNTRY_BASE.items():
    for _i in _ids:
        COUNTRY_OF_TYPE.setdefault(_i, _c)

ships, miss = [], []
for key, w in wiki_ships.items():
    sid = w.get("_api_id")
    a = api_ship_by_id.get(sid)
    slots = [s.get("size") or 0 for s in (w.get("_equipment") or [])]
    if a is None:
        miss.append(sid)
        ctype, stype = 0, w.get("_type") or 0
        fuel = w.get("_fuel") or 0
        ammo = w.get("_ammo") or 0
    else:
        ctype = a.get("api_ctype") or 0
        stype = a.get("api_stype") or 0
        fuel = a.get("api_fuel_max") or w.get("_fuel") or 0
        ammo = a.get("api_bull_max") or w.get("_ammo") or 0
    # 运：api_start2 的 api_luck 是 [初始, 最大]，不能整个塞进去
    _al = (a or {}).get("api_luck")
    if isinstance(_al, list) and _al:
        luck_val = _al[0] or 0
        luck_max = (_al[1] if len(_al) > 1 else _al[0]) or 0
    else:
        luck_val = w.get("_luck") or 0
        luck_max = w.get("_luck_max") or luck_val

    ships.append([
        sid,
        w.get("_japanese_name") or w.get("_name"),
        stype, ctype,
        w.get("_firepower_max") or 0,
        w.get("_torpedo_max") or 0,
        w.get("_aa_max") or 0,
        w.get("_asw_max") or 0,
        w.get("_evasion_max") or 0,
        w.get("_los_max") or 0,
        fuel, ammo,
        ",".join(str(x) for x in slots),
        len(slots),
        1 if w.get("_remodel_from") else 0,
        base_id(sid) if sid else 0,
        COUNTRY_OF_TYPE.get(ctype if a is not None else (w.get("_type") or 0), 'JP'),
        luck_val,                                                  # 运
        luck_max,                                                  # 满运
        (a or {}).get("api_soku") or 0,                            # 速力 5低速/10高速/15高速+/20最速
    ])
ships.sort(key=lambda r: r[0] or 0)
log.append("ships=%d  (api join miss=%d)" % (len(ships), len(miss)))

# ---------- 装备 ----------
# 注：wiki「装備一覧」的装備可能艦種列经核查是无效数据（612 行全是同一组 9 个值），
# 故此处不再采用，allowed 字段留空待补。
allowed_by_no = {}
log.append("equipability: SKIPPED (wiki 列经核查不可用)")

def numz(v):
    return v if isinstance(v, (int, float)) else 0


# ── 电探的对水上 / 对空分类 ──
# 规则（kcwiki / 日wiki 一致）：装备自身 索敌 >= 5 → 水上电探；对空 >= 2 → 对空电探；
# 两者都满足 = 两用。注意是「装备自身的值」，改修不算。
# 1 = 对水上，2 = 对空，3 = 两者，0 = 都不是
def radar_kind(item):
    if item["api_type"][2] not in (12, 13):
        return 0
    k = 0
    if (item.get("api_saku") or 0) >= 5: k |= 1
    if (item.get("api_tyku") or 0) >= 2: k |= 2
    return k

gear = []
for it in api["api_mst_slotitem"]:
    gid = it["api_id"]
    gear.append([
        gid,
        it.get("api_name"),
        it.get("api_type", [0, 0, 0, 0])[2],   # 装备种别
        numz(it.get("api_houg")),
        numz(it.get("api_raig")),
        numz(it.get("api_baku")),   # api_bakk 恒为 0，爆装是 api_baku
        numz(it.get("api_tyku")),
        numz(it.get("api_tais")),
        numz(it.get("api_saku")),
        numz(it.get("api_houm")),
        numz(it.get("api_kaih")),
        numz(it.get("api_souk")),
        numz(it.get("api_leng")),
        "|".join(allowed_by_no.get(gid, [])),
        radar_kind(it),
    ])
gear.sort(key=lambda r: r[0])
covered = sum(1 for g in gear if g[13])
log.append("gear=%d  (with equipability %d, unknown %d)" % (len(gear), covered, len(gear) - covered))

# ---------- 蓝字 ----------
bonus = []
skipped = collections.Counter()
expanded = 0
for rec in bonus_raw:
    tgt = rec.get("target") or {}
    if tgt.get("kind") == "equipment-type":
        tids = set(tgt.get("equipmentTypeIds") or [])
        gids = [g[0] for g in gear if g[2] in tids]
        expanded += 1
    else:
        gids = tgt.get("equipmentIds") or []
        if not gids and rec.get("equipmentId"):
            gids = [rec["equipmentId"]]
    if not gids:
        skipped["no_target"] += 1
        continue
    for rule in rec.get("rules", []):
        cond = rule.get("conditions") or {}
        b = rule.get("bonus") or {}
        keep = {k: v for k, v in b.items() if k in ("firepower", "torpedo", "bombing")}
        if not keep:
            skipped["no_support_stat"] += 1
            continue
        # 条件原样保留（含 shipBaseIds / shipTypeIds / shipCountries / minImprovement 等）
        for cid in gids:
            bonus.append([cid, cond, keep])
log.append("bonus rules kept=%d  (equipment-type 展开 %d 条记录)  skipped=%s"
           % (len(bonus), expanded, dict(skipped)))
uniq_gear = len({b[0] for b in bonus})
log.append("bonus covers %d distinct equipment" % uniq_gear)

# ---------- 输出 ----------
def dump(fn, var, data):
    p = os.path.join(OUT, fn)
    with io.open(p, "w", encoding="utf-8") as f:
        f.write("/* auto-generated 2026-11-26 — see README for sources */\n")
        f.write("window.%s=" % var)
        f.write(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
        f.write(";\n")
    log.append("%-16s %7.1f KB" % (fn, os.path.getsize(p) / 1024))

meta = {
    "stype": {str(k): v for k, v in stype_name.items()},
    "etype": {str(k): v for k, v in etype_name.items()},
}
dump("data-ships.js", "KC_SHIPS", ships)
dump("data-gear.js", "KC_GEAR", gear)
dump("data-bonus.js", "KC_BONUS", bonus)

# ---------- 可装性 ----------
# 主矩阵：api_mst_stype[].api_equip_type（舰种 × 装备种别，0/1）
stype_equip = {}
for s in api["api_mst_stype"]:
    et_map = s.get("api_equip_type") or {}
    allowed = sorted(int(t) for t, v in et_map.items() if v)
    if allowed:
        stype_equip[s["api_id"]] = allowed
log.append("stype matrix: %d 舰种, %d 装备种别" % (len(stype_equip), len(etype_name)))

# 例外：api_mst_equip_ship（按舰覆盖；值为 null 表示该种别整类可装，[ids] 表示仅这些）
# 注意：这 244 艘船一旦有条目，就**不再回落到舰种矩阵**，而是以这张表为准。
overrides = {}
for sid, v in api["api_mst_equip_ship"].items():
    m = {}
    for t, val in (v.get("api_equip_type") or {}).items():
        m[t] = val
    if m:
        overrides[int(sid)] = m
log.append("equip overrides: %d 艘（含整表放行的）" % len(overrides))

# 每格限制（取自 noro6/kc-web 的 SHIP_SLOT_EQUIP_RESTRICTIONS）
SLOT_RESTRICT = [
    {"s": [553, 554], "k": [3, 4, 5], "d": [2, 3]},
    {"s": [622], "k": [4], "d": [1, 2, 5]},
    {"s": [623], "k": [4], "d": [1, 2, 5, 22]},
    {"s": [624], "k": [4], "d": [1, 2, 5]},
    {"s": [622], "k": [5], "d": [1, 2, 5, 13, 14, 15, 17, 20, 22, 23, 24, 27, 29, 30, 33, 34, 36, 37, 39, 40, 46, 54]},
    {"s": [623], "k": [5], "d": [1, 2, 5, 14, 15, 17, 20, 22, 23, 24, 27, 29, 30, 33, 34, 36, 37, 39, 40, 46, 54]},
    {"s": [624], "k": [5], "d": [1, 2, 5, 14, 15, 17, 20, 22, 23, 24, 27, 29, 30, 33, 34, 36, 37, 39, 40, 46, 54]},
    {"s": [662, 663], "k": [4], "d": [5, 22]},
    {"s": [668], "k": [4], "d": [5]},
    {"s": [968, 963], "k": [4], "d": [1, 5, 13]},
    {"s": [961, 1035], "k": [4], "d": [1, 5]},
    {"s": [743, 744, 745], "k": [4], "a": [21, 43]},
    {"s": [748, 749], "k": [4, 5], "d": [1, 2, 3, 4, 10, 12, 13, 14, 15, 34, 40, 45]},
    {"s": [1071], "k": [4, 5], "d": [1, 2, 5, 10, 11, 45]},
    {"s": [978], "k": [3], "d": [2]},
    {"s": [750, 751], "k": [4], "d": [1, 2, 5, 13, 22, 24]},
    {"s": [752], "k": [4], "d": [1, 5, 24]},
    {"s": [753], "k": [4, 5], "d": [1, 2, 10, 22, 45]},
]

equip_data = {
    "stypeEquip": {str(k): v for k, v in stype_equip.items()},
    "shipOverride": {str(k): v for k, v in overrides.items()},
    "slotRestrict": SLOT_RESTRICT,
    "exslotShip": api.get("api_mst_equip_exslot_ship") or {},
    "exslotLimit": api.get("api_mst_equip_limit_exslot") or {},
    "exslotTypes": api.get("api_mst_equip_exslot") or [],
}
dump("data-equip.js", "KC_EQUIP", equip_data)
dump("data-meta.js", "KC_META", meta)

# ---------- 可改修装备（akashi-list / sakura improvement.nedb） ----------
improve_rows = []
with io.open(os.path.join(SRC, "improvement.nedb"), encoding="utf-8") as f:
    for line in f:
        line = line.strip()
        if not line:
            continue
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if row.get("improvementList"):
            improve_rows.append(int(row["id"]))
improve_rows = sorted(set(improve_rows))
with io.open(os.path.join(OUT, "data-improve.js"), "w", encoding="utf-8") as f:
    f.write("/* akashi-list 改修数据（via @sakura2333/kancolle-data improvement/detail.nedb）\n")
    f.write(" * 可改修装备 %d 件（未列出的按不可改修处理）\n */\n" % len(improve_rows))
    f.write("window.KC_IMPROVE = ")
    f.write(json.dumps(improve_rows, separators=(",", ":")))
    f.write(";\n")
log.append("data-improve.js  %7.1f KB  (%d 件可改修)" % (
    os.path.getsize(os.path.join(OUT, "data-improve.js")) / 1024, len(improve_rows)))

# ---------- 深海栖舰 ----------
enemy_raw = None
with io.open(os.path.join(SRC, "wiki_enemy.json"), encoding="utf-8") as f:
    enemy_raw = json.load(f)
enemy_rows = []
if isinstance(enemy_raw, dict):
    enemy_raw = list(enemy_raw.values())
for x in enemy_raw:
    hp = x.get("_hp") or 0
    armor = x.get("_armor") or 0
    if hp <= 0 or armor <= 0:
        continue
    enemy_rows.append([
        x.get("_api_id"), x.get("_japanese_name") or x.get("_name"),
        x.get("_type") or 0, hp, armor,
        x.get("_evasion") or 0, x.get("_luck") or 0, x.get("_firepower") or 0,
    ])
enemy_rows.sort(key=lambda r: (r[2], r[0]))
with io.open(os.path.join(OUT, "data-enemy.js"), "w", encoding="utf-8") as f:
    f.write("/* 深海栖舰数据（来源 kcwiki/kancolle-data wiki/enemy.json，共 %d 艘）\n" % len(enemy_rows))
    f.write(" * 每行：[id, 日文名, 舰种ID, 耐久, 装甲, 回避(0=未知), 运(0=未知), 火力]\n")
    f.write(" * 用途：按「击沉率」评价支援方案\n */\n")
    f.write("window.KC_ENEMY = ")
    f.write(json.dumps(enemy_rows, ensure_ascii=False, separators=(",", ":")))
    f.write(";\n")
log.append("data-enemy.js    %7.1f KB  (%d 艘)" % (
    os.path.getsize(os.path.join(OUT, "data-enemy.js")) / 1024, len(enemy_rows)))

# ---------- 抽查 ----------
def find_ship(nm):
    return [s for s in ships if s[1] == nm]

log.append("")
for nm in ("大和改二重", "蒼龍改二", "長門改二"):
    h = find_ship(nm)
    log.append("ship %s -> %s" % (nm, h[0] if h else "MISSING"))
log.append("top fire: " + ", ".join("%s=%s" % (s[1], s[4]) for s in sorted(ships, key=lambda x: -x[4])[:5]))

def find_gear(nm):
    return [g for g in gear if g[1] == nm]
for nm in ("46cm三連装砲", "彗星(江草隊)", "32号対水上電探"):
    h = find_gear(nm)
    log.append("gear %s -> %s" % (nm, h[0] if h else "MISSING"))

# 蓝字样例
gmap = {g[0]: g[1] for g in gear}
log.append("bonus sample:")
for b in bonus[:3]:
    log.append("  %s %s" % (gmap.get(b[0]), json.dumps(b[1:], ensure_ascii=False)))

with io.open(os.path.join(OUT, "_build_log.txt"), "w", encoding="utf-8") as f:
    f.write("\n".join(log))
print("done")
