import React from 'react'
import { connect } from 'react-redux'

const h = React.createElement

const APP_FILE = 'index.html'

/** 插件自身目录（app/ 就在这里）；拿不到时退回本机开发路径 */
function pluginDir() {
  try { if (typeof __dirname === 'string' && __dirname) return __dirname } catch (e) {}
  try { return decodeURIComponent(new URL('.', import.meta.url).pathname).replace(/^\//, '') } catch (e) {}
  return 'D:/deepseekworkzone/test/projects/kancolle-support'
}
const APP_DIR = pluginDir() + '/app'
const PORTS = [8791, 8792, 8793, 8794, 8795]

const S = {
  wrap: { padding: '10px 14px', display: 'flex', flexDirection: 'column', height: '100%', boxSizing: 'border-box' },
  bar: { display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', margin: '4px 0 8px', flexShrink: 0 },
  label: { display: 'flex', alignItems: 'center', gap: 5, fontSize: 12.5, color: '#cbd5e0', lineHeight: '18px', margin: 0 },
  cb: { margin: 0, padding: 0, width: 13, height: 13, position: 'relative', top: 0, flexShrink: 0 },
  btn: {
    padding: '5px 12px', borderRadius: 6, border: '1px solid #4a5568',
    background: '#2d3748', color: '#e2e8f0', cursor: 'pointer', fontSize: 12.5,
  },
  dim: { color: '#a0aec0', fontSize: 12 },
  frame: { flex: 1, width: '100%', border: '1px solid #2d3748', borderRadius: 6, background: '#0f1419' },
  ok: { color: '#68d391', fontSize: 12 },
}

function loadJSON(key, fallback) {
  try {
    const v = window.localStorage.getItem(key)
    return v ? JSON.parse(v) : fallback
  } catch (e) {
    return fallback
  }
}
function saveJSON(key, val) {
  try { window.localStorage.setItem(key, JSON.stringify(val)) } catch (e) {}
}

class SupportView extends React.Component {
  constructor(props) {
    super(props)
    this.state = {
      excludeFleets: loadJSON('kc_poi_exclude_fleets', [1]),
      shinyOnly: loadJSON('kc_poi_shiny_only', false),
      url: '',
      msg: '正在启动本地服务…',
    }
    this.iframe = null
    this.server = null
    this.port = 0
  }

  componentDidMount() {
    this.startServer()
    this.onMessage = (ev) => {
      const d = ev.data
      if (!d || d.type !== 'kc-ready') return
      this.push()
    }
    window.addEventListener('message', this.onMessage)
  }

  componentDidUpdate(prevProps) {
    // poi 数据一变（出击、换装、远征回来…）就自动同步给页面
    if (this.sig(prevProps) !== this.sig(this.props)) this.push()
  }

  componentWillUnmount() {
    window.removeEventListener('message', this.onMessage)
  }

  /** 数据指纹：舰娘/装备数量 + 舰队编成 */
  sig(props) {
    const nShips = Object.keys(props.ships || {}).length
    const nEquips = Object.keys(props.equips || {}).length
    const fleets = (props.fleets || []).map((f) => (f.api_ship || []).join('.')).join('|')
    return nShips + '/' + nEquips + '/' + fleets
  }

  /** 起一个只读静态服务，把网页版喂给 iframe */
  startServer() {
    if (this.server) return
    let http, fs, path
    try {
      http = require('http')
      fs = require('fs')
      path = require('path')
    } catch (e) {
      this.setState({ msg: '当前环境拿不到 Node（' + e.message + '），请用「外置浏览器打开」' })
      return
    }
    const MIME = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.txt': 'text/plain; charset=utf-8',
    }
    const root = path.resolve(APP_DIR)
    const server = http.createServer((req, res) => {
      let urlPath = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0])
      if (urlPath === '/' || urlPath === '') urlPath = '/' + APP_FILE
      const file = path.resolve(path.join(root, urlPath))
      if (file.indexOf(root) !== 0) { res.writeHead(403); res.end('forbidden'); return }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end('not found'); return }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' })
        res.end(data)
      })
    })
    const tryPort = (idx) => {
      if (idx >= PORTS.length) { this.setState({ msg: '端口被占满了，请用「外置浏览器打开」' }); return }
      const p = PORTS[idx]
      server.once('error', () => tryPort(idx + 1))
      server.listen(p, '127.0.0.1', () => {
        this.server = server
        this.port = p
        this.setState({
          url: 'http://127.0.0.1:' + p + '/' + APP_FILE,
          msg: '本地服务已启动：' + p,
        })
      })
    }
    tryPort(0)
  }

  /** 把 poi 数据整理成网页版要的格式 */
  buildPayload() {
    const props = this.props
    const ships = props.ships || {}
    const equips = props.equips || {}
    const fleets = props.fleets || []
    const exclude = this.state.excludeFleets

    const fleetOf = {}
    fleets.forEach((f, i) => {
      (f.api_ship || []).forEach((sid) => { if (sid > 0) fleetOf[sid] = i + 1 })
    })

    const busyShips = {}
    Object.keys(fleetOf).forEach((sid) => {
      if (exclude.indexOf(fleetOf[sid]) >= 0) busyShips[sid] = true
    })
    const busyItems = {}
    Object.keys(busyShips).forEach((sid) => {
      const s = ships[sid]
      if (!s) return
      ;(s.api_slot || []).forEach((iid) => { if (iid > 0) busyItems[iid] = true })
      if (s.api_slot_ex > 0) busyItems[s.api_slot_ex] = true
    })

    const outShips = Object.keys(ships).map((key) => {
      const s = ships[key]
      if (!s) return null
      return {
        id: s.api_ship_id,
        lv: s.api_lv,
        luck: s.api_lucky ? s.api_lucky[0] : undefined,
        exslot: (s.api_slot_ex || 0) > 0,
        cond: s.api_cond,
        fleet: fleetOf[key] || 0,
      }
    }).filter(Boolean)

    const outItems = Object.keys(equips).map((key) => {
      if (busyItems[key]) return null
      const e = equips[key]
      if (!e) return null
      return { id: e.api_slotitem_id, lv: e.api_level || 0 }
    }).filter(Boolean)

    return {
      v: 1,
      hq: props.hq,
      ships: outShips,
      items: outItems,
      opt: { excludeFleets: exclude, shinyOnly: this.state.shinyOnly },
    }
  }

  push = () => {
    const frame = this.iframe
    if (!frame || !frame.contentWindow) return
    const payload = this.buildPayload()
    frame.contentWindow.postMessage({ type: 'kc-import', payload }, '*')
    this.setState({ msg: '已推送：' + payload.ships.length + ' 艘舰娘 / ' + payload.items.length + ' 件可用装备' })
  }

  reloadFrame = () => {
    if (!this.state.url) return
    this.setState({ url: this.state.url.split('?')[0] + '?t=' + Date.now() })
  }

  toggleFleet = (n) => {
    const cur = this.state.excludeFleets.slice()
    const i = cur.indexOf(n)
    if (i >= 0) cur.splice(i, 1)
    else cur.push(n)
    cur.sort()
    this.setState({ excludeFleets: cur })
    saveJSON('kc_poi_exclude_fleets', cur)
    setTimeout(this.push, 50)
  }

  toggleShiny = () => {
    const v = !this.state.shinyOnly
    this.setState({ shinyOnly: v })
    saveJSON('kc_poi_shiny_only', v)
    setTimeout(this.push, 50)
  }

  render() {
    const props = this.props
    const nShips = Object.keys(props.ships || {}).length
    const nEquips = Object.keys(props.equips || {}).length

    return h('div', { style: S.wrap },
      h('div', { style: S.bar },
        h('span', { style: { fontSize: 13.5, fontWeight: 600 } }, '支援编成'),
        h('span', { style: S.dim }, '母港 ' + nShips + ' 艘 / ' + nEquips + ' 件 / HQ ' + (props.hq || '?')),
        h('span', { style: { width: 8 } }),

        h('span', { style: S.dim }, '排除：'),
        [1, 2, 3, 4].map((n) => h('label', { key: 'f' + n, style: S.label },
          h('input', {
            type: 'checkbox',
            style: S.cb,
            checked: this.state.excludeFleets.indexOf(n) >= 0,
            onChange: () => this.toggleFleet(n),
          }),
          '第' + n,
        )),

        h('label', { style: S.label },
          h('input', { type: 'checkbox', style: S.cb, checked: this.state.shinyOnly, onChange: this.toggleShiny }),
          '只用闪',
        ),

        h('span', { style: { flex: 1 } }),
        h('button', { style: S.btn, onClick: this.push }, '获取数据'),
        h('button', { style: S.btn, onClick: this.reloadFrame }, '刷新页面'),
      ),
      h('div', { style: S.ok }, this.state.msg),
      this.state.url
        ? h('iframe', {
            ref: (el) => { this.iframe = el },
            src: this.state.url,
            style: S.frame,
            title: 'support',
          })
        : h('div', { style: S.dim }, '本地服务启动中…'),
    )
  }
}

export const windowMode = false

export const reactClass = connect((state) => ({
  hq: state.info.basic ? state.info.basic.api_level : 0,
  ships: state.info.ships,
  equips: state.info.equips,
  fleets: state.info.fleets,
}))(SupportView)
