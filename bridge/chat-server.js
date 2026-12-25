/**
 * chat-server.js —— 把 CodeBuddy CLI 伪装成 OpenAI 兼容的对话接口，给 AstrBot 当模型用。
 *
 * 端点：
 *   POST /v1/chat/completions   （支持 stream:true 的 SSE 分块）
 *   GET  /v1/models
 *   GET  /health
 *
 * 设计取舍（都是实测出来的）：
 *   1) CLI 每次是独立进程、没有多轮上下文 → 由本服务把 system + 历史拼成一段 prompt 再交给它
 *   2) AstrBot 会带 tools 字段，这里直接忽略：CLI 不认 OpenAI 的 function calling
 *   3) 单次 7-30 秒，AstrBot 的 provider timeout 要开到 120 以上
 *   4) 要求它「只输出正文」，避免它把执行过程、代码块、思考都吐出来
 *   5) 图片：CLI 的 Read 工具能看真图（2026-12-11 实测：图里写 7391，它读出来就是 7391）。
 *      所以把 OpenAI 的 image_url 落盘成临时文件，让 CLI 用 Read 打开——这是 workbuddy 唯一的视觉通道。
 */

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const bridge = require('./bridge');

const LOG_FILE = path.join(__dirname, 'chat.log');
function log(msg) {
  const line = '[' + new Date().toISOString() + '] ' + msg;
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch (_) {}
  try { console.log(line); } catch (_) {}
}

const PORT = Number(process.env.WB_CHAT_PORT || 8933);
const HOST = process.env.WB_CHAT_HOST || '0.0.0.0';
const TOKEN = process.env.WB_CHAT_TOKEN || '';
const DEFAULT_TIMEOUT = Number(process.env.WB_CHAT_TIMEOUT || 300); // 秒：长提示词（百万字例文/整章正文）要留足时间，以前 110 秒会被当超时杀掉
const MODEL_NAME = process.env.WB_CHAT_MODEL || 'workbuddy';

function authOk(req) {
  if (!TOKEN) return true;
  const h = req.headers['authorization'] || '';
  return h === 'Bearer ' + TOKEN || h === TOKEN;
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

const EXT_BY_MIME = {
  'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png',
  'image/gif': '.gif', 'image/webp': '.webp', 'image/bmp': '.bmp',
};

/** 从 OpenAI messages 里挑出图片，返回 [{mime, data|url}] */
function extractImages(messages) {
  const out = [];
  for (const m of messages || []) {
    if (!m || !Array.isArray(m.content)) continue;
    for (const p of m.content) {
      if (!p || typeof p !== 'object') continue;
      const t = p.type;
      if (t === 'image_url' && p.image_url) {
        out.push(typeof p.image_url === 'string' ? { url: p.image_url } : p.image_url);
      } else if (t === 'input_image' && (p.image_url || p.url)) {
        out.push(typeof p.image_url === 'string' ? { url: p.image_url } : (p.image_url || { url: p.url }));
      } else if (t === 'image') {
        if (typeof p.data === 'string') out.push({ url: p.data });
        else if (typeof p.url === 'string') out.push({ url: p.url });
      }
    }
  }
  return out;
}

/** 把图片写成临时文件，返回 {dir, files:[绝对路径]} */
function dumpImages(images) {
  if (!images.length) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-img-'));
  const files = [];
  images.forEach((img, i) => {
    const url = String((img && img.url) || '');
    let buf = null;
    let mime = 'image/jpeg';
    const m = url.match(/^data:([^;,]+);base64,(.*)$/s);
    if (m) {
      mime = m[1].toLowerCase();
      buf = Buffer.from(m[2], 'base64');
    } else if (/^https?:\/\//i.test(url)) {
      // 外链图片：这里不阻塞下载，交给下面的同步请求处理不了，直接跳过并告知
      return;
    } else if (url) {
      buf = Buffer.from(url, 'base64');
    }
    if (!buf || !buf.length) return;
    const f = path.join(dir, 'img' + (i + 1) + (EXT_BY_MIME[mime] || '.jpg'));
    try { fs.writeFileSync(f, buf); files.push(f); } catch (_) {}
  });
  if (!files.length) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
    return null;
  }
  return { dir, files };
}

/** 把 OpenAI 的 messages 摊平成一段给 CLI 的指令 */
function buildPrompt(messages, imageFiles) {
  const sys = [];
  const turns = [];
  for (const m of messages || []) {
    const role = m && m.role;
    const content =
      typeof m.content === 'string'
        ? m.content
        : Array.isArray(m.content)
          ? m.content.filter((p) => p && p.type === 'text').map((p) => p.text).join('\n')
          : '';
    if (!content || !content.trim()) continue;
    if (role === 'system') sys.push(content.trim());
    else if (role === 'assistant') turns.push('【你之前的回答】' + content.trim());
    else turns.push('【用户】' + content.trim());
  }

  const parts = [
    '你是一个对话助手，直接用中文回答用户最后一条消息。',
    '硬性要求：只输出回复正文，不要输出思考过程、不要输出代码块、不要读写或修改任何文件、不要执行命令、不要提到自己是 CLI。',
  ];
  if (sys.length) parts.push('系统设定（必须遵守）：\n' + sys.join('\n'));
  if (turns.length > 1) parts.push('对话历史（供你理解上下文）：\n' + turns.slice(0, -1).join('\n'));
  parts.push('用户最后一条消息：\n' + (turns.length ? turns[turns.length - 1].replace(/^【用户】/, '') : '（空）'));
  if (imageFiles && imageFiles.length) {
    parts.push(
      '本次消息附带 ' + imageFiles.length + ' 张图片，就在当前工作目录下：\n'
      + imageFiles.map((f) => '- ' + path.basename(f)).join('\n')
      + '\n必须先用 Read 工具逐张打开看过，再回答问题；看不到内容就直说看不到，禁止凭空猜图里有什么。'
    );
  }
  parts.push('现在直接给出你的回复：');
  return parts.join('\n\n');
}

async function complete(messages, timeoutSec, model) {
  const images = extractImages(messages);
  const dumped = dumpImages(images);
  try {
    const prompt = buildPrompt(messages, dumped ? dumped.files : null);
    // 有图时把 cwd 设到图片目录，Read 才不会因为越界被拦
    const r = await bridge.ask(prompt, { timeoutSec, cwd: dumped ? dumped.dir : undefined, model });
    if (!r || !r.ok) {
      const err = (r && r.error) || '调用 WorkBuddy 失败';
      const e = new Error(err);
      e.rateLimited = Boolean(r && r.rateLimited);
      e.resetAt = (r && r.resetAt) || '';
      throw e;
    }
    let text = (r.output || '').trim();
    // 去掉 CLI 偶尔包上的代码围栏
    const fence = text.match(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/);
    if (fence) text = fence[1].trim();
    return { text, ms: r.ms, images: dumped ? dumped.files.length : 0 };
  } finally {
    if (dumped) {
      try { fs.rmSync(dumped.dir, { recursive: true, force: true }); } catch (_) {}
    }
  }
}

function chunkText(text, size) {
  const out = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out.length ? out : [''];
}

const server = http.createServer(async (req, res) => {
  const url = (req.url || '').split('?')[0];

  if (req.method === 'GET' && (url === '/health' || url === '/')) {
    // 带登录态和 CLI 信息，供云服务器上的看守判断「是不是需要重新登录」
    let st = null;
    try { st = bridge.status(); } catch (_) {}
    return json(res, 200, {
      ok: true,
      ready: Boolean(st && st.ready),
      logged_in: Boolean(st && st.login && st.login.loggedIn),
      cli: (st && st.backend && st.backend.executable) || '',
      model: MODEL_NAME,
      vision: true,
      port: PORT,
    });
  }

  if (req.method === 'GET' && url === '/v1/models') {
    const now = Math.floor(Date.now() / 1000);
    const list = [{ id: MODEL_NAME, object: 'model', created: now, owned_by: 'workbuddy' }];
    for (const id of bridge.CLI_MODELS || []) {
      // 付费档（-paid / -pay）不对外暴露，防止误选扣费；手填仍可用
      if (/-paid$|-pay$/.test(id)) continue;
      list.push({ id, object: 'model', created: now, owned_by: 'codebuddy-cli' });
    }
    return json(res, 200, { object: 'list', data: list });
  }

  if (req.method !== 'POST' || url !== '/v1/chat/completions') {
    return json(res, 404, { error: { message: 'not found', type: 'invalid_request_error' } });
  }

  if (!authOk(req)) {
    return json(res, 401, { error: { message: 'invalid api key', type: 'authentication_error' } });
  }

  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', async () => {
    let payload;
    try {
      payload = JSON.parse(body || '{}');
    } catch (_) {
      return json(res, 400, { error: { message: 'invalid json', type: 'invalid_request_error' } });
    }
    const messages = payload.messages || [];
    const stream = Boolean(payload.stream);
    const wantModel = String(payload.model == null ? '' : payload.model).trim() || MODEL_NAME;
    const cliModel = bridge.resolveModel ? bridge.resolveModel(wantModel) : '';
    const echoModel = cliModel || MODEL_NAME;
    const id = 'chatcmpl-' + crypto.randomBytes(12).toString('hex');
    const created = Math.floor(Date.now() / 1000);

    let result;
    try {
      result = await complete(messages, DEFAULT_TIMEOUT, cliModel);
      log('[req] ok ' + result.ms + 'ms, model=' + echoModel + ', ' + messages.length + ' msgs, img=' + result.images + ', ' + (result.text || '').length + ' chars');
    } catch (e) {
      log('[req] fail ' + String(e.message || e));
      if (e && e.rateLimited) {
        return json(res, 429, {
          error: { message: String(e.message || e), type: 'workbuddy_rate_limited', code: 'WORKBUDDY_RATE_LIMITED', reset_at: e.resetAt || '' },
        });
      }
      return json(res, 502, {
        error: { message: String(e.message || e), type: 'workbuddy_error', code: 'WORKBUDDY_FAILED' },
      });
    }

    if (!stream) {
      return json(res, 200, {
        id,
        object: 'chat.completion',
        created,
        model: echoModel,
        choices: [{ index: 0, message: { role: 'assistant', content: result.text }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        workbuddy_ms: result.ms,
      });
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    const send = (obj) => res.write('data: ' + JSON.stringify(obj) + '\n\n');
    send({ id, object: 'chat.completion.chunk', created, model: echoModel,
      choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }] });
    for (const piece of chunkText(result.text, 24)) {
      send({ id, object: 'chat.completion.chunk', created, model: echoModel,
        choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] });
    }
    send({ id, object: 'chat.completion.chunk', created, model: echoModel,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
    res.write('data: [DONE]\n\n');
    res.end();
  });
});

server.listen(PORT, HOST, () => {
  log('[workbuddy-chat] listening on ' + HOST + ':' + PORT + ' model=' + MODEL_NAME + ' vision=on');
});
