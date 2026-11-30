/* 引擎自测：node scripts/test-engine.cjs
 * 只验证纯计算（数据加载、公式、伤害分布、编成判定、配装），不碰 UI。
 */
const path = require('path')
const root = path.join(__dirname, '..')
const win = {}
global.window = win
win.window = win

let pass = 0; let fail = 0
const lines = []
function ok (cond, label, extra) {
  if (cond) { pass++; lines.push('  ✓ ' + label + (extra ? '  ' + extra : '')) } else { fail++; lines.push('  ✗ ' + label + (extra ? '  ' + extra : '')) }
}

/* 加载数据 + 求解器 + 引擎 */
require(path.join(root, 'lib/data.js'))
require(path.join(root, 'lib/data-ships.js'))
require(path.join(root, 'lib/data-gear.js'))
require(path.join(root, 'lib/data-improve.js'))
require(path.join(root, 'lib/data-enemy.js'))
require(path.join(root, 'lib/data-bonus.js'))
require(path.join(root, 'lib/data-meta.js'))
require(path.join(root, 'lib/data-equip.js'))
require(path.join(root, 'lib/equip.js'))
require(path.join(root, 'lib/solver.js'))
require(path.join(root, 'lib/engine.js'))
const E = win.Engine
const KC = win.KC

console.log('== 数据 ==')
ok(win.KC_SHIPS.length === 870, '舰船 870', win.KC_SHIPS.length)
ok(win.KC_GEAR.length === 742, '装备 742', win.KC_GEAR.length)
ok(win.KC_ENEMY.length > 800, '敌舰 >800', win.KC_ENEMY.length)
const ship = (n) => win.KC_SHIPS.filter((x) => x[1] === n)[0]
const yamato = ship('大和改二重')
ok(!!yamato && yamato.length === 20, '舰船数据有速力列', yamato ? '速力=' + yamato[19] : '缺失')
ok(yamato && yamato[19] === 5, '大和改二重 低速(5)', yamato ? yamato[19] : '-')
ok(ship('時雨改三')[19] === 10, '時雨改三 高速(10)')

console.log('== 伤害分布 ==')
{
  // 大和 173 vs HP80 装甲82：手工枚举对照
  const d = E.damageDist(173, 80, 82)
  let kill = 0
  for (let r = 0; r < 82; r++) {
    const dmg = Math.floor(173 - (0.7 * 82 + 0.6 * r))
    if (dmg >= 80) kill++
  }
  ok(Math.abs(d.kill - kill / 82) < 1e-9, '击沉概率与逐点枚举一致', (d.kill * 100).toFixed(1) + '%')
  ok(d.heavy >= d.kill && d.medium >= d.heavy, '各档单调（大破≥击沉，中破≥大破）')
  const z = E.damageDist(50, 80, 82)
  ok(z.kill === 0, '打不动时击沉 0%')
}

console.log('== 编成判定 ==')
{
  const mk = (names) => names.map((n) => ship(n))
  const v1 = E.judgeFleet(mk(['大和改二', '武蔵改二', '時雨改三', '朝霜改二補', '蒼龍改二', '最上改二特']))
  ok(v1.ok, '4DD/混合 合法编成', JSON.stringify(v1.c))
  const v2 = E.judgeFleet(mk(['蒼龍改二', '飛龍改三', '時雨改三', '大和改二']))
  ok(!v2.ok, '两空母 → 航空支援（应判不合法）')
  const v3 = E.judgeFleet(mk(['大和改二', '時雨改三']))
  ok(!v3.ok, '缺战舰 → 不合法')
}

console.log('== 单舰求解（含空母无攻击机） ==')
{
  KC.clearInventory()
  const r = KC.solve(ship('飛龍改三')[0], { eng: 1, form: 1, target: 171 })
  ok(r && r.maxAttack, '飛龍改三 可求解')
  const radarsOnly = r.maxAttack.slots.every((sl) => {
    const g = win.KC_GEAR.filter((x) => x[0] === sl.id)[0]
    return !g || (g[4] + g[5]) === 0   // 雷装+爆装 = 0
  })
  if (radarsOnly) {
    ok(r.maxAttack.attack <= 1, '空母纯电探配置攻击力≈0（无攻击机）', 'attack=' + r.maxAttack.attack)
  } else {
    ok(true, '空母配置带了攻击机（跳过）')
  }
}

console.log('== 引擎：一队 ==')
{
  const pick = (types, n) => win.KC_SHIPS.filter((s) => types.indexOf(s[2]) >= 0).slice(0, n)
  const fleet = pick([2, 5, 7, 8, 9, 10, 11], 60).map((s) => ({ id: s[0], lv: 99, exslot: true, cond: 85, fleet: 0 }))
  const inv = null   // 用默认（无限装备）；库存约束另有专门用例
  const enemy = E.enemyById(1623) || E.enemyList[0]
  const res = E.buildFleet({
    eng: 1, form: 1, targetAtk: 171, metric: 'ratio', goal: 'kill',
    size: 6, minLv: 90, minSpeed: 0, template: null,
    enemy: enemy, fleet: fleet, invList: inv, exShip: {}, exGear: {}, timeBudgetMs: 3000,
  })
  ok(!res.error, '一队能跑出结果', res.error || '')
  if (!res.error) {
    ok(res.rows.length === 6, '6 艘', res.rows.length)
    ok(res.verdict.ok, '编成合法', E.compText(res.verdict.c))
    ok(res.rows.every((r) => r.ev.hitRate >= 11 && r.ev.hitRate <= 97), '命中率在 11~97%')
    ok(res.rows.some((r) => r.ev.kill > 0), '有舰能击沉')
    ok(res.fuel > 0 && res.ammo > 0, '资源成本算出', res.fuel + '/' + res.ammo)
  }
}

console.log('== 引擎：模板 ==')
{
  const pick2 = (types, n) => win.KC_SHIPS.filter((s) => types.indexOf(s[2]) >= 0).slice(0, n)
  const fleet = pick2([2, 5, 7, 8, 9, 10, 11], 200).map((s) => ({ id: s[0], lv: 99, exslot: true, cond: 85, fleet: 0 }))
  const enemy = E.enemyList[0]
  const res = E.buildFleet({
    eng: 1, form: 1, targetAtk: 171, metric: 'kill', goal: 'kill',
    size: 6, minLv: 90, minSpeed: 0, template: '3BB1CV2DD', templateSlots: ['bb', 'bb', 'bb', 'cv', 'dd', 'dd'],
    enemy: enemy, fleet: fleet, invList: null, exShip: {}, exGear: {}, timeBudgetMs: 3000,
  })
  ok(!res.error, '模板模式能跑', res.error || '')
  if (!res.error) {
    const c = res.verdict.c
    ok(c.dd >= 2, '至少 2 驱逐', c.dd)
    ok(c.bb >= 2, '至少 2 战舰系', c.bb)
  }
}

console.log('== 引擎：目标 大破/中破 ==')
{
  const pick3 = (types, n) => win.KC_SHIPS.filter((s) => types.indexOf(s[2]) >= 0).slice(0, n)
  const fleet = pick3([2, 5, 7, 8, 9, 10, 11], 80).map((s) => ({ id: s[0], lv: 99, exslot: true, cond: 85, fleet: 0 }))
  const enemy = E.enemyById(1623) || E.enemyList[0]
  const base = {
    eng: 1, form: 1, targetAtk: 171, metric: 'kill', size: 6, minLv: 90,
    enemy: enemy, fleet: fleet, invList: null, exShip: {}, exGear: {}, timeBudgetMs: 2500,
  }
  const k = E.buildFleet(Object.assign({}, base, { goal: 'kill' }))
  const h = E.buildFleet(Object.assign({}, base, { goal: 'heavy' }))
  const m = E.buildFleet(Object.assign({}, base, { goal: 'medium' }))
  ok(!k.error && !h.error && !m.error, '三种目标都能跑')
  if (!k.error && !h.error && !m.error) {
    const sum = (r, key) => r.rows.reduce((a, x) => a + (x.ev[key] || 0), 0)
    ok(sum(h, 'heavy') >= sum(h, 'kill'), '大破合计 ≥ 击沉合计')
    ok(sum(m, 'medium') >= sum(h, 'medium'), '中破合计 ≥ 大破合计')
  }
}

console.log('== 暴击率 ==')
{
  const pick4 = (types, n) => win.KC_SHIPS.filter((s) => types.indexOf(s[2]) >= 0).slice(0, n)
  const fleet = pick4([2, 5, 7, 8, 9, 10, 11], 40).map((s) => ({ id: s[0], lv: 99, exslot: true, cond: 85, fleet: 0 }))
  const res = E.buildFleet({
    eng: 1, form: 1, targetAtk: 171, metric: 'kill', goal: 'kill', size: 6, minLv: 90,
    enemy: E.enemyList[0], fleet: fleet, invList: null, exShip: {}, exGear: {}, timeBudgetMs: 2000,
  })
  if (!res.error) {
    const r = res.rows[0].ev
    ok(r.critRate >= 1 && r.critRate <= 11, '暴击率 1~11%', r.critRate + '%')
    ok(Math.abs(r.cl1Rate - (r.hitRate - r.critRate)) < 1e-9, 'CL1率 = 命中率 − 暴击率')
  } else {
    ok(false, '暴击率测试跑不出结果', res.error)
  }
}

console.log('')
console.log(lines.join('\n'))
console.log('')
console.log((fail === 0 ? 'PASS' : 'FAIL') + '  ' + pass + '/' + (pass + fail))
process.exit(fail === 0 ? 0 : 1)
