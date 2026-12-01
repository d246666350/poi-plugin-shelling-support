/* 把 lib 里的数据文件打成单个 bundle + manifest，供插件内的「数据 → 更新」下载
 *
 * 用法： node scripts/gen-bundle.cjs
 * 产物： data/data-bundle.js   （覆盖用，插件启动时会加载它）
 *       data/manifest.json    （版本、条数、生成时间）
 */
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')
const libDir = path.join(root, 'lib')
const outDir = path.join(root, 'data')

const FILES = [
  'data.js',
  'data-ships.js',
  'data-gear.js',
  'data-improve.js',
  'data-enemy.js',
  'data-bonus.js',
  'data-meta.js',
  'data-equip.js',
]

const parts = []
FILES.forEach((f) => {
  const p = path.join(libDir, f)
  if (!fs.existsSync(p)) {
    console.warn('跳过（不存在）', f)
    return
  }
  parts.push('/* ---- ' + f + ' ---- */')
  parts.push(fs.readFileSync(p, 'utf8'))
})

fs.mkdirSync(outDir, { recursive: true })
const bundle = '/* poi-plugin-shelling-support 数据包（自动生成，勿手改） */\n' + parts.join('\n')
fs.writeFileSync(path.join(outDir, 'data-bundle.js'), bundle, 'utf8')

/* 读一遍数据，统计条数（在独立 context 里跑） */
const vm = require('vm')
const sandbox = { window: {} }
sandbox.window.window = sandbox.window
sandbox.window.KC = {}
vm.createContext(sandbox)
try {
  vm.runInContext(bundle, sandbox, { filename: 'data-bundle.js' })
} catch (e) {
  console.error('bundle 执行失败：', e.message)
}

const w = sandbox.window
const counts = {
  ships: (w.KC_SHIPS || []).length,
  gear: (w.KC_GEAR || []).length,
  bonus: (w.KC_BONUS || []).length,
  enemy: (w.KC_ENEMY || []).length,
  equip: (w.KC_EQUIP && w.KC_EQUIP.stypeEquip) ? Object.keys(w.KC_EQUIP.stypeEquip).length + ' 舰种' : 0,
  improve: (w.KC_IMPROVE || []).length,
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const now = new Date()
const pad = (n) => String(n).padStart(2, '0')
const dataVersion = now.getFullYear() + '.' + pad(now.getMonth() + 1) + '.' + pad(now.getDate())
const manifest = {
  version: pkg.version,
  dataVersion,
  builtAt: now.toISOString(),
  counts,
}
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')

console.log('生成完成')
console.log('  条数：', JSON.stringify(counts))
console.log('  数据版本：' + dataVersion)
console.log('  bundle: ' + Math.round(fs.statSync(path.join(outDir, 'data-bundle.js')).size / 1024) + ' KB')
