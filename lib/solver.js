/* 炮击支援 配装求解器
 *
 * 装备来源两种模式：
 *   ① 默认：数量无限，★ 取「能触发蓝字奖励的最高值」（★10）
 *   ② 导入库存：[{"id":75,"lv":0}] → 只在这些装备里选，件数受库存限制，★ 用各自的 lv
 *
 * 蓝字规则语义（照 noro6/kc-web 的 Bonus 定义）：
 *   - 没有 equipmentCount → 可累加，每装备一件加一次
 *   - 有 equipmentCount   → 达到该件数时只加一次
 *   - minImprovement      → 该装备自身 ★ ≥ N
 *   - requires.*          → 组合条件（装备/电探/国籍/★★★★ 等）
 */
(function(){
  'use strict';
  const SHIPS = {};
  (window.KC_SHIPS || []).forEach(a => { SHIPS[a[0]] = a; });
  const GEAR = {};
  (window.KC_GEAR || []).forEach(a => { GEAR[a[0]] = a; });
  const BONUS = window.KC_BONUS || [];

  // 炮击支援能用到、且有意义的种别：主砲 / 副砲 / 舰爆 / 舰攻 / 电探 / 高射装置 / 机铳 / 航空要員
  // 航空要員（35）里有「熟練甲板要員+航空整備員」（俗称扳手）火力 +7，是空母增设槽的常客
  // （高射装置与机铳本身不加多少火力，但它们带「命中」，而命中是第二目标）
  const RELEVANT = [1, 2, 3, 4, 7, 8, 12, 13, 16, 21, 35];
  const CV_TYPES = [7, 11, 18];
  const ENEMY_ID = 1500;
  const STATS = ['firepower', 'torpedo', 'bombing'];
  const RADAR_TYPES = [12, 13];
  const AUTO_STAR = 10;          // 可改修装备的 ★ 上限
  // 改修数据（akashi-list）：只列「能改修」的装备；不在表里的无法改修，★只能是 0
  const IMPROVABLE = (function(){
    const set = new Set();
    (window.KC_IMPROVE || []).forEach(id => set.add(id));
    return set;
  })();

  /** 自动模式下的默认 ★：能改修的按上限 10，不能改修的按 0 */
  function defaultStar(gid){ return IMPROVABLE.has(gid) ? AUTO_STAR : 0; }

  const BONUS_BY_GEAR = {};
  BONUS.forEach(b => { (BONUS_BY_GEAR[b[0]] = BONUS_BY_GEAR[b[0]] || []).push(b); });

  const isCV = (stype) => CV_TYPES.indexOf(stype) >= 0;

  /* ── 舰娘数据（等级 / 运 / 打孔），默认 99 级、基础运、已打孔 ── */
  let fleet = null;              // { shipId: { lv, luck, exslot } }

  let fleetList = [];            // 每个「个体」一条（同 ID 可以有多个）

  /* ───────── 多格式导入 ─────────
   * 支持：
   *  1. 导出插件 ships.txt：  [{"id","lv","st","exp","ex"}]
   *  2. noro6 存盘：          {"manager":"{...}"} → fleetInfo.fleets[].ships[]
   *  3. noro6 编成对象：      {"fleetInfo":{"fleets":[{"ships":[...]}]}}
   *  4. noro6 舰船数组：      [{"i","lv","lu","is","ex","re"}]
   */

  function shipIdOf(x){
    if (!x) return 0;
    if (x.api_ship_id !== undefined) return +x.api_ship_id;   // 原始 API
    if (x.i !== undefined) return +x.i;                        // noro6
    if (x.id !== undefined) return +x.id;                      // 插件
    return 0;
  }

  /** 基础运（含改造后的上限） */
  function baseLuckOf(id){
    const s = SHIPS[id];
    return s ? (s[17] || 0) : 0;
  }

  /**
   * 从近代化改修值推出运。
   * 参考 noro6 convert.ts：
   *   [0]=火力 [1]=雷装 [2]=対空 [3]=装甲 [4]=運 [5]=耐久 [6]=対潜
   */
  function luckFromImprovement(x, id){
    const st = (x.api_kyouka !== undefined) ? x.api_kyouka : x.st;
    if (Array.isArray(st) && st.length >= 7 && st[4] !== undefined && st[4] !== null){
      return baseLuckOf(id) + (+st[4] || 0);
    }
    return undefined;
  }

  function normShip(x){
    const id = shipIdOf(x);
    if (!id) return null;
    const e = { id: id };
    const lv = (x.lv !== undefined) ? x.lv : (x.api_lv !== undefined ? x.api_lv : x.level);
    if (lv !== undefined && lv !== null) e.lv = +lv || 99;

    // 運：优先直接给的（noro6 的 lu）；否则用近代化改修值推（st[4]）
    const lu = (x.lu !== undefined) ? x.lu : x.luck;
    if (lu !== undefined && lu !== null){
      e.luck = +lu;
    } else {
      const derived = luckFromImprovement(x, id);
      if (derived !== undefined) e.luck = derived;
    }

    // 士气（poi 的 api_cond）：闪 = 50 以上
    const cond = (x.cond !== undefined) ? x.cond : x.api_cond;
    if (cond !== undefined && cond !== null) e.cond = +cond;

    // 打孔：noro6 用 re / ex 对象；插件用 ex 数字（-1 未打孔）
    if (x.exslot !== undefined){
      e.exslot = !!x.exslot;
    } else if (x.ex !== undefined && x.ex !== null){
      if (typeof x.ex === 'object') e.exslot = !!x.ex.i || !!x.re;
      else e.exslot = (+x.ex !== -1);
    } else if (x.re !== undefined){
      e.exslot = !!x.re;
    }
    return e;
  }

  function collectItems(x, out){
    const arr = x.is || x.items || [];
    if (Array.isArray(arr)){
      arr.forEach(it => {
        const gid = it && (it.i !== undefined ? +it.i : +it.id);
        if (!gid) return;
        out.push({ id: gid, lv: +(it.r !== undefined ? it.r : (it.lv !== undefined ? it.lv : 0)) || 0 });
      });
    }
    const ex = x.ex;
    if (ex && typeof ex === 'object' && ex.i) out.push({ id: +ex.i, lv: +(ex.r || 0) || 0 });
  }

  function parseAnyImport(raw){
    let obj = raw;
    if (typeof raw === 'string') obj = JSON.parse(raw);
    // noro6 存盘：manager 里是 JSON 字符串
    if (obj && typeof obj.manager === 'string' && obj.manager){
      try { obj = JSON.parse(obj.manager); } catch (e) { /* 保持原样 */ }
    }
    const ships = [], items = [];
    const takeShips = (arr) => {
      if (!Array.isArray(arr)) return;
      arr.forEach(s => {
        const n = normShip(s);
        if (n){ ships.push(n); collectItems(s, items); }
      });
    };
    if (obj && Array.isArray(obj.items)){
      obj.items.forEach(it => {
        const gid = it && (it.i !== undefined ? +it.i : +it.id);
        if (gid) items.push({ id: gid, lv: +(it.r !== undefined ? it.r : (it.lv || 0)) || 0 });
      });
    }
    if (Array.isArray(obj)) takeShips(obj);
    else if (obj && obj.fleetInfo && obj.fleetInfo.fleets) obj.fleetInfo.fleets.forEach(f => takeShips(f.ships));
    else if (obj && Array.isArray(obj.fleets)) obj.fleets.forEach(f => takeShips(f.ships));
    else if (obj && Array.isArray(obj.ships)) takeShips(obj.ships);
    else if (obj && obj.ship) takeShips([obj.ship]);
    return { ships: ships, items: items };
  }

  function parseFleet(list){
    if (!Array.isArray(list)) return null;
    const map = {};
    const arr = [];
    list.forEach(x => {
      const id = +x.id;
      if (!id) return;
      const e = { id: id };
      if (x.lv !== undefined && x.lv !== null) e.lv = +x.lv || 99;
      if (x.luck !== undefined && x.luck !== null) e.luck = +x.luck;
      if (x.exslot !== undefined){
        e.exslot = !!x.exslot;
      } else if (x.ex !== undefined && x.ex !== null){
        // 导出插件格式：ex = -1 未打孔 / 0 已打孔空着 / >0 装着装备
        e.exslot = (+x.ex !== -1);
      }
      arr.push(e);
      if (!map[id] || (e.lv || 0) > (map[id].lv || 0)) map[id] = e;   // 同 ID 取等级高的
    });
    fleetList = arr;
    return Object.keys(map).length ? map : null;
  }
  function setFleet(list){ fleet = parseFleet(list); return fleet ? fleetList.length : 0; }
  function clearFleet(){ fleet = null; fleetList = []; }
  function getFleet(){ return fleet; }
  function getFleetList(){ return fleetList; }

  /** 某艘舰的等级 / 运 / 是否打孔（未导入的走默认） */
  function fleetInfo(shipId, override){
    const s = SHIPS[shipId];
    const def = { lv: 99, luck: s ? (s[17] || 0) : 0, exslot: true };
    const f = override || (fleet && fleet[shipId]);
    if (!f) return def;
    return {
      lv: f.lv === undefined ? def.lv : f.lv,
      luck: f.luck === undefined ? def.luck : f.luck,
      exslot: f.exslot === undefined ? def.exslot : f.exslot,
      cond: f.cond
    };
  }

  /* ── 库存 ── */
  let inventory = null;          // { gearId: { n, lv } } 或 null

  /**
   * 解析 [{"id":75,"lv":0}]
   * 每个 id 记录：件数 n、最高 ★、以及每一件的 ★（stars，降序）。
   * stars 是必须的——同一件装备的不同 ★ 是不同个体，不能当成「N 件满星」。
   */
  function parseInventory(list){
    if (!Array.isArray(list)) return null;
    const map = {};
    list.forEach(x => {
      const id = +x.id, lv = +x.lv || 0;
      if (!id) return;
      if (!map[id]) map[id] = { n: 0, lv: 0, stars: [] };
      map[id].n += 1;
      map[id].stars.push(lv);
      if (lv > map[id].lv) map[id].lv = lv;
    });
    Object.keys(map).forEach(k => map[k].stars.sort((a, b) => b - a));
    return Object.keys(map).length ? map : null;
  }

  function setInventory(list){
    inventory = parseInventory(list);
    return inventory ? Object.keys(inventory).length : 0;
  }
  function clearInventory(){ inventory = null; }

  /**
   * 消耗一件指定 ★ 的装备（自动编队分配库存用）
   * 没有指定 ★ 时取当前最高 ★
   */
  function consumeGear(gearId, star){
    if (!inventory || !inventory[gearId]) return false;
    const e = inventory[gearId];
    let idx = -1;
    if (star === undefined || star === null){
      idx = 0;
    } else {
      idx = e.stars.findIndex(v => v === +star);
      if (idx < 0) idx = 0;
    }
    if (idx < 0 || !e.stars.length) return false;
    e.stars.splice(idx, 1);
    e.n = e.stars.length;
    e.lv = e.n ? e.stars[0] : 0;
    if (!e.n) delete inventory[gearId];
    return true;
  }
  function getInventory(){ return inventory; }

  /** 某件装备的 ★ */
  function makeStarFn(starOverride){
    if (typeof starOverride === 'number') return () => starOverride;
    if (inventory) return gid => (inventory[gid] ? inventory[gid].lv : 0);
    return gid => defaultStar(gid);
  }

  /** 某个装备 id 的「每一件」的 ★（降序）；没有库存时就是一个统一 ★ */
  function starListOf(gid, starFn){
    if (inventory && inventory[gid] && inventory[gid].stars && inventory[gid].stars.length){
      return inventory[gid].stars;
    }
    return [starFn(gid)];
  }

  /** 某件装备可选几件（0 = 无限） */
  function makeLimitFn(limitOverride){
    if (inventory) return gid => (inventory[gid] ? inventory[gid].n : 0);  // 库存优先
    if (typeof limitOverride === 'number') return () => limitOverride;
    return () => 0;
  }

  /* ── 条件判定 ── */
  function shipMatch(ship, cond, star){
    if (cond.shipIds && cond.shipIds.indexOf(ship[0]) < 0) return false;
    if (cond.shipClassIds && cond.shipClassIds.indexOf(ship[3]) < 0) return false;
    if (cond.shipBaseIds && cond.shipBaseIds.indexOf(ship[15]) < 0) return false;
    if (cond.shipTypeIds && cond.shipTypeIds.indexOf(ship[2]) < 0) return false;
    if (cond.shipCountries && cond.shipCountries.indexOf(ship[16]) < 0) return false;
    if (cond.minImprovement && star < cond.minImprovement) return false;
    return true;
  }

  const SUPPORTED_REQ = ['equipmentIds', 'idNum', 'surfaceRadar', 'airRadar',
                         'accR', 'idLevel', 'equipmentTypes', 'equipList'];
  function unsupported(cond){
    const rq = cond.requires;
    if (!rq) return false;
    const keys = Object.keys(rq);
    for (let i = 0; i < keys.length; i++){
      if (SUPPORTED_REQ.indexOf(keys[i]) < 0) return true;
    }
    return false;
  }

  function buildContext(gearIds){
    const ctx = { hasSurface: false, hasAir: false, hasAcc: false, types: {} };
    gearIds.forEach(gid => {
      const g = GEAR[gid];
      if (!g) return;
      ctx.types[g[2]] = (ctx.types[g[2]] || 0) + 1;
      const rk = g[14] || 0;
      if (rk & 1) ctx.hasSurface = true;
      if (rk & 2) ctx.hasAir = true;
      if (RADAR_TYPES.indexOf(g[2]) >= 0 && g[9] >= 8) ctx.hasAcc = true;
    });
    return ctx;
  }

  function maxStarOf(ids, counts, starFn){
    let mx = 0;
    ids.forEach(id => { if ((counts[id] || 0) > 0) mx = Math.max(mx, starFn(id)); });
    return mx;
  }

  function reqOk(cond, counts, ctx, starFn){
    const rq = cond.requires;
    if (!rq) return true;
    if (rq.equipmentIds){
      const need = rq.idNum || 1;
      let have = 0;
      rq.equipmentIds.forEach(id => { have += (counts[id] || 0); });
      if (have < need) return false;
    }
    if (rq.surfaceRadar && !ctx.hasSurface) return false;
    if (rq.airRadar && !ctx.hasAir) return false;
    if (rq.accR && !ctx.hasAcc) return false;
    if (rq.idLevel && maxStarOf(rq.equipmentIds || [], counts, starFn) < rq.idLevel) return false;
    if (rq.equipmentTypes){
      if (!rq.equipmentTypes.some(t => (ctx.types[t] || 0) > 0)) return false;
    }
    if (rq.equipList){
      const okE = rq.equipList.some(entry => {
        const ids = entry.requiresId || [];
        if (maxStarOf(ids, counts, starFn) < (entry.requiresIdLevel || 0)) return false;
        return ids.some(id => (counts[id] || 0) > 0);
      });
      if (!okE) return false;
    }
    return true;
  }

  /* ── 参考实现（慢，供自检对照） ── */
  function bonusSum(ship, gearIds, stat, starOverride){
    const starFn = makeStarFn(starOverride);
    const counts = {};
    gearIds.forEach(id => { counts[id] = (counts[id] || 0) + 1; });
    const ctx = buildContext(gearIds);
    let sum = 0;
    Object.keys(counts).forEach(k => {
      const gid = +k, cnt = counts[k];
      const rules = BONUS_BY_GEAR[gid];
      if (!rules) return;
      rules.forEach(b => {
        const cond = b[1] || {};
        const val = (b[2] || {})[stat];
        if (!val) return;
        if (unsupported(cond)) return;
        if (!shipMatch(ship, cond, starFn(gid))) return;
        if (!reqOk(cond, counts, ctx, starFn)) return;
        if (cond.equipmentCount){
          if (cnt >= cond.equipmentCount) sum += val;
        } else {
          sum += val * cnt;
        }
      });
    });
    return sum;
  }

  function totalHit(gearIds){
    let h = 0;
    gearIds.forEach(gid => { const g = GEAR[gid]; if (g) h += g[9]; });
    return h;
  }

  /** 单件装备对该舰的静态蓝字（只算「不带 requires、且单件即可触发」的规则） */
  function itemBonus(ship, gid, star){
    const rules = BONUS_BY_GEAR[gid];
    if (!rules) return { f: 0, t: 0, b: 0, once: 0 };
    let f = 0, t = 0, b = 0, once = 0;
    rules.forEach(rule => {
      const cond = rule[1] || {};
      if (unsupported(cond) || cond.requires) return;
      if (!shipMatch(ship, cond, star)) return;
      if (cond.equipmentCount && cond.equipmentCount > 1) return;
      const v = rule[2] || {};
      f += v.firepower || 0; t += v.torpedo || 0; b += v.bombing || 0;
      // equipmentCount 规则整组只计一次（noro6 的 num 语义），展示时要标出来
      if (cond.equipmentCount) once += (v.firepower || 0) + (v.torpedo || 0) + (v.bombing || 0);
    });
    return { f: f, t: t, b: b, once: once };
  }

  let excludeGear = null;        // 自动编队用：排除指定装备

  function candidatesFor(ship, slotIndex, keep, starOf, bonusCache){
    const seen = new Set();
    const list = [];
    (window.KC_GEAR || []).forEach(a => {
      if (a[0] >= ENEMY_ID) return;
      if (excludeGear && excludeGear.has(a[0])) return;
      if (RELEVANT.indexOf(a[2]) < 0) return;
      if (inventory && !inventory[a[0]]) return;
      if (!window.KC.canEquip(ship[0], a[0], slotIndex)) return;
      let bn = bonusCache[a[0]];
      if (!bn){
        bn = itemBonus(ship, a[0], starOf ? starOf(a[0]) : AUTO_STAR);
        bonusCache[a[0]] = bn;
      }
      const key = [a[3] + bn.f, a[4] + bn.t, a[5] + bn.b, a[9]].join(',');
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ id: a[0], fire: a[3] + bn.f, torp: a[4] + bn.t, bomb: a[5] + bn.b, hit: a[9] });
    });
    const score = c => c.fire + c.torp + c.bomb * 1.3;
    const byFire = [...list].sort((x,y)=> score(y) - score(x) || y.hit - x.hit).slice(0, keep);
    const byHit  = [...list].sort((x,y)=> y.hit - x.hit || score(y) - score(x)).slice(0, keep);
    const uniq = new Map();
    [...byFire, ...byHit].forEach(c => uniq.set(c.id, c));
    const res = [...uniq.values()];
    res.push({ id: 0, fire: 0, torp: 0, bomb: 0, hit: 0 });   // 允许空槽
    return res;
  }

  function solve(shipId, opts){
    opts = opts || {};
    const ship = SHIPS[shipId];
    if (!ship) return null;
    const cv = isCV(ship[2]);
    const mult = (opts.eng === undefined ? 1 : opts.eng) * (opts.form === undefined ? 1 : opts.form);
    const slotCount = ship[13] || 0;
    const target = opts.target || 171;
    // 5 格以上时每格少取候选；开了增设槽（多一层枚举）再收一档
    const exOn = (opts.exslot === undefined)
      ? fleetInfo(shipId, opts.shipData).exslot
      : (opts.exslot !== false);
    // 5 格 + 增设槽 = 6 层枚举，每格取「火力前3 + 命中前3」已能覆盖最优解（实测与 keep5 同解）
    // 加了分支限界 + 同构剪枝后枚举量降了 30~70 倍，默认候选可以放大到 8~10
    const layers = slotCount + (exOn ? 1 : 0);
    const keep = opts.keep || (layers >= 6 ? 8 : 10);
    const starFn = makeStarFn(opts.star);
    const limitFn = makeLimitFn(opts.limit);
    const maxCount = slotCount + 1;   // 含增设槽；无限量时同一件最多用满所有槽

    const perSlot = [];
    const bonusCache = {};
    for (let i = 0; i < slotCount; i++) perSlot.push(candidatesFor(ship, i, keep, starFn, bonusCache));

    // 补强增设槽：一起参与枚举，这样「电探放增设槽、主槽腾出来装炮」才会被搜到
    let hasExslot = false;
    if (opts.exslot !== false){
      const ex = candidatesFor(ship, 99, 3, starFn, bonusCache);   // 增设槽只要「火力前3 + 命中前3」
      if (ex.length > 1){                 // 只有空槽 = 没有可装的
        perSlot.push(ex);
        hasExslot = true;
      }
    }
    if (perSlot.some(l => l.length === 0) || perSlot.every(l => l.every(c => c.id === 0)))
      return { ship: shipInfo(ship, cv), mult, target, plans: [], empty: true, inventory: !!inventory };

    // ---- 剪枝用的上界：蓝字全部按「最大可能」算（忽略条件与件数阈值，只会高估） ----
    const bonusUpperCache = {};
    const bonusUpper = (gid) => {
      if (bonusUpperCache[gid]) return bonusUpperCache[gid];
      const res = { firepower: 0, torpedo: 0, bombing: 0 };
      (BONUS_BY_GEAR[gid] || []).forEach(b => {
        if (unsupported(b[1] || {})) return;
        const v = b[2] || {};
        if (v.firepower > 0) res.firepower += v.firepower;
        if (v.torpedo > 0) res.torpedo += v.torpedo;
        if (v.bombing > 0) res.bombing += v.bombing;
      });
      bonusUpperCache[gid] = res;
      return res;
    };

    // 每格可能的最大贡献（装备白值 + 蓝字上界）
    const slotMax = perSlot.map(list => {
      const m = { fire: 0, torp: 0, bomb: 0, hit: 0 };
      list.forEach(c => {
        if (!c.id) return;
        const bu = bonusUpper(c.id);
        m.fire = Math.max(m.fire, c.fire + bu.firepower);
        m.torp = Math.max(m.torp, c.torp + bu.torpedo);
        m.bomb = Math.max(m.bomb, c.bomb + bu.bombing);
        m.hit = Math.max(m.hit, c.hit);
      });
      return m;
    });
    const nSlot = perSlot.length;
    const sufF = new Array(nSlot + 1).fill(0);
    const sufT = new Array(nSlot + 1).fill(0);
    const sufB = new Array(nSlot + 1).fill(0);
    const sufH = new Array(nSlot + 1).fill(0);
    for (let i = nSlot - 1; i >= 0; i--){
      sufF[i] = sufF[i + 1] + slotMax[i].fire;
      sufT[i] = sufT[i + 1] + slotMax[i].torp;
      sufB[i] = sufB[i + 1] + slotMax[i].bomb;
      sufH[i] = sufH[i + 1] + slotMax[i].hit;
    }

    // ---- 可累加蓝字：按件数的增量表 ----
    const contrib = {};
    const contribByStar = {};
    const buildContrib = (gid, starOverride) => {
      const cacheKey = starOverride === undefined ? gid : (gid + '#' + starOverride);
      if (starOverride === undefined && contrib[gid]) return contrib[gid];
      if (starOverride !== undefined && contribByStar[cacheKey]) return contribByStar[cacheKey];
      const res = { leaf: [] };
      STATS.forEach(st => { res[st] = new Array(maxCount + 1).fill(0); });
      const st = starOverride === undefined ? starFn(gid) : starOverride;
      (BONUS_BY_GEAR[gid] || []).forEach(b => {
        const cond = b[1] || {};
        if (unsupported(cond)) return;
        if (!shipMatch(ship, cond, st)) return;
        if (cond.requires){ res.leaf.push(b); return; }
        STATS.forEach(k => {
          const val = (b[2] || {})[k];
          if (!val) return;
          for (let c = 1; c <= maxCount; c++){
            // equipmentCount：只在「刚好达到阈值」那一层加一次，前缀和会让它保持
            res[k][c] += cond.equipmentCount ? (c === cond.equipmentCount ? val : 0) : val;
          }
        });
      });
      STATS.forEach(k => { for (let c = 1; c <= maxCount; c++) res[k][c] += res[k][c - 1]; });
      if (starOverride === undefined) contrib[gid] = res;
      else contribByStar[cacheKey] = res;
      return res;
    };
    perSlot.forEach(list => list.forEach(c => { if (c.id) buildContrib(c.id); }));

    const combo = new Array(perSlot.length);
    const comboStar = new Array(perSlot.length).fill(0);
    const counts = {};
    const starListCache = {};
    const run = { firepower: 0, torpedo: 0, bombing: 0 };
    const leaf = { firepower: 0, torpedo: 0, bombing: 0 };
    // 组合上下文（电探种类/命中电探）增量维护，避免每个叶子重新扫一遍
    const typeCnt = {};
    let surfCnt = 0, airCnt = 0, accCnt = 0, hitSum = 0;
    let best = null, bestHit = null, bestHitAny = null;

    const evalLeaf = () => {
      leaf.firepower = leaf.torpedo = leaf.bombing = 0;
      let ctx = null;
      Object.keys(counts).forEach(k => {
        const gid = +k, cnt = counts[k];
        const rules = contrib[gid].leaf;
        if (!rules || !rules.length) return;
        if (!ctx) ctx = { hasSurface: surfCnt > 0, hasAir: airCnt > 0, hasAcc: accCnt > 0, types: typeCnt };
        rules.forEach(b => {
          const cond = b[1] || {};
          if (!reqOk(cond, counts, ctx, starFn)) return;
          if (cond.equipmentCount && cnt < cond.equipmentCount) return;
          STATS.forEach(st => {
            const val = (b[2] || {})[st];
            if (val) leaf[st] += cond.equipmentCount ? val : val * cnt;
          });
        });
      });
    };

    const evaluate = () => {
      evalLeaf();
      let fire = ship[4], torp = ship[5], bomb = 0, hit = hitSum;
      combo.forEach(gid => {
        const g = GEAR[gid];
        if (!g) return;
        fire += g[3]; torp += g[4]; bomb += g[5];
      });
      fire += run.firepower + leaf.firepower;
      torp += run.torpedo + leaf.torpedo;
      bomb += run.bombing + leaf.bombing;
      // 空母没有攻击机（舰攻/舰爆）就打不出炮击支援 —— 原站与 wiki 都这么写
      const noAttackPlane = cv && (torp + bomb) <= 0;
      const base = cv
        ? (noAttackPlane ? 0 : Math.floor((fire + torp + Math.floor(bomb * 1.3) - 1) * 1.5) + 55)
        : fire + 4;
      return { base, eff: applyCap(base * mult), hit,
               raw: { fire: fire, torp: torp, bomb: bomb } };
    };

    (function dfs(i){
      // 分支限界：剩余格全取上界也追不上/打不到，就剪掉
      if (i > 0 && i < perSlot.length && (best || bestHitAny)){
        let f = ship[4] + run.firepower + sufF[i];
        let t = ship[5] + run.torpedo + sufT[i];
        let b = 0 + run.bombing + sufB[i];
        for (let q = 0; q < i; q++){
          const g = GEAR[combo[q]];
          if (g){ f += g[3]; t += g[4]; b += g[5]; }
        }
        const bBase = cv
          ? Math.floor((f + t + Math.floor(b * 1.3) - 1) * 1.5) + 55
          : f + 4;
        const bHit = hitSum + sufH[i];
        if ((!best || bBase <= best.r.base) && bBase < target &&
            (!bestHitAny || bHit <= bestHitAny.r.hit)){
          return;
        }
      }
      if (i === perSlot.length){
        const r = evaluate();
        const ids = combo.slice();
        // ① 火力最大化：比「未封顶的基本攻击力」，否则全被封顶后就退化成比命中了
        const stars = comboStar.slice();
        if (!best || r.base > best.r.base || (r.base === best.r.base && r.hit > best.r.hit)) best = { ids, stars, r };
        if (r.eff >= target){
          if (!bestHit || r.hit > bestHit.r.hit || (r.hit === bestHit.r.hit && r.eff > bestHit.r.eff)) bestHit = { ids, stars, r };
        }
        if (!bestHitAny || r.hit > bestHitAny.r.hit || (r.hit === bestHitAny.r.hit && r.eff > bestHitAny.r.eff)) bestHitAny = { ids, stars, r };
        return;
      }
      const list = perSlot[i];
      for (let k = 0; k < list.length; k++){
        const gid = list[k].id;
        // 规范化：普通格之间对调不影响任何结果（蓝字按件数、与位次无关），
        // 所以只搜「装备 id 非递减」的那一种排法，空槽排在最后。
        if (i < slotCount && i > 0){
          const prev = combo[i - 1];
          if (prev === 0 && gid !== 0) continue;
          if (prev !== 0 && gid !== 0 && gid < prev) continue;
        }
        if (gid === 0){                       // 空槽
          combo[i] = 0;
          dfs(i + 1);
          continue;
        }
        const before = counts[gid] || 0;
        const lim = limitFn(gid);
        if (lim > 0 && before >= lim) continue;
        // 第 before+1 件用这件装备自己的 ★（库存里同 id 不同 ★ 是不同个体）
        let sl = starListCache[gid];
        if (!sl){ sl = starListOf(gid, starFn); starListCache[gid] = sl; }
        const thisStar = sl[Math.min(before, sl.length - 1)];
        const after = before + 1;
        const cb = buildContrib(gid, thisStar);
        STATS.forEach(st => { run[st] += cb[st][after] - cb[st][before]; });
        counts[gid] = after;
        combo[i] = gid;
        comboStar[i] = thisStar;
        const gg = GEAR[gid];
        if (gg){
          typeCnt[gg[2]] = (typeCnt[gg[2]] || 0) + 1;
          const rk = gg[14] || 0;
          if (rk & 1) surfCnt++;
          if (rk & 2) airCnt++;
          if (RADAR_TYPES.indexOf(gg[2]) >= 0 && gg[9] >= 8) accCnt++;
          hitSum += gg[9];
        }
        dfs(i + 1);
        if (gg){
          typeCnt[gg[2]]--;
          const rk = gg[14] || 0;
          if (rk & 1) surfCnt--;
          if (rk & 2) airCnt--;
          if (RADAR_TYPES.indexOf(gg[2]) >= 0 && gg[9] >= 8) accCnt--;
          hitSum -= gg[9];
        }
        counts[gid] = before;
        STATS.forEach(st => { run[st] -= cb[st][after] - cb[st][before]; });
      }
    })(0);

    const fmt = (o) => {
      if (!o) return null;
      const slots = o.ids.map((gid, i) => ({
        slot: (hasExslot && i === slotCount) ? '補強' : (i + 1),
        id: gid,
        name: gid ? (GEAR[gid]||[])[1] : '（空槽）',
        star: gid ? (o.stars ? o.stars[i] : starFn(gid)) : 0
      }));
      return {
        slots, attack: o.r.eff, basic: o.r.base, hit: o.r.hit, raw: o.r.raw,
        reach: o.r.eff >= target
      };
    };

    return {
      ship: shipInfo(ship, cv), mult, target, inventory: !!inventory,
      maxAttack: fmt(best), hitPlan: fmt(bestHit), hitOnly: fmt(bestHitAny)
    };
  }

  function shipInfo(ship, cv){
    return { id: ship[0], name: ship[1], kind: ship[2], fire: ship[4], torp: ship[5],
             fuel: ship[10], ammo: ship[11], slots: ship[12], slotNum: ship[13], cv };
  }

  /** 按「每格自己的 ★」分组累加蓝字（用于校验求解器） */
  function bonusSumPerSlot(ship, gearIds, stars, stat){
    const groups = {};
    gearIds.forEach((gid, i) => {
      if (!gid) return;
      const st = (stars && stars[i] !== undefined) ? +stars[i] : 0;
      (groups[st] = groups[st] || []).push(gid);
    });
    let sum = 0;
    Object.keys(groups).forEach(st => { sum += bonusSum(ship, groups[st], stat, +st); });
    return sum;
  }

  function evaluateLoadout(shipId, gearIds, starOverride){
    const ship = SHIPS[shipId];
    if (!ship) return null;
    const cv = isCV(ship[2]);
    const perSlot = Array.isArray(starOverride) ? starOverride : null;
    let fire = ship[4], torp = ship[5], bomb = 0;
    gearIds.forEach(gid => { const g = GEAR[gid]; if (g){ fire += g[3]; torp += g[4]; bomb += g[5]; } });
    const bf = perSlot ? bonusSumPerSlot(ship, gearIds, perSlot, 'firepower') : bonusSum(ship, gearIds, 'firepower', starOverride);
    const bt = perSlot ? bonusSumPerSlot(ship, gearIds, perSlot, 'torpedo') : bonusSum(ship, gearIds, 'torpedo', starOverride);
    const bb = perSlot ? bonusSumPerSlot(ship, gearIds, perSlot, 'bombing') : bonusSum(ship, gearIds, 'bombing', starOverride);
    const base = cv
      ? Math.floor((fire + bf + torp + bt + Math.floor((bomb + bb) * 1.3) - 1) * 1.5) + 55
      : fire + bf + 4;
    return { basic: base, hit: totalHit(gearIds), bonus: { fire: bf, torp: bt, bomb: bb } };
  }

  window.KC.solve = solve;
  window.KC.evaluateLoadout = evaluateLoadout;
  window.KC.bonusSum = bonusSum;
  window.KC.radarKind = (gid) => (GEAR[gid] || [])[14] || 0;
  // 供页面展示：某件装备对该舰的静态蓝字（与求解器候选排序用的是同一套）
  window.KC.itemBonusFor = (shipArr, gid, star) =>
    itemBonus(shipArr, gid, star === undefined ? defaultStar(gid) : star);
  window.KC.defaultStar = defaultStar;
  window.KC.isImprovable = gid => IMPROVABLE.has(gid);

  /* ── 炮击支援的命中（kcwiki「命中与回避」第 8 节） ──
   * 命中项 = (64 + 2√Lv + 1.5√运 + Σ装备命中) × 主队阵型补正 × 疲劳补正
   *   支援不吃改修 / 适重炮 / 蓝字命中（与炮击战不同）
   * 回避项 = 基础回避项经阈值处理
   * 命中率 = min(max(命中项 − 回避项, 10) × 回避方疲劳补正, 96) + 1
   */
  /** 攻击力阈值后处理：≤170 原值，>170 的部分开根号（所以 171 = 170 + √1） */
  function applyCap(x){
    if (x <= 170) return Math.floor(x);
    return Math.floor(170 + Math.sqrt(x - 170));
  }

  const ACC_CONST = 64;          // 炮击支援的命中常数（炮击战是 90）

  function supportHitTerm(ship, gearIds, level, formationMod, fatigueMod, luckOverride){
    let acc = 0;
    gearIds.forEach(gid => { const g = GEAR[gid]; if (g) acc += g[9]; });
    const luck = (luckOverride === undefined || luckOverride === null) ? (ship[17] || 0) : luckOverride;
    const base = ACC_CONST + 2 * Math.sqrt(level) + 1.5 * Math.sqrt(luck) + acc;
    return base * formationMod * fatigueMod;
  }

  /**
   * 敌方处于警戒阵时，我方命中项要吃的 debuff（kcwiki「命中与回避」警戒阵补正）
   * 数值按目标位置 2~3（主力舰）：驱逐 0.66 / 其它 0.8
   * 完整表：位置 1=0.95，4~5=0.86/0.69，6=0.86/0.64，7=0.7
   */
  function warningFormPenalty(enemy){
    if (!enemy) return 0.8;
    return enemy[2] === 2 ? 0.66 : 0.8;
  }

  // 回避项阈值（≤40 原值；40~65 → 40+3√(x−40)；≥65 → 55+2√(x−65)）
  function evadeAfterThreshold(x){
    if (x <= 40) return x;
    if (x < 65) return 40 + 3 * Math.sqrt(x - 40);
    return 55 + 2 * Math.sqrt(x - 65);
  }

  // 基础回避项 = 阵型补正 × (回避白值 + Σ装备回避 + √(2×运))
  function evadeTerm(evasion, equipEvasion, luck, formationMod){
    const base = formationMod * (evasion + (equipEvasion || 0) + Math.sqrt(2 * (luck || 0)));
    return evadeAfterThreshold(base);
  }

  function hitChance(hitTerm, evade, defFatigue){
    const f = defFatigue === undefined ? 1 : defFatigue;
    return Math.min(Math.max(hitTerm - evade, 10) * f, 96) + 1;
  }

  window.KC.applyCap = applyCap;
  /**
   * 击沉概率
   * 伤害 = 攻击力 − 防御力，防御力 = 装甲×0.7 + Random(装甲)×0.6
   * 其中 Random(装甲) 是 0..装甲-1 的整数均匀（kcwiki「伤害计算」）
   * 所以是「装甲 种取值」的离散分布，不是连续均匀。
   */
  function killProb(attack, hp, armor){
    if (!(armor > 0) || !(hp > 0)) return 0;
    var need = attack - hp - armor * 0.7;       // 需要 0.6k ≤ need
    if (need < 0) return 0;
    var count = Math.floor(need / 0.6) + 1;     // k = 0..count-1 都能击沉
    if (count >= armor) return 1;
    return count / armor;
  }

  window.KC.killProb = killProb;
  window.KC.killRate = function(attack, hitPct, enemy){
    if (!enemy) return null;
    return (hitPct / 100) * killProb(attack, enemy[3], enemy[4]);
  };

  window.KC.supportHitTerm = supportHitTerm;
  window.KC.warningFormPenalty = warningFormPenalty;
  window.KC.evadeAfterThreshold = evadeAfterThreshold;
  window.KC.evadeTerm = evadeTerm;
  window.KC.hitChance = hitChance;

  window.KC.setExcludeGear = function(list){
    excludeGear = list && list.length ? new Set(list) : null;
  };

  window.KC.parseAnyImport = parseAnyImport;
  window.KC.setFleet = setFleet;
  window.KC.getFleetList = getFleetList;
  window.KC.clearFleet = clearFleet;
  window.KC.getFleet = getFleet;
  window.KC.fleetInfo = fleetInfo;

  window.KC.setInventory = setInventory;
  window.KC.clearInventory = clearInventory;
  window.KC.consumeGear = consumeGear;
  window.KC.getInventory = getInventory;
  window.KC.AUTO_STAR = AUTO_STAR;
})();
