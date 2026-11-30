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
  require('./engine.js')
  return window.Engine || null
}
