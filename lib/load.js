/* 把内置数据 + 求解器 + 引擎装进 window（poi 渲染进程与 node 测试共用） */
module.exports = function loadEngine () {
  if (typeof window === 'undefined') return null
  if (window.Engine) return window.Engine
  require('./data.js')
  require('./data-ships.js')
  require('./data-gear.js')
  require('./data-improve.js')
  require('./data-enemy.js')
  require('./data-bonus.js')
  require('./data-meta.js')
  require('./data-equip.js')
  require('./equip.js')
  require('./solver.js')
  // 可选的覆盖数据包（插件内「数据 → 更新」下载的），存在就覆盖内置数据
  try { require('./data-override.js') } catch (e) { /* 没有就算了 */ }
  require('./engine.js')
  return window.Engine || null
}
