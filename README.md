# poi-plugin-shelling-support

炮击支援舰队自动编成 —— poi 插件。

> npm 上 `poi-plugin-kc-support` 已被别人占用（青流颜，做的是同一件事），所以本插件叫 **poi-plugin-shelling-support**。

## 它做什么

从 poi 读舰娘 / 装备 / 舰队 1~4，按费效比（或纯收益）自动配出道中与决战两套炮击支援编成。

- **原生面板**：直接读 `info.ships` / `info.equips` / `info.fleets`，**不开端口、不起服务、不 iframe**，纯计算 + React 面板
- **双支援**：道中 / 决战两队，目标各自选，装备按「优先队 → 另一队」顺序分配，两队不共用任何一艘舰、任何一件装备
- **战术目标**：击沉 / 大破 / 中破（伤害档位按 0.75×耐久、0.5×耐久）
- **优化目标**：费效比（期望收益 ÷ 燃料弹药）或纯收益最大
- **编成模板**：3BB1CV2DD（wiki 标准）/ 4CA2DD / 2BB1CVL2DD / 3BB3DD / 自由
- **排除舰队**：勾选第 1~4 舰队，它们的舰娘与身上的装备整体不进候选池（默认第 1）
- **只用闪**：只考虑 cond ≥ 50 的舰娘
- **暴击**：暴击率 = ⌊√命中值⌋ + 1，暴击伤害 = 攻击力 × 1.5，击沉/大破/中破概率按暴击与普通命中加权

## 导出

算完可以导出成 **predeck** JSON（`poi-plugin-fleet-export` 同款格式），三种出口：

- **noro6 链接** → `https://noro6.github.io/kc-web/?predeck=...`
- **jervis 链接** → `https://jervis.vercel.app/zh-CN/?predeck=...`
- **原始 JSON** → 别的工具自己拼

道中支援写成 `f1`、决战支援写成 `f2`，每艘 `{id, lv, luck, items:{i1:{id,rf}, ix:{...}}}`。

## 安装

poi 里「设置 → 插件」输入 `poi-plugin-shelling-support` 回车，或手动放进
`<poi>/plugins/node_modules/poi-plugin-shelling-support/`。

## 计算依据

| 项目 | 公式 |
|---|---|
| 攻击力（水上舰） | `火力 + 4` |
| 攻击力（空母） | `⌊(火力 + 雷装 + ⌊爆装×1.3⌋ − 1) × 1.5⌋ + 55` |
| 阈值 | `x ≤ 170 → x`；`x > 170 → 170 + √(x−170)` |
| 命中项 | `⌊(64 + 2√Lv + 1.5√运 + Σ装备命中) × 阵形 × 疲劳⌋`（支援不吃改修/适重炮/蓝字命中） |
| 回避项 | `回避软上限(⌊阵形 × (敌回避 + √(2×敌运))⌋)` |
| 命中率 | `min(max(命中项 − 回避项, 10), 96) + 1 %` |
| 暴击率 | `⌊√命中值⌋ + 1 %`（命中率含暴击，CL1 率 = 命中率 − 暴击率） |
| 伤害 | `⌊攻击力 − (0.7×装甲 + 0.6×r)⌋`，r = 0..装甲-1 等概率 |
| 支援消耗 | 燃料 50% + 弹药 80%（各自向上取整） |

数据：内置 870 艘舰 / 742 件装备 / 1631 条蓝字规则 / 882 艘深海栖舰（kcwiki + api_start2 + sakura 蓝字库），
随插件打包在 `lib/`。

## 数据更新

数据（舰娘 / 装备 / 蓝字 / 深海栖舰）随插件内置，另有可选的自动更新：

- **自动**：`.github/workflows/update-data.yml` 每周一跑一次
  `tools/fetch_sources.py` → `tools/build_data.py` → `scripts/gen-bundle.cjs`，
  数据有变化就自动提交到 `main`。也可以去 Actions 页面手动触发。
- **用户侧**：面板「数据 → 检查更新 → 下载并应用」，写到 `lib/data-override.js`，
  重启后覆盖内置数据；点「恢复内置数据」可以退回。

本地手动跑一遍：

```bash
python tools/fetch_sources.py     # 下载源文件到 tools/.cache/（已 gitignore）
python tools/build_data.py        # 生成 lib/data-*.js
node scripts/gen-bundle.cjs       # 生成 data/data-bundle.js + manifest.json
node scripts/test-engine.cjs      # 自测
```

数据来源：kcwiki `kancolle-data`、`Tibowl/api_start2`、`@sakura2333/kancolle-data`。

## 自测

```bash
node scripts/test-engine.cjs
```

28 项：数据量、速力列、伤害分布与逐点枚举一致、编成判定、空母无攻击机、一队/模板/三种目标/暴击率。

## 已知近似

- 数值取 Lv99 满值（近代化改修最大值），等级只影响命中项
- 支援发动率不计（只算发动后的收益）
- 敌方阵形未建模：回避按 ×1.0、不套警戒阵的命中 debuff
- 敌方回避缺失时按 65
- 局部搜索是贪心的（最多 2 轮换舰，单队预算 6 秒）
- 炮击支援**没有**「空母必须带攻击机」的限制：kcwiki 那句「没有攻击机支援不会出现」在**航空支援**一节，
  不是炮击支援的条件。纯电探空母会按「火力」算出攻击力（偏低），是否真能命中以游戏为准
