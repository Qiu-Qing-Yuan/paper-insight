// 论文来源：每个会议的官方会议录。
//   ACL / EMNLP  ACL Anthology 公开的元数据（GitHub 上的 XML）
//   ICML         PMLR 的 BibTeX
//   ICLR / NeurIPS  各自的 proceedings 网站
// OpenReview 的接口现在要求人机验证，不再使用。

const { get } = require('./net');

const ANTHOLOGY = 'https://raw.githubusercontent.com/acl-org/acl-anthology/master/data/xml';

// ACL Anthology 的分卷 → 页面上使用的会议类别（与 client/src/conf.ts 的 tierOf 对应）
const ANTHOLOGY_VENUES = {
  long: '主会-长文', main: '主会-长文', short: '主会-短文', demo: '系统演示', demos: '系统演示',
  srw: '学生研讨会', industry: '工业Track', tutorials: '教程',
};
const MAIN_VOLUMES = new Set(['long', 'main', 'short']);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decode = s => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&(\w+);/g, (m, k) => ENTITIES[k] ?? m);
const squash = s => s.replace(/\s+/g, ' ').trim();

/** 去掉标记，公式保留成 $…$ */
const plain = s => squash(decode((s || '').replace(/<tex-math>([\s\S]*?)<\/tex-math>/g, '$$$1$$').replace(/<\/?(?:p|par|br)\b[^>]*>/g, ' ').replace(/<[^>]+>/g, '')));

const inner = (s, tag) => (s.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`)) || [])[1] || '';

function readAnthology(xml, wanted) {
  const collection = (xml.match(/<collection id="([^"]+)"/) || [])[1];
  const out = [];
  for (const v of xml.matchAll(/<volume id="([^"]+)"[^>]*>([\s\S]*?)<\/volume>/g)) {
    const venue = wanted(v[1]);
    if (!venue) continue;
    for (const m of v[2].matchAll(/<paper id="(\d+)"[^>]*>([\s\S]*?)<\/paper>/g)) {
      const body = m[2].replace(/<variant\b[\s\S]*?<\/variant>/g, '');
      if (/<retracted\b/.test(body)) continue;
      const title = plain(inner(body, 'title'));
      if (!title || m[1] === '0') continue; // 0 号是卷首语
      const id = `${collection}-${v[1]}.${m[1]}`;
      out.push({
        id, title, venue,
        authors: [...body.matchAll(/<author\b[^>]*>([\s\S]*?)<\/author>/g)].map(a => squash(`${plain(inner(a[1], 'first'))} ${plain(inner(a[1], 'last'))}`)).filter(Boolean),
        abstract_en: plain(inner(body, 'abstract')),
        pdf_url: `https://aclanthology.org/${id}.pdf`,
      });
    }
  }
  return out;
}

const anthology = slug => ({
  site: 'ACL Anthology',
  async check(year, signal) {
    const res = await get(`${ANTHOLOGY}/${year}.${slug}.xml`, { method: 'HEAD', timeout: 40000, signal });
    return { ready: res.status === 200 };
  },
  async fetch(year, { scope, progress, signal }) {
    progress(0, 0, '下载 ACL Anthology 的元数据');
    const [own, findings] = await Promise.all([
      get(`${ANTHOLOGY}/${year}.${slug}.xml`, { timeout: 180000, signal }),
      scope === 'all' ? get(`${ANTHOLOGY}/${year}.findings.xml`, { timeout: 180000, signal }) : null,
    ]);
    if (own.status !== 200) return [];
    return [
      ...readAnthology(own.text, v => (scope === 'all' || MAIN_VOLUMES.has(v) ? ANTHOLOGY_VENUES[v] : '')),
      ...(findings?.status === 200 ? readAnthology(findings.text, v => (v === slug ? 'Findings' : '')) : []),
    ];
  },
});

// ===== BibTeX =====
const ACCENTS = { "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030c', H: '\u030b', c: '\u0327', k: '\u0328', r: '\u030a', d: '\u0323', b: '\u0331' };
const LETTERS = { i: 'i', j: 'j', l: 'ł', L: 'Ł', o: 'ø', O: 'Ø', ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', dj: 'đ', DJ: 'Đ', dh: 'ð', DH: 'Ð', th: 'þ', TH: 'Þ' };

function detex(s) {
  // 公式原样保留，只处理公式以外的部分
  return squash(s.split(/(\$[^$]*\$)/).map((part, i) => (i % 2 ? part : part
    .replace(/\\(?:textbf|textit|texttt|textsc|textrm|textsf|emph|text|underline|mbox)\s*\{/g, '{')
    .replace(/\\([`'^"~=.])\s*\{?\\?([a-zA-Z])\}?/g, (_, a, c) => (c + ACCENTS[a]).normalize('NFC'))
    .replace(/\\([uvHckrdb])(?:\s*\{\s*\\?([a-zA-Z])\s*\}|\s+([a-zA-Z]))/g, (_, a, c, d) => ((c || d) + ACCENTS[a]).normalize('NFC'))
    .replace(/\\(ss|ae|AE|oe|OE|aa|AA|dj|DJ|dh|DH|th|TH|[ijlLoO])(?![a-zA-Z])\s*/g, (_, c) => LETTERS[c])
    .replace(/\\([&%$#_{}])/g, (_, c) => (c === '{' || c === '}' ? '' : c))
    .replace(/\\textdegree(?![a-zA-Z])\s?/g, '°').replace(/<\/?(?:em|strong|b|i|p|br|sub|sup)\s*\/?>/gi, '')
    .replace(/\\\\/g, ' ').replace(/~/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/---/g, '—').replace(/--/g, '–').replace(/``|''/g, '"')
  )).join(''));
}

function readBib(text) {
  const out = [];
  for (const m of text.matchAll(/@(\w+)\s*\{\s*([^,\s]+)\s*,/g)) {
    if (/^(proceedings|comment|string|preamble)$/i.test(m[1])) continue;
    const field = {};
    let at = m.index + m[0].length;
    for (;;) {
      const f = /\s*([a-zA-Z_-]+)\s*=\s*/y;
      f.lastIndex = at;
      const k = f.exec(text);
      if (!k) break;
      at = f.lastIndex;
      let value;
      if (text[at] === '{') {
        let depth = 0, e = at;
        for (; e < text.length; e++) {
          if (text[e] === '\\') { e++; continue; }
          if (text[e] === '{') depth++;
          else if (text[e] === '}' && --depth === 0) break;
        }
        value = text.slice(at + 1, e);
        at = e + 1;
      } else if (text[at] === '"') {
        let depth = 0, e = at + 1;
        for (; e < text.length && !(text[e] === '"' && !depth); e++) {
          if (text[e] === '\\') { e++; continue; }
          if (text[e] === '{') depth++;
          else if (text[e] === '}') depth--;
        }
        value = text.slice(at + 1, e);
        at = e + 1;
      } else {
        const e = text.slice(at).search(/[,}\n]/);
        value = text.slice(at, at + e);
        at += e;
      }
      field[k[1].toLowerCase()] = value;
      const comma = /\s*,/y;
      comma.lastIndex = at;
      if (!comma.exec(text)) break;
      at = comma.lastIndex;
    }
    const title = detex(field.title || '');
    if (!title) continue;
    out.push({
      key: m[2].replace(/^pmlr-v\d+-/, ''), title,
      authors: detex(field.author || '').split(/\s+and\s+/).filter(Boolean).map(a => { const [last, first] = a.split(/,\s*/); return squash(first ? `${first} ${last}` : last); }),
      abstract_en: detex(field.abstract || ''),
      url: field.url || '', pdf_url: field.pdf || '',
    });
  }
  return out;
}

const pmlr = {
  site: 'PMLR',
  async volume(year, signal) {
    const res = await get('https://proceedings.mlr.press/', { timeout: 40000, signal });
    return (res.text.match(new RegExp(`href="(v\\d+)"><b>Volume \\d+</b></a>\\s*Proceedings of ICML ${year}\\s*<`)) || [])[1];
  },
  async check(year, signal) {
    return { ready: !!(await pmlr.volume(year, signal)) };
  },
  async fetch(year, { progress, signal }) {
    progress(0, 0, '下载 PMLR 的 BibTeX');
    const vol = await pmlr.volume(year, signal);
    if (!vol) return [];
    const res = await get(`https://proceedings.mlr.press/${vol}/assets/bib/bibliography.bib`, { timeout: 240000, signal });
    if (res.status !== 200) throw new Error(`PMLR 的 BibTeX 返回 ${res.status}`);
    return readBib(res.text).map(({ key, url, ...p }) => ({ id: key, ...p, venue: '录用', page_url: url }));
  },
};

const proceedings = (host, site) => ({
  site,
  async list(year, signal) {
    const res = await get(`https://${host}/paper_files/paper/${year}`, { timeout: 90000, signal });
    if (res.status !== 200) return [];
    const out = [];
    for (const m of res.text.matchAll(/<a title="paper title" href="(\/paper_files\/paper\/\d+\/hash\/([0-9a-f]{32})-Abstract-Conference\.html)"[^>]*>([\s\S]*?)<\/a>\s*(?:<span class="paper-authors">([\s\S]*?)<\/span>|<i>([\s\S]*?)<\/i>)?/g)) {
      out.push({ id: m[2], title: plain(m[3]), authors: plain(m[4] || m[5]).split(/,\s*/).filter(Boolean), page_url: `https://${host}${m[1]}` });
    }
    return out;
  },
  async check(year, signal) {
    const n = (await this.list(year, signal)).length;
    // 网站会先放出其他栏目，正会论文上线后才算可以导入
    return { ready: n > 0, count: n || undefined };
  },
  async fetch(year, { progress, signal, have }) {
    progress(0, 0, `读取 ${site} 的目录`);
    const list = await this.list(year, signal);
    let done = 0, missed = 0, next = 0;
    const work = async () => {
      while (next < list.length) {
        const p = list[next++], old = have?.(p.id);
        if (old) p.abstract_en = old;
        else {
          try {
            const res = await get(p.page_url, { timeout: 45000, signal });
            p.abstract_en = plain((res.text.match(/<h[24][^>]*>\s*Abstract\s*<\/h[24]>\s*([\s\S]*?)(?:<\/section>|<\/div>|<h[24]|<div)/) || [])[1]);
          } catch (e) {
            if (signal?.aborted) throw e;
            // 个别页面取不到不影响其他论文；取不到的太多说明网络断了，整卷作废，免得存下一卷没有摘要的论文
            if (++missed > Math.max(20, list.length * .02)) throw new Error(`有 ${missed} 篇摘要取不到：${e.message}`);
            p.abstract_en = '';
          }
          have?.save(p.id, p.abstract_en);
        }
        p.venue = '录用';
        p.pdf_url = p.page_url.replace('/hash/', '/file/').replace('-Abstract-Conference.html', '-Paper-Conference.pdf');
        progress(++done, list.length, '逐篇读取摘要');
      }
    };
    await Promise.all(Array.from({ length: 6 }, work));
    return list;
  },
});

const SOURCES = {
  ACL: anthology('acl'),
  EMNLP: anthology('emnlp'),
  ICML: pmlr,
  ICLR: proceedings('proceedings.iclr.cc', 'ICLR 会议录'),
  NeurIPS: proceedings('proceedings.neurips.cc', 'NeurIPS 会议录'),
};

/** 用户自己提供的文件：.bib、.json，或 ACL Anthology 的 .xml */
function readFile(text) {
  const head = text.trimStart();
  if (head.startsWith('<')) {
    return readAnthology(head, v => ANTHOLOGY_VENUES[v] || 'Findings');
  }
  if (/^[[{]/.test(head)) {
    const data = JSON.parse(head);
    const list = Array.isArray(data) ? data : data.papers || data.results;
    if (!Array.isArray(list)) throw new Error('JSON 里没有论文列表');
    return list.map((p, i) => ({
      id: String(p.id || p.forum || i + 1), title: squash(String(p.title || p.name || '')),
      authors: (Array.isArray(p.authors) ? p.authors : String(p.authors || '').split(/,\s*|;\s*/)).map(a => squash(String(a?.fullname || a?.name || a || ''))).filter(Boolean),
      venue: String(p.venue || '录用'), abstract_en: squash(String(p.abstract_en || p.abstract || '')), abstract_zh: p.abstract_zh || '',
      pdf_url: link(p.pdf_url || p.pdf), page_url: link(p.page_url || p.url),
    })).filter(p => p.title);
  }
  if (head.includes('@')) return readBib(head).map(({ key, url, ...p }) => ({ id: key, ...p, pdf_url: link(p.pdf_url), venue: '录用', page_url: link(url) }));
  throw new Error('认不出这个文件，请使用 .bib、.json 或 ACL Anthology 的 .xml');
}
// 文件内容不可信：链接只接受 http(s)
const link = u => (/^https?:\/\//i.test(u || '') ? String(u) : '');

module.exports = { SOURCES, readFile };
