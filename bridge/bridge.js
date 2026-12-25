/**
 * bridge.js —— WorkBuddy / CodeBuddy 后端的唯一调用实现，stdio 与 HTTP 两个 server 共用。
 *
 * 这个文件里的坑都是实测踩出来的，改之前请读 README：
 *   1) npm 在 Windows 生成的 .cmd 垫片不能被 spawn 直接跑（EINVAL）→ 优先定位包内 JS 入口交给 node
 *   2) prompt 走 stdin，不走命令行参数（长文本 + 引号在 cmd 下会被转义弄坏）
 *   3) 未登录时 CLI 是「退出码 0 + stderr 提示」，必须按文案识别，不能只看退出码
 *   4) cwd 不存在时要提前挡下来，否则 spawn 报的错很难懂
 *   5) 返回值里不能留 undefined（DSH 的 lossless JSON 校验会整条拒绝）
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const CLI_NAMES = ['codebuddy', 'buddy'];

function which(cmd) {
  const exts = ['.exe', '.cmd', '.bat', ''];
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const d of dirs) {
    for (const ext of exts) {
      const p = path.join(d, cmd + ext);
      try {
        if (fs.statSync(p).isFile()) return p;
      } catch (_) {}
    }
  }
  return null;
}

// 固定安装位置：不依赖 PATH 是否已刷新（服务被计划任务/资源管理器拉起时环境变量可能是旧的）
function cliCandidates() {
  const bin = path.join(os.homedir(), '.codebuddy-cli', 'node_modules', '.bin');
  return [path.join(bin, 'codebuddy.cmd'), path.join(bin, 'codebuddy.exe'), path.join(bin, 'codebuddy')];
}

function findCli() {
  const explicit = process.env.CODEBUDDY_CLI;
  if (explicit && fs.existsSync(explicit)) return explicit;
  for (const p of cliCandidates()) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (_) {}
  }
  for (const n of CLI_NAMES) {
    const hit = which(n);
    if (hit) return hit;
  }
  return null;
}

function resolveInvocation(cli) {
  const lower = cli.toLowerCase();
  if (lower.endsWith('.cmd') || lower.endsWith('.bat')) {
    const js = path.resolve(path.dirname(cli), '..', '@tencent-ai', 'codebuddy-code', 'bin', 'codebuddy');
    if (fs.existsSync(js)) return { cmd: process.execPath, args: [js], shell: false };
    return { cmd: cli, args: [], shell: true };
  }
  return { cmd: cli, args: [], shell: false };
}

function workbuddyAppPath() {
  const candidates = [
    'D:\\WorekBuudy\\WorkBuddy\\WorkBuddy.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'WorkBuddy', 'WorkBuddy.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'CodeBuddy', 'CodeBuddy.exe'),
    path.join(process.env.ProgramFiles || '', 'WorkBuddy', 'WorkBuddy.exe'),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (_) {}
  }
  return null;
}

function workbuddyRunning() {
  try {
    const r = spawnSync('tasklist', ['/FI', 'IMAGENAME eq WorkBuddy.exe', '/NH'], {
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
    });
    return (r.stdout || '').toLowerCase().includes('workbuddy.exe');
  } catch (_) {
    return false;
  }
}

function loginState() {
  const file = path.join(os.homedir(), '.codebuddy', 'user-state.json');
  try {
    const st = fs.statSync(file);
    return { loggedIn: true, stateFile: file, updatedAt: st.mtime.toISOString() };
  } catch (_) {
    return { loggedIn: false, stateFile: file, hint: '在终端运行 codebuddy 并用 /login 登录（选 Chinese Site）' };
  }
}

/**
 * 限流识别：CLI 被限流时是「退出码 0 + stdout 为空 + stderr 写 429 文案」，
 * 以前会被当成「没有返回任何内容」，看不出真实原因。这里按文案认出来，
 * 并把重置时间一起带给调用方。
 */
function rateLimitInfo(text) {
  const s = String(text || '');
  if (!/429|频率限制|使用量已超出|rate limit|too many requests|quota exceeded/i.test(s)) return null;
  const m = s.match(/将在\s*([0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:[0-9]{2}(?::[0-9]{2})?)/);
  return { resetAt: m ? m[1].replace('T', ' ') : '', raw: s.replace(/\s+/g, ' ').trim().slice(0, 200) };
}

/** 给用户看的错误文案：把 CLI 的 stderr 摘要附上，避免「空内容」这种没头没脑的报错 */
function brief(stderr, limit) {
  const s = String(stderr || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const n = limit || 160;
  return s.length > n ? s.slice(0, n) + '…' : s;
}

// 去掉 undefined / NaN，保证结果一定能无损转 JSON
function jsonSafe(value) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (_) {
    return { ok: false, error: '结果无法序列化成 JSON' };
  }
}

function status() {
  const cli = findCli();
  const httpUrl = process.env.WORKBUDDY_API_URL;
  const httpReady = Boolean(process.env.CODEBUDDY_API_KEY && httpUrl);
  return jsonSafe({
    ready: Boolean(cli) || httpReady,
    backend: cli
      ? { kind: 'cli', executable: cli, note: '桥接走 CLI，不需要 WorkBuddy 桌面客户端参与' }
      : httpReady
        ? { kind: 'http', url: httpUrl }
        : { kind: 'none', hint: '装 CodeBuddy CLI 并登录，或配置 CODEBUDDY_API_KEY + WORKBUDDY_API_URL' },
    login: loginState(),
    workbuddyClient: {
      running: workbuddyRunning(),
      installPath: workbuddyAppPath() || '未找到',
      note: '桌面客户端开没开不影响桥接',
    },
    credentials: {
      CODEBUDDY_CLI: process.env.CODEBUDDY_CLI || '未设置',
      CODEBUDDY_API_KEY: process.env.CODEBUDDY_API_KEY ? '已设置' : '未设置',
      WORKBUDDY_API_URL: httpUrl || '未设置',
    },
    host: { node: process.version, platform: `${process.platform}/${process.arch}`, home: os.homedir() },
  });
}

/**
 * CLI 支持的模型 ID（来源：codebuddy --help 的 --model 说明，2026-12-25 核对）。
 * 桥接不做二次推断：这里列的就是 CLI 认的，列不出来的传下去 CLI 会自己报错。
 * 第一个是「不带 --model」的默认 Auto 行为，用 workbuddy 这个名字对外暴露。
 */
const CLI_MODELS = [
  'hy4std',
  'hy4.1-flash',
  'hy4.1-flash-paid',
  'minimax-m4',
  'minimax-m4-highspeed',
  'minimax-m3.1-flash',
  'minimax-m3-pay',
  'qwen4-max',
  'deepseek-v4.1-flash',
  'deepseek-v4-pro',
  'kimi-k3.2-flash',
  'kimi-k3.1-pro',
  'kimi-k3.1-pro-highspeed',
  'kimi-k3-2',
  'kimi-k2.8-preview',
  'glm-5.4',
  'glm-5.3',
  'glm-5.3-flash',
  'glm-5.3-flashx',
  'glm-5.2',
  'space-bunny',
  'step-5',
  'mimo-v2.6-pro',
];

/** 请求里的模型名 → CLI 的 --model 值；不认识或留空时返回 ''（= 走 CLI 默认 Auto） */
function resolveModel(name) {
  const raw = String(name == null ? '' : name).trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (lower === 'workbuddy' || lower === 'auto' || lower === 'default') return '';
  const hit = CLI_MODELS.find((m) => m.toLowerCase() === lower);
  if (hit) return hit;
  // 允许带前缀写法（如 workbuddy/glm-5.4）
  const tail = lower.includes('/') ? lower.slice(lower.lastIndexOf('/') + 1) : '';
  if (tail) {
    const hit2 = CLI_MODELS.find((m) => m.toLowerCase() === tail);
    if (hit2) return hit2;
  }
  return '';
}

function runCli(cli, prompt, cwd, timeoutMs, signal, model) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    if (cwd && !fs.existsSync(cwd)) {
      resolve({
        ok: false,
        ms: Date.now() - t0,
        error: `cwd 不存在：${cwd}。请传一个真实存在的目录，或者不传 cwd。`,
      });
      return;
    }
    const inv = resolveInvocation(cli);
    let child;
    try {
      const permMode = process.env.CODEBUDDY_PERMISSION_MODE || 'acceptEdits';
      const modelArgs = model ? ['--model', model] : [];
      child = spawn(inv.cmd, [...inv.args, ...modelArgs, '-p', '--permission-mode', permMode], {
        cwd: cwd || process.cwd(),
        windowsHide: true,
        env: process.env,
        ...(inv.shell ? { shell: true } : {}),
      });
    } catch (e) {
      resolve({ ok: false, ms: Date.now() - t0, error: `无法启动 ${cli}: ${e.message}` });
      return;
    }

    let out = '';
    let err = '';
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ms: Date.now() - t0, ...result });
    };

    try {
      child.stdin.write(prompt);
      child.stdin.end();
    } catch (_) {}

    const timer = setTimeout(() => {
      try { child.kill(); } catch (_) {}
      finish({ ok: false, error: `执行超时（>${Math.round(timeoutMs / 1000)}s），已终止子进程` });
    }, timeoutMs);

    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', () => {
        try { child.kill(); } catch (_) {}
        finish({ ok: false, error: '调用被取消' });
      });
    }

    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => finish({ ok: false, error: `无法启动 ${cli}: ${e.message}` }));
    child.on('close', (code) => {
      const combined = `${out}\n${err}`;
      if (/Authentication required|use \/login|not logged in|未登录/i.test(combined)) {
        finish({
          ok: false,
          error: 'CodeBuddy CLI 还没登录：在终端跑 codebuddy，进去后输入 /login，用你自己的账号登录。',
          stderr: err.trim() || null,
        });
        return;
      }
      /* 限流优先判：退出码是 0、stdout 空，以前会被误报成「没有返回任何内容」 */
      const rl = rateLimitInfo(combined);
      if (rl) {
        finish({
          ok: false,
          error:
            'WorkBuddy 调用被限流（使用量超出频率限制）'
            + (rl.resetAt ? '，官方提示 ' + rl.resetAt + ' 左右重置' : '')
            + '。恢复前请等一会儿再试，或在设置里换一个模型；这不是软件故障。',
          rateLimited: true,
          resetAt: rl.resetAt || null,
          stderr: err.trim() || null,
        });
        return;
      }
      if (code === 0 && out.trim()) {
        finish({ ok: true, output: out.trim() });
        return;
      }
      if (code === 0) {
        const hint = brief(err);
        finish({
          ok: false,
          error: hint ? 'CLI 没有返回内容（' + hint + '）' : 'CLI 没有返回任何内容，也没有报错信息：可稍后重试，或检查 CLI 是否正常。',
          stderr: err.trim() || null,
        });
        return;
      }
      finish({
        ok: false,
        error: `子进程退出码 ${code}` + (brief(err) ? '：' + brief(err) : ''),
        stderr: err.trim() || null,
        stdout: out.trim() || null,
      });
    });
  });
}

async function ask(prompt, options) {
  const opts = options || {};
  const timeoutMs = Math.max(30, Number(opts.timeoutSec) || 300) * 1000;
  const cwd = typeof opts.cwd === 'string' && opts.cwd ? opts.cwd : undefined;
  const model = resolveModel(opts.model);

  const cli = findCli();
  if (cli) {
    const r = await runCli(cli, prompt, cwd, timeoutMs, opts.signal, model);
    return jsonSafe({
      backend: 'cli',
      model: model || 'auto',
      ...(r.ok
        ? { ok: true, output: r.output, ms: r.ms }
        : { ok: false, error: r.error, rateLimited: Boolean(r.rateLimited), resetAt: r.resetAt, stderr: r.stderr, stdout: r.stdout, ms: r.ms }),
    });
  }

  const key = process.env.CODEBUDDY_API_KEY;
  const url = process.env.WORKBUDDY_API_URL;
  if (key && url) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ prompt, ...(cwd ? { cwd } : {}) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await resp.text();
      return jsonSafe({ backend: 'http', url, ok: resp.ok, status: resp.status, output: body });
    } catch (e) {
      return jsonSafe({ backend: 'http', url, ok: false, error: e.message });
    }
  }

  return jsonSafe({
    backend: 'none',
    ok: false,
    error:
      '没有可用的 WorkBuddy 后端：装 CodeBuddy CLI 并登录，或配置 CODEBUDDY_API_KEY + WORKBUDDY_API_URL。',
  });
}

/* ------------------------------------------------------------------ 工具定义 */

const TOOLS = [
  {
    name: 'workbuddy_status',
    description:
      '自检 WorkBuddy 桥接是否就绪：CLI 是否找到、登录态是否存在、凭据如何。不消耗额度，接入后先跑它。'
      + 'ready 为 true 就能直接用 workbuddy_ask；桌面客户端没开着不算故障。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: true },
  },
  {
    name: 'workbuddy_ask',
    description:
      '把一条完整指令交给 WorkBuddy / CodeBuddy 执行并返回文本结果。'
      + '适合改稿、质检、批量处理、生成文档这类重活。参数：{"prompt": "指令全文"}，可选 cwd、timeout_sec。'
      + '注意：每次调用是独立进程、没有多轮上下文，prompt 里要把必要信息写全；单次通常要 10-60 秒。',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { description: '要执行的完整指令全文（字符串）。' },
        cwd: { description: '可选，真实存在的工作目录绝对路径。' },
        timeout_sec: { description: '可选，超时秒数，默认 300。' },
      },
      additionalProperties: true,
    },
  },
];

function pickPrompt(args) {
  if (typeof args === 'string') {
    const raw = args.trim();
    if (raw.startsWith('{')) {
      try { return pickPrompt(JSON.parse(raw)); } catch (_) {}
    }
    return raw;
  }
  if (!args || typeof args !== 'object') return '';
  for (const key of ['prompt', 'instruction', 'task', 'text', 'command', 'content', 'input', 'query']) {
    if (typeof args[key] === 'string' && args[key].trim()) return args[key];
  }
  const strs = Object.values(args).filter((v) => typeof v === 'string' && v.trim());
  return strs.length === 1 ? strs[0] : '';
}

async function callTool(name, args) {
  if (name === 'workbuddy_status') {
    return { ok: true, value: status() };
  }
  if (name === 'workbuddy_ask') {
    const prompt = pickPrompt(args);
    if (!prompt.trim()) {
      return {
        ok: false,
        value: { ok: false, error: 'prompt 不能为空。调用格式：{"prompt": "指令全文"}' },
      };
    }
    const r = await ask(prompt, {
      cwd: args && typeof args === 'object' ? args.cwd : undefined,
      timeoutSec: args && typeof args === 'object' ? args.timeout_sec : undefined,
    });
    return { ok: Boolean(r.ok), value: r };
  }
  return { ok: false, value: { ok: false, error: `未知工具: ${name}` } };
}

module.exports = {
  TOOLS,
  status,
  ask,
  callTool,
  findCli,
  workbuddyAppPath,
  loginState,
  jsonSafe,
  CLI_MODELS,
  resolveModel,
  PROTOCOL_VERSION: '2025-06-18',
  SERVER_INFO: { name: 'workbuddy-bridge', version: '0.2.0' },
};
