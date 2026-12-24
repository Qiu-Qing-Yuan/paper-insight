import { reactive } from 'vue'

export interface Step { t: number; p: string; paper?: string; q?: string }
export interface Visit {
  s: string; t: number; end: number
  /** 当天的访客编号，隔天就变 */
  u: string
  src: string; host?: string
  cc: string; area?: string; at?: [number, number]; guess?: 1
  dev: string; os: string; br: string
  old?: 1
  trail: Step[]
}
export interface Message { id: string; t: number; kind: string; text: string; name: string; contact: string; at: string; paper: string; open: boolean; cc: string; dev: string; read?: boolean; shown?: boolean; gone?: boolean; star?: boolean; reply?: string; replied?: number }
export interface Me { user: string | null; ready: boolean; local: boolean; fixed: boolean; storage: 'file' | 'redis' }
export interface Settings { keepDays: number; board: boolean }

export const desk = reactive({ me: null as Me | null, unread: 0 })

/** 登录过后台的浏览器不计入访客；论文页据此显示「修改」 */
const FLAG = 'pi_admin'
export const isKeeper = () => { try { return localStorage.getItem(FLAG) === '1' } catch { return false } }
export function setKeeper(on: boolean) { try { if (on) localStorage.setItem(FLAG, '1'); else localStorage.removeItem(FLAG) } catch { /* 存储被禁用 */ } }

export class DeskError extends Error { constructor(message: string, readonly status: number) { super(message) } }

/** 调用后台接口；带 body 就是 POST */
export async function ask<T = any>(name: string, body?: object): Promise<T> {
  let r: Response
  try {
    r = await fetch(`/api/desk/${name}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)
  } catch { throw new DeskError('连不上服务器', 0) }
  // 没有后台的静态部署会返回网页
  const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : null
  if (!data) throw new DeskError('这个网站没有运行后台服务', 404)
  if (!r.ok) {
    if (r.status === 401 && desk.me?.user && name !== 'password') desk.me.user = null // 登录过期，回到登录页
    throw new DeskError(data.error || `请求失败（${r.status}）`, r.status)
  }
  return data
}

export async function whoami() {
  desk.me = await ask<Me>('me')
  setKeeper(!!desk.me.user)
  return desk.me
}
