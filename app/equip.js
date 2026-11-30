/* 可装性判定 —— 逻辑参照 noro6/kc-web 的 ShipValidation.isValidItem（MIT）
 *
 * 判定顺序：
 *   1. 个别装备的硬编码特例（Ho229 / 試製景雲 / 15m測距儀 / 51cm / 5inch集中配備）
 *   2. api_mst_equip_ship 的按舰覆盖（有条目就以它为准，不再回落）
 *   3. 没有覆盖时，用 api_mst_stype[].api_equip_type（舰种 × 装备种别 矩阵）
 *   4. 名目上的特例由第 1 步处理
 *   5. 每格限制（SHIP_SLOT_EQUIP_RESTRICTIONS）
 *   6. 补强增设槽单独一套（exslot）
 *
 * 用法：
 *   KC.canEquip(shipId, gearId, slotIndex)     // slotIndex 从 0 起；-1 表示不检查格
 */
(function(){
  'use strict';
  const E = window.KC_EQUIP || {};
  const SHIPS = {};
  (window.KC_SHIPS || []).forEach(a => { SHIPS[a[0]] = a; });
  const GEAR = {};
  (window.KC_GEAR || []).forEach(a => { GEAR[a[0]] = a; });

  const stypeEquip = E.stypeEquip || {};
  const shipOverride = E.shipOverride || {};
  const slotRestrict = E.slotRestrict || [];
  const exslotShip = E.exslotShip || {};          // api_mst_equip_exslot_ship，按装备 id
  // 补强增设槽可装种别；优先用 api_mst_equip_exslot，没有就用 noro6 的常量
  const EXPANDED_ITEM_TYPE = (E.exslotTypes && E.exslotTypes.length)
    ? E.exslotTypes.map(Number)
    : [16, 21, 23, 27, 28, 36, 39, 43, 44];
  const EXPAND_SLOT_INDEX = 99;

  const BB_TYPES = [8, 9, 10];          // 戦艦 / 高速戦艦 / 航空戦艦
  const CV_TYPES = [11];                // 正規空母
  const CVB_TYPES = [18];               // 装甲空母
  const CA_TYPES = [5];                 // 重巡洋艦

  /** 单件装备的硬编码特例 */
  function specialDeny(shipType, shipType2, shipVersion, itemId){
    if (itemId === 561) return true;                                    // Ho229：舰娘不可装
    if (itemId === 151 && CVB_TYPES.indexOf(shipType) < 0) return true;  // 試製景雲：仅装甲空母
    if ((itemId === 142 || itemId === 460) && BB_TYPES.indexOf(shipType) < 0) return true; // 15m二重測距儀系：仅战舰系
    if (itemId === 128 || itemId === 281 || itemId === 465){            // 51cm系：大和型(37) 或 長門型改以上(19 且 version>0)
      const ok = shipType2 === 37 || (shipType2 === 19 && shipVersion > 0);
      if (!ok) return true;
    }
    if (itemId === 467){                                                // 5inch連装砲(副砲配置)集中配備
      const ok = CA_TYPES.indexOf(shipType) >= 0 || BB_TYPES.indexOf(shipType) >= 0
        || CV_TYPES.indexOf(shipType) >= 0 || CVB_TYPES.indexOf(shipType) >= 0;
      if (!ok) return true;
    }
    return false;
  }

  /** 该舰在该格是否受限制（返回 true = 不可装） */
  function isSlotRestricted(shipId, slotNumber, itemType, itemId){
    for (let i = 0; i < slotRestrict.length; i++){
      const r = slotRestrict[i];
      if (r.s.indexOf(shipId) < 0 || r.k.indexOf(slotNumber) < 0) continue;
      if (r.d && r.d.indexOf(itemType) >= 0) return true;
      if (r.a && r.a.indexOf(itemType) < 0) return true;
    }
    return false;
  }

  /** 主判定 */
  function canEquip(shipId, gearId, slotIndex, remodel){
    slotIndex = (slotIndex === undefined || slotIndex === null) ? -1 : slotIndex;
    remodel = remodel || 0;                       // 装备改修值（★），补强增设的部分装备要求
    const ship = SHIPS[shipId];
    const gear = GEAR[gearId];
    if (!ship || !gear) return false;

    const shipType = ship[2], shipType2 = ship[3], shipVer = ship[14] || 0;
    const itemType = gear[2];
    const itemKey = String(itemType);

    if (specialDeny(shipType, shipType2, shipVer, gearId)) return false;

    // 按舰覆盖优先
    let map = shipOverride[String(shipId)];
    if (!map){
      const allowed = stypeEquip[String(shipType)];
      if (!allowed) return false;
      map = {};
      allowed.forEach(t => { map[String(t)] = null; });
    }

    // ── 补强增设槽 ──
    if (slotIndex === EXPAND_SLOT_INDEX){
      const ex = exslotShip[String(gearId)];
      if (ex){
        const ids    = Object.keys(ex.api_ship_ids  || {});
        const stypes = Object.keys(ex.api_stypes    || {});
        const ctypes = Object.keys(ex.api_ctypes    || {});
        let isOK = ids.indexOf(String(shipId)) >= 0
                || stypes.indexOf(String(shipType)) >= 0
                || ctypes.indexOf(String(shipType2)) >= 0;
        // 敗者復活：stype 99（タービン系）之类，只要该种别本来就在舰的可装表里
        isOK = isOK || (stypes.indexOf('99') >= 0 && (itemKey in map));

        // 命中专属许可时，以它为准（不满足就明确拒绝）
        if (isOK){
          if ((!ex.api_req_level || remodel >= ex.api_req_level) && (itemKey in map)) return true;
          return false;
        }
        // 不在许可名单里 → 继续走通用流程（noro6 原逻辑就是往下落）
      }
      // 通用：只保留允许进增设槽的种别
      const filtered = {};
      Object.keys(map).forEach(k => { if (EXPANDED_ITEM_TYPE.indexOf(+k) >= 0) filtered[k] = map[k]; });
      map = filtered;
    } else if (slotIndex >= 0 && isSlotRestricted(shipId, slotIndex + 1, itemType, gearId)){
      return false;
    }

    if (!(itemKey in map)) return false;
    const v = map[itemKey];
    if (v === null || v === undefined) return true;
    return Array.isArray(v) && v.indexOf(gearId) >= 0;
  }

  window.KC.canEquip = canEquip;
  window.KC.equipDebug = { stypeEquip, shipOverride, slotRestrict };
})();
