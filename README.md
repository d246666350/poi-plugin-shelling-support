# poi-plugin-shelling-support

炮击支援舰队自动编成 —— poi 插件（0.1.0）

> npm 上 `poi-plugin-kc-support` 已被别人占用（青流颜，做的是同一件事），所以本插件叫 **poi-plugin-shelling-support**。

## 它做什么

从 poi 读舰娘 / 装备 / 舰队 1~4，整理成网页版计算器要的格式，
一键把数据推给「炮击支援计算器」，那边直接开始编队。

- **排除舰队**：默认排除第 1 舰队的舰娘；这些舰娘身上的装备也会从可用库存里去掉
  （游戏里同一件装备不能同时装在两个舰队）
- **只用闪**：勾上后只考虑 cond ≥ 50 的舰娘
- 两个开关都记在 `localStorage`
- 数据变化（出击、换装、远征回来）会**自动同步**给页面，一般不用手点；
  「获取数据」只是手动重推一次，「刷新页面」是整页重载

## 安装位置

```
C:\Users\NINGMEI\AppData\Roaming\poi\plugins\
├── package.json                      ← dependencies 里登记了本插件
└── node_modules\poi-plugin-shelling-support\
    ├── app\                          ← 网页版打包进来的副本（12 个文件，约 0.6 MB）
    ├── package.json
    └── index.es
```

开发时改 `D:\deepseekworkzone\test\plugins\poi-plugin-shelling-support\`，
然后复制到上面的 `node_modules` 目录，重启 poi。

```powershell
$dest = "C:\Users\NINGMEI\AppData\Roaming\poi\plugins\node_modules\poi-plugin-shelling-support"
Remove-Item $dest -Recurse -Force
Copy-Item "D:\deepseekworkzone\test\plugins\poi-plugin-shelling-support" $dest -Recurse
```

## 卸载 / 回滚

1. 删掉 `node_modules\poi-plugin-shelling-support`
2. 从 `plugins\package.json` 的 dependencies 里删掉 `poi-plugin-shelling-support`
   （备份在 `plugins\package.json.bak`）

## 数据约定

插件把数据塞进 URL hash 交给网页版：

```
file:///D:/deepseekworkzone/test/projects/kancolle-support/index.html#import=<base64(JSON)>
```

```json
{
  "v": 1,
  "hq": 120,
  "ships": [{ "id": 961, "lv": 151, "luck": 61, "exslot": true, "cond": 85, "fleet": 1 }],
  "items": [{ "id": 75, "lv": 0 }],
  "opt": { "excludeFleets": [1], "shinyOnly": true }
}
```

网页版在 `index.html` 末尾的独立脚本里读这个 hash，
`KC.setFleet()` / `KC.setInventory()` 灌进去，再按 `fleet` 勾排除、按 `cond` 过滤。

## 已知限制

- 网页版路径写死在 `index.es` 的 `APP_PATH`（本机 D 盘），换机器要改
- 内嵌用 iframe + 本地静态服务（127.0.0.1:8791 起）
- 外置浏览器那套已经去掉（poi 拦 `shell.openExternal`）
- 同一艘舰的两份个体如果一份在排除舰队里，网页端按「舰娘 ID」排除，会连带另一份
