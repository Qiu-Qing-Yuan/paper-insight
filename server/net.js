// 对外请求：超时、重试，并且认系统代理。
// Node 自带的 fetch 不理会 HTTPS_PROXY，在需要代理的网络里会一直连不上，所以这里自己建隧道。

const http = require('http');
const https = require('https');
const tls = require('tls');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const AGENT_NAME = 'paper-insight-importer/1.0';

function findProxy() {
  const env = process.env;
  const set = env.HTTPS_PROXY || env.https_proxy || env.ALL_PROXY || env.all_proxy || env.HTTP_PROXY || env.http_proxy;
  if (set) return /^https?:\/\//.test(set) ? new URL(set) : null;
  if (process.platform !== 'win32') return null;
  // Windows 上多数代理软件只改系统设置，不设环境变量
  try {
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
    const out = execFileSync('reg', ['query', key], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    if (!/ProxyEnable\s+REG_DWORD\s+0x1\b/.test(out)) return null;
    const server = (out.match(/ProxyServer\s+REG_SZ\s+(\S+)/) || [])[1] || '';
    const host = server.includes('=') ? (server.match(/https?=([^;]+)/) || [])[1] : server;
    return host ? new URL(/^https?:\/\//.test(host) ? host : `http://${host}`) : null;
  } catch {
    return null;
  }
}

class TunnelAgent extends https.Agent {
  constructor(proxy, options) {
    super(options);
    this.proxy = proxy;
  }

  createConnection(options, done) {
    const headers = { Host: `${options.host}:${options.port}` };
    if (this.proxy.username) {
      headers['Proxy-Authorization'] = 'Basic ' + Buffer.from(`${decodeURIComponent(this.proxy.username)}:${decodeURIComponent(this.proxy.password)}`).toString('base64');
    }
    const req = http.request({ host: this.proxy.hostname, port: this.proxy.port || 80, method: 'CONNECT', path: `${options.host}:${options.port}`, headers, timeout: 30000 });
    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        return done(new Error(`代理拒绝连接（${res.statusCode}）`));
      }
      const secure = tls.connect({ socket, servername: options.servername || options.host });
      secure.once('secureConnect', () => done(null, secure));
      secure.once('error', done);
    });
    req.once('timeout', () => req.destroy(new Error('连接代理超时')));
    req.once('error', done);
    req.end();
  }
}

let agent;
function getAgent() {
  if (!agent) {
    const proxy = findProxy();
    const options = { keepAlive: true, maxSockets: 8 };
    agent = proxy ? new TunnelAgent(proxy, options) : new https.Agent(options);
  }
  return agent;
}

function once(url, { method, timeout, signal, headers: extra, body: payload }, hops = 0) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('已取消'));
    // 明文地址只会是用户自己配置的本机服务（例如本地大模型），不走代理
    const plain = String(url).startsWith('http:');
    const req = (plain ? http : https).request(url, { method, agent: plain ? undefined : getAgent(), headers: { 'User-Agent': AGENT_NAME, 'Accept-Encoding': 'gzip, br', ...extra } }, res => {
      const { statusCode: status, headers } = res;
      if (status >= 300 && status < 400 && headers.location && hops < 5) {
        res.resume();
        return finish(() => resolve(once(new URL(headers.location, url), { method, timeout, signal, headers: extra, body: payload }, hops + 1)));
      }
      if (method === 'HEAD') {
        res.resume();
        return finish(() => resolve({ status, headers, text: '' }));
      }
      const parts = [];
      const body = { gzip: () => res.pipe(zlib.createGunzip()), br: () => res.pipe(zlib.createBrotliDecompress()) }[headers['content-encoding']]?.() || res;
      body.on('data', d => parts.push(d));
      body.on('end', () => finish(() => resolve({ status, headers, text: Buffer.concat(parts).toString('utf8') })));
      body.on('error', e => finish(() => reject(e)));
      res.on('error', e => finish(() => reject(e)));
    });
    const timer = setTimeout(() => req.destroy(new Error('请求超时')), timeout);
    const abort = () => req.destroy(new Error('已取消'));
    const finish = fn => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      fn();
    };
    signal?.addEventListener('abort', abort, { once: true });
    req.on('error', e => finish(() => reject(e)));
    req.end(payload);
  });
}

const wait = ms => new Promise(r => setTimeout(r, ms));

/** 取一个网址。404 等明确的回答原样返回；断线、超时、429 和 5xx 会隔一会儿再试 */
async function get(url, { method = 'GET', timeout = 90000, tries = 4, signal, headers, body } = {}) {
  let last;
  for (let k = 0; k < tries; k++) {
    if (k) await wait(800 * 2 ** k);
    try {
      const res = await once(url, { method, timeout, signal, headers, body });
      if (res.status !== 429 && res.status < 500) return res;
      last = new Error(`${new URL(url).host} 返回 ${res.status}`);
      last.status = res.status;
    } catch (e) {
      if (signal?.aborted) throw new Error('已取消');
      last = e;
    }
  }
  throw last;
}

module.exports = { get, wait };
