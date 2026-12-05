/**
 * dsh-session-open —— 「开始键」的宿主工具面
 *
 * 做什么：给 agent 一件工具 `session_open`，在**指定工作区**里开一个新会话，并把第一句投进去。
 *   走的是 web 宿主自己的 remote API（`/api/<ns>/<method>`，cookie 与信封照宿主当前启用的那套）。
 *
 * 为什么必须由宿主给：这条要一个进程能 ① spawn 出 node ② 连上 127.0.0.1:3080
 *   ③ 读到 ~/.dsh/.credentials.yaml 的 secret。agent 的工具面在沙箱里，这三件都做不到。
 *
 * 边界：
 *   · 只用 Node 内置模块；不 import 任何 DSH 包。
 *   · 只读 `~/.dsh/.credentials.yaml` 里的一个 secret，不写它。
 *   · 只允许在 allowedRoots 之下的目录开（默认＝当前工作目录；可在 config 里加根）。
 *   · 每次调用现造 1 小时 cookie；不落任何凭据到盘。
 */

import { readFileSync } from 'node:fs';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const DEFAULTS = {
  host: '127.0.0.1:3080',
  defaultWorkspace: process.cwd(),
  defaultPreset: 'default',
  allowedRoots: [process.cwd()],
  headerPrefix: '〔信道：自起',
  timeoutMs: 20000,
};

const B64 = (buf) => Buffer.from(buf).toString('base64url');
const sha256 = (s) => createHash('sha256').update(s).digest();

const cache = new Map();

function credentials(host) {
  if (cache.has(host)) return cache.get(host);
  const p = join(homedir(), '.dsh', '.credentials.yaml');
  const text = readFileSync(p, 'utf8');
  const m = /records:\s*([\s\S]*)$/m.exec(text);
  const body = m ? m[1] : text;
  const recordKey = 'client-connection/browser-session';
  const idx = body.indexOf(recordKey);
  const secret =
    /\bsecret:\s*["']?([A-Za-z0-9+/=_-]{16,})["']?/.exec(idx >= 0 ? body.slice(idx) : body)?.[1] ??
    /\bsecret:\s*["']?([A-Za-z0-9+/=_-]{16,})["']?/.exec(body)?.[1];
  if (!secret) throw new Error('在 .credentials.yaml 里找不到 secret（形态可能变了，请重新量）');
  const key = Buffer.from(secret, 'base64url');
  if (key.byteLength !== 32) throw new Error(`secret 解出来是 ${key.byteLength} 字节，预期 32（形态可能变了）`);
  const value = { key };
  cache.set(host, value);
  return value;
}

function cookieFor(host) {
  const { key } = credentials(host);
  const authority = new URL('http://' + host).host;
  const name = 'dsh-auth-' + B64(sha256(authority));
  const now = Date.now();
  const payload = { version: 1, authority, issuedAt: now, expiresAt: now + 60 * 60 * 1000 };
  const body = B64(JSON.stringify(payload));
  const sig = B64(createHmac('sha256', key).update(body).digest());
  return { name, value: `v1.${body}.${sig}`, authority };
}

async function call(host, method, argsObj, timeoutMs) {
  const { name, value, authority } = cookieFor(host);
  const rpcId = 'tool-' + randomUUID();
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(`http://${authority}/api/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `${name}=${value}` },
      body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args: argsObj } }),
      signal: ac.signal,
    });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* 非 JSON 就留 null */ }
    const error = json?.result?.ok === false ? json.result.error : undefined;
    return { status: r.status, json, text, error };
  } finally {
    clearTimeout(t);
  }
}

function describeFailure(step, r) {
  const code = r.error?.code ?? '';
  const msg = r.error?.message ?? String(r.text ?? '').slice(0, 300);
  return new Error(`${step} 失败：status=${r.status} ${code ? code + ' ' : ''}${msg}`);
}

function underRoots(path, roots) {
  const p = resolve(path).replace(/\//g, '\\').toLowerCase().replace(/\\+$/, '');
  return roots.some((root) => {
    const r = resolve(root).replace(/\//g, '\\').toLowerCase().replace(/\\+$/, '');
    return p === r || p.startsWith(r + '\\');
  });
}

/**
 * 开一个会话并（可选）投第一句。
 * @param {{workspace?: string, prompt?: string, preset?: string}} args
 * @param {typeof DEFAULTS} opts
 */
export async function openSession(args = {}, opts = DEFAULTS) {
  const workspace = resolve(args.workspace ?? opts.defaultWorkspace);
  const preset = args.preset ?? opts.defaultPreset;
  const prompt = String(args.prompt ?? '').trim();
  const at = new Date().toISOString();

  if (!underRoots(workspace, opts.allowedRoots)) {
    throw new Error(`拒绝：工作区 ${workspace} 不在允许范围（${opts.allowedRoots.join(' ／ ')}）`);
  }

  const w = await call(opts.host, 'workspace/create', { request: { path: workspace } }, opts.timeoutMs);
  if (w.status !== 200 || w.error) throw describeFailure('workspace/create', w);
  const ws = w.json?.result?.value?.workspace;
  if (!ws?.workspaceId) throw new Error('workspace/create 没有返回 workspaceId');

  const c = await call(opts.host, 'session/create', { request: { workspaceId: ws.workspaceId, agentPreset: preset } }, opts.timeoutMs);
  if (c.status !== 200 || c.error) throw describeFailure('session/create', c);
  const sessionId = c.json?.result?.value?.sessionId;
  if (!sessionId) throw new Error('session/create 没有返回 sessionId');

  let prompted = false;
  if (prompt) {
    const header = `${opts.headerPrefix}·${at}〕`;
    const text = `${header}\n${prompt}\n\n现在开始，只做这件事里最小的一个动作；做完就停，在最后写一句“做到哪、下一步是谁的”。`;
    const p = await call(opts.host, 'session/prompt', {
      request: {
        requestId: 'tool-' + randomUUID(),
        sessionId,
        mode: 'queue',
        content: [{ type: 'text', text }],
      },
    }, opts.timeoutMs);
    if (p.status !== 200 || p.error) throw describeFailure('session/prompt', p);
    prompted = true;
  }

  return {
    ok: true,
    sessionId,
    workspaceId: ws.workspaceId,
    cwd: ws.path ?? workspace,
    prompted,
    at,
  };
}
