"""把全部会议录算成一张「论文星图」。

标题 + 英文摘要 -> TF-IDF -> SVD -> 余弦近邻图 -> UMAP 二维布局 -> 区域划分。
同样的数据总是得到同样的结果（单线程 SGD + 固定随机种子），约需 1 分钟。

用法: python scripts/build_atlas.py            # 生成 client/public/data/atlas/
      python scripts/build_atlas.py --inspect  # 只打印每个区域的关键词和代表论文，供命名
依赖: numpy scipy scikit-learn numba
"""
import hashlib
import json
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

DATA = Path(__file__).resolve().parent.parent / 'client' / 'public' / 'data'
OUT = DATA / 'atlas'
NAMES = Path(__file__).resolve().parent / 'atlas_regions.json'
CONFS = ['ACL', 'EMNLP', 'NeurIPS', 'ICML', 'ICLR']  # 与 client/src/conf.ts 的 CONF_ORDER 一致
YEARS = [2023, 2024, 2025]
REGIONS = 72
NEIGHBORS = 8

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
    if venue == 'Poster' or venue.startswith('Workshop'):
        return 3
    return 4


def load():
    papers, counts = [], []
    for c in CONFS:
        for y in YEARS:
            name = 'papers.json' if (c, y) == ('ACL', 2025) else f'external-{c}-{y}.json'
            data = json.loads((DATA / name).read_text(encoding='utf-8'))
            counts.append(len(data))
            papers += data
    return papers, counts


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
def sgd(y, head, tail, prob, epochs, a, b, seed):
    np.random.seed(seed)
    n = len(y)
    for e in range(epochs):
        lr = 1.0 - e / epochs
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


def layout(z, idx, dist, k=15, min_dist=.14, epochs=260):
    n = len(z)
    w = memberships(dist[:, :k + 1].astype(np.float64), np.log2(k))
    g = sp.csr_matrix((w[:, 1:].ravel(), (np.repeat(np.arange(n), k), idx[:, 1:k + 1].ravel())), shape=(n, n))
    g = (g + g.T - g.multiply(g.T)).tocoo()
    x = np.linspace(0, 3, 300)
    a, b = curve_fit(lambda t, a, b: 1 / (1 + a * t ** (2 * b)), x, np.where(x <= min_dist, 1, np.exp(min_dist - x)))[0]
    y = PCA(2, random_state=0).fit_transform(z)
    y = y / np.abs(y).max() * 10 + np.random.RandomState(0).normal(0, 1e-3, y.shape)
    o = np.random.RandomState(1).permutation(len(g.data))
    y = sgd(y, g.row[o].astype(np.int32), g.col[o].astype(np.int32), g.data[o] / g.data.max(), epochs, a, b, 1)
    # 居中，并把远处的孤岛向中心收拢，避免整张图为几个离群点留出大片空白
    y -= np.median(y, 0)
    r = np.hypot(*y.T)
    edge = np.percentile(r, 90)
    far = r > edge
    y[far] *= ((edge + (r[far] - edge) * .55) / r[far])[:, None]
    return y / np.abs(y).max()


def main():
    sys.stdout.reconfigure(encoding='utf-8')  # Windows 控制台默认 GBK，打印不了部分题目
    t0 = time.time()
    log = lambda *a: print(f'[{time.time() - t0:5.1f}s]', *a, flush=True)
    papers, counts = load()
    n = len(papers)
    log(f'{n} 篇论文')
    vol = np.repeat(np.arange(len(counts)), counts)

    docs = [(p['title'] + '. ') * 3 + (p.get('abstract_en') or '') for p in papers]
    tfidf = lambda lo, hi: TfidfVectorizer(stop_words=sorted(STOP), ngram_range=(1, 2), min_df=lo, max_df=hi, sublinear_tf=True,
                                           token_pattern=r'(?u)\b[a-zA-Z][a-zA-Z0-9\-]{1,}\b', dtype=np.float32)
    vec = tfidf(8, .12)
    x = vec.fit_transform(docs)
    z = normalize(TruncatedSVD(160, random_state=0).fit_transform(x)).astype(np.float32)
    log('向量', x.shape)
    idx, dist = knn(z, tfidf(3, .08).fit_transform(docs), 16)
    log('近邻图')
    xy = layout(z, idx, dist)
    log('布局')

    region = KMeans(REGIONS, random_state=0, n_init=4).fit(xy).labels_
    order = np.argsort(-np.bincount(region))  # 按论文数从多到少编号
    region = np.argsort(order)[region]
    vocab = vec.get_feature_names_out()
    total = np.asarray(x.sum(0)).ravel() + 1e-9
    fingerprint = hashlib.sha1((np.round(xy, 3).tobytes() + region.tobytes())).hexdigest()[:12]
    saved = json.loads(NAMES.read_text(encoding='utf-8')) if NAMES.exists() else {}
    names = saved.get('regions', []) if saved.get('fingerprint') == fingerprint else []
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
        regions.append({'name': names[r]['name'] if names else top[0], 'group': names[r]['group'] if names else '',
                        'terms': top[:6], 'n': len(m), 'x': round(float(xy[peak, 0]), 4), 'y': round(float(xy[peak, 1]), 4),
                        'years': [int(np.sum(vol[m] % 3 == i)) for i in range(3)],
                        'confs': [int(np.sum(vol[m] // 3 == i)) for i in range(5)]})
        if '--inspect' in sys.argv:
            c = np.argsort(((xy[m] - xy[peak]) ** 2).sum(1))[:3]
            print(f"{r:2d} n={len(m):4d} ({xy[peak, 0]:+.2f},{xy[peak, 1]:+.2f}) {regions[-1]['years']} | {', '.join(top)}")
            for i in m[c]:
                print('      ', papers[i]['title'][:110])
    if '--inspect' in sys.argv:
        return

    OUT.mkdir(exist_ok=True)
    # 每篇 6 字节：x, y (int16)，区域 (uint8)，层级 (uint8)；顺序与各卷 JSON 一致
    rec = np.zeros(n, dtype=[('x', '<i2'), ('y', '<i2'), ('r', 'u1'), ('t', 'u1')])
    rec['x'], rec['y'] = np.round(xy * 32000).T
    rec['r'], rec['t'] = region, [tier_of(p.get('venue')) for p in papers]
    (OUT / 'points.bin').write_bytes(rec.tobytes())
    (OUT / 'neighbors.bin').write_bytes(idx[:, 1:NEIGHBORS + 1].astype('<u2').tobytes())
    dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(',', ':'))
    (OUT / 'titles.json').write_text(dump({'ids': [p['id'] for p in papers], 'titles': [p['title'] for p in papers]}), encoding='utf-8')
    (OUT / 'meta.json').write_text(dump({'confs': CONFS, 'years': YEARS, 'counts': counts, 'regions': regions,
                                         'uncategorized': sum(p.get('category') == '其他' for p in papers)}), encoding='utf-8')
    for f in sorted(OUT.iterdir()):
        log(f'{f.name} {f.stat().st_size / 1024:.0f} KB')


if __name__ == '__main__':
    main()
