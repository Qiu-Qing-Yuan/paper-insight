// 在线版本（Vercel）的翻译接口：GET /api/translate?v=ICML-2026&id=xxx
// 只接受馆藏里的论文编号，不翻译任意文字。结果由 CDN 长期缓存，同一篇只译一次。
// 本机运行时用的是 server/index.js 里的同名接口。

const fs = require('fs');
const path = require('path');
const { translate } = require('../server/translate');

const DATA = path.join(process.cwd(), 'client', 'public', 'data');
const volumes = new Map();

function volume(conf, year) {
  const key = `${conf}-${year}`;
  if (!volumes.has(key)) {
    const file = path.join(DATA, key === 'ACL-2025' ? 'papers.json' : `external-${key}.json`);
    volumes.set(key, fs.existsSync(file) ? new Map(JSON.parse(fs.readFileSync(file, 'utf8')).map(p => [p.id, [p.title, p.abstract_en, p.abstract_zh]])) : new Map());
  }
  return volumes.get(key);
}

module.exports = async (req, res) => {
  const { v = '', id = '' } = req.query;
  const m = String(v).match(/^(ACL|EMNLP|NeurIPS|ICML|ICLR)-(\d{4})$/);
  const say = (status, data, cache = 'no-store') => {
    res.setHeader('Cache-Control', cache);
    res.status(status).json(data);
  };
  if (req.headers['sec-fetch-site'] === 'cross-site') return say(403, { error: '只能在本站使用' });
  const paper = m && volume(m[1], m[2]).get(String(id));
  if (!paper) return say(404, { error: '没有找到这篇论文' }, 'public, s-maxage=3600');
  const [title, abstract, ready] = paper;
  try {
    const { zh, by } = await translate([title, !ready && abstract].filter(Boolean));
    say(200, { title: zh[0], abstract: ready || (abstract ? zh[1] : ''), by }, 'public, max-age=86400, s-maxage=31536000');
  } catch (e) {
    say(503, { error: e.message });
  }
};
