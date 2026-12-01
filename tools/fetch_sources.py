# -*- coding: utf-8 -*-
"""下载数据管线的源文件到 .cache/（可复现）。

用法：
    python _fetch_sources.py

产物（.cache/）：
    wiki_ship.json         kcwiki/kancolle-data  wiki/ship.json      （舰娘 Lv99 满值、槽位搭载）
    wiki_enemy.json        kcwiki/kancolle-data  wiki/enemy.json     （深海栖舰）
    api_start2.json        Tibowl/api_start2     start2.json         （装备权威数值、舰型/舰种）
    special-bonuses.nedb   @sakura2333/kancolle-data  equipment/special-bonuses.nedb （蓝字规则）
    improvement.nedb       @sakura2333/kancolle-data  improvement/detail.nedb         （可改修装备）

下载完再跑 _build_data.py 生成 data-*.js。
"""
import io
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, ".cache")

SOURCES = [
    ("wiki_ship.json",
     "https://raw.githubusercontent.com/kcwiki/kancolle-data/master/wiki/ship.json"),
    ("wiki_enemy.json",
     "https://raw.githubusercontent.com/kcwiki/kancolle-data/master/wiki/enemy.json"),
    ("api_start2.json",
     "https://raw.githubusercontent.com/Tibowl/api_start2/master/start2.json"),
    ("special-bonuses.nedb",
     "https://unpkg.com/@sakura2333/kancolle-data/equipment/special-bonuses.nedb"),
    ("improvement.nedb",
     "https://unpkg.com/@sakura2333/kancolle-data/improvement/detail.nedb"),
]


def fetch(name, url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (kancolle-support data fetch)"})
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read()
    path = os.path.join(SRC, name)
    with io.open(path, "wb") as f:
        f.write(data)
    return len(data)


def main():
    if not os.path.isdir(SRC):
        os.makedirs(SRC)
    ok, fail = 0, 0
    for name, url in SOURCES:
        try:
            size = fetch(name, url)
            print("OK   %-22s %8d bytes" % (name, size))
            ok += 1
        except Exception as e:  # noqa: BLE001
            print("FAIL %-22s %s: %s" % (name, type(e).__name__, e))
            fail += 1
    print("\n%d 成功 / %d 失败" % (ok, fail))
    return 0 if fail == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
