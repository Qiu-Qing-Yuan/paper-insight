// 后台数据的存放处，两种后端接口相同：
// - 本机：data/desk/ 下的文件（不进 git）
// - 在线：Redis 的 REST 接口（Vercel 上接入 Upstash 后会自动带上 KV_REST_API_URL / KV_REST_API_TOKEN）。
//   在线函数没有能长期保存文件的磁盘，没接 Redis 时后台不可用，网站其余部分不受影响。

const fs = require('fs');
const path = require('path');
const { get } = require('./net');

try { process.loadEnvFile(path.resolve(__dirname, '..', '.env')); } catch { /* 没有 .env 也能用 */ }

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

// ===== Redis =====
function redis() {
  const PRE = 'pi:';
  async function run(...cmds) {
    const r = await get(`${URL_.replace(/\/+$/, '')}/pipeline`, {
      method: 'POST', timeout: 15000, tries: 2,
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmds),
    });
    if (r.status !== 200) throw new Error(r.status === 401 ? '存储拒绝了令牌' : `存储返回 ${r.status}`);
    return JSON.parse(r.text).map(x => { if (x.error) throw new Error(x.error); return x.result; });
  }
  const pairs = list => { const o = {}; for (let i = 0; i < list.length; i += 2) o[list[i]] = list[i + 1]; return o; };
  return {
    kind: 'redis',
    get: async k => (await run(['GET', PRE + k]))[0],
    set: async (k, v, { ttl, nx } = {}) => (await run(['SET', PRE + k, v, ...(ttl ? ['EX', ttl] : []), ...(nx ? ['NX'] : [])]))[0] === 'OK',
    del: async k => { await run(['DEL', PRE + k]); },
    push: async (k, line, ttl) => (await run(['RPUSH', PRE + k, line], ['EXPIRE', PRE + k, ttl]))[0],
    lists: async ks => (ks.length ? run(...ks.map(k => ['LRANGE', PRE + k, 0, -1])) : []),
    hall: async k => pairs((await run(['HGETALL', PRE + k]))[0] || []),
    hset: async (k, f, v) => { await run(['HSET', PRE + k, f, v]); },
    hdel: async (k, f) => { await run(['HDEL', PRE + k, f]); },
    incr: async (k, ttl) => (await run(['INCR', PRE + k], ['EXPIRE', PRE + k, ttl, 'NX']))[0],
  };
}

// ===== 文件 =====
function files() {
  const DIR = process.env.PAPER_DESK_DIR ? path.resolve(process.env.PAPER_DESK_DIR) : path.join(__dirname, '..', 'data', 'desk');
  const at = (k, ext) => path.join(DIR, k.replace(/[^\w.-]/g, '_') + ext);
  const memory = new Map(); // 带有效期的值和计数，重启后清零即可
  const parsed = new Map();
  const live = k => { const m = memory.get(k); if (m && m.until < Date.now()) { memory.delete(k); return undefined; } return m; };
  /** 先写临时文件再改名，中途断电不会留下半个文件 */
  const write = (file, text) => {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  };
  const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
  const table = k => JSON.parse(read(at(k, '.json')) || '{}');
  const lines = file => {
    const st = fs.statSync(file, { throwIfNoEntry: false });
    if (!st) return [];
    const hit = parsed.get(file);
    if (hit && hit.size === st.size && hit.time === st.mtimeMs) return hit.list;
    const list = read(file).split('\n').filter(Boolean);
    parsed.set(file, { size: st.size, time: st.mtimeMs, list });
    return list;
  };
  return {
    kind: 'file',
    get: async k => live(k)?.value ?? read(at(k, '.txt')),
    async set(k, v, { ttl, nx } = {}) {
      if (nx && (live(k) || (!ttl && fs.existsSync(at(k, '.txt'))))) return false;
      if (ttl) memory.set(k, { value: v, until: Date.now() + ttl * 1000 });
      else write(at(k, '.txt'), v);
      return true;
    },
    async del(k) { memory.delete(k); for (const ext of ['.txt', '.json', '.jsonl']) fs.rmSync(at(k, ext), { force: true }); },
    async push(k, line) {
      const file = at(k, '.jsonl');
      fs.mkdirSync(DIR, { recursive: true });
      fs.appendFileSync(file, line + '\n', { mode: 0o600 });
      return Math.round(fs.statSync(file).size / 90); // 大致的行数，只用来判断是否写得太多
    },
    lists: async ks => ks.map(k => lines(at(k, '.jsonl'))),
    hall: async k => table(k),
    async hset(k, f, v) { write(at(k, '.json'), JSON.stringify({ ...table(k), [f]: v })); },
    async hdel(k, f) { const t = table(k); delete t[f]; write(at(k, '.json'), JSON.stringify(t)); },
    async incr(k, ttl) {
      const m = live(k) || { value: 0, until: Date.now() + ttl * 1000 };
      m.value++;
      memory.set(k, m);
      return m.value;
    },
  };
}

/** 在线函数里没有 Redis 时返回 null */
module.exports = URL_ && TOKEN ? redis() : process.env.VERCEL ? null : files();
