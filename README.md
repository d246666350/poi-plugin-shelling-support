# poi-plugin-shelling-support

炮击支援舰队自动编成 —— poi 插件。

> npm 上 `poi-plugin-kc-support` 已被别人占用（青流颜，做的是同一件事），所以本插件叫 **poi-plugin-shelling-support**。

## 它做什么

从 poi 读舰娘 / 装备 / 舰队，算道中与决战两套炮击支援编成，并回答「这个舰种练谁」「换一件装备能涨多少」。

**原生面板**：直接读 `info.ships` / `info.equips` / `info.fleets` / `info.airbase`，
**不开端口、不起服务、不 iframe**，纯计算 + React 面板。默认在新窗口打开（poi 设置里可改）。

## 四个页签

### 编成

- 选航向 / 阵形 / 战术目标（击沉 · 大破 · 中破）/ 优化方式（费效比 · 收益）
- **双支援**：道中与决战各一队，目标分别选，装备按「优先队 → 另一队」分配，两队不共用舰与装备
- **编成模板**：3BB1CV2DD / 4CA2DD / 2BB1CVL2DD / 3BB3DD / **2BB2DD2CL** / 自由
- **排除**：第 1~4 舰队整体排除（默认第 1）；另可手动挑具体的舰娘与装备
- **只用闪**：可整体设，也可道中/决战分开设
- 结果：每艘的攻击 / 运 / 命中项 / 命中 / 暴击 / 击沉 / 大破 / 中破 / 期望伤害 / 配装
- **导出**：predeck JSON（noro6 / jervis 链接、原始 JSON）

### 排行（指导培养）

- 默认对**全部舰娘**排名（未持有的灰显标注），可切「仅已拥有」
- 按舰种分组：战舰·航战 / 重巡·航巡 / 空母·轻母 / 轻巡·雷巡 / 驱逐
- 每组列前 5 艘 + 每艘的**推荐配装**
- 轻巡只列攻击 ≥120 的（低于这个打不穿重甲）；水母、扬陆、潜水等辅助舰不参与

### 配装（换一件提升多少）

- 基准可选「**当前实际配装**」（读 poi 里这艘舰的装备）或「最优配装」
- 每行只换这一件、其它不动，给提升值（pp）
- 卡头显示「全部重配上限」，避免误判成「这船没救」

### 数据

- 显示当前数据版本、生成时间、各表条数
- 进页面自动检查更新，**只有检测到新版本才出现「下载并应用」**
- 数据来源列成可点击链接（kcwiki / api_start2 / sakura）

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

数据：内置 870 艘舰 / 742 件装备 / 1631 条蓝字规则 / 882 艘深海栖舰。

## 数据更新

数据随插件内置，另有自动更新：

- **自动**：`.github/workflows/update-data.yml` 每周一跑一次
  `tools/fetch_sources.py` → `tools/build_data.py` → `scripts/gen-bundle.cjs`，
  有变化就自动提交到 `main`。也可以去 Actions 页面手动触发。
- **用户侧**：面板「数据 → 检查更新 → 下载并应用」，写到 `lib/data-override.js`，
  重启后覆盖内置数据；点「恢复内置数据」可以退回。

本地手动跑：

```bash
python tools/fetch_sources.py     # 下载源文件到 tools/.cache/（已 gitignore）
python tools/build_data.py        # 生成 lib/data-*.js
node scripts/gen-bundle.cjs       # 生成 data/data-bundle.js + manifest.json
node scripts/test-engine.cjs      # 自测
```

## 发布

用 GitHub Actions + npm Trusted Publisher（OIDC）自动发布，**不需要 2FA、不需要 token**：

```powershell
# 1. 改代码后升版本号（package.json 的 version）
# 2. 重新生成数据清单
node scripts/gen-bundle.cjs
# 3. 提交并打标签
git add -A
git commit -m "0.x.y: ..."
git tag v0.x.y
git push origin main --tags
```

推送标签会触发 `.github/workflows/publish.yml`（约 45 秒）：

```
checkout → setup-node → npm@latest → node scripts/test-engine.cjs → npm publish --provenance
```

发出来的包带 provenance（构建来源证明）。只推 main 不打标签则不会发布。

数据更新另有一条独立的 workflow（`update-data.yml`，每周一自动跑），跟发版互不影响。

## 自测

```bash
node scripts/test-engine.cjs
```

29 项：数据量、速力列、伤害分布与逐点枚举一致、编成判定、空母无攻击机、一队/模板/三种目标/暴击率。

## 已知近似

- 数值取 Lv99 满值（近代化改修最大值）
- 支援发动率不计（只算发动后的收益）
- 敌方阵形未建模：回避按 ×1.0、不套警戒阵的命中 debuff
- 敌方回避缺失时按 65
- 局部搜索是贪心的（最多 2 轮换舰，单队预算 6 秒）
- 炮击支援**没有**「空母必须带攻击机」的限制（那条属于航空支援）

## poi 插件开发注意

poi 用 babel 把 `index.es` 编译成 CJS 加载，所以：

- **不能用 `import.meta`**（CJS 下是语法错误，插件会直接消失）
- 不能用顶层 `await`
- `require` 可用（poi 注入）；`__dirname` 可用
