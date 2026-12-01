/* 支援舰队编队引擎（纯计算，不碰 DOM）
 *
 * 依赖（由 lib/data.js 预加载）：
 *   window.KC_SHIPS / KC_GEAR / KC_BONUS / KC_META / KC_ENEMY / KC_EQUIP / KC_IMPROVE
 *   window.KC   （lib/solver.js 提供）
 *
 * 对外：
 *   Engine.buildFleet(params)   一队
 *   Engine.buildDual(params)    双支援（道中 + 决战，优先分配装备）
 *   Engine.enemyById(id)
 *   Engine.templates
 */
(function () {
  'use strict'

  var KC = window.KC || {}
  var SHIPS = window.KC_SHIPS || []
  var GEAR = window.KC_GEAR || []
  var ENEMY = window.KC_ENEMY || []

  var BY_ID = {}
  SHIPS.forEach(function (s) { BY_ID[s[0]] = s })
  var GEAR_BY_ID = {}
  GEAR.forEach(function (g) { GEAR_BY_ID[g[0]] = g })

  /* ── 编成条件（kcwiki 支援舰队） ── */
  var T_CV = [7, 11, 18]      // 空母系
  var T_A = [16, 17]          // 水母 / 扬陆
  var T_B = [10, 6, 13]       // 航战 / 航巡 / 补给
  var T_P = [8, 9, 5]         // 战舰 / 高速战舰 / 重巡
  var T_BB = [8, 9, 10]       // 战舰系
  var T_CA = [5, 6]           // 重巡系

  function kind (s) {
    var t = s[2]
    if (t === 2) return 'dd'
    if (T_CV.indexOf(t) >= 0) return 'cv'
    if (T_A.indexOf(t) >= 0) return 'a'
    if (T_B.indexOf(t) >= 0) return 'b'
    if (T_P.indexOf(t) >= 0) return 'p'
    return 'other'
  }

  function judgeFleet (list) {
    var c = { cv: 0, a: 0, b: 0, p: 0, bb: 0, ca: 0, caPure: 0, dd: 0, n: list.length }
    list.forEach(function (s) {
      var k = kind(s); var t = s[2]
      if (k === 'cv') c.cv++
      if (k === 'a') c.a++
      if (k === 'b') c.b++
      if (k === 'p') c.p++
      if (T_BB.indexOf(t) >= 0) c.bb++
      if (T_CA.indexOf(t) >= 0) c.ca++
      if (t === 5) c.caPure++
      if (k === 'dd') c.dd++
    })
    var air = (c.p === 0)
      ? ((c.cv >= 1) || (c.a >= 2) || (c.b >= 2))
      : ((c.cv + c.a) >= 2)
    var step2 = (c.bb >= 2) || (c.bb === 1 && c.ca >= 3) || (c.caPure >= 4)
    var ok = !air && step2 && c.dd >= 2 && c.n >= 2 && c.n <= 6
    var why = []
    if (air) why.push('会判成航空支援')
    if (!step2) why.push('战舰/重巡数量不够')
    if (c.dd < 2) why.push('驱逐不足 2 艘')
    if (c.n < 2 || c.n > 6) why.push('舰数必须在 2~6')
    return { ok: ok, air: air, step2: step2, c: c, why: why }
  }

  function compText (c) {
    var parts = []
    if (c.bb) parts.push('战舰系 ' + c.bb)
    if (c.ca) parts.push('重巡系 ' + c.ca)
    if (c.cv) parts.push('空母系 ' + c.cv)
    if (c.a) parts.push('水母/扬陆 ' + c.a)
    if (c.dd) parts.push('驱逐 ' + c.dd)
    return parts.join(' · ')
  }

  /* ── 伤害分布（离散装甲乱数，kcwiki 伤害计算） ──
   * 伤害 = floor(攻击力 − (0.7×装甲 + 0.6×r))，r = 0..装甲-1 等概率
   * 返回 { kill, heavy, medium, small, expected }
   */
  function damageDist (attack, hp, armor) {
    if (!(hp > 0)) return { kill: 0, heavy: 0, medium: 0, small: 0, expected: 0 }
    var n = Math.max(1, armor | 0)
    var kill = 0; var heavy = 0; var medium = 0; var small = 0; var sum = 0
    for (var r = 0; r < n; r++) {
      var def = 0.7 * armor + 0.6 * r
      var dmg = Math.floor(attack - def)
      if (dmg < 0) dmg = 0
      sum += dmg
      if (dmg >= hp) kill++
      else if (dmg >= 0.75 * hp) heavy++
      else if (dmg >= 0.5 * hp) medium++
      else if (dmg >= 0.25 * hp) small++
    }
    return {
      kill: kill / n,
      heavy: (kill + heavy) / n,       // 大破（含击沉）
      medium: (kill + heavy + medium) / n,
      small: (kill + heavy + medium + small) / n,
      expected: sum / n
    }
  }

  function evadeCap (x) {
    if (x <= 40) return Math.floor(x)
    if (x < 65) return Math.floor(40 + 3 * Math.sqrt(x - 40))
    return Math.floor(55 + 2 * Math.sqrt(x - 65))
  }

  /* ── 单舰评估 ──
   * plan: solver 的方案（含 slots[{id,star}]）
   * 返回命中/暴击/各档概率（0~1）
   */
  function evaluatePlan (ship, plan, opt) {
    var enemy = opt.enemy || null
    var hp = enemy ? enemy[3] : 0
    var armor = enemy ? enemy[4] : 0

    var attack = plan.attack
    var ids = plan.slots.map(function (x) { return x.id }).filter(Boolean)
    var luck = opt.luck === undefined ? (ship[17] || 0) : opt.luck
    var lv = opt.lv || 99

    var term = KC.supportHitTerm
      ? Math.floor(KC.supportHitTerm(ship, ids, lv, opt.form || 1, opt.fatigue || 1, luck))
      : 0
    if (opt.warningPenalty) term = Math.floor(term * opt.warningPenalty)

    var evade = 0
    if (enemy) {
      var e = enemy[5] > 0 ? enemy[5] : 65          // 无数据按 65
      var el = Math.max(0, enemy[6] || 0)
      evade = evadeCap(Math.floor((opt.enemyForm || 1) * (e + Math.sqrt(2 * el))))
    }

    var hitValue = Math.min(Math.max(term - evade, 10), 96)
    var hitRate = hitValue + 1
    var critRate = Math.floor(Math.sqrt(hitValue)) + 1
    var cl1Rate = Math.max(0, hitRate - critRate)

    var res = {
      attack: attack,
      term: term,
      evade: evade,
      hitRate: hitRate,
      critRate: critRate,
      cl1Rate: cl1Rate,
      kill: 0, heavy: 0, medium: 0, expected: 0,
    }
    if (!enemy) return res

    var dn = damageDist(attack, hp, armor)
    var dc = damageDist(attack * 1.5, hp, armor)   // 暴击 CL2 = 攻击力 × 1.5
    var w = { n: cl1Rate / 100, c: critRate / 100 }
    res.kill = (w.n * dn.kill + w.c * dc.kill) * 100
    res.heavy = (w.n * dn.heavy + w.c * dc.heavy) * 100
    res.medium = (w.n * dn.medium + w.c * dc.medium) * 100
    res.expected = w.n * dn.expected + w.c * dc.expected
    return res
  }

  /** 应用「手动排除装备」到求解器 */
  function applyExGear (p) {
    var list = []
    Object.keys((p && p.exGear) || {}).forEach(function (k) { list.push(+k) })
    if (window.KC.setExcludeGear) window.KC.setExcludeGear(list)
  }

  /* ── 库存 ── */
  function invToList (inv) {
    if (!inv) return null
    var list = []
    Object.keys(inv).forEach(function (k) {
      var e = inv[k]
      if (e.stars && e.stars.length) e.stars.forEach(function (st) { list.push({ id: +k, lv: st }) })
      else for (var i = 0; i < e.n; i++) list.push({ id: +k, lv: e.lv })
    })
    return list
  }

  function costOf (ship) {
    return Math.ceil((ship[10] || 0) * 0.5) + Math.ceil((ship[11] || 0) * 0.8)
  }

  /* ── 模板 ── */
  var TEMPLATES = {
    '3BB1CV2DD': { name: '3BB1CV2DD（wiki 标准）', slots: ['bb', 'bb', 'bb', 'cv', 'dd', 'dd'] },
    '4CA2DD': { name: '4CA2DD（省油弹）', slots: ['ca', 'ca', 'ca', 'ca', 'dd', 'dd'] },
    '2BB1CVL2DD': { name: '2BB1CVL2DD', slots: ['bb', 'bb', 'cvl', 'dd', 'dd', 'any'] },
    '3BB3DD': { name: '3BB3DD（无航母）', slots: ['bb', 'bb', 'bb', 'dd', 'dd', 'dd'] },
    '2BB2DD2CL': { name: '2BB2DD2CL（无航母·省资源）', slots: ['bb', 'bb', 'cl', 'cl', 'dd', 'dd'] },
    free: { name: '自由（按费效比/击沉率自动挑）', slots: null },
  }

  function templateKind (s, want) {
    var t = s[2]
    var k = kind(s)
    if (want === 'bb') return t === 8 || t === 9 || t === 10
    if (want === 'cv') return t === 11 || t === 18
    if (want === 'cvl') return t === 7
    if (want === 'ca') return t === 5
    if (want === 'cav') return t === 6
    if (want === 'dd') return k === 'dd'
    if (want === 'cl') return t === 3 || t === 4 || t === 21 || t === 22
    return true
  }

  /* ── 一队的搜索 ──
   * params: {
   *   eng, form, targetAtk, metric: 'ratio'|'kill',
   *   goal: 'kill'|'heavy'|'medium',
   *   size, minLv, minSpeed, template,
   *   enemy, enemyForm, warningPenalty,
   *   fleet: [{id,lv,luck,exslot,cond,fleet}],  // 候选舰（已含全部）
   *   invList, exShip:{}, exGear:{}, usedKey:{},
   *   timeBudgetMs, progress
   * }
   */
  function buildFleet (params) {
    var t0 = Date.now()
    var p = params
    applyExGear(p)
    var deadline = t0 + (p.timeBudgetMs || 8000)
    var enemy = p.enemy || null

    if (p.progress) p.progress('准备中…')

    /* 1. 候选舰 */
    var cands = []
    ;(p.fleet || []).forEach(function (inst, idx) {
      var s = BY_ID[inst.id]
      if (!s || (s[13] || 0) <= 0) return
      if (p.exShip && p.exShip[s[0]]) return
      if (s[2] === 13 || s[2] === 14) return
      if ((inst.lv || 0) < (p.minLv || 1)) return
      if (p.minSpeed && (s[19] || 0) < p.minSpeed) return
      if (p.shinyOnly && !((inst.cond || 0) >= 50)) return
      var key = 'i' + idx
      if (p.usedKey && p.usedKey[key]) return
      if (p.template && p.template !== 'free' && !templateKind(s, p.templateSlots && p.templateSlots[0])) { /* 模板只筛首格，后面按配额挑 */ }
      cands.push({ ship: s, inst: inst, key: key })
    })

    if (!cands.length) return { error: '没有可用舰娘' }

    /* 2. 潜力排序 + 单独保留驱逐/空母，避免被筛掉 */
    function potential (s) {
      var cv = [7, 11, 18].indexOf(s[2]) >= 0
      return (s[4] || 0) + (s[13] || 0) * (cv ? 17 : 26) + (cv ? 0 : 4)
    }
    cands.sort(function (a, b) { return potential(b.ship) - potential(a.ship) })
    var pool = cands.slice(0, 45)
    // 每种需要的舰种都要留几艘进候选池，否则模板（比如 2BB2DD2CL）凑不出 CL
    var extra = cands.filter(function (c) { return c.ship[2] === 2 }).slice(0, 10)
      .concat(cands.filter(function (c) { return [7, 11, 18].indexOf(c.ship[2]) >= 0 }).slice(0, 8))
      .concat(cands.filter(function (c) { return [3, 4, 21, 22].indexOf(c.ship[2]) >= 0 }).slice(0, 10))
      .concat(cands.filter(function (c) { return [5, 6].indexOf(c.ship[2]) >= 0 }).slice(0, 10))
      .concat(cands.filter(function (c) { return [16, 17].indexOf(c.ship[2]) >= 0 }).slice(0, 4))
    var seen = {}
    var shortlist = []
    // extras 先放（保证每类舰都有代表），再补 general pool；
    // 否则重舰排在前面、预算耗尽后轻巡/驱逐根本没被评估
    extra.concat(pool).forEach(function (c) {
      if (!seen[c.key]) { seen[c.key] = 1; shortlist.push(c) }
    })

    /* 3. 逐舰估分（用真实库存） */
    var scored = []
    var i = 0
    while (i < shortlist.length) {
      if (Date.now() > deadline) break
      var c = shortlist[i++]
      if (p.progress && (i % 8 === 0)) p.progress('评估 ' + i + '/' + shortlist.length)
      restore(p.invList)
      // 装备不够时用裸装兜底，否则这类舰会直接从候选里消失（驱逐就再也凑不齐）
      var one = solveOne(c.ship, c.inst, p) || barePlan(c.ship, p)
      if (one) {
        var sc = scoreOf(one, p)
        scored.push({ ship: c.ship, inst: c.inst, key: c.key, score: sc, value: one.value })
      }
    }
    if (!scored.length) return { error: '候选舰评估失败' }

    /* 4. 组队 */
    scored.sort(function (a, b) { return b.score - a.score })
    var size = p.size || 6
    var best = null

    function tryOrder (order, label) {
      if (!order.length) return
      var v = judgeFleet(order.map(function (x) { return x.ship }))
      if (!v.ok) return
      var res = allocate(order, p)
      if (res.rows.length !== order.length) return
      res.verdict = judgeFleet(res.rows.map(function (r) { return r.ship }))
      res.label = label
      if (!best || fleetScore(res, p) > fleetScore(best, p)) { best = res; best.list = order.slice() }
    }

    var picked = pickByTemplate(scored, p, size)
    tryOrder(picked.slice(), '模板/分数降序')
    tryOrder(picked.slice().reverse(), '分数升序')

    /* 5. 局部搜索：换舰 */
    var swapPool = scored.filter(function (x) {
      return !picked.some(function (y) { return y.key === x.key })
    }).sort(function (a, b) { return b.score - a.score }).slice(0, 30)

    var round = 0
    var accepted = 0
    while (best && round < 2 && Date.now() < deadline && swapPool.length) {
      round++
      var improved = false
      var poses = best.rows.map(function (r, k) { return k })
        .sort(function (a, b) { return best.rows[a].score - best.rows[b].score })

      for (var pi = 0; pi < poses.length && !improved && Date.now() < deadline; pi++) {
        var pos = poses[pi]
        for (var ci = 0; ci < swapPool.length && Date.now() < deadline; ci++) {
          var cand = swapPool[ci]
          var clash = best.rows.some(function (r, k) {
            return k !== pos && (r.ship[15] || r.ship[0]) === (cand.ship[15] || cand.ship[0])
          })
          if (clash) continue
          // 模板模式下，换进来的舰必须符合这个槽位的舰种
          if (p.templateSlots && p.templateSlots[pos]) {
            if (!templateKind(cand.ship, p.templateSlots[pos])) continue
          }
          var order = best.list.slice()
          order[pos] = cand
          var trial = allocate(order, p)
          if (trial.rows.length !== order.length) continue
          var vv = judgeFleet(trial.rows.map(function (r) { return r.ship }))
          if (!vv.ok) continue
          if (fleetScore(trial, p) > fleetScore(best, p) + 1e-9) {
            trial.verdict = vv
            trial.label = '换舰 ' + cand.ship[1]
            best = trial
            best.list = order
            swapPool.splice(ci, 1)
            improved = true
            accepted++
            if (p.progress) p.progress('换舰 ' + cand.ship[1])
            break
          }
        }
      }
      if (!improved) break
    }

    restore(p.invList)
    if (!best) return { error: '没有满足编成条件的组合' }
    best.search = round + ' 轮换舰，接受 ' + accepted + ' 次，' + ((Date.now() - t0) / 1000).toFixed(1) + 's'
    return best
  }

  function pickByTemplate (scored, p, size) {
    var picked = []
    var used = {}
    var usedFam = {}
    var cvA = 0

    function take (pred, need) {
      for (var k = 0; k < scored.length && need > 0; k++) {
        var it = scored[k]
        if (used[it.key]) continue
        var fam = it.ship[15] || it.ship[0]
        if (usedFam[fam]) continue
        var kd = kind(it.ship)
        if ((kd === 'cv' || kd === 'a') && cvA >= 1) continue
        if (!pred(it.ship)) continue
        picked.push(it); used[it.key] = 1; usedFam[fam] = 1
        if (kd === 'cv' || kd === 'a') cvA++
        need--
      }
    }

    var tmpl = p.template && TEMPLATES[p.template] && TEMPLATES[p.template].slots
    if (tmpl) {
      var slots = tmpl.slice(0, size)
      slots.forEach(function (want) {
        if (want === 'any') { take(function () { return true }, 1); return }
        var before = picked.length
        // 「战列舰」槽优先真战舰（8/9）：2 艘都是航战会判成航空支援
        if (want === 'bb') take(function (s) { return s[2] === 8 || s[2] === 9 }, 1)
        if (picked.length === before) take(function (s) { return templateKind(s, want) }, 1)
      })
      if (picked.length < size) take(function () { return true }, size - picked.length)
      return picked.slice(0, size)
    }

    take(function (s) { return kind(s) === 'dd' }, 2)
    take(function (s) { return s[2] === 8 || s[2] === 9 }, 2)
    if (picked.length < size) take(function (s) { var k = kind(s); return k === 'p' || k === 'b' || k === 'cv' }, size - picked.length)
    if (picked.length < size) take(function (s) { return kind(s) !== 'a' }, size - picked.length)
    return picked.slice(0, size).sort(function (a, b) { return b.score - a.score })
  }

  /* ── 求解 + 评估 ── */
  function solveOne (ship, inst, p) {
    var r
    try {
      r = KC.solve(ship[0], { eng: p.eng, form: p.form, target: p.targetAtk || 171, shipData: inst })
    } catch (e) { return null }
    if (!r || (!r.maxAttack && !r.hitPlan)) return null
    var tgt = p.targetAtk || 171
    var plan = (r.hitPlan && r.hitPlan.attack >= tgt) ? r.hitPlan : r.maxAttack
    if (!plan) return null

    var ev = evaluatePlan(ship, plan, {
      enemy: p.enemy,
      lv: inst ? inst.lv : 99,
      luck: inst && inst.luck !== undefined ? inst.luck : (ship[17] || 0),
      form: p.form,
      fatigue: p.fatigue || 1,
      enemyForm: p.enemyForm || 1,
      warningPenalty: p.warningPenalty || 1,
    })
    ev.plan = plan
    ev.ship = ship
    ev.inst = inst
    ev.value = goalValue(ev, p)
    return ev
  }

  /** 按目标取分数（0~100 的百分数） */
  function goalValue (ev, p) {
    var g = p.goal || 'kill'
    if (!p.enemy) return ev.attack
    if (g === 'heavy') return ev.heavy
    if (g === 'medium') return ev.medium
    return ev.kill
  }

  function scoreOf (one, p) {
    if (p.metric === 'ratio') return one.value / Math.max(1, costOf(one.ship))
    return one.value
  }

  function fleetScore (res, p) {
    if (p.metric === 'ratio') return res.cost > 0 ? res.total / res.cost : 0
    return res.total
  }

  /* ── 分配（按顺序扣库存） ── */
  /** 装备被前面舰抢光时的兜底：裸装方案（空母没攻击机 = 0 攻击） */
  function barePlan (ship, p) {
    var cv = [7, 11, 18].indexOf(ship[2]) >= 0
    var base = cv ? 0 : (ship[4] || 0) + 4
    var capped = base <= 170 ? Math.floor(base) : Math.floor(170 + Math.sqrt(base - 170))
    var ev = evaluatePlan(ship, { attack: capped, slots: [] }, {
      enemy: p.enemy,
      lv: 99,
      luck: ship[17] || 0,
      form: p.form,
      fatigue: p.fatigue || 1,
      enemyForm: p.enemyForm || 1,
      warningPenalty: p.warningPenalty || 1,
    })
    ev.plan = { slots: [], attack: capped, basic: base }
    ev.ship = ship
    ev.value = goalValue(ev, p)
    return ev
  }

  function allocate (order, p) {
    restore(p.invList)
    var rows = []; var total = 0; var fuel = 0; var ammo = 0; var cost = 0
    for (var i = 0; i < order.length; i++) {
      var c = order[i]
      var one = solveOne(c.ship, c.inst, p) || barePlan(c.ship, p)
      var f = Math.ceil((c.ship[10] || 0) * 0.5)
      var a = Math.ceil((c.ship[11] || 0) * 0.8)
      rows.push({
        ship: c.ship, inst: c.inst, instKey: c.key, plan: one.plan, ev: one,
        fuel: f, ammo: a, cost: f + a, score: one.value,
      })
      one.plan.slots.forEach(function (sl) { if (sl.id && KC.consumeGear) KC.consumeGear(sl.id, sl.star) })
      total += one.value
      fuel += f; ammo += a; cost += f + a
    }
    return { rows: rows, total: total, fuel: fuel, ammo: ammo, cost: cost }
  }

  function restore (list) {
    if (list) KC.setInventory(list)
    else KC.clearInventory()
  }

  /** 排行页的分组：几个舰种合并成一组，便于横向比较 */
  function rankGroupName (stype) {
    if ([8, 9, 10].indexOf(stype) >= 0) return '战舰 · 航战'
    if ([5, 6].indexOf(stype) >= 0) return '重巡 · 航巡'
    if ([7, 11, 18].indexOf(stype) >= 0) return '空母 · 轻母'
    if ([3, 4, 21, 22].indexOf(stype) >= 0) return '轻巡 · 雷巡'
    var m = window.KC_META && window.KC_META.stype && window.KC_META.stype[stype]
    return m || ('舰种 ' + stype)
  }

  /* ── 双支援 ── */
  function buildDual (params) {
    var full = params.invList
    var order = (params.prio === 'night') ? ['night', 'boss'] : ['boss', 'night']
    var out = {}
    for (var i = 0; i < order.length; i++) {
      var which = order[i]
      var pp = Object.assign({}, params[which])
      pp.invList = invToList(KC.getInventory()) || full
      if (i === 0) pp.invList = full
      var res = buildFleet(pp)
      if (res.error) { restore(full); return { error: which + '：' + res.error } }
      out[which] = res
      // 扣掉这队用掉的装备
      var used = []
      res.rows.forEach(function (r) {
        r.plan.slots.forEach(function (sl) { if (sl.id) used.push({ id: sl.id, lv: sl.star || 0 }) })
      })
      var remain = invToList(KC.getInventory())
      used.forEach(function (u) {
        var k = -1
        for (var z = 0; z < remain.length; z++) if (remain[z].id === u.id && remain[z].lv === u.lv) { k = z; break }
        if (k >= 0) remain.splice(k, 1)
      })
      KC.setInventory(remain)
      // 另一队不能再上同一个体
      var other = which === 'night' ? 'boss' : 'night'
      var op = params[other]
      op.usedKey = op.usedKey || {}
      res.rows.forEach(function (r) { if (r.instKey) op.usedKey[r.instKey] = 1 })
    }
    restore(full)
    return out
  }

  /* ── 排行：每艘舰单独配装打分 ──
   * p: { fleet, invList, exShip, exGear, minLv, minSpeed, shinyOnly, eng, form, goal, enemy, targetAtk, metric, limit }
   */
  function rankShips (p) {
    applyExGear(p)
    var out = []
    ;(p.fleet || []).forEach(function (inst) {
      var ship = BY_ID[inst.id]
      if (!ship) return
      if ((inst.lv || 0) < (p.minLv || 1)) return
      if (p.minSpeed && (ship[19] || 0) < p.minSpeed) return
      if (p.shinyOnly && !((inst.cond || 0) >= 50)) return
      if (p.exShip && p.exShip[ship[0]]) return
      restore(p.invList)
      var one = solveOne(ship, inst, p)
      if (!one) return
      var cost = costOf(ship)
      var st = ship[2]
      var stypeName = rankGroupName(st)
      out.push({
        ship: ship, inst: inst, attack: one.attack, hitRate: one.hitRate,
        kill: one.kill, heavy: one.heavy, medium: one.medium,
        value: one.value, cost: cost, ratio: one.value / Math.max(1, cost),
        plan: one.plan, stype: st, stypeName: stypeName,
      })
    })
    restore(p.invList)
    var key = p.metric === 'kill' ? 'value' : 'ratio'
    out.sort(function (a, b) { return b[key] - a[key] })
    if (p.limit && p.limit > 0) out = out.slice(0, p.limit)
    return out
  }

  /* ── 单舰换装建议：当前最优方案，逐槽看换成别的装备能涨多少 ── */
  function gearAdvice (shipId, inst, p) {
    applyExGear(p)
    var ship = BY_ID[shipId]
    if (!ship) return { error: '没有这艘舰' }
    restore(p.invList)

    // 基准可以是「当前实际配装」（p.baseSlots），也可以是求解器的最优方案
    var base = null
    if (p.baseSlots && p.baseSlots.length) {
      var ids0 = p.baseSlots.map(function (x) { return x.id || 0 }).filter(function (x) { return x > 0 })
      var stars0 = p.baseSlots.filter(function (x) { return (x.id || 0) > 0 }).map(function (x) { return x.star || 0 })
      var ev0 = window.KC.evaluateLoadout(ship[0], ids0, stars0)
      if (!ev0) return { error: '当前配装读不出来' }
      var attack0 = window.KC.applyCap(ev0.basic * (p.eng || 1) * (p.form || 1))
      base = evaluatePlan(ship, {
        attack: attack0,
        slots: p.baseSlots.filter(function (x) { return (x.id || 0) > 0 }).map(function (x) { return { id: x.id, star: x.star || 0 } }),
      }, {
        enemy: p.enemy, lv: inst ? inst.lv : 99,
        luck: inst && inst.luck !== undefined ? inst.luck : (ship[17] || 0),
        form: p.form, fatigue: p.fatigue || 1, enemyForm: p.enemyForm || 1,
        warningPenalty: p.warningPenalty || 1,
      })
      base.baseOnly = true
    } else {
      base = solveOne(ship, inst, p)
    }
    if (!base) return { error: '这艘舰配不出来' }

    var slots = (p.baseSlots && p.baseSlots.length)
      ? p.baseSlots.filter(function (x) { return (x.id || 0) > 0 }).map(function (x) { return { id: x.id, star: x.star || 0, slot: x.slot } })
      : base.plan.slots.slice()
    var ids = slots.map(function (x) { return x.id || 0 })
    var stars = slots.map(function (x) { return x.star || 0 })
    var out = []

    slots.forEach(function (sl, idx) {
      if (!sl.id) return
      var alts = []
      ;(window.KC_GEAR || []).forEach(function (g) {
        if (g[0] >= 1500) return            // 1500 起是深海栖舰装备，不能装
        if (g[0] === sl.id) return
        if (p.exGear && p.exGear[g[0]]) return
        if (p.invList) {
          var owned = false
          for (var q = 0; q < p.invList.length; q++) { if (p.invList[q].id === g[0]) { owned = true; break } }
          if (!owned) return
        }
        if (!window.KC.canEquip(ship[0], g[0], sl.slot === '補強' ? 99 : idx)) return
        if ((g[3] + g[4] + g[5] * 1.3) <= 0 && g[9] <= 0) return

        var nIds = ids.slice(); nIds[idx] = g[0]
        var nStars = stars.slice(); nStars[idx] = 0
        var ev = window.KC.evaluateLoadout(ship[0], nIds.filter(function (x) { return x > 0 }), nStars.filter(function (x, i) { return nIds[i] > 0 }))
        if (!ev) return
        var attack = window.KC.applyCap(ev.basic * (p.eng || 1) * (p.form || 1))
        var trial = evaluatePlan(ship, { attack: attack, slots: nIds.filter(function (x) { return x > 0 }).map(function (id, i) { return { id: id, star: 0 } }) }, {
          enemy: p.enemy, lv: inst ? inst.lv : 99,
          luck: inst && inst.luck !== undefined ? inst.luck : (ship[17] || 0),
          form: p.form, fatigue: p.fatigue || 1, enemyForm: p.enemyForm || 1,
          warningPenalty: p.warningPenalty || 1,
        })
        var delta = goalValue(trial, p) - goalValue(base, p)
        alts.push({ id: g[0], name: g[1], attack: attack, hitRate: trial.hitRate, value: goalValue(trial, p), delta: delta })
      })
      // 按「换上去之后的绝对收益」排，平手时看攻击力；delta 只是显示用
      alts.sort(function (a, b) { return (b.value - a.value) || (b.attack - a.attack) })
      out.push({
        slotIndex: idx,
        slot: sl.slot === '補強' ? '補強' : idx,
        current: sl,
        currentValue: goalValue(base, p),
        top: alts.slice(0, 6),
      })
    })
    // 顺便给出「全部重配」的上限
    var optimal = solveOne(ship, inst, p)
    restore(p.invList)
    return {
      ship: ship, base: base, baseValue: goalValue(base, p), slots: out,
      optimalValue: optimal ? goalValue(optimal, p) : null,
      optimal: optimal,
      fromCurrent: !!(p.baseSlots && p.baseSlots.length),
    }
  }

  window.Engine = {
    buildFleet: buildFleet,
    buildDual: buildDual,
    evaluatePlan: evaluatePlan,
    damageDist: damageDist,
    judgeFleet: judgeFleet,
    compText: compText,
    costOf: costOf,
    templates: TEMPLATES,
    rankShips: rankShips,
    gearAdvice: gearAdvice,
    enemyById: function (id) {
      for (var i = 0; i < ENEMY.length; i++) if (ENEMY[i][0] === id) return ENEMY[i]
      return null
    },
    enemyList: ENEMY,
    gearById: function (id) { return GEAR_BY_ID[id] },
    shipById: function (id) { return BY_ID[id] },
    allShips: function () { return SHIPS },
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = window.Engine
})()
