const { app, BrowserWindow, Menu, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// 关闭硬件加速：部分显卡驱动下 Electron 存在光标不渲染 / 输入法候选框异常问题，
// 写作软件以纯文本渲染为主，软件渲染无性能损耗，可规避该兼容性问题。
app.disableHardwareAcceleration();

// 开发调试用：设置该环境变量可把用户数据目录指到别处，避免动到真实书库。
if (process.env.XYWX_USERDATA) {
  try { app.setPath('userData', process.env.XYWX_USERDATA); } catch (e) { console.error('setPath userData error:', e); }
}

let mainWindow = null;

function getDataFile() {
  return path.join(app.getPath('userData'), 'works.json');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 700,
    title: '炫阅写作',
    autoHideMenuBar: true,
    backgroundColor: '#F6F3EC',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

/* ---------- 本地数据读写（存于 %APPDATA%/炫阅写作/works.json） ---------- */

ipcMain.handle('load-works', () => {
  try {
    const f = getDataFile();
    if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8');
  } catch (err) { console.error('load-works error:', err); }
  return null;
});

/* works.json 写入：合并排队 + 异步落盘 + 先写临时文件再改名，
   以前每次保存都同步写整个书库，字多了就会卡住整个窗口 */
let worksWritePending = null;
let worksWriting = false;
async function flushWorksWrite(){
  if (worksWriting) return;
  worksWriting = true;
  try {
    while (worksWritePending !== null) {
      const data = worksWritePending;
      worksWritePending = null;
      const f = getDataFile();
      await fs.promises.mkdir(path.dirname(f), { recursive: true });
      const tmp = f + ".tmp";
      await fs.promises.writeFile(tmp, data, 'utf8');
      await fs.promises.rename(tmp, f);
    }
  } catch (err) {
    console.error('save-works error:', err);
  } finally {
    worksWriting = false;
  }
}
ipcMain.handle('save-works', (_event, data) => {
  if (typeof data !== 'string') return false;
  worksWritePending = data;
  flushWorksWrite();
  return true;
});
app.on('before-quit', () => {
  if (worksWritePending === null) return;
  try {
    const f = getDataFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, worksWritePending, 'utf8');
    worksWritePending = null;
  } catch (err) { console.error('flush works error:', err); }
});

/* ---------- 导入 TXT：原生文件对话框 + 自动统计字数 ---------- */

function decodeTxt(buf) {
  try {
    const utf8 = buf.toString('utf8');
    if (!utf8.includes('\uFFFD')) return utf8;
  } catch (e) { /* 继续尝试 GBK */ }
  try {
    return new TextDecoder('gbk').decode(buf);
  } catch (e) {
    return buf.toString('utf8');
  }
}

function countWords(text) {
  const zh = text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || [];
  const en = (text.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ').match(/[A-Za-z0-9]+/g) || []);
  return zh.length + en.length;
}

ipcMain.handle('open-txt-dialog', async () => {
  try {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '导入 TXT 文稿',
      filters: [{ name: '文本文件', extensions: ['txt'] }],
      properties: ['openFile']
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const filePath = res.filePaths[0];
    const buf = fs.readFileSync(filePath);
    const content = decodeTxt(buf);
    return {
      canceled: false,
      name: path.basename(filePath, path.extname(filePath)),
      content,
      words: countWords(content)
    };
  } catch (err) {
    console.error('open-txt-dialog error:', err);
    return { canceled: true, error: err.message };
  }
});

/* ---------- 设置封面：选择图片并复制到数据目录（%APPDATA%/炫阅写作/covers/） ---------- */

ipcMain.handle('pick-cover', async () => {
  try {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择封面图片',
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }],
      properties: ['openFile']
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const src = res.filePaths[0];
    const ext = (path.extname(src) || '.png').toLowerCase().replace('.', '');
    const fileName = 'cover-' + Date.now() + '.' + ext;
    const coverDir = path.join(app.getPath('userData'), 'covers');
    fs.mkdirSync(coverDir, { recursive: true });
    const dst = path.join(coverDir, fileName);
    fs.copyFileSync(src, dst);
    return { canceled: false, url: pathToFileURL(dst).href };
  } catch (err) {
    console.error('pick-cover error:', err);
    return { canceled: true, error: err.message };
  }
});

/* ---------- 编辑器自定义字体：选择字体文件并复制到数据目录（%APPDATA%/炫阅写作/fonts/） ---------- */

ipcMain.handle('ed:pick-font', async () => {
  try {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择自定义字体文件（ttf / otf / woff / woff2）',
      filters: [{ name: '字体文件', extensions: ['ttf', 'otf', 'woff', 'woff2'] }],
      properties: ['openFile']
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const src = res.filePaths[0];
    const ext = (path.extname(src) || '.ttf').toLowerCase().replace('.', '');
    const base = path.basename(src, path.extname(src)).replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    const fontDir = path.join(app.getPath('userData'), 'fonts');
    fs.mkdirSync(fontDir, { recursive: true });
    let fileName = base + '.' + ext;
    let dst = path.join(fontDir, fileName);
    let n = 2;
    while (fs.existsSync(dst)) {
      fileName = base + '(' + n + ').' + ext;
      dst = path.join(fontDir, fileName);
      n += 1;
    }
    fs.copyFileSync(src, dst);
    return { canceled: false, name: path.basename(dst, path.extname(dst)), fileName, url: pathToFileURL(dst).href };
  } catch (err) {
    console.error('ed:pick-font error:', err);
    return { canceled: true, error: err.message };
  }
});

ipcMain.handle('ed:list-fonts', async () => {
  try {
    const fontDir = path.join(app.getPath('userData'), 'fonts');
    if (!fs.existsSync(fontDir)) return { ok: true, list: [] };
    const list = fs.readdirSync(fontDir).filter(f => /\\.(ttf|otf|woff|woff2)$/i.test(f)).map(f => {
      const abs = path.join(fontDir, f);
      return { name: path.basename(f, path.extname(f)), fileName: f, url: pathToFileURL(abs).href };
    });
    return { ok: true, list };
  } catch (err) {
    console.error('ed:list-fonts error:', err);
    return { ok: false, error: err.message, list: [] };
  }
});

/* ---------- 编辑器自定义背景：选择图片并复制到数据目录（%APPDATA%/炫阅写作/bgs/） ---------- */

ipcMain.handle('ed:pick-bg', async () => {
  try {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择背景图片（png / jpg / webp 等）',
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }],
      properties: ['openFile']
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const src = res.filePaths[0];
    const ext = (path.extname(src) || '.png').toLowerCase().replace('.', '');
    const base = path.basename(src, path.extname(src)).replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    const bgDir = path.join(app.getPath('userData'), 'bgs');
    fs.mkdirSync(bgDir, { recursive: true });
    let fileName = base + '.' + ext;
    let dst = path.join(bgDir, fileName);
    let n = 2;
    while (fs.existsSync(dst)) {
      fileName = base + '(' + n + ').' + ext;
      dst = path.join(bgDir, fileName);
      n += 1;
    }
    fs.copyFileSync(src, dst);
    return { canceled: false, name: path.basename(dst, path.extname(dst)), fileName, url: pathToFileURL(dst).href };
  } catch (err) {
    console.error('ed:pick-bg error:', err);
    return { canceled: true, error: err.message };
  }
});

ipcMain.handle('ed:list-bgs', async () => {
  try {
    const bgDir = path.join(app.getPath('userData'), 'bgs');
    if (!fs.existsSync(bgDir)) return { ok: true, list: [] };
    const list = fs.readdirSync(bgDir).filter(f => /\\.(png|jpg|jpeg|webp|bmp|gif)$/i.test(f)).map(f => {
      const abs = path.join(bgDir, f);
      return { name: path.basename(f, path.extname(f)), fileName: f, url: pathToFileURL(abs).href };
    });
    return { ok: true, list };
  } catch (err) {
    console.error('ed:list-bgs error:', err);
    return { ok: false, error: err.message, list: [] };
  }
});

/* ---------- 编辑器外观样式持久化（%APPDATA%/炫阅写作/edstyle.json） ---------- */

function getEdStyleFile() {
  return path.join(app.getPath('userData'), 'edstyle.json');
}

ipcMain.handle('ed:save-style', async (_e, style) => {
  try {
    if (typeof style !== 'object' || style === null) return false;
    fs.mkdirSync(path.dirname(getEdStyleFile()), { recursive: true });
    fs.writeFileSync(getEdStyleFile(), JSON.stringify(style), 'utf8');
    return true;
  } catch (err) {
    console.error('ed:save-style error:', err);
    return false;
  }
});

ipcMain.handle('ed:load-style', async () => {
  try {
    const f = getEdStyleFile();
    if (!fs.existsSync(f)) return { ok: true, style: {} };
    return { ok: true, style: JSON.parse(fs.readFileSync(f, 'utf8')) };
  } catch (err) {
    console.error('ed:load-style error:', err);
    return { ok: true, style: {} };
  }
});

/* ---------- 本地数据库（sql.js / SQLite WASM，%APPDATA%/炫阅写作/data/xywx.db） ---------- */

const SQL_JS_PATH = path.join(__dirname, 'vendor', 'sql-wasm.js');
const SQL_WASM_PATH = path.join(__dirname, 'vendor', 'sql-wasm.wasm');
let db = null;
let dbInitPromise = null;

function getDbPath() {
  return path.join(app.getPath('userData'), 'data', 'xywx.db');
}

function initDb() {
  if (db) return Promise.resolve(db);
  if (dbInitPromise) return dbInitPromise;
  dbInitPromise = (async () => {
    const initSqlJs = require(SQL_JS_PATH);
    const SQL = await initSqlJs({ locateFile: () => SQL_WASM_PATH });
    const dbPath = getDbPath();
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    db = fs.existsSync(dbPath) ? new SQL.Database(fs.readFileSync(dbPath)) : new SQL.Database();
    db.run('CREATE TABLE IF NOT EXISTS ai_services (' +
      'id TEXT PRIMARY KEY, name TEXT, kind TEXT, base_url TEXT, model TEXT, api_key TEXT' +
      ')');
    db.run('CREATE TABLE IF NOT EXISTS ai_conversations (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, provider TEXT, model TEXT, role TEXT,' +
      'content TEXT, book_id TEXT, chapter_id TEXT' +
      ')');
    db.run('CREATE TABLE IF NOT EXISTS ai_generations (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, provider TEXT, model TEXT, book_id TEXT,' +
      'chapter_id TEXT, mode TEXT, prompt TEXT, result TEXT' +
      ')');
    persistDb();
    return db;
  })();
  return dbInitPromise;
}

function persistDb() {
  try {
    fs.writeFileSync(getDbPath(), Buffer.from(db.export()));
  } catch (err) { console.error('persist db error:', err); }
}

function dbAll(table) {
  const stmt = db.prepare('SELECT * FROM ' + table);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

/* ---------- AI 写作：服务配置读写（sql.js） + OpenAI 兼容对话接口（main 进程 fetch） ---------- */

ipcMain.handle('ai:load-config', async () => {
  try {
    await initDb();
    return dbAll('ai_services');
  } catch (err) { console.error('ai:load-config error:', err); return []; }
});

ipcMain.handle('ai:save-config', async (_e, rows) => {
  try {
    await initDb();
    db.run('DELETE FROM ai_services');
    const stmt = db.prepare('INSERT INTO ai_services (id, name, kind, base_url, model, api_key) VALUES (?,?,?,?,?,?)');
    (rows || []).forEach(function (r) {
      stmt.run([r.id || '', r.name || '', r.kind || '', r.base_url || '', r.model || '', r.api_key || '']);
    });
    stmt.free();
    persistDb();
    return true;
  } catch (err) { console.error('ai:save-config error:', err); return false; }
});

/* 按服务协议构造请求：openai(OpenAI 兼容) / gemini(Google) / anthropic(Claude) */
function aiBuildRequest(cfg, maxTokens) {
  const kind = cfg.kind || 'openai';
  const base = String(cfg.baseUrl || '').replace(/\/+$/, '');
  const msgs = cfg.messages || [];
  if (kind === 'gemini') {
    return {
      url: base + '/models/' + encodeURIComponent(cfg.model || 'gemini-2.0-flash') + ':generateContent',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey || '' },
      body: { contents: msgs.map(m => ({ parts: [{ text: m.content || '' }] })) }
    };
  }
  if (kind === 'anthropic') {
    return {
      url: base + '/messages',
      headers: { 'Content-Type': 'application/json', 'x-api-key': cfg.apiKey || '', 'anthropic-version': '2023-06-01' },
      body: { model: cfg.model || 'claude-3-5-haiku-latest', max_tokens: maxTokens || 2048,
        messages: msgs.map(m => ({ role: (m.role === 'assistant') ? 'assistant' : 'user', content: m.content || '' })) }
    };
  }
  return {
    url: base + '/chat/completions',
    headers: { 'Content-Type': 'application/json', ...(cfg.apiKey ? { 'Authorization': 'Bearer ' + cfg.apiKey } : {}) },
    body: { model: cfg.model || '', messages: msgs, max_tokens: maxTokens, stream: false, temperature: 0.8 }
  };
}

function aiExtractText(kind, data) {
  if (kind === 'gemini') {
    const c = data.candidates && data.candidates[0] && data.candidates[0].content;
    const parts = (c && c.parts) || [];
    return parts.map(p => p.text || '').join('');
  }
  if (kind === 'anthropic') {
    const cc = data.content || [];
    return cc.map(b => b.text || '').join('');
  }
  const ch = (data.choices && data.choices[0]) || {};
  const msg = ch.message || {};
  if (typeof msg.content === 'string') return msg.content;
  /* 部分服务把正文放在 content 数组（parts）里 */
  if (Array.isArray(msg.content)) return msg.content.map(p => (p && (p.text || '')) || '').join('');
  if (typeof ch.text === 'string') return ch.text;
  return '';
}

function aiFetch(cfg, maxTokens, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const r = aiBuildRequest(cfg, maxTokens);
  return fetch(r.url, {
    method: 'POST',
    headers: r.headers,
    body: JSON.stringify(r.body),
    signal: controller.signal
  }).then(res => {
    clearTimeout(timer);
    return res;
  }).catch(err => {
    clearTimeout(timer);
    throw err;
  });
}

function aiErrMsg(err, baseUrl, timeoutMsg){
  if(err && err.name === 'AbortError') return timeoutMsg;
  var cause = (err && err.cause) || {};
  var addr = String(baseUrl || '').replace(/\/+$/, '');
  if(cause.code === 'ECONNREFUSED') return '无法连接 ' + addr + '：服务未启动或地址不对。请确认本地豆包 / DeepSeek Harness 已启动，并在设置里核对接口地址。';
  if(cause.code === 'ENOTFOUND' || cause.code === 'EAI_AGAIN') return '无法解析地址 ' + addr + '：请检查接口地址是否填写正确（云端地址请带 https://）。';
  if(cause.code === 'ETIMEDOUT') return '连接 ' + addr + ' 超时：请确认服务已启动、网络畅通。';
  var msg = (err && err.message) || String(err);
  if(msg.indexOf('fetch failed') >= 0) return '无法连接到 ' + addr + '：请确认本地服务已启动、接口地址与模型名填写正确（可在设置里点「测试连接」验证）。';
  return msg;
}

/* 本地服务探测：TCP 快速探测 host:port 是否可连（本地豆包 / DeepSeek Harness 用） */
ipcMain.handle('ai:probe', async (_e, { host, port }) => {
  return new Promise((resolve) => {
    const net = require('net');
    const sock = new net.Socket();
    let done = false;
    const finish = (ok) => { if(!done){ done = true; try{ sock.destroy(); }catch(e){} resolve(ok); } };
    sock.setTimeout(1200);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', () => finish(false));
    sock.connect(Number(port), host || '127.0.0.1');
  });
});

/* 拉取模型列表（OpenAI 兼容协议适用；Gemini / Claude 协议无此接口） */
/* 本地重型网关（DSH 免费渠道包）实测 /models 要 15 秒左右才汇总完，原来 10 秒超时会被掐断，
   结果下拉整个不显示。这里放宽到 30 秒，并按「地址+协议」内存缓存 5 分钟，重复打开设置秒出。 */
const __modelListCache = new Map();
const __modelListInflight = new Map();
ipcMain.handle('ai:list-models', async (_e, cfg) => {
  try {
    if (cfg.kind === 'gemini' || cfg.kind === 'anthropic') return { ok: false, models: [] };
    const base = String(cfg.baseUrl || '').replace(/\/+$/, '');
    const ck = String(cfg.kind || '') + '|' + base;
    const cached = __modelListCache.get(ck);
    if (cached && Date.now() - cached.ts < 5 * 60 * 1000) return { ok: true, models: cached.models, cached: true };
    // 设置页会同时从两处触发拉取，合并成一次请求，避免同一个 15 秒的网关被问两遍
    if (__modelListInflight.has(ck)) return await __modelListInflight.get(ck);
    const task = (async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      try {
        const res = await fetch(base + '/models', {
          headers: { ...(cfg.apiKey ? { 'Authorization': 'Bearer ' + cfg.apiKey } : {}) },
          signal: ctrl.signal
        });
        if (!res.ok) return { ok: false, models: [], status: res.status };
        const data = await res.json();
        const models = ((data.data || []).map(m => m && m.id).filter(Boolean)) || [];
        if (models.length) __modelListCache.set(ck, { ts: Date.now(), models });
        return { ok: true, models: models.slice(0, 1000) };
      } finally {
        clearTimeout(timer);
      }
    })();
    __modelListInflight.set(ck, task);
    try {
      return await task;
    } finally {
      __modelListInflight.delete(ck);
    }
  } catch (err) {
    return { ok: false, models: [] };
  }
});

/* 本地服务免手填：DSH 网关的密钥以明文躺在 ~/.dsh/openai-gateway/api-key，直接读给前端用 */
ipcMain.handle('ai:local-key', async (_e, cfg) => {
  try {
    const base = String((cfg && cfg.baseUrl) || '');
    if (!/:(8326|18326)\b/.test(base)) return { ok: false, key: '', source: '' };
    const p = path.join(require('os').homedir(), '.dsh', 'openai-gateway', 'api-key');
    if (!fs.existsSync(p)) return { ok: false, key: '', source: '' };
    const key = fs.readFileSync(p, 'utf8').trim();
    if (!key) return { ok: false, key: '', source: '' };
    return { ok: true, key, source: p };
  } catch (err) {
    return { ok: false, key: '', source: '' };
  }
});

/* ------------------------------------------------------------------
 * DeepSeek Harness（DSH）自动检测 / 启动 / 安装
 * 本地 8326 网关是 DSH 里的「免费渠道包」插件提供的，所以顺序是：
 *   端口通 → 用；没通但装了 DSH → 后台拉起来等它就绪；没装 → 下官方安装包静默装。
 * 官方更新清单：https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml
 * ------------------------------------------------------------------ */
const DSH_FEED_URL = 'https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml';
const DSH_EXE = 'DeepSeek Harness.exe';
const DSH_UNINSTALL_REG = ['HKCU', 'HKLM'];

function portOpen(port, host) {
  return new Promise((resolve) => {
    let done = false;
    const sock = require('net').connect({ host: host || '127.0.0.1', port });
    const finish = (v) => { if (done) return; done = true; try { sock.destroy(); } catch (e) {} resolve(v); };
    sock.setTimeout(1200);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', () => finish(false));
  });
}

function dshExeCandidates() {
  const out = [];
  const push = (p) => { if (p && out.indexOf(p) < 0) out.push(path.normalize(p)); };
  const pf = process.env.ProgramFiles;
  const pf86 = process.env['ProgramFiles(x86)'];
  const local = process.env.LOCALAPPDATA;
  if (pf) push(path.join(pf, 'DeepSeek Harness', DSH_EXE));
  if (pf86) push(path.join(pf86, 'DeepSeek Harness', DSH_EXE));
  if (local) push(path.join(local, 'Programs', 'DeepSeek Harness', DSH_EXE));
  push('D:\\DSH\\' + DSH_EXE);
  push('D:\\DeepSeek Harness\\' + DSH_EXE);
  // 自定义安装盘只能靠注册表的 InstallLocation / DisplayIcon 找
  try {
    const { execFileSync } = require('child_process');
    for (const root of DSH_UNINSTALL_REG) {
      try {
        const txt = execFileSync('reg', ['query', root + '\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall', '/s', '/f', 'DeepSeek Harness'], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
        const norm = String(txt).replace(/\r/g, '');
        let m = norm.match(/InstallLocation\s+REG_\w+\s+(.+)/);
        if (m && m[1].trim()) push(path.join(m[1].trim(), DSH_EXE));
        m = norm.match(/DisplayIcon\s+REG_\w+\s+(.+?\.exe)/);
        if (m && m[1].trim()) push(m[1].trim().replace(/^"|"$/g, ''));
      } catch (e) {}
    }
  } catch (e) {}
  return out.filter((p) => { try { return fs.existsSync(p); } catch (e) { return false; } });
}

function dshRunning() {
  try {
    const { execFileSync } = require('child_process');
    const txt = execFileSync('tasklist', ['/FI', 'IMAGENAME eq ' + DSH_EXE], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    return /DeepSeek Harness\.exe/i.test(String(txt));
  } catch (e) { return false; }
}

function dshVersionOf(exe) {
  try {
    const vf = path.join(path.dirname(exe), 'version');
    if (fs.existsSync(vf)) return fs.readFileSync(vf, 'utf8').trim();
  } catch (e) {}
  return '';
}

ipcMain.handle('dsh:detect', async () => {
  const port = await portOpen(8326);
  const exes = dshExeCandidates();
  return {
    installed: exes.length > 0,
    exe: exes[0] || '',
    version: exes[0] ? dshVersionOf(exes[0]) : '',
    running: dshRunning(),
    port,
    relay: await portOpen(18326),
  };
});

ipcMain.handle('dsh:start', async () => {
  try {
    const exes = dshExeCandidates();
    if (!exes.length) return { ok: false, error: '没找到 DeepSeek Harness 的安装位置' };
    const { spawn } = require('child_process');
    const child = spawn(exes[0], [], { detached: true, stdio: 'ignore', cwd: path.dirname(exes[0]) });
    child.unref();
    return { ok: true, exe: exes[0] };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

/* 等 8326 网关起来（DSH 启动 + 插件加载需要时间） */
ipcMain.handle('dsh:wait', async (_e, payload) => {
  const timeoutSec = Math.max(10, Math.min(300, Number(payload && payload.timeoutSec) || 90));
  const deadline = Date.now() + timeoutSec * 1000;
  while (Date.now() < deadline) {
    if (await portOpen(8326)) return { ok: true, waitedSec: Math.round((timeoutSec * 1000 - (deadline - Date.now())) / 1000) };
    await new Promise((r) => setTimeout(r, 1500));
  }
  return { ok: false, error: '等待 ' + timeoutSec + ' 秒后 8326 网关仍未启动' };
});

function parseFeedYml(text) {
  const out = {};
  const v = String(text || '').match(/^version:\s*(\S+)/m);
  if (v) out.version = v[1];
  // 折叠写法 url: >-\n  https://...  ，也可能直接 url: https://...
  const u = String(text || '').match(/url:\s*(?:>-?\s*)?(?:\r?\n\s*)?(\S+)/);
  if (u) out.url = u[1];
  const s = String(text || '').match(/sha512:\s*(?:>-?\s*)?(?:\r?\n\s*)?(\S+)/);
  if (s) out.sha512 = s[1];
  const z = String(text || '').match(/size:\s*(\d+)/);
  if (z) out.size = Number(z[1]);
  return out;
}

function httpDownload(url, dest, onProgress) {
  return new Promise((resolve, reject) => {
    const go = (u, left) => {
      let req;
      const mod = u.startsWith('https:') ? require('https') : require('http');
      req = mod.get(u, { headers: { 'User-Agent': 'xuan-yue-writing' }, timeout: 120000 }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && left > 0) {
          res.resume();
          return go(new URL(res.headers.location, u).toString(), left - 1);
        }
        if (res.statusCode !== 200) { res.resume(); return reject(new Error('下载失败 HTTP ' + res.statusCode)); }
        const total = Number(res.headers['content-length'] || 0);
        let received = 0;
        const hash = require('crypto').createHash('sha512');
        const ws = fs.createWriteStream(dest);
        res.on('data', (chunk) => {
          received += chunk.length;
          hash.update(chunk);
          try { ws.write(chunk); } catch (e) {}
          if (onProgress && total) onProgress({ received, total, percent: Math.min(100, Math.round(received / total * 100)) });
        });
        res.on('end', () => ws.end());
        ws.on('finish', () => resolve({ sha512: hash.digest('base64'), bytes: received, total }));
        ws.on('error', reject);
        res.on('error', reject);
      });
      req.on('timeout', () => { try { req.destroy(new Error('下载超时')); } catch (e) {} });
      req.on('error', reject);
    };
    go(url, 5);
  });
}

ipcMain.handle('dsh:install', async () => {
  const send = (p) => { try { if (mainWindow) mainWindow.webContents.send('dsh:install-progress', p); } catch (e) {} };
  try {
    send({ phase: 'meta' });
    const feedRes = await fetch(DSH_FEED_URL, { headers: { 'User-Agent': 'xuan-yue-writing' } });
    if (!feedRes.ok) return { ok: false, error: '取官方更新清单失败：HTTP ' + feedRes.status };
    const meta = parseFeedYml(await feedRes.text());
    if (!meta.url) return { ok: false, error: '官方清单里没有找到安装包地址' };
    const setup = path.join(app.getPath('temp'), 'dsh-setup-' + (meta.version || 'latest') + '.exe');
    send({ phase: 'download', received: 0, total: meta.size || 0, percent: 0 });
    const got = await httpDownload(meta.url, setup, (p) => send({ phase: 'download', ...p }));
    send({ phase: 'verify' });
    if (meta.sha512 && got.sha512 !== meta.sha512) {
      try { fs.rmSync(setup, { force: true }); } catch (e) {}
      return { ok: false, error: '安装包校验不通过（sha512 不匹配），已删除，请稍后重试或手动安装' };
    }
    send({ phase: 'install' });
    const { spawn } = require('child_process');
    const code = await new Promise((resolve) => {
      const p = spawn(setup, ['/S'], { windowsHide: true, stdio: 'ignore' });
      p.on('close', (c) => resolve(c));
      p.on('error', () => resolve(-1));
      setTimeout(() => resolve(-2), 15 * 60 * 1000);
    });
    const exes = dshExeCandidates();
    if (!exes.length) return { ok: false, error: '安装程序退出码 ' + code + '，但仍没找到 DeepSeek Harness（可能需要手动完成安装）' };
    send({ phase: 'start' });
    try {
      const child = spawn(exes[0], [], { detached: true, stdio: 'ignore', cwd: path.dirname(exes[0]) });
      child.unref();
    } catch (e) {}
    send({ phase: 'done', version: meta.version || '', exe: exes[0] });
    return { ok: true, version: meta.version || '', exe: exes[0], setup };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

/* ------------------------------------------------------------------
 * WorkBuddy 桥接（8933，OpenAI 兼容）
 * 桥接代码自带在软件目录 bridge/ 里，用 Electron 内置的 Node 跑（ELECTRON_RUN_AS_NODE=1），
 * 所以换电脑只要解压软件、装好并登录 CodeBuddy CLI，点「测试连接」就能自动拉起，不用另装 node。
 * ------------------------------------------------------------------ */
let wbChild = null;

function wbBridgeDir() {
  const cands = [
    path.join(__dirname, 'bridge'),
    path.join(process.resourcesPath || '', 'app', 'bridge'),
    path.join(__dirname, '..', 'workbuddy-mcp'),
  ];
  for (const d of cands) {
    try { if (fs.existsSync(path.join(d, 'chat-server.js'))) return d; } catch (e) {}
  }
  return '';
}

function codebuddyCliPath() {
  const home = require('os').homedir();
  const cands = [
    path.join(home, '.codebuddy-cli', 'node_modules', '.bin', 'codebuddy.cmd'),
    path.join(home, '.codebuddy-cli', 'node_modules', '@tencent-ai', 'codebuddy-code', 'bin', 'codebuddy'),
  ];
  for (const p of cands) {
    try { if (fs.existsSync(p)) return p; } catch (e) {}
  }
  return '';
}

ipcMain.handle('wb:detect', async () => {
  const dir = wbBridgeDir();
  const cli = codebuddyCliPath();
  return {
    port: await portOpen(8933),
    mcp: await portOpen(8931),
    bridge: dir,
    hasBridge: Boolean(dir),
    cli,
    hasCli: Boolean(cli),
    child: Boolean(wbChild && wbChild.exitCode === null),
  };
});

ipcMain.handle('wb:start', async () => {
  try {
    if (await portOpen(8933)) return { ok: true, already: true };
    const dir = wbBridgeDir();
    if (!dir) return { ok: false, error: '软件目录里没找到自带的桥接（bridge/），安装包可能不完整，重新解压一次' };
    if (!codebuddyCliPath()) {
      return { ok: false, needCli: true, error: '本机还没装 CodeBuddy CLI：装好后在终端跑一次 codebuddy 再 /login，桥接才有模型可调' };
    }
    const { spawn } = require('child_process');
    wbChild = spawn(process.execPath, [path.join(dir, 'chat-server.js')], {
      cwd: dir,
      windowsHide: true,
      stdio: 'ignore',
      env: Object.assign({}, process.env, {
        ELECTRON_RUN_AS_NODE: '1',
        WB_CHAT_PORT: '8933',
        WB_CHAT_HOST: '127.0.0.1',
      }),
    });
    wbChild.on('exit', () => { wbChild = null; });
    wbChild.on('error', () => { wbChild = null; });
    return { ok: true, started: true, dir };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

ipcMain.handle('wb:wait', async (_e, payload) => {
  const timeoutSec = Math.max(5, Math.min(120, Number(payload && payload.timeoutSec) || 30));
  const deadline = Date.now() + timeoutSec * 1000;
  while (Date.now() < deadline) {
    if (await portOpen(8933)) return { ok: true };
    await new Promise((r) => setTimeout(r, 800));
  }
  return { ok: false, error: '等待 ' + timeoutSec + ' 秒桥接仍未就绪' };
});

app.on('will-quit', () => {
  if (wbChild) { try { wbChild.kill(); } catch (e) {} wbChild = null; }
});

ipcMain.handle('ai:test-conn', async (_e, cfg) => {
  try {
    const res = await aiFetch(
      { kind: cfg.kind, baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, model: cfg.model || '',
        messages: [{ role: 'user', content: '你好，请回复“连接成功”。' }] },
      64, 30000);
    if (!res.ok) {
      let detail = '';
      try {
        const raw = await res.text();
        detail = raw.slice(0, 200);
        try {
          const j = JSON.parse(raw);
          if(j && j.error && j.error.message) detail = String(j.error.message);
          else if(j && typeof j.message === 'string') detail = j.message;
        } catch (e2) {}
      } catch (e) {}
      return { ok: false, error: 'HTTP ' + res.status + (detail ? '：' + detail : '') };
    }
    const data = await res.json();
    const text = aiExtractText(cfg.kind, data) || '';
    return { ok: true, reply: String(text).slice(0, 100) };
  } catch (err) {
    return { ok: false, error: aiErrMsg(err, cfg.baseUrl, '连接超时（30 秒）：请确认本地服务已启动、或检查网络与 Key。') };
  }
});

ipcMain.handle('ai:chat', async (_e, payload) => {
  try {
    /* 输出预算：推理模型会先花掉一部分 token 在 reasoning_content 上，以前固定 2048 不够，正文容易被截没 */
    const reqMax = Number(payload && payload.maxTokens);
    const maxT = reqMax > 0 ? Math.min(reqMax, 32768) : 8192;
    const res = await aiFetch(
      { kind: payload.kind, baseUrl: payload.baseUrl, apiKey: payload.apiKey, model: payload.model || '',
        messages: payload.messages || [] },
      maxT, 360000);
    if (!res.ok) {
      let detail = '';
      try {
        const raw = await res.text();
        detail = raw.slice(0, 300);
        /* 服务端返回的是 {"error":{"message":"..."}} 这种结构时，直接取人话，别把整段 JSON 丢给用户 */
        try {
          const j = JSON.parse(raw);
          if(j && j.error && j.error.message) detail = String(j.error.message);
          else if(j && typeof j.message === 'string') detail = j.message;
        } catch (e2) {}
      } catch (e) {}
      return { ok: false, error: 'HTTP ' + res.status + (detail ? '：' + detail : ''), status: res.status };
    }
    const data = await res.json();
    const text = aiExtractText(payload.kind, data) || '';
    const ch = (data.choices && data.choices[0]) || {};
    const msg = ch.message || {};
    const usage = data.usage || {};
    return {
      ok: true,
      text: text,
      finishReason: ch.finish_reason || '',
      reasoningChars: String(msg.reasoning_content || '').length,
      completionTokens: usage.completion_tokens || 0
    };
  } catch (err) {
    return { ok: false, error: aiErrMsg(err, payload.baseUrl, '请求超时（360 秒）：服务无响应。长提示词（百万字例文、整章正文）会更慢，可稍后重试；若一直被限流请换模型或等额度重置。') };
  }
});

ipcMain.handle('ai:log-conversation', async (_e, rec) => {
  try {
    await initDb();
    db.run('INSERT INTO ai_conversations (ts, provider, model, role, content, book_id, chapter_id) VALUES (?,?,?,?,?,?,?)',
      [rec.ts || new Date().toISOString(), rec.provider || '', rec.model || '', rec.role || '',
        rec.content || '', rec.bookId || '', rec.chapterId || '']);
    persistDb();
    return true;
  } catch (err) { console.error('ai:log-conversation error:', err); return false; }
});

ipcMain.handle('ai:log-generation', async (_e, rec) => {
  try {
    await initDb();
    db.run('INSERT INTO ai_generations (ts, provider, model, book_id, chapter_id, mode, prompt, result) VALUES (?,?,?,?,?,?,?,?)',
      [rec.ts || new Date().toISOString(), rec.provider || '', rec.model || '', rec.bookId || '',
        rec.chapterId || '', rec.mode || '', rec.prompt || '', rec.result || '']);
    persistDb();
    return true;
  } catch (err) { console.error('ai:log-generation error:', err); return false; }
});

/* ===== 素材库（长篇/短篇/剧本，供 AI 学习参考） ===== */
const LIB_NAMES = { novel: '长篇小说', short: '短篇小说', drama: '剧本' };
/* 剧本库两级结构：国内 / 国外，各自再分 脑洞 / 传统 / 新媒体（cat 用 "国内/脑洞" 形式，目录自动为 三级） */
const LIB_STRUCT = { novel: ['新媒体', '脑洞', '传统'], short: null, drama: ['国内/脑洞', '国内/传统', '国内/新媒体', '国外/脑洞', '国外/传统', '国外/新媒体'] };
/* 个人素材库：三类各一个，放作者本人写过的稿子；正文生成默认模仿这里的文风 */
const LIB_PERSONAL = '个人素材库';
/* 模板库：结构/写法范本，独立于三类素材库，不参与风格学习 */
const LIB_TEMPLATE = '模板库';

function getLibConfigFile(){ return path.join(app.getPath('userData'), 'lib-config.json'); }
function loadLibRoot(){
  try {
    var j = JSON.parse(fs.readFileSync(getLibConfigFile(), 'utf8'));
    if(j && j.root && typeof j.root === 'string' && j.root.trim()) return j.root.trim();
  } catch(e){}
  return path.join(app.getPath('userData'), '素材库');
}
var libRoot = loadLibRoot();
function getLibRoot(){ return libRoot; }
function getLibPath(lib, cat, root){
  var base = path.join(root || libRoot, LIB_NAMES[lib] || '素材');
  return cat ? path.join(base, cat) : base;
}
function ensureLibDirs(root){
  Object.keys(LIB_STRUCT).forEach(function(lib){
    var cats = LIB_STRUCT[lib];
    if(cats){ cats.forEach(function(c){ fs.mkdirSync(getLibPath(lib, c, root), { recursive: true }); }); }
    else { fs.mkdirSync(getLibPath(lib, null, root), { recursive: true }); }
    fs.mkdirSync(getLibPath(lib, LIB_PERSONAL, root), { recursive: true });
  });
  fs.mkdirSync(getTplDir(root), { recursive: true });
}
ensureLibDirs(libRoot);
migrateDramaLib(libRoot);
/* 剧本库结构升级迁移：原「新媒体/脑洞/传统」目录并入「国内」，已有素材自动移动（幂等，重名跳过） */
function migrateDramaLib(root){
  ['新媒体', '脑洞', '传统'].forEach(function(c){
    var oldDir = path.join(root, LIB_NAMES.drama, c);
    if(!fs.existsSync(oldDir)) return;
    var newDir = path.join(root, LIB_NAMES.drama, '国内', c);
    try {
      fs.mkdirSync(newDir, { recursive: true });
      fs.readdirSync(oldDir).forEach(function(f){
        var s = path.join(oldDir, f), d = path.join(newDir, f);
        try {
          if(!fs.statSync(s).isFile() || fs.existsSync(d)) return;
          fs.renameSync(s, d);
        } catch(e){}
      });
      if(!fs.readdirSync(oldDir).length) fs.rmdirSync(oldDir);
    } catch(e){}
  });
}
function copyDirDeep(src, dst){
  if(!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  fs.readdirSync(src).forEach(function(f){
    var s = path.join(src, f), d = path.join(dst, f);
    try {
      if(fs.statSync(s).isDirectory()) copyDirDeep(s, d);
      else if(!fs.existsSync(d)) fs.copyFileSync(s, d);
    } catch(e){}
  });
}
function copyLibFiles(src, dst){
  if(!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  fs.readdirSync(src).forEach(function(f){
    var s = path.join(src, f), d = path.join(dst, f);
    try { if(fs.statSync(s).isFile() && !fs.existsSync(d)) fs.copyFileSync(s, d); } catch(e){}
  });
}

ipcMain.handle('db:get-root', async () => ({ ok: true, root: libRoot }));
ipcMain.handle('db:pick-dir', async () => {
  var r = await dialog.showOpenDialog(mainWindow, {
    title: '选择素材库位置',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: libRoot
  });
  if(r.canceled || !r.filePaths.length) return { ok: true, canceled: true };
  return { ok: true, path: r.filePaths[0] };
});
ipcMain.handle('db:set-root', async (_e, payload) => {
  var root = String((payload && payload.root) || '').trim();
  if(!root) return { ok: false, error: '路径不能为空' };
  try {
    fs.mkdirSync(root, { recursive: true });
    fs.accessSync(root, fs.constants.W_OK);
  } catch(e){ return { ok: false, error: '路径不可用：' + e.message }; }
  var oldRoot = libRoot;
  /* 迁移现有素材到新路径（复制，保留原文件） */
  if(payload && payload.migrate && oldRoot !== root && fs.existsSync(oldRoot)){
    try {
      Object.keys(LIB_STRUCT).forEach(function(lib){
        var cats = LIB_STRUCT[lib];
        if(cats){ cats.forEach(function(c){ copyLibFiles(getLibPath(lib, c, oldRoot), getLibPath(lib, c, root)); }); }
        else { copyLibFiles(getLibPath(lib, null, oldRoot), getLibPath(lib, null, root)); }
      });
      copyLibFiles(getTplDir(oldRoot), getTplDir(root));
      copyDirDeep(path.join(oldRoot, '.style'), path.join(root, '.style'));
    } catch(e){}
  }
  libRoot = root;
  ensureLibDirs(libRoot);
  migrateDramaLib(libRoot);
  try { fs.writeFileSync(getLibConfigFile(), JSON.stringify({ root: libRoot }, null, 2), 'utf8'); } catch(e){}
  return { ok: true, root: libRoot };
});

async function readLibFile(abs){
  var ext = path.extname(abs).toLowerCase();
  try {
    if(ext === '.txt'){
      var raw = fs.readFileSync(abs);
      try { return raw.toString('utf8'); }
      catch(e){ var iconv = require('iconv-lite'); return iconv.decode(raw, 'gbk'); }
    }
    if(ext === '.docx'){
      var AdmZip = require('adm-zip');
      var zip = new AdmZip(abs);
      var entry = zip.getEntry('word/document.xml');
      if(!entry) return '';
      var xml = entry.getData().toString('utf8');
      return xml.replace(/<w:tab[^>]*\/>/g, '　')
                .replace(/<w:br[^>]*\/>/g, '\n')
                .replace(/<w:p[^>]*>/g, '\n')
                .replace(/<[^>]+>/g, '')
                .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    }
    if(ext === '.pdf'){
      var pdfParse = require('pdf-parse');
      var r = await pdfParse(fs.readFileSync(abs));
      return r.text || '';
    }
    if(ext === '.doc'){
      var buf = fs.readFileSync(abs);
      var s = buf.toString('utf8');
      return s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/\u0000/g, '');
    }
    return '';
  } catch(e){ return ''; }
}

ipcMain.handle('db:list', async () => {
  var out = [];
  try {
    Object.keys(LIB_STRUCT).forEach(function(lib){
      var cats = LIB_STRUCT[lib];
      if(cats){
        cats.forEach(function(c){
          var dir = getLibPath(lib, c);
          fs.readdirSync(dir).forEach(function(f){
            var abs = path.join(dir, f);
            try {
              var st = fs.statSync(abs);
              if(st.isFile()) out.push({ lib, cat: c, name: f, size: st.size, mtime: st.mtimeMs });
            } catch(e){}
          });
        });
      }else{
        var dir = getLibPath(lib);
        fs.readdirSync(dir).forEach(function(f){
          var abs = path.join(dir, f);
          try {
            var st = fs.statSync(abs);
            if(st.isFile()) out.push({ lib, cat: '', name: f, size: st.size, mtime: st.mtimeMs });
          } catch(e){}
        });
      }
      /* 个人素材库目录一并列出 */
      var pdir = getLibPath(lib, LIB_PERSONAL);
      if(fs.existsSync(pdir)){
        fs.readdirSync(pdir).forEach(function(f){
          var abs = path.join(pdir, f);
          try {
            var st = fs.statSync(abs);
            if(st.isFile()) out.push({ lib, cat: LIB_PERSONAL, name: f, size: st.size, mtime: st.mtimeMs });
          } catch(e){}
        });
      }
    });
  } catch(e){ return { ok: false, error: e.message }; }
  return { ok: true, files: out, root: getLibRoot() };
});

ipcMain.handle('db:read', async (_e, key) => {
  try {
    var name = String(key.name || '').replace(/[\\\/]/g, '_');
    var dir = getLibPath(key.lib, key.cat || null);
    var abs = path.resolve(dir, name);
    if(!abs.startsWith(path.resolve(getLibRoot()))) return { ok: false, error: '路径越界' };
    if(!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return { ok: false, error: '文件不存在' };
    var text = await readLibFile(abs);
    return { ok: true, text: String(text).slice(0, 8000) };
  } catch(e){ return { ok: false, error: '解析失败：' + e.message }; }
});

ipcMain.handle('db:pick', async (_e, lib, cat) => {
  var dir = getLibPath(lib, cat || null);
  try { fs.mkdirSync(dir, { recursive: true }); } catch(e){}
  var r = await dialog.showOpenDialog(mainWindow, {
    title: '导入素材文件（txt / docx / doc / pdf）',
    properties: ['openFile', 'multiSelections'],
    defaultPath: dir,
    filters: [{ name: '素材文件', extensions: ['txt', 'docx', 'doc', 'pdf'] }]
  });
  if(r.canceled || !r.filePaths.length) return { ok: true, added: [], failed: [] };
  var added = [], failed = [];
  r.filePaths.forEach(function(p){
    var name = path.basename(p);
    var ext = path.extname(name).toLowerCase();
    if(!['.txt', '.doc', '.docx', '.pdf'].includes(ext)){ failed.push({ name, reason: '仅支持 txt/docx/doc/pdf' }); return; }
    var dest = path.join(dir, name);
    var base = name.replace(/\.[^.]+$/, ''), i = 1;
    while(fs.existsSync(dest)){ dest = path.join(dir, base + ' (' + i + ')' + ext); i++; }
    try { fs.copyFileSync(p, dest); added.push(path.basename(dest)); }
    catch(e){ failed.push({ name, reason: e.message }); }
  });
  return { ok: true, added, failed };
});

ipcMain.handle('db:open', async (_e, key) => {
  var dir = (key && key.lib) ? getLibPath(key.lib, key.cat || null) : getLibRoot();
  try { fs.mkdirSync(dir, { recursive: true }); } catch(e){}
  require('electron').shell.openPath(dir);
  return { ok: true };
});

/* ===== 模板库：写正文/章节时可选的「结构与写法范本」 =====
   位置：<素材库根>\模板库\，文件名即模板名
   独立于三类素材库（长篇/短篇/剧本）与个人素材库，不参与 AI 风格自动学习 */
function getTplDir(root){ return path.join(root || getLibRoot(), LIB_TEMPLATE); }
function getTplMetaFile(){ return path.join(getTplDir(), '_模板设置.json'); }
const TPL_EXTS = ['.txt', '.docx', '.doc'];
function tplCnNum(s){
  var map = { '零':0,'〇':0,'一':1,'二':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9 };
  s = String(s || '').trim();
  if(/^[0-9]+$/.test(s)) return parseInt(s, 10);
  if(s === '十') return 10;
  if(s.indexOf('十') === 0) return 10 + (map[s.charAt(1)] || 0);
  var i = s.indexOf('十');
  if(i > 0){
    var tens = map[s.charAt(i - 1)] || 0;
    var ones = s.charAt(i + 1) ? (map[s.charAt(i + 1)] || 0) : 0;
    return tens * 10 + ones;
  }
  return map[s] || 0;
}
/* 自动识别模板类型：前N章 / 前N集 / 全文 / 大纲 */
function tplDetect(text, fname){
  var t = String(text || '');
  var head = t.slice(0, 600);
  var chRe = /第\s*([0-9]+|[零〇一二三四五六七八九十]+)\s*章/g, m, maxCh = 0, chCount = 0;
  while((m = chRe.exec(t))){ var a = tplCnNum(m[1]); chCount++; if(a > maxCh) maxCh = a; }
  var epRe = /第\s*([0-9]+|[零〇一二三四五六七八九十]+)\s*集/g, m2, maxEp = 0, epCount = 0;
  while((m2 = epRe.exec(t))){ var b = tplCnNum(m2[1]); epCount++; if(b > maxEp) maxEp = b; }
  if(/大纲|梗概|人物小传/.test(String(fname || '')) || /^【?\s*(剧情)?大纲\s*】?|故事大纲|分集大纲/.test(head)) return { kind: 'outline', unit: '', count: 0 };
  if(epCount >= 2 && maxEp >= 2) return { kind: 'series', unit: '集', count: maxEp };
  if(chCount >= 2 && maxCh >= 2) return { kind: 'chapters', unit: '章', count: maxCh };
  return { kind: 'full', unit: '', count: 0 };
}
function loadTplMeta(){
  try { return JSON.parse(fs.readFileSync(getTplMetaFile(), 'utf8')) || {}; } catch(e){ return {}; }
}
function saveTplMeta(m){
  try { fs.mkdirSync(getTplDir(), { recursive: true }); fs.writeFileSync(getTplMetaFile(), JSON.stringify(m || {}, null, 2), 'utf8'); } catch(e){}
}
function tplSafeName(name){ return String(name || '').replace(/[\\\/]/g, '_'); }
ipcMain.handle('db:tpl-list', async () => {
  var dir = getTplDir();
  try { fs.mkdirSync(dir, { recursive: true }); } catch(e){}
  var meta = loadTplMeta(), items = [], names = [];
  try {
    names = fs.readdirSync(dir).filter(function(f){
      var ext = path.extname(f).toLowerCase();
      return TPL_EXTS.indexOf(ext) >= 0 && f.charAt(0) !== '.' && f.indexOf('_模板设置') !== 0;
    });
  } catch(e){ return { ok: false, error: e.message }; }
  for(var i = 0; i < names.length; i++){
    var f = names[i];
    var abs = path.join(dir, f), st;
    try { st = fs.statSync(abs); } catch(e){ continue; }
    if(!st.isFile()) continue;
    var text = '';
    try { text = await readLibFile(abs); } catch(e){ text = ''; }
    var det = tplDetect(text, f);
    var ov = (meta[f] && meta[f].scope) || 'auto';
    items.push({ name: f, size: st.size, mtime: st.mtimeMs, scope: ov, auto: det.kind, count: det.count, unit: det.unit, chars: String(text || '').length });
  }
  items.sort(function(a, b){ return a.name.localeCompare(b.name, 'zh'); });
  return { ok: true, dir: dir, items: items };
});
ipcMain.handle('db:tpl-read', async (_e, name) => {
  try {
    var abs = path.resolve(getTplDir(), tplSafeName(name));
    if(!abs.startsWith(path.resolve(getTplDir()))) return { ok: false, error: '路径越界' };
    if(!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return { ok: false, error: '模板不存在' };
    var text = await readLibFile(abs);
    return { ok: true, text: String(text || '').slice(0, 200000), chars: String(text || '').length };
  } catch(e){ return { ok: false, error: '解析失败：' + e.message }; }
});
ipcMain.handle('db:tpl-pick', async () => {
  var dir = getTplDir();
  try { fs.mkdirSync(dir, { recursive: true }); } catch(e){}
  var r = await dialog.showOpenDialog(mainWindow, {
    title: '导入模板（文件名即模板名）',
    properties: ['openFile', 'multiSelections'],
    defaultPath: dir,
    filters: [{ name: '模板文件', extensions: ['txt', 'docx', 'doc'] }]
  });
  if(r.canceled || !r.filePaths.length) return { ok: true, added: [], failed: [] };
  var added = [], failed = [];
  r.filePaths.forEach(function(src){
    var name = path.basename(src), ext = path.extname(name).toLowerCase();
    if(TPL_EXTS.indexOf(ext) < 0){ failed.push({ name: name, reason: '仅支持 txt/docx/doc' }); return; }
    var dest = path.join(dir, name), base = name.replace(/\.[^.]+$/, ''), i = 1;
    while(fs.existsSync(dest)){ dest = path.join(dir, base + ' (' + i + ')' + ext); i++; }
    try { fs.copyFileSync(src, dest); added.push(path.basename(dest)); }
    catch(e){ failed.push({ name: name, reason: e.message }); }
  });
  return { ok: true, added: added, failed: failed, dir: dir };
});
ipcMain.handle('db:tpl-open', async () => {
  var dir = getTplDir();
  try { fs.mkdirSync(dir, { recursive: true }); } catch(e){}
  require('electron').shell.openPath(dir);
  return { ok: true, dir: dir };
});
ipcMain.handle('db:tpl-delete', async (_e, name) => {
  try {
    var abs = path.resolve(getTplDir(), tplSafeName(name));
    if(!abs.startsWith(path.resolve(getTplDir()))) return { ok: false, error: '路径越界' };
    if(!fs.existsSync(abs)) return { ok: false, error: '模板不存在' };
    var delDir = path.join(getTplDir(), '.已删除');
    fs.mkdirSync(delDir, { recursive: true });
    var d = new Date();
    var stamp = d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2) + '-' + ('0' + d.getHours()).slice(-2) + ('0' + d.getMinutes()).slice(-2) + ('0' + d.getSeconds()).slice(-2);
    var dest = path.join(delDir, stamp + '_' + path.basename(abs));
    fs.renameSync(abs, dest);
    return { ok: true, moved: dest };
  } catch(e){ return { ok: false, error: e.message }; }
});
ipcMain.handle('db:tpl-meta-set', async (_e, payload) => {
  try {
    var name = path.basename(String((payload && payload.name) || ''));
    var scope = String((payload && payload.scope) || 'auto');
    if(['auto', 'chapters', 'series', 'full', 'outline'].indexOf(scope) < 0) scope = 'auto';
    var meta = loadTplMeta();
    meta[name] = { scope: scope };
    saveTplMeta(meta);
    return { ok: true };
  } catch(e){ return { ok: false, error: e.message }; }
});

/* 学习档案目录：<素材库根>\.style\（跟着素材库走，迁移素材库即迁移档案） */
function getStyleDir(){ return path.join(getLibRoot(), '.style'); }
ipcMain.handle('db:style-path', async () => ({ ok: true, dir: getStyleDir(), root: getLibRoot() }));
ipcMain.handle('db:open-style', async () => {
  var dir = getStyleDir();
  try { fs.mkdirSync(dir, { recursive: true }); } catch(e){}
  require('electron').shell.openPath(dir);
  return { ok: true, dir: dir };
});
/* 学习状态：记录每个分类的素材签名与批次笔记（<素材库根>\.style\.learn-state.json） */
function getLearnStateFile(){ return path.join(getStyleDir(), '.learn-state.json'); }
ipcMain.handle('db:state-get', async () => {
  try {
    var f = getLearnStateFile();
    if(!fs.existsSync(f)) return { ok: true, state: null, path: f };
    return { ok: true, state: JSON.parse(fs.readFileSync(f, 'utf8')), path: f };
  } catch(e){ return { ok: false, error: e.message, path: getLearnStateFile() }; }
});
ipcMain.handle('db:state-set', async (_e, state) => {
  try {
    var f = getLearnStateFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(state || {}, null, 1), 'utf8');
    return { ok: true, path: f };
  } catch(e){ return { ok: false, error: e.message }; }
});

/* 素材库「风格共性档案」：AI 学习素材后的提炼结论（训练/学习产物，生成时只参考档案、不直接使用素材原文） */
function getStyleFile(lib, cat){
  var safe = String(lib || 'all').replace(/[\\\/:*?"<>|]/g, '_');
  var cat2 = String(cat || 'all').replace(/[\\\/:*?"<>|]/g, '_');
  return path.join(getLibRoot(), '.style', safe, cat2 + '.txt');
}
ipcMain.handle('db:style-save', async (_e, p) => {
  try {
    var text = String((p && p.text) || '');
    var abs = getStyleFile(p && p.lib, p && p.cat);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text, 'utf8');
    return { ok: true, path: abs };
  } catch(e){ return { ok: false, error: e.message }; }
});
ipcMain.handle('db:style-load', async (_e, p) => {
  try {
    var abs = getStyleFile(p && p.lib, p && p.cat);
    if(!fs.existsSync(abs)) return { ok: true, text: '' };
    return { ok: true, text: fs.readFileSync(abs, 'utf8'), path: abs };
  } catch(e){ return { ok: false, error: e.message }; }
});

/* ===== 全书档案（预摘要 + 风格要点 + 检索索引）：长书上下文不足的彻底方案 ===== */
function getBookProfileFile(bookId){
  var safe = String(bookId || 'unknown').replace(/[\\\/:*?"<>|]/g, '_');
  return path.join(app.getPath('userData'), 'data', 'book-profiles', safe + '.json');
}
ipcMain.handle('bp:load', async (_e, bookId) => {
  try {
    var abs = getBookProfileFile(bookId);
    if(!fs.existsSync(abs)) return { ok: true, profile: null };
    return { ok: true, profile: JSON.parse(fs.readFileSync(abs, 'utf8')) };
  } catch(e){ return { ok: false, error: e.message }; }
});
ipcMain.handle('bp:save', async (_e, payload) => {
  try {
    var bookId = payload && payload.bookId;
    if(!bookId) return { ok: false, error: '缺少 bookId' };
    var abs = getBookProfileFile(bookId);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, JSON.stringify(payload.profile || {}), 'utf8');
    return { ok: true, path: abs };
  } catch(e){ return { ok: false, error: e.message }; }
});

/* ===== 例文上传：doc / docx 文本提取（创作助手多例文参考用） ===== */
function extractDocxText(abs){
  var AdmZip = require('adm-zip');
  var zip = new AdmZip(abs);
  var entry = zip.getEntry('word/document.xml');
  if(!entry) return '';
  var xml = entry.getData().toString('utf8');
  return xml.replace(/<w:tab[^>]*\/>/g, '　')
            .replace(/<w:br[^>]*\/>/g, '\n')
            .replace(/<w:p[^>]*>/g, '\n')
            .replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
            .replace(/[ \t\u0000-\u0008\u000B\u000C\u000E-\u001F]+/g, ' ')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
}
function extractDocText(buf){
  /* 旧版 .doc（二进制复合文档）：按 UTF-16LE 提取连续可读串（中文/英文/常用标点），
     可读内容过少时退回 UTF-8 可打印文本。尽力而为，复杂排版可能不完整。 */
  var runs = [], run = [], i;
  var readable16 = function(code){
    return (code >= 0x20 && code <= 0x7E) || (code >= 0x4E00 && code <= 0x9FFF) ||
           (code >= 0x3000 && code <= 0x303F) || (code >= 0xFF00 && code <= 0xFFEF) ||
           code === 0x0D || code === 0x0A || code === 0x09;
  };
  for(i = 0; i + 1 < buf.length; i += 2){
    var code = buf.readUInt16LE(i);
    if(readable16(code)){ run.push(code); }
    else { if(run.length >= 4){ runs.push(String.fromCharCode.apply(null, run)); } run = []; }
  }
  if(run.length >= 4) runs.push(String.fromCharCode.apply(null, run));
  var t16 = runs.join('\n').replace(/[\r\n]{2,}/g, '\n').trim();
  if(t16.replace(/\s/g, '').length >= 20) return t16;
  var t8 = buf.toString('utf8').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/\u0000/g, '');
  return t8.trim();
}
ipcMain.handle('doc:extract', async (_e, abs) => {
  try {
    if(!abs || typeof abs !== 'string') return { ok: false, error: '路径无效' };
    if(!fs.existsSync(abs)) return { ok: false, error: '文件不存在' };
    var stat = fs.statSync(abs);
    if(stat.size > 30 * 1024 * 1024) return { ok: false, error: '文件超过 30MB' };
    var ext = path.extname(abs).toLowerCase();
    var text = '';
    if(ext === '.docx') text = extractDocxText(abs);
    else if(ext === '.doc') text = extractDocText(fs.readFileSync(abs));
    else text = fs.readFileSync(abs, 'utf8');
    return { ok: true, text: text };
  } catch(e){ return { ok: false, error: String(e && e.message || e) }; }
});

/* ===== 云同步：云服务器（SFTP）+ 网盘（本地客户端） ===== */
function getSyncConfigFile(){ return path.join(app.getPath('userData'), 'sync-config.json'); }
function loadSyncConfig(){
  try {
    var j = JSON.parse(fs.readFileSync(getSyncConfigFile(), 'utf8'));
    /* 旧版配置迁移 1：WebDAV 单账号 user/pass → 网盘预填账号 */
    if(j && (j.user || j.pass) && !(j.net && j.net.baidu) && !(j.net && j.net.quark)){
      var prov = j.net && j.net.provider === 'quark' ? 'quark' : 'baidu';
      var nb = { account: j.user || '', pass: j.pass || '' };
      j.net = { baidu: prov === 'baidu' ? nb : {}, quark: prov === 'quark' ? nb : {} };
    }
    /* 旧版配置迁移 2：单套 net.account/pass → 按网盘分开 */
    if(j && j.net && j.net.account !== undefined && typeof j.net.account === 'string' && !(j.net.baidu && j.net.quark)){
      var prov2 = j.net.provider === 'quark' ? 'quark' : 'baidu';
      var nb2 = { account: j.net.account || '', pass: j.net.pass || '', path: j.net.path || '' };
      j.net = { baidu: prov2 === 'baidu' ? nb2 : {}, quark: prov2 === 'quark' ? nb2 : {} };
    }
    return j;
  } catch(e){}
  return { svr: {}, net: {} };
}
var syncCfg = loadSyncConfig();
function saveSyncConfig(){
  try { fs.writeFileSync(getSyncConfigFile(), JSON.stringify(syncCfg, null, 2), 'utf8'); } catch(e){}
}
function buildBackupZip(settingsJson){
  var AdmZip = require('adm-zip');
  var zip = new AdmZip();
  var worksPath = getDataFile();
  if(fs.existsSync(worksPath)) zip.addLocalFile(worksPath);
  addDirToZip(zip, getLibRoot(), '素材库');
  var dbPath = path.join(app.getPath('userData'), 'data', 'xywx.db');
  if(fs.existsSync(dbPath)) zip.addLocalFile(dbPath, 'data');
  var lc = getLibConfigFile();
  if(fs.existsSync(lc)) zip.addLocalFile(lc);
  zip.addFile('settings.json', Buffer.from(settingsJson || '{}', 'utf8'));
  zip.addFile('info.json', Buffer.from(JSON.stringify({
    app: '炫阅写作', version: '0.1', time: new Date().toISOString(),
    localTime: new Date().toLocaleString('zh-CN'), note: '包含：作品 works.json、素材库、数据库、设置'
  }, null, 2), 'utf8'));
  return zip.toBuffer();
}
function addDirToZip(zip, dir, prefix){
  if(!fs.existsSync(dir)) return;
  fs.readdirSync(dir).forEach(function(f){
    var p = path.join(dir, f);
    try {
      var st = fs.statSync(p);
      if(st.isFile()){
        var entry = prefix.replace(/\\/g, '/') + '/' + f;
        zip.addFile(entry, fs.readFileSync(p));
      } else if(st.isDirectory()) addDirToZip(zip, p, path.join(prefix, f));
    } catch(e){}
  });
}
function zipName(prefix){
  return prefix + '-' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 13).replace('T', '-') + '.zip';
}

/* —— 云服务器（SSH/SFTP 直连公网 IP） —— */
function sshConnect(cfg){
  var { Client } = require('ssh2');
  return new Promise(function(resolve, reject){
    var c = new Client();
    var timer = setTimeout(function(){ try { c.end(); } catch(e){} reject(new Error('连接超时（15 秒）')); }, 15000);
    c.on('ready', function(){ clearTimeout(timer); resolve(c); });
    c.on('error', function(e){ clearTimeout(timer); reject(e); });
    try {
      c.connect({
        host: (cfg.ip || '').trim(),
        port: parseInt(cfg.port || 22, 10) || 22,
        username: (cfg.user || 'root').trim(),
        password: cfg.pass || '',
        readyTimeout: 15000
      });
    } catch(e){ clearTimeout(timer); reject(e); }
  });
}
function sftpErrMsg(e){
  var m = e && e.message || '';
  if(m.indexOf('EHOSTUNREACH') >= 0 || m.indexOf('ENETUNREACH') >= 0) return '无法访问该公网 IP（网络不通或地址错误）';
  if(m.indexOf('ECONNREFUSED') >= 0) return '连接被拒绝：请确认服务器 SSH 端口（22）已开放';
  if(m.indexOf('ETIMEDOUT') >= 0) return '连接超时：请确认公网 IP 与端口正确';
  if(m.indexOf('Authentication') >= 0 || m.indexOf('password') >= 0 || m.indexOf('denied') >= 0) return '认证失败：密码不正确';
  if(m.indexOf('All configured authentication methods failed') >= 0) return '认证失败：密码不正确';
  return '连接失败：' + m;
}
ipcMain.handle('svr:get-config', async () => ({ ok: true, cfg: syncCfg.svr || {} }));
ipcMain.handle('svr:save-config', async (_e, cfg) => {
  syncCfg.svr = Object.assign({}, syncCfg.svr || {}, cfg || {});
  saveSyncConfig();
  scheduleAutoSvr();
  return { ok: true };
});
ipcMain.handle('svr:test', async (_e, cfg) => {
  var c = Object.assign({}, syncCfg.svr || {}, cfg || {});
  if(!c.ip) return { ok: false, error: '请填写公网 IP' };
  if(!c.pass) return { ok: false, error: '请填写服务器密码' };
  var client;
  try {
    client = await sshConnect(c);
  } catch(e){ return { ok: false, error: sftpErrMsg(e) }; }
  return await new Promise(function(resolve){
    try {
      client.sftp(function(err, sftp){
        if(err){ try { client.end(); } catch(e2){} resolve({ ok: false, error: 'SFTP 不可用：' + err.message }); return; }
        sftp.mkdir('炫阅写作备份', function(e2){
          try { client.end(); } catch(e3){}
          if(e2 && e2.code !== 'EEXIST' && e2.code !== 4) resolve({ ok: false, error: '创建备份目录失败：' + e2.message });
          else resolve({ ok: true, msg: '连接成功（SFTP 正常）' });
        });
      });
    } catch(e){ try { client.end(); } catch(e2){} resolve({ ok: false, error: e.message }); }
  });
});
function sftpUploadOnce(cfg, settingsJson, prefix){
  return new Promise(function(resolve){
    var name = zipName(prefix || 'xywx-backup');
    var buf;
    try { buf = buildBackupZip(settingsJson || '{}'); }
    catch(e){ resolve({ ok: false, error: '打包失败：' + e.message }); return; }
    sshConnect(cfg).then(function(client){
      client.sftp(function(err, sftp){
        if(err){ try { client.end(); } catch(e2){} resolve({ ok: false, error: 'SFTP 不可用：' + err.message }); return; }
        sftp.mkdir('炫阅写作备份', function(){
          var ws = sftp.createWriteStream('炫阅写作备份/' + name);
          ws.on('close', function(){ try { client.end(); } catch(e2){} resolve({ ok: true, file: name, size: buf.length, msg: '已上传到服务器：' + name + '（' + (buf.length / 1048576).toFixed(1) + ' MB）' }); });
          ws.on('error', function(e){ try { client.end(); } catch(e2){} resolve({ ok: false, error: '上传失败：' + e.message }); });
          ws.end(buf);
        });
      });
    }).catch(function(e){ resolve({ ok: false, error: sftpErrMsg(e) }); });
  });
}
ipcMain.handle('svr:upload', async (_e, cfg, settingsJson) => {
  var c = Object.assign({}, syncCfg.svr || {}, cfg || {});
  if(!c.ip || !c.pass) return { ok: false, error: '请先完成服务器连接配置' };
  return await sftpUploadOnce(c, settingsJson, 'xywx-backup');
});

/* —— 网盘（本地客户端：百度网盘 / 夸克网盘） —— */
function netDiskDefs(){
  var home = process.env.USERPROFILE || 'C:\\Users\\' + (process.env.USERNAME || 'User');
  return {
    baidu: {
      name: '百度网盘',
      exe: [
        'C:\\Program Files (x86)\\Baidu\\BaiduNetdisk\\BaiduNetdisk.exe',
        'C:\\Program Files\\Baidu\\BaiduNetdisk\\BaiduNetdisk.exe',
        'D:\\Program Files (x86)\\Baidu\\BaiduNetdisk\\BaiduNetdisk.exe',
        'D:\\Program Files\\Baidu\\BaiduNetdisk\\BaiduNetdisk.exe',
        home + '\\AppData\\Local\\Baidu\\BaiduNetdisk\\BaiduNetdisk.exe',
        home + '\\AppData\\Roaming\\baidu\\BaiduNetdisk\\BaiduNetdisk.exe'
      ],
      proc: 'BaiduNetdisk',
      autoDir: [ home + '\\百度网盘', home + '\\BaiduNetdisk' ]
    },
    quark: {
      name: '夸克网盘',
      exe: [
        'C:\\Program Files (x86)\\Quark\\QuarkNetDisk\\QuarkNetDisk.exe',
        'C:\\Program Files\\Quark\\QuarkNetDisk\\QuarkNetDisk.exe',
        'C:\\Program Files (x86)\\Quark\\QuarkDrive\\QuarkDrive.exe',
        'C:\\Program Files\\Quark\\QuarkDrive\\QuarkDrive.exe',
        'D:\\Program Files\\Quark\\QuarkDrive\\QuarkDrive.exe',
        home + '\\AppData\\Local\\Quark\\QuarkDrive\\QuarkDrive.exe'
      ],
      proc: 'QuarkDrive',
      autoDir: [ home + '\\夸克网盘', home + '\\QuarkDrive', home + '\\夸克网盘文件' ]
    }
  };
}
function firstExist(list){
  for(var i = 0; i < list.length; i++){ try { if(fs.existsSync(list[i])) return list[i]; } catch(e){} }
  return null;
}
function netDisk(cfg){
  return netDiskDefs()[cfg && cfg.provider || 'baidu'];
}
/* 客户端 exe：优先用户手动指定的路径，否则自动检测 */
function netExe(cfg){
  var d = netDisk(cfg);
  if(cfg && cfg.exe && fs.existsSync(cfg.exe)) return cfg.exe;
  return firstExist(d.exe);
}
function procOnline(name){
  try {
    var out = require('child_process').execSync('tasklist /FI "IMAGENAME eq ' + name + '.exe"', { encoding: 'utf8', windowsHide: true });
    return new RegExp(name, 'i').test(out);
  } catch(e){ return false; }
}
/* 异步进程检测：不占主线程，45 秒内复用结果（原来 execSync tasklist 一次要 180ms） */
var __procCache = {};
function procOnlineAsync(name){
  var key = String(name || '').toLowerCase();
  var hit = __procCache[key];
  if(hit && Date.now() - hit.at < 45000) return Promise.resolve(hit.online);
  return new Promise(function(resolve){
    try{
      require('child_process').exec('tasklist /FI "IMAGENAME eq ' + name + '.exe" /NH',
        { encoding: 'utf8', windowsHide: true, timeout: 8000 },
        function(err, stdout){
          var online = !err && new RegExp(name, 'i').test(String(stdout || ''));
          __procCache[key] = { at: Date.now(), online: online };
          resolve(online);
        });
    }catch(e){ resolve(false); }
  });
}
function netAutoDir(cfg){
  var d = netDisk(cfg);
  if(cfg && cfg.path && fs.existsSync(cfg.path)) return cfg.path;
  return firstExist(d.autoDir);
}
ipcMain.handle('net:get-config', async () => ({ ok: true, cfg: (syncCfg.net || {}) }));
ipcMain.handle('net:save-config', async (_e, cfg) => {
  syncCfg.net = Object.assign({}, syncCfg.net || {}, cfg || {});
  saveSyncConfig();
  return { ok: true };
});
ipcMain.handle('net:pick-dir', async () => {
  var r = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: '选择网盘自动备份目录'
  });
  if(!r.canceled && r.filePaths && r.filePaths[0]) return { ok: true, path: r.filePaths[0] };
  return { ok: false };
});
ipcMain.handle('net:pick-file', async () => {
  var r = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    title: '选择网盘客户端程序（exe）',
    filters: [ { name: '程序', extensions: ['exe'] } ]
  });
  if(!r.canceled && r.filePaths && r.filePaths[0]) return { ok: true, path: r.filePaths[0] };
  return { ok: false };
});
/* 导出文本（章节 / 书籍）：弹「另存为」保存 .txt */
/* ed:export-text · 多格式：txt / docx / doc / pdf */
ipcMain.handle('ed:export-text', async (_e, defaultName, text) => {
  try{
    var safe = exSafeName(defaultName, 110).replace(/\.(txt|docx?|pdf)$/i, '');
    var pr = loadPrefs();
    var defName = safe;
    if(pr.exportDir && fs.existsSync(pr.exportDir)) defName = path.join(pr.exportDir, defName);
    /* 自动化测试用：指定目录与格式时跳过系统对话框 */
    if(process.env.XYWX_EXPORT_DIR){
      var tf2 = String(process.env.XYWX_EXPORT_FMT || 'txt').toLowerCase();
      if(['txt', 'docx', 'doc', 'pdf'].indexOf(tf2) < 0) tf2 = 'txt';
      var tp2 = path.join(process.env.XYWX_EXPORT_DIR, safe + '.' + tf2);
      fs.mkdirSync(process.env.XYWX_EXPORT_DIR, { recursive: true });
      await exWrite(tp2, tf2, safe, [{ vol: '', title: '', body: String(text || '') }]);
      return { ok: true, path: tp2, format: tf2 };
    }
    var r = await dialog.showSaveDialog(mainWindow, {
      title: '导出',
      defaultPath: defName,
      filters: [
        { name: '文本文件', extensions: ['txt'] },
        { name: 'Word 文档', extensions: ['docx'] },
        { name: 'Word 97-2003 文档', extensions: ['doc'] },
        { name: 'PDF 文件', extensions: ['pdf'] }
      ]
    });
    if(r.canceled || !r.filePath) return { ok: false, error: '已取消' };
    var fp = r.filePath;
    var ext = String(path.extname(fp) || '').toLowerCase().replace('.', '');
    if(['docx', 'doc', 'pdf'].indexOf(ext) < 0){
      ext = 'txt';
      if(!/\.txt$/i.test(fp)) fp += '.txt';
    }
    await exWrite(fp, ext, safe, [{ vol: '', title: '', body: String(text || '') }]);
    try{ var pr2 = loadPrefs(); pr2.exportDir = path.dirname(fp); savePrefs(pr2); }catch(e){}
    return { ok: true, path: fp, format: ext };
  }catch(e){
    return { ok: false, error: String(e && e.message || e) };
  }
});
/* 批量导出：选一个文件夹，一本书一个 txt */
ipcMain.handle('ed:export-batch', async (_e, items) => {
  try{
    var list = Array.isArray(items) ? items : [];
    if(!list.length) return { ok: false, error: '没有可导出的内容' };
    var __prB = loadPrefs();
    var pick = await dialog.showOpenDialog(mainWindow, {
      title: '选择导出文件夹',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: (__prB.exportDir && fs.existsSync(__prB.exportDir)) ? __prB.exportDir : undefined
    });
    if(pick.canceled || !pick.filePaths || !pick.filePaths.length) return { ok: false, error: '已取消' };
    var dir = pick.filePaths[0];
    var fsx = require('fs'), pathx = require('path');
    var written = 0, failed = [];
    list.forEach(function(it){
      try{
        var safe = String((it && it.name) || '未命名').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
        var target = pathx.join(dir, safe + '.txt');
        var n = 1;
        while(fsx.existsSync(target)){ target = pathx.join(dir, safe + '(' + (n++) + ').txt'); }
        fsx.writeFileSync(target, String((it && it.text) || ''), 'utf-8');
        written++;
      }catch(e){ failed.push(String((it && it.name) || '?') + '：' + String((e && e.message) || e)); }
    });
    __prB.exportDir = dir; savePrefs(__prB);
    return { ok: true, dir: dir, written: written, failed: failed };
  }catch(e){
    return { ok: false, error: String((e && e.message) || e) };
  }
});
ipcMain.handle('net:status', async (_e, cfg) => {
  var c = cfg || {};
  var d = netDisk(c);
  var exe = netExe(c);
  var saved = (syncCfg.net || {})[c.provider || 'baidu'] || {};
  return {
    ok: true,
    provider: c.provider || 'baidu',
    installed: !!exe,
    exe: exe || '',
    online: await procOnlineAsync(d.proc),
    autoDir: netAutoDir(c),
    manualPath: c.path || '',
    manualExe: c.exe || '',
    auto: !!saved.auto,
    autoMin: Number(saved.autoMin) || 20,
    lastUpload: saved.lastUpload || '',
    mode: saved.mode || 'dir',
    bdussSet: !!(saved.bduss)
  };
});
ipcMain.handle('net:wake', async (_e, cfg) => {
  var c = cfg || {};
  var d = netDisk(c);
  var exe = netExe(c);
  if(!exe) return { ok: false, error: '未检测到已安装的' + d.name + '客户端，请先在下方「客户端程序路径」中选择网盘客户端（exe）' };
  try {
    require('electron').shell.openPath(exe);
    return { ok: true, msg: '已打开' + d.name + '客户端' };
  } catch(e){ return { ok: false, error: '唤醒失败：' + e.message }; }
});
/* 网盘上传核心逻辑（手动/自动共用）：构建备份并写入备份目录 */
async function netUploadOnce(c, settingsJson, prefix){
  var d = netDisk(c);
  var exe = netExe(c);
  if(!exe) return { ok: false, error: '未检测到已安装的' + d.name + '客户端，请先在下方「客户端程序路径」中选择网盘客户端（exe）' };
  if(!(await procOnlineAsync(d.proc))) return { ok: false, error: d.name + '客户端未在线，请先打开客户端（自动上传需要客户端在线）' };
  var name = zipName(prefix || 'xywx-backup');
  var buf;
  try { buf = buildBackupZip(settingsJson || '{}'); }
  catch(e){ return { ok: false, error: '打包失败：' + e.message }; }
  var dir = netAutoDir(c);
  if(dir){
    try {
      fs.writeFileSync(path.join(dir, name), buf);
      try { require('electron').shell.openPath(exe); } catch(e){}
      var warn = '';
      if(/AppData|Roaming|Program Files/i.test(dir)) warn = '（注意：该目录是网盘客户端程序目录，不是自动备份文件夹，网盘里不会自动出现；请把「自动备份目录」改为客户端已开启自动备份的文件夹）';
      return { ok: true, file: name, size: buf.length, dir: dir, warn: warn, msg: '备份已写入：' + dir + '\\' + name + '，已为你打开' + d.name + '客户端。要在网盘里看到它：打开网盘客户端 → 首页「自动备份」→ 把备份文件所在文件夹设为自动备份文件夹（设为后客户端会自动上传），或在客户端里手动上传该文件。注意：网页版网盘不会自动出现本地文件' };
    } catch(e){ return { ok: false, error: '写入网盘备份目录失败：' + e.message }; }
  }
  /* 无自动备份目录：降级为保存到「文档」并打开客户端提示手动上传 */
  try {
    var docs = path.join(app.getPath('documents'), '炫阅写作备份');
    fs.mkdirSync(docs, { recursive: true });
    fs.writeFileSync(path.join(docs, name), buf);
    try { require('electron').shell.openPath(exe); } catch(e){}
    return { ok: true, manual: true, file: name, size: buf.length, dir: docs, msg: '未检测到' + d.name + '自动备份目录，备份已保存到「文档\\炫阅写作备份」并打开客户端。请在' + d.name + '客户端内开启「自动备份文件夹」并把该目录设为备份文件夹（之后本软件上传的备份会自动同步到网盘），或手动上传备份文件' };
  } catch(e){ return { ok: false, error: '保存备份失败：' + e.message }; }
}
function markNetUploaded(prov){
  var net = syncCfg.net || {};
  if(!net[prov]) net[prov] = {};
  net[prov].lastUpload = new Date().toISOString();
  saveSyncConfig();
}
/* —— 网盘直传（百度网盘网页接口，无需客户端/自动备份配置） —— */
var https = require('https');
var querystring = require('querystring');
var crypto = require('crypto');
var BD_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
var BD_APPID = '250528';

function bdRequest(opts, bodyBuf, isForm, boundary){
  return new Promise(function(resolve){
    var cookie = 'BDUSS=' + (opts.bduss || '');
    if(opts.stoken) cookie += '; STOKEN=' + opts.stoken;
    var headers = {
      'User-Agent': BD_UA,
      'Cookie': cookie,
      'Referer': 'https://pan.baidu.com/'
    };
    if(bodyBuf){
      if(isForm){
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        headers['Content-Length'] = bodyBuf.length;
      } else if(boundary){
        headers['Content-Type'] = 'multipart/form-data; boundary=' + boundary;
        headers['Content-Length'] = bodyBuf.length;
      } else {
        headers['Content-Type'] = 'application/octet-stream';
        headers['Content-Length'] = bodyBuf.length;
      }
    }
    var req = https.request({
      hostname: opts.host || 'pan.baidu.com',
      path: opts.path,
      method: opts.method || 'GET',
      headers: headers
    }, function(res){
      var chunks = [];
      res.on('data', function(c){ chunks.push(c); });
      res.on('end', function(){
        var txt = Buffer.concat(chunks).toString('utf8');
        try { resolve({ status: res.statusCode, json: JSON.parse(txt), raw: txt }); }
        catch(e){ resolve({ status: res.statusCode, json: null, raw: txt }); }
      });
    });
    req.on('error', function(e){ resolve({ status: 0, error: e.message }); });
    if(bodyBuf) req.write(bodyBuf);
    req.end();
  });
}
function md5Hex(buf){
  return crypto.createHash('md5').update(buf).digest('hex');
}
/* 兼容用户直接粘贴整段 Cookie：自动提取 BDUSS / STOKEN */
function normBduss(v){
  if(!v) return '';
  v = String(v).trim();
  var m = v.match(/BDUSS=([^;\s]+)/i);
  return m ? m[1] : v;
}
function normStoken(v){
  if(!v) return '';
  v = String(v).trim();
  var m = v.match(/STOKEN=([^;\s]+)/i);
  return m ? m[1] : '';
}
/* 获取 bdstoken（网页接口每次上传需带；需 BDUSS + STOKEN） */
async function bdGetToken(bduss, stoken){
  if(!stoken) return { ok: false, error: '凭证缺少 STOKEN：请复制包含 BDUSS 和 STOKEN 的完整 Cookie（从「网络 → Fetch/XHR → 请求标头 → Cookie」整行复制）' };
  var r = await bdRequest({
    bduss: bduss, stoken: stoken,
    path: '/api/gettemplatevariable?fields=[%22bdstoken%22]&clienttype=0&app_id=' + BD_APPID + '&web=1'
  });
  if(r.json && r.json.errno === 0 && r.json.result && r.json.result.bdstoken){
    return { ok: true, token: r.json.result.bdstoken };
  }
  return { ok: false, error: '获取网盘会话凭证失败（登录凭证无效或已过期）', errno: r.json && r.json.errno, raw: (r.raw || '').slice(0, 160) };
}
/* 验证 BDUSS：供界面「验证」按钮使用 */
async function bdTestBduss(rawCookie){
  var bduss = normBduss(rawCookie), stoken = normStoken(rawCookie);
  var t = await bdGetToken(bduss, stoken);
  if(t.ok) return { ok: true, msg: '凭证有效，可直接上传' };
  return { ok: false, error: t.error + (t.errno ? '（errno=' + t.errno + '）' : '') };
}
ipcMain.handle('net:bd-test', async (_e, rawCookie) => bdTestBduss(rawCookie));
/* ---------- 内置百度登录窗：点「登录百度账号」→ 弹窗扫码/账号登录 → 自动获取并保存凭证 ---------- */
var bdLoginWin = null;
var bdLoginTimer = null;
ipcMain.handle('net:bd-login', async function(){
  if(bdLoginWin && !bdLoginWin.isDestroyed()) return { ok: false, error: '登录窗口已打开，请先完成或关闭它' };
  var done = false;
  return new Promise(function(resolve){
    var win = new BrowserWindow({
      width: 980, height: 720,
      title: '登录百度账号 - 炫阅写作',
      autoHideMenuBar: true,
      backgroundColor: '#FFFFFF',
      webPreferences: {
        contextIsolation: true, nodeIntegration: false, sandbox: true,
        /* 独立持久分区：登录态与主程序隔离，避免自动关窗误判 */
        partition: 'bd-login'
      }
    });
    bdLoginWin = win;
    /* 加载百度网盘首页：页面自带扫码/账号登录弹窗 */
    win.loadURL('https://pan.baidu.com/');
    /* 登录流程不需要弹出新窗口（拦截「下载App」等外链新窗口） */
    win.webContents.setWindowOpenHandler(function(){ return { action: 'deny' }; });
    var tries = 0;
    bdLoginTimer = setInterval(function(){
      tries++;
      win.webContents.session.cookies.get({}).then(function(cookies){
        var bduss = '', stoken = '';
        for(var i = 0; i < cookies.length; i++){
          if(cookies[i].name === 'BDUSS' && cookies[i].value) bduss = cookies[i].value;
          else if(cookies[i].name === 'STOKEN' && cookies[i].value) stoken = cookies[i].value;
        }
        if(bduss && stoken && !done){
          done = true;
          clearInterval(bdLoginTimer); bdLoginTimer = null;
          var cookieStr = 'BDUSS=' + bduss + '; STOKEN=' + stoken;
          try{
            if(!syncCfg.net) syncCfg.net = {};
            if(!syncCfg.net.baidu) syncCfg.net.baidu = {};
            syncCfg.net.baidu.bduss = cookieStr;
            saveSyncConfig();
          }catch(e){}
          /* 抓到凭证后不自动关窗：显示「登录成功」确认页，窗口保留等用户手动关闭 */
          try{
            win.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
              '<html><body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:Microsoft YaHei;background:#fff">' +
              '<div style="width:64px;height:64px;border-radius:50%;background:#26a69a;color:#fff;font-size:34px;display:flex;align-items:center;justify-content:center;margin-bottom:18px">✓</div>' +
              '<div style="font-size:18px;color:#333;margin-bottom:10px">登录成功，凭证已保存到炫阅写作</div>' +
              '<div style="font-size:13px;color:#888">自动上传可直接使用，此窗口现在可以关闭了</div>' +
              '</body></html>'));
          }catch(e){}
          resolve({ ok: true, msg: '登录成功，凭证已保存', cookie: cookieStr });
        } else if(tries > 720 && !done){
          clearInterval(bdLoginTimer); bdLoginTimer = null;
          if(!win.isDestroyed()) win.destroy();
          resolve({ ok: false, error: '登录超时（12 分钟），请重新尝试' });
        }
      }).catch(function(){});
    }, 1000);
    win.on('closed', function(){
      if(bdLoginTimer){ clearInterval(bdLoginTimer); bdLoginTimer = null; }
      if(!done) resolve({ ok: false, error: '已取消登录' });
      bdLoginWin = null;
    });
  });
});
/* 直传：precreate → 分片上传 → create */
async function baiduDirectUpload(bduss, stoken, buf, name, preToken){
  var t = preToken || await bdGetToken(bduss, stoken);
  if(!t.ok) return t;
  var path = '/' + name;
  var size = buf.length;
  var blockMd5 = md5Hex(buf);
  var preBody = querystring.stringify({
    path: path, size: size, isdir: '0', autoinit: '1', rtype: '1',
    block_list: JSON.stringify([blockMd5]),
    bdstoken: t.token, app_id: BD_APPID, clienttype: '0', web: '1'
  });
  var pre = await bdRequest({
    bduss: bduss, stoken: stoken,
    path: '/api/precreate?clienttype=0&app_id=' + BD_APPID + '&web=1',
    method: 'POST'
  }, Buffer.from(preBody, 'utf8'), true);
  var uploadid = pre.json && pre.json.uploadid || '';
  if(pre.json && pre.json.errno === 0 && uploadid && pre.json.block_list && pre.json.block_list.length === 1 && pre.json.block_list[0] === blockMd5){
    return bdCreate(bduss, stoken, t.token, path, size, uploadid, [blockMd5]);
  }
  if(!pre.json || pre.json.errno !== 0){
    return { ok: false, error: '百度接口返回错误：' + (pre.json ? 'errno=' + pre.json.errno : (pre.raw || '').slice(0, 120)) };
  }
  var boundary = '----xywx' + Date.now();
  var upBuf = Buffer.concat([
    Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="' + name + '"\r\nContent-Type: application/octet-stream\r\n\r\n', 'utf8'),
    buf,
    Buffer.from('\r\n--' + boundary + '--\r\n', 'utf8')
  ]);
  var up = await bdRequest({
    bduss: bduss, stoken: stoken,
    host: 'pcs.baidu.com',
    path: '/rest/2.0/pcs/superfile2?method=upload&app_id=' + BD_APPID + '&clienttype=0&web=1&type=tmpfile&path=' + encodeURIComponent(path) + '&partseq=0&partoffset=0&uploadid=' + encodeURIComponent(uploadid) + '&vip=1',
    method: 'POST'
  }, upBuf, false, boundary);
  if(!up.json || (!up.json.md5) || up.json.error_code){
    return { ok: false, error: '分片上传失败：' + (up.json ? (up.json.error_msg || 'errno=' + up.json.errno) : (up.raw || '').slice(0, 120)) };
  }
  return bdCreate(bduss, stoken, t.token, path, size, uploadid, [up.json.md5]);
}
function bdCreate(bduss, stoken, token, path, size, uploadid, blockList){
  var body = querystring.stringify({
    path: path, size: size, isdir: '0', rtype: '1', target_path: '/',
    uploadid: uploadid, block_list: JSON.stringify(blockList),
    bdstoken: token, app_id: BD_APPID, clienttype: '0', web: '1'
  });
  return bdRequest({
    bduss: bduss, stoken: stoken,
    path: '/api/create?clienttype=0&app_id=' + BD_APPID + '&web=1',
    method: 'POST'
  }, Buffer.from(body, 'utf8'), true).then(function(r){
    if(r.json && r.json.errno === 0){
      return { ok: true, path: path, msg: '已直传到百度网盘：' + path };
    }
    return { ok: false, error: '百度创建文件失败：' + (r.json ? 'errno=' + r.json.errno : (r.raw || '').slice(0, 120)) };
  });
}
/* 网盘上传统一入口：直传（百度）或客户端目录 */
function netDoUpload(c, settingsJson, prefix){
  var mode = c.mode || 'dir';
  if(mode === 'direct' && (c.provider || 'baidu') === 'baidu'){
    return Promise.resolve().then(async function(){
      if(!c.bduss) return { ok: false, error: '未填写百度登录凭证，请先在「直接上传网盘」模式里粘贴 Cookie（含 BDUSS 和 STOKEN）' };
      var name = zipName(prefix || 'xywx-backup');
      var bduss = normBduss(c.bduss), stoken = normStoken(c.bduss);
      /* 先拿一次会话凭证：凭证失效就直接返回，不用把整个素材库压成包（那一步要好几秒，会把界面冻住） */
      var tok = await bdGetToken(bduss, stoken);
      if(!tok || !tok.ok) return tok || { ok: false, error: '获取网盘会话凭证失败' };
      var buf;
      try { buf = buildBackupZip(settingsJson || '{}'); }
      catch(e){ return { ok: false, error: '打包失败：' + e.message }; }
      return baiduDirectUpload(bduss, stoken, buf, name, tok);
    });
  }
  return Promise.resolve(netUploadOnce(c, settingsJson, prefix));
}
ipcMain.handle('net:upload', async (_e, cfg, settingsJson) => {
  var c = cfg || {};
  var r = await netDoUpload(c, settingsJson || '{}', 'xywx-backup');
  if(r.ok) markNetUploaded(c.provider || 'baidu');
  return r;
});
/* 网盘自动上传：勾选后按设定间隔（默认 20 分钟）自动上传；仅当客户端在线且距上次上传超过间隔时触发 */
var netTimer = null;
function scheduleNetAuto(){
  if(netTimer){ clearInterval(netTimer); netTimer = null; }
  netTimer = setInterval(async function(){
    var net = syncCfg.net || {};
    var list = ['baidu', 'quark'];
    for(var i = 0; i < list.length; i++){
      var prov = list[i];
      var c = net[prov];
      if(!c || !c.auto) continue;
      var min = Number(c.autoMin) || 20;
      var last = c.lastUpload ? new Date(c.lastUpload).getTime() : 0;
      if(Date.now() - last < min * 60 * 1000) continue;
      /* 侧边栏「网盘」显示未连接（客户端没开）时，自动上传整个不激活：不打包、不上传 */
      var d = netDisk({ provider: prov });
      if(!(await procOnlineAsync(d.proc))) continue;
      var r = await netDoUpload({ provider: prov, exe: c.exe, path: c.path, mode: c.mode, bduss: c.bduss }, '{}', 'xywx-backup-auto');
      if(r.ok) markNetUploaded(prov);
    }
  }, 60 * 1000);
}
scheduleNetAuto();

/* 服务器自动同步：启用后每 30 分钟自动上传一次 */
var syncTimer = null;
function scheduleAutoSvr(){
  if(syncTimer){ clearInterval(syncTimer); syncTimer = null; }
  var s = syncCfg.svr || {};
  if(!s.auto || !s.ip || !s.pass) return;
  syncTimer = setInterval(function(){
    sftpUploadOnce(syncCfg.svr, '{}', 'xywx-backup-auto').catch(function(){});
  }, 30 * 60 * 1000);
}
scheduleAutoSvr();

/* ================= 偏好文件（记住导出目录等） ================= */
function getPrefsFile(){ return path.join(app.getPath("userData"), "prefs.json"); }
function loadPrefs(){
  try{ return JSON.parse(fs.readFileSync(getPrefsFile(), "utf8")) || {}; }catch(e){ return {}; }
}
function savePrefs(pref){
  try{ fs.mkdirSync(path.dirname(getPrefsFile()), { recursive: true }); fs.writeFileSync(getPrefsFile(), JSON.stringify(pref || {}, null, 2), "utf8"); }catch(e){}
}

/* ================= 数据迁移包：整站搬到新电脑 ================= */
function buildMigrateZip(){
  var AdmZip = require("adm-zip");
  var zip = new AdmZip();
  var ud = app.getPath("userData");
  var worksPath = getDataFile();
  if(fs.existsSync(worksPath)) zip.addLocalFile(worksPath);
  addDirToZip(zip, getLibRoot(), "素材库");
  addDirToZip(zip, path.join(ud, "fonts"), "fonts");
  addDirToZip(zip, path.join(ud, "bgs"), "bgs");
  addDirToZip(zip, path.join(ud, "covers"), "covers");
  var dbPath = path.join(ud, "data", "xywx.db");
  if(fs.existsSync(dbPath)) zip.addLocalFile(dbPath, "data");
  var lcPath = getLibConfigFile();
  if(fs.existsSync(lcPath)) zip.addLocalFile(lcPath);
  ["edstyle.json", "sync-config.json", "prefs.json"].forEach(function(f){
    var fp = path.join(ud, f);
    if(fs.existsSync(fp)) zip.addLocalFile(fp);
  });
  zip.addFile("info.json", Buffer.from(JSON.stringify({
    app: "炫阅写作", kind: "migrate", version: "0.2",
    time: new Date().toISOString(), localTime: new Date().toLocaleString("zh-CN"),
    note: "包含书稿 works.json、素材库、封面、字体、背景、编辑器样式与偏好设置"
  }, null, 2), "utf8"));
  return zip;
}

ipcMain.handle("backup:export", async () => {
  try{
    var def = "炫阅写作数据包-" + new Date().toISOString().slice(0, 10) + ".zip";
    var r = await dialog.showSaveDialog(mainWindow, {
      title: "导出数据包（换电脑时带到新机恢复）",
      defaultPath: path.join(app.getPath("documents"), def),
      filters: [{ name: "压缩包", extensions: ["zip"] }]
    });
    if(r.canceled || !r.filePath) return { ok: false, error: "已取消" };
    var zip = buildMigrateZip();
    zip.writeZip(r.filePath);
    var size = 0;
    try{ size = fs.statSync(r.filePath).size; }catch(e){}
    return { ok: true, path: r.filePath, entries: zip.getEntries().length, size: size };
  }catch(e){ return { ok: false, error: String((e && e.message) || e) }; }
});

ipcMain.handle("backup:import", async () => {
  try{
    var r = await dialog.showOpenDialog(mainWindow, {
      title: "选择炫阅写作数据包",
      filters: [{ name: "压缩包", extensions: ["zip"] }],
      properties: ["openFile"]
    });
    if(r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, error: "已取消" };
    var AdmZip = require("adm-zip");
    var zip = new AdmZip(r.filePaths[0]);
    var names = zip.getEntries().map(function(en){ return en.entryName; });
    if(!names.length) return { ok: false, error: "压缩包是空的" };
    var shaped = names.some(function(n){ return /^works\.json$/.test(n); }) || names.some(function(n){ return n.indexOf("素材库") === 0; }) || names.some(function(n){ return /^info\.json$/.test(n); });
    if(!shaped) return { ok: false, error: "这不像是炫阅写作的数据包" };
    var ud = app.getPath("userData");
    var wf = getDataFile();
    var bak = "";
    if(fs.existsSync(wf)){ bak = wf + ".bak-" + Date.now(); fs.copyFileSync(wf, bak); }
    zip.extractAllTo(ud, true);
    return { ok: true, entries: names.length, backup: bak };
  }catch(e){ return { ok: false, error: String((e && e.message) || e) }; }
});

ipcMain.handle("app:relaunch", () => {
  try{ app.relaunch(); app.exit(0); }catch(e){}
  return { ok: true };
});

ipcMain.handle("os:open-path", async (_e, target) => {
  try{
    var shell = require("electron").shell;
    var p2 = String(target || "");
    if(!p2 || !fs.existsSync(p2)) return { ok: false, error: "文件不存在" };
    await shell.openPath(p2);
    return { ok: true };
  }catch(e){ return { ok: false, error: String((e && e.message) || e) }; }
});

/* ================= 章节快照：切换章节前自动留一份 ================= */
var SNAP_KEEP = 30;
function snapDir(bookId, chId){
  return path.join(app.getPath("userData"), "snapshots", String(bookId || "x"), String(chId || "y"));
}
function stripTagsMain(html){
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"");
}

ipcMain.handle("snap:save", async (_e, payload) => {
  try{
    var bookId = String((payload && payload.bookId) || "");
    var chId = String((payload && payload.chId) || "");
    if(!bookId || !chId) return { ok: false, error: "缺少章节标识" };
    var content = String((payload && payload.content) || "");
    if(!stripTagsMain(content).replace(/\s/g, "").length) return { ok: true, skipped: "empty" };
    var dir = snapDir(bookId, chId);
    fs.mkdirSync(dir, { recursive: true });
    var files = fs.readdirSync(dir).filter(function(f){ return /\.json$/.test(f); }).sort();
    var body = stripTagsMain(content).replace(/\s/g, "");
    if(files.length){
      var last = files[files.length - 1];
      try{
        var prev = JSON.parse(fs.readFileSync(path.join(dir, last), "utf8"));
        if(stripTagsMain(prev.content).replace(/\s/g, "") === body) return { ok: true, skipped: "same" };
      }catch(e){}
    }
    var ts = Date.now();
    fs.writeFileSync(path.join(dir, ts + ".json"), JSON.stringify({
      ts: ts, title: String((payload && payload.title) || ""), content: content
    }), "utf8");
    files = fs.readdirSync(dir).filter(function(f){ return /\.json$/.test(f); }).sort();
    while(files.length > SNAP_KEEP){ try{ fs.unlinkSync(path.join(dir, files.shift())); }catch(e){} }
    return { ok: true, ts: ts };
  }catch(e){ return { ok: false, error: String((e && e.message) || e) }; }
});

ipcMain.handle("snap:list", async (_e, payload) => {
  try{
    var dir = snapDir((payload && payload.bookId), (payload && payload.chId));
    if(!fs.existsSync(dir)) return { ok: true, items: [] };
    var items = [];
    fs.readdirSync(dir).forEach(function(f){
      if(!/\.json$/.test(f)) return;
      try{
        var o = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
        items.push({ file: f, ts: o.ts || 0, title: o.title || "", words: countWords(stripTagsMain(o.content)) });
      }catch(e){}
    });
    items.sort(function(a, b){ return b.ts - a.ts; });
    return { ok: true, items: items };
  }catch(e){ return { ok: false, error: String((e && e.message) || e), items: [] }; }
});

ipcMain.handle("snap:read", async (_e, payload) => {
  try{
    var dir = snapDir((payload && payload.bookId), (payload && payload.chId));
    var f = path.join(dir, path.basename(String((payload && payload.file) || "")));
    if(!fs.existsSync(f)) return { ok: false, error: "快照不存在" };
    var o = JSON.parse(fs.readFileSync(f, "utf8"));
    return { ok: true, title: o.title || "", content: o.content || "", ts: o.ts || 0 };
  }catch(e){ return { ok: false, error: String((e && e.message) || e) }; }
});

/* ================= 全文搜索：书稿正文 + 素材库 ================= */
function snippetAround(text, idx, len){
  var from = Math.max(0, idx - 40);
  var to = Math.min(text.length, idx + len + 60);
  return (from > 0 ? "…" : "") + text.slice(from, to).replace(/\n+/g, " ") + (to < text.length ? "…" : "");
}
function countOcc(text, lower){
  var n = 0, i = 0;
  var low = String(text || "").toLowerCase();
  while(true){ var k = low.indexOf(lower, i); if(k < 0) break; n++; i = k + lower.length; if(n > 999) break; }
  return n;
}

/* ================= 码字统计：按天记录真实增量 ================= */
function getStatsFile(){ return path.join(app.getPath("userData"), "stats.json"); }
function loadStats(){
  try{
    var o = JSON.parse(fs.readFileSync(getStatsFile(), "utf8")) || {};
    if(!o.days || typeof o.days !== "object") o.days = {};
    if(!o.target) o.target = 4000;
    return o;
  }catch(e){ return { days: {}, target: 4000 }; }
}
function saveStats(o){
  try{ fs.mkdirSync(path.dirname(getStatsFile()), { recursive: true }); fs.writeFileSync(getStatsFile(), JSON.stringify(o, null, 2), "utf8"); }catch(e){}
}
function dayKey(d){
  var x = d || new Date();
  var p = function(n){ return (n < 10 ? "0" : "") + n; };
  return x.getFullYear() + "-" + p(x.getMonth() + 1) + "-" + p(x.getDate());
}
ipcMain.handle("stats:get", async () => {
  var o = loadStats();
  var days = {};
  var now = new Date();
  for(var i = 0; i < 40; i++){
    var k = dayKey(new Date(now.getTime() - i * 86400000));
    if(o.days[k]) days[k] = o.days[k];
  }
  return { ok: true, days: days, target: o.target || 4000, today: dayKey() };
});
ipcMain.handle("stats:add", async (_e, delta) => {
  var n = Math.round(Number(delta) || 0);
  if(!n || n < 0) return { ok: true, added: 0 };
  var o = loadStats();
  var k = dayKey();
  o.days[k] = (o.days[k] || 0) + n;
  var keys = Object.keys(o.days).sort();
  while(keys.length > 400){ delete o.days[keys.shift()]; }
  saveStats(o);
  return { ok: true, today: o.days[k], added: n };
});
ipcMain.handle("stats:set-target", async (_e, n) => {
  var o = loadStats();
  var v = Math.max(0, Math.round(Number(n) || 0));
  o.target = v || 4000;
  saveStats(o);
  return { ok: true, target: o.target };
});

/* ================= 导出 Word：docx 即 zip + OOXML，用 adm-zip 现拼 ================= */
function xmlEsc(s){
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}
function wPara(text, opts){
  var o = opts || {};
  var pPr = "<w:pPr>";
  if(o.heading) pPr += '<w:pStyle w:val="Heading' + o.heading + '"/>';
  if(o.indent) pPr += '<w:ind w:firstLineChars="200"/>';
  pPr += "</w:pPr>";
  var rPr = "<w:rPr>";
  if(o.bold) rPr += "<w:b/>";
  rPr += "</w:rPr>";
  return "<w:p>" + pPr + "<w:r>" + rPr + '<w:t xml:space="preserve">' + xmlEsc(text) + "</w:t></w:r></w:p>";
}
function buildDocx(title, chapters){
  var body = [];
  if(String(title || "").trim()) body.push(wPara(title, { heading: 1 }));
  chapters.forEach(function(ch){
    body.push(wPara(String(ch.title || ""), { heading: 2 }));
    var lines = String(ch.text || "").split(/\r?\n/);
    var blank = false;
    lines.forEach(function(ln){
      var t = ln.replace(/\s+$/, "");
      if(!t.trim()){ if(!blank){ body.push(wPara("", {})); blank = true; } return; }
      blank = false;
      body.push(wPara(t.replace(/^[ \t]+/, ""), { indent: true }));
    });
  });
  var doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
    + body.join("")
    + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'
    + '</w:body></w:document>';
  var styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体" w:hAnsi="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/><w:spacing w:before="240" w:after="360"/></w:pPr><w:rPr><w:rFonts w:eastAsia="黑体"/><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>'
    + '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="280" w:after="140"/></w:pPr><w:rPr><w:rFonts w:eastAsia="黑体"/><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>'
    + '</w:styles>';
  var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
    + '</Types>';
  var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
    + '</Relationships>';
  var drels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
    + '</Relationships>';
  var AdmZip = require("adm-zip");
  var zip = new AdmZip();
  zip.addFile("[Content_Types].xml", Buffer.from(ct, "utf8"));
  zip.addFile("_rels/.rels", Buffer.from(rels, "utf8"));
  zip.addFile("word/document.xml", Buffer.from(doc, "utf8"));
  zip.addFile("word/styles.xml", Buffer.from(styles, "utf8"));
  zip.addFile("word/_rels/document.xml.rels", Buffer.from(drels, "utf8"));
  return zip.toBuffer();
}

/* ================= 通用导出：TXT / DOC / DOCX / PDF（可合并、可逐章） ================= */
/* 卷名只在「多卷合集」里当一次分隔标题出现；单卷（尤其默认的「第一卷」）不再每章重复 */
function exChapterHead(it){
  return String((it && it.title) || '').trim();
}
function exVolOf(it){ return String((it && it.vol) || '').trim(); }
function exMultiVol(items){
  var seen = [];
  (items || []).forEach(function(it){
    var v = exVolOf(it);
    if(v && seen.indexOf(v) < 0) seen.push(v);
  });
  return seen.length > 1;
}
function exVolGroups(items){
  var multi = exMultiVol(items), groups = [], last = null, cur = null;
  (items || []).forEach(function(it){
    var v = multi ? exVolOf(it) : '';
    if(!cur || v !== last){ cur = { vol: v, items: [] }; groups.push(cur); last = v; }
    cur.items.push(it);
  });
  return groups;
}
function exPlain(title, items){
  var out = [];
  if(title) out.push('《' + title + '》');
  exVolGroups(items).forEach(function(g){
    if(g.vol) out.push('【' + g.vol + '】');
    g.items.forEach(function(it){
      out.push(exChapterHead(it) + '\n\n' + String((it && it.body) || '').replace(/\r\n/g, '\n').trim());
    });
  });
  return out.join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
function exHtmlEsc(v){
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function exDocHtml(title, items){
  var body = [];
  if(String(title || '').trim()) body.push('<h1>' + exHtmlEsc('《' + title + '》') + '</h1>');
  exVolGroups(items).forEach(function(g){
    if(g.vol) body.push('<h2 class="vol">' + exHtmlEsc('【' + g.vol + '】') + '</h2>');
    g.items.forEach(function(it){
    var head = exChapterHead(it).split('\n').filter(function(x){ return x.trim(); });
    head.forEach(function(h){ body.push('<h2>' + exHtmlEsc(h) + '</h2>'); });
    var __blank = false;
    String((it && it.body) || '').split(/\r?\n/).forEach(function(ln){
      var t = ln.replace(/\s+$/, '').replace(/^[ \t]+/, '');
      if(!t.trim()){
        /* 空行保留成空段落：排版选了「段间空一行」时 doc / pdf 才能看出段间空行 */
        if(!__blank && body.length) { body.push('<p class="gap">&nbsp;</p>'); __blank = true; }
        return;
      }
      __blank = false;
      body.push('<p>' + exHtmlEsc(t) + '</p>');
    });
    });
  });
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + exHtmlEsc(title) + '</title>'
    + '<style>@page{size:A4;margin:0}body{font-family:"宋体",serif;font-size:12pt;line-height:1.6;color:#000;margin:0}'
    + 'h1{font-family:"黑体";font-size:18pt;text-align:center;font-weight:bold;margin:0 0 18pt}'
    + 'h2{font-family:"黑体";font-size:14pt;font-weight:bold;margin:16pt 0 8pt}'
    + 'h2.vol{font-family:"黑体";font-size:16pt;font-weight:bold;text-align:center;margin:22pt 0 10pt}'
    + 'p{margin:0 0 6pt;text-indent:2em;text-align:justify}</style></head><body>'
    + body.join('') + '</body></html>';
}
async function exPdf(html){
  var tmp = path.join(app.getPath('temp'), 'xywx-export-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.html');
  fs.writeFileSync(tmp, html, 'utf8');
  var win = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { offscreen: true, javascript: false } });
  try{
    await win.loadFile(tmp);
    var buf = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.98, bottom: 0.98, left: 0.98, right: 0.98 }
    });
    return buf;
  } finally {
    try{ win.destroy(); }catch(e){}
    try{ fs.unlinkSync(tmp); }catch(e){}
  }
}
function exWrite(filePath, fmt, title, items){
  if(fmt === 'docx'){
    var chs = [];
    exVolGroups(items).forEach(function(g){
      if(g.vol) chs.push({ title: '【' + g.vol + '】', text: '' });
      g.items.forEach(function(it){ chs.push({ title: exChapterHead(it).replace(/\n+/g, '　'), text: String((it && it.body) || '') }); });
    });
    fs.writeFileSync(filePath, buildDocx(String(title || ''), chs));
    return Promise.resolve();
  }
  if(fmt === 'doc'){ fs.writeFileSync(filePath, '\ufeff' + exDocHtml(title, items), 'utf8'); return Promise.resolve(); }
  if(fmt === 'pdf'){ return exPdf(exDocHtml(title, items)).then(function(buf){ fs.writeFileSync(filePath, buf); }); }
  fs.writeFileSync(filePath, exPlain(title, items), 'utf8');
  return Promise.resolve();
}
function exSafeName(v, max){
  return String(v == null ? '' : v).replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, max || 110) || '未命名';
}
function exUnique(dir, base, ext){
  var safe = exSafeName(base, 100);
  var target = path.join(dir, safe + ext);
  var n = 1;
  while(fs.existsSync(target)){ target = path.join(dir, safe + '(' + (n++) + ')' + ext); }
  return target;
}
ipcMain.handle('ed:export-docs', async (_e, payload) => {
  try{
    var p = payload || {};
    var items = Array.isArray(p.items) ? p.items : [];
    if(!items.length) return { ok: false, error: '没有可导出的内容' };
    var fmt = String(p.format || 'txt').toLowerCase();
    if(['txt', 'doc', 'docx', 'pdf'].indexOf(fmt) < 0) fmt = 'txt';
    var mode = p.mode === 'each' ? 'each' : 'merge';
    var title = String(p.title || '导出');
    var prefs = loadPrefs();
    var ext = '.' + fmt;
    var baseDir = (prefs.exportDir && fs.existsSync(prefs.exportDir)) ? prefs.exportDir : undefined;
    var filters = fmt === 'pdf' ? [{ name: 'PDF 文件', extensions: ['pdf'] }]
      : fmt === 'docx' ? [{ name: 'Word 文档', extensions: ['docx'] }]
      : fmt === 'doc' ? [{ name: 'Word 97-2003 文档', extensions: ['doc'] }]
      : [{ name: '文本文件', extensions: ['txt'] }];
    var written = 0, failed = [], outPath = '', outDir = '';
    /* 自动化测试用：设置该环境变量时跳过系统对话框，直接写到指定目录 */
    var testDir = process.env.XYWX_EXPORT_DIR || '';
    if(testDir){ try{ fs.mkdirSync(testDir, { recursive: true }); }catch(e){} }

    if(mode === 'merge' && testDir){
      var tf = path.join(testDir, exSafeName(title, 80) + ext);
      await exWrite(tf, fmt, title, items);
      return { ok: true, path: tf, dir: '', written: 1, failed: [], format: fmt, mode: mode };
    }
    if(mode === 'each' && testDir){
      for(var ti = 0; ti < items.length; ti++){
        var tit = items[ti];
        try{
          await exWrite(path.join(testDir, exSafeName((tit && tit.name) || ('第' + (ti + 1) + '章'), 100) + ext), fmt, '', [tit]);
          written++;
        }catch(e3){ failed.push(String((tit && tit.name) || '?') + '：' + String((e3 && e3.message) || e3)); }
      }
      return { ok: true, path: '', dir: testDir, written: written, failed: failed, format: fmt, mode: mode };
    }

    if(mode === 'merge'){
      var def = path.join(baseDir || app.getPath('documents'), exSafeName(title, 80) + ext);
      var r = await dialog.showSaveDialog(mainWindow, { title: '导出', defaultPath: def, filters: filters });
      if(r.canceled || !r.filePath) return { ok: false, error: '已取消' };
      var fp = r.filePath;
      if(path.extname(fp).toLowerCase() !== ext) fp += ext;
      await exWrite(fp, fmt, title, items);
      written = 1;
      outPath = fp;
      try{ var pr1 = loadPrefs(); pr1.exportDir = path.dirname(fp); savePrefs(pr1); }catch(e){}
    }else{
      var pick = await dialog.showOpenDialog(mainWindow, {
        title: '选择导出文件夹',
        properties: ['openDirectory', 'createDirectory'],
        defaultPath: baseDir
      });
      if(pick.canceled || !pick.filePaths || !pick.filePaths.length) return { ok: false, error: '已取消' };
      outDir = pick.filePaths[0];
      for(var i = 0; i < items.length; i++){
        var it = items[i];
        try{
          var target = exUnique(outDir, (it && it.name) || ('第' + (i + 1) + '章'), ext);
          await exWrite(target, fmt, '', [it]);
          written++;
        }catch(e2){
          failed.push(String((it && it.name) || '?') + '：' + String((e2 && e2.message) || e2));
        }
      }
      try{ var pr2 = loadPrefs(); pr2.exportDir = outDir; savePrefs(pr2); }catch(e){}
    }
    return { ok: true, path: outPath, dir: outDir, written: written, failed: failed, format: fmt, mode: mode };
  }catch(e){
    return { ok: false, error: String((e && e.message) || e) };
  }
});
ipcMain.handle("ed:export-word", async (_e, payload) => {
  try{
    var p = payload || {};
    var chapters = Array.isArray(p.chapters) ? p.chapters : [];
    if(!chapters.length) return { ok: false, error: "没有可导出的内容" };
    var prefs = loadPrefs();
    var safeName = String(p.fileName || p.title || "炫阅写作").replace(/[\\/:*?"<>|]/g, "_").slice(0, 80);
    var defPath = safeName + ".docx";
    if(prefs.exportDir && fs.existsSync(prefs.exportDir)) defPath = path.join(prefs.exportDir, defPath);
    var r = await dialog.showSaveDialog(mainWindow, { title: "导出 Word 文档", defaultPath: defPath, filters: [{ name: "Word 文档", extensions: ["docx"] }] });
    if(r.canceled || !r.filePath) return { ok: false, error: "已取消" };
    var buf = buildDocx(String(p.title || safeName), chapters);
    fs.writeFileSync(r.filePath, buf);
    try{ var pr2 = loadPrefs(); pr2.exportDir = path.dirname(r.filePath); savePrefs(pr2); }catch(e){}
    return { ok: true, path: r.filePath, bytes: buf.length };
  }catch(e){
    return { ok: false, error: String((e && e.message) || e) };
  }
});

ipcMain.handle("search:all", async (_e, rawKw) => {
  try{
    var kw = String(rawKw || "").trim();
    if(!kw) return { ok: true, books: [], files: [], scanned: 0, truncated: false };
    var lower = kw.toLowerCase();
    var books = [], filesOut = [];

    var data = null;
    try{ data = JSON.parse(fs.readFileSync(getDataFile(), "utf8")); }catch(e){}
    if(data){
      ["novel", "short", "drama"].forEach(function(t){
        (data[t] || []).forEach(function(w){
          ((w && w.vols) || []).forEach(function(v){
            ((v && v.chapters) || []).forEach(function(c){
              if(books.length >= 80) return;
              var txt = stripTagsMain(c.content || "");
              var idx = txt.toLowerCase().indexOf(lower);
              if(idx < 0) return;
              books.push({
                type: t, bookId: w.id, bookTitle: w.title || "未命名",
                volTitle: v.title || "", chId: c.id, chTitle: c.title || "未命名章节",
                snippet: snippetAround(txt, idx, kw.length), hits: countOcc(txt, lower)
              });
            });
          });
        });
      });
    }

    var root = getLibRoot();
    var scanned = 0, MAXFILES = 1500;
    var EXT_OK = /\.(txt|md|markdown)$/i;
    (function walk(dir, depth){
      if(depth < 0 || scanned >= MAXFILES) return;
      var ents = [];
      try{ ents = fs.readdirSync(dir, { withFileTypes: true }); }catch(e){ return; }
      ents.forEach(function(d){
        if(scanned >= MAXFILES) return;
        var fp = path.join(dir, d.name);
        if(d.isDirectory()){
          if(d.name.charAt(0) !== "." && d.name !== "node_modules") walk(fp, depth - 1);
        } else if(EXT_OK.test(d.name)){
          scanned++;
          if(filesOut.length >= 80) return;
          try{
            var st = fs.statSync(fp);
            if(st.size > 8 * 1024 * 1024) return;
            var body = fs.readFileSync(fp, "utf8");
            var hit = body.toLowerCase().indexOf(lower);
            if(hit < 0) return;
            filesOut.push({
              path: fp, name: d.name, rel: path.relative(root, fp),
              snippet: snippetAround(body, hit, kw.length), hits: countOcc(body, lower)
            });
          }catch(e){}
        }
      });
    })(root, 4);

    return { ok: true, books: books, files: filesOut, scanned: scanned, truncated: scanned >= MAXFILES };
  }catch(e){ return { ok: false, error: String((e && e.message) || e), books: [], files: [] }; }
});
