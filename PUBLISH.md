# 发布清单（poi-plugin-shelling-support）

`poi-plugin-kc-support` 这个 npm 名字**已经被占了**（青流颜，1.0.0，做的是同一件事）。
所以本插件用 **`poi-plugin-shelling-support`**（已确认可用）。

## 发布前必须做的

1. **建 GitHub 仓库** `poi-plugin-shelling-support`，把 `package.json` 里两处占位符换成你的账号：
   ```json
   "repository": { "type": "git", "url": "git+https://github.com/d246666350/poi-plugin-shelling-support.git" },
   "bugs": { "url": "https://github.com/d246666350/poi-plugin-shelling-support/issues" }
   ```
2. **确认 `app/` 是最新的**：网页版改过之后要重新复制
   ```powershell
   $src = "D:\deepseekworkzone\test\projects\kancolle-support"
   $app = "D:\deepseekworkzone\test\plugins\poi-plugin-shelling-support\app"
   @("index.html","data.js","data-ships.js","data-gear.js","data-improve.js","data-enemy.js",
     "data-bonus.js","data-meta.js","data-equip.js","data-rank.js","equip.js","solver.js") |
     ForEach-Object { Copy-Item (Join-Path $src $_) (Join-Path $app $_) -Force }
   ```
3. **本地装一遍验证**（见下），确认 poi 里能打开、能获取数据。

## 本地安装 / 验证

```powershell
$dest = "C:\Users\NINGMEI\AppData\Roaming\poi\plugins\node_modules\poi-plugin-shelling-support"
Remove-Item $dest -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item "D:\deepseekworkzone\test\plugins\poi-plugin-shelling-support" $dest -Recurse
```

`plugins\package.json` 的 dependencies 里要有：

```json
"poi-plugin-shelling-support": "file:poi-plugin-shelling-support"
```

重启 poi → 顶部出现「支援编成」。

## 发布

```powershell
cd D:\deepseekworkzone\test\plugins\poi-plugin-shelling-support
npm login
npm publish
```

发布前 `npm pack --dry-run` 看一眼打包内容，应该只有：

```
index.es  app/  README.md  LICENSE  package.json
```

## 发完之后

- 用户可以在 poi 的插件列表里搜到并安装
- 更新版本时改 `package.json` 的 `version` 再 `npm publish`
- 网页版有改动 → 重新复制 `app/` → 升版本号

## 已知待办

- `index.es` 里的 `pluginDir()` 先试 `__dirname`，再试 `import.meta.url`，都拿不到就退回本机开发路径。
  换个干净环境装一次才能确认前两条都成立（本机验证不出来，因为开发路径也在）。
- 插件按 `ship.id` 排除舰娘：同名的两份个体，如果一份在主力舰队里，另一份也会被排掉。
- 服务端口从 8791 起递增，端口变了 iframe 的 localStorage 就是另一个 origin（数据要重新推）。
