import React from 'react'
import { connect } from 'react-redux'
import { Button, HTMLSelect } from '@blueprintjs/core'

const h = React.createElement

/* ── 数据 + 引擎（原生，不起服务、不 iframe） ── */
let ENGINE = null
let LOAD_ERR = ''
try {
  ENGINE = require('./lib/load')()
} catch (e) {
  LOAD_ERR = e.message
}

/* poi 内部的取图接口（本地缓存优先，否则走游戏服地址） */
let SHIP_IMG = null
try {
  SHIP_IMG = require('views/utils/ship-img')
} catch (e) {
  SHIP_IMG = null
}

/* poi 自己的舰娘头像组件（带卡背、按 marginMagic 缩放） */
let PoiAvatar = null
try {
  const mod = require('views/components/etc/avatar')
  PoiAvatar = mod && (mod.Avatar || mod.default) || null
} catch (e) {
  PoiAvatar = null
}

function shipImgUrl (mstId, ip, version, type) {
  if (!SHIP_IMG || !SHIP_IMG.getShipImgPath) return ''
  try { return SHIP_IMG.getShipImgPath(mstId, type || 'card', false, ip, version) } catch (e) { return '' }
}
function gearImgUrl (mstId, ip, version) {
  if (!SHIP_IMG || !SHIP_IMG.getSlotItemImgPath) return ''
  try { return SHIP_IMG.getSlotItemImgPath(mstId, 'item_up', ip, version) } catch (e) { return '' }
}

/* ── 配色：半透明中性色，深浅主题都能融入 ── */
const A = (alpha) => 'rgba(128,128,128,' + alpha + ')'
const C = {
  line: A(0.28),
  lineSoft: A(0.16),
  surface: A(0.07),
  surface2: A(0.12),
  ok: '#2f9e44',
  bad: '#e03131',
}

const S = {
  wrap: { padding: '8px 12px 18px', fontSize: 12.5, height: '100%', overflowY: 'auto', boxSizing: 'border-box' },
  head: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 6 },
  title: { fontSize: 14, fontWeight: 600 },
  dim: { opacity: 0.65, fontSize: 11.5 },
  tabs: { display: 'flex', gap: 4, margin: '2px 0 8px', borderBottom: '1px solid ' + C.line },
  tab: { padding: '4px 12px', cursor: 'pointer', fontSize: 12.5, borderBottom: '2px solid transparent', opacity: 0.7 },
  tabOn: { padding: '4px 12px', cursor: 'pointer', fontSize: 12.5, borderBottom: '2px solid #215db0', fontWeight: 600, opacity: 1 },
  bar: {
    display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
    padding: '7px 10px', background: C.surface, border: '1px solid ' + C.line,
    borderRadius: 4, marginBottom: 8,
  },
  group: { display: 'flex', alignItems: 'center', gap: 8 },
  sep: { width: 1, height: 16, background: C.line },
  field: { display: 'flex', flexDirection: 'column', gap: 3, minWidth: 70 },
  lab: { fontSize: 11, opacity: 0.65, lineHeight: '15px' },
  chk: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, lineHeight: '18px', height: 18, cursor: 'pointer', margin: 0, whiteSpace: 'nowrap' },
  cb: { margin: 0, padding: 0, width: 14, height: 14, flexShrink: 0, verticalAlign: 'middle' },
  card: { border: '1px solid ' + C.line, borderRadius: 4, marginBottom: 10, overflow: 'hidden' },
  cardHead: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '6px 10px', background: C.surface2, borderBottom: '1px solid ' + C.line },
  cardTitle: { fontSize: 13, fontWeight: 600 },
  stat: { fontSize: 11.5, opacity: 0.8 },
  statNum: { fontWeight: 600, opacity: 1 },
  tbl: { width: '100%', borderCollapse: 'collapse', fontSize: 11.5, tableLayout: 'fixed' },
  th: { textAlign: 'right', padding: '4px 6px', opacity: 0.7, fontWeight: 500, borderBottom: '1px solid ' + C.line, whiteSpace: 'nowrap' },
  thL: { textAlign: 'left' },
  td: { textAlign: 'right', padding: '3px 6px', borderBottom: '1px solid ' + C.lineSoft, fontVariantNumeric: 'tabular-nums' },
  tdL: { textAlign: 'left' },
  msg: { fontSize: 11.5, opacity: 0.7, margin: '6px 0 4px', minHeight: 16 },
  sel: { border: '1px solid ' + C.line, borderRadius: 3, background: C.surface, color: 'inherit', fontSize: 11.5, padding: 2 },
}

function fmtTime (iso) {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    const p = (n) => String(n).padStart(2, '0')
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
  } catch (e) { return '' }
}

/* 百分比显示：99.96% 不能四舍五入成 100%（会让人以为必沉） */
function fmtPct (x, digits) {
  if (!isFinite(x) || x <= 0) return '0%'
  if (x >= 100) return '100%'
  const d = digits === undefined ? 1 : digits
  if (x >= 100 - 0.5 / Math.pow(10, d)) return '>' + (100 - 1 / Math.pow(10, d)).toFixed(d) + '%'
  return x.toFixed(d) + '%'
}

function ls (k, d) {
  try { const v = window.localStorage.getItem(k); return v ? JSON.parse(v) : d } catch (e) { return d }
}
function save (k, v) { try { window.localStorage.setItem(k, JSON.stringify(v)) } catch (e) {} }

const ENEMY_LIST = ENGINE ? ENGINE.enemyList.filter((e) => e[2] !== 13 && e[1].indexOf('小鬼') < 0 && e[3] + 0.7 * e[4] <= 183) : []
const GOAL_NAME = { kill: '击沉', heavy: '大破', medium: '中破' }

/* 组头提示：解释这个舰种在支援里的定位 */
const GROUP_NOTE = {
  '轻巡 · 雷巡': '只列攻击 ≥120 的；只能占无航母路线的 1~2 格，价值≈重巡、低于轻母',
  '駆逐艦': '编成硬性要 2 艘',
  '战舰 · 航战': '支援主力，≥2 艘是炮击支援的硬条件',
  '重巡 · 航巡': '4 艘可走 4CA 路线',
  '空母 · 轻母': '空母系上限 1 艘，轻母最省',
}

/* 数据来源（点名字打开原站） */
const SOURCES = [
  ['kcwiki 舰船数据', '舰娘与装备的编号、名称、属性', 'https://github.com/kcwiki/kancolle-data/blob/master/wiki/ship.json'],
  ['kcwiki 敌舰数据', '深海栖舰的耐久/装甲/回避/运', 'https://github.com/kcwiki/kancolle-data/blob/master/wiki/enemy.json'],
  ['api_start2', '游戏客户端主数据（属性、速力、搭载等）', 'https://github.com/Tibowl/api_start2'],
  ['sakura 蓝字库', '装备组合加成（蓝字火力/雷装/爆装）', 'https://www.npmjs.com/package/@sakura2333/kancolle-data'],
  ['改修表', '装备改修消耗与★加成', 'https://www.npmjs.com/package/@sakura2333/kancolle-data'],
  ['kcwiki 支援舰队', '公式与编成条件', 'https://zh.kcwiki.cn/wiki/支援舰队'],
]

/* 舰种分组（api_stype） */
const SHIP_GROUP = {
  11: '空母', 18: '空母', 7: '轻母',
  8: '战舰', 9: '战舰', 10: '航战',
  5: '重巡', 6: '航巡',
  3: '轻巡', 4: '轻巡', 21: '轻巡', 22: '轻巡',
  2: '驱逐', 1: '海防', 13: '潜水', 14: '潜水',
  16: '水母', 17: '扬陆',
}
const SHIP_TABS = [['all', '全部'], ['空母', '空母'], ['轻母', '轻母'], ['战舰', '战舰'], ['航战', '航战'],
  ['重巡', '重巡'], ['航巡', '航巡'], ['轻巡', '轻巡'], ['驱逐', '驱逐'], ['海防', '海防'],
  ['潜水', '潜水'], ['水母', '水母'], ['扬陆', '扬陆'], ['其他', '其他']]

/* 装备分组（api_type 2） */
function GEAR_GROUP (t) {
  if ([1, 2, 3].indexOf(t) >= 0) return '主炮'
  if (t === 4) return '副炮'
  if (t === 5) return '鱼雷'
  if ([6, 7, 8, 21, 22, 25, 26, 33].indexOf(t) >= 0) return '舰载机'
  if ([9, 10].indexOf(t) >= 0) return '电探'
  if ([15, 16, 14, 11, 12].indexOf(t) >= 0) return '副炮'
  return '其他'
}
const GEAR_TABS = [['all', '全部'], ['主炮', '主炮'], ['副炮', '副炮'], ['鱼雷', '鱼雷'],
  ['舰载机', '舰载机'], ['电探', '电探'], ['其他', '其他']]

class Panel extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      tab: 'fleet',
      excludeFleets: ls('kc_sup_exclude', [1]),
      shinyOnly: ls('kc_sup_shiny', false),
      shinyNight: ls('kc_sup_shiny_night', false),
      shinyBoss: ls('kc_sup_shiny_boss', false),
      dual: ls('kc_sup_dual', false),
      prio: ls('kc_sup_prio', 'boss'),
      eng: '1', form: '1',
      metric: ls('kc_sup_metric', 'ratio'),
      goal: ls('kc_sup_goal', 'kill'),
      template: ls('kc_sup_template', 'free'),
      minLv: 90,
      targetAtk: 171,
      // 默认目标：駆逐ナ級後期型elite（HP66 / 装甲63）—— 道中与决战都用这个
      enemyNight: '1743',
      enemyBoss: '1743',
      exShip: {},
      exGear: {},
      showExclude: false,
      picker: null,        // null | 'ship' | 'gear'
      dataInfo: null,
      dataCheck: null,
      pickerTab: 'all',
      pickerQ: '',
      busy: false,
      msg: '',
      result: null,
      rank: null,
      rankScope: ls('kc_sup_rank_scope', 'all'),   // all / owned
      ownedIds: {},
      gearShip: '',
      gearBase: ls('kc_sup_gear_base', 'current'),   // current / optimal
      gearResult: null,
    }
  }

  componentDidMount () {
    if (!ENGINE) { this.setState({ msg: '引擎加载失败：' + LOAD_ERR }); return }
    const saved = ls('kc_sup_last', null)
    if (saved && saved.result && saved.at) {
      this.setState({ result: saved.result, msg: '上次结果 · ' + new Date(saved.at).toLocaleTimeString() })
    }
  }

  toggleList (key, val) {
    const cur = this.state[key].slice()
    const i = cur.indexOf(val)
    if (i >= 0) cur.splice(i, 1); else cur.push(val)
    cur.sort()
    this.setState({ [key]: cur })
    save('kc_sup_' + (key === 'excludeFleets' ? 'exclude' : key), cur)
  }

  set (k, v, storeKey) { this.setState({ [k]: v }); if (storeKey) save(storeKey, v) }

  toggleMap (which, id) {
    const m = Object.assign({}, this.state[which])
    if (m[id]) delete m[id]; else m[id] = 1
    this.setState({ [which]: m })
  }

  hasTarget () {
    const st = this.state
    return st.dual ? !!(st.enemyNight || st.enemyBoss) : !!st.enemyBoss
  }

  /** poi state → 引擎输入 */
  buildInput () {
    const props = this.props
    const ships = props.ships || {}
    const equips = props.equips || {}
    const fleets = props.fleets || []
    const exclude = this.state.excludeFleets

    const fleetOf = {}
    fleets.forEach((f, i) => { (f.api_ship || []).forEach((sid) => { if (sid > 0) fleetOf[sid] = i + 1 }) })

    const busyShips = {}
    Object.keys(fleetOf).forEach((sid) => { if (exclude.indexOf(fleetOf[sid]) >= 0) busyShips[sid] = true })
    const busyItems = {}
    Object.keys(busyShips).forEach((sid) => {
      const s = ships[sid]
      if (!s) return
      ;(s.api_slot || []).forEach((iid) => { if (iid > 0) busyItems[iid] = true })
      if (s.api_slot_ex > 0) busyItems[s.api_slot_ex] = true
    })

    const airbaseItems = {}
    ;(this.props.airbase || []).forEach((ab) => {
      (ab.api_plane_info || []).forEach((p) => { if (p && p.api_slotid > 0) airbaseItems[p.api_slotid] = true })
    })

    const fleet = Object.keys(ships).map((key) => {
      const s = ships[key]
      if (!s) return null
      if ((s.api_fuel || 0) <= 0 || (s.api_bull || 0) <= 0) return null
      return {
        id: s.api_ship_id,
        lv: s.api_lv,
        luck: s.api_lucky ? s.api_lucky[0] : undefined,
        exslot: (s.api_slot_ex || 0) > 0,
        cond: s.api_cond,
        fleet: fleetOf[key] || 0,
      }
    }).filter(Boolean)

    const items = Object.keys(equips).map((key) => {
      if (busyItems[key] || airbaseItems[key]) return null
      const e = equips[key]
      if (!e) return null
      return { id: e.api_slotitem_id, lv: e.api_level || 0 }
    }).filter(Boolean)

    return { fleet, items }
  }

  /** 游戏服 ip（poi 的图床前缀） */
  serverIp () {
    const srv = this.props.server
    return (srv && srv.ip) ? srv.ip : undefined
  }

  /** 图版本号（变了会带 ?version=） */
  shipVersion (mstId) {
    try {
      const sg = this.props.shipgraph
      const e = sg && (sg[mstId] || (sg[String(mstId)]))
      return e && e.api_version ? e.api_version[0] : undefined
    } catch (e) { return undefined }
  }

  gearVersion (mstId) {
    try {
      const eq = this.props.equipsMaster
      const e = eq && (eq[mstId] || eq[String(mstId)])
      return e ? e.api_version : undefined
    } catch (e) { return undefined }
  }

  availCount () {
    try { const { fleet, items } = this.buildInput(); return { ships: fleet.length, items: items.length } } catch (e) { return { ships: 0, items: 0 } }
  }

  baseParams (fleet, items) {
    const st = this.state
    return {
      eng: parseFloat(st.eng) || 1,
      form: parseFloat(st.form) || 1,
      targetAtk: parseInt(st.targetAtk, 10) || 171,
      metric: st.metric,
      goal: st.goal,
      size: 6,
      minLv: parseInt(st.minLv, 10) || 1,
      minSpeed: 0,
      fleet,
      exShip: st.exShip,
      exGear: st.exGear,
      timeBudgetMs: 6000,
    }
  }

  enemyOf (id) { return id ? ENGINE.enemyById(+id) : null }

  /* ── 编成 ── */
  run = () => {
    if (!ENGINE) return
    const st = this.state
    this.setState({ busy: true, msg: '计算中…（单队约 6 秒，会短暂卡住界面）' })
    setTimeout(() => {
      try {
        const { fleet, items } = this.buildInput()
        if (!fleet.length || !items.length) { this.setState({ busy: false, msg: 'poi 里还没有舰娘/装备数据（先打开游戏）' }); return }
        const base = this.baseParams(fleet, items)
        if (st.dual) {
          const res = ENGINE.buildDual({
            prio: st.prio,
            invList: items,
            night: Object.assign({}, base, { enemy: this.enemyOf(st.enemyNight), invList: items, shinyOnly: st.shinyNight }),
            boss: Object.assign({}, base, { enemy: this.enemyOf(st.enemyBoss), invList: items, shinyOnly: st.shinyBoss }),
          })
          if (res.error) this.setState({ busy: false, msg: res.error })
          else {
            const result = { dual: true, night: res.night, boss: res.boss }
            save('kc_sup_last', { at: Date.now(), result })
            this.setState({ busy: false, msg: '完成', result })
          }
        } else {
          const res = ENGINE.buildFleet(Object.assign({}, base, {
            shinyOnly: st.shinyOnly,
            enemy: this.enemyOf(st.enemyBoss),
            invList: items,
            template: st.template === 'free' ? null : st.template,
            templateSlots: st.template === 'free' ? null : (ENGINE.templates[st.template] || {}).slots,
          }))
          if (res.error) this.setState({ busy: false, msg: res.error })
          else {
            const result = { dual: false, single: res }
            save('kc_sup_last', { at: Date.now(), result })
            this.setState({ busy: false, msg: '完成', result })
          }
        }
      } catch (e) { this.setState({ busy: false, msg: '计算失败：' + e.message }) }
    }, 30)
  }

  /* ── 排行 ── */
  runRank = () => {
    if (!ENGINE) return
    this.setState({ busy: true, msg: '排行计算中…' })
    setTimeout(() => {
      try {
        const { fleet, items } = this.buildInput()
        const st = this.state
        // 拥有记录（用于标注）
        const owned = {}
        fleet.forEach((f) => { owned[f.id] = true })
        // 排行范围：全部舰娘（指导培养/获取）或只算已拥有
        let pool = fleet
        if (st.rankScope === 'all') {
          const all = (typeof ENGINE.allShips === 'function') ? ENGINE.allShips() : []
          pool = all.map((s) => ({
            id: s[0], lv: 99, luck: s[17] || 10, exslot: true, cond: 85, fleet: 0,
          }))
        }
        this.setState({ ownedIds: owned })
        const base = this.baseParams(pool, items)
        const rows = ENGINE.rankShips(Object.assign({}, base, {
          invList: items,
          shinyOnly: st.rankScope === 'owned' ? (st.dual ? (st.shinyNight || st.shinyBoss) : st.shinyOnly) : false,
          enemy: this.enemyOf(st.enemyBoss || st.enemyNight),
          limit: 0,
        }))
        this.setState({ busy: false, msg: '排行完成 · ' + rows.length + ' 艘', rank: rows })
      } catch (e) { this.setState({ busy: false, msg: '排行失败：' + e.message }) }
    }, 30)
  }

  /* ── 配装 ── */
  runGear = () => {
    if (!ENGINE || !this.state.gearShip) { this.setState({ msg: '先选一艘舰' }); return }
    this.setState({ busy: true, msg: '配装分析中…' })
    setTimeout(() => {
      try {
        const { fleet, items } = this.buildInput()
        const st = this.state
        const base = this.baseParams(fleet, items)
        const inst = fleet.filter((f) => f.id === +st.gearShip)[0] || { id: +st.gearShip, lv: 99 }
        // 找出这艘舰在 poi 里的实例，读出它现在装了什么
        const baseSlots = st.gearBase === 'current' ? this.currentSlots(+st.gearShip) : null
        const adv = ENGINE.gearAdvice(+st.gearShip, inst, Object.assign({}, base, {
          invList: items,
          baseSlots: baseSlots,
          enemy: this.enemyOf(st.enemyBoss || st.enemyNight),
        }))
        this.setState({ busy: false, msg: adv.error || '完成', gearResult: adv })
      } catch (e) { this.setState({ busy: false, msg: '配装失败：' + e.message }) }
    }, 30)
  }

  /** 从 poi 数据里读出某艘舰当前装了什么（含补强槽） */
  currentSlots (shipId) {
    const ships = this.props.ships || {}
    const equips = this.props.equips || {}
    let inst = null
    Object.keys(ships).forEach(function (k) {
      const sh = ships[k]
      if (!inst && sh && sh.api_ship_id === shipId) inst = sh
    })
    if (!inst) return null
    const out = []
    ;(inst.api_slot || []).forEach(function (iid, i) {
      const eq = equips[iid]
      if (eq && eq.api_slotitem_id) out.push({ id: eq.api_slotitem_id, star: eq.api_level || 0, slot: i })
    })
    if (inst.api_slot_ex > 0) {
      const eq = equips[inst.api_slot_ex]
      if (eq && eq.api_slotitem_id) out.push({ id: eq.api_slotitem_id, star: eq.api_level || 0, slot: '補強' })
    }
    return out.length ? out : null
  }

  /* ── 导出 ── */
  buildPredeck () {
    const res = this.state.result
    if (!res) return null
    const out = { version: 4, hqlv: this.props.hq || 0 }
    const put = (key, fleet) => {
      if (!fleet || !fleet.rows) return
      const f = {}
      fleet.rows.forEach((r, i) => {
        const items = {}
        let n = 0
        r.plan.slots.forEach((sl) => {
          if (!sl.id) return
          if (sl.slot === '補強') { items.ix = { id: sl.id, rf: sl.star || 0 }; return }
          n += 1
          items['i' + n] = { id: sl.id, rf: sl.star || 0 }
        })
        f['s' + (i + 1)] = { id: r.ship[0], lv: (r.inst && r.inst.lv) || 99, luck: (r.inst && r.inst.luck) || r.ship[17] || 0, items }
      })
      out[key] = f
    }
    put('f1', res.dual ? res.night : res.single)
    if (res.dual) put('f2', res.boss)
    return JSON.stringify(out)
  }

  openUrl (url) {
    try {
      const { shell } = require('electron')
      if (shell && shell.openExternal) { shell.openExternal(url); return }
    } catch (e) {}
    try { window.open(url, '_blank') } catch (e) { this.copyText(url, '链接') }
  }

  copyText (text, label) {
    try {
      const el = document.createElement('textarea')
      el.value = text
      document.body.appendChild(el); el.select(); document.execCommand('copy'); document.body.removeChild(el)
      this.setState({ msg: label + ' 已复制（' + text.length + ' 字符）' })
    } catch (e) { this.setState({ msg: '复制失败：' + e.message }) }
  }

  exportPredeck = (target) => {
    const json = this.buildPredeck()
    if (!json) return
    const url = target === 'jervis'
      ? 'https://jervis.vercel.app/zh-CN/?predeck=' + encodeURIComponent(json)
      : 'https://noro6.github.io/kc-web/?predeck=' + encodeURIComponent(json)
    this.copyText(url, target === 'jervis' ? 'jervis 链接' : 'noro6 链接')
  }

  /** 表格里的小头像 */
  thumb (shipId, h2, w2) {
    const hh = h2 || 88
    const ww = w2 || Math.round(hh * 1.85)
    let inner = null
    if (PoiAvatar) {
      try { inner = h(PoiAvatar, { mstId: shipId, height: hh }) } catch (e) { inner = null }
    }
    if (!inner) {
      const url = shipImgUrl(shipId, this.serverIp(), this.shipVersion(shipId), 'card')
      if (!url) return null
      inner = h('img', {
        src: url, alt: '', draggable: false,
        style: { width: ww, height: hh, objectFit: 'cover', objectPosition: 'top center', display: 'block', borderRadius: 3, background: C.surface2 },
        onError: (ev) => { ev.target.style.display = 'none' },
      })
    }
    // 外层给死宽度并禁止压缩，否则会被同行的舰名挤扁
    return h('div', {
      style: { width: ww, height: hh, flexShrink: 0, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 3 },
    }, inner)
  }

  /* ── 渲染小件 ── */
  select (label, value, options, onChange, width) {
    return h('div', { style: Object.assign({}, S.field, width ? { minWidth: width } : {}) },
      h('span', { style: S.lab }, label),
      h(HTMLSelect, { value, onChange: (e) => onChange(e.target.value), fill: true, minimal: true, style: { fontSize: 12 } },
        options.map((o) => h('option', { key: o[0], value: o[0] }, o[1]))))
  }

  num (label, value, onChange) {
    return h('div', { style: Object.assign({}, S.field, { minWidth: 64 }) },
      h('span', { style: S.lab }, label),
      h('input', {
        type: 'number', value, onChange: (e) => onChange(e.target.value),
        style: { width: '100%', boxSizing: 'border-box', padding: '3px 5px', fontSize: 12, border: '1px solid ' + C.line, borderRadius: 3, color: 'inherit', background: C.surface },
      }))
  }

  /* ── 编成页 ── */
  renderFleet (title, res, tag) {
    if (!res || !res.rows) return null
    const v = res.verdict
    const killSum = res.rows.reduce((a, r) => a + (r.ev.kill || 0), 0)
    return h('div', { style: S.card },
      h('div', { style: S.cardHead },
        h('span', { style: S.cardTitle }, title),
        tag ? h('span', { style: S.stat }, tag) : null,
        v && v.ok
          ? h('span', { style: { color: C.ok, fontSize: 11.5, fontWeight: 600 } }, '✓ 炮击支援成立')
          : h('span', { style: { color: C.bad, fontSize: 11.5, fontWeight: 600 } }, '✗ ' + (v ? v.why.join('；') : '')),
        h('span', { style: S.stat }, v ? ENGINE.compText(v.c) : ''),
        h('span', { style: { flex: 1 } }),
        h('span', { style: S.stat }, '期望击沉 ', h('b', { style: S.statNum }, (killSum / 100).toFixed(2))),
        h('span', { style: S.stat }, '资源 ', h('b', { style: S.statNum }, res.fuel + ' / ' + res.ammo)),
        h('span', { style: S.stat }, '费效比 ', h('b', { style: S.statNum }, (res.total / Math.max(1, res.cost)).toFixed(3))),
      ),
      h('table', { style: S.tbl },
        h('colgroup', null,
          [236, 44, 44, 66, 44, 44, 52, 52, 52, 66].map((w, i) => h('col', { key: i, style: { width: w } })),
          h('col')),
        h('thead', null,
          h('tr', null,
            ['舰娘', '攻击', '运', '命中项', '命中', '暴击', '击沉', '大破', '中破', '期望', '配装']
              .map((t, i) => h('th', { key: t, style: Object.assign({}, S.th, i === 0 || i === 10 ? S.thL : {}) }, t)))),
        h('tbody', null, res.rows.map((r, i) => h('tr', { key: i },
          h('td', { style: Object.assign({}, S.td, S.tdL) },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
              this.thumb(r.ship[0]),
              h('span', { style: { minWidth: 0 } },
                h('span', { style: { fontWeight: 500 } }, r.ship[1]),
                h('span', { style: S.dim }, ' Lv' + ((r.inst && r.inst.lv) || 99))))),
          h('td', { style: S.td }, r.plan.attack),
          h('td', { style: Object.assign({}, S.td, { opacity: 0.8 }) }, (r.inst && r.inst.luck !== undefined) ? r.inst.luck : (r.ship[17] || 0)),
          h('td', { style: Object.assign({}, S.td, { opacity: 0.75 }) }, r.ev.term ? Math.round(r.ev.term) : '—'),
          h('td', { style: S.td }, r.ev.hitRate.toFixed(0) + '%'),
          h('td', { style: S.td }, r.ev.critRate + '%'),
          h('td', { style: Object.assign({}, S.td, { color: r.ev.kill >= 50 ? C.ok : 'inherit', fontWeight: r.ev.kill >= 50 ? 600 : 400 }) }, r.ev.kill ? r.ev.kill.toFixed(1) + '%' : '—'),
          h('td', { style: S.td }, r.ev.heavy ? r.ev.heavy.toFixed(1) + '%' : '—'),
          h('td', { style: S.td }, r.ev.medium ? r.ev.medium.toFixed(1) + '%' : '—'),
          h('td', { style: S.td }, r.ev.expected ? r.ev.expected.toFixed(0) : '—'),

          h('td', { style: Object.assign({}, S.td, S.tdL, { whiteSpace: 'normal', padding: '2px 6px' }) },
            h('div', { style: { display: 'flex', flexDirection: 'column' } },
              (function () {
                let n = 0
                return r.plan.slots.filter((sl) => sl.id).map((sl, k) => {
                  const g = ENGINE.gearById(sl.id)
                  const isEx = sl.slot === '補強'
                  if (!isEx) n += 1
                  const gi = gearImgUrl(sl.id, this.serverIp(), this.gearVersion(sl.id))
                  return h('div', { key: k, style: { display: 'flex', alignItems: 'center', gap: 4, lineHeight: '17px' } },
                    h('span', { style: { width: 12, textAlign: 'right', opacity: 0.45, fontSize: 10, flexShrink: 0 } }, isEx ? '补' : n),
                    gi ? h('img', { src: gi, alt: '', draggable: false, style: { width: 18, height: 18, objectFit: 'contain', flexShrink: 0 }, onError: (ev) => { ev.target.style.display = 'none' } }) : null,
                    h('span', { style: { flex: 1, minWidth: 0, whiteSpace: 'normal', overflowWrap: 'anywhere', lineHeight: '15px' } }, g ? g[1] : '#' + sl.id),
                    h('span', { style: { opacity: 0.65, fontSize: 10.5, whiteSpace: 'nowrap', flexShrink: 0 } }, sl.star ? '★' + sl.star : ''))
                })
              }).call(this))),
        ))),
      ),
    )
  }

  /** 主题色（跟 poi 的深/浅主题走） */
  theme () {
    const isDark = (function () {
      try {
        const cls = (document.body.className || '') + ' ' + (document.documentElement.className || '')
        return /dark/i.test(cls)
      } catch (e) { return true }
    })()
    const fallback = isDark ? { bg: '#1f2226', fg: '#e6e6e6' } : { bg: '#ffffff', fg: '#1c2127' }
    try {
      const el = document.querySelector('.pt-dark, .bp5-dark, .bp6-dark') || document.body
      const cs = getComputedStyle(el)
      const bg = cs.backgroundColor || ''
      // 只接受不透明色（rgba 的 alpha 不是 0）
      const m = bg.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/)
      if (m) {
        const alpha = m[4] === undefined ? 1 : parseFloat(m[4])
        if (alpha >= 0.9) return { bg, fg: cs.color || fallback.fg }
      }
    } catch (e) {}
    return fallback
  }

  toggleEx (which, id) {
    const m = Object.assign({}, this.state[which])
    if (m[id]) delete m[id]; else m[id] = 1
    this.setState({ [which]: m })
  }

  renderExclude () {
    const st = this.state
    const shipNames = Object.keys(st.exShip).map((id) => {
      const s = ENGINE.shipById(+id)
      return [id, s ? s[1] : '#' + id]
    })
    const gearNames = Object.keys(st.exGear).map((id) => {
      const g = ENGINE.gearById(+id)
      return [id, g ? g[1] : '#' + id]
    })
    if (!shipNames.length && !gearNames.length && !st.showExclude) return null

    const chip = (id, name, which) => h('span', {
      key: which + id,
      style: { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '1px 4px 1px 6px', border: '1px solid ' + C.line, borderRadius: 10, fontSize: 11, background: C.surface },
    },
      name,
      h('span', {
        style: { cursor: 'pointer', opacity: 0.6, padding: '0 2px' },
        onClick: () => this.toggleEx(which, id),
        title: '取消排除',
      }, '×'),
    )

    return h('div', { style: Object.assign({}, S.bar, { alignItems: 'flex-start', gap: 10 }) },
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 0 } },
        h('div', null,
          h(Button, { small: true, icon: 'person', onClick: () => this.setState({ picker: 'ship', pickerTab: 'all', pickerQ: '' }) }, '选舰娘'),
          h('span', { style: { width: 8, display: 'inline-block' } }),
          h(Button, { small: true, icon: 'shield', onClick: () => this.setState({ picker: 'gear', pickerTab: 'all', pickerQ: '' }) }, '选装备'),
          shipNames.length + gearNames.length
            ? h('span', { style: { marginLeft: 10 } },
                h(Button, { small: true, minimal: true, icon: 'trash', onClick: () => this.setState({ exShip: {}, exGear: {} }) }, '清空'))
            : null,
        ),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 4 } },
          shipNames.map(([id, name]) => chip(id, name, 'exShip')),
          gearNames.map(([id, name]) => chip(id, name, 'exGear')),
        ),
      ),
    )
  }

  /* ── 弹窗选择器（分页签 + 搜索 + 点选） ── */
  renderPicker () {
    const st = this.state
    const mode = st.picker
    if (!mode) return null
    const th = this.theme()
    const isShip = mode === 'ship'

    const { fleet, items } = this.buildInput()
    let entries = []
    if (isShip) {
      const seen = {}
      fleet.forEach((f) => {
        const s = ENGINE.shipById(f.id)
        if (!s || seen[s[0]]) return
        seen[s[0]] = 1
        entries.push({ id: s[0], name: s[1], lv: f.lv, type: s[2], group: SHIP_GROUP[s[2]] || '其他' })
      })
      entries.sort((a, b) => a.name.localeCompare(b.name, 'ja'))
    } else {
      const cnt = {}
      items.forEach((it) => { cnt[it.id] = (cnt[it.id] || 0) + 1 })
      Object.keys(cnt).forEach((id) => {
        const g = ENGINE.gearById(+id)
        if (!g) return
        entries.push({ id: +id, name: g[1], count: cnt[id], type: g[2], group: GEAR_GROUP(g[2]) })
      })
      entries.sort((a, b) => a.name.localeCompare(b.name, 'ja'))
    }

    const gq = (st.pickerQ || '').trim().toLowerCase()
    const tabs = isShip ? SHIP_TABS : GEAR_TABS
    const list = entries.filter((e) => {
      if (gq && e.name.toLowerCase().indexOf(gq) < 0 && String(e.id).indexOf(gq) < 0) return false
      if (st.pickerTab === 'all') return true
      return e.group === st.pickerTab
    })
    const picked = st[isShip ? 'exShip' : 'exGear']

    return h('div', {
      style: { position: 'fixed', left: 0, top: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.62)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' },
      onClick: (ev) => { if (ev.target === ev.currentTarget) this.setState({ picker: null }) },
    },
      h('div', {
        style: { width: 'min(1060px, 94vw)', height: 'min(560px, 82vh)', background: th.bg, color: th.fg, border: '1px solid ' + C.line, borderRadius: 6, opacity: 1, display: 'flex', flexDirection: 'column', boxShadow: '0 12px 40px rgba(0,0,0,.45)' },
      },
        /* 头部 */
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderBottom: '1px solid ' + C.line } },
          h('span', { style: { fontSize: 13.5, fontWeight: 600 } }, isShip ? '排除舰娘' : '排除装备'),
          h('span', { style: S.dim }, '已选 ' + Object.keys(picked).length),
          h('span', { style: { flex: 1 } }),
          h('input', {
            placeholder: '搜索名称 / id',
            value: st.pickerQ,
            onChange: (e) => this.setState({ pickerQ: e.target.value }),
            style: { width: 220, padding: '4px 8px', fontSize: 12, border: '1px solid ' + C.line, borderRadius: 4, background: C.surface, color: 'inherit' },
          }),
          h(Button, { small: true, onClick: () => this.setState({ picker: null }) }, '完成'),
        ),
        /* 分类页签 */
        h('div', { style: { display: 'flex', gap: 2, padding: '6px 12px', flexWrap: 'wrap', borderBottom: '1px solid ' + C.line } },
          tabs.map(([k, label]) => h('span', {
            key: k,
            onClick: () => this.setState({ pickerTab: k }),
            style: {
              padding: '3px 10px', fontSize: 12, cursor: 'pointer', borderRadius: 3,
              background: st.pickerTab === k ? C.surface2 : 'transparent',
              fontWeight: st.pickerTab === k ? 600 : 400,
              opacity: st.pickerTab === k ? 1 : 0.75,
            },
          }, label))),
        /* 网格 */
        h('div', { style: { flex: 1, overflowY: 'auto', padding: 10, display: 'grid', gridTemplateColumns: isShip ? 'repeat(auto-fill, minmax(150px, 1fr))' : 'repeat(auto-fill, minmax(300px, 1fr))', gap: 8, alignContent: 'start' } },
          list.length ? list.map((e) => {
            const on = !!picked[e.id]
            const ip = this.serverIp()
            const img = isShip
              ? shipImgUrl(e.id, ip, this.shipVersion(e.id), 'card')
              : gearImgUrl(e.id, ip, this.gearVersion(e.id))
            return h('div', {
              key: e.id,
              onClick: () => this.toggleEx(isShip ? 'exShip' : 'exGear', e.id),
              title: e.name,
              style: {
                border: on ? '2px solid #e03131' : '1px solid ' + C.line,
                background: on ? 'rgba(224,49,49,.14)' : C.surface,
                borderRadius: 4, padding: 0, cursor: 'pointer',
                lineHeight: 1.35, overflow: 'hidden', position: 'relative',
                minHeight: isShip ? 112 : 42, color: 'inherit',
                display: 'flex', flexDirection: isShip ? 'column' : 'row',
                alignItems: isShip ? 'stretch' : 'center', gap: isShip ? 0 : 6,
              },
            },
              isShip && PoiAvatar
                ? h('div', { style: { display: 'flex', justifyContent: 'center', padding: '4px 0 2px', background: C.surface2 } },
                    h(PoiAvatar, { mstId: e.id, height: 76 }))
                : img ? h('img', {
                    src: img,
                    alt: '',
                    draggable: false,
                    style: isShip
                      ? { width: '100%', height: 84, objectFit: 'contain', objectPosition: 'center bottom', display: 'block', background: C.surface2 }
                      : { width: 52, height: 52, objectFit: 'contain', flexShrink: 0, display: 'block' },
                    onError: (ev) => {
                      if (isShip && !ev.target.dataset.fallback) {
                        ev.target.dataset.fallback = '1'
                        const alt = shipImgUrl(e.id, ip, this.shipVersion(e.id), 'remodel')
                        if (alt) { ev.target.src = alt; return }
                      }
                      ev.target.style.display = 'none'
                    },
                  }) : null,
              h('div', { style: { padding: isShip ? '4px 7px 5px' : '0 10px', display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 } },
                h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12 } }, e.name),
                isShip
                  ? h('span', { style: Object.assign({}, S.dim, { flexShrink: 0 }) }, 'Lv' + e.lv)
                  : h('span', { style: Object.assign({}, S.dim, { flexShrink: 0 }) }, '×' + e.count),
                on ? h('span', { style: { color: '#e03131', fontWeight: 700, flexShrink: 0 } }, '✓') : null,
              ),
            )
          }) : h('div', { style: S.dim }, '没有匹配的条目'),
        ),
        h('div', { style: { padding: '6px 12px', borderTop: '1px solid ' + C.line, fontSize: 11.5, opacity: 0.7 } },
          '点卡片选中/取消 · 关掉窗口后生效'),
      ),
    )
  }

  renderFleetTab () {
    const st = this.state
    const res = st.result
    const hasTarget = this.hasTarget()
    return h('div', null,
      h('div', { style: S.bar },
        h('span', { style: S.lab }, '排除舰队'),
        [1, 2, 3, 4].map((n) => h('label', { key: n, style: S.chk },
          h('input', { type: 'checkbox', style: S.cb, checked: st.excludeFleets.indexOf(n) >= 0, onChange: () => this.toggleList('excludeFleets', n) }),
          h('span', null, '第' + n))),
        h('span', { style: S.sep }),
        st.dual
          ? h('span', { style: S.group },
              h('span', { style: S.lab }, '只用闪'),
              h('label', { style: S.chk },
                h('input', { type: 'checkbox', style: S.cb, checked: st.shinyNight, onChange: (e) => this.set('shinyNight', e.target.checked, 'kc_sup_shiny_night') }), h('span', null, '道中')),
              h('label', { style: S.chk },
                h('input', { type: 'checkbox', style: S.cb, checked: st.shinyBoss, onChange: (e) => this.set('shinyBoss', e.target.checked, 'kc_sup_shiny_boss') }), h('span', null, '决战')))
          : h('label', { style: S.chk },
              h('input', { type: 'checkbox', style: S.cb, checked: st.shinyOnly, onChange: (e) => this.set('shinyOnly', e.target.checked, 'kc_sup_shiny') }), h('span', null, '只用闪')),
        h('label', { style: S.chk },
          h('input', { type: 'checkbox', style: S.cb, checked: st.dual, onChange: (e) => this.set('dual', e.target.checked, 'kc_sup_dual') }), h('span', null, '双支援')),
        st.dual
          ? h('span', { style: S.group },
              h('span', { style: S.lab }, '装备优先'),
              h('label', { style: S.chk },
                h('input', { type: 'radio', style: S.cb, checked: st.prio === 'boss', onChange: () => this.set('prio', 'boss', 'kc_sup_prio') }), h('span', null, '决战')),
              h('label', { style: S.chk },
                h('input', { type: 'radio', style: S.cb, checked: st.prio === 'night', onChange: () => this.set('prio', 'night', 'kc_sup_prio') }), h('span', null, '道中')))
          : null,
        h('span', { style: S.sep }),
        h('label', { style: S.chk },
          h('input', { type: 'checkbox', style: S.cb, checked: st.showExclude || (Object.keys(st.exShip).length + Object.keys(st.exGear).length) > 0, onChange: (e) => this.set('showExclude', e.target.checked) }),
          h('span', null, '手动排除' + ((Object.keys(st.exShip).length + Object.keys(st.exGear).length) ? '（' + (Object.keys(st.exShip).length + Object.keys(st.exGear).length) + '）' : ''))),
      ),
      this.renderExclude(),
      h('div', { style: S.bar },
        this.select('航向', st.eng, [['1.2', 'T字有利'], ['1', '同航'], ['0.8', '反航'], ['0.6', 'T字不利']], (v) => this.set('eng', v), 84),
        this.select('阵形', st.form, [['1', '单纵/联合'], ['0.8', '复纵'], ['0.7', '轮形'], ['0.6', '梯形'], ['0.5', '警戒']], (v) => this.set('form', v), 88),
        this.select('战术目标', st.goal, [['kill', '击沉'], ['heavy', '大破'], ['medium', '中破']], (v) => this.set('goal', v, 'kc_sup_goal'), 84),
        this.select('优化', st.metric, [['ratio', hasTarget ? '费效比' : '费效比（按攻击力）'], ['kill', hasTarget ? '收益最大' : '攻击力最大']], (v) => this.set('metric', v, 'kc_sup_metric'), 130),
        this.select('编成', st.template, Object.keys(ENGINE ? ENGINE.templates : { free: { name: '自由' } }).map((k) => [k, ENGINE ? ENGINE.templates[k].name : k]), (v) => this.set('template', v, 'kc_sup_template'), 190),
        this.num('最低等级', st.minLv, (v) => this.set('minLv', v)),
        this.num('目标攻击力', st.targetAtk, (v) => this.set('targetAtk', v)),
      ),
      h('div', { style: Object.assign({}, S.bar, { alignItems: 'flex-end' }) },
        st.dual
          ? h('div', { style: { display: 'flex', gap: 12 } },
              this.select('道中目标', st.enemyNight, [['', '（不选）']].concat(ENEMY_LIST.map((e) => [String(e[0]), e[1] + ' · HP' + e[3] + ' 甲' + e[4]])), (v) => this.set('enemyNight', v), 200),
              this.select('决战目标', st.enemyBoss, [['', '（不选）']].concat(ENEMY_LIST.map((e) => [String(e[0]), e[1] + ' · HP' + e[3] + ' 甲' + e[4]])), (v) => this.set('enemyBoss', v), 200))
          : this.select('目标', st.enemyBoss, [['', '（不选，按攻击力）']].concat(ENEMY_LIST.map((e) => [String(e[0]), e[1] + ' · HP' + e[3] + ' 甲' + e[4]])), (v) => this.set('enemyBoss', v), 200),
        h('span', { style: { flex: 1 } }),
        h(Button, { intent: 'primary', icon: 'cog', loading: st.busy, onClick: this.run, style: { minWidth: 104 } }, st.busy ? '计算中' : '开始编成'),
      ),
      h('div', { style: S.msg }, st.msg),
      st.msg && st.msg.indexOf('引擎加载失败') >= 0 ? h('div', { style: { color: C.bad } }, '数据和求解器没加载起来') : null,
      res ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, margin: '2px 0 6px' } },
        h('span', { style: S.lab }, '导出'),
        h(Button, { small: true, icon: 'duplicate', onClick: () => this.exportPredeck('noro6') }, 'noro6'),
        h(Button, { small: true, icon: 'duplicate', onClick: () => this.exportPredeck('jervis') }, 'jervis'),
        h(Button, { small: true, icon: 'code', onClick: () => this.copyText(this.buildPredeck(), 'predeck JSON') }, 'JSON'),
        h('span', { style: Object.assign({}, S.lab, { marginLeft: 8 }) },
          hasTarget ? '口径：' + (GOAL_NAME[st.goal] || '击沉') + '概率，' + (st.metric === 'ratio' ? '收益÷资源' : '收益最大') : '口径：未选目标，按有效攻击力'),
      ) : null,
      res && res.dual
        ? h('div', null, this.renderFleet('道中支援', res.night, st.prio === 'night' ? '优先分配装备' : ''), this.renderFleet('决战支援', res.boss, st.prio === 'boss' ? '优先分配装备' : ''))
        : res && res.single ? this.renderFleet('支援编成', res.single, '') : null,
    )
  }

  /* ── 排行页：按舰种分组，回答「这个舰种练谁、怎么配」 ── */
  renderRankTab () {
    const st = this.state
    const rows = st.rank
    const PER_GROUP = 5

    // 分组（按该舰种最高分排序）
    let groups = []
    if (rows && rows.length) {
      const map = {}
      rows.forEach((r) => {
        const k = r.stypeName || '其它'
        if (!map[k]) map[k] = { name: k, stype: r.stype, rows: [] }
        map[k].rows.push(r)
      })
      // 驱逐永远显示（编成硬性要求 2 艘）；其余舰种按「有没有实际击沉能力」决定
      // 只保留这五种：辅助舰（水母/扬陆/潜水/海防/补给/其他）不参与支援计算
      var ALLOW = ['战舰 · 航战', '重巡 · 航巡', '空母 · 轻母', '轻巡 · 雷巡', '駆逐艦']
      var ALWAYS = ['駆逐艦']     // 驱逐常驻（编成硬性要 2 艘）
      var SHOW_KILL = 10          // 其它舰种：最佳舰击沉率低于 10% 就不显示
      var CL_MIN_ATTACK = 120     // 轻巡只留攻击 >=120 的（再低打不穿重甲）
      var hasTarget = !!st.enemyBoss

      groups = Object.keys(map).map((k) => map[k])
        .filter(function (g) { return ALLOW.indexOf(g.name) >= 0 })
        .map(function (g) {
        // 轻巡不做整组隐藏，只挑「有计算价值」的那几艘
        if (g.name === '轻巡 · 雷巡') {
          var keep = g.rows.filter(function (r) { return r.attack >= CL_MIN_ATTACK })
          return { name: g.name, stype: g.stype, rows: keep, filtered: g.rows.length - keep.length }
        }
        return g
      }).filter(function (g) {
        if (!g.rows.length) return false
        if (ALWAYS.indexOf(g.name) >= 0) return true
        if (g.name === '轻巡 · 雷巡') return true     // 有攻击力够的才留（上面已筛）
        if (!hasTarget) return true
        return (g.rows[0].kill || 0) >= SHOW_KILL
      })
      groups.forEach((g) => g.rows.sort((a, b) => (st.metric === 'kill' ? b.value - a.value : b.ratio - a.ratio)))
      const ORDER = ['战舰 · 航战', '重巡 · 航巡', '空母 · 轻母']
      groups.sort((a, b) => {
        const av = st.metric === 'kill' ? a.rows[0].value : a.rows[0].ratio
        const bv = st.metric === 'kill' ? b.rows[0].value : b.rows[0].ratio
        const ai = ORDER.indexOf(a.name)
        const bi = ORDER.indexOf(b.name)
        if (ai >= 0 || bi >= 0) {
          if (ai < 0) return 1
          if (bi < 0) return -1
          return ai - bi
        }
        return bv - av
      })
    }

    const gearLine = (r) => h('div', { style: { display: 'flex', flexDirection: 'column' } },
      (function () {
        let n = 0
        return r.plan.slots.filter((sl) => sl.id).map((sl, k) => {
          const g = ENGINE.gearById(sl.id)
          const isEx = sl.slot === '補強'
          if (!isEx) n += 1
          const gi = gearImgUrl(sl.id, this.serverIp(), this.gearVersion(sl.id))
          return h('div', { key: k, style: { display: 'flex', alignItems: 'center', gap: 4, lineHeight: '17px' } },
            h('span', { style: { width: 12, textAlign: 'right', opacity: 0.45, fontSize: 10, flexShrink: 0 } }, isEx ? '补' : n),
            gi ? h('img', { src: gi, alt: '', draggable: false, style: { width: 16, height: 16, objectFit: 'contain', flexShrink: 0 }, onError: (ev) => { ev.target.style.display = 'none' } }) : null,
            h('span', { style: { whiteSpace: 'nowrap' } }, g ? g[1] : '#' + sl.id),
            h('span', { style: { opacity: 0.6, fontSize: 10.5 } }, sl.star ? ' ★' + sl.star : ''))
        })
      }).call(this))

    return h('div', null,
      h('div', { style: Object.assign({}, S.bar, { alignItems: 'flex-end' }) },
        this.select('战术目标', st.goal, [['kill', '击沉'], ['heavy', '大破'], ['medium', '中破']], (v) => this.set('goal', v, 'kc_sup_goal'), 84),
        this.select('优化', st.metric, [['ratio', '费效比'], ['kill', '收益最大']], (v) => this.set('metric', v, 'kc_sup_metric'), 100),
        this.num('最低等级', st.minLv, (v) => this.set('minLv', v)),
        this.select('目标', st.enemyBoss, [['', '（不选，按攻击力）']].concat(ENEMY_LIST.map((e) => [String(e[0]), e[1] + ' · HP' + e[3] + ' 甲' + e[4]])), (v) => this.set('enemyBoss', v), 200),
        this.select('范围', st.rankScope, [['all', '全部舰娘'], ['owned', '仅已拥有']], (v) => this.set('rankScope', v, 'kc_sup_rank_scope'), 110),
        h('span', { style: { flex: 1 } }),
        h(Button, { intent: 'primary', icon: 'chart', loading: st.busy, onClick: this.runRank }, st.busy ? '计算中' : '刷新排行'),
      ),
      h('div', { style: S.msg }, st.msg),

      groups.length
        ? groups.map((g) => h('div', { key: g.name, style: S.card },
            h('div', { style: S.cardHead },
              h('span', { style: S.cardTitle }, g.name),
              GROUP_NOTE[g.name] ? h('span', { style: Object.assign({}, S.stat, { opacity: 0.55 }) }, GROUP_NOTE[g.name]) : null,
              h('span', { style: S.stat }, g.rows.length + ' 艘可用' + (g.filtered ? '（另有 ' + g.filtered + ' 艘攻击 <120 已略去）' : '')),
              h('span', { style: { flex: 1 } }),
              h('span', { style: S.stat }, '最佳 ',
                h('b', { style: S.statNum }, g.rows[0].ship[1]),
                ' · 击沉 ' + g.rows[0].kill.toFixed(1) + '%',
                ' · 费效比 ' + g.rows[0].ratio.toFixed(3)),
            ),
            h('table', { style: S.tbl },
              h('colgroup', null,
                [44, 200, 52, 52, 60, 60, 60, 70].map((w, i) => h('col', { key: i, style: { width: w } })),
                h('col')),
              h('thead', null, h('tr', null,
                ['#', '舰娘', '攻击', '命中', '击沉', '大破', '资源', '费效比', '推荐配装']
                  .map((t, i) => h('th', { key: t, style: Object.assign({}, S.th, i <= 1 || i === 8 ? S.thL : {}) }, t)))),
              h('tbody', null, g.rows.slice(0, PER_GROUP).map((r, i) => h('tr', { key: i },
                h('td', { style: Object.assign({}, S.td, S.tdL, { opacity: 0.5 }) }, i + 1),
                h('td', { style: Object.assign({}, S.td, S.tdL) },
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
                    this.thumb(r.ship[0], 46),
                    h('span', { style: { whiteSpace: 'nowrap' } },
                      h('span', { style: { fontWeight: i === 0 ? 600 : 400, opacity: (st.rankScope === 'all' && !st.ownedIds[r.ship[0]]) ? 0.55 : 1 } }, r.ship[1]),
                      st.rankScope === 'all' && !st.ownedIds[r.ship[0]]
                        ? h('span', { style: { fontSize: 10, opacity: 0.5, marginLeft: 4 } }, '未持有')
                        : h('span', { style: S.dim }, ' Lv' + ((r.inst && r.inst.lv) || 99))))),
                h('td', { style: S.td }, r.attack),
                h('td', { style: S.td }, r.hitRate.toFixed(0) + '%'),
                h('td', { style: Object.assign({}, S.td, { color: r.kill >= 50 ? C.ok : 'inherit' }) }, r.kill ? r.kill.toFixed(1) + '%' : '—'),
                h('td', { style: S.td }, r.heavy ? r.heavy.toFixed(1) + '%' : '—'),
                h('td', { style: S.td }, r.cost),
                h('td', { style: S.td }, r.ratio.toFixed(3)),
                h('td', { style: Object.assign({}, S.td, S.tdL, { padding: '2px 6px' }) }, gearLine(r)),
              ))),
            ),
          ))
        : h('div', { style: S.dim }, '点「刷新排行」算出各舰种的支援价值与推荐配装。'),
      h('div', { style: Object.assign({}, S.dim, { marginTop: 8, lineHeight: 1.8 }) },
        '默认对全部 ' + ((ENGINE && typeof ENGINE.allShips === 'function') ? ENGINE.allShips().length : '') + ' 艘舰娘排名（灰字为未持有），可切「仅已拥有」。',
        '驱逐固定显示（编成要 2 艘）；其余舰种按目标动态显示——',
        '该舰种最佳舰击沉率 < 10% 就不列（例如轻巡打重甲时）。',
        '每个舰种最多列前 ' + PER_GROUP + ' 艘，「推荐配装」是该舰在本页参数下的最优方案。'),
    )
  }

  /* ── 配装页 ── */
  renderGearTab () {
    const st = this.state
    const { fleet } = this.buildInput()
    const ships = {}
    fleet.forEach((f) => {
      const s = ENGINE.shipById(f.id)
      if (s && !ships[s[0]]) ships[s[0]] = { ship: s, lv: f.lv }
    })
    const list = Object.keys(ships).map((k) => ships[k]).sort((a, b) => a.ship[1].localeCompare(b.ship[1], 'ja'))
    const adv = st.gearResult

    return h('div', null,
      h('div', { style: Object.assign({}, S.bar, { alignItems: 'flex-end' }) },
        this.select('舰娘', st.gearShip,
          [['', '（选一艘）']].concat(list.map((x) => [String(x.ship[0]), x.ship[1] + ' Lv' + x.lv])),
          (v) => this.set('gearShip', v), 220),
        this.select('战术目标', st.goal, [['kill', '击沉'], ['heavy', '大破'], ['medium', '中破']], (v) => this.set('goal', v, 'kc_sup_goal'), 84),
        this.select('目标', st.enemyBoss, [['', '（不选，按攻击力）']].concat(ENEMY_LIST.map((e) => [String(e[0]), e[1] + ' · HP' + e[3] + ' 甲' + e[4]])), (v) => this.set('enemyBoss', v), 200),
        this.select('基准', st.gearBase, [['current', '当前配装'], ['optimal', '最优配装']], (v) => this.set('gearBase', v, 'kc_sup_gear_base'), 110),
        h('span', { style: { flex: 1 } }),
        h(Button, { intent: 'primary', icon: 'wrench', loading: st.busy, onClick: this.runGear }, st.busy ? '分析中' : '分析配装'),
      ),
      h('div', { style: S.msg }, st.msg),
      adv && !adv.error ? h('div', { style: S.card },
        h('div', { style: S.cardHead },
          this.thumb(adv.ship[0], 72),
          h('span', { style: S.cardTitle }, adv.ship[1]),
          h('span', { style: Object.assign({}, S.stat, { fontWeight: 600 }) },
            (adv.fromCurrent ? '当前配装' : '最优配装') + ' ' + (GOAL_NAME[st.goal] || '击沉') + ' ' + adv.baseValue.toFixed(1) + '%'),
          h('span', { style: S.stat }, '攻击 ' + adv.base.attack + ' · 命中 ' + adv.base.hitRate.toFixed(0) + '%'),
          h('span', { style: { flex: 1 } }),
          adv.optimalValue !== null && adv.optimalValue !== undefined
            ? h('span', { style: S.stat }, '全部重配上限 ' + h('b', { style: S.statNum }, adv.optimalValue.toFixed(1) + '%'))
            : null,
        ),
        h('table', { style: S.tbl },
          h('colgroup', null, [70, 240, 80, 80, 200].map((w, i) => h('col', { key: i, style: { width: w } }))),
          h('thead', null, h('tr', null, ['槽位', '现在', '当前收益', '换成', '提升'].map((t, i) =>
            h('th', { key: t, style: Object.assign({}, S.th, i <= 1 ? S.thL : {}) }, t)))),
          h('tbody', null, adv.slots.map((s, i) => {
            const cur = ENGINE.gearById(s.current.id)
            const best = s.top[0]
            const better = best && best.delta > 0.05
            return h('tr', { key: i },
              h('td', { style: Object.assign({}, S.td, S.tdL, { opacity: 0.6 }) }, s.slot === '補強' ? '补强' : '第' + (s.slot + 1)),
              h('td', { style: Object.assign({}, S.td, S.tdL) }, cur ? cur[1] : '#' + s.current.id, h('span', { style: S.dim }, s.current.star ? ' ★' + s.current.star : '')),
              h('td', { style: S.td }, s.currentValue.toFixed(1) + '%'),
              better
                ? h('td', { style: Object.assign({}, S.td, S.tdL) }, best.name + (best.star ? ' ★' + best.star : ''))
                : h('td', { style: Object.assign({}, S.td, S.tdL, { opacity: 0.45 }) }, '（换单件没有提升）'),
              better
                ? h('td', { style: Object.assign({}, S.td, { color: C.ok, fontWeight: 600 }) }, '+' + best.delta.toFixed(1) + 'pp')
                : h('td', { style: Object.assign({}, S.td, { opacity: 0.45 }) }, '—'),
            )
          })),
        ),
        h('div', { style: Object.assign({}, S.dim, { padding: '6px 10px' }) },
          adv.fromCurrent
            ? '以你现在装着的装备为基准，每行只换这一件、其它不动，看收益变化。'
            : '以自动最优配装为基准，每行只换这一件、其它不动，看收益变化。'),
      ) : null,
    )
  }

  /* ── 数据页 ── */
  /** 插件自身目录（poi 用 CJS 加载，__dirname 可用；再兜一层 require.resolve） */
  pluginDir () {
    try { if (typeof __dirname === 'string' && __dirname) return __dirname } catch (e) {}
    try {
      const path = require('path')
      return path.dirname(require.resolve('./lib/load'))
    } catch (e) {}
    return ''
  }

  dataDir () {
    try { return require('path').join(this.pluginDir(), 'lib') } catch (e) { return '' }
  }

  overridePath () {
    try { return require('path').join(this.pluginDir(), 'lib', 'data-override.js') } catch (e) { return '' }
  }

  readOverride () {
    try {
      const fs = require('fs')
      const p = this.overridePath()
      if (!p || !fs.existsSync(p)) return null
      const st = fs.statSync(p)
      return { path: p, size: st.size, mtime: st.mtime }
    } catch (e) { return null }
  }

  /** 当前生效的数据清单：覆盖包优先，其次内置 data/manifest.json */
  readManifest () {
    try {
      const fs = require('fs')
      const path = require('path')
      const dir = this.pluginDir()
      if (!dir) return null
      const over = path.join(dir, 'lib', 'data-override.json')
      if (fs.existsSync(over)) {
        const m = JSON.parse(fs.readFileSync(over, 'utf8'))
        m.source = '覆盖包'
        return m
      }
      const local = path.join(dir, 'data', 'manifest.json')
      if (fs.existsSync(local)) {
        const m = JSON.parse(fs.readFileSync(local, 'utf8'))
        m.source = '内置'
        return m
      }
    } catch (e) {}
    return null
  }

  builtinInfo () {
    const c = {
      舰娘: (window.KC_SHIPS || []).length,
      装备: (window.KC_GEAR || []).length,
      蓝字规则: (window.KC_BONUS || []).length,
      深海栖舰: (window.KC_ENEMY || []).length,
      改修表: (window.KC_IMPROVE || []).length,
    }
    const ov = this.readOverride()
    return { counts: c, override: ov, manifest: this.readManifest() }
  }

  /** 从 github 拉 manifest */
  checkData = () => {
    this.setState({ dataCheck: { busy: true, checked: true, text: '检查中…' } })
    const url = 'https://raw.githubusercontent.com/d246666350/poi-plugin-shelling-support/main/data/manifest.json'
    let https
    try { https = require('https') } catch (e) { this.setState({ dataCheck: { text: '拿不到 https 模块' } }); return }
    const req = https.get(url + '?t=' + Date.now(), { headers: { 'User-Agent': 'poi-plugin' } }, (res) => {
      let body = ''
      res.on('data', (d) => { body += d })
      res.on('end', () => {
        if (res.statusCode !== 200) { this.setState({ dataCheck: { text: '拉取失败：HTTP ' + res.statusCode } }); return }
        try {
          const m = JSON.parse(body)
          const local = this.builtinInfo().counts
          const mf = this.readManifest()          // 本地当前生效的数据清单（之前引用成未定义变量了）
          const diff = []
          if (m.counts) {
            if (m.counts.ships !== local['舰娘']) diff.push('舰娘 ' + local['舰娘'] + ' → ' + m.counts.ships)
            if (m.counts.gear !== local['装备']) diff.push('装备 ' + local['装备'] + ' → ' + m.counts.gear)
            if (m.counts.enemy !== local['深海栖舰']) diff.push('深海 ' + local['深海栖舰'] + ' → ' + m.counts.enemy)
            if (m.counts.bonus !== local['蓝字规则']) diff.push('蓝字 ' + local['蓝字规则'] + ' → ' + m.counts.bonus)
          }
          this.setState({
            dataCheck: {
              manifest: m,
              remote: m,
              checked: true,
              hasUpdate: (!!m.dataVersion && (!mf || m.dataVersion !== mf.dataVersion)) || diff.length > 0,
              text: (m.dataVersion && mf && m.dataVersion === mf.dataVersion && !diff.length)
                ? '已是最新（' + m.dataVersion + '）'
                : (diff.length ? '有新数据：' + diff.join('，') + '（' + (m.dataVersion || '') + '）' : '远端 ' + (m.dataVersion || '') + '，条数一致'),
            },
          })
        } catch (e) { this.setState({ dataCheck: { text: '解析失败：' + e.message } }) }
      })
    })
    req.on('error', (e) => this.setState({ dataCheck: { text: '网络错误：' + e.message } }))
    req.on('timeout', () => { try { req.destroy() } catch (e) {} })
    req.setTimeout(15000, () => { try { req.destroy() } catch (e) {} })
  }

  /** 取一个 URL（返回 Buffer），带状态码检查与一次重试 */
  fetchUrl (url, cb) {
    let https
    try { https = require('https') } catch (e) { cb(new Error('没有 https 模块')); return }
    const attempt = (tries, lastErr) => {
      const req = https.get(url + (url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now(), {
        headers: { 'User-Agent': 'poi-plugin-shelling-support' },
        timeout: 15000,
      }, (res) => {
        if (res.statusCode !== 200) {
          res.resume()
          return tries > 1 ? setTimeout(() => attempt(tries - 1, new Error('HTTP ' + res.statusCode)), 800) : cb(new Error('HTTP ' + res.statusCode))
        }
        const chunks = []
        res.on('data', (d) => chunks.push(d))
        res.on('end', () => cb(null, Buffer.concat(chunks)))
      })
      req.on('error', (e) => {
        if (tries > 1) setTimeout(() => attempt(tries - 1, e), 800)
        else cb(lastErr || e)
      })
      req.on('timeout', () => { try { req.destroy() } catch (e) {} })
    }
    attempt(2)
  }

  /** 下载数据包 + 清单。清单先拉，避免「数据写了但版本号不知道」 */
  downloadData = () => {
    this.setState({ dataCheck: { busy: true, text: '拉取清单…' } })
    const BASE = 'https://raw.githubusercontent.com/d246666350/poi-plugin-shelling-support/main/data/'
    let fs, path
    try { fs = require('fs'); path = require('path') } catch (e) { this.setState({ dataCheck: { text: '环境不支持写入' } }); return }
    const target = this.overridePath()
    if (!target) { this.setState({ dataCheck: { text: '找不到插件目录' } }); return }
    const manifestPath = target.replace(/data-override\.js$/, 'data-override.json')

    this.fetchUrl(BASE + 'manifest.json', (err, mbuf) => {
      if (err) {
        this.setState({ dataCheck: { text: '清单拉取失败（' + err.message + '），网络问题，稍后重试' } })
        return
      }
      let m = null
      try { m = JSON.parse(mbuf.toString('utf8')) } catch (e) { m = null }
      if (!m || !m.counts) {
        this.setState({ dataCheck: { text: '清单格式不对（可能没发布成功）' } })
        return
      }
      this.setState({ dataCheck: { busy: true, text: '下载数据包（' + (m.dataVersion || '') + '）…' } })

      this.fetchUrl(BASE + 'data-bundle.js', (err2, buf) => {
        if (err2) { this.setState({ dataCheck: { text: '数据包下载失败（' + err2.message + '）' } }); return }
        if (!buf || buf.length < 10000) { this.setState({ dataCheck: { text: '数据包太小（' + Math.round((buf ? buf.length : 0) / 1024) + ' KB），没有写入' } }); return }
        const text = buf.toString('utf8')
        if (text.indexOf('KC_SHIPS') < 0) { this.setState({ dataCheck: { text: '数据包内容不对，没有写入' } }); return }
        try {
          fs.mkdirSync(path.dirname(target), { recursive: true })
          fs.writeFileSync(target, buf)
          fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2))
          this.setState({
            dataInfo: this.builtinInfo(),
            dataCheck: { text: '已更新到 ' + (m.dataVersion || '') + '（' + Math.round(buf.length / 1024) + ' KB），重启 poi 生效' },
          })
        } catch (e) {
          this.setState({ dataCheck: { text: '写入失败：' + e.message } })
        }
      })
    })
  }

  removeOverride = () => {
    try {
      const fs = require('fs')
      const p = this.overridePath()
      if (p && fs.existsSync(p)) fs.unlinkSync(p)
      const pj = p ? p.replace(/data-override\.js$/, 'data-override.json') : ''
      if (pj && fs.existsSync(pj)) fs.unlinkSync(pj)
      this.setState({ dataInfo: this.builtinInfo(), dataCheck: { text: '已删除覆盖包，重启 poi 恢复内置数据' } })
    } catch (e) { this.setState({ dataCheck: { text: '删除失败：' + e.message } }) }
  }

  renderDataTab () {
    const st = this.state
    // 第一次进这个页时自动查一次，有新版本才显示下载按钮
    if (!st.dataCheck && !this._autoChecked) {
      this._autoChecked = true
      setTimeout(this.checkData, 400)
    }
    const info = st.dataInfo || this.builtinInfo()
    const c = info.counts
    const mf = info.manifest
    const ov = info.override
    const dk = st.dataCheck || {}

    const row = (k, v) => h('tr', { key: k },
      h('td', { style: Object.assign({}, S.td, S.tdL, { opacity: 0.75 }) }, k),
      h('td', { style: Object.assign({}, S.td, S.tdL) }, v),
    )

    return h('div', null,
      h('div', { style: Object.assign({}, S.bar, { alignItems: 'center' }) },
        h(Button, { icon: 'refresh', onClick: this.checkData, loading: dk.busy }, dk.checked ? '再检查一次' : '检查更新'),
        dk.hasUpdate
          ? h(Button, { icon: 'download', intent: 'primary', onClick: this.downloadData, disabled: dk.busy }, '下载并应用')
          : null,
        ov ? h(Button, { icon: 'undo', onClick: this.removeOverride }, '恢复内置数据') : null,
        h('span', { style: Object.assign({}, S.dim, { marginLeft: 8 }) }, dk.text || ''),
      ),
      h('div', { style: S.card },
        h('div', { style: S.cardHead },
          h('span', { style: S.cardTitle }, '当前数据'),
          h('span', { style: Object.assign({}, S.stat, { fontWeight: 600 }) },
            mf ? (mf.dataVersion || mf.version || '未知版本') : '未知版本'),
          h('span', { style: S.stat }, mf ? ('生成于 ' + fmtTime(mf.builtAt)) : ''),
          h('span', { style: { flex: 1 } }),
          h('span', { style: Object.assign({}, S.stat, { color: mf && mf.source === '覆盖包' ? '#2f9e44' : '' }) },
            mf ? (mf.source === '覆盖包' ? '覆盖包（已更新）' : '插件自带') : ''),
        ),
        h('table', { style: S.tbl },
          h('tbody', null,
            row('舰娘', c['舰娘'] + ' 艘'),
            row('装备', c['装备'] + ' 件'),
            row('蓝字规则', c['蓝字规则'] + ' 条'),
            row('深海栖舰', c['深海栖舰'] + ' 艘'),
            row('改修表', c['改修表'] + ' 条'),
            row('远端最新', dk.remote ? ((dk.remote.dataVersion || '') + ' · ' + fmtTime(dk.remote.builtAt)) : '点「检查更新」查询'),
          )),
      ),
      ov ? h('div', { style: S.card },
        h('div', { style: S.cardHead }, h('span', { style: S.cardTitle }, '覆盖包')),
        h('table', { style: S.tbl },
          h('tbody', null,
            row('文件', ov.path),
            row('大小', Math.round(ov.size / 1024) + ' KB'),
            row('下载时间', new Date(ov.mtime).toLocaleString()),
          )),
      ) : null,
      h('div', { style: Object.assign({}, S.card, { marginTop: 10 }) },
        h('div', { style: S.cardHead }, h('span', { style: S.cardTitle }, '数据来源'), h('span', { style: S.stat }, '点标题在新窗口打开，点右侧复制链接')),
        h('table', { style: S.tbl },
          h('tbody', null, SOURCES.map(([name, desc, url]) => h('tr', { key: name },
            h('td', { style: Object.assign({}, S.td, S.tdL, { width: 150 }) },
              h('a', {
                href: url,
                style: { color: '#4c8bf5', textDecoration: 'none', cursor: 'pointer' },
                onClick: (ev) => { ev.preventDefault(); this.openUrl(url) },
              }, name)),
            h('td', { style: Object.assign({}, S.td, S.tdL, { opacity: 0.8 }) }, desc),
            h('td', { style: Object.assign({}, S.td, S.tdL, { width: 60 }) },
              h('span', {
                style: { cursor: 'pointer', opacity: 0.6, fontSize: 11 },
                onClick: () => this.copyText(url, name + ' 链接'),
                title: url,
              }, '复制')),
          ))),
      )),
      h('div', { style: Object.assign({}, S.dim, { marginTop: 8, lineHeight: 1.8 }) },
        '「检查更新」比较的是 GitHub 仓库里的 data/manifest.json；「下载并应用」会写 lib/data-override.js，',
        '重启 poi 后覆盖内置数据。想退回内置数据点「恢复内置数据」。'),
    )
  }

  render () {
    const st = this.state
    const nShips = Object.keys(this.props.ships || {}).length
    const nEquips = Object.keys(this.props.equips || {}).length
    const avail = this.availCount()
    const tabs = [['fleet', '编成'], ['rank', '排行'], ['gear', '配装'], ['data', '数据']]

    return h('div', { style: S.wrap },
      h('div', { style: S.head },
        h('span', { style: S.title }, '支援编成'),
        h('span', { style: S.dim }, '母港 ' + nShips + ' 舰 / ' + nEquips + ' 装备 · HQ ' + (this.props.hq || '?')),
        h('span', { style: S.dim }, '可用 ' + avail.ships + ' 舰 / ' + avail.items + ' 装备'),
      ),
      h('div', { style: S.tabs }, tabs.map(([k, label]) =>
        h('div', { key: k, style: k === st.tab ? S.tabOn : S.tab, onClick: () => this.setState({ tab: k, msg: '' }) }, label))),
      st.tab === 'fleet' ? this.renderFleetTab()
        : st.tab === 'rank' ? this.renderRankTab()
          : st.tab === 'gear' ? this.renderGearTab()
            : this.renderDataTab(),
      this.renderPicker(),
      h('div', { style: Object.assign({}, S.dim, { marginTop: 8, lineHeight: 1.7 }) },
        '数值取 Lv99 满值 · 命中按正常疲劳（闪会更高）· 支援发动率不计 · 敌方阵形未建模 · 未补给舰与陆航占用装备已排除',
),
    )
  }
}

export const windowMode = true

export const reactClass = connect((state) => ({
  hq: state.info.basic ? state.info.basic.api_level : 0,
  ships: state.info.ships,
  equips: state.info.equips,
  fleets: state.info.fleets,
  airbase: state.info.airbase,
  server: state.info.server,
  shipgraph: state.const.$shipgraph,
  equipsMaster: state.const.$equips,
}))(Panel)
