// 在线版本（Vercel）的后台接口：/api/desk/<动作>。逻辑与本机相同，见 server/desk.js。
const { handle } = require('../../server/desk');

module.exports = async (req, res) => {
  const { do: name, ...query } = req.query;
  let body;
  try { body = req.body; } catch { return res.status(400).json({ error: '内容格式不对' }); }
  const out = await handle({
    method: req.method, do: String(name || ''), query, body, headers: req.headers,
    ip: String(req.headers['x-real-ip'] || ''), local: false, https: true,
  });
  if (out.cookie) res.setHeader('Set-Cookie', out.cookie);
  res.setHeader('Cache-Control', out.cache);
  res.status(out.status).json(out.data);
};
