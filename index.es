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

/* ── 配色：半透明中性色，深浅主题都能融入（poi 可能用深色主题） ── */
const A = (alpha) => 'rgba(128,128,128,' + alpha + ')'
const C = {
  line: A(0.28),        // 边框
  lineSoft: A(0.16),    // 表格分隔线
  surface: A(0.07),     // 工具条 / 卡片底
  surface2: A(0.12),    // 卡片头
  dim: A(0.65),
  ok: '#2f9e44',
  bad: '#e03131',
}

const S = {
  wrap: { padding: '10px 12px 18px', fontSize: 12.5, height: '100%', overflowY: 'auto', boxSizing: 'border-box' },
  head: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 8 },
  title: { fontSize: 14, fontWeight: 600 },
  dim: { opacity: 0.65, fontSize: 11.5 },
  bar: {
    display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
    padding: '7px 10px', background: C.surface, border: '1px solid ' + C.line,
    borderRadius: 4, marginBottom: 8,
  },
  group: { display: 'flex', alignItems: 'center', gap: 8 },
  sep: { width: 1, height: 16, background: C.line },
  field: { display: 'flex', flexDirection: 'column', gap: 3, minWidth: 70 },
  lab: { fontSize: 11, opacity: 0.65, lineHeight: '15px' },
  chk: {
    display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12,
    lineHeight: '18px', height: 18, cursor: 'pointer', margin: 0, whiteSpace: 'nowrap',
  },
  cb: { margin: 0, padding: 0, width: 14, height: 14, flexShrink: 0, position: 'relative', top: 0, verticalAlign: 'middle' },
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
  gear: { display: 'inline-block', padding: '0 5px', margin: '1px 3px 1px 0', border: '1px solid ' + C.line, borderRadius: 3, fontSize: 11, whiteSpace: 'nowrap', background: C.surface },
  err: { color: C.bad, fontSize: 12 },
  msg: { fontSize: 11.5, opacity: 0.7, margin: '6px 0 4px', minHeight: 16 },
}

function ls (k, d) {
  try { const v = window.localStorage.getItem(k); return v ? JSON.parse(v) : d } catch (e) { return d }
}
function save (k, v) { try { window.localStorage.setItem(k, JSON.stringify(v)) } catch (e) {} }

const ENEMY_LIST = ENGINE ? ENGINE.enemyList.filter((e) => e[2] !== 13 && e[1].indexOf('小鬼') < 0 && e[3] + 0.7 * e[4] <= 183) : []
const GOAL_NAME = { kill: '击沉', heavy: '大破', medium: '中破' }

class Panel extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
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
      enemyNight: '',
      enemyBoss: '',
      busy: false,
      msg: '',
      result: null,
    }
  }

  componentDidMount () {
    if (!ENGINE) { this.setState({ msg: '引擎加载失败：' + LOAD_ERR }); return }
    const saved = ls('kc_sup_last', null)
    if (saved && saved.result && saved.at) {
      this.setState({
        result: saved.result,
        msg: '上次结果 · ' + new Date(saved.at).toLocaleTimeString(),
      })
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

  set (k, v, storeKey) {
    this.setState({ [k]: v })
    if (storeKey) save(storeKey, v)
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

  availCount () {
    try {
      const { fleet, items } = this.buildInput()
      return { ships: fleet.length, items: items.length }
    } catch (e) {
      return { ships: 0, items: 0 }
    }
  }

  run = () => {
    if (!ENGINE) return
    const st = this.state
    this.setState({ busy: true, msg: '计算中…（单队约 6 秒，会短暂卡住界面）' })
    setTimeout(() => {
      try {
        const { fleet, items } = this.buildInput()
        if (!fleet.length || !items.length) {
          this.setState({ busy: false, msg: 'poi 里还没有舰娘/装备数据（先打开游戏）' })
          return
        }
        const base = {
          eng: parseFloat(st.eng) || 1,
          form: parseFloat(st.form) || 1,
          targetAtk: parseInt(st.targetAtk, 10) || 171,
          metric: st.metric,
          goal: st.goal,
          size: 6,
          minLv: parseInt(st.minLv, 10) || 1,
          minSpeed: 0,
          fleet,
          exShip: {},
          exGear: {},
          timeBudgetMs: 6000,
        }
        const enemyOf = (id) => (id ? ENGINE.enemyById(+id) : null)

        if (st.dual) {
          const res = ENGINE.buildDual({
            prio: st.prio,
            invList: items,
            night: Object.assign({}, base, { enemy: enemyOf(st.enemyNight), invList: items, shinyOnly: st.shinyNight }),
            boss: Object.assign({}, base, { enemy: enemyOf(st.enemyBoss), invList: items, shinyOnly: st.shinyBoss }),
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
            enemy: enemyOf(st.enemyBoss),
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
      } catch (e) {
        this.setState({ busy: false, msg: '计算失败：' + e.message })
      }
    }, 30)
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

  copyText (text, label) {
    try {
      const el = document.createElement('textarea')
      el.value = text
      document.body.appendChild(el)
      el.select()
      document.execCommand('copy')
      document.body.removeChild(el)
      this.setState({ msg: label + ' 已复制（' + text.length + ' 字符）' })
    } catch (e) {
      this.setState({ msg: '复制失败：' + e.message })
    }
  }

  exportPredeck = (target) => {
    const json = this.buildPredeck()
    if (!json) return
    const q = encodeURIComponent(json)
    const url = target === 'jervis'
      ? 'https://jervis.vercel.app/zh-CN/?predeck=' + q
      : 'https://noro6.github.io/kc-web/?predeck=' + q
    this.copyText(url, target === 'jervis' ? 'jervis 链接' : 'noro6 链接')
  }

  /* ── 渲染 ── */
  renderSelect (label, value, options, onChange, width) {
    return h('div', { style: Object.assign({}, S.field, width ? { minWidth: width } : {}) },
      h('span', { style: S.lab }, label),
      h(HTMLSelect, {
        value,
        onChange: (e) => onChange(e.target.value),
        fill: true,
        minimal: true,
        style: { fontSize: 12 },
      }, options.map((o) => h('option', { key: o[0], value: o[0] }, o[1]))),
    )
  }

  renderNum (label, value, onChange, width) {
    return h('div', { style: Object.assign({}, S.field, { minWidth: width || 64 }) },
      h('span', { style: S.lab }, label),
      h('input', {
        type: 'number', value, onChange: (e) => onChange(e.target.value),
        style: { width: '100%', boxSizing: 'border-box', padding: '3px 5px', fontSize: 12, border: '1px solid ' + C.line, borderRadius: 3, color: 'inherit', background: C.surface },
      }),
    )
  }

  renderEnemy (label, value, onChange) {
    return this.renderSelect(label, value,
      [['', '（不选，按攻击力）']].concat(ENEMY_LIST.map((e) => [String(e[0]), e[1] + ' · HP' + e[3] + ' 甲' + e[4]])),
      onChange, 200)
  }

  renderFleet (title, res, tag) {
    if (!res || !res.rows) return null
    const v = res.verdict
    const killSum = res.rows.reduce((a, r) => a + (r.ev.kill || 0), 0)
    const survive = res.rows.reduce((a, r) => a * (1 - Math.min(1, Math.max(0, (r.ev.kill || 0) / 100))), 1)
    const ratio = res.total / Math.max(1, res.cost)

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
        h('span', { style: S.stat }, '击沉率 ', h('b', { style: S.statNum }, ((1 - survive) * 100).toFixed(1) + '%')),
        h('span', { style: S.stat }, '资源 ', h('b', { style: S.statNum }, res.fuel + ' / ' + res.ammo)),
        h('span', { style: S.stat }, '费效比 ', h('b', { style: S.statNum }, ratio.toFixed(3))),
      ),
      h('table', { style: S.tbl },
        h('colgroup', null,
          h('col', { style: { width: 128 } }),
          h('col', { style: { width: 46 } }),
          h('col', { style: { width: 46 } }),
          h('col', { style: { width: 46 } }),
          h('col', { style: { width: 56 } }),
          h('col', { style: { width: 56 } }),
          h('col', { style: { width: 56 } }),
        ),
        h('thead', null, h('tr', null,
          ['舰娘', '攻击', '命中', '暴击', '击沉', '大破', '中破', '配装'].map((t, i) =>
            h('th', { key: t, style: Object.assign({}, S.th, i === 0 || i === 7 ? S.thL : {}) }, t)),
        )),
        h('tbody', null, res.rows.map((r, i) => h('tr', { key: i },
          h('td', { style: Object.assign({}, S.td, S.tdL) },
            h('span', { style: { fontWeight: 500 } }, r.ship[1]),
            h('span', { style: S.dim }, ' Lv' + ((r.inst && r.inst.lv) || 99))),
          h('td', { style: S.td }, r.plan.attack),
          h('td', { style: S.td }, r.ev.hitRate.toFixed(0) + '%'),
          h('td', { style: S.td }, r.ev.critRate + '%'),
          h('td', { style: Object.assign({}, S.td, { color: r.ev.kill >= 50 ? C.ok : C.text, fontWeight: r.ev.kill >= 50 ? 600 : 400 }) }, r.ev.kill ? r.ev.kill.toFixed(1) + '%' : '—'),
          h('td', { style: S.td }, r.ev.heavy ? r.ev.heavy.toFixed(1) + '%' : '—'),
          h('td', { style: S.td }, r.ev.medium ? r.ev.medium.toFixed(1) + '%' : '—'),
          h('td', { style: Object.assign({}, S.td, S.tdL, { whiteSpace: 'normal', padding: '2px 6px' }) },
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 0 } },
              (function () {
                let n = 0
                return r.plan.slots.filter((sl) => sl.id).map((sl, k) => {
                  const g = ENGINE.gearById(sl.id)
                  const isEx = sl.slot === '補強'
                  if (!isEx) n += 1
                  return h('div', { key: k, style: { display: 'flex', alignItems: 'baseline', gap: 6, lineHeight: '16px' } },
                    h('span', { style: { width: 16, textAlign: 'right', opacity: 0.5, fontSize: 10.5, flexShrink: 0 } }, isEx ? '补' : n),
                    h('span', { style: { flex: 1, minWidth: 0 } }, g ? g[1] : '#' + sl.id),
                    h('span', { style: { opacity: 0.65, fontSize: 10.5, whiteSpace: 'nowrap', flexShrink: 0 } }, sl.star ? '★' + sl.star : ''),
                  )
                })
              })(),
            )),
        ))),
      ),
    )
  }

  render () {
    const st = this.state
    const res = st.result
    const nShips = Object.keys(this.props.ships || {}).length
    const nEquips = Object.keys(this.props.equips || {}).length
    const avail = this.availCount()
    const hasTarget = this.hasTarget()

    return h('div', { style: S.wrap },
      /* 标题 */
      h('div', { style: S.head },
        h('span', { style: S.title }, '支援编成'),
        h('span', { style: S.dim }, '母港 ' + nShips + ' 舰 / ' + nEquips + ' 装备 · HQ ' + (this.props.hq || '?')),
        h('span', { style: S.dim }, '可用 ' + avail.ships + ' 舰 / ' + avail.items + ' 装备'),
      ),

      /* 第一行：舰队排除 + 选项 */
      h('div', { style: S.bar },
        h('span', { style: S.lab }, '排除舰队'),
        [1, 2, 3, 4].map((n) => h('label', { key: n, style: S.chk },
          h('input', { type: 'checkbox', style: S.cb, checked: st.excludeFleets.indexOf(n) >= 0, onChange: () => this.toggleList('excludeFleets', n) }),
          h('span', null, '第' + n),
        )),
        h('span', { style: S.sep }),
        st.dual
          ? h('span', { style: S.group },
              h('span', { style: S.lab }, '只用闪'),
              h('label', { style: S.chk },
                h('input', { type: 'checkbox', style: S.cb, checked: st.shinyNight, onChange: (e) => this.set('shinyNight', e.target.checked, 'kc_sup_shiny_night') }),
                h('span', null, '道中')),
              h('label', { style: S.chk },
                h('input', { type: 'checkbox', style: S.cb, checked: st.shinyBoss, onChange: (e) => this.set('shinyBoss', e.target.checked, 'kc_sup_shiny_boss') }),
                h('span', null, '决战')),
            )
          : h('label', { style: S.chk },
              h('input', { type: 'checkbox', style: S.cb, checked: st.shinyOnly, onChange: (e) => this.set('shinyOnly', e.target.checked, 'kc_sup_shiny') }),
              h('span', null, '只用闪'),
            ),
        h('label', { style: S.chk },
          h('input', { type: 'checkbox', style: S.cb, checked: st.dual, onChange: (e) => this.set('dual', e.target.checked, 'kc_sup_dual') }),
          h('span', null, '双支援'),
        ),
        st.dual
          ? h('span', { style: S.group },
              h('span', { style: S.lab }, '装备优先'),
              h('label', { style: S.chk },
                h('input', { type: 'radio', style: S.cb, checked: st.prio === 'boss', onChange: () => this.set('prio', 'boss', 'kc_sup_prio') }), h('span', null, '决战')),
              h('label', { style: S.chk },
                h('input', { type: 'radio', style: S.cb, checked: st.prio === 'night', onChange: () => this.set('prio', 'night', 'kc_sup_prio') }), h('span', null, '道中')),
            )
          : null,
      ),

      /* 第二行：参数 */
      h('div', { style: S.bar },
        this.renderSelect('航向', st.eng, [['1.2', 'T字有利'], ['1', '同航'], ['0.8', '反航'], ['0.6', 'T字不利']], (v) => this.set('eng', v), 84),
        this.renderSelect('阵形', st.form, [['1', '单纵/联合'], ['0.8', '复纵'], ['0.7', '轮形'], ['0.6', '梯形'], ['0.5', '警戒']], (v) => this.set('form', v), 88),
        this.renderSelect('战术目标', st.goal, [['kill', '击沉'], ['heavy', '大破'], ['medium', '中破']], (v) => this.set('goal', v, 'kc_sup_goal'), 84),
        this.renderSelect('优化', st.metric,
          [['ratio', hasTarget ? '费效比' : '费效比（按攻击力）'], ['kill', hasTarget ? '收益最大' : '攻击力最大']],
          (v) => this.set('metric', v, 'kc_sup_metric'), 130),
        this.renderSelect('编成', st.template,
          Object.keys(ENGINE ? ENGINE.templates : { free: { name: '自由' } }).map((k) => [k, ENGINE ? ENGINE.templates[k].name : k]),
          (v) => this.set('template', v, 'kc_sup_template'), 190),
        this.renderNum('最低等级', st.minLv, (v) => this.set('minLv', v), 64),
        this.renderNum('目标攻击力', st.targetAtk, (v) => this.set('targetAtk', v), 76),
      ),

      /* 第三行：目标 + 开始 */
      h('div', { style: Object.assign({}, S.bar, { alignItems: 'flex-end' }) },
        st.dual
          ? h('div', { style: { display: 'flex', gap: 12 } },
              this.renderEnemy('道中目标', st.enemyNight, (v) => this.set('enemyNight', v)),
              this.renderEnemy('决战目标', st.enemyBoss, (v) => this.set('enemyBoss', v)))
          : this.renderEnemy('目标', st.enemyBoss, (v) => this.set('enemyBoss', v)),
        h('span', { style: { flex: 1 } }),
        h(Button, {
          intent: 'primary',
          icon: 'cog',
          loading: st.busy,
          onClick: this.run,
          style: { minWidth: 104 },
        }, st.busy ? '计算中' : '开始编成'),
      ),

      /* 状态 */
      h('div', { style: S.msg }, st.msg),
      st.msg && st.msg.indexOf('引擎加载失败') >= 0 ? h('div', { style: S.err }, '数据和求解器没加载起来，插件不可用。') : null,

      /* 结果 */
      res ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, margin: '2px 0 6px' } },
        h('span', { style: S.lab }, '导出'),
        h(Button, { small: true, icon: 'duplicate', onClick: () => this.exportPredeck('noro6') }, 'noro6 链接'),
        h(Button, { small: true, icon: 'duplicate', onClick: () => this.exportPredeck('jervis') }, 'jervis 链接'),
        h(Button, { small: true, icon: 'code', onClick: () => this.copyText(this.buildPredeck(), 'predeck JSON') }, '原始 JSON'),
        h('span', { style: Object.assign({}, S.lab, { marginLeft: 8 }) },
          hasTarget
            ? '口径：按' + (GOAL_NAME[st.goal] || '击沉') + '概率，' + (st.metric === 'ratio' ? '收益÷资源' : '收益最大')
            : '口径：未选目标，收益按有效攻击力'),
      ) : null,

      res && res.dual
        ? h('div', null,
            this.renderFleet('道中支援', res.night, st.prio === 'night' ? '优先分配装备' : ''),
            this.renderFleet('决战支援', res.boss, st.prio === 'boss' ? '优先分配装备' : ''),
          )
        : res && res.single ? this.renderFleet('支援编成', res.single, '') : null,

      h('div', { style: Object.assign({}, S.dim, { marginTop: 8, lineHeight: 1.7 }) },
        '数值取 Lv99 满值 · 命中按正常疲劳（闪会更高）· 支援发动率不计 · 敌方阵形未建模 · 未补给舰与陆航占用装备已排除'),
    )
  }
}

export const windowMode = false

export const reactClass = connect((state) => ({
  hq: state.info.basic ? state.info.basic.api_level : 0,
  ships: state.info.ships,
  equips: state.info.equips,
  fleets: state.info.fleets,
  airbase: state.info.airbase,
}))(Panel)
