import React from 'react'
import { connect } from 'react-redux'

const h = React.createElement

/* ── 数据 + 引擎（原生，不起服务、不 iframe） ── */
let ENGINE = null
let LOAD_ERR = ''
try {
  ENGINE = require('./lib/load')()
} catch (e) {
  LOAD_ERR = e.message
}

const S = {
  wrap: { padding: '8px 12px', fontSize: 12.5, height: '100%', overflow: 'auto', boxSizing: 'border-box' },
  row: { display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap', margin: '6px 0' },
  field: { display: 'flex', flexDirection: 'column', gap: 3, margin: 0 },
  lab: { fontSize: 11.5, color: '#a0aec0' },
  sel: { background: '#1a202c', color: '#e2e8f0', border: '1px solid #2d3748', borderRadius: 4, padding: '3px 6px', fontSize: 12 },
  inp: { background: '#1a202c', color: '#e2e8f0', border: '1px solid #2d3748', borderRadius: 4, padding: '3px 6px', fontSize: 12, width: 70 },
  chk: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#cbd5e0', lineHeight: '16px', margin: 0 },
  cb: { margin: 0, width: 13, height: 13 },
  btn: { padding: '5px 14px', borderRadius: 5, border: '1px solid #4a5568', background: '#2d3748', color: '#e2e8f0', cursor: 'pointer', fontSize: 12.5 },
  btnPri: { padding: '5px 14px', borderRadius: 5, border: '1px solid #2b6cb0', background: '#2c5282', color: '#fff', cursor: 'pointer', fontSize: 12.5 },
  dim: { color: '#a0aec0', fontSize: 11.5 },
  ok: { color: '#68d391' },
  bad: { color: '#fc8181' },
  tbl: { borderCollapse: 'collapse', width: '100%', marginTop: 6, fontSize: 11.5 },
  th: { textAlign: 'left', padding: '4px 6px', borderBottom: '1px solid #2d3748', color: '#a0aec0', fontWeight: 500, whiteSpace: 'nowrap' },
  td: { padding: '3px 6px', borderBottom: '1px solid #1f2733', verticalAlign: 'top' },
  h3: { margin: '12px 0 4px', fontSize: 13.5 },
}

function ls (k, d) {
  try { const v = window.localStorage.getItem(k); return v ? JSON.parse(v) : d } catch (e) { return d }
}
function save (k, v) { try { window.localStorage.setItem(k, JSON.stringify(v)) } catch (e) {} }

const ENEMY_LIST = ENGINE ? ENGINE.enemyList.filter((e) => e[2] !== 13 && e[1].indexOf('小鬼') < 0 && e[3] + 0.7 * e[4] <= 183) : []
const TYPE_NAME = { 2: '驱逐', 3: '轻巡', 4: '雷巡', 5: '重巡', 6: '重巡', 7: '轻母', 8: '战舰', 9: '战舰', 10: '浮游要塞', 11: '空母', 13: '潜水', 15: '补给', 16: '水上机母', 18: '装甲空母' }

class Panel extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      excludeFleets: ls('kc_sup_exclude', [1]),
      shinyOnly: ls('kc_sup_shiny', false),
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
    // 恢复上次结果（poi 切面板会卸载组件，不能每次都重算 6 秒）
    const saved = ls('kc_sup_last', null)
    if (saved && saved.result && saved.at) {
      this.setState({
        result: saved.result,
        msg: '上次结果（' + new Date(saved.at).toLocaleTimeString() + '），要最新就重新点开始编成',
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

    // 陆航（基地航空队）占用的装备实例
    const airbaseItems = {}
    ;(this.props.airbase || []).forEach((ab) => {
      (ab.api_plane_info || []).forEach((p) => {
        if (p && p.api_slotid > 0) airbaseItems[p.api_slotid] = true
      })
    })

    // 未补给（燃料或弹药为 0）的舰娘不能参与支援（kcwiki「未補給の艦娘は支援艦隊に参加できない」）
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

  run = () => {
    if (!ENGINE) return
    const st = this.state
    this.setState({ busy: true, msg: '计算中…（几秒）' })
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
          shinyOnly: st.shinyOnly,
        }
        const enemyOf = (id) => (id ? ENGINE.enemyById(+id) : null)

        if (st.dual) {
          const params = {
            prio: st.prio,
            invList: items,
            night: Object.assign({}, base, { enemy: enemyOf(st.enemyNight), invList: items }),
            boss: Object.assign({}, base, { enemy: enemyOf(st.enemyBoss), invList: items }),
          }
          const res = ENGINE.buildDual(params)
          if (res.error) this.setState({ busy: false, msg: res.error })
          else {
            const result = { dual: true, night: res.night, boss: res.boss }
            save('kc_sup_last', { at: Date.now(), result })
            this.setState({ busy: false, msg: '完成', result })
          }
        } else {
          const res = ENGINE.buildFleet(Object.assign({}, base, {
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

  renderTable (res) {
    if (!res || !res.rows) return null
    const rows = res.rows
    const v = res.verdict
    const killSum = rows.reduce((a, r) => a + (r.ev.kill || 0), 0)
    const survive = rows.reduce((a, r) => a * (1 - Math.min(1, Math.max(0, (r.ev.kill || 0) / 100))), 1)

    return h('div', null,
      h('div', { style: { fontSize: 12, margin: '4px 0' } },
        v && v.ok ? h('span', { style: S.ok }, '✓ 炮击支援成立') : h('span', { style: S.bad }, '✗ ' + (v ? v.why.join('；') : '')),
        h('span', { style: S.dim }, '　' + (v ? ENGINE.compText(v.c) : '')),
        h('span', { style: S.dim }, '　期望击沉 ' + (killSum / 100).toFixed(2) + '　目标击沉率 ' + ((1 - survive) * 100).toFixed(1) + '%'),
        h('span', { style: S.dim }, '　资源 ' + res.fuel + ' / ' + res.ammo + '　费效比 ' + (res.total / Math.max(1, res.cost)).toFixed(4)),
      ),
      h('div', { style: { overflowX: 'auto' } },
      h('table', { style: S.tbl },
        h('thead', null, h('tr', null,
          ['舰', '攻击', '命中', '暴击', '击沉', '大破', '中破', '燃料', '弹药', '配装'].map((t) => h('th', { key: t, style: S.th }, t)),
        )),
        h('tbody', null, rows.map((r, i) => h('tr', { key: i },
          h('td', { style: S.td }, r.ship[1] + ' Lv' + ((r.inst && r.inst.lv) || 99)),
          h('td', { style: S.td }, r.plan.attack),
          h('td', { style: S.td }, r.ev.hitRate.toFixed(1) + '%'),
          h('td', { style: S.td }, r.ev.critRate + '%'),
          h('td', { style: S.td }, r.ev.kill ? r.ev.kill.toFixed(1) + '%' : '—'),
          h('td', { style: S.td }, r.ev.heavy ? r.ev.heavy.toFixed(1) + '%' : '—'),
          h('td', { style: S.td }, r.ev.medium ? r.ev.medium.toFixed(1) + '%' : '—'),
          h('td', { style: S.td }, r.fuel),
          h('td', { style: S.td }, r.ammo),
          h('td', { style: S.td }, r.plan.slots.filter((sl) => sl.id).map((sl) => {
            const g = ENGINE.gearById(sl.id)
            return (sl.slot === '補強' ? '[补]' : '') + (g ? g[1] : '#' + sl.id) + (sl.star ? '★' + sl.star : '')
          }).join(' / ')),
        ))),
      )),
    )
  }

  hasTarget () {
    const st = this.state
    return st.dual ? !!(st.enemyNight || st.enemyBoss) : !!st.enemyBoss
  }

  /** 导出成 noro6 / jervis 认的 predeck JSON（fleet-export 插件同款格式） */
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
      this.setState({ msg: label + ' 已复制（' + text.length + ' 字符），粘贴到浏览器地址栏' })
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

  /** 当前排除设置下的可用数量 */
  availText () {
    try {
      const { fleet, items } = this.buildInput()
      return '　可用 ' + fleet.length + ' 舰 / ' + items.length + ' 件装备'
    } catch (e) { return '' }
  }

  renderEnemySelect (value, onChange, label) {
    return h('div', { style: S.field },
      h('label', { style: S.lab }, label),
      h('select', { style: Object.assign({ maxWidth: 220 }, S.sel), value, onChange: (e) => onChange(e.target.value) },
        h('option', { value: '' }, '（不选，按攻击力）'),
        ENEMY_LIST.map((e) => h('option', { key: e[0], value: String(e[0]) }, e[1] + '（HP' + e[3] + ' 甲' + e[4] + '）')),
      ),
    )
  }

  render () {
    const st = this.state
    const res = st.result
    const nShips = Object.keys(this.props.ships || {}).length
    const nEquips = Object.keys(this.props.equips || {}).length

    return h('div', { style: S.wrap },
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' } },
        h('span', { style: { fontSize: 14, fontWeight: 600 } }, '支援编成'),
        h('span', { style: S.dim }, '母港 ' + nShips + ' 舰 / ' + nEquips + ' 装备 · HQ ' + (this.props.hq || '?') + this.availText()),
        h('span', { style: { flex: 1 } }),
        h('label', { style: S.chk },
          h('input', { type: 'checkbox', style: S.cb, checked: st.dual, onChange: (e) => this.set('dual', e.target.checked, 'kc_sup_dual') }),
          '双支援',
        ),
      ),

      h('div', { style: S.row },
        h('span', { style: S.dim }, '排除：'),
        [1, 2, 3, 4].map((n) => h('label', { key: n, style: S.chk },
          h('input', { type: 'checkbox', style: S.cb, checked: st.excludeFleets.indexOf(n) >= 0, onChange: () => this.toggleList('excludeFleets', n) }),
          '第' + n,
        )),
        h('label', { style: S.chk },
          h('input', { type: 'checkbox', style: S.cb, checked: st.shinyOnly, onChange: (e) => this.set('shinyOnly', e.target.checked, 'kc_sup_shiny') }),
          '只用闪',
        ),
        st.dual
          ? h('span', { style: { display: 'flex', gap: 10, alignItems: 'center' } },
              h('span', { style: S.dim }, '装备优先：'),
              h('label', { style: S.chk },
                h('input', { type: 'radio', style: S.cb, checked: st.prio === 'boss', onChange: () => this.set('prio', 'boss', 'kc_sup_prio') }), '决战'),
              h('label', { style: S.chk },
                h('input', { type: 'radio', style: S.cb, checked: st.prio === 'night', onChange: () => this.set('prio', 'night', 'kc_sup_prio') }), '道中'),
            )
          : null,
      ),

      h('div', { style: S.row },
        h('div', { style: S.field }, h('label', { style: S.lab }, '航向'),
          h('select', { style: S.sel, value: st.eng, onChange: (e) => this.set('eng', e.target.value) },
            h('option', { value: '1.2' }, 'T字有利'), h('option', { value: '1' }, '同航'),
            h('option', { value: '0.8' }, '反航'), h('option', { value: '0.6' }, 'T字不利'))),
        h('div', { style: S.field }, h('label', { style: S.lab }, '阵形'),
          h('select', { style: S.sel, value: st.form, onChange: (e) => this.set('form', e.target.value) },
            h('option', { value: '1' }, '单纵/联合'), h('option', { value: '0.8' }, '复纵'),
            h('option', { value: '0.7' }, '轮形'), h('option', { value: '0.6' }, '梯形'), h('option', { value: '0.5' }, '警戒'))),
        h('div', { style: S.field }, h('label', { style: S.lab }, '战术目标'),
          h('select', { style: S.sel, value: st.goal, onChange: (e) => this.set('goal', e.target.value, 'kc_sup_goal') },
            h('option', { value: 'kill' }, '击沉'), h('option', { value: 'heavy' }, '大破'), h('option', { value: 'medium' }, '中破'))),
        h('div', { style: S.field }, h('label', { style: S.lab }, '优化'),
          h('select', { style: S.sel, value: st.metric, onChange: (e) => this.set('metric', e.target.value, 'kc_sup_metric') },
            h('option', { value: 'ratio' }, this.hasTarget() ? '费效比（收益/资源）' : '费效比（按攻击力）'),
            h('option', { value: 'kill' }, this.hasTarget() ? '收益最大' : '攻击力最大'))),
        h('div', { style: S.field }, h('label', { style: S.lab }, '编成'),
          h('select', { style: S.sel, value: st.template, onChange: (e) => this.set('template', e.target.value, 'kc_sup_template') },
            Object.keys(ENGINE ? ENGINE.templates : { free: {} }).map((k) => h('option', { key: k, value: k }, ENGINE ? ENGINE.templates[k].name : k)))),
        h('div', { style: S.field }, h('label', { style: S.lab }, '最低等级'),
          h('input', { type: 'number', style: S.inp, value: st.minLv, onChange: (e) => this.set('minLv', e.target.value) })),
        h('div', { style: S.field }, h('label', { style: S.lab }, '目标攻击力'),
          h('input', { type: 'number', style: S.inp, value: st.targetAtk, onChange: (e) => this.set('targetAtk', e.target.value) })),
      ),

      h('div', { style: S.row },
        st.dual
          ? h('div', { style: { display: 'flex', gap: 14 } },
              this.renderEnemySelect(st.enemyNight, (v) => this.set('enemyNight', v), '道中目标'),
              this.renderEnemySelect(st.enemyBoss, (v) => this.set('enemyBoss', v), '决战目标'))
          : this.renderEnemySelect(st.enemyBoss, (v) => this.set('enemyBoss', v), '目标'),
        h('span', { style: { flex: 1 } }),
        h('button', { style: st.busy ? Object.assign({}, S.btnPri, { opacity: 0.5 }) : S.btnPri, disabled: st.busy, onClick: this.run }, st.busy ? '计算中…' : '开始编成'),
      ),

      h('div', { style: Object.assign({}, S.dim, { margin: '4px 0' }) }, st.msg),
      st.result ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', margin: '4px 0' } },
        h('span', { style: { fontSize: 11.5, color: '#a0aec0' } }, '导出：'),
        h('button', { style: S.btn, onClick: () => this.exportPredeck('noro6') }, 'noro6 链接'),
        h('button', { style: S.btn, onClick: () => this.exportPredeck('jervis') }, 'jervis 链接'),
        h('button', { style: S.btn, onClick: () => this.copyText(this.buildPredeck(), 'predeck JSON') }, '原始 JSON'),
      ) : null,
      st.result ? h('div', { style: { fontSize: 11.5, color: '#a0aec0' } },
        this.hasTarget()
          ? '口径：按目标算' + ({ kill: '击沉', heavy: '大破', medium: '中破' }[st.goal] || '击沉') + '概率，' + (st.metric === 'ratio' ? '优化 收益÷资源' : '优化 收益最大')
          : '口径：未选目标 → 收益按「有效攻击力」算，' + (st.metric === 'ratio' ? '优化 攻击力÷资源' : '优化 攻击力最大'),
      ) : null,
      st.msg && st.msg.indexOf('✓') >= 0 ? null : null,

      res && res.dual
        ? h('div', null,
            h('h3', { style: S.h3 }, '道中支援' + (st.prio === 'night' ? '（优先分配装备）' : '')),
            this.renderTable(res.night),
            h('h3', { style: S.h3 }, '决战支援' + (st.prio === 'boss' ? '（优先分配装备）' : '')),
            this.renderTable(res.boss),
          )
        : res && res.single ? this.renderTable(res.single) : null,

      h('div', { style: Object.assign({}, S.dim, { marginTop: 10, lineHeight: 1.8 }) },
        '数值取 Lv99 满值；命中按正常疲劳（闪会更高）；支援发动率不计；敌方阵形未建模（回避按 ×1.0、无警戒阵 debuff）。',
      ),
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
