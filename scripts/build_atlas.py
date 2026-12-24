"""把全部会议录算成一张「论文星图」。

标题 + 英文摘要 -> TF-IDF -> SVD -> 余弦近邻图 -> UMAP 二维布局 -> 区域划分 -> 逐年用词。
有哪些会议、哪些年份，以数据目录里实际存在的文件为准。约需 1 到 2 分钟。

已经有星图时接着画：旧论文从原来的位置出发，新论文先落在内容最接近的论文旁边，再一起调整。
所以导入新一年之后地图不会改头换面，72 个区域也沿用原来的中文名；变化太大的区域改用英文关键词，等人工命名。

用法: python scripts/build_atlas.py            # 更新 client/public/data/atlas/
      python scripts/build_atlas.py --fresh    # 不看原来的星图，从头画一张（区域名需要全部重写）
      python scripts/build_atlas.py --inspect  # 只打印每个区域的关键词和代表论文，供命名
区域名在 atlas_regions.json，改完再运行一次即可；论文没有增减时位置保持不变。
依赖: numpy scipy scikit-learn numba
"""
import bisect
import hashlib
import json
import os
import re
import sys
import time
from pathlib import Path

import numpy as np
import scipy.sparse as sp
from numba import njit, prange
from scipy.optimize import curve_fit
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA, TruncatedSVD
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from sklearn.preprocessing import normalize

DATA = Path(os.environ.get('PAPER_DATA_DIR') or Path(__file__).resolve().parent.parent / 'client' / 'public' / 'data')
OUT = DATA / 'atlas'
NAMES = Path(__file__).resolve().parent / 'atlas_regions.json'
if os.environ.get('PAPER_DATA_DIR') and DATA.resolve() != (NAMES.parent.parent / 'client' / 'public' / 'data').resolve():
    NAMES = OUT / 'regions.json'  # 用别处的数据试跑时，不改动正式的区域名
CONFS = ['ACL', 'EMNLP', 'NeurIPS', 'ICML', 'ICLR']  # 与 client/src/conf.ts 的 CONF_ORDER 一致
REGIONS = 72
NEIGHBORS = 8
SCALE = 6.509  # 早期的星图没有记下布局的原始尺度，这是重算得到的值

STOP = set(ENGLISH_STOP_WORDS) | set('''
paper propose proposed method methods approach approaches results result show shows shown novel new existing state
art based using use used model models performance experiments experimental demonstrate demonstrates work study
learning data tasks task training trained train framework achieve achieves significantly outperforms introduce
present different various specifically address furthermore moreover additionally however recent recently problem
problems large high better improve improves improved improving effective effectively efficient efficiently
effectiveness extensive code available https github com http www provide provides challenge challenges challenging
key including widely current leading limited often remains enables enable leverage leverages leveraging across
analysis evaluate evaluation real world set number general simple important potential multiple single
'''.split())


def tier_of(venue):
    """与 client/src/conf.ts 的 tierOf 保持一致"""
    if not venue:
        return 4
    if venue == 'Oral' or venue.startswith('主会'):
        return 1
    if venue in ('Spotlight', 'Findings'):
        return 2
    if venue in ('Poster', '录用') or venue.startswith('Workshop'):
        return 3
    return 4


def load():
    """按「会议 × 年份」读入全部论文；某个会议缺某一年时，那一卷的篇数记 0"""
    file = lambda c, y: DATA / ('papers.json' if (c, y) == ('ACL', 2025) else f'external-{c}-{y}.json')
    found = {int(m[1]) for f in DATA.glob('external-*-*.json') if (m := re.search(r'-(\d{4})\.json$', f.name))}
    years = sorted(found | ({2025} if file('ACL', 2025).exists() else set()))
    papers, counts = [], []
    for c in CONFS:
        for y in years:
            data = json.loads(file(c, y).read_text(encoding='utf-8')) if file(c, y).exists() else []
            counts.append(len(data))
            papers += data
    return papers, counts, years


def previous():
    """上一次的星图：每篇论文的位置与区域，以及区域名"""
    try:
        meta = json.loads((OUT / 'meta.json').read_text(encoding='utf-8'))
        ids = json.loads((OUT / 'titles.json').read_text(encoding='utf-8'))['ids']
        rec = np.frombuffer((OUT / 'points.bin').read_bytes(), dtype=[('x', '<i2'), ('y', '<i2'), ('r', 'u1'), ('t', 'u1')])
    except (OSError, ValueError, KeyError):
        return None
    if len(ids) != len(rec) or len(meta['regions']) != REGIONS:
        return None
    Y = len(meta['years'])
    vol = np.repeat(np.arange(len(meta['counts'])), meta['counts'])
    at = {(meta['confs'][v // Y], meta['years'][v % Y], i): k for k, (v, i) in enumerate(zip(vol, ids))}
    return {'at': at, 'xy': np.stack([rec['x'], rec['y']], 1).astype(np.float64) / 32000, 'region': rec['r'].astype(int), 'regions': meta['regions'], 'scale': meta.get('scale', SCALE), 'digest': meta.get('digest'), 'hops': meta.get('hops')}


@njit(parallel=True)
def add_lexical(s, start, ptr, col, val, tptr, trow, tval, w):
    """给 s 的每一行加上 w * 词面余弦（倒排表累加，比稀疏矩阵相乘快得多）"""
    for q in prange(len(s)):
        for p in range(ptr[start + q], ptr[start + q + 1]):
            c, v = col[p], val[p] * w
            for t in range(tptr[c], tptr[c + 1]):
                s[q, trow[t]] += v * tval[t]


def knn(z, x, k, lexical=.8):
    """近邻 = 语义向量余弦与词面余弦的加权平均。

    只用 SVD 向量会丢掉小方向的专有词（芯片布局的论文会落进大模型评测），只用词面在宽泛题目上又太散。
    以「共享至少两位作者的论文多半同题」检验，前 8 个近邻的命中率：SVD 15%，加权后 26%。
    """
    n = len(z)
    x, t = x.tocsr(), x.tocsc()
    idx, dist = np.empty((n, k), np.int32), np.empty((n, k), np.float32)
    for a in range(0, n, 2000):
        s = (1 - lexical) * (z[a:a + 2000] @ z.T)
        add_lexical(s, a, x.indptr, x.indices, x.data, t.indptr, t.indices, t.data, lexical)
        s[np.arange(len(s)), np.arange(a, a + len(s))] = 2  # 自己永远排第一
        part = np.argpartition(-s, k, axis=1)[:, :k]
        d = np.take_along_axis(s, part, 1)
        o = np.argsort(-d, 1, kind='stable')
        idx[a:a + 2000], dist[a:a + 2000] = np.take_along_axis(part, o, 1), 1 - np.take_along_axis(d, o, 1)
    return idx, dist


@njit(parallel=True)
def memberships(dist, target):
    n, k = dist.shape
    w = np.zeros((n, k), np.float32)
    for i in prange(n):
        rho, lo, hi, s = dist[i, 1], 0.0, np.inf, 1.0
        for _ in range(64):
            t = 0.0
            for j in range(1, k):
                t += np.exp(-max(0.0, dist[i, j] - rho) / s)
            if abs(t - target) < 1e-4:
                break
            if t > target:
                hi = s
                s = (lo + hi) / 2
            else:
                lo = s
                s = s * 2 if hi == np.inf else (lo + hi) / 2
        for j in range(1, k):
            w[i, j] = np.exp(-max(0.0, dist[i, j] - rho) / s)
    return w


@njit
def sgd(y, head, tail, prob, epochs, a, b, seed, rate):
    np.random.seed(seed)
    n = len(y)
    for e in range(epochs):
        lr = rate * (1.0 - e / epochs)
        for q in range(len(head)):
            if np.random.random() > prob[q]:
                continue
            i, j = head[q], tail[q]
            dx, dy = y[i, 0] - y[j, 0], y[i, 1] - y[j, 1]
            d2 = dx * dx + dy * dy
            if d2 > 0:
                g = -2 * a * b * d2 ** (b - 1) / (1 + a * d2 ** b)
                gx, gy = lr * max(-4., min(4., g * dx)), lr * max(-4., min(4., g * dy))
                y[i, 0] += gx
                y[i, 1] += gy
                y[j, 0] -= gx
                y[j, 1] -= gy
            for _ in range(5):
                k = np.random.randint(0, n)
                if k == i:
                    continue
                dx, dy = y[i, 0] - y[k, 0], y[i, 1] - y[k, 1]
                d2 = dx * dx + dy * dy
                g = 2 * b / ((.001 + d2) * (1 + a * d2 ** b))
                y[i, 0] += lr * max(-4., min(4., g * dx))
                y[i, 1] += lr * max(-4., min(4., g * dy))
    return y


def layout(z, idx, dist, k=15, min_dist=.14, epochs=260, start=None):
    """返回 [-1, 1] 内的坐标和原始尺度。start 是接着画时的起点（原始尺度）"""
    n = len(z)
    w = memberships(dist[:, :k + 1].astype(np.float64), np.log2(k))
    g = sp.csr_matrix((w[:, 1:].ravel(), (np.repeat(np.arange(n), k), idx[:, 1:k + 1].ravel())), shape=(n, n))
    g = (g + g.T - g.multiply(g.T)).tocoo()
    x = np.linspace(0, 3, 300)
    a, b = curve_fit(lambda t, a, b: 1 / (1 + a * t ** (2 * b)), x, np.where(x <= min_dist, 1, np.exp(min_dist - x)))[0]
    if start is None:
        y = PCA(2, random_state=0).fit_transform(z)
        y = y / np.abs(y).max() * 10
    else:
        y, epochs = start.astype(np.float64), 90
    y = y + np.random.RandomState(0).normal(0, 1e-3, y.shape)
    o = np.random.RandomState(1).permutation(len(g.data))
    y = sgd(y, g.row[o].astype(np.int32), g.col[o].astype(np.int32), g.data[o] / g.data.max(), epochs, a, b, 1, 1. if start is None else .35)
    if start is not None:
        return y / np.abs(y).max(), float(np.abs(y).max())
    # 居中，并把远处的孤岛向中心收拢，避免整张图为几个离群点留出大片空白
    y -= np.median(y, 0)
    r = np.hypot(*y.T)
    edge = np.percentile(r, 90)
    far = r > edge
    y[far] *= ((edge + (r[far] - edge) * .55) / r[far])[:, None]
    return y / np.abs(y).max(), float(np.abs(y).max())


@njit(parallel=True)
def bfs_all(ptr, ind, n):
    """以每一篇为起点走一遍，返回 (总站数, 能到的篇数, 最远站数)"""
    total, reach, far = np.zeros(n, np.int64), np.zeros(n, np.int64), np.zeros(n, np.int64)
    for s in prange(n):
        d = np.full(n, -1, np.int16)
        q = np.empty(n, np.int32)
        d[s] = 0
        q[0] = s
        a, b = 0, 1
        while a < b:
            u = q[a]
            a += 1
            for k in range(ptr[u], ptr[u + 1]):
                v = ind[k]
                if d[v] < 0:
                    d[v] = d[u] + 1
                    total[s] += d[v]
                    q[b] = v
                    b += 1
        reach[s] = b - 1
        far[s] = d[q[b - 1]]
    return total.sum(), reach.sum(), far.max()


def hops(near):
    """任意两篇论文之间平均、最多要经过几站（沿近邻走最少的站数，全部论文对都算）"""
    n, k = near.shape
    g = sp.csr_matrix((np.ones(n * k, np.int8), (np.repeat(np.arange(n), k), near.ravel())), shape=(n, n))
    g = (g + g.T).tocsr()
    total, reach, far = bfs_all(g.indptr.astype(np.int64), g.indices.astype(np.int64), n)
    return [round(float(total / reach), 2), int(far)]


def resume(old, keys, idx, region_count):
    """旧论文留在原处；新论文放到近邻（先看旧论文，再看已放好的新论文）的平均位置"""
    n = len(keys)
    was = np.array([old['at'].get(k, -1) for k in keys])
    xy = np.full((n, 2), np.nan)
    xy[was >= 0] = old['xy'][was[was >= 0]]
    for _ in range(6):
        todo = np.flatnonzero(np.isnan(xy[:, 0]))
        if not len(todo):
            break
        near = xy[idx[todo, 1:]]
        ok = ~np.isnan(near[:, :, 0])
        w = ok / np.arange(1, near.shape[1] + 1)
        hit = ok.any(1)
        xy[todo[hit]] = (np.nan_to_num(near[hit]) * w[hit][:, :, None]).sum(1) / w[hit].sum(1)[:, None]
    xy[np.isnan(xy[:, 0])] = 0
    return was, xy * old['scale'] * np.sqrt(n / max(1, (was >= 0).sum()))


def trends(papers, counts, tier, Y):
    """标题里的词逐年占多少：先算会议内部的占比，再对会议取平均（与区域占比同一口径）。

    计数规则与网页的搜索一致：从词首匹配，三个字母以内要求整词。
    """
    V = len(counts)
    vol = np.repeat(np.arange(V), counts)
    keep = np.flatnonzero((vol // Y > 1) | (tier <= 2))
    total = np.bincount(vol[keep], minlength=V)
    basis = [[next((c * Y + k for k in [*range(y, -1, -1), *range(y + 1, Y)] if total[c * Y + k]), -1) for c in range(V // Y)] for y in range(Y)]
    titles = [papers[i]['title'].lower() for i in keep]
    tokens = [re.findall(r'[a-z0-9]+(?:-[a-z0-9]+)*', t) for t in titles]
    dull = STOP | set('towards toward via beyond rethinking understanding exploring investigating guided aware driven study survey case need way ways time framework end free good right just do does look like make making matters pre super semi shot named natural class hard position don content bench safe align comprehension granularity generalist enhancing advancing improving finetuning foundation llm-based non multi cross self language learn complex perspective capabilities enhance evidence horizon long dataset label prism augmented mode enhanced integrating unveiling abilities relevance aligning aligned'.split())
    grams = {}
    for d, ws in enumerate(tokens):
        seen = set()
        for i, w in enumerate(ws):
            if len(w) > 2 and w not in dull and not w.isdigit():
                seen.add(w)
            if i + 1 < len(ws) and w not in dull and ws[i + 1] not in dull and len(w) > 1 and len(ws[i + 1]) > 1:
                seen.add(f'{w} {ws[i + 1]}')
        for g in seen:
            grams.setdefault(g, []).append(d)
    # 从词首匹配时，连字符后面的部分也算词首
    starts = {}
    for d, ws in enumerate(tokens):
        line = ' '.join(ws)
        for m in re.finditer(r'(?<![a-z0-9])[a-z0-9]', line):
            starts.setdefault(line[m.start():m.start() + 28], set()).add(d)
    heads = sorted(starts)
    base = {}
    for g, ds in grams.items():
        if len(ds) >= 24:
            stem = g[:-1] if g.endswith('s') and not g.endswith('ss') and len(g) > 3 and g[:-1] in grams else g
            base.setdefault(stem, None)
    # 词首匹配：把以它开头的所有词的论文并起来
    v = vol[keep]
    out = []
    for w in base:
        a, docs = bisect.bisect_left(heads, w), set()
        while a < len(heads) and heads[a].startswith(w):
            if len(w) > 3 or not heads[a][len(w):len(w) + 1].isalnum():
                docs |= starts[heads[a]]
            a += 1
        n = np.bincount(v[list(docs)], minlength=V)
        share = [float(np.mean([n[b] / total[b] for b in row if b >= 0])) for row in basis]
        years = [int(n[np.arange(V) % Y == y].sum()) for y in range(Y)]
        out.append({'w': w, 'n': years, 'share': share})
    eps = 6e-4
    first, last = (lambda t: t['share'][0]), (lambda t: t['share'][-1])

    def pick(score, ok, size=24):
        got, taken = [], []
        for t in sorted((t for t in out if ok(t)), key=score, reverse=True):
            # 同一个意思只留一个：gaussian splatting 与 splatting
            parts = set(t['w'].split())
            if any(parts & q or t['w'].startswith(g['w'][:6]) for g, q in taken):
                continue
            taken.append((t, parts))
            got.append({'w': t['w'], 'n': t['n'], 'share': [round(x, 6) for x in t['share']]})
            if len(got) >= size:
                break
        return got

    lift = lambda t: np.log2((last(t) + eps) / (first(t) + eps))
    mid = lambda t: max(t['share'][1:-1], default=0)
    return {
        'rising': pick(lambda t: lift(t) * (last(t) - first(t)) ** .5, lambda t: last(t) > first(t) and sum(t['n']) >= 60),
        'falling': pick(lambda t: -lift(t) * (first(t) - last(t)) ** .5, lambda t: first(t) > last(t) and sum(t['n']) >= 60),
        'fresh': pick(last, lambda t: t['n'][0] <= 1 and t['n'][-1] >= 20 and last(t) > mid(t) * 1.2),
        'peaked': pick(lambda t: np.log2((mid(t) + eps) / (max(first(t), last(t)) + eps)) * (mid(t) - max(first(t), last(t))) ** .5,
                       lambda t: mid(t) > max(first(t), last(t)) * 1.3 and sum(t['n']) >= 40, 16),
    }


def main():
    sys.stdout.reconfigure(encoding='utf-8')  # Windows 控制台默认 GBK，打印不了部分题目
    t0 = time.time()
    log = lambda *a: print(f'[{time.time() - t0:5.1f}s]', *a, flush=True)
    papers, counts, years = load()
    n, Y = len(papers), len(years)
    log(f'{n} 篇论文，{years[0]} 到 {years[-1]} 年')
    vol = np.repeat(np.arange(len(counts)), counts)
    tier = np.array([tier_of(p.get('venue')) for p in papers])
    keys = [(CONFS[v // Y], years[v % Y], p['id']) for v, p in zip(vol, papers)]
    old = None if '--fresh' in sys.argv else previous()

    docs = [(p['title'] + '. ') * 3 + (p.get('abstract_en') or '') for p in papers]
    tfidf = lambda lo, hi: TfidfVectorizer(stop_words=sorted(STOP), ngram_range=(1, 2), min_df=lo, max_df=hi, sublinear_tf=True,
                                           token_pattern=r'(?u)\b[a-zA-Z][a-zA-Z0-9\-]{1,}\b', dtype=np.float32)
    vec = tfidf(8, .12)
    x = vec.fit_transform(docs)
    log('提取用词', x.shape)
    digest = hashlib.sha1('\n'.join(docs).encode()).hexdigest()[:12]
    if old and old['digest'] == digest and (OUT / 'neighbors.bin').stat().st_size == n * NEIGHBORS * (4 if n > 65535 else 2):
        # 论文内容和顺序都没变，近邻也不会变：只是改了区域名
        near = np.frombuffer((OUT / 'neighbors.bin').read_bytes(), dtype='<u4' if n > 65535 else '<u2').reshape(n, NEIGHBORS)
        idx, z, dist = np.column_stack([np.arange(n), near]), None, None
        log('论文内容没有变化，沿用原来的近邻')
    else:
        z = normalize(TruncatedSVD(160, random_state=0).fit_transform(x)).astype(np.float32)
        idx, dist = knn(z, tfidf(3, .08).fit_transform(docs), 16)
        log('找出每篇的近邻')

    if old is None:
        was = np.full(n, -1)
        xy, scale = layout(z, idx, dist)
        region = KMeans(REGIONS, random_state=0, n_init=4).fit(xy).labels_
        region = np.argsort(np.argsort(-np.bincount(region)))[region]  # 按论文数从多到少编号
    else:
        was, begin = resume(old, keys, idx, REGIONS)
        kept = was >= 0
        if z is None or (kept.all() and len(old['at']) == n):
            xy, scale, region = old['xy'][was], old['scale'], old['region'][was]
            log('论文没有增减，位置保持不变')
        else:
            log(f'沿用 {kept.sum()} 篇的位置，新放入 {(~kept).sum()} 篇，移除 {len(old["at"]) - kept.sum()} 篇')
            xy, scale = layout(z, idx, dist, start=begin)
            before = np.where(kept, old['region'][was], -1)
            seeds = np.array([xy[before == r].mean(0) if (before == r).any() else old['xy'][old['region'] == r].mean(0) for r in range(REGIONS)])
            region = KMeans(REGIONS, init=seeds, n_init=1, max_iter=12, random_state=0).fit(xy).labels_
    xy = np.round(xy * 32000) / 32000  # 与存盘的精度一致，再次运行时指纹才对得上
    log('排好位置')

    vocab = vec.get_feature_names_out()
    total = np.asarray(x.sum(0)).ravel() + 1e-9
    fingerprint = hashlib.sha1((np.round(xy, 3).tobytes() + region.astype(np.int64).tobytes())).hexdigest()[:12]
    saved = json.loads(NAMES.read_text(encoding='utf-8')) if NAMES.exists() else {}
    names = saved.get('regions', []) if saved.get('fingerprint') == fingerprint else []
    lost = []
    if not names and old is not None:
        # 沿用原来的名字；一个区域里的旧论文换掉大半，名字就不再可靠
        for r in range(REGIONS):
            a, b = (was >= 0) & (region == r), np.isin(was, np.flatnonzero(old['region'] == r))
            same = (a & b).sum() / max(1, (a | b).sum())
            o = old['regions'][r]
            names.append({'name': o['name'] if same >= .4 else '', 'group': o['group']})
            if same < .4:
                lost.append(r)
    if not names:
        log(f'区域还没有对应的中文名（指纹 {fingerprint}），先用英文关键词代替；命名后写入 {NAMES.name}')

    regions = []
    for r in range(REGIONS):
        m = np.flatnonzero(region == r)
        s = np.asarray(x[m].sum(0)).ravel()
        top = [vocab[i] for i in np.argsort(-(s / len(m)) * (s / total) ** .5)[:9]]
        pts = xy[m]
        near = ((pts[:, None] - pts[None, ::max(1, len(m) // 300)]) ** 2).sum(-1)
        peak = m[np.argmin(np.sort(near, 1)[:, :max(4, near.shape[1] // 5)].mean(1))]  # 最稠密处放标签
        regions.append({'name': (names[r]['name'] if names else '') or top[0], 'group': names[r]['group'] if names else '',
                        'terms': top[:6], 'n': len(m), 'x': round(float(xy[peak, 0]), 4), 'y': round(float(xy[peak, 1]), 4),
                        'years': [int(np.sum(vol[m] % Y == i)) for i in range(Y)],
                        'confs': [int(np.sum(vol[m] // Y == i)) for i in range(5)]})
        if '--inspect' in sys.argv:
            c = np.argsort(((xy[m] - xy[peak]) ** 2).sum(1))[:3]
            print(f"{r:2d} {regions[-1]['name']}{' [改名]' if r in lost else ''} n={len(m):4d} ({xy[peak, 0]:+.2f},{xy[peak, 1]:+.2f}) {regions[-1]['years']} | {', '.join(top)}")
            for i in m[c]:
                print('      ', papers[i]['title'][:110])
    if '--inspect' in sys.argv:
        return
    words = trends(papers, counts, tier, Y)
    log('统计逐年用词')
    far = old['hops'] if z is None and old['hops'] else hops(idx[:, 1:NEIGHBORS + 1])
    log(f'两篇论文平均相隔 {far[0]} 站，最远 {far[1]} 站')

    OUT.mkdir(exist_ok=True)
    # 每篇 6 字节：x, y (int16)，区域 (uint8)，层级 (uint8)；顺序与各卷 JSON 一致
    rec = np.zeros(n, dtype=[('x', '<i2'), ('y', '<i2'), ('r', 'u1'), ('t', 'u1')])
    rec['x'], rec['y'] = np.round(xy * 32000).T
    rec['r'], rec['t'] = region, tier
    (OUT / 'points.bin').write_bytes(rec.tobytes())
    (OUT / 'neighbors.bin').write_bytes(idx[:, 1:NEIGHBORS + 1].astype('<u4' if n > 65535 else '<u2').tobytes())
    dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(',', ':'))
    (OUT / 'titles.json').write_text(dump({'ids': [p['id'] for p in papers], 'titles': [p['title'] for p in papers]}), encoding='utf-8')
    (OUT / 'words.json').write_text(dump(words), encoding='utf-8')
    (OUT / 'meta.json').write_text(dump({'confs': CONFS, 'years': years, 'counts': counts, 'regions': regions, 'scale': round(scale, 3), 'digest': digest, 'hops': far,
                                         'uncategorized': sum(p.get('category') == '其他' for p in papers)}), encoding='utf-8')
    if names:
        keep = [{'name': r['name'], 'group': r['group']} for r in regions]
        NAMES.write_text(json.dumps({'fingerprint': fingerprint, 'regions': keep}, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    if lost:
        log(f'{len(lost)} 个区域的内容变化较大，暂用英文关键词命名，可在 {NAMES.name} 里改：' + '、'.join(regions[r]['name'] for r in lost))
    for f in sorted(OUT.iterdir()):
        log(f'{f.name} {f.stat().st_size / 1024:.0f} KB')


if __name__ == '__main__':
    main()
