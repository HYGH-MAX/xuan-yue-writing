"use strict";
/* ===== 数据 ===== */
var COVERS = [
  "linear-gradient(160deg,#2F6F6A,#1B3B38)",
  "linear-gradient(160deg,#3E5C76,#24344B)",
  "linear-gradient(160deg,#B9734A,#7C4429)",
  "linear-gradient(160deg,#8A4A5C,#5C2F3E)"
];
var TYPE_NAME = {novel:"长篇小说", short:"短篇小说", drama:"短剧剧本", library:"素材库"};
var DEFAULT_WORKS = {
  novel:[
    {id:"n1", title:"星海归途", words:286000},
    {id:"n2", title:"雾都夜行录", words:124000},
    {id:"n3", title:"山海拾遗", words:452000},
    {id:"n4", title:"长安幻夜", words:87000}
  ],
  short:[
    {id:"s1", title:"月光邮局", words:3200},
    {id:"s2", title:"巷口的面馆", words:6800},
    {id:"s3", title:"雨夜来客", words:2100},
    {id:"s4", title:"纸鸢", words:1500}
  ],
  drama:[
    {id:"d1", title:"重生之商战女王", words:108000},
    {id:"d2", title:"闪婚老公是豪门", words:82000},
    {id:"d3", title:"我靠直播翻红", words:65000},
    {id:"d4", title:"离婚后我成了首富", words:51000}
  ]
};
var WEEK_DATA = [];
var statToday = 0, statTarget = 4000;
var statsCache = { days: {}, target: 4000, today: "" };
var statsPending = 0, statsTimer = null;

/* 保存策略：只在内存里改数据，落盘合并成一次。
   以前每敲一段就 JSON.stringify 整个书库再同步写盘，书一大就卡死。 */
var __persistTimer = null, __persistDirty = false;
function persist(){
  __persistDirty = true;
  if(__persistTimer) return;
  __persistTimer = setTimeout(function(){
    __persistTimer = null;
    flushPersist();
  }, 500);
}
function flushPersist(){
  if(!__persistDirty) return;
  __persistDirty = false;
  var s;
  try{ s = JSON.stringify(works); }catch(e){ return; }
  if(window.xywx && window.xywx.saveWorks){
    window.xywx.saveWorks(s);
  }else{
    try{ localStorage.setItem("xywx_works_v1", s); }catch(e){}
  }
}
window.addEventListener("beforeunload", flushPersist);
document.addEventListener("visibilitychange", function(){ if(document.visibilityState === "hidden") flushPersist(); });
setInterval(flushPersist, 8000);

function fmtWords(n){
  if(n >= 10000){
    var w = (n/10000);
    return (w >= 100 ? Math.round(w) : Math.round(w*10)/10) + "万字";
  }
  return n.toLocaleString() + "字";
}

function normalizeWorks(w){
  if(!w.trash) w.trash = { books: [], chapters: [] };
  if(!Array.isArray(w.trash.books)) w.trash.books = [];
  if(!Array.isArray(w.trash.chapters)) w.trash.chapters = [];
  if(!w.settings) w.settings = {};
  if(w.settings.indent === undefined) w.settings.indent = true;
  if(w.settings.paraGap === undefined) w.settings.paraGap = true;
  ["novel", "short", "drama"].forEach(function(t){
    if(!Array.isArray(w[t])) w[t] = [];
    w[t].forEach(function(x){
      if(!x.id) x.id = "u" + Date.now() + Math.floor(Math.random() * 1000);
      /* 每本书自己的卷 / 章节回收站 */
      if(!x.trash) x.trash = { vols: [], chapters: [] };
      if(!Array.isArray(x.trash.vols)) x.trash.vols = [];
      if(!Array.isArray(x.trash.chapters)) x.trash.chapters = [];
      if(x.profile === undefined) x.profile = "";
      /* AI 创作助手数据：设定 / 大纲 / 细纲 / 例文 / 字数 */
      if(!x.aiPlan || typeof x.aiPlan !== "object"){
        x.aiPlan = { setting: "", outline: "", detail: "", examples: [], charsPerChapter: 2000, shortChars: 1000, shortTotal: 8000, detailN: 20, episodes: 60, totalWords: 100, totalCh: 500 };
      }
      if(!Array.isArray(x.aiPlan.examples)) x.aiPlan.examples = [];
    if(x.aiPlan.channel === undefined) x.aiPlan.channel = "any";
      if(x.aiPlan.charsPerChapter === undefined) x.aiPlan.charsPerChapter = 2000;
  if(x.aiPlan.shortChars === undefined) x.aiPlan.shortChars = 1000;
      if(x.aiPlan.shortTotal === undefined) x.aiPlan.shortTotal = 8000;
      if(x.aiPlan.targetWords === undefined) x.aiPlan.targetWords = x.aiPlan.shortTotal || 8000;
      if(x.aiPlan.detailN === undefined) x.aiPlan.detailN = 20;
      if(x.aiPlan.episodes === undefined) x.aiPlan.episodes = 60;
      if(x.aiPlan.totalWords === undefined) x.aiPlan.totalWords = 100;
      if(x.aiPlan.totalCh === undefined) x.aiPlan.totalCh = 500;
      /* 选题方向：想法 / 生成数量 / 方向列表 / 已选方向 */
      if(!x.aiPlan.topic || typeof x.aiPlan.topic !== "object") x.aiPlan.topic = { idea: "", count: 5, options: [], selected: "" };
      if(x.aiPlan.topic.count === undefined) x.aiPlan.topic.count = 5;
      if(!Array.isArray(x.aiPlan.topic.options)) x.aiPlan.topic.options = [];
      if(x.aiPlan.topic.selected === undefined) x.aiPlan.topic.selected = "";
      /* 创作模式：original 原创 / mimic 高仿 / exact 1:1 高仿 */
      if(x.aiPlan.mode === undefined) x.aiPlan.mode = "original";
      /* 迁移旧数据结构：chapters → 默认第一卷 */
      if(!Array.isArray(x.vols)){
        var oldCh = Array.isArray(x.chapters) ? x.chapters : [];
        x.vols = [{ id: "v" + Date.now() + Math.floor(Math.random() * 1000), title: "第一卷", chapters: oldCh }];
        delete x.chapters;
      }
      x.vols.forEach(function(v){
        if(!Array.isArray(v.chapters)) v.chapters = [];
        v.chapters.forEach(function(c){
          if(!c.id) c.id = "c" + Date.now() + Math.floor(Math.random() * 1000);
          if(!c.title) c.title = (t === "drama" ? "第一集" : "第一章");
          /* 旧数据字数缺失或未统计：按正文内容补算一次 */
          if(c.words === undefined || c.words === 0){
            var raw = c.content || "";
            if(String(raw).trim()){
              var dd = document.createElement("div");
              try{ dd.innerHTML = raw; }catch(e){}
              c.words = countText(dd.textContent || raw);
            }
          }
        });
      });
      /* 作品相关 = 一个卷（默认排在前面）：已有则复用，没有则把原作品相关正文迁移进"作品相关"卷 */
      var relIdx = -1;
      x.vols.forEach(function(v, i){ if(v.isRel || v.title === "作品相关"){ relIdx = i; v.isRel = true; } });
      var relChs = [];
      if(x.profile && String(x.profile).trim()){
        relChs.push({ id: "c" + Date.now() + Math.floor(Math.random() * 1000), title: "作品简介", content: x.profile, words: countText(x.profile) });
      }
      if(relIdx >= 0){
        var rv = x.vols[relIdx];
        if(rv.chapters.length === 0 && relChs.length) rv.chapters = relChs;
      }else{
        x.vols.unshift({ id: "v" + Date.now() + Math.floor(Math.random() * 1000), title: "作品相关", chapters: relChs, isRel: true });
      }
      /* 存在章节的作品，字数按卷内章节实际合计重算 */
      var sum = 0, hasCh = false;
      x.vols.forEach(function(v){
        v.chapters.forEach(function(c){ sum += (c.words || 0); hasCh = true; });
      });
      if(hasCh) x.words = sum;
    });
  });
  migrateTrashIntoBooks(w);
  return w;
}

/* ===== 章节编号：中文数字 / 阿拉伯数字互相转换 ===== */
function cnToNum(s){
  var nums = {"一":1,"二":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9};
  var total = 0, cur = 0;
  for(var i = 0; i < s.length; i++){
    var c = s[i];
    if(c === "零"){ cur = 0; continue; }
    if(nums[c]){ cur = nums[c]; continue; }
    if(c === "十"){ if(cur === 0) cur = 1; total += cur * 10; cur = 0; }
    else if(c === "百"){ if(cur === 0) cur = 1; total += cur * 100; cur = 0; }
    else if(c === "千"){ if(cur === 0) cur = 1; total += cur * 1000; cur = 0; }
  }
  if(cur) total += cur;
  return total;
}
function numToCn(n){
  var digits = ["零","一","二","三","四","五","六","七","八","九"];
  if(n < 10) return digits[n];
  if(n < 20) return "十" + (n % 10 ? digits[n % 10] : "");
  if(n < 100){
    var t = Math.floor(n / 10);
    return (t > 1 ? digits[t] : "十") + (n % 10 ? digits[n % 10] : "");
  }
  if(n < 1000){
    var h = Math.floor(n / 100);
    var rest = n % 100;
    return digits[h] + "百" + (rest ? numToCn(rest) : "");
  }
  if(n < 10000){
    var th = Math.floor(n / 1000);
    var rest2 = n % 1000;
    return digits[th] + "千" + (rest2 ? numToCn(rest2) : "");
  }
  return String(n);
}
/* ===== 术语：短剧剧本用「集」，长/短篇小说用「章」 ===== */
var TERM_TYPE = "novel";
var TERM_SAVED = [];
var TERM_PAIRS = [["导出章节","导出本集"],["删除章节","删除本集"],["章节标题","集标题"],["章节历史","分集历史"],["章节回收站","分集回收站"],["章节清单","集清单"],["未命名章节","未命名集"],["全部章节","全部集"],["章节","集"],["当前章","当前集"],["章号","集号"],["本章","本集"],["每章","每集"],["整章","整集"],["半章","半集"],["章","集"]];
var TERM_HOSTS = ["editorView","replaceMask","histMask","batchExpMask","aiFlowMask","trashView"];
var TERM_SKIP = ".ed-ch-name,.ai-flow-type,.be-name,.be-ch-title,.be-ch-body,.libcat-tag,.hist-ch-name";
function setTermType(t){
  var n = (t === "drama") ? "drama" : "novel";
  if(n === TERM_TYPE) return;
  TERM_TYPE = n;
  restoreTerms();
  if(n === "drama") applyTerms();
}
function UZ(){ return TERM_TYPE === "drama" ? "集" : "章"; }
function UZD(){ return TERM_TYPE === "drama" ? "集" : "章节"; }
function termSwap(s){
  for(var i = 0; i < TERM_PAIRS.length; i++){
    var p = TERM_PAIRS[i];
    if(s.indexOf(p[0]) >= 0) s = s.split(p[0]).join(p[1]);
  }
  return s;
}
function restoreTerms(){
  for(var i = TERM_SAVED.length - 1; i >= 0; i--){
    var it = TERM_SAVED[i];
    try{
      if(it.node){ if(it.node.isConnected) it.node.nodeValue = it.zh; }
      else if(it.el){ it.el.setAttribute(it.attr, it.zh); }
    }catch(e){}
  }
  TERM_SAVED = [];
}
/* 剧本：把已有章节里的「第N章」统一改成「第N集」（只动默认命名格式，不碰自拟名） */
function epNormalizeChapterTitles(w){
  if(!w) return;
  var changed = false;
  (w.vols || []).forEach(function(v){
    (v.chapters || []).forEach(function(c){
      if(c && c.title && /^第[一二三四五六七八九十百千零\d]+章/.test(c.title)){
        c.title = c.title.replace(/^第([一二三四五六七八九十百千零\d]+)章/, "第$1集");
        changed = true;
      }
    });
  });
  if(changed) persist();
}
var TERM_OBS = null;
function termWatch(){
  if(TERM_OBS || !window.MutationObserver) return;
  TERM_OBS = new MutationObserver(function(){
    if(TERM_TYPE !== "drama") return;
    clearTimeout(termWatch._t);
    termWatch._t = setTimeout(applyTerms, 0);
  });
  TERM_HOSTS.forEach(function(id){
    var r = document.getElementById(id);
    if(r) TERM_OBS.observe(r, { childList: true, subtree: true, characterData: true });
  });
}
function applyTerms(){
  if(TERM_TYPE !== "drama") return;
  TERM_HOSTS.forEach(function(id){
    var root = document.getElementById(id);
    if(!root) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function(n){
        var p = n.parentElement;
        if(p && p.closest && p.closest(TERM_SKIP)) return NodeFilter.FILTER_REJECT;
        if(!n.nodeValue || n.nodeValue.indexOf("章") < 0) return NodeFilter.FILTER_SKIP;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var list = [];
    while(w.nextNode()) list.push(w.currentNode);
    list.forEach(function(n){
      TERM_SAVED.push({ node: n, zh: n.nodeValue });
      n.nodeValue = termSwap(n.nodeValue);
    });
    Array.prototype.forEach.call(root.querySelectorAll("[placeholder],[title]"), function(el){
      ["placeholder","title"].forEach(function(attr){
        var v = el.getAttribute(attr);
        if(v && v.indexOf("章") >= 0){
          TERM_SAVED.push({ el: el, attr: attr, zh: v });
          el.setAttribute(attr, termSwap(v));
        }
      });
    });
  });
}
/* 提取章节标题中的编号：支持"第X章"后带副标题（如"第1章 相遇"、"第一章·开端"） */
function matchChNum(t){
  var m = (t || "").match(/^第([一二三四五六七八九十百千零]+|\d+)[章集]/);
  return m ? m[1] : null;
}
/* 按该卷已有章节的命名格式推断下一章标题：
   序号以最新章节（最后一章）为准续排（最新章节编号 + 1，与第一章是一还是1无关）；
   格式以最新章节的前两章（最后两章）为准：一致用该格式，不一致以最新章节格式为准 */
function nextChapterTitle(vol){
  var chs = vol.chapters || [];
  if(!chs.length) return "第一" + UZ();
  var fmtOf = function(ns){
    if(/^[一二三四五六七八九十百千零]+$/.test(ns)) return "cn";
    if(/^\d+$/.test(ns)) return "ar";
    return null;
  };
  /* 序号基准：最新章节（最后一章）的编号 + 1；
     最后一章无编号时向前找最近一个有编号的章节 */
  var base = null;
  for(var i = chs.length - 1; i >= 0; i--){
    var n = matchChNum(chs[i].title);
    if(n !== null){ base = { num: n, kind: fmtOf(n) }; break; }
  }
  /* 格式基准：最新章节的前两章（最后两章）。
     两章格式一致→用该格式；不一致→以最新章节格式为准；仅一章→按该章 */
  var last = chs[chs.length - 1];
  var prev = chs.length >= 2 ? chs[chs.length - 2] : null;
  var lN = matchChNum(last.title);
  var pN = prev ? matchChNum(prev.title) : null;
  var lF = lN !== null ? fmtOf(lN) : null;
  var pF = pN !== null ? fmtOf(pN) : null;
  var fmt;
  if(lF && pF && lF === pF) fmt = lF;   /* 最后两章格式一致 */
  else if(lF) fmt = lF;                 /* 不一致→以最新章节为准；或只有一章 */
  else if(pF) fmt = pF;                 /* 最新章节无编号→参考前一章 */
  else if(base) fmt = base.kind;
  else return "第一" + UZ();               /* 完全无编号→首单元兜底 */
  var nextNum = base ? (base.kind === "cn" ? cnToNum(base.num) : parseInt(base.num, 10)) + 1 : 1;
  return fmt === "cn" ? "第" + numToCn(nextNum) + UZ() : "第" + nextNum + UZ();
}

/* ===== 视图切换 ===== */
var current = "novel";
var works = null;
var chartInited = false;

function switchView(v){
  current = v;
  setTermType(v === "drama" ? "drama" : "novel");
  document.querySelectorAll(".nav-item").forEach(function(b){
    b.classList.toggle("active", b.getAttribute("data-view") === v);
  });
  document.querySelectorAll(".view").forEach(function(s){
    s.classList.toggle("active", s.id === "view-" + v);
  });
  document.getElementById("viewTitle").textContent = TYPE_NAME[v] || "码字统计";
  var countEl = document.getElementById("viewCount");
  if(v === "stats"){
    countEl.textContent = "";
    renderStats();
  }else if(v === "library"){
    countEl.textContent = "AI 学习素材库";
    renderLibrary();
  }else{
    countEl.textContent = works[v].length + " 部作品";
  }
  batchUpdateBar();
  var sc = document.getElementById("scrollArea");
  sc.scrollTop = 0;
}

function renderGrid(type){
  var grid = document.getElementById("grid-" + type);
  var list = works[type];
  var selIds = (batchSel && batchSel[type]) || [];
  grid.innerHTML = "";
  list.forEach(function(w, i){
    var card = document.createElement("div");
    card.className = "work-card" + (selIds.indexOf(w.id) >= 0 ? " selected" : "");
    card.setAttribute("data-id", w.id);
    var coverBg = w.cover ? "url(" + w.cover + ") center/cover" : COVERS[i % COVERS.length];
    card.innerHTML =
      '<span class="card-check" title="选中这部作品"></span>' +
      '<div class="cover" style="background:' + coverBg + '">' +
        (w.libCat ? '<span class="libcat-tag">' + esc(type === "short" ? "短篇素材库" : String(w.libCat).replace(/\//g, " · ")) + '</span>' : '') +
        '<span class="cover-type">' + TYPE_NAME[type] + '</span>' +
        '<div class="cover-title">' + esc(w.title) + '</div>' +
      '</div>' +
      '<div class="card-body">' +
        '<div class="card-title">' + esc(w.title) + '</div>' +
        (w.desc ? '<div class="card-desc">' + esc(w.desc) + '</div>' : '') +
        '<div class="card-meta"><span class="private-tag">私密</span><span class="word-count">' + fmtWords(w.words) + '</span></div>' +
      '</div>';
    card.addEventListener("click", function(ev){
      if(ev.target && ev.target.closest && ev.target.closest(".card-check")){ batchToggle(type, w.id); return; }
      openEditor(type, i);
    });
    card.addEventListener("contextmenu", function(e){
      e.preventDefault();
      openCtxMenu(e, type, i);
    });
    grid.appendChild(card);
  });
  var nc = document.createElement("div");
  nc.className = "new-card";
  nc.innerHTML = '<div class="plus">+</div><div class="new-label">新建' + TYPE_NAME[type] + '</div><div class="new-hint">创建一部新作品</div>';
  nc.addEventListener("click", function(){ openModal(type); });
  grid.appendChild(nc);
}

/* ===== 多书标签（v0.6.31）=====
   以前点「返回」= closeEditor()，书就被关掉了，回到书架只能再点一次、再翻回原来的章。
   现在「返回」只把书挂起到标签条上（edTabs），点标签就能直接切回那本书的原来那一章。 */
var edTabs = [];
var ED_TAB_MAX = 12;
var ED_TAB_LABEL = { novel: "长篇", short: "短篇", drama: "剧本" };

function edTabBooks(type){ return (works && works[type]) || []; }
function edTabFind(type, id){
  for(var i = 0; i < edTabs.length; i++){ if(edTabs[i].type === type && edTabs[i].id === id) return edTabs[i]; }
  return null;
}
/* 按 id 找回书和它现在的位置（书被删掉就返回 null） */
function edTabLocate(t){
  if(!t || !t.type || !t.id) return null;
  var list = edTabBooks(t.type);
  for(var i = 0; i < list.length; i++){ if(list[i].id === t.id) return { idx: i, w: list[i] }; }
  return null;
}
/* 把当前正打开的书、卷、章记到标签上 */
function edTabSyncCur(){
  if(!edType) return;
  var w = getEdWork();
  if(!w) return;
  var t = edTabFind(edType, w.id);
  if(t){ t.volId = edVolId || ""; t.chapterId = edChapterId || ""; }
}
function edTabPersist(){
  try{
    if(!works.settings) works.settings = {};
    var keep = [];
    edTabs.forEach(function(t){ if(edTabLocate(t)) keep.push({ type: t.type, id: t.id }); });
    works.settings.edTabs = keep;
    try{ persist(); }catch(eP){}
  }catch(e){}
}
function edTabAdd(type, w){
  if(!w || !w.id) return;
  if(!edTabFind(type, w.id)){
    edTabs.push({ type: type, id: w.id, volId: "", chapterId: "" });
    while(edTabs.length > ED_TAB_MAX) edTabs.shift();
  }
  edTabPersist();
  edTabRender();
}
function edTabRemove(type, id){
  var keep = [];
  edTabs.forEach(function(t){ if(!(t.type === type && t.id === id)) keep.push(t); });
  edTabs = keep;
  edTabPersist();
}
function edTabClose(type, id){
  if(edType === type){
    var w = getEdWork();
    if(w && w.id === id){
      closeEditor();
      edTabRemove(type, id);
      edTabRender();
      return;
    }
  }
  edTabRemove(type, id);
  edTabRender();
}
function edTabRender(){
  var curId = "", curType = "";
  if(edType){
    var w = getEdWork();
    if(w){ curId = w.id; curType = edType; }
  }
  var alive = [];
  edTabs.forEach(function(t){ if(edTabLocate(t)) alive.push(t); });
  edTabs = alive;
  ["edTabsHome", "edTabsEditor"].forEach(function(bid){
    var bar = document.getElementById(bid);
    if(!bar) return;
    bar.innerHTML = "";
    if(!edTabs.length){ bar.style.display = "none"; return; }
    bar.style.display = "flex";
    edTabs.forEach(function(t){
      var loc = edTabLocate(t);
      if(!loc) return;
      var el = document.createElement("span");
      el.className = "ed-tab" + ((t.type === curType && t.id === curId) ? " active" : "");
      el.setAttribute("data-type", t.type);
      el.setAttribute("data-id", t.id);
      el.title = (ED_TAB_LABEL[t.type] || "") + "《" + loc.w.title + "》—— 点击切换，× 关闭";
      el.innerHTML = '<b class="ed-tab-type">' + (ED_TAB_LABEL[t.type] || "") + '</b>' +
        '<span class="ed-tab-name">' + esc(loc.w.title) + '</span>' +
        '<i class="ed-tab-x" title="关闭这本书">×</i>';
      bar.appendChild(el);
    });
  });
}
/* 点标签切书：先存当前章节，再打开目标书并回到它原来那一章 */
function edTabOpen(type, id){
  if(edType === type){
    var cw = getEdWork();
    if(cw && cw.id === id) return;
  }
  var loc = edTabLocate({ type: type, id: id });
  if(!loc){ edTabRemove(type, id); edTabRender(); toast("这本书已经被删除了"); return; }
  try{ saveCurrentChapter(); }catch(e0){}
  edTabSyncCur();
  var t = edTabFind(type, id);
  var volId = t ? t.volId : "", chId = t ? t.chapterId : "";
  openEditor(type, loc.idx);
  if(volId && chId){
    var w = getEdWork(), ok = false;
    ((w && w.vols) || []).forEach(function(v){
      (v.chapters || []).forEach(function(c){ if(c.id === chId) ok = true; });
    });
    if(ok){
      edVolId = volId;
      edChapterId = chId;
      edRelMode = false;
      renderEdChapters();
      loadEdChapter();
    }
  }
  edTabRender();
}
/* 「返回」= 挂起，不关书 */
function edMinimize(){
  if(!edType) return;
  try{ saveCurrentChapter(); }catch(e0){}
  edTabSyncCur();
  var tp = edType;
  document.getElementById("aiPanel").classList.remove("show");
  var ev = document.getElementById("editorView");
  if(ev) ev.classList.remove("open");
  renderGrid(tp);
  switchView(tp);
  edType = null;
  edIndex = -1;
  edTabPersist();
  edTabRender();
}
function edTabRestore(){
  try{
    var raw = (works && works.settings && works.settings.edTabs) || [];
    edTabs = [];
    raw.forEach(function(t){
      if(!t || !t.type || !t.id) return;
      if(edTabLocate(t)) edTabs.push({ type: t.type, id: t.id, volId: "", chapterId: "" });
    });
  }catch(e){ edTabs = []; }
  edTabRender();
}
function edTabBind(){
  ["edTabsHome", "edTabsEditor"].forEach(function(bid){
    var bar = document.getElementById(bid);
    if(!bar) return;
    bar.addEventListener("click", function(e){
      var tab = e.target && e.target.closest ? e.target.closest(".ed-tab") : null;
      if(!tab) return;
      var type = tab.getAttribute("data-type"), id = tab.getAttribute("data-id");
      if(e.target.closest(".ed-tab-x")){ e.stopPropagation(); edTabClose(type, id); return; }
      edTabOpen(type, id);
    });
    bar.addEventListener("auxclick", function(e){
      if(e.button !== 1) return;
      var tab = e.target && e.target.closest ? e.target.closest(".ed-tab") : null;
      if(!tab) return;
      edTabClose(tab.getAttribute("data-type"), tab.getAttribute("data-id"));
    });
  });
}

/* ===== 书库批量选择：选中后可批量导出 / 批量删除 ===== */
var batchSel = { novel: [], short: [], drama: [] };
function batchList(){ if(!batchSel[current]) batchSel[current] = []; return batchSel[current]; }
function batchTotal(){ return (works && works[current] && works[current].length) || 0; }
function batchDom(type, id){
  var g = document.getElementById("grid-" + type);
  if(!g) return null;
  for(var i = 0; i < g.children.length; i++){
    if(g.children[i].getAttribute("data-id") === id) return g.children[i];
  }
  return null;
}
function batchUpdateBar(){
  var bar = document.getElementById("batchBar");
  if(!bar) return;
  var n = batchList().length, total = batchTotal();
  bar.classList.toggle("show", n > 0 && total > 0);
  var cnt = document.getElementById("batchCount");
  if(cnt) cnt.innerHTML = "已选 <b>" + n + "</b> 部作品";
  var allBtn = document.getElementById("batchAll");
  if(allBtn) allBtn.textContent = (n > 0 && n >= total) ? "取消全选" : "全选";
}
function batchToggle(type, id){
  var arr = batchSel[type] || (batchSel[type] = []);
  var k = arr.indexOf(id);
  if(k >= 0) arr.splice(k, 1); else arr.push(id);
  var card = batchDom(type, id);
  if(card) card.classList.toggle("selected", k < 0);
  batchUpdateBar();
}
function batchSelectAll(){
  var type = current;
  var list = (works && works[type]) || [];
  if(!list.length) return;
  var arr = batchSel[type] || (batchSel[type] = []);
  var allSel = arr.length >= list.length;
  batchSel[type] = allSel ? [] : list.map(function(w){ return w.id; });
  renderGrid(type);
  batchUpdateBar();
}
function batchClear(){ batchSel[current] = []; renderGrid(current); batchUpdateBar(); }
/* 整本书拼成纯文本，供批量导出用 */
function bookFullText(w){
  if(!w || !Array.isArray(w.vols)) return "";
  var lines = ["《" + w.title + "》"];
  if(w.desc) lines.push("简介：" + htmlToText(w.desc, !!(works.settings && works.settings.paraGap)));
  lines.push("");
  var any = false;
  /* 只有多卷书才插卷名；单卷书（默认「第一卷」）不出现卷名 */
  var __multiVol = w.vols.filter(function(v){ return Array.isArray(v.chapters) && v.chapters.length; }).length > 1;
  w.vols.forEach(function(v){
    var chs = Array.isArray(v.chapters) ? v.chapters : [];
    if(!chs.length) return;
    any = true;
    if(__multiVol) lines.push(v.title || "卷");
    chs.forEach(function(c){
      lines.push((c.title || "未命名" + UZD()) + "\n" + htmlToText(c.content || "", !!(works.settings && works.settings.paraGap)));
      lines.push("");
    });
  });
  if(!any) return "";
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
var bookExpList = [];
function openBookExp(){
  var type = current, ids = batchList().slice();
  if(!ids.length){ toast("先在作品卡片右上角勾选要导出的作品"); return; }
  var items = [], empty = 0;
  (works[type] || []).forEach(function(w){
    if(ids.indexOf(w.id) < 0) return;
    var t = bookFullText(w);
    if(!t){ empty++; return; }
    items.push({ name: "《" + w.title + "》", vol: "", title: w.title, body: t });
  });
  if(!items.length){ toast("选中的作品都还没有正文内容，没有可导出的东西"); return; }
  bookExpList = items;
  document.getElementById("bookExpHint").textContent = "已选 " + items.length + " 部作品" + (empty ? "（另有 " + empty + " 部空书跳过）" : "");
  document.getElementById("bookExpMask").classList.add("show");
}
function closeBookExp(){ document.getElementById("bookExpMask").classList.remove("show"); }
async function bookExpDo(){
  var items = bookExpList.slice();
  if(!items.length){ toast("没有可导出的内容", true); return; }
  var modeEl = document.getElementById("bookExpMode");
  var fmtEl = document.getElementById("bookExpFormat");
  var mode = modeEl ? modeEl.value : "merge";
  var format = fmtEl ? fmtEl.value : "txt";
  var r = await window.xywx.exportDocs({ mode: mode, format: format, title: (items.length === 1 ? items[0].title : "作品合集"), items: items });
  if(r && r.ok){
    var where = r.path || r.dir || "";
    closeBookExp();
    toast("已导出 " + r.written + " 个文件" + (where ? "：\n" + where : "") + ((r.failed && r.failed.length) ? "\n失败 " + r.failed.length + " 个" : ""));
  }
  else if(r && r.error && r.error !== "已取消"){ toast("导出失败：" + r.error, true); }
}
function batchExport(){ openBookExp(); }
document.getElementById("bookExpClose").addEventListener("click", closeBookExp);
document.getElementById("bookExpMask").addEventListener("click", function(e){ if(e.target === this) closeBookExp(); });
document.getElementById("bookExpDo").addEventListener("click", bookExpDo);
function batchTrash(){
  var type = current, ids = batchList().slice();
  if(!ids.length) return;
  if(!window.confirm("将选中的 " + ids.length + " 部作品移入回收站？回收站里可以恢复。")) return;
  var moved = 0;
  for(var k = 0; k < ids.length; k++){
    var arr2 = works[type] || [];
    for(var i = 0; i < arr2.length; i++){
      if(arr2[i].id !== ids[k]) continue;
      works.trash.books.push({ type: type, work: arr2[i], deletedAt: new Date().toLocaleString("zh-CN"), deletedTs: Date.now() });
      arr2.splice(i, 1);
      moved++;
      break;
    }
  }
  batchSel[type] = [];
  persist();
  renderGrid(type);
  renderStats();
  batchUpdateBar();
  toast("已移入回收站 " + moved + " 部作品");
}
var elBatchAll = document.getElementById("batchAll");
if(elBatchAll) elBatchAll.addEventListener("click", batchSelectAll);
var elBatchExport = document.getElementById("batchExport");
if(elBatchExport) elBatchExport.addEventListener("click", openBookExp);
var elBatchTrash = document.getElementById("batchTrash");
if(elBatchTrash) elBatchTrash.addEventListener("click", batchTrash);
var elBatchClear = document.getElementById("batchClear");
if(elBatchClear) elBatchClear.addEventListener("click", batchClear);

function esc(s){
  var d = document.createElement("div");
  d.textContent = s;
  return d.innerHTML;
}

/* 输入框聚焦兜底：某些环境下（输入法、窗口刚激活、拖动区）点一下不进光标，
   统一走这里强制聚焦，保证"点了就能打字" */
function hardFocus(el, selectAll){
  if(!el) return;
  try { el.focus({ preventScroll: true }); } catch(e){ try { el.focus(); } catch(e2){} }
  if(selectAll){ try { el.select(); } catch(e3){} }
  if(document.activeElement !== el){
    requestAnimationFrame(function(){ try { el.focus({ preventScroll: true }); } catch(e4){} });
    setTimeout(function(){
      if(document.activeElement !== el){ try { el.focus({ preventScroll: true }); } catch(e5){} }
    }, 80);
  }
}
/* 全局兜底：任何可输入元素被点到时，若没拿到焦点就补上（不抢已在编辑的位置） */
document.addEventListener("pointerdown", function(e){
  var t = e.target;
  if(!t || t === document.activeElement) return;
  var isField = t.tagName === "TEXTAREA" || t.isContentEditable ||
    (t.tagName === "INPUT" && /^(text|search|password|number|email|url|tel)$/i.test(t.type || "text"));
  if(!isField) return;
  setTimeout(function(){ if(document.activeElement !== t) hardFocus(t, false); }, 0);
}, true);

/* ===== 新建作品弹窗 ===== */
var modalType = "novel";
var modalMask = document.getElementById("modalMask");
var typeRow = document.getElementById("typeRow");
var titleInput = document.getElementById("workTitle");
var modalError = document.getElementById("modalError");
var modalLibCat = "新媒体";

function syncLibCatRow(){
  /* 长篇 / 剧本按分类关联；短篇只有一个整库，可选关联，也可不关联 */
  document.getElementById("libCatLabel").style.display = "";
  document.getElementById("libCatRow").style.display = "";
  document.getElementById("libCatTip").style.display = "";
  var lib = modalType === "drama" ? "drama" : (modalType === "short" ? "short" : "novel");
  if(lib === "short") modalLibCat = "";
  modalLibCat = normalizeLibCat(lib, modalLibCat);
  if(lib === "drama" && modalLibCat.indexOf("国内/") !== 0 && modalLibCat.indexOf("国外/") !== 0) modalLibCat = "国内/新媒体";
  if(lib === "novel" && modalLibCat.indexOf("/") >= 0) modalLibCat = String(modalLibCat).split("/").pop();
  document.getElementById("libCatRow").innerHTML = buildLibCatOptsHtml(lib);
}

function focusTitleInput(){
  if(!modalMask.classList.contains("show")) return;
  titleInput.readOnly = false;
  titleInput.disabled = false;
  hardFocus(titleInput, true);
  setTimeout(function(){
    if(!modalMask.classList.contains("show")) return;
    if(document.activeElement !== titleInput) hardFocus(titleInput, false);
  }, 120);
}

function openModal(type){
  modalType = type;
  document.querySelectorAll(".type-opt").forEach(function(b){
    b.classList.toggle("selected", b.getAttribute("data-t") === type);
  });
  syncLibCatRow();
  selectModalLibCat(modalLibCat);
  titleInput.value = "";
  modalError.style.display = "none";
  document.getElementById("aiPanel").classList.remove("show");
  modalMask.classList.add("show");
  titleInput.readOnly = false;
  titleInput.disabled = false;
  focusTitleInput();
}
function selectModalLibCat(cat){
  modalLibCat = cat;
  document.querySelectorAll("#libCatRow .lib-cat-opt").forEach(function(b){
    b.classList.toggle("selected", b.getAttribute("data-libcat") === cat);
  });
}
function closeModal(){
  modalMask.classList.remove("show");
}
typeRow.addEventListener("click", function(e){
  var b = e.target.closest(".type-opt");
  if(!b) return;
  modalType = b.getAttribute("data-t");
  document.querySelectorAll(".type-opt").forEach(function(x){
    x.classList.toggle("selected", x === b);
  });
  syncLibCatRow();
  selectModalLibCat(modalLibCat);
});
document.getElementById("libCatRow").addEventListener("click", function(e){
  var b = e.target.closest(".lib-cat-opt");
  if(!b) return;
  selectModalLibCat(b.getAttribute("data-libcat"));
});
modalMask.addEventListener("click", function(e){
  if(e.target === modalMask) closeModal();
});
document.getElementById("modalCancel").addEventListener("click", closeModal);
function confirmCreate(){
  var t = (titleInput.value || "").trim();
  if(!t){
    modalError.style.display = "block";
    focusTitleInput(4);
    return;
  }
  var list = works[modalType];
  var book = {id: "u" + Date.now(), title: t, words: 0};
  book.libCat = modalLibCat;
  if(!book.libCat) delete book.libCat;
  list.unshift(book);
  persist();
  closeModal();
  switchView(modalType);
  renderGrid(modalType);
  toast("《" + t + "》已创建" + (book.libCat ? "（素材库：" + String(book.libCat).replace(/\//g, " · ") + "）" : ""));
}
document.getElementById("modalConfirm").addEventListener("click", confirmCreate);
titleInput.addEventListener("keydown", function(e){
  if(e.key === "Enter") confirmCreate();
});
titleInput.addEventListener("mousedown", function(){
  setTimeout(function(){ try { titleInput.focus(); } catch(e0){} }, 0);
});
titleInput.addEventListener("mouseup", function(){
  setTimeout(function(){ try { titleInput.focus(); } catch(e0){} }, 0);
});
titleInput.addEventListener("click", function(){
  try { titleInput.focus(); } catch(e0){}
});
window.addEventListener("focus", function(){
  if(!modalMask.classList.contains("show")) return;
  /* 窗口被系统重新激活后只补焦点，不做 blur/focus 重建：
     那样会打断中文输入法的组合，反而打不进字 */
  if(document.activeElement !== titleInput) focusTitleInput();
});

/* ===== 顶部按钮 ===== */
document.getElementById("newBtn").addEventListener("click", function(){
  openModal(current === "stats" ? "novel" : current);
});
document.getElementById("importBtn").addEventListener("click", function(){
  if(window.xywx && window.xywx.openTxtDialog){
    window.xywx.openTxtDialog().then(function(r){
      if(!r || r.canceled) return;
      var name = (r.name || "未命名作品").trim() || "未命名作品";
      var type = current === "stats" ? "novel" : current;
      works[type].unshift({id: "u" + Date.now(), title: name, words: r.words || 0});
      persist();
      switchView(type);
      renderGrid(type);
      toast("已导入《" + name + "》共 " + (r.words || 0).toLocaleString() + " 字");
    }).catch(function(){ toast("导入失败，请重试"); });
  }else{
    document.getElementById("fileInput").click();
  }
});
document.getElementById("fileInput").addEventListener("change", function(e){
  var f = e.target.files && e.target.files[0];
  if(!f) return;
  var name = f.name.replace(/\.txt$/i, "").trim() || "未命名作品";
  var type = current === "stats" ? "novel" : current;
  works[type].unshift({id: "u" + Date.now(), title: name, words: 0});
  persist();
  switchView(type);
  renderGrid(type);
  toast("已导入《" + name + "》，正文编辑器开发中");
  e.target.value = "";
});

/* ===== Toast ===== */
var toastEl = document.getElementById("toast");
var toastTimer = null;
function toast(msg){
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  if(toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ toastEl.classList.remove("show"); }, 2200);
}

/* ===== 码字统计 ===== */
function renderStats(){
  var totalReal = 0;
  ["novel", "short", "drama"].forEach(function(t){
    (works[t] || []).forEach(function(w){ totalReal += (w.words || 0); });
  });
  var elTotal = document.getElementById("stTotal");
  if(!elTotal) return;
  elTotal.textContent = totalReal.toLocaleString();
  var todayKey = statsDayKey();
  var days = statsCache.days || {};
  statToday = days[todayKey] || 0;
  statTarget = statsCache.target || 4000;
  WEEK_DATA = computeWeek(days, todayKey);
  var weekSum = WEEK_DATA.reduce(function(a, b){ return a + b.v; }, 0);
  var monthSum = 0;
  Object.keys(days).forEach(function(k){ if(k.slice(0, 7) === todayKey.slice(0, 7)) monthSum += days[k]; });
  document.getElementById("stToday").innerHTML = statToday.toLocaleString() + "<small>字</small>";
  document.getElementById("stWeek").innerHTML = weekSum.toLocaleString() + "<small>字</small>";
  document.getElementById("stMonth").innerHTML = monthSum.toLocaleString() + "<small>字</small>";
  var pct = statTarget > 0 ? Math.min(100, Math.round(statToday / statTarget * 100)) : 0;
  document.getElementById("stTodaySub").textContent = statTarget > 0 ? ("目标 " + statTarget.toLocaleString() + " 字 · 完成 " + pct + "%") : "还没设定今日目标";
  document.getElementById("goalText").textContent = statToday.toLocaleString() + " / " + statTarget.toLocaleString() + " 字";
  document.getElementById("goalBar").style.width = pct + "%";
  document.getElementById("goalNote").textContent = statTarget <= 0 ? "还没设定今日目标，右侧填一个数就能算进度" : (statToday >= statTarget ? "今日目标已完成，继续保持" : "距离今日目标还差 " + (statTarget - statToday).toLocaleString() + " 字");
  document.getElementById("chartTotal").textContent = "合计 " + weekSum.toLocaleString() + " 字";
  var goalInput = document.getElementById("goalInput");
  if(goalInput && document.activeElement !== goalInput) goalInput.value = statTarget;
  if(!chartInited){
    chartInited = true;
    initChart();
  }else{
    var c = echarts.getInstanceByDom(document.getElementById("weekChart"));
    if(c){ c.resize(); c.setOption(weekOption(), true); }
  }
}
function initChart(){
  var el = document.getElementById("weekChart");
  var chart = echarts.init(el);
  chart.setOption(weekOption());
  window.addEventListener("resize", function(){ chart.resize(); });
}

/* ===== 导航事件 ===== */
document.getElementById("nav").addEventListener("click", function(e){
  var b = e.target.closest(".nav-item");
  if(!b) return;
  switchView(b.getAttribute("data-view"));
});

/* ===== 启动 ===== */
function renderAll(){
  renderGrid("novel");
  renderGrid("short");
  renderGrid("drama");
}
(function boot(){
  if(window.xywx && window.xywx.loadWorks){
    window.xywx.loadWorks().then(function(raw){
      if(raw){
        try{ works = normalizeWorks(JSON.parse(raw)); }catch(e){ works = normalizeWorks(JSON.parse(JSON.stringify(DEFAULT_WORKS))); }
      }else{
        works = normalizeWorks(JSON.parse(JSON.stringify(DEFAULT_WORKS)));
        persist();
      }
      try{
        var fixedN = repairEscapedChapters();
        if(fixedN){ persist(); console.log("已修复转义章节", fixedN); }
      }catch(eR){}
      renderAll();
      switchView("novel");
      try{ edTabRestore(); }catch(eT0){}
      cleanTrash();
    }).catch(function(){
      works = JSON.parse(JSON.stringify(DEFAULT_WORKS));
      renderAll();
      switchView("novel");
      try{ edTabRestore(); }catch(eT1){}
    });
  }else{
    works = normalizeWorks(JSON.parse(JSON.stringify(DEFAULT_WORKS)));
    renderAll();
    switchView("novel");
    cleanTrash();
  }
  document.getElementById("aiCustomWrap").style.display = "none";
  loadAiConfig();
})();

/* ===== 写作编辑器 ===== */
var edType = null, edIndex = -1, edVolId = null, edChapterId = null, edRelMode = false, edInputTimer = null;
var edCollapsed = {};   /* 卷折叠状态：volId → true */
var dragState = null;   /* 拖拽状态：{kind:"vol"|"chapter", fromVi, fromCi, chId, volId} */
var edFontSize = 17, edThemeIdx = 0;
var ED_THEMES = ["", "theme-green", "theme-dark"];

/* ===== 被转义的 HTML 自检修复 =====
   成因：章节存的是 HTML，但没打 __fmt 标记，首次打开时按「旧纯文本」迁移，
   用 textContent 灌进编辑器 → 标签被转义成 &lt;div&gt; 又存回去，之后永远显示源码。 */
function unescapeEscapedHtml(s){
  var t = String(s == null ? "" : s);
  if(!/&lt;(div|p|br|b|strong|span)[\s&>/]/i.test(t)) return null;
  t = t.replace(/&lt;/g, "<").replace(/&gt;/g, ">")
       .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
       .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  return t;
}
function repairEscapedChapters(){
  var n = 0;
  if(!works) return 0;
  Object.keys(works).forEach(function(k){
    if(!Array.isArray(works[k])) return;
    works[k].forEach(function(w){
      (w.vols || []).forEach(function(v){
        (v.chapters || []).forEach(function(c){
          var fixed = unescapeEscapedHtml(c.content);
          if(!fixed) return;
          c.content = fixed;
          c.__fmt = true;
          c.words = countText(stripTags(c.content));
          n++;
        });
      });
      if(n){
        w.words = 0;
        (w.vols || []).forEach(function(v){ (v.chapters || []).forEach(function(c){ w.words += (c.words || 0); }); });
      }
    });
  });
  return n;
}
function getEdWork(){
  try { return (edType && works && works[edType] && works[edType][edIndex]) ? works[edType][edIndex] : null; }
  catch(e){ return null; }
}
function getEdVol(){
  var w = getEdWork();
  if(!w || !Array.isArray(w.vols) || !w.vols.length) return null;
  for(var i = 0; i < w.vols.length; i++){
    if(w.vols[i].id === edVolId) return w.vols[i];
  }
  return w.vols[0];
}
function getEdChapter(){
  var v = getEdVol();
  if(!v) return null;
  for(var i = 0; i < v.chapters.length; i++){
    if(v.chapters[i].id === edChapterId) return v.chapters[i];
  }
  return null;
}

function openEditor(type, idx){
  edSel = {};
  document.body.classList.remove("ed-batch-on");
  var __bb = document.getElementById("edBatchBtn");
  if(__bb) __bb.classList.remove("on");
  edType = type;
  edIndex = idx;
  document.getElementById("aiPanel").classList.remove("show");
  var w = getEdWork();
  if(!Array.isArray(w.vols) || !w.vols.length){
    w.vols = [{ id: "v" + Date.now(), title: "第一卷", chapters: [] }];
  }
  /* 自动建首章：优先选第一个非"作品相关"的卷；若全是作品相关卷则用第一卷 */
  var v = null;
  w.vols.forEach(function(x){ if(!v && !x.isRel) v = x; });
  if(!v) v = w.vols[0];
  if(!Array.isArray(v.chapters)) v.chapters = [];
  if(v.chapters.length === 0){
    v.chapters.push({ id: "c" + Date.now(), title: "第一" + UZ(), content: "", words: 0 });
    persist();
  }
  edVolId = v.id;
  edChapterId = v.chapters[0].id;
  edRelMode = false;
  document.getElementById("edWorkTitle").textContent = w.title;
  setTermType(type);
  var __ipBtn = document.getElementById("ipAdaptBtn");
  if(__ipBtn) __ipBtn.style.display = (type === "drama" ? "" : "none");
  if(type === "drama") epNormalizeChapterTitles(w);
  termWatch();
  applyTerms();
  var ev = document.getElementById("editorView");
  ev.classList.remove("theme-green", "theme-dark");
  ev.classList.add("open");
  renderEdChapters();
  loadEdChapter();
  setSaveState("已保存");
  /* 切书就把面板数据换成这本的：面板开着也好、生成中切走也好，都不会拿上一本的内容去生成 */
  try{ loadAiFlowPlan(); }catch(eReload){}
  try{ edTabAdd(type, w); }catch(eTab){}
  var ta = document.getElementById("edContent");
  ta.focus();
  // 双重聚焦兜底：等待编辑器视图完成布局后再聚焦一次，避免时序问题导致焦点丢失
  setTimeout(function(){ if(edType !== null) ta.focus(); }, 80);
}

function closeEditor(){
  closeEdTrash();
  saveCurrent();
  document.getElementById("aiPanel").classList.remove("show");
  document.getElementById("editorView").classList.remove("open");
  renderGrid(edType);
  switchView(edType);
  edType = null;
}

/* ===== 编辑器章节批量选择 ===== */
var edSel = {};
function edSelCount(){ var n = 0; for(var k in edSel){ if(edSel[k]) n++; } return n; }
function edBatchOn(){ return document.body.classList.contains("ed-batch-on"); }
function edSelChapters(w){
  var out = [];
  ((w && w.vols) || []).forEach(function(v){ (v.chapters || []).forEach(function(c){ if(edSel[c.id]) out.push({ vol: v, ch: c }); }); });
  return out;
}
function edChapterTotal(w){
  var n = 0;
  ((w && w.vols) || []).forEach(function(v){ n += (v.chapters || []).length; });
  return n;
}
function edBatchUpdate(){
  var bar = document.getElementById("edBatchBar");
  if(!bar) return;
  var w = getEdWork();
  var n = w ? edSelCount() : 0;
  var total = w ? edChapterTotal(w) : 0;
  bar.style.display = (n || edBatchOn()) ? "" : "none";
  var cEl = document.getElementById("edBatchCount");
  if(cEl) cEl.textContent = "已选 " + n + (total ? " / " + total : "");
  var aEl = document.getElementById("edBatchAll");
  if(aEl) aEl.textContent = (n && n >= total) ? "取消全选" : "全选";
}
function edBatchToggle(ch){
  if(!ch) return;
  if(edSel[ch.id]) delete edSel[ch.id]; else edSel[ch.id] = true;
  renderEdChapters();
}
function edBatchSelectAll(){
  var w = getEdWork();
  if(!w) return;
  var total = edChapterTotal(w);
  if(edSelCount() && edSelCount() >= total){ edSel = {}; }
  else { (w.vols || []).forEach(function(v){ (v.chapters || []).forEach(function(c){ edSel[c.id] = true; }); }); }
  renderEdChapters();
}
function edBatchClear(){ edSel = {}; renderEdChapters(); }
/* 批量导出：拼 items 并交给主进程逐章写 txt */
function edBatchItems(w, list){
  return list.map(function(p){
    return {
      name: "《" + w.title + "》-" + (p.ch.title || "未命名" + UZD()),
      vol: String(p.vol.title || ""),
      title: String(p.ch.title || ("未命名" + UZD())),
      body: htmlToText(p.ch.content || "", !!(works.settings && works.settings.paraGap))
    };
  });
}
function edBatchDoExport(list, done){
  var w = getEdWork();
  if(!w) return;
  if(!list || !list.length){ toast("还没有选中" + UZD(), true); return; }
  if(!window.xywx || !window.xywx.exportDocs){ toast("当前环境不支持导出", true); return; }
  var modeEl = document.getElementById("batchExpMode");
  var fmtEl = document.getElementById("batchExpFormat");
  var exMode = modeEl ? modeEl.value : "merge";
  var exFormat = fmtEl ? fmtEl.value : "txt";
  window.xywx.exportDocs({
    mode: exMode,
    format: exFormat,
    title: w.title,
    items: edBatchItems(w, list)
  }).then(function(r){
    if(r && r.ok){
      var where = r.path || r.dir || "";
      toast("已导出 " + r.written + " 个文件" + (where ? "：\n" + where : "") + ((r.failed && r.failed.length) ? "\n失败 " + r.failed.length + " 个" : ""));
      if(done) done();
    }
    else if(r && r.error && r.error !== "已取消"){ toast("导出失败：" + r.error, true); }
  });
}

/* ===== 批量导出弹窗（树勾选 + 预览） ===== */
var beSel = {}, beAnchor = -1, beRows = [];
function beSelCount(){ var n = 0; for(var k in beSel){ if(beSel[k]) n++; } return n; }
function batchExpBuild(){
  var w = getEdWork();
  beRows = [];
  if(!w) return;
  (w.vols || []).forEach(function(v){
    beRows.push({ kind: "vol", key: "v:" + v.id, vol: v });
    (v.chapters || []).forEach(function(c){ beRows.push({ kind: "ch", key: "c:" + c.id, vol: v, ch: c }); });
  });
}
function batchExpPicks(){
  var out = [];
  beRows.forEach(function(r){ if(r.kind === "ch" && beSel[r.ch.id]) out.push({ vol: r.vol, ch: r.ch }); });
  return out;
}
function batchExpRender(){
  var tree = document.getElementById("batchExpTree");
  var prev = document.getElementById("batchExpPrev");
  if(!tree || !prev) return;
  batchExpBuild();
  var total = 0;
  beRows.forEach(function(r){ if(r.kind === "ch") total++; });
  var selN = beSelCount();
  var allOn = total && selN >= total;
  var allHalf = selN > 0 && !allOn;
  var html = '<div class="be-row all' + (allOn ? " on" : "") + '" data-idx="-1" data-kind="all"><span class="be-box' + (allOn ? " on" : (allHalf ? " half" : "")) + '">' + (allOn ? "✓" : (allHalf ? "–" : "")) + '</span><span class="be-name">全部' + UZD() + '</span><span class="be-cnt">' + total + ' ' + UZ() + '</span></div>';
  beRows.forEach(function(r, i){
    if(r.kind === "vol"){
      var chs = r.vol.chapters || [];
      var sel = 0;
      chs.forEach(function(c){ if(beSel[c.id]) sel++; });
      var cls = (chs.length && sel >= chs.length) ? " on" : (sel ? " half" : "");
      html += '<div class="be-row vol' + (cls === " on" ? " on" : "") + '" data-idx="' + i + '" data-kind="vol"><span class="be-box' + cls + '">' + (cls === " on" ? "✓" : (cls === " half" ? "–" : "")) + '</span><span class="be-name">' + esc(r.vol.title || "第一卷") + '</span><span class="be-cnt">' + chs.length + ' ' + UZ() + '</span><span class="be-to" data-to="' + i + '">↓ 选择到这里</span></div>';
    }else{
      var picked = !!beSel[r.ch.id];
      html += '<div class="be-row ch' + (picked ? " on" : "") + '" data-idx="' + i + '" data-kind="ch"><span class="be-box' + (picked ? " on" : "") + '">' + (picked ? "✓" : "") + '</span><span class="be-name">' + esc(r.ch.title || "未命名" + UZD()) + '</span><span class="be-cnt">' + fmtWords(r.ch.words || 0) + '</span><span class="be-to" data-to="' + i + '">↓ 选择到这里</span></div>';
    }
  });
  tree.innerHTML = html;
  var picks = batchExpPicks();
  var hint = document.getElementById("batchExpHint");
  var doBtn = document.getElementById("batchExpDo");
  if(hint) hint.textContent = picks.length ? ("已选 " + picks.length + " " + UZ()) : "请选择要导出的" + UZD();
  if(doBtn) doBtn.disabled = !picks.length;
  if(!picks.length){ prev.innerHTML = '<div class="be-empty">请选择要导出的' + UZD() + '</div>'; return; }
  prev.innerHTML = picks.map(function(p){
    return '<div class="be-ch-title">' + esc(p.ch.title || "未命名" + UZD()) + '</div><div class="be-ch-body">' + esc(htmlToText(p.ch.content || "")) + '</div>';
  }).join("");
}
function batchExpSync(){
  edSel = {};
  for(var k in beSel){ if(beSel[k]) edSel[k] = true; }
  renderEdChapters();
}
function batchExpToggleCh(ch){
  if(beSel[ch.id]) delete beSel[ch.id]; else beSel[ch.id] = true;
  batchExpRender();
  batchExpSync();
}
function batchExpToggleVol(v){
  var chs = v.chapters || [];
  var sel = 0;
  chs.forEach(function(c){ if(beSel[c.id]) sel++; });
  var on = !(chs.length && sel >= chs.length);
  chs.forEach(function(c){ if(on) beSel[c.id] = true; else delete beSel[c.id]; });
  batchExpRender();
  batchExpSync();
}
function batchExpAll(){
  batchExpBuild();
  var total = 0;
  beRows.forEach(function(r){ if(r.kind === "ch") total++; });
  var on = !(total && beSelCount() >= total);
  beSel = {};
  if(on){ beRows.forEach(function(r){ if(r.kind === "ch") beSel[r.ch.id] = true; }); }
  batchExpRender();
  batchExpSync();
}
function batchExpRangeTo(idx){
  if(!beRows.length) return;
  if(beAnchor < 0) beAnchor = 0;
  var from = Math.min(beAnchor, idx), to = Math.max(beAnchor, idx);
  for(var i = from; i <= to; i++){ var r = beRows[i]; if(r && r.kind === "ch") beSel[r.ch.id] = true; }
  beAnchor = idx;
  batchExpRender();
  batchExpSync();
}
function openBatchExp(){
  saveCurrent();
  beSel = {};
  for(var k in edSel){ if(edSel[k]) beSel[k] = true; }
  beAnchor = -1;
  document.getElementById("batchExpMask").classList.add("show");
  batchExpRender();
}
function closeBatchExp(){ document.getElementById("batchExpMask").classList.remove("show"); }

function edBatchExport(){ openBatchExp(); }
function edBatchDel(){
  var w = getEdWork();
  if(!w) return;
  saveCurrent();
  var picks = edSelChapters(w);
  if(!picks.length){ toast("还没有选中" + UZD(), true); return; }
  if(!window.confirm("将选中的 " + picks.length + " " + UZ() + "移入回收站？可随时恢复。")) return;
  var curRemoved = false;
  picks.forEach(function(p){
    var ci = p.vol.chapters.indexOf(p.ch);
    if(ci < 0) return;
    if(edChapterId === p.ch.id) curRemoved = true;
    if(!w.trash) w.trash = { vols: [], chapters: [] };
    if(!Array.isArray(w.trash.chapters)) w.trash.chapters = [];
    w.trash.chapters.push({
      volId: p.vol.id, volTitle: p.vol.title || "第一卷", chapter: p.ch,
      deletedAt: new Date().toLocaleString("zh-CN"), deletedTs: Date.now()
    });
    p.vol.chapters.splice(ci, 1);
  });
  edSel = {};
  if(curRemoved){
    var nv = null, nc = null;
    (w.vols || []).forEach(function(v){ if(!nv && v.chapters && v.chapters.length){ nv = v; nc = v.chapters[0]; } });
    edVolId = nv ? nv.id : (w.vols[0] ? w.vols[0].id : null);
    edChapterId = nc ? nc.id : null;
  }
  persist();
  renderEdChapters();
  loadEdChapter();
  updateEdStatus();
  toast("已删除 " + picks.length + " " + UZ() + "，可在回收站恢复");
}
function renderEdChapters(){
  syncEdTrashBtn();
  var w = getEdWork();
  var list = document.getElementById("edChList");
  list.innerHTML = "";
  /* 每个卷：卷头（可折叠、可拖拽排序）+ 章节列表（章节可拖拽排序） */
  w.vols.forEach(function(v, vi){
    var wrap = document.createElement("div");
    wrap.className = "ed-vol" + (edCollapsed[v.id] ? " collapsed" : "");
    var head = document.createElement("div");
    head.className = "ed-vol-head";
    head.draggable = true;
    head.innerHTML =
      '<span class="ed-vol-arrow">' + (edCollapsed[v.id] ? "▸" : "▾") + '</span>' +
      '<span class="ed-vol-name">' + esc(v.title || "第一卷") + '</span>' +
      '<span class="ed-vol-add" title="在本卷新建' + UZD() + '">+</span>' +
      '<span class="ed-vol-cnt">' + v.chapters.length + ' ' + UZ() + '</span>';
    /* 点击卷头：折叠 / 展开章节列表 */
    head.addEventListener("click", function(e){
      if(e.target.classList.contains("ed-vol-add")) return;
      saveCurrent();
      edCollapsed[v.id] = !edCollapsed[v.id];
      renderEdChapters();
    });
    head.querySelector(".ed-vol-add").addEventListener("click", function(e){
      e.stopPropagation();
      addChapterToVol(v);
    });
    head.addEventListener("contextmenu", function(e){
      e.preventDefault();
      e.stopPropagation();
      openEdCtxMenu(e, "vol", v, null);
    });
    /* 卷拖拽排序 */
    head.addEventListener("dragstart", function(e){
      e.stopPropagation();
      dragState = { kind: "vol", fromVi: vi };
      e.dataTransfer.effectAllowed = "move";
      try{ e.dataTransfer.setData("text/plain", "vol"); }catch(err){}
      var t = this;
      setTimeout(function(){ t.classList.add("dragging"); }, 0);
    });
    head.addEventListener("dragend", function(){
      this.classList.remove("dragging");
      clearDragOver();
      dragState = null;
    });
    head.addEventListener("dragover", function(e){
      if(!dragState || dragState.kind !== "vol") return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      markDragOver(this);
    });
    head.addEventListener("drop", function(e){
      e.preventDefault();
      e.stopPropagation();
      if(dragState && dragState.kind === "vol") reorderVols(dragState.fromVi, vi);
      clearDragOver();
      dragState = null;
    });
    wrap.appendChild(head);
    /* 章节列表容器（可折叠隐藏；空白处放下=追加到卷尾） */
    var chBox = document.createElement("div");
    chBox.className = "ed-ch-list";
    v.chapters.forEach(function(c, ci){
      var item = document.createElement("div");
      var picked = !!edSel[c.id];
      item.className = "ed-ch-item" + (c.id === edChapterId ? " active" : "") + (picked ? " sel" : "");
      item.draggable = true;
      item.innerHTML =
        '<span class="ed-ch-check' + (picked ? " on" : "") + '">' + (picked ? "✓" : "") + '</span>' +
        '<span class="ed-ch-name">' + esc(c.title || ("第" + (ci + 1) + UZ())) + '</span>' +
        '<span class="ed-ch-words">' + fmtWords(c.words || 0) + '</span>';
      item.addEventListener("click", function(e){
        if(e.target.closest(".ed-ch-check")){ edBatchToggle(c); return; }
        var __prevCh = edChapterId;
        saveCurrent();
        snapShot(__prevCh);
        edRelMode = false;
        edVolId = v.id;
        edChapterId = c.id;
        renderEdChapters();
        loadEdChapter();
      });
      item.addEventListener("contextmenu", function(e){
        e.preventDefault();
        e.stopPropagation();
        openEdCtxMenu(e, "chapter", v, c);
      });
      /* 章节拖拽排序 */
      item.addEventListener("dragstart", function(e){
        e.stopPropagation();
        dragState = { kind: "chapter", fromVi: vi, fromCi: ci, chId: c.id, volId: v.id };
        e.dataTransfer.effectAllowed = "move";
        try{ e.dataTransfer.setData("text/plain", "chapter"); }catch(err){}
        var t = this;
        setTimeout(function(){ t.classList.add("dragging"); }, 0);
      });
      item.addEventListener("dragend", function(){
        this.classList.remove("dragging");
        clearDragOver();
        dragState = null;
      });
      item.addEventListener("dragover", function(e){
        if(!dragState || dragState.kind !== "chapter") return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        markDragOver(this);
      });
      item.addEventListener("drop", function(e){
        e.preventDefault();
        e.stopPropagation();
        if(dragState && dragState.kind === "chapter") moveChapter(dragState, vi, ci);
        clearDragOver();
        dragState = null;
      });
      chBox.appendChild(item);
    });
    /* 章节拖到卷列表空白区 = 追加到该卷末尾 */
    chBox.addEventListener("dragover", function(e){
      if(dragState && dragState.kind === "chapter"){
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }
    });
    chBox.addEventListener("drop", function(e){
      e.preventDefault();
      e.stopPropagation();
      if(dragState && dragState.kind === "chapter") moveChapter(dragState, vi, v.chapters.length);
      clearDragOver();
      dragState = null;
    });
    wrap.appendChild(chBox);
    list.appendChild(wrap);
  });
  edBatchUpdate();
}

/* ===== 编辑器目录拖拽排序 ===== */
function markDragOver(el){
  clearDragOver();
  el.classList.add("drag-over");
}
function clearDragOver(){
  document.querySelectorAll(".ed-vol-head.drag-over, .ed-ch-item.drag-over").forEach(function(x){
    x.classList.remove("drag-over");
  });
}
function reorderVols(from, to){
  var w = getEdWork();
  if(from === to) return;
  var arr = w.vols;
  var v = arr.splice(from, 1)[0];
  arr.splice(to, 0, v);
  persist();
  renderEdChapters();
  toast("卷已移动");
}
function moveChapter(st, toVi, toCi){
  var w = getEdWork();
  var fromV = w.vols[st.fromVi];
  var toV = w.vols[toVi];
  if(!fromV || !toV) return;
  var ch = fromV.chapters.splice(st.fromCi, 1)[0];
  if(!ch) return;
  var idx = toCi;
  if(st.volId === toV.id && st.fromCi < idx) idx--;  /* 同卷内向下移动：目标索引要减 1 */
  toV.chapters.splice(idx, 0, ch);
  edVolId = toV.id;
  edChapterId = ch.id;
  persist();
  renderEdChapters();
  loadEdChapter();
  updateEdStatus();
  toast(UZD() + "已移动");
}

function loadEdChapter(){
  var titleEl = document.getElementById("edChTitle");
  var contentEl = document.getElementById("edContent");
  var c = getEdChapter();
  if(!c){
    titleEl.value = "";
    contentEl.innerHTML = "";
    titleEl.readOnly = true;
    updateEdStatus();
    return;
  }
  titleEl.readOnly = false;
  titleEl.value = c.title || "";
  /* 旧数据为纯文本：渲染后取回转义 HTML 完成惰性迁移（__fmt 标记），并补算字数 */
  if(!c.__fmt){
    var escFix = unescapeEscapedHtml(c.content);
    if(escFix){
      /* 旧版已经存坏的：先还原再显示 */
      c.content = escFix;
      c.__fmt = true;
      c.words = countText(stripTags(c.content));
      contentEl.innerHTML = c.content;
    }else if(/<(div|p|br|b|strong|span)\b/i.test(String(c.content || ""))){
      /* 本来就是 HTML，只是缺标记：直接按 HTML 渲染，别当纯文本转义 */
      c.__fmt = true;
      contentEl.innerHTML = c.content;
    }else{
      contentEl.innerHTML = "";
      contentEl.textContent = c.content || "";
      c.content = contentEl.innerHTML;
      c.__fmt = true;
      c.words = countText(stripTags(c.content));
    }
  }else{
    contentEl.innerHTML = c.content || "";
  }
  contentEl.classList.toggle("para-gap", !!(works.settings && works.settings.paraGap));
  /* 换章后旧的查找高亮已经指向旧节点，先清掉，避免残留 */
  try{ rpClearHi(); rpBarHide(); __rp.ranges = []; __rp.cur = -1; }catch(e0){}
  updateEdStatus();
  snapBaseline(c);
}

function saveCurrent(){
  saveCurrentChapter();
}

function saveCurrentChapter(){
  var c = getEdChapter();
  if(!c) return;
  var __oldWords = c.words || 0;
  c.title = document.getElementById("edChTitle").value.trim() || c.title;
  c.content = document.getElementById("edContent").innerHTML.replace(/\u200B/g, "");
  c.words = countText(stripTags(c.content));
  if(c.words > __oldWords) trackWords(c.words - __oldWords);
  c.__fmt = true;
  var w = getEdWork();
  w.words = 0;
  w.vols.forEach(function(v){
    v.chapters.forEach(function(x){ w.words += (x.words || 0); });
  });
  persist();
  maybeSnap(c);
}

function countText(t){
  var zh = t.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || [];
  var en = (t.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ').match(/[A-Za-z0-9]+/g) || []);
  return zh.length + en.length;
}

/* HTML → 纯文本（字数统计用） */
function stripTags(html){
  var d = document.createElement("div");
  d.innerHTML = html || "";
  return d.textContent || "";
}

/* 正文字数：跳过「作品相关」卷（设定 / 大纲 / 细纲不算正文） */
function workBodyWords(w){
  if(!w) return 0;
  var n = 0;
  (w.vols || []).forEach(function(v){
    if(String(v.title || "").indexOf("作品相关") >= 0) return;
    (v.chapters || []).forEach(function(c){ n += (c.words || 0); });
  });
  return n;
}
var __edStatusRaf = null;
function updateEdStatus(){
  if(__edStatusRaf) return;
  __edStatusRaf = requestAnimationFrame(function(){
    __edStatusRaf = null;
    __updateEdStatus();
  });
}
function __updateEdStatus(){
  var c = getEdChapter();
  var w = getEdWork();
  document.getElementById("edChWords").textContent = "本" + UZ() + " " + ((c && c.words) || 0).toLocaleString() + " 字";
  var total = (w && w.words) || 0;
  if(edType === "short"){
    var body = workBodyWords(w);
    document.getElementById("edTotalWords").textContent = "正文 " + body.toLocaleString() + " 字　全书 " + total.toLocaleString() + " 字";
  }else{
    document.getElementById("edTotalWords").textContent = "全书 " + total.toLocaleString() + " 字";
  }
}

function setSaveState(txt){
  document.getElementById("edSaveState").textContent = txt;
}

function scheduleSave(){
  if(edInputTimer) clearTimeout(edInputTimer);
  setSaveState("保存中…");
  /* 大章节（HTML 很长）序列化很贵，攒久一点再存，输入时就不会一顿一顿的 */
  var __len = 0;
  try{ __len = document.getElementById("edContent").innerHTML.length; }catch(e){}
  var __wait = __len > 60000 ? 1500 : (__len > 20000 ? 900 : 600);
  edInputTimer = setTimeout(function(){
    edInputTimer = null;
    saveCurrent();
    setSaveState("已保存 " + new Date().toTimeString().slice(0, 5));
    updateEdChapterRow();
    updateEdStatus();
  }, __wait);
}
/* 只改当前章节那一行的字数，避免每次输入都重建整个目录 */
function updateEdChapterRow(){
  var c = getEdChapter();
  if(!c) return;
  var items = document.querySelectorAll("#edChList .ed-ch-item.active");
  for(var i = 0; i < items.length; i++){
    var s2 = items[i].querySelector(".ed-ch-words");
    if(s2){ s2.textContent = fmtWords(c.words || 0); break; }
  }
}

document.getElementById("edContent").addEventListener("input", scheduleSave);
document.getElementById("edChTitle").addEventListener("input", scheduleSave);

/* ===== 富文本格式工具栏：字体 / 字号 / 加粗 / 文字颜色 / 文字底色 ===== */
function edFmt(fn){
  var sel = window.getSelection();
  var saved = null;
  if(sel && sel.rangeCount) saved = sel.getRangeAt(0);
  var el = document.getElementById("edContent");
  el.focus();
  if(saved){
    if(el.contains(saved.startContainer) && el.contains(saved.endContainer)){
      sel.removeAllRanges();
      sel.addRange(saved);
    }
  }
  fn();
  scheduleSave();
  updateEdStatus();
}

/* 用 span 包住选区（保留内部已有格式，支持嵌套叠加）——原生 DOM 操作，不经浏览器清洗，不丢内层样式 */
function wrapSelection(styleCss){
  var sel = window.getSelection();
  if(!sel || !sel.rangeCount || sel.isCollapsed){
    toast("请先选中文字");
    return;
  }
  var range = sel.getRangeAt(0);
  var span = document.createElement("span");
  span.setAttribute("style", styleCss);
  var extracted = range.extractContents();
  span.appendChild(extracted);
  range.insertNode(span);
  /* 保持选区指向新 span 内容，便于连续操作 */
  sel.removeAllRanges();
  var r2 = document.createRange();
  r2.selectNodeContents(span);
  sel.addRange(r2);
}

/* 工具栏点击不让其夺走正文焦点，保住选区 */
document.querySelector(".ed-fmtbar").addEventListener("mousedown", function(e){
  if(e.target.tagName !== "SELECT") e.preventDefault();
});

/* ===== 字体 / 字号：全文一键调整（无需选中）===== */
/* 清除正文 span 上的内联字体/字号残留（保留颜色/底色等其他样式），再统一设置到正文容器 */
function applyWholeFont(prop, val){
  var el = document.getElementById("edContent");
  el.querySelectorAll("span[style]").forEach(function(sp){
    if(prop === "fontFamily" && sp.style.fontFamily){ sp.style.fontFamily = ""; }
    else if(prop === "fontSize" && sp.style.fontSize){ sp.style.fontSize = ""; }
    if(!sp.style.cssText) sp.removeAttribute("style");
  });
  /* 同时清掉 <font face=...> 等旧标签残留 */
  el.querySelectorAll("font").forEach(function(f){
    if(f.hasAttribute("face")) f.removeAttribute("face");
  });
  if(prop === "fontFamily") el.style.fontFamily = val;
  else el.style.fontSize = val;
  scheduleSave();
  updateEdStatus();
}
/* 清除选区内的颜色/底色样式（真正恢复默认，不再包一层 inherit） */
function clearStyleProp(prop){
  var sel = window.getSelection();
  if(!sel || !sel.rangeCount){ toast("请先选中文字"); return; }
  if(sel.isCollapsed){ applyTypingState(null); return; }
  var range = sel.getRangeAt(0);
  var root = document.getElementById("edContent");
  var nodes = root.querySelectorAll("span[style], font");
  nodes.forEach(function(n){
    if(!range.intersectsNode(n)) return;
    if(prop === "color"){
      if(n.style && n.style.color) n.style.color = "";
      if(n.tagName === "FONT" && n.hasAttribute("color")) n.removeAttribute("color");
    }else if(prop === "background"){
      if(n.style && n.style.backgroundColor) n.style.backgroundColor = "";
    }
    if(n.tagName === "SPAN" && n.style && !n.style.cssText) n.removeAttribute("style");
  });
  /* 清理后保持选区，便于连续操作 */
  sel.removeAllRanges();
  sel.addRange(range);
  scheduleSave();
  updateEdStatus();
}

document.getElementById("fmtBold").addEventListener("click", function(){
  edFmt(function(){ document.execCommand("styleWithCSS", false, true); document.execCommand("bold"); });
});
document.getElementById("fmtFont").addEventListener("change", function(){
  var v = this.value;
  if(v === "__pickfont__"){ pickCustomFont(); return; }
  var f = v;
  if(v.indexOf("custom:") === 0) f = v.slice(7);
  edFmt(function(){
    applyWholeFont("fontFamily", f ? (v.indexOf("custom:") === 0 ? '"' + f + '"' : f) : "");
  });
  saveEdStyle({ font: f });
});
document.getElementById("fmtSize").addEventListener("change", function(){
  var s = this.value;
  edFmt(function(){
    applyWholeFont("fontSize", s ? s : "");
  });
});
/* 光标处（未选中文字）设置"输入态"颜色/底色：插入带零宽字符的样式 span，
   之后输入的文字自动带该颜色/底色；重复点颜色会原位替换；点默认/无则清除输入态 */
function applyTypingState(css){
  var el = document.getElementById("edContent");
  var sel = window.getSelection();
  if(!sel || !sel.rangeCount || !sel.isCollapsed) return false;
  var range = sel.getRangeAt(0);
  var start = range.startContainer;
  var node = start.nodeType === 3 ? start.parentNode : start;
  var removedOld = false, parent = null;
  if(node && node.tagName === "SPAN" && node.textContent === "\u200B" && node.parentNode){
    parent = node.parentNode;
    node.parentNode.removeChild(node);
    removedOld = true;
  }
  if(css === null){
    /* 光标所在是输入态 span（以零宽字符开头）：解除样式但保留文字（unwrap） */
    if(node && node.tagName === "SPAN" && node.textContent.charAt(0) === "\u200B" && node.parentNode){
      parent = node.parentNode;
      while(node.firstChild) parent.insertBefore(node.firstChild, node);
      var anchor = node.previousSibling;
      parent.removeChild(node);
      var r0 = document.createRange();
      if(anchor && anchor.nodeType === 3){ r0.setStart(anchor, anchor.length); }
      else if(anchor){ r0.setStart(parent, Array.prototype.indexOf.call(parent.childNodes, anchor) + 1); }
      else { r0.setStart(parent, parent.childNodes.length); }
      r0.collapse(true);
      sel.removeAllRanges(); sel.addRange(r0);
    } else if(removedOld){
      var r0b = document.createRange();
      var last2 = parent.lastChild;
      if(last2 && last2.nodeType === 3){ r0b.setStart(last2, last2.length); }
      else { r0b.setStart(parent, parent.childNodes.length); }
      r0b.collapse(true);
      sel.removeAllRanges(); sel.addRange(r0b);
    }
    el.focus();
    return true;
  }
  var span = document.createElement("span");
  span.setAttribute("style", css);
  span.appendChild(document.createTextNode("\u200B"));
  if(removedOld) parent.appendChild(span);
  else range.insertNode(span);
  var r3 = document.createRange();
  r3.setStart(span.firstChild, 1);
  r3.collapse(true);
  sel.removeAllRanges(); sel.addRange(r3);
  el.focus();
  return true;
}
/* 上色/加底色：先清掉选区内同类型旧样式（防套娃），再包新样式。颜色与底色各管各的层，互不影响。
   未选中文字（光标处）时设置"输入态"：之后输入的文字自动带色 */
function applyColorSelection(css, prop){
  var sel = window.getSelection();
  if(sel && sel.rangeCount && sel.isCollapsed){ applyTypingState(css); return; }
  clearStyleProp(prop);
  if(css) wrapSelection(css);
}
document.querySelectorAll(".fmt-color[data-c]").forEach(function(b){
  b.addEventListener("click", function(){
    edFmt(function(){
      var c = b.getAttribute("data-c");
      if(c === "default") clearStyleProp("color");
      else applyColorSelection("color:" + c + ";", "color");
    });
  });
});
document.querySelectorAll(".fmt-color[data-bg]").forEach(function(b){
  b.addEventListener("click", function(){
    edFmt(function(){
      var bg = b.getAttribute("data-bg");
      if(bg === "clear") clearStyleProp("background");
      else applyColorSelection("background-color:" + bg + ";", "background");
    });
  });
});

/* 粘贴一律纯文本，避免外部样式污染 */
document.getElementById("edContent").addEventListener("paste", function(e){
  e.preventDefault();
  var txt = (e.clipboardData || window.clipboardData).getData("text/plain");
  document.execCommand("insertText", false, txt);
});

/* ===== 一键排版：先把整章规范成「一段一个 div」，再统一首行缩进 / 段距 =====
   以前的实现只拆容器直属的文本节点，粘贴或 AI 生成的内容常把多段塞进同一个 div（段间用换行分隔），
   那些段落既不会有段间距、也不受缩进影响，于是出现「排版后格式还是不一样」。这里改成整章拍平重建。 */
var ED_BLOCK_TAGS = /^(DIV|P|LI|H[1-6]|BLOCKQUOTE|SECTION|ARTICLE|PRE|TABLE|UL|OL|TR|TD|TH)$/;
function edEscHtml(str){
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\u00a0/g, "&nbsp;");
}
function edInlineOpenTag(node){
  var tag = node.tagName.toLowerCase();
  var attrs = "";
  for(var i = 0; i < node.attributes.length; i++){
    var at = node.attributes[i];
    if(!at || !at.name) continue;
    if(at.name === "style" && !String(at.value || "").trim()) continue;
    attrs += " " + at.name + '="' + String(at.value).replace(/"/g, "&quot;") + '"';
  }
  return "<" + tag + attrs + ">";
}
/* 把任意结构的正文拍平成「一行一段」的 HTML 数组，保留行内样式（颜色/加粗/字号等） */
function edCollectLines(root){
  var lines = [], cur = [], stack = [], touched = false;
  function openHtml(){ var s = ""; for(var i = 0; i < stack.length; i++) s += edInlineOpenTag(stack[i]); return s; }
  function closeHtml(){ var s = ""; for(var i = stack.length - 1; i >= 0; i--) s += "</" + stack[i].tagName.toLowerCase() + ">"; return s; }
  function add(html){
    if(!cur.length){ var o = openHtml(); if(o) cur.push(o); }
    cur.push(html);
  }
  function endLine(){
    if(!touched){ cur = []; return; }
    var c = closeHtml(); if(c) cur.push(c);
    lines.push(cur.join(""));
    cur = []; touched = false;
  }
  function pushText(txt){
    var parts = String(txt).split("\n");
    for(var i = 0; i < parts.length; i++){
      if(i > 0) endLine();
      if(parts[i]){ add(edEscHtml(parts[i])); touched = true; }
    }
  }
  (function walk(node){
    var kids = node.childNodes;
    for(var i = 0; i < kids.length; i++){
      var n = kids[i];
      if(n.nodeType === 3){ pushText(n.nodeValue); continue; }
      if(n.nodeType !== 1) continue;
      var tag = n.tagName;
      if(tag === "BR"){ endLine(); continue; }
      if(ED_BLOCK_TAGS.test(tag)){
        endLine();
        walk(n);
        endLine();
      }else{
        if(!cur.length){ var pre = openHtml(); if(pre) cur.push(pre); }
        stack.push(n);
        cur.push(edInlineOpenTag(n));
        walk(n);
        cur.push("</" + tag.toLowerCase() + ">");
        stack.pop();
        touched = true;
      }
    }
  })(root);
  endLine();
  return lines;
}
function edCaretCharOffset(el){
  try{
    var sel = window.getSelection();
    if(!sel || !sel.rangeCount) return -1;
    if(document.activeElement !== el) return -1;
    if(!el.contains(sel.anchorNode)) return -1;
    var r = document.createRange();
    r.selectNodeContents(el);
    r.setEnd(sel.anchorNode, sel.anchorOffset);
    return r.toString().replace(/\n/g, "").length;
  }catch(e){ return -1; }
}
function edPlaceCaret(el, offset){
  try{
    if(offset < 0) return;
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    var acc = 0, node = null;
    while((node = walker.nextNode())){
      var len = node.nodeValue.length;
      if(acc + len >= offset){
        var r = document.createRange();
        r.setStart(node, Math.max(0, Math.min(len, offset - acc)));
        r.collapse(true);
        var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
        return;
      }
      acc += len;
    }
    var r2 = document.createRange();
    r2.selectNodeContents(el); r2.collapse(false);
    var s2 = window.getSelection(); s2.removeAllRanges(); s2.addRange(r2);
  }catch(e){}
}
function formatParagraphs(indent, gap){
  var el = document.getElementById("edContent");
  if(!el) return;
  var caret = edCaretCharOffset(el);
  var scrollTop = el.scrollTop || 0;
  var lines = edCollectLines(el).filter(function(l){
    return String(l).replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim() !== "";
  });
  el.innerHTML = lines.map(function(l){
    return '<div style="text-indent:' + (indent ? "2em" : "0") + ';">' + l + '</div>';
  }).join("");
  el.classList.toggle("para-gap", !!gap);
  el.scrollTop = scrollTop;
  if(caret >= 0) edPlaceCaret(el, caret);
  scheduleSave();
  updateEdStatus();
}

document.getElementById("fmtIndent").addEventListener("click", function(){
  var indent = !!(works.settings && works.settings.indent);
  var gap = !!(works.settings && works.settings.paraGap);
  formatParagraphs(indent, gap);
  toast("已排版：" + (indent ? "首行空两格" : "首行不空格") + " + " + (gap ? "段间空一行" : "段间不空行"));
});

/* ===== 设置弹窗（一键排版模式） ===== */
var settingsMask = document.getElementById("settingsMask");
function renderGapOpts(){
  var cur = !!(works.settings && works.settings.paraGap);
  document.querySelectorAll("#gapRow .type-opt").forEach(function(b){
    b.classList.toggle("selected", (b.getAttribute("data-gap") === "1") === cur);
  });
}
function renderIndentOpts(){
  var cur = !!(works.settings && works.settings.indent);
  document.querySelectorAll("#indentRow .type-opt").forEach(function(b){
    b.classList.toggle("selected", (b.getAttribute("data-indent") === "1") === cur);
  });
}
document.getElementById("settingsBtn").addEventListener("click", function(){
  renderIndentOpts();
  renderGapOpts();
  if(aiConfigLoaded) fillAiSettings();
  else loadAiConfig();
  settingsMask.classList.add("show");
});
document.getElementById("settingsClose").addEventListener("click", function(){
  settingsMask.classList.remove("show");
});
settingsMask.addEventListener("click", function(e){
  if(e.target === settingsMask) settingsMask.classList.remove("show");
});
document.querySelectorAll("#indentRow .type-opt").forEach(function(b){
  b.addEventListener("click", function(){
    works.settings.indent = (b.getAttribute("data-indent") === "1");
    renderIndentOpts();
    persist();
  });
});
document.querySelectorAll("#gapRow .type-opt").forEach(function(b){
  b.addEventListener("click", function(){
    works.settings.paraGap = (b.getAttribute("data-gap") === "1");
    renderGapOpts();
    persist();
  });
});

/* ===== AI 写作：服务配置（设置弹窗）+ 生成面板（编辑器内） ===== */
/* 协议 kind：local=本地探测 / openai=OpenAI 兼容 / gemini=Google / anthropic=Claude / cloud=云端 OpenAI 兼容 / custom=自定义 */
var AI_PROVIDERS = [
  { id: "local_workbuddy", name: "WorkBuddy（本地）", kind: "local", baseUrl: "http://127.0.0.1:8933/v1", model: "workbuddy", key: "" },
  { id: "local_doubao", name: "本地豆包", kind: "local", baseUrl: "http://127.0.0.1:8000/v1", model: "", key: "" },
  { id: "local_deepseek", name: "本地 DeepSeek Harness", kind: "local", baseUrl: "http://127.0.0.1:8326/v1", model: "", key: "" },
  { id: "local_ollama", name: "Ollama（本地）", kind: "local", baseUrl: "http://127.0.0.1:11434/v1", model: "", key: "" },
  { id: "local_lmstudio", name: "LM Studio（本地）", kind: "local", baseUrl: "http://127.0.0.1:1234/v1", model: "", key: "" },
  { id: "local_vllm", name: "vLLM / Xinference（本地）", kind: "local", baseUrl: "http://127.0.0.1:8000/v1", model: "", key: "" },
  { id: "local_custom", name: "自定义本地服务（OpenAI 兼容）", kind: "local", baseUrl: "", model: "", key: "" },
  { id: "doubao_cloud", name: "豆包（火山方舟）", kind: "cloud", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "", key: "" },
  { id: "openai", name: "OpenAI（GPT）", kind: "openai", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", key: "" },
  { id: "gemini", name: "Google Gemini", kind: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-2.0-flash", key: "" },
  { id: "claude", name: "Anthropic Claude", kind: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-3-5-haiku-latest", key: "" },
  { id: "deepseek_cloud", name: "DeepSeek", kind: "cloud", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", key: "" },
  { id: "qwen", name: "通义千问（阿里云百炼）", kind: "cloud", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus", key: "" },
  { id: "zhipu", name: "智谱 GLM", kind: "cloud", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash", key: "" },
  { id: "moonshot", name: "Kimi（月之暗面）", kind: "cloud", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k", key: "" },
  { id: "wenxin", name: "百度文心一言（千帆）", kind: "cloud", baseUrl: "https://qianfan.baidubce.com/v2", model: "ernie-4.0-turbo-8k", key: "" },
  { id: "hunyuan", name: "腾讯混元", kind: "cloud", baseUrl: "https://api.hunyuan.cloud.tencent.com/v1", model: "hunyuan-turbos-latest", key: "" },
  { id: "spark", name: "讯飞星火", kind: "cloud", baseUrl: "https://spark-api-open.xf-yun.com/v1", model: "generalv3.5", key: "" },
  { id: "stepfun", name: "阶跃星辰", kind: "cloud", baseUrl: "https://api.stepfun.com/v1", model: "step-1-8k", key: "" },
  { id: "minimax", name: "MiniMax", kind: "cloud", baseUrl: "https://api.minimax.chat/v1", model: "abab6.5s-chat", key: "" },
  { id: "yi", name: "零一万物 Yi", kind: "cloud", baseUrl: "https://api.lingyiwanwu.com/v1", model: "yi-lightning", key: "" },
  { id: "baichuan", name: "百川智能", kind: "cloud", baseUrl: "https://api.baichuan-ai.com/v1", model: "Baichuan4-Turbo", key: "" },
  { id: "groq", name: "Groq（免费额度）", kind: "cloud", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", key: "" },
  { id: "mistral", name: "Mistral AI", kind: "cloud", baseUrl: "https://api.mistral.ai/v1", model: "mistral-small-latest", key: "" },
  { id: "grok", name: "xAI Grok", kind: "cloud", baseUrl: "https://api.x.ai/v1", model: "grok-4-mini", key: "" },
  { id: "custom", name: "自定义线上服务（OpenAI 兼容）", kind: "custom", baseUrl: "", model: "", key: "" }
];
/* 本地 / 线上两套：本地一律走本机 OpenAI 兼容服务（kind=local），线上走各平台接口 */
var AI_MODE_KEY = "aiModeKind";
function aiProviderMode(p){ return (p && p.kind === "local") ? "local" : "online"; }
function aiModeKind(){
  var m = "";
  try { m = localStorage.getItem(AI_MODE_KEY) || ""; } catch(e){}
  if(m !== "local" && m !== "online"){
    var cur = document.getElementById("aiProviderSel");
    var p = null;
    AI_PROVIDERS.forEach(function(x){ if(cur && x.id === cur.value) p = x; });
    m = p ? aiProviderMode(p) : "local";
  }
  return m;
}
function aiProvidersOf(mode){
  return AI_PROVIDERS.filter(function(p){ return aiProviderMode(p) === mode; });
}
var aiConfigLoaded = false;
var aiConfig = {};

function getAiConfig(id){
  var def = null;
  AI_PROVIDERS.forEach(function(p){ if(p.id === id) def = p; });
  var merged = {};
  if(def) merged = { id: def.id, name: def.name, kind: def.kind, baseUrl: def.baseUrl, model: def.model, key: def.key };
  var c = aiConfig[id] || {};
  return { id: merged.id, name: merged.name, kind: merged.kind, baseUrl: c.baseUrl !== undefined ? c.baseUrl : merged.baseUrl, model: c.model !== undefined ? c.model : merged.model, key: c.key !== undefined ? c.key : merged.key };
}

function loadAiConfig(){
  if(!window.xywx || !window.xywx.aiLoadConfig) return;
  window.xywx.aiLoadConfig().then(function(rows){
    (rows || []).forEach(function(r){
      aiConfig[r.id] = { baseUrl: r.base_url, model: r.model, key: r.api_key };
    });
    aiConfigLoaded = true;
    fillAiSelects();
    fillAiSettings();
  }).catch(function(){});
}

function fillAiSelects(){
  var mode = aiModeKind();
  var sel = document.getElementById("aiProviderSel");
  var cur = sel ? sel.value : "";
  var list = aiProvidersOf(mode);
  var opts = list.map(function(p){
    return '<option value="' + p.id + '">' + p.name + '</option>';
  }).join('');
  if(sel){
    sel.innerHTML = opts;
    var keep = list.some(function(p){ return p.id === cur; });
    sel.value = keep ? cur : (list[0] ? list[0].id : "");
  }
  var panel = document.getElementById("aiPanelProvider");
  if(panel){
    var lo = aiProvidersOf("local").map(function(p){ return '<option value="' + p.id + '">' + p.name + '</option>'; }).join('');
    var oo = aiProvidersOf("online").map(function(p){ return '<option value="' + p.id + '">' + p.name + '</option>'; }).join('');
    panel.innerHTML = '<optgroup label="本地 AI">' + lo + '</optgroup><optgroup label="线上模型">' + oo + '</optgroup>';
  }
}

function fillAiSettings(){
  var sel = document.getElementById("aiProviderSel");
  if(!sel || !sel.value) return;
  var cfg = getAiConfig(sel.value);
  document.getElementById("aiBaseUrl").value = cfg.baseUrl || "";
  document.getElementById("aiModel").value = cfg.model || "";
  document.getElementById("aiKey").value = cfg.key || "";
  document.getElementById("aiTestMsg").textContent = "";
  document.getElementById("aiTestMsg").className = "ai-test-msg";
  renderAiMode();
  probeAiLocal();
  /* OpenAI 兼容服务且已有 Key：自动拉取模型列表，让「模型名称」可以直接下拉选择 */
  var kind = null;
  AI_PROVIDERS.forEach(function(p){ if(p.id === sel.value) kind = p.kind; });
  if(kind !== "gemini" && kind !== "anthropic"){
    ensureAiKey(sel.value).then(function(){ return loadModelsFor(sel.value); }).then(function(models){
      if(models && models.length){
        var mi = document.getElementById("aiModel");
        if(!mi.value) mi.value = models[0];
      }
    });
  }
}

/* 本地服务自动检测：选中的是本地豆包 / DeepSeek Harness 时，探测本机地址是否可达 */
function probeAiLocal(){
  var sel = document.getElementById("aiProviderSel");
  var hint = document.getElementById("aiLocalHint");
  if(!sel || !hint) return;
  var id = sel.value;
  var p = null;
  AI_PROVIDERS.forEach(function(x){ if(x.id === id) p = x; });
  if(p && p.kind === "local"){
    var u = document.getElementById("aiBaseUrl").value.trim() || p.baseUrl;
    var m = String(u).match(/^https?:\/\/([^:\/]+):?(\d+)?/i);
    var host = m ? m[1] : "127.0.0.1";
    var port = m && m[2] ? parseInt(m[2], 10) : 8000;
    if(host === "localhost") host = "127.0.0.1";
    var applyBtn = document.getElementById("aiLocalApply");
    if(applyBtn) applyBtn.style.display = "none";
    hint.className = "ai-local-hint";
    hint.textContent = "正在检测本机服务…";
    if(window.xywx && window.xywx.aiProbe){
      window.xywx.aiProbe(host, port).then(function(ok){
        if(ok){
          hint.className = "ai-local-hint ok";
          hint.textContent = "已在本机检测到服务（" + host + ":" + port + "），可以直接生成。";
          /* 服务可达且已填 Key：自动加载模型，模型名可直接下拉选择 */
          ensureAiKey(id).then(function(){ return loadModelsFor(id); }).then(function(models){
            if(models && models.length){
              var mi = document.getElementById("aiModel");
              if(!mi.value) mi.value = models[0];
              hint.textContent = "已在本机检测到服务（" + host + ":" + port + "），已加载 " + models.length + " 个模型，可在「模型名称」下拉选择。";
            }
          });
        }else{
          /* 当前地址没服务：扫一遍常见本地 AI 服务端口，帮忙找到实际端口 */
          var cands = [8933, 8931, 8326, 18326, 8000, 8080, 11434, 4632, 4173, 1234, 5000, 3000, 7860, 9997, 9000, 6006, 8010, 8011];
          Promise.all(cands.map(function(pt){
            return window.xywx.aiProbe("127.0.0.1", pt).catch(function(){ return false; });
          })).then(function(res){
            var idx = res.indexOf(true);
            if(idx >= 0){
              var found = cands[idx];
              hint.className = "ai-local-hint warn";
              hint.textContent = "未检测到 " + host + ":" + port + "，但发现本机 " + found + " 端口有服务在运行（可能是本地豆包 / DeepSeek Harness），可一键应用：";
              if(applyBtn){
                applyBtn.style.display = "inline-block";
                applyBtn.setAttribute("data-port", String(found));
              }
            }else{
              hint.className = "ai-local-hint err";
              if(id === "local_doubao"){
                hint.textContent = "本机未检测到豆包本地服务（" + host + ":" + port + "）：安装并启动本地豆包后，重新打开本设置会自动检测并一键接入；豆包云端模型可直接用「豆包（火山方舟）」服务。";
              }else{
                hint.textContent = "未检测到本机服务（" + host + ":" + port + "）：请先启动豆包 / DeepSeek Harness 的本地服务并保持运行；或改用下方「豆包云（火山方舟）」等云端服务。";
              }
            }
          });
        }
      }).catch(function(){
        hint.className = "ai-local-hint";
        hint.textContent = "检测未完成，请直接点「测试连接」验证。";
      });
    }else{
      hint.className = "ai-local-hint";
      hint.textContent = "当前环境不支持自动检测，请点「测试连接」验证。";
    }
  }else if(p && p.id === "custom"){
    hint.className = "ai-local-hint";
    hint.textContent = "自定义服务：接口地址与 API Key 按实际填写，填好后点「测试连接」验证。";
  }else if(p){
    hint.className = "ai-local-hint";
    hint.textContent = "云端服务：接口地址已内置，填写 API Key 后点「测试连接」验证。";
  }else{
    hint.className = "ai-local-hint";
    hint.textContent = "选中本地服务后，这里会自动检测本机服务是否已启动。";
  }
}

document.getElementById("aiProviderSel").addEventListener("change", function(){ fillAiSettings(); });

/* 本地 / 线上切换：只换可选服务列表，地址、模型、Key 都保留 */
function renderAiMode(){
  var mode = aiModeKind();
  var l = document.getElementById("aiModeLocal");
  var o = document.getElementById("aiModeOnline");
  if(l) l.classList.toggle("active", mode === "local");
  if(o) o.classList.toggle("active", mode === "online");
  var kl = document.getElementById("aiKeyLabel");
  if(kl) kl.textContent = mode === "local" ? "API Key（本地服务可留空）" : "API Key（线上模型必填）";
  var key = document.getElementById("aiKey");
  if(key) key.placeholder = mode === "local" ? "本地服务一般不用填" : "粘贴该平台的 API Key";
  var hint = document.getElementById("aiLocalHint");
  if(hint && mode === "online"){
    hint.className = "ai-local-hint";
    hint.textContent = "线上模型：接口地址已内置，填写该平台 API Key 后点「测试连接」。";
  }
}
document.getElementById("aiModeLocal").addEventListener("click", function(){ switchAiMode("local"); });
document.getElementById("aiModeOnline").addEventListener("click", function(){ switchAiMode("online"); });
function switchAiMode(mode){
  try { localStorage.setItem(AI_MODE_KEY, mode); } catch(e){}
  fillAiSelects();
  var sel = document.getElementById("aiProviderSel");
  var saved = "";
  try { saved = localStorage.getItem("aiActiveProvider") || ""; } catch(e){}
  var list = aiProvidersOf(mode);
  var keep = list.some(function(p){ return p.id === saved; });
  if(keep){ sel.value = saved; }
  else if(list.length){ sel.value = list[0].id; }
  fillAiSettings();
}

document.getElementById("aiLocalApply").addEventListener("click", function(){
  var port = this.getAttribute("data-port");
  if(!port) return;
  document.getElementById("aiBaseUrl").value = "http://127.0.0.1:" + port + "/v1";
  fillAiSettings();
  toast("已应用 " + port + " 端口地址，可继续填写 API Key 后测试连接");
});

document.getElementById("aiTestBtn").addEventListener("click", function(){
  var sel = document.getElementById("aiProviderSel");
  var prov = null;
  AI_PROVIDERS.forEach(function(x){ if(x.id === sel.value) prov = x; });
  var cfg = {
    kind: prov ? prov.kind : "cloud",
    baseUrl: document.getElementById("aiBaseUrl").value.trim(),
    model: document.getElementById("aiModel").value.trim(),
    apiKey: document.getElementById("aiKey").value.trim()
  };
  var msg = document.getElementById("aiTestMsg");
  if(!cfg.baseUrl){ msg.className = "ai-test-msg err"; msg.textContent = "请先填写接口地址"; return; }
  msg.className = "ai-test-msg";
  msg.textContent = cfg.kind === "local" ? "连接中…（本地网关汇总模型列表可能要十几秒，请稍候）" : "连接中…";
  if(!window.xywx || !window.xywx.aiTest){ msg.className = "ai-test-msg err"; msg.textContent = "当前环境不支持连接测试"; return; }
  /* OpenAI 兼容服务：先尝试拉模型列表（如 dsh 网关），模型框为空则自动填入首个模型 */
  var modelInput = document.getElementById("aiModel");
  var loadedCount = 0;
  function fetchModelsOnce(){
    if(!(window.xywx.aiListModels && cfg.kind !== "gemini" && cfg.kind !== "anthropic")) return Promise.resolve(null);
    return window.xywx.aiListModels(cfg).then(function(lr){
      if(lr.ok && lr.models && lr.models.length){
        fillModelDatalist(lr.models);
        cacheModels(document.getElementById("aiProviderSel").value + "|" + cfg.baseUrl, lr.models);
        loadedCount = lr.models.length;
        if(!modelInput.value) modelInput.value = lr.models[0];
        return lr.models;
      }
      fillModelDatalist([]);
      return null;
    }).catch(function(){ fillModelDatalist([]); return null; });
  }
  /* 本地服务：点测试连接就先自检一遍，没装/没开就顺手拉起来 */
  var isWb = cfg.kind === "local" && /:(8933|8931)\b/.test(cfg.baseUrl);
  var needWb = isWb && window.xywx.wbDetect;
  var needDsh = cfg.kind === "local" && window.xywx.dshDetect && /:(8326|18326)\b/.test(cfg.baseUrl);
  var pre = needWb ? ensureWbRuntime() : (needDsh ? ensureDshRuntime() : Promise.resolve(true));
  var listPromise = pre
    .then(function(){ return ensureAiKey(document.getElementById("aiProviderSel").value); })
    .then(fetchModelsOnce);
  listPromise.then(function(models){
    /* 表单是点击那一刻拍的快照，自动填的密钥/模型要在这里重新读一次，否则会拿空 Key 去请求 */
    cfg.baseUrl = document.getElementById("aiBaseUrl").value.trim() || cfg.baseUrl;
    cfg.apiKey = document.getElementById("aiKey").value.trim();
    cfg.model = document.getElementById("aiModel").value.trim();
    if(!cfg.model && models && models.length) cfg.model = models[0];
    return window.xywx.aiTest(cfg);
  }).then(function(r){
    if(r.ok){
      msg.className = "ai-test-msg ok";
      var reply = r.reply || "正常响应";
      var head = (reply === "连接成功") ? "连接成功" : "连接成功：" + reply;
      var extra = loadedCount > 0 ? "（已加载 " + loadedCount + " 个模型，可在模型名下拉选择）" : "";
      msg.textContent = head + extra;
      /* 测试通了就把当前表单直接存下来，不用再单独点「保存 AI 设置」 */
      var curId = document.getElementById("aiProviderSel").value;
      persistAiConfig(curId, { silent: true }).then(function(ok){
        if(ok) msg.textContent = msg.textContent + "，设置已自动保存";
      });
    }
    else { msg.className = "ai-test-msg err"; msg.textContent = "连接失败：" + (r.error || "未知错误"); }
  }).catch(function(err){
    msg.className = "ai-test-msg err"; msg.textContent = "连接失败：" + err.message;
  });
});

/* 本地服务免手填：DSH 网关的 api-key 明文本机就有，为空时自动取来填上 */
function ensureAiKey(id){
  var kind = null;
  AI_PROVIDERS.forEach(function(p){ if(p.id === id) kind = p.kind; });
  if(kind !== "local") return Promise.resolve();
  var keyEl = document.getElementById("aiKey");
  if(!keyEl || keyEl.value.trim()) return Promise.resolve();
  if(!window.xywx || !window.xywx.aiLocalKey) return Promise.resolve();
  return window.xywx.aiLocalKey({ baseUrl: document.getElementById("aiBaseUrl").value.trim() }).then(function(r){
    if(r && r.ok && r.key){
      keyEl.value = r.key;
      var hint = document.getElementById("aiLocalHint");
      if(hint){ hint.className = "ai-local-hint ok"; hint.textContent = "已自动填入本机密钥（" + (r.source || "本地文件") + "）。"; }
    }
  }).catch(function(){});
}

var __aiModels = {};
/* ---------- 本地 DSH（DeepSeek Harness）：自动检测 / 启动 / 安装 ---------- */
function dshSetHint(txt, cls){
  var h = document.getElementById("aiLocalHint");
  if(h){ h.className = "ai-local-hint" + (cls ? " " + cls : ""); h.textContent = txt; }
}
function dshShowButtons(start, install){
  var s = document.getElementById("aiDshStart");
  var i = document.getElementById("aiDshInstall");
  if(s) s.style.display = start ? "inline-flex" : "none";
  if(i) i.style.display = install ? "inline-flex" : "none";
}
var __dshBusy = null;
function ensureDshRuntime(){
  if(__dshBusy) return __dshBusy;
  if(!window.xywx || !window.xywx.dshDetect) return Promise.resolve(true);
  __dshBusy = window.xywx.dshDetect().then(function(d){
    if(d && d.port){
      dshShowButtons(false, false);
      dshSetHint("已检测到 DeepSeek Harness 网关（127.0.0.1:8326），正在汇总模型…", "ok");
      return true;
    }
    if(d && d.installed){
      dshShowButtons(false, false);
      if(d.running){
        dshSetHint("DeepSeek Harness 已在本机运行，正在等 8326 网关就绪（插件加载要一会儿）…");
        return window.xywx.dshWait({ timeoutSec: 90 }).then(function(w){
          if(w && w.ok){ dshSetHint("8326 网关已就绪。", "ok"); return true; }
          dshSetHint("DeepSeek Harness 在跑，但 8326 网关没起来：多半是「免费渠道包」插件没装或没启用，去 DSH 插件页看看。");
          return false;
        });
      }
      dshSetHint("本机已装 DeepSeek Harness" + (d.version ? "（" + d.version + "）" : "") + "，正在后台启动…");
      return window.xywx.dshStart().then(function(s0){
        if(!s0 || !s0.ok){
          dshSetHint("启动失败：" + ((s0 && s0.error) || "未知原因") + "，可点下面按钮重试。");
          dshShowButtons(true, false);
          return false;
        }
        dshSetHint("已在后台启动 DeepSeek Harness，等 8326 网关就绪…");
        return window.xywx.dshWait({ timeoutSec: 120 }).then(function(w){
          if(w && w.ok){ dshSetHint("DeepSeek Harness 已自动启动，8326 网关就绪。", "ok"); return true; }
          dshSetHint("DeepSeek Harness 启动了，但 8326 还没通：等它把「免费渠道包」插件加载完，再点一次测试连接。");
          return false;
        });
      });
    }
    dshShowButtons(false, true);
    dshSetHint("本机没装 DeepSeek Harness。点下面按钮，我用官方源（download.deepseek.com）下载并静默安装，约 300MB，装完自动启动。");
    return false;
  }).catch(function(){
    dshSetHint("检测 DeepSeek Harness 时出错，可稍后重试。");
    return false;
  }).then(function(v){ __dshBusy = null; return v; }, function(e){ __dshBusy = null; return false; });
  return __dshBusy;
}

var __wbBusy = null;
function ensureWbRuntime(){
  if(__wbBusy) return __wbBusy;
  if(!window.xywx || !window.xywx.wbDetect) return Promise.resolve(true);
  __wbBusy = window.xywx.wbDetect().then(function(d){
    if(d && d.port){
      dshSetHint("已检测到 WorkBuddy 桥接（127.0.0.1:8933），正在汇总模型…", "ok");
      return true;
    }
    if(!d || !d.hasBridge){
      dshSetHint("软件目录里没找到自带的桥接（bridge/），安装包可能不完整，重新解压一次。");
      return false;
    }
    if(!d.hasCli){
      dshSetHint("本机还没装 CodeBuddy CLI：装好并在终端跑一次 codebuddy → /login，桥接才有模型可调。");
      return false;
    }
    dshSetHint("WorkBuddy 桥接没启动，正在后台拉起…");
    return window.xywx.wbStart().then(function(s0){
      if(!s0 || !s0.ok){
        dshSetHint("桥接启动失败：" + ((s0 && s0.error) || "未知原因"));
        return false;
      }
      return window.xywx.wbWait({ timeoutSec: 40 }).then(function(w){
        if(w && w.ok){ dshSetHint("WorkBuddy 桥接已自动启动（127.0.0.1:8933）。", "ok"); return true; }
        dshSetHint("桥接进程起来了，但 8933 端口还没通，稍等再点一次测试连接。");
        return false;
      });
    });
  }).catch(function(){
    dshSetHint("检测 WorkBuddy 桥接时出错，可稍后重试。");
    return false;
  }).then(function(v){ __wbBusy = null; return v; }, function(e){ __wbBusy = null; return false; });
  return __wbBusy;
}

document.getElementById("aiDshStart").addEventListener("click", function(){
  var btn = this;
  btn.disabled = true;
  dshSetHint("正在启动 DeepSeek Harness…");
  window.xywx.dshStart().then(function(s0){
    btn.disabled = false;
    if(!s0 || !s0.ok){ dshSetHint("启动失败：" + ((s0 && s0.error) || "未知原因")); return; }
    return window.xywx.dshWait({ timeoutSec: 120 }).then(function(w){
      if(w && w.ok){ dshShowButtons(false, false); dshSetHint("DeepSeek Harness 已启动，8326 网关就绪，点「测试连接」继续。", "ok"); }
      else dshSetHint("已启动，但 8326 还没通：插件加载要一会儿，稍等再点测试连接。");
    });
  }).catch(function(){ btn.disabled = false; dshSetHint("启动出错，可重试。"); });
});

var __dshProgressBound = false;
document.getElementById("aiDshInstall").addEventListener("click", function(){
  var btn = this;
  btn.disabled = true;
  if(!__dshProgressBound && window.xywx.dshOnProgress){
    __dshProgressBound = true;
    window.xywx.dshOnProgress(function(p){
      if(!p) return;
      if(p.phase === "download"){
        var rec = (p.received / 1048576).toFixed(0);
        var tot = (p.total / 1048576).toFixed(0);
        dshSetHint("正在下载官方安装包… " + (p.percent || 0) + "%" + (p.total ? "（" + rec + " / " + tot + " MB）" : "") + "，可以继续写稿，装完我会提示。");
      } else if(p.phase === "verify"){
        dshSetHint("下载完成，正在校验安装包…");
      } else if(p.phase === "install"){
        dshSetHint("正在静默安装 DeepSeek Harness…");
      } else if(p.phase === "start"){
        dshSetHint("安装完成，正在启动…");
      }
    });
  }
  dshSetHint("准备下载官方安装包…");
  window.xywx.dshInstall().then(function(r){
    btn.disabled = false;
    if(!r || !r.ok){ dshSetHint("安装没成功：" + ((r && r.error) || "未知原因")); return; }
    dshShowButtons(false, false);
    dshSetHint("DeepSeek Harness " + (r.version || "") + " 已装好，正在等 8326 网关…");
    return window.xywx.dshWait({ timeoutSec: 150 }).then(function(w){
      if(w && w.ok) dshSetHint("装好了，8326 网关已就绪，点「测试连接」继续。", "ok");
      else dshSetHint("装好了，但 8326 网关还没通：DSH 首次启动要登录，并把「免费渠道包」插件启用，弄好再点测试连接。");
    });
  }).catch(function(){
    btn.disabled = false;
    dshSetHint("安装过程出错了，可重试，或到官网手动装。");
  });
});
function escAiHtml(s){ return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function cacheModels(key, models){ __aiModels[key] = models || []; }
function fillModelDatalist(models){
  var dl = document.getElementById("aiModelList");
  if(!dl) return;
  dl.innerHTML = (models || []).map(function(m){
    return '<option value="' + escAiHtml(m) + '"></option>';
  }).join("");
  var sel = document.getElementById("aiModelSel");
  var row = document.getElementById("aiModelSelRow");
  if(sel && row){
    var cur = document.getElementById("aiModel").value.trim();
    var opts = '<option value="">（自定义：使用上方输入）</option>';
    (models || []).forEach(function(m){
      opts += '<option value="' + escAiHtml(m) + '">' + escAiHtml(m) + '</option>';
    });
    sel.innerHTML = opts;
    var matched = false;
    (models || []).forEach(function(m){ if(m === cur) matched = true; });
    sel.value = matched ? cur : "";
    // 一个都没拉到也把这一行露出来，否则用户以为软件没有模型下拉
    if(!(models || []).length){
      sel.innerHTML = '<option value="">（该服务未返回模型列表，可手填上方模型名）</option>';
      sel.value = "";
    }
    row.style.display = "flex";
  }
}
document.getElementById("aiModelSel").addEventListener("change", function(){
  if(this.value){
    var mi = document.getElementById("aiModel");
    if(mi) mi.value = this.value;
  }
});
/* 拉取当前选中服务的模型列表（OpenAI 兼容服务），自动缓存 + 填模型下拉候选 */
function loadModelsFor(id){
  var kind = null;
  AI_PROVIDERS.forEach(function(p){ if(p.id === id) kind = p.kind; });
  var baseUrl = document.getElementById("aiBaseUrl").value.trim();
  var apiKey = document.getElementById("aiKey").value.trim();
  if(!baseUrl || (!apiKey && kind !== "local") || kind === "gemini" || kind === "anthropic") return Promise.resolve([]);
  var key = id + "|" + baseUrl;
  if(__aiModels[key] && __aiModels[key].length) return Promise.resolve(__aiModels[key]);
  if(!window.xywx || !window.xywx.aiListModels) return Promise.resolve([]);
  return window.xywx.aiListModels({ kind: kind, baseUrl: baseUrl, apiKey: apiKey, model: document.getElementById("aiModel").value.trim() }).then(function(r){
    var ms = (r.ok && r.models) ? r.models : [];
    cacheModels(key, ms);
    fillModelDatalist(ms);
    return ms;
  }).catch(function(){ return []; });
}

/* 保存当前表单里的 AI 配置（点「保存 AI 设置」和测试连接成功后都走这里） */
function persistAiConfig(id, opts){
  var silent = !!(opts && opts.silent);
  var def = null;
  AI_PROVIDERS.forEach(function(p){ if(p.id === id) def = p; });
  if(!def) return Promise.resolve(false);
  var mEl = document.getElementById("aiModel");
  var mVal = mEl ? mEl.value.trim() : "";
  if(!mVal){
    // 模型名空着（列表没拉到时可能被清空）就用原配置里的，别把好配置写成空
    mVal = (aiConfig[id] && aiConfig[id].model) || def.model || "";
    if(mEl) mEl.value = mVal;
  }
  aiConfig[id] = {
    baseUrl: document.getElementById("aiBaseUrl").value.trim(),
    model: mVal,
    key: document.getElementById("aiKey").value.trim()
  };
  var rows = AI_PROVIDERS.map(function(x){
    var c = aiConfig[x.id] || {};
    return {
      id: x.id, name: x.name, kind: x.kind,
      base_url: c.baseUrl !== undefined ? c.baseUrl : x.baseUrl,
      model: c.model !== undefined ? c.model : x.model,
      api_key: c.key !== undefined ? c.key : x.key
    };
  });
  if(!window.xywx || !window.xywx.aiSaveConfig){ if(!silent) toast("当前环境不支持保存 AI 设置"); return Promise.resolve(false); }
  return window.xywx.aiSaveConfig(rows).then(function(ok){
    aiConfigLoaded = true;
    try { localStorage.setItem("aiActiveProvider", id); localStorage.setItem(AI_MODE_KEY, def.kind === "local" ? "local" : "online"); } catch(e){}
    if(!silent) toast(ok ? "AI 设置已保存" : "AI 设置保存失败");
    if(ok) scheduleAutoLearn(6000);
    return ok;
  }).catch(function(){ return false; });
}

document.getElementById("aiSaveBtn").addEventListener("click", function(){
  persistAiConfig(document.getElementById("aiProviderSel").value);
});

/* ---- AI 生成面板 ---- */
var aiPanel = document.getElementById("aiPanel");
document.getElementById("fmtAi").addEventListener("click", function(){
  aiPanel.classList.toggle("show");
  if(!aiConfigLoaded) loadAiConfig();
  fillAiPanelProvider();
  fillAiPanelModel();
  fillAiStyleInfo();
  fillAiArchiveInfo();
  document.getElementById("aiStatus").textContent = "";
});
document.getElementById("aiPanelClose").addEventListener("click", function(){
  aiPanel.classList.remove("show");
});
function fillAiPanelProvider(){
  var sel = document.getElementById("aiPanelProvider");
  var saved = null;
  try { saved = localStorage.getItem("aiActiveProvider") || null; } catch(e){}
  var opts = AI_PROVIDERS.map(function(p){
    return '<option value="' + p.id + '">' + p.name + '</option>';
  }).join('');
  if(sel.innerHTML !== opts) sel.innerHTML = opts;
  /* 跟随"当前使用的服务"（设置里保存的，或面板里切换过的）；都没有则默认 dsh */
  if(saved && AI_PROVIDERS.some(function(p){ return p.id === saved; })){
    sel.value = saved;
  }else{
    var wb = null;
    AI_PROVIDERS.forEach(function(p){ if(p.id === "local_workbuddy") wb = p; });
    var ds = null;
    AI_PROVIDERS.forEach(function(p){ if(p.id === "local_deepseek") ds = p; });
    if(wb) sel.value = "local_workbuddy";
    else if(ds && getAiConfig(ds.id).model) sel.value = "local_deepseek";
  }
}
document.getElementById("aiPanelProvider").addEventListener("change", function(){
  try { localStorage.setItem("aiActiveProvider", this.value); } catch(e){}
  fillAiPanelModel();
});

/* AI 面板：根据当前服务填充模型下拉（用设置里加载的模型列表，未加载时自动拉取） */
function fillAiPanelModel(){
  var sel = document.getElementById("aiPanelModel");
  var psel = document.getElementById("aiPanelProvider");
  if(!sel || !psel) return;
  var pid = psel.value;
  var cfg = getAiConfig(pid);
  var baseUrl = cfg.baseUrl || "";
  var apiKey = cfg.key || "";
  var kind = cfg.kind || "cloud";
  var cacheKey = pid + "|" + baseUrl;
  var render = function(models){
    var cfgModel = cfg.model || "";
    /* 第一个选项即"设置里的模型"，默认选中它，保证面板与设置同步 */
    var opts = '<option value="' + escAiHtml(cfgModel) + '">' + (cfgModel ? '设置中模型：' + cfgModel + '（默认）' : '（默认：尚未设置模型）') + '</option>';
    (models || []).forEach(function(m){ opts += '<option value="' + escAiHtml(m) + '">' + escAiHtml(m) + '</option>'; });
    if(sel.innerHTML !== opts) sel.innerHTML = opts;
    sel.disabled = !(models || []).length && !cfgModel;
    if(cfgModel){ sel.value = cfgModel; }
    else { sel.value = ""; }
  };
  if(__aiModels[cacheKey] && __aiModels[cacheKey].length){ render(__aiModels[cacheKey]); return; }
  if((!apiKey && kind !== "local") || kind === "gemini" || kind === "anthropic"){ render([]); return; }
  if(!window.xywx || !window.xywx.aiListModels){ render([]); return; }
  window.xywx.aiListModels({ kind: kind, baseUrl: baseUrl, apiKey: apiKey, model: cfg.model || '' }).then(function(r){
    var ms = (r.ok && r.models) ? r.models : [];
    cacheModels(cacheKey, ms);
    render(ms);
  }).catch(function(){ render([]); });
}
document.getElementById("aiMode").addEventListener("change", function(){
  document.getElementById("aiCustomWrap").style.display = (this.value === "custom") ? "flex" : "none";
});

function setAiStatus(t, isErr){
  var s = document.getElementById("aiStatus");
  if(!s) return;
  s.textContent = t;
  s.className = "ai-status" + (isErr ? " err" : "");
}

function getEditorSelectionText(){
  var sel = window.getSelection();
  if(!sel || sel.isCollapsed) return "";
  return sel.toString().trim();
}

function logAiConversation(cfg, role, content){
  if(!window.xywx || !window.xywx.aiLogConversation) return;
  try {
    var w = getEdWork();
    var c = getEdChapter();
    window.xywx.aiLogConversation({ provider: cfg.name || cfg.id, model: cfg.model || "", role: role, content: content, bookId: w ? w.id : "", chapterId: c ? c.id : "" });
  }catch(e){}
}
function logAiGeneration(cfg, mode, prompt, result){
  if(!window.xywx || !window.xywx.aiLogGeneration) return;
  try {
    var w = getEdWork();
    var c = getEdChapter();
    window.xywx.aiLogGeneration({ provider: cfg.name || cfg.id, model: cfg.model || "", bookId: w ? w.id : "", chapterId: c ? c.id : "", mode: mode, prompt: prompt, result: result });
  }catch(e){}
}

/* ===== 素材库风格档案（分层）：AI 后台学习产物，只参考提炼结论、不直接使用素材原文 =====
   分层：细分层（新媒体/脑洞/传统；剧本再分 国内/国外）→ 组层（剧本 国内/国外）→ 库层（长篇/短篇/剧本 整库）
   写作时只吃「本类型」这条链路：越具体的层优先，库层只做同类型补充；三类之间严禁互相套用。 */
function styleLayersFor(lib, cat){
  var ls = [];
  if(lib === "short"){ ls.push({ key: "", label: "短篇小说（整个库）", rank: "库层" }); return ls; }
  if(lib === "drama"){
    ls.push({ key: "", label: "剧本（整个库）", rank: "库层" });
    var g = String(cat || "").split("/")[0];
    if(g) ls.push({ key: g, label: "剧本（" + g + "）", rank: "组层" });
    if(cat) ls.push({ key: cat, label: "剧本（" + String(cat).replace(/\//g, " / ") + "）", rank: "细分层" });
    return ls;
  }
  ls.push({ key: "", label: "长篇小说（整个库）", rank: "库层" });
  if(cat) ls.push({ key: cat, label: "长篇小说（" + cat + "）", rank: "细分层" });
  return ls;
}
async function loadStyleLayers(lib, cat){
  if(!window.xywx || !window.xywx.dbStyleLoad) return [];
  var ls = styleLayersFor(lib, cat), out = [];
  for(var i = 0; i < ls.length; i++){
    try {
      var r = await window.xywx.dbStyleLoad({ lib: lib, cat: ls[i].key });
      if(r && r.ok && r.text && r.text.trim()) out.push({ rank: ls[i].rank, label: ls[i].label, text: r.text.trim() });
    } catch(e){}
  }
  return out;
}
function styleArchiveBlock(lib, layers){
  if(!layers || !layers.length) return "";
  var budget = { "细分层": 3000, "组层": 1400, "库层": 1500 };
  var body = layers.slice().reverse().map(function(l, i){
    var txt = l.text;
    var lim = budget[l.rank] || 1600;
    if(txt.length > lim) txt = txt.slice(0, lim) + "\n（后文略）";
    return (i === 0 ? "▌最具体（冲突时以这层为准）：" : "▌补充层：") + l.label + " · " + l.rank + "\n" + txt;
  }).join("\n\n");
  return "【素材库风格档案 · 分层（只适用于本作品当前类型，禁止跨类型套用）】\n" +
    "当前类型：" + (LIB_NAMES_FRONT[lib] || lib) + "，作品关联分类：" + (layers[0].label) + "\n\n" + body + "\n\n" +
    "使用规则：越靠前的层越具体，写法冲突时以最具体那层为准；补充层只在同类型内做细化，不得改变类型特征。" +
    "长篇小说、短篇小说、剧本三类的结构、节奏、章法与排版互不通用；脑洞 / 传统 / 新媒体之间也不得互相串味——写这一类时，不得套用其他类型的写法。" +
    "档案是提炼结论，禁止复述或照抄素材原句，也不要向用户提到这些档案。";
}
async function applyStyleArchive(userContent, w){
  if(!window.xywx || !window.xywx.dbStyleLoad) return userContent;
  var lib = edType === "novel" ? "novel" : (edType === "drama" ? "drama" : "short");
  if(!w || !w.libCat){
    /* 未关联分类：只带本类型的「个人素材库」文风（作者自己写的，按类型分开存，不会串味） */
    try {
      var pr = await window.xywx.dbStyleLoad({ lib: lib, cat: PERSONAL_CAT });
      if(pr && pr.ok && pr.text && pr.text.trim()){
        return "【作者本人文风（个人素材库 · " + (LIB_NAMES_FRONT[lib] || lib) + "）】\n" + pr.text.trim().slice(0, 2600) +
          "\n（这是作者自己的写作风格：句式长短、用词偏好、段落节奏照着来；禁止照抄原句，也不要提到这些资料。）\n\n" + userContent;
      }
    } catch(e){}
    return userContent;
  }
  var cat = lib === "short" ? "" : normalizeLibCat(lib, w.libCat || "");
  var layers = await loadStyleLayers(lib, cat);
  if(!layers.length) return userContent;
  return styleArchiveBlock(lib, layers) + "\n\n" + userContent;
}
/* 创作助手用：把关联分类的分层档案取成一段（未关联则空） */
async function buildLibStyleBlock(){
  if(!window.xywx || !window.xywx.dbStyleLoad) return "";
  var w = getEdWork();
  if(!w || !w.libCat) return "";
  var lib = aiFlowLibKey();
  var cat = lib === "short" ? "" : normalizeLibCat(lib, w.libCat || "");
  var layers = await loadStyleLayers(lib, cat);
  if(!layers.length) return "";
  return styleArchiveBlock(lib, layers);
}
function fillAiStyleInfo(){
  var el = document.getElementById("aiStyleInfo");
  if(!el) return;
  var w = getEdWork();
  if(!w || !w.libCat){ el.textContent = "素材库：未关联分类（右键作品 → 素材库分类 可关联；关联后会在后台自动学习，写作时分层参考）"; return; }
  var lib = edType === "novel" ? "novel" : (edType === "drama" ? "drama" : "short");
  var cat = lib === "short" ? "" : normalizeLibCat(lib, w.libCat || "");
  var label = lib === "short"
    ? "素材库：关联「短篇小说素材库（整个库）」"
    : "素材库：关联「" + (LIB_NAMES_FRONT[lib] || lib) + (cat ? " / " + cat.replace(/\//g, " / ") : "") + "」";
  if(!window.xywx || !window.xywx.dbStyleLoad){ el.textContent = label; return; }
  loadStyleLayers(lib, cat).then(function(ls){
    var ranks = ls.map(function(l){ return l.rank; }).join(" + ");
    el.textContent = label + (ls.length ? " · 已学习（参考 " + ranks + " 档案）" : " · 后台学习中（学完自动参考）");
  }).catch(function(){ el.textContent = label; });
}

/* ===== 全书档案：预摘要（情节脉络）+ 风格要点 + 检索索引 =====
   用于超长书：AI 先分批通读全书生成摘要与风格档案，生成时注入
   「情节脉络 + 风格要点 + 相关片段（检索）+ 近期正文」，避免一次塞满全书。 */
var BP_BATCH_CHARS = 5000;   /* 摘要批次输入上限（字符） */
var BP_BLOCK_CHARS = 400;    /* 检索分块大小（字符） */
var BP_STOP_CHARS = "的了是在我有不和就都而于以这那也还很又没对对说看要能会去来上下中里大为与及或但并如果因从等个只所被她他把给让过儿之而";
function bpIsStopGram(g){
  for(var i=0;i<g.length;i++){ if(BP_STOP_CHARS.indexOf(g.charAt(i)) < 0) return false; }
  return true;
}
/* 中文 n-gram 关键词提取（2/3-gram 词频），返回 {gram:count} 前 max 个 */
function extractKeys(text, max){
  var t = String(text || "").replace(/[^\u4e00-\u9fa5]/g, "");
  if(t.length < 2) return {};
  var freq = {};
  for(var i=0;i<t.length-1;i++){
    var g2 = t.substr(i,2);
    if(bpIsStopGram(g2)) continue;
    freq[g2] = (freq[g2] || 0) + 1;
  }
  for(var i=0;i<t.length-2;i++){
    var g3 = t.substr(i,3);
    if(bpIsStopGram(g3)) continue;
    freq[g3] = (freq[g3] || 0) + 1;
  }
  var arr = Object.keys(freq).sort(function(a,b){ return freq[b]-freq[a]; });
  if(arr.length > max) arr = arr.slice(0, max);
  var out = {};
  arr.forEach(function(k){ out[k] = freq[k]; });
  return out;
}
/* 章节文本按段落分块（≤400 字，超长再切） */
function splitBlocks(text, chId, chTitle){
  var paras = String(text||"").split(/\n+/).map(function(s){ return s.trim(); }).filter(function(s){ return s.length>0; });
  var blocks = [];
  paras.forEach(function(p){
    if(p.length <= BP_BLOCK_CHARS){
      blocks.push({ chId: chId, chTitle: chTitle, idx: blocks.length, text: p });
    }else{
      for(var i=0;i<p.length;i+=BP_BLOCK_CHARS){
        blocks.push({ chId: chId, chTitle: chTitle, idx: blocks.length, text: p.substr(i, BP_BLOCK_CHARS) });
      }
    }
  });
  return blocks;
}
/* 参考卷判定：作品相关 / 设定集 / 大纲 / 细纲 等非正文卷。
   除了 isRel 标记，卷名命中的也算，避免设定、大纲被当成正文喂给 AI。 */
function isRefVol(v){
  if(!v) return false;
  if(v.isRel) return true;
  return /作品相关|作品设定|设定集|大纲|细纲|资料|参考/.test(String(v.title || "").trim());
}
/* 全书章节列表（跳过作品相关卷） */
function bookChapterList(w){
  var out = [];
  (Array.isArray(w.vols)?w.vols:[]).forEach(function(v){
    if(isRefVol(v)) return;
    (Array.isArray(v.chapters)?v.chapters:[]).forEach(function(c){
      out.push({ id: c.id, title: c.title, content: stripTags(c.content||"") });
    });
  });
  return out;
}
/* 全书风格样本：开头/中间/结尾章节取头段 */
function styleSampleText(chs, budget){
  var n = chs.length;
  if(!n) return "";
  var picks = [0];
  if(n>1) picks.push(Math.floor(n/2), n-1);
  picks = picks.filter(function(x,i){ return picks.indexOf(x)===i; });
  var out = [], used = 0;
  picks.forEach(function(i){
    if(used >= budget) return;
    var t = chs[i].content.trim();
    var seg = t.slice(0, 1200);
    if(seg.length < t.length) seg += "\n（后文略）";
    if(used + seg.length > budget) seg = seg.slice(0, Math.max(0, budget - used));
    out.push("【" + chs[i].title + "】\n" + seg);
    used += seg.length;
  });
  return out.join("\n\n");
}
async function aiChatOnce(cfg, sys, usr, maxTokens){
  /* 输出预算：写作类请求默认 8192；推理模型先花 token 在思考上，给少了正文会被截没 */
  return window.xywx.aiChat({ kind: cfg.kind, baseUrl: cfg.baseUrl, model: cfg.model, apiKey: cfg.key, maxTokens: maxTokens || 8192, messages: [ { role: "system", content: sys }, { role: "user", content: usr } ] });
}
function aiCfgFromPanel(){
  /* 取当前该用的服务：优先「设置里保存过地址和模型」的那个，再退到面板当前服务、本地 DeepSeek Harness。
     以前只读面板下拉，助手弹窗从没同步过面板，导致设置明明填好却一直报「模型名为空」。 */
  var saved = "";
  try { saved = localStorage.getItem("aiActiveProvider") || ""; } catch(e){}
  var psel = document.getElementById("aiPanelProvider");
  var panelVal = psel && psel.value ? psel.value : "";
  var ids = [];
  function push(id){ if(id && ids.indexOf(id) < 0) ids.push(id); }
  push(saved); push(panelVal); push("local_workbuddy"); push("local_deepseek");
  AI_PROVIDERS.forEach(function(p){ push(p.id); });
  var chosen = "";
  for(var i = 0; i < ids.length; i++){
    var raw = aiConfig[ids[i]] || {};
    if(raw.baseUrl && raw.model){ chosen = ids[i]; break; }
  }
  if(!chosen) chosen = saved || panelVal || "local_deepseek";
  var cfg = getAiConfig(chosen);
  /* 面板里的模型下拉只覆盖「面板自己选中的那个服务」，避免串模型名 */
  var msel = document.getElementById("aiPanelModel");
  if(msel && msel.value && chosen === panelVal) cfg.model = msel.value;
  return cfg;
}
/* 生成全书档案：分批摘要 → 合并脉络 → 提炼风格 → 建检索索引 → 保存 */
var bpBusy = false;
async function buildBookProfile(){
  if(bpBusy){ setAiStatus("全书档案正在生成中，请稍候", true); return; }
  var w = getEdWork();
  if(!w){ setAiStatus("请先打开一本书再生成全书档案", true); return; }
  var cfg = aiCfgFromPanel();
  if(!cfg || !cfg.baseUrl){ setAiStatus("请先到「设置 → AI 写作」配置接口地址", true); return; }
  if(!cfg.model){ setAiStatus("模型名为空：请到设置里选中服务并点「测试连接」", true); return; }
  if(!window.xywx || !window.xywx.aiChat || !window.xywx.bpSave){ setAiStatus("当前环境不支持 AI 写作/档案存储", true); return; }
  bpBusy = true;
  setAiStatus("正在生成全书档案：读取全书…", false);
  try {
    var chs = bookChapterList(w);
    var total = 0;
    chs.forEach(function(c){ total += c.content.length; });
    if(!chs.length){ setAiStatus("这本书还没有正文内容", true); return; }
    /* A. 分批摘要 */
    var batches = [], cur = [], curLen = 0;
    chs.forEach(function(c){
      if(cur.length && curLen + c.content.length > BP_BATCH_CHARS){ batches.push(cur); cur = []; curLen = 0; }
      cur.push(c); curLen += c.content.length;
    });
    if(cur.length) batches.push(cur);
    var batchSummaries = [];
    for(var b=0;b<batches.length;b++){
      setAiStatus("全书档案：摘要批次 " + (b+1) + "/" + batches.length + "…", false);
      var txt = batches[b].map(function(c){ return "【" + c.title + "】\n" + c.content.slice(0, 700); }).join("\n\n");
      var rs = await aiChatOnce(cfg,
        "你是小说情节摘要员，用简洁语言概括情节进展、关键事件、人物状态与设定变化。只输出摘要，不要评论、不要引用原文长句。",
        "以下是《" + w.title + "》部分章节正文（节选）：\n\n" + txt + "\n\n请用不超过 400 字概括这几章的情节：");
      if(!rs || !rs.ok) throw new Error((rs && rs.error) || "摘要请求失败");
      batchSummaries.push(String(rs.text || "").trim());
    }
    /* B. 合并为全书情节脉络 */
    setAiStatus("全书档案：合并情节脉络…", false);
    var merged = batchSummaries.join("\n\n");
    var outline = merged;
    if(batchSummaries.length > 1){
      var ro = await aiChatOnce(cfg,
        "你是小说情节梳理员。只输出梳理结果。",
        "以下是《" + w.title + "》全书各批章节摘要：\n\n" + merged + "\n\n请按时间顺序合并为全书情节脉络（不超过 3500 字，包含主要人物状态与关键设定）：");
      outline = (ro && ro.ok && String(ro.text||"").trim()) ? String(ro.text).trim() : merged;
    }
    /* C. 风格要点 */
    setAiStatus("全书档案：提炼风格要点…", false);
    var style = "";
    var sampleText = styleSampleText(chs, 6000);
    if(sampleText){
      var rs2 = await aiChatOnce(cfg,
        "你是资深小说编辑，擅长总结作品风格。只输出风格要点，禁止引用或复述原文句子。",
        "以下是《" + w.title + "》的正文样本（开头/中段/结尾节选）：\n\n" + sampleText + "\n\n请提炼本书风格要点：1）文风与语言 2）叙事结构与节奏 3）人物塑造与关系 4）常用写法与格式习惯。不超过 800 字：");
      style = (rs2 && rs2.ok && String(rs2.text||"").trim()) ? String(rs2.text).trim() : "";
    }
    /* D. 检索索引（本地构建） */
    setAiStatus("全书档案：构建检索索引…", false);
    var blocks = [], df = {}, blockMax = 12000;
    var cut = false;
    for(var ci=0; ci<chs.length && blocks.length < blockMax; ci++){
      var bl = splitBlocks(chs[ci].content, chs[ci].id, chs[ci].title);
      for(var bi=0; bi<bl.length; bi++){
        if(blocks.length >= blockMax){ cut = true; break; }
        var x = bl[bi];
        var keys = extractKeys(x.text, 30);
        x.keys = keys;
        Object.keys(keys).forEach(function(k){ df[k] = (df[k]||0)+1; });
        blocks.push(x);
      }
    }
    /* E. 保存 */
    var profile = {
      bookId: w.id, title: w.title, updatedAt: Date.now(), totalChars: total,
      chapters: chs.map(function(c){ return { id: c.id, title: c.title }; }),
      outline: outline, style: style,
      blockTotal: blocks.length, df: df, blocks: blocks
    };
    var sv = await window.xywx.bpSave(w.id, profile);
    if(!sv || !sv.ok) throw new Error((sv && sv.error) || "档案保存失败");
    setAiStatus("全书档案已生成：情节脉络 + 风格要点 + 检索索引（" + blocks.length + " 段）" + (cut ? "，超长已截断部分索引" : ""), false);
    fillAiArchiveInfo();
    toast("全书档案已生成");
  } catch(e){
    setAiStatus("生成全书档案失败：" + e.message, true);
  } finally { bpBusy = false; }
}
/* 加载全书档案；章节有增删（id/标题变化）视为过期 */
async function loadBookProfile(w){
  if(!w || !window.xywx || !window.xywx.bpLoad) return null;
  try {
    var r = await window.xywx.bpLoad(w.id);
    if(!r || !r.ok || !r.profile || !r.profile.outline) return null;
    var p = r.profile;
    var cur = bookChapterList(w).map(function(c){ return c.id + "|" + c.title; }).join("~");
    var saved = (p.chapters || []).map(function(c){ return c.id + "|" + c.title; }).join("~");
    if(cur !== saved) return { stale: true, profile: p };
    return { ok: true, profile: p };
  } catch(e){ return null; }
}
/* 检索：用当前文本提取关键词，对全书分块打分（TF-IDF 近似），返回相关片段文本 */
async function retrieveBlocks(profile, w, queryText, topN){
  if(!profile || !profile.blocks || !profile.blocks.length || !queryText) return "";
  var qKeys = extractKeys(queryText, 80);
  var qSet = Object.keys(qKeys);
  if(!qSet.length) return "";
  var scored = profile.blocks.map(function(b){
    var s = 0;
    for(var i=0;i<qSet.length;i++){
      var k = qSet[i];
      var f = b.keys ? b.keys[k] : 0;
      if(f) s += f * Math.log((profile.blockTotal + 1) / ((profile.df[k] || 1) + 1));
    }
    return { b: b, s: s };
  }).filter(function(x){ return x.s > 0; }).sort(function(a,b2){ return b2.s - a.s; }).slice(0, topN || 6);
  if(!scored.length) return "";
  var chs = bookChapterList(w);
  var byId = {};
  chs.forEach(function(c){ byId[c.id] = c; });
  var out = [];
  scored.forEach(function(x){
    var c = byId[x.b.chId];
    if(!c) return;
    var bl = splitBlocks(c.content, c.id, c.title);
    var b = bl[x.b.idx];
    if(b) out.push("【" + (b.chTitle || x.b.chTitle) + "】\n" + b.text.slice(0, 500));
  });
  return out.join("\n\n");
}
async function fillAiArchiveInfo(){
  var el = document.getElementById("aiArchiveInfo");
  if(!el) return;
  var w = getEdWork();
  if(!w){ el.textContent = "未生成"; return; }
  el.textContent = "检测中…";
  var lp = await loadBookProfile(w);
  if(lp && lp.ok && lp.profile){
    el.textContent = "已生成（" + (lp.profile.chapters||[]).length + " " + UZ() + " · " + (lp.profile.blockTotal||0) + " 段索引 · " + new Date(lp.profile.updatedAt).toLocaleDateString("zh-CN") + "）";
  }else if(lp && lp.stale){
    el.textContent = "已过期（" + UZD() + "有增删，建议重新生成）";
  }else{
    el.textContent = "未生成（超长书建议生成：AI 通读全书摘要 + 检索细节）";
  }
}
document.getElementById("aiBuildProfile").addEventListener("click", buildBookProfile);

/* ===== AI 创作助手：设定 / 大纲 / 细纲 / 正文 生成 ===== */
var aiFlowStep = "setting";
var aiFlowGenBusy = false;
var aiFlowStop = false;
var aiFlowMode = "original";
var aiFlowChannel = "any";
function aiFlowModeRule(p){
  var m = (p && p.mode) || aiFlowMode || "original";
  if(m === "mimic") return edType === "drama"
    ? "【创作模式：高仿（剧本）】整体对标参考剧本的集数节奏、场次密度、冲突层级与文风，剧情和人物用你自己的，不照搬原句。"
    : "【创作模式：高仿】整体对标参考例文的叙事结构、节奏与文风，但题材、剧情、人物、设定必须换成你自己的世界；例文里的器物、职业、场景、称谓一律换成当前世界观里成立的对应物，不许把例文世界的物件（比如都市文的屏幕、手机、二维码）带进你的设定。禁止照搬例文原句。";
  if(m === "exact") return edType === "drama"
    ? "【创作模式：1:1 高仿（剧本）】按场次对照参考剧本：每一集的场次数量、每场功能（开场冲突 / 升级 / 反转 / 钩子）、事件先后顺序、人物行动与台词功能都要一比一还原，只替换人名、身份和具体信息；禁止复制原句，也禁止另编参考里没有的事件。"
    : "【创作模式：1:1 高仿】逐句对照参考例文：用语义相似但不雷同的话，一比一还原例文的句子结构与叙事走向，只把其中的人名、设定、剧情换成你自己的。**例文是另一个世界的故事：例文里的时代、行业、职业、器物、场景、称谓，必须整体换成当前设定世界的对应物，不能直接搬。**比如例文是都市文、人物在看屏幕刷手机，你的设定是仙侠，就要换成看传讯玉简、翻宗门名册、验玉牒，绝不能把屏幕、手机、二维码带进来。禁止复制粘贴例文原句，也禁止整句原样改写——要换词换序重新组织语言。";
  return "【创作模式：原创】以你的想法为主自由创作，例文仅作写法参考，禁止照搬例文原句。";
}
function aiFlowModeTipText(m){
  if(m === "mimic") return "整体对标例文的题材、结构、节奏与文风，剧情和设定用你自己的，不照搬原句。";
  if(m === "exact") return "逐句对照例文，用语义相似的话一比一还原结构与走向，只替换成你自己的设定和剧情；禁止复制粘贴例文原句。";
  return "按你的想法自由创作，例文仅参考写法，禁止照搬例文原句。";
}
/* 频向：男频 / 女频 / 不限 —— 选题与后续设定、正文统一按这个口径 */
function aiFlowChannelRule(m){
  m = m || aiFlowChannel || "any";
  if(m === "male") return "【频向：男频】按男频读者的口味来：以男主视角为主，重爽感与目标推进（打脸、翻盘、实力 / 权势 / 事业成长），节奏快，少铺陈细腻情绪；感情线服务主线，不做长篇拉扯。";
  if(m === "female") return "【频向：女频】按女频读者的口味来：以女主视角为主，重情绪与关系张力（被误解、隐忍、反转、被珍视），细节与心理描写要足；男主的态度要有明确的落差与转向，爽点落在情绪翻盘上。";
  return "【频向：不限】不预设男女频，按这个题材本身最合适的写法来。";
}
function setAiFlowChannel(m){
  aiFlowChannel = m || "any";
  var btns = document.querySelectorAll("#aiFlowChannelRow .ai-flow-mode-btn");
  for(var i = 0; i < btns.length; i++) btns[i].classList.toggle("active", btns[i].getAttribute("data-channel") === aiFlowChannel);
}
function setAiFlowMode(m){
  aiFlowMode = m;
  var btns = document.querySelectorAll("#aiFlowModeRow .ai-flow-mode-btn");
  for(var i = 0; i < btns.length; i++) btns[i].classList.toggle("active", btns[i].getAttribute("data-mode") === m);
  var tip = document.getElementById("aiFlowModeTip");
  if(tip) tip.textContent = aiFlowModeTipText(m);
}
function aiFlowPlan(){
  var w = getEdWork();
  if(!w) return null;
  /* 新建的书在内存里还没有 aiPlan（只在下次启动 load 时补），这里惰性补上，避免读写报错 */
  if(!w.aiPlan || typeof w.aiPlan !== "object"){
    w.aiPlan = { setting: "", outline: "", detail: "", examples: [], charsPerChapter: 2000, shortChars: 1000, shortTotal: 8000, detailN: 20, episodes: 60, targetWords: 8000, totalWords: 100, totalCh: 500, topic: { idea: "", count: 5, options: [], selected: "" } };
  }
  if(!Array.isArray(w.aiPlan.examples)) w.aiPlan.examples = [];
  if(w.aiPlan.channel === undefined) w.aiPlan.channel = "any";
  if(w.aiPlan.charsPerChapter === undefined) w.aiPlan.charsPerChapter = 2000;
  if(w.aiPlan.shortChars === undefined) w.aiPlan.shortChars = 1000;
  if(w.aiPlan.shortTotal === undefined) w.aiPlan.shortTotal = 8000;
  if(w.aiPlan.targetWords === undefined) w.aiPlan.targetWords = w.aiPlan.shortTotal || 8000;
  if(w.aiPlan.detailN === undefined) w.aiPlan.detailN = 20;
  if(w.aiPlan.episodes === undefined) w.aiPlan.episodes = 60;
  if(w.aiPlan.totalWords === undefined) w.aiPlan.totalWords = 100;
  if(w.aiPlan.totalCh === undefined) w.aiPlan.totalCh = 500;
  if(!w.aiPlan.topic || typeof w.aiPlan.topic !== "object") w.aiPlan.topic = { idea: "", count: 5, options: [], selected: "" };
  if(w.aiPlan.tpl === undefined) w.aiPlan.tpl = "";
  aiFlowTopicNormalize(w.aiPlan);
  return w.aiPlan;
}
/* ===== 生成中不挡操作（v0.6.32）=====
   以前生成时创作面板是整屏遮罩，鼠标点不到标签条，切不了书。
   现在生成一开始就把面板收成右下角小卡片（进度照滚、能停止、能展开），
   面板本体让开，标签条和编辑器都能点；生成完如果还在这本书，面板自动弹回来。 */
var aiBusyBookId = "", aiBusyBookTitle = "", aiBusyCardTimer = null, aiBusyCardWatch = null, aiBusyCardShown = false, aiBusyReopen = true, aiBusyDoneTimer = null;
function aiBusyCardEl(){
  var el = document.getElementById("aiBusyCard");
  if(el) return el;
  el = document.createElement("div");
  el.id = "aiBusyCard";
  el.className = "ai-busy-card";
  el.style.display = "none";
  el.innerHTML = '<div class="abc-head"><span class="abc-dot"></span><span id="aiBusyTitle">生成中</span></div>' +
    '<div class="abc-msg" id="aiBusyMsg">正在准备…</div>' +
    '<div class="abc-queue" id="aiBusyQueue" style="display:none"></div>' +
    '<div class="abc-row"><button class="primary" id="aiBusyExpand">看进度</button><button id="aiBusyStop">停止</button></div>';
  document.body.appendChild(el);
  el.querySelector("#aiBusyExpand").addEventListener("click", function(){
    var m = document.getElementById("aiFlowMask");
    if(m) m.classList.add("show");
  });
  el.querySelector("#aiBusyStop").addEventListener("click", function(){
    aiFlowStop = true;
    var cleared = aiGenQueue.length;
    aiGenQueue = [];
    var msg = document.getElementById("aiBusyMsg");
    if(msg) msg.textContent = "已请求停止：当前这一段写完后停下，已写的内容会保留。" + (cleared ? "排队任务已一并取消。" : "");
  });
  return el;
}
function aiBusyCardStart(reopen){
  aiBusyReopen = (reopen !== false);
  var w = getEdWork();
  aiBusyBookId = (w && w.id) || "";
  aiBusyBookTitle = (w && w.title) || "";
  var el = aiBusyCardEl();
  var tt = document.getElementById("aiBusyTitle");
  if(tt) tt.textContent = "《" + aiBusyBookTitle + "》生成中";
  var m = document.getElementById("aiFlowMask");
  if(m) m.classList.remove("show");
  el.style.display = "block";
  aiBusyCardShown = true;
  if(aiBusyCardTimer) clearInterval(aiBusyCardTimer);
  aiBusyCardTimer = setInterval(function(){
    if(!aiBusyCardShown) return;
    var bi = document.getElementById("aiFlowBodyInfo");
    var st = document.getElementById("aiFlowStatus");
    var t = "";
    if(bi && bi.textContent && /字|完成|停止|中断/.test(bi.textContent)) t = bi.textContent;
    if(!t && st) t = st.textContent || "";
    var msg = document.getElementById("aiBusyMsg");
    if(msg && t) msg.textContent = t;
    aiGenQueueRender();
    var stopBtn = document.getElementById("aiBusyStop");
    var sb = document.getElementById("aiFlowStopBody");
    var bodyBusy = !!(sb && sb.style.display !== "none");
    if(stopBtn) stopBtn.style.display = (bodyBusy && !aiFlowStop) ? "" : "none";
  }, 600);
  /* 生成结束（不管是成功、失败还是被停）都由这里收尾，不用逐处改返回值 */
  if(aiBusyCardWatch) clearInterval(aiBusyCardWatch);
  aiBusyCardWatch = setInterval(function(){
    if(aiFlowGenBusy) return;
    clearInterval(aiBusyCardWatch);
    aiBusyCardWatch = null;
    try{ aiBusyCardEnd(); }catch(e0){}
  }, 400);
}
/* ===== 多书排队（v0.6.33）=====
   一本书在生成时，去另一本书点生成不会再把请求丢掉，而是排进队列；
   前一本生成结束（成功/失败/停止）后，自动切到那本书、把它的设定大纲细纲读进面板，再开始生成。 */
var aiGenQueue = [];          /* [{type,id,title,step}] */
var aiGenQueueRunning = false;
var AI_GEN_LABEL = { setting: "设定", outline: "大纲", detail: "细纲", body: "正文" };

/* 同步占位：按钮在第一个 await 之前就锁定，避免连点/连切时两次生成同时开跑。
   真生成开始后由 aiFlowGenBusy 接管；若校验失败没真正开跑，6 秒后自动释放。 */
var aiGenHold = false, aiGenHoldTimer = null;
function aiGenHoldStart(){
  aiGenHold = true;
  if(aiGenHoldTimer) clearTimeout(aiGenHoldTimer);
  aiGenHoldTimer = setTimeout(function(){
    aiGenHoldTimer = null;
    if(!aiFlowGenBusy) aiGenHold = false;
  }, 6000);
}
function aiGenHoldClear(){
  aiGenHold = false;
  if(aiGenHoldTimer){ clearTimeout(aiGenHoldTimer); aiGenHoldTimer = null; }
}
function aiGenVeryBusy(){ return !!(aiFlowGenBusy || aiGenHold || aiGenQueueRunning); }
function aiGenBookOf(type, id){
  var arr = (works && works[type]) || [];
  for(var i = 0; i < arr.length; i++){ if(arr[i].id === id) return { idx: i, w: arr[i] }; }
  return null;
}
/* 同一本书同一步骤只排一次 */
function aiGenQueueAdd(step){
  var w = getEdWork();
  if(!w) return false;
  var dup = false;
  aiGenQueue.forEach(function(q){ if(q.type === edType && q.id === w.id && q.step === step) dup = true; });
  if(dup) return false;
  aiGenQueue.push({ type: edType, id: w.id, title: w.title, step: step });
  aiGenQueueRender();
  return true;
}
function aiGenQueueRender(){
  var qEl = document.getElementById("aiBusyQueue");
  if(!qEl) return;
  if(!aiGenQueue.length){ qEl.style.display = "none"; qEl.textContent = ""; return; }
  var names = aiGenQueue.slice(0, 3).map(function(q){ return "《" + q.title + "》" + (AI_GEN_LABEL[q.step] || ""); }).join("、");
  qEl.textContent = "排队 " + aiGenQueue.length + " 个：" + names + (aiGenQueue.length > 3 ? "…" : "");
  qEl.style.display = "block";
}
function aiGenRunNext(){
  /* aiGenHold 为真说明刚有一次点击还没落定，等它落定再接下一单，避免自己把自己又排回队列 */
  if(aiFlowGenBusy || aiGenQueueRunning || aiGenHold || !aiGenQueue.length) return;
  var job = aiGenQueue[0];
  var loc = aiGenBookOf(job.type, job.id);
  if(!loc){
    aiGenQueue.shift();
    aiGenQueueRender();
    toast("《" + (job.title || "") + "》已经不存在，跳过排队任务");
    return;
  }
  aiGenQueue.shift();
  aiGenQueueRender();
  aiGenQueueRunning = true;
  try{
    if(!(edType === job.type && edIndex === loc.idx)){
      try{ saveCurrentChapter(); }catch(e0){}
      openEditor(job.type, loc.idx);
    }
    /* 关键：把这本书自己的设定/大纲/细纲/选题读回面板，避免拿上一本书的内容去生成 */
    try{ loadAiFlowPlan(); }catch(e1){}
    try{ aiFlowPullRelated(); }catch(e2){}
  }catch(e3){
    aiGenQueueRunning = false;
    toast("排队任务启动失败：" + e3.message);
    return;
  }
  aiGenQueueRunning = false;
  var idMap = { setting: "aiFlowGenSetting", outline: "aiFlowGenOutline", detail: "aiFlowGenDetail", body: "aiFlowGenBody" };
  var btn = document.getElementById(idMap[job.step] || "aiFlowGenBody");
  toast("排队任务开始：生成《" + job.title + "》的" + (AI_GEN_LABEL[job.step] || ""));
  if(btn) setTimeout(function(){ try{ btn.click(); }catch(e4){} }, 200);
}
/* 兜底看门狗：只要空闲且有排队就接上（防止某条结束路径没触发） */
setInterval(function(){
  try{ if(!aiFlowGenBusy && !aiGenQueueRunning && aiGenQueue.length) aiGenRunNext(); }catch(e){}
}, 1500);

function aiBusyCardEnd(){
  try{ aiGenHoldClear(); }catch(eH){}
  if(aiBusyCardTimer){ clearInterval(aiBusyCardTimer); aiBusyCardTimer = null; }
  aiBusyCardShown = false;
  var el = document.getElementById("aiBusyCard");
  if(el) el.style.display = "none";
  var w = getEdWork();
  var still = !!(aiBusyBookId && w && w.id === aiBusyBookId);
  var m = document.getElementById("aiFlowMask");
  if(still && aiBusyReopen){
    if(m) m.classList.add("show");
    aiBusyBookId = "";
    aiBusyBookTitle = "";
    return;
  }
  if(still){
    /* 正文生成：不抢界面，把卡片留在右下角报完成，10 秒后自己收起 */
    var el2 = aiBusyCardEl();
    var tt2 = document.getElementById("aiBusyTitle");
    if(tt2) tt2.textContent = "《" + aiBusyBookTitle + "》生成完了";
    var msg2 = document.getElementById("aiBusyMsg");
    var bi2 = document.getElementById("aiFlowBodyInfo");
    if(msg2 && bi2 && bi2.textContent) msg2.textContent = bi2.textContent;
    var sb2 = document.getElementById("aiBusyStop");
    if(sb2) sb2.style.display = "none";
    el2.style.display = "block";
    aiBusyCardShown = true;
    if(aiBusyDoneTimer) clearTimeout(aiBusyDoneTimer);
    aiBusyDoneTimer = setTimeout(function(){ el2.style.display = "none"; aiBusyCardShown = false; }, 10000);
    aiBusyBookId = "";
    aiBusyBookTitle = "";
    return;
  }
  if(aiBusyBookId){
    if(m) m.classList.remove("show");
    toast("《" + aiBusyBookTitle + "》生成完了，点标签切回那本书就能看到");
  }
  aiBusyBookId = "";
  aiBusyBookTitle = "";
}
function aiFlowStatus(t, isErr){
  var el = document.getElementById("aiFlowStatus");
  if(!el) return;
  el.textContent = t || "";
  el.className = "ai-flow-status" + (isErr ? " err" : "");
}
function openAiFlow(){
  refreshAiFlowPersonalStyle();
  var w = getEdWork();
  if(!w){ toast("请先打开一本书"); return; }
  document.getElementById("aiFlowType").textContent = " · " + w.title + "（" + (edType === "novel" ? "长篇小说" : edType === "drama" ? "短剧剧本" : "短篇小说") + "）";
  aiFlowStep = "topic";
  loadAiFlowPlan();
  document.getElementById("aiFlowMask").classList.add("show");
  if(!TPL_LOADED) renderTemplates(); else tplRefreshSelectors();
  /* 打开时同步一次服务选择器，并在状态栏把当前用的服务和模型写出来 */
  if(!aiConfigLoaded) loadAiConfig();
  fillAiPanelProvider();
  fillAiPanelModel();
  var cfg0 = aiCfgFromPanel();
  if(cfg0 && cfg0.baseUrl && cfg0.model) aiFlowStatus("当前服务：" + (cfg0.name || "AI") + " · " + cfg0.model);
  else aiFlowStatus("还没配置 AI 服务：到「设置 → AI 写作」选中服务、点「测试连接」写入模型后再回来");
  /* 打开后把光标送进创作想法框，点开就能直接打字 */
  var __focusIdeaOnce = function(force){
    if(!document.getElementById("aiFlowMask").classList.contains("show")) return;
    if(aiFlowStep !== "topic") return;
    var t = document.getElementById("aiFlowIdeaText");
    if(!t) return;
    var cur = document.activeElement;
    if(!force && cur && cur.tagName === "TEXTAREA") return;
    if(cur && cur.tagName === "TEXTAREA" && cur.offsetParent !== null) return;
    if(!force && cur && cur.id && cur.id !== "aiFlowIdeaText" && cur.offsetParent !== null) return;
    try{ t.focus(); t.setSelectionRange(t.value.length, t.value.length); }catch(e){}
  };
  setTimeout(function(){ __focusIdeaOnce(true); }, 320);
  setTimeout(function(){ __focusIdeaOnce(false); }, 900);
}
function closeAiFlow(){
  saveAiFlowPlan();
  document.getElementById("aiFlowMask").classList.remove("show");
}
function saveAiFlowPlan(){
  var p = aiFlowPlan();
  if(!p) return;
  if(!p.topic || typeof p.topic !== "object") p.topic = { idea: "", count: 5, options: [], selected: "" };
  p.mode = aiFlowMode;
  var __ideaNow = document.getElementById("aiFlowIdeaText").value;
  if(__ideaNow !== p.topic.idea) p.topic.ideaAt = Date.now();
  p.topic.idea = __ideaNow;
  var cnt = parseInt(document.getElementById("aiFlowTopicCount").value, 10);
  if(!isNaN(cnt) && cnt >= 1 && cnt <= 10) p.topic.count = cnt;
  p.setting = document.getElementById("aiFlowSettingText").value;
  p.outline = document.getElementById("aiFlowOutlineText").value;
  p.detail = document.getElementById("aiFlowDetailText").value;
  var elSrcSave = document.getElementById("aiFlowDetailSource");
  if(elSrcSave && elSrcSave.value) p.detailSource = elSrcSave.value;
  var elDF = document.getElementById("aiFlowDetailFrom");
  var elDT = document.getElementById("aiFlowDetailTo");
  if(elDF && elDT){
    var df = parseInt(elDF.value, 10), dt = parseInt(elDT.value, 10);
    if(!isNaN(df) && df > 0) p.detailFrom = df;
    if(!isNaN(dt) && dt > 0) p.detailTo = dt;
    if(!isNaN(df) && !isNaN(dt) && dt >= df) p.detailN = dt - df + 1;
  }
  var epEl = document.getElementById("aiFlowEpisodes");
  if(epEl){
    var eps = parseInt(epEl.value, 10);
    if(!isNaN(eps) && eps >= 1 && eps <= 999) p.episodes = eps;
  }
  var cEl = document.getElementById("aiFlowChars");
  var c = cEl ? parseInt(cEl.value, 10) : NaN;
  if(!isNaN(c) && c > 0 && edType !== "short") p.charsPerChapter = c;
  var scEl = document.getElementById("aiFlowShortChars");
  var sc = scEl ? parseInt(scEl.value, 10) : NaN;
  if(!isNaN(sc) && sc >= 200) p.shortChars = sc;
  var t = parseInt(document.getElementById("aiFlowTotal").value, 10);
  if(!isNaN(t) && t > 0) p.shortTotal = t;
  var twEl = document.getElementById("aiFlowTargetWords");
  if(twEl){
    var tw = parseInt(twEl.value, 10);
    if(!isNaN(tw) && tw > 0){ p.targetWords = tw; p.shortTotal = tw; }
  }
  if(!p.targetWords) p.targetWords = p.shortTotal || 8000;
  var twNEl = document.getElementById("aiFlowTotalWords");
  if(twNEl){ var twN = parseFloat(twNEl.value); if(!isNaN(twN) && twN > 0) p.totalWords = twN; }
  var tcEl = document.getElementById("aiFlowTotalCh");
  if(tcEl){ var tc = parseInt(tcEl.value, 10); if(!isNaN(tc) && tc > 0) p.totalCh = tc; }
  p.channel = aiFlowChannel || "any";
  persist();
}
function loadAiFlowPlan(){
  var p = aiFlowPlan();
  setAiFlowMode(p && p.mode ? p.mode : "original");
  setAiFlowChannel(p && p.channel ? p.channel : "any");
  document.getElementById("aiFlowIdeaText").value = p && p.topic ? (p.topic.idea || "") : "";
  document.getElementById("aiFlowTopicCount").value = p && p.topic ? (p.topic.count || 5) : 5;
  document.getElementById("aiFlowSettingText").value = p ? (p.setting || "") : "";
  document.getElementById("aiFlowOutlineText").value = p ? (p.outline || "") : "";
  document.getElementById("aiFlowDetailText").value = p ? (p.detail || "") : "";
  var epRow = document.getElementById("aiFlowEpisodesRow");
  if(epRow) epRow.style.display = edType === "drama" ? "flex" : "none";
  var epEl = document.getElementById("aiFlowEpisodes");
  if(epEl && edType === "drama") epEl.value = (p && p.episodes) ? p.episodes : 60;
  var dfEl = document.getElementById("aiFlowDetailFrom");
  var dtEl = document.getElementById("aiFlowDetailTo");
  if(dfEl && dtEl && p && p.detailFrom && p.detailTo){ dfEl.value = p.detailFrom; dtEl.value = p.detailTo; }
  var isShort = edType === "short";
  document.getElementById("aiFlowCharsRow").style.display = isShort ? "none" : "flex";
  var dRangeRow = document.getElementById("aiFlowDetailRangeRow");
  if(dRangeRow) dRangeRow.style.display = isShort ? "none" : "flex";
  document.getElementById("aiFlowTotalRow").style.display = isShort ? "flex" : "none";
  var twRow = document.getElementById("aiFlowTargetRow");
  if(twRow) twRow.style.display = isShort ? "flex" : "none";
  var twElLoad = document.getElementById("aiFlowTargetWords");
  if(twElLoad) twElLoad.value = p ? (p.targetWords || p.shortTotal || 8000) : 8000;
  var scRow = document.getElementById("aiFlowShortCharsRow");
  if(scRow) scRow.style.display = isShort ? "flex" : "none";
  var scElLoad = document.getElementById("aiFlowShortChars");
  if(scElLoad) scElLoad.value = (p && p.shortChars) ? p.shortChars : 1000;
  var nwRow = document.getElementById("aiFlowTotalWordsRow");
  if(nwRow) nwRow.style.display = edType === "novel" ? "flex" : "none";
  var nwElLoad = document.getElementById("aiFlowTotalWords");
  if(nwElLoad) nwElLoad.value = p && p.totalWords ? p.totalWords : 100;
  var tcRow = document.getElementById("aiFlowTotalChRow");
  if(tcRow) tcRow.style.display = edType === "novel" ? "flex" : "none";
  var tcElLoad = document.getElementById("aiFlowTotalCh");
  if(tcElLoad) tcElLoad.value = p && p.totalCh ? p.totalCh : 500;
  var brRow = document.getElementById("aiFlowBodyRangeRow");
  if(brRow) brRow.style.display = isShort ? "none" : "flex";
  document.getElementById("aiFlowChars").value = p ? (p.charsPerChapter || 2000) : 2000;
  document.getElementById("aiFlowTotal").value = p ? (p.shortTotal || 8000) : 8000;
  document.getElementById("aiFlowBodyTip").textContent = isShort
    ? "正文按正文字数一次生成（短篇只看正文多少字，不含作品相关里的设定、大纲、细纲和导语；每章字数在「设定」页按需改）；不满意可修改细纲或正文字数后重新生成。每次生成都会重读作品相关里最新的设定、大纲、细纲与已写正文。"
    : "正文按细纲逐章生成：章号取自细纲章节名括号里的区间（如「10w（21-50）」就从第 21 章开始），每章默认 2000 字，可随时修改。每次生成前都会重读作品相关里最新的设定、大纲、细纲与已写正文（含你刚手改的章节）。";
  aiFlowPullRelated();
  fillAiFlowDetailSources(true);
  renderAiFlowExamples();
  renderAiFlowTopics();
  setAiFlowStep(aiFlowStep);
}
function setAiFlowStep(step){
  aiFlowStep = step;
  var tabs = document.querySelectorAll(".ai-flow-tab");
  for(var i = 0; i < tabs.length; i++) tabs[i].classList.toggle("active", tabs[i].getAttribute("data-step") === step);
  document.getElementById("aiFlowStepTopic").style.display = step === "topic" ? "" : "none";
  document.getElementById("aiFlowStepSetting").style.display = step === "setting" ? "" : "none";
  document.getElementById("aiFlowStepOutline").style.display = step === "outline" ? "" : "none";
  document.getElementById("aiFlowStepDetail").style.display = step === "detail" ? "" : "none";
  document.getElementById("aiFlowStepBody").style.display = step === "body" ? "" : "none";
  if(step === "detail") aiFlowUpdateDetailRange();
  if(step === "body"){
    fillAiFlowDetailSources(true);
    aiFlowUpdateBodyRange(false);
  }
}
function renderAiFlowExamples(){
  var p = aiFlowPlan();
  var list = document.getElementById("aiFlowExList");
  list.innerHTML = "";
  if(!p || !p.examples || !p.examples.length){ list.innerHTML = '<span style="color:var(--ink-3)">暂无例文</span>'; return; }
  p.examples.forEach(function(ex, i){
    var it = document.createElement("span");
    it.className = "ai-flow-ex-item";
    it.innerHTML = esc(ex.name) + '（' + (ex.text ? ex.text.length : 0) + '字）<span class="ai-flow-ex-del" data-i="' + i + '">×</span>';
    list.appendChild(it);
  });
  list.querySelectorAll(".ai-flow-ex-del").forEach(function(d){
    d.addEventListener("click", function(){
      var i = parseInt(this.getAttribute("data-i"), 10);
      var pl = aiFlowPlan();
      if(!pl) return;
      pl.examples.splice(i, 1);
      persist();
      renderAiFlowExamples();
    });
  });
}
document.getElementById("aiFlowBtn").addEventListener("click", openAiFlow);
document.getElementById("aiFlowClose").addEventListener("click", closeAiFlow);
document.getElementById("aiFlowGrab").addEventListener("click", function(){
  var g = aiFlowPullRelated();
  if(!g || !g.vol){
    toast("没找到「作品相关」卷：先在书里建一个作品相关卷，再写「设定」「大纲」「细纲」" + UZD());
    return;
  }
  if(!g.setting && !g.outline && !g.detail && !g.newSetting && !g.newOutline && !g.newDetail){
    toast("作品相关里还没有「设定 / 大纲 / 细纲」" + UZD() + "，先在里面写一" + UZ() + "再抓取");
    return;
  }
  toast("已抓取 " + g.summary);
  aiFlowStatus("已抓取 " + g.summary);
});
/* 输入框失焦即自动保存，避免内容未点保存丢失 */
["aiFlowIdeaText", "aiFlowSettingText", "aiFlowOutlineText", "aiFlowDetailText"].forEach(function(id){
  var el = document.getElementById(id);
  if(el){
    el.addEventListener("change", function(){ saveAiFlowPlan(); });
    /* 兜底：万一点击没进焦点（窗口失焦等），自己把焦点和光标放进去 */
    el.addEventListener("mousedown", function(){
      setTimeout(function(){ if(document.activeElement !== el){ try{ el.focus(); }catch(e){} } }, 0);
    });
    el.addEventListener("click", function(){
      if(document.activeElement !== el){ try{ el.focus(); }catch(e){} }
    });
  }
});
document.getElementById("aiFlowTopicCount").addEventListener("change", function(){ saveAiFlowPlan(); });
["aiFlowDetailFrom", "aiFlowDetailTo"].forEach(function(id){
  var el = document.getElementById(id);
  if(!el) return;
  el.addEventListener("change", function(){
    var f = document.getElementById("aiFlowDetailFrom");
    var t = document.getElementById("aiFlowDetailTo");
    if(!f || !t) return;
    var fv = parseInt(f.value, 10), tv = parseInt(t.value, 10);
    if(isNaN(fv) || fv < 1) fv = 1;
    if(isNaN(tv) || tv < 1) tv = fv;
    if(tv < fv) tv = fv;
    if(tv - fv + 1 > 300) tv = fv + 299;
    f.value = fv;
    t.value = tv;
    saveAiFlowPlan();
    aiFlowUpdateDetailRange();
  });
});
var elSrc = document.getElementById("aiFlowDetailSource");
if(elSrc){
  elSrc.addEventListener("change", function(){
    var p0 = aiFlowPlan();
    if(p0){ p0.detailSource = elSrc.value; persist(); }
    aiFlowUpdateBodyRange(true);
  });
}
document.getElementById("aiFlowChars").addEventListener("change", function(){ saveAiFlowPlan(); });
var aiFlowShortCharsEl = document.getElementById("aiFlowShortChars");
if(aiFlowShortCharsEl) aiFlowShortCharsEl.addEventListener("change", function(){ saveAiFlowPlan(); });
document.getElementById("aiFlowTotal").addEventListener("change", function(){
  var twEl = document.getElementById("aiFlowTargetWords");
  if(twEl) twEl.value = this.value;
  saveAiFlowPlan();
});
document.getElementById("aiFlowTargetWords").addEventListener("input", function(){
  var v = parseInt(this.value, 10);
  var totalEl = document.getElementById("aiFlowTotal");
  if(!isNaN(v) && v > 0 && totalEl) totalEl.value = v;
  saveAiFlowPlan();
});
var aiFlowTotalWordsEl = document.getElementById("aiFlowTotalWords");
if(aiFlowTotalWordsEl) aiFlowTotalWordsEl.addEventListener("change", function(){ saveAiFlowPlan(); });
var aiFlowTotalChEl = document.getElementById("aiFlowTotalCh");
if(aiFlowTotalChEl) aiFlowTotalChEl.addEventListener("change", function(){ saveAiFlowPlan(); });
document.querySelectorAll(".ai-flow-tab").forEach(function(t){
  t.addEventListener("click", function(){ saveAiFlowPlan(); setAiFlowStep(this.getAttribute("data-step")); });
});
document.getElementById("aiFlowAddEx").addEventListener("click", function(){ document.getElementById("aiFlowExInput").click(); });
document.getElementById("aiFlowExInput").addEventListener("change", function(){
  var files = this.files;
  if(!files || !files.length){ this.value = ""; return; }
  var pl = aiFlowPlan();
  if(!pl){ this.value = ""; return; }
  var pending = 0, done = 0;
  var finish = function(){
    done++;
    if(done === pending){
      persist();
      renderAiFlowExamples();
      aiFlowStatus("已上传 " + done + " 份例文（支持 txt / doc / docx）");
    }
  };
  for(var i = 0; i < files.length; i++){
    (function(file){
      pending++;
      var ext = (file.name || "").split(".").pop().toLowerCase();
      if(ext === "doc" || ext === "docx"){
        /* doc / docx：经主进程解析文本 */
        var p = "";
        try { if(window.xywx && window.xywx.getFilePath) p = window.xywx.getFilePath(file) || ""; } catch(e){ p = ""; }
        if(!p){
          aiFlowStatus("无法读取「" + file.name + "」的本地路径，请改用 .txt 例文", true);
          finish();
          return;
        }
        (window.xywx.readDocText ? window.xywx.readDocText(p) : Promise.resolve({ ok: false })).then(function(res){
          var txt = res && res.ok ? String(res.text || "") : "";
          if(!txt){ aiFlowStatus("「" + file.name + "」解析失败：" + (res && res.error || "无内容") + "（旧版 .doc 复杂排版可能提取不全，建议另存为 .docx 或 .txt）", true); }
          else { pl.examples.push({ name: file.name, text: String(txt || "") }); }
          finish();
        }).catch(function(){ finish(); });
      }else{
        var rd = new FileReader();
        rd.onload = function(){
          var txt = String(rd.result || "");
          pl.examples.push({ name: file.name, text: txt });
          finish();
        };
        rd.readAsText(file, "utf-8");
      }
    })(files[i]);
  }
  this.value = "";
});
/* 组装例文参考（节选，总量控制） */
/* 选题方向：解析 / 渲染 / 选用 / 生成 / 跳过 */
function parseTopicOptions(text){
  var out = [];
  String(text || "").split(/\n+/).forEach(function(l){
    l = l.trim();
    if(!l) return;
    var m = l.match(/^\s*(?:\d+\s*[.、．)\]]|[-•*])\s*(.+)$/);
    var body = m ? m[1] : l;
    var idx = body.indexOf("：");
    if(idx < 0) idx = body.indexOf(":");
    var title, desc = "";
    if(idx > 0 && idx <= 30){ title = body.slice(0, idx).trim(); desc = body.slice(idx + 1).trim(); }
    else title = body;
    if(!title) return;
    out.push({ title: title, desc: desc });
  });
  return out.slice(0, 10);
}
/* v0.6.43：选题多批次留存，列表下方带 ‹ 1/2 › 回退翻页 */
function aiFlowTopicNormalize(p){
  if(!p || !p.topic) return;
  var t = p.topic;
  if(!Array.isArray(t.batches)) t.batches = [];
  if(!Array.isArray(t.options)) t.options = [];
  if(!t.batches.length && t.options.length) t.batches = [t.options];
  if(typeof t.batchIdx !== "number" || isNaN(t.batchIdx) || t.batchIdx < 0) t.batchIdx = 0;
  if(t.batchIdx >= t.batches.length) t.batchIdx = t.batches.length - 1;
  if(t.batches.length && !t.options.length) t.options = t.batches[t.batchIdx] || [];
}
function aiFlowTopicSyncInputs(){
  var p = aiFlowPlan();
  if(!p) return;
  var items = document.querySelectorAll(".ai-flow-topic-item");
  items.forEach(function(card, i){
    if(!p.topic.options[i]) return;
    var ins = card.querySelectorAll("input");
    if(ins[0]) p.topic.options[i].title = ins[0].value.trim();
    if(ins[1]) p.topic.options[i].desc = ins[1].value.trim();
  });
}
function aiFlowTopicGo(idx){
  var p = aiFlowPlan();
  if(!p || !p.topic) return;
  aiFlowTopicSyncInputs();
  var n = p.topic.batches.length;
  if(!n) return;
  if(idx < 0) idx = 0;
  if(idx > n - 1) idx = n - 1;
  p.topic.batchIdx = idx;
  p.topic.options = p.topic.batches[idx] || [];
  persist();
  renderAiFlowTopics();
}
function renderAiFlowTopics(){
  var p = aiFlowPlan();
  var list = document.getElementById("aiFlowTopicList");
  list.innerHTML = "";
  aiFlowTopicNormalize(p);
  var pg = document.getElementById("aiFlowTopicPager");
  if(!p || !p.topic || !p.topic.options || !p.topic.options.length){
    if(pg) pg.style.display = "none";
    return;
  }
  p.topic.options.forEach(function(o, i){
    var card = document.createElement("div");
    card.className = "ai-flow-topic-item";
    var no = document.createElement("span");
    no.className = "ai-flow-topic-no";
    no.textContent = (i + 1) + ".";
    var t = document.createElement("input");
    t.className = "ai-flow-topic-in";
    t.value = o.title || "";
    var d = document.createElement("input");
    d.className = "ai-flow-topic-in ai-flow-topic-desc";
    d.value = o.desc || "";
    var pick = document.createElement("button");
    pick.className = "btn-solid ai-flow-topic-pick";
    pick.textContent = "选用";
    pick.addEventListener("click", function(){ aiFlowPickTopic(i); });
    t.addEventListener("change", function(){ if(p.topic.options[i]){ p.topic.options[i].title = t.value.trim(); } persist(); });
    d.addEventListener("change", function(){ if(p.topic.options[i]){ p.topic.options[i].desc = d.value.trim(); } persist(); });
    card.appendChild(no);
    card.appendChild(t);
    card.appendChild(d);
    card.appendChild(pick);
    list.appendChild(card);
  });
  if(pg){
    var n = p.topic.batches.length;
    pg.style.display = n > 1 ? "flex" : "none";
    var prev = document.getElementById("aiFlowTopicPrev");
    var next = document.getElementById("aiFlowTopicNext");
    var cnt = document.getElementById("aiFlowTopicPage");
    if(cnt) cnt.textContent = (p.topic.batchIdx + 1) + "/" + n;
    if(prev) prev.disabled = p.topic.batchIdx <= 0;
    if(next) next.disabled = p.topic.batchIdx >= n - 1;
  }
}
(function(){
  var pv = document.getElementById("aiFlowTopicPrev");
  var nx = document.getElementById("aiFlowTopicNext");
  if(pv) pv.addEventListener("click", function(){ var p = aiFlowPlan(); if(p) aiFlowTopicGo(p.topic.batchIdx - 1); });
  if(nx) nx.addEventListener("click", function(){ var p = aiFlowPlan(); if(p) aiFlowTopicGo(p.topic.batchIdx + 1); });
})();
function aiFlowPickTopic(i){
  var p = aiFlowPlan();
  if(!p) return;
  var items = document.querySelectorAll(".ai-flow-topic-item");
  if(!items[i]) return;
  var ins = items[i].querySelectorAll("input");
  var t = (ins[0] && ins[0].value || "").trim();
  var d = (ins[1] && ins[1].value || "").trim();
  if(!t){ aiFlowStatus("方向标题不能为空", true); return; }
  p.topic.options[i] = { title: t, desc: d };
  p.topic.selected = t + (d ? "：" + d : "");
  p.topic.selectedAt = Date.now();
  /* 选了新方向就把选题卡片上的旧方向标记去掉，避免看起来像还选着别的 */
  document.querySelectorAll(".ai-flow-topic-item").forEach(function(it){ it.classList.remove("picked"); });
  items[i].classList.add("picked");
  persist();
  aiFlowStatus("已选用选题方向：「" + t + "」— 接下来生成设定（可修改后继续）");
  setAiFlowStep("setting");
}
document.getElementById("aiFlowSkipTopic").addEventListener("click", function(){
  saveAiFlowPlan();
  aiFlowStatus("已跳过选题，直接进入设定");
  setAiFlowStep("setting");
});
document.querySelectorAll("#aiFlowChannelRow .ai-flow-mode-btn").forEach(function(b){
  b.addEventListener("click", function(){
    setAiFlowChannel(b.getAttribute("data-channel"));
    var p = aiFlowPlan();
    if(p){ p.channel = aiFlowChannel; persist(); }
  });
});
document.querySelectorAll("#aiFlowModeRow .ai-flow-mode-btn").forEach(function(b){
  b.addEventListener("click", function(){
    var m = this.getAttribute("data-mode");
    setAiFlowMode(m);
    var p = aiFlowPlan();
    if(p){ p.mode = m; persist(); }
    aiFlowStatus("创作模式已切换为" + (m === "original" ? "原创" : m === "mimic" ? "高仿" : "1:1 高仿") + (m !== "original" ? "（请先上传参考例文）" : ""));
  });
});
document.getElementById("aiFlowGenTopics").addEventListener("click", async function(){
  var p = aiFlowPlan();
  if(!p) return;
  var idea = document.getElementById("aiFlowIdeaText").value;
  if(!idea || !idea.trim()){ aiFlowStatus("请先输入创作想法，再生成选题方向", true); return; }
  var cnt = parseInt(document.getElementById("aiFlowTopicCount").value, 10);
  if(isNaN(cnt) || cnt < 1 || cnt > 10){ aiFlowStatus("生成数量请填 1-10", true); return; }
  p.topic.idea = idea;
  p.topic.count = cnt;
  persist();
  var w = getEdWork();
  var ex = aiFlowExamplesText();
  var kind = edType === "novel" ? "长篇小说" : edType === "drama" ? "短剧剧本" : "短篇小说";
  var res = await aiFlowGenerate("AI 生成选题方向",
    "你是资深" + kind + "策划/编辑，擅长从创作想法中提炼有市场潜力、有差异化看点的选题方向。只输出方向列表，不要多余说明，禁止照搬例文语句。",
    (ex ? ex + "\n\n" : "") + aiFlowModeRule(p) + "\n" + aiFlowChannelRule(p && p.channel) + "\n\n请围绕以下创作想法，为《" + w.title + "》给出 " + cnt + " 个选题方向，每个方向一句话点明核心看点与差异化卖点，方向之间要拉开差异。**必须按以下格式输出，每行一个**：\n1. 方向标题：方向描述\n直接输出：\n" + idea);
  if(!res) return;
  var fresh = parseTopicOptions(res);
  if(!fresh.length){ aiFlowStatus("未能解析出选题方向，请重新生成", true); return; }
  aiFlowTopicNormalize(p);
  p.topic.batches.push(fresh);
  if(p.topic.batches.length > 6) p.topic.batches.shift();
  p.topic.batchIdx = p.topic.batches.length - 1;
  p.topic.options = fresh;
  persist();
  renderAiFlowTopics();
  aiFlowStatus("已生成第 " + (p.topic.batchIdx + 1) + " 批，共 " + p.topic.options.length + " 个选题方向：可左右翻看历史批次，可直接修改，点「选用」进入设定");
});
/* v0.6.36：把参考例文按自然段切开，用于 1:1 / 高仿 的逐段对照 */
function aiFlowExampleParas(){
  var p = aiFlowPlan();
  if(!p || !p.examples || !p.examples.length) return [];
  var txt = String((p.examples[0] && p.examples[0].text) || "").replace(/\r/g, "");
  if(!txt.trim()) return [];
  function cleanLine(x){ return x.replace(/[ \t]+/g, " ").replace(/^\s+|\s+$/g, ""); }
  var paras = txt.split(/\n\s*\n/).map(cleanLine).filter(Boolean);
  var rawLines = txt.split(/\n/).map(cleanLine).filter(Boolean);
  /* 下载的例文常是单行排版（段与段之间没有空行）：按空行只能切出两三段，
     逐段骨架、对照规矩、续写进度会全部静默失效。此时退回按行归并成小段。 */
  if(paras.length < 6 && rawLines.length > paras.length * 3){
    var lines = rawLines;
    paras = [];
    var buf = "", bufLen = 0;
    lines.forEach(function(l){
      buf = buf ? buf + " " + l : l;
      bufLen += l.length;
      if(bufLen >= 120){ paras.push(buf); buf = ""; bufLen = 0; }
    });
    if(buf) paras.push(buf);
  }
  return paras;
}
/* 逐段骨架：每段给开头原文 + 字数，模型才知道第 N 段对应哪一段 */
function aiFlowExampleMap(p){
  var mode = (p && p.mode) || aiFlowMode || "original";
  if(mode === "original" || edType === "drama") return "";
  var paras = aiFlowExampleParas();
  if(paras.length < 3) return "";
  var cap = mode === "exact" ? 8000 : 3000;
  var cut = mode === "exact" ? 200 : 150;
  var maxLines = mode === "exact" ? 40 : 25;
  var picked = [];
  if(paras.length <= maxLines){
    paras.forEach(function(x, i){ picked.push([i, x]); });
  }else{
    for(var k = 0; k < maxLines; k++){
      var idx = Math.round(k * (paras.length - 1) / (maxLines - 1));
      picked.push([idx, paras[idx]]);
    }
    /* 保证首段、末段一定进骨架，避免预算截断后文末情节看不到 */
    picked[0] = [0, paras[0]];
    picked[picked.length - 1] = [paras.length - 1, paras[paras.length - 1]];
  }
  var lines = [], used = 0;
  picked.forEach(function(pair){
    var i = pair[0], x = pair[1];
    var head = x.length > cut ? x.slice(0, cut) + "…" : x;
    var one = "段" + (i + 1) + "（约" + countText(x) + "字）：" + head;
    if(used + one.length > cap){
      var shrink = Math.max(40, cut - 60);
      head = x.length > shrink ? x.slice(0, shrink) + "…" : x;
      one = "段" + (i + 1) + "（约" + countText(x) + "字）：" + head;
      if(used + one.length > cap) return;
    }
    lines.push(one);
    used += one.length;
  });
  return "【参考例文逐段骨架（" + (mode === "exact" ? "1:1" : "高仿") + " 对照用，全文共 " + paras.length + " 段，下面均匀列出 " + lines.length + " 段）】\n" + lines.join("\n");
}
/* 长篇例文分层抽样：不只是开头，按 开头 / 中段均匀 / 结尾 取片段，
   让模型看得到全书的起承转合；短于预算则整篇给。 */
function aiFlowExampleSample(text, per){
  var t = String(text || "").replace(/\r/g, "");
  if(t.length <= per) return t.trim();
  var slots = t.length > per * 8 ? 4 : 3;
  var seg = Math.floor(per / slots);
  var fracs = slots === 4 ? [0, 0.34, 0.67, 0.98] : [0, 0.5, 0.99];
  var out = [], used = 0, L = t.length;
  fracs.forEach(function(fr, i){
    if(used >= per) return;
    var isLast = i === fracs.length - 1;
    var start = isLast ? Math.max(0, L - seg) : Math.min(Math.floor(fr * L), L - seg);
    var piece = isLast ? t.slice(start).trim() : t.slice(start, start + seg).trim();
    if(!piece) return;
    var label = i === 0 ? "【开头】" : i === fracs.length - 1 ? "【结尾】" : "【全文约" + Math.round(fr * 100) + "%处】";
    var one = label + piece;
    var room = per - used;
    if(one.length > room){
      if(isLast){
        var bodyRoom = Math.max(20, room - label.length);
        one = label + piece.slice(piece.length - bodyRoom);
      }else{
        one = one.slice(0, room);
      }
    }
    out.push(one); used += one.length;
  });
  return out.join("\n\n");
}
function aiFlowExamplesText(){
  var p = aiFlowPlan();
  if(!p || !p.examples || !p.examples.length) return "";
  var mode = p.mode || aiFlowMode || "original";
  if(edType === "drama" && mode !== "original"){
    var allEx = p.examples.map(function(e){ return String((e && e.text) || ""); }).join("\n\n");
    var usEx = ipNovelUnits(allEx);
    if(usEx.length >= 2){
      var tLines = [], tUsed = 0, tCap = mode === "exact" ? 12000 : 9000;
      usEx.forEach(function(u){
        var one = "第" + u.no + "集：" + u.text.replace(/\s+/g, " ").slice(0, 100);
        if(tUsed + one.length > tCap) return;
        tLines.push(one); tUsed += one.length;
      });
      if(tLines.length) return "【参考剧本分集骨架（" + (mode === "exact" ? "1:1" : "高仿") + " 对照用，共 " + usEx.length + " 集）】\n" + tLines.join("\n");
    }
  }
  var isNovel = edType === "novel";
  var budget = mode === "exact" ? (isNovel ? 16000 : 12000) : mode === "mimic" ? (isNovel ? 10000 : 8000) : (isNovel ? 7000 : 6000);
  var per = mode === "exact" ? (isNovel ? 7000 : 6000) : mode === "mimic" ? (isNovel ? 3500 : 2500) : (isNovel ? 2500 : 1500);
  var out = [];
  p.examples.forEach(function(ex){
    if(out.length >= budget) return;
    var seg = aiFlowExampleSample(ex.text, per);
    if(!seg) return;
    if(out.length + seg.length > budget) seg = seg.slice(0, budget - out.length);
    out.push("【例文：" + ex.name + "】\n" + seg);
  });
  return out.length ? out.join("\n\n") : "";
}
/* 细纲解析：按「第N章」标题分段，无标题则按空行分段 */
function parseDetailOutline(text){
  var lines = String(text || "").split(/\n+/).map(function(s){ return s.trim(); }).filter(Boolean);
  var chs = [], cur = null;
  lines.forEach(function(l){
    var m = l.match(/^(?:【)?第\s*\d+\s*[章集](?:】)?[:：]?\s*(.*)$/);
    if(m){
      if(cur) chs.push(cur);
      cur = { title: (l.match(/^【(.+?)】/) ? l.match(/^【(.+?)】/)[1] : l.replace(/[:：].*$/, "")), text: m[1] || "" };
    }else{
      if(!cur) cur = { title: "第1章", text: "" };
      cur.text += (cur.text ? "\n" : "") + l;
    }
  });
  if(cur) chs.push(cur);
  return chs;
}
/* 读取本书最新正文：章节清单 + 最近章节正文（按字数预算倒序累加）；
   正在编辑、尚未保存的当前章以编辑器里的内容为准，保证 AI 读到的是用户刚改过的版本 */
function aiFlowLatestBodyText(w, budget){
  budget = budget || 8000;
  if(!w) return "";
  var chs = bookChapterList(w);
  var edEl = document.getElementById("edContent");
  var edView = document.getElementById("editorView");
  var edOpen = edView && edView.style.display !== "none";
  var edTxt = (edOpen && edEl && edChapterId) ? stripTags(edEl.innerHTML).trim() : "";
  if(edTxt){
    var hit = false;
    for(var i = 0; i < chs.length; i++){ if(chs[i].id === edChapterId){ chs[i].content = edTxt; hit = true; break; } }
    if(!hit) chs.push({ id: edChapterId, title: "（当前编辑章）", content: edTxt });
  }
  if(!chs.length) return edTxt ? ("【当前正文（最新）】\n" + edTxt.slice(-budget)) : "";
  var titles = [];
  chs.forEach(function(c){ if(c.title) titles.push(c.title); });
  var segs = [], used = 0;
  for(var k = chs.length - 1; k >= 0; k--){
    var t = (chs[k].content || "").trim();
    if(!t) continue;
    if(used >= budget) break;
    var remain = budget - used;
    var cut = t.length > remain;
    var seg = cut ? t.slice(t.length - remain) : t;
    segs.unshift("【" + chs[k].title + "】\n" + (cut ? "（前略）" : "") + seg);
    used += seg.length;
  }
  var head = titles.length ? ("【章节清单】" + titles.join(" / ") + "\n") : "";
  if(!segs.length) return edTxt ? ("【当前正文（最新）】\n" + edTxt.slice(-budget)) : "";
  return head + "【已写正文（最新版本，请通读后保持人物、设定与剧情连贯）】\n" + segs.join("\n\n");
}
/* ===== 从「作品相关」卷抓取设定 / 大纲 / 细纲 =====
   作品相关里的章节按标题识别：含「设定」「大纲」「细纲」，或细纲用「10w（1-）」这类命名；
   细纲可以建多个章节，按标题里的起始章号排序后合并。
   AI 生成的结果写到「（新）设定 /（新）大纲 /（新）细纲」，不动手写内容；
   抓取时手写优先，手写为空才回退到（新）版本。 */
function aiFlowRefVol(w){
  var vols = (w && w.vols) || [];
  var i;
  for(i = 0; i < vols.length; i++){ if(vols[i] && vols[i].isRel) return vols[i]; }
  for(i = 0; i < vols.length; i++){ if(isRefVol(vols[i])) return vols[i]; }
  return null;
}
function aiFlowChTitle(c){ return String((c && c.title) || "").trim(); }
function aiFlowIsNewTitle(t){ return /^（新）|^\(新\)/.test(String(t || "")); }
function aiFlowChKind(title){
  var t = String(title || "").trim();
  if(!t) return "";
  if(/设定/.test(t)) return "setting";
  if(/大纲/.test(t)) return "outline";
  if(/细纲/.test(t)) return "detail";
  if(/^\d+\s*w?\s*[（(]/.test(t) || /\d+\s*w\s*[（(]/.test(t)) return "detail";
  return "";
}
/* 章节正文：正在编辑、还没保存的这一章用编辑器里的最新内容 */
/* 章节正文是 HTML（一段一个 <div>）：直接 stripTags 会把段落全糊成一行，
   这里把块级标签和 <br> 换成换行，保留原来的分段 */
function aiFlowBlockText(html){
  return String(html || "")
    .replace(/\r\n/g, "\n")
    .replace(/<[ ]*br[ ]*\/?>/gi, "\n")
    .replace(/<[ ]*\/[ ]*(div|p|h[1-6]|li|tr|blockquote)[ ]*>/gi, "\n")
    .replace(/<[ ]*(div|p|h[1-6]|li|tr|blockquote)[^>]*>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\s+|\s+$/g, "");
}
function aiFlowChLiveText(c){
  var txt = aiFlowBlockText((c && c.content) || "").trim();
  var edEl = document.getElementById("edContent");
  var edView = document.getElementById("editorView");
  if(c && c.id && edChapterId && c.id === edChapterId && edEl && edView && edView.style.display !== "none"){
    txt = aiFlowBlockText(edEl.innerHTML).trim();
  }
  return txt;
}
function aiFlowDetailOrder(t){
  var m = String(t || "").match(/(\d+)\s*w?\s*[（(]\s*(\d+)/);
  if(m) return parseInt(m[2], 10);
  var m2 = String(t || "").match(/(\d+)/);
  return m2 ? parseInt(m2[1], 10) : 9999;
}
/* 细纲章节名里的区间：10w（1-50） / 10w（21-50） / 20w（51-60） / 10w（1-）
   前面是这段细纲的总字数，括号里是覆盖的起止章号；起止章号才是逐章生成的依据 */
function aiFlowParseRange(title){
  var t = String(title || "");
  var m = t.match(/(\d+)\s*w\s*[（(]\s*(\d+)\s*(?:[-－~～]\s*(\d+))?\s*[）)]/);
  if(m) return { words: parseInt(m[1], 10), start: parseInt(m[2], 10), end: m[3] ? parseInt(m[3], 10) : 0 };
  var m2 = t.match(/[（(]\s*(\d+)\s*[-－~～]\s*(\d*)\s*[）)]/);
  if(m2) return { words: 0, start: parseInt(m2[1], 10), end: m2[2] ? parseInt(m2[2], 10) : 0 };
  return null;
}
/* 把一段细纲文本拆成章：认「第N章」标题，没有标题就整段算一章 */
function aiFlowSplitDetail(text){
  var lines = String(text || "").split(/\n+/).map(function(x){ return x.trim(); }).filter(Boolean);
  var out = [], cur = null;
  lines.forEach(function(l){
    var m = l.match(/^(?:【)?第\s*(\d+)\s*[章集](?:】)?[:：]?\s*(.*)$/);
    if(m){
      if(cur) out.push(cur);
      cur = { no: parseInt(m[1], 10), text: m[2] || "" };
    }else{
      if(!cur) cur = { no: 0, text: "" };
      cur.text += (cur.text ? "\n" : "") + l;
    }
  });
  if(cur) out.push(cur);
  return out;
}
/* 把作品相关里所有细纲章节展开成「章号 + 本章细纲」的列表：
   多个细纲章节按括号里的起始章号排序，章号从起始章号往后顺延 */
function aiFlowDetailChapters(w){
  var vol = aiFlowRefVol(w);
  if(!vol) return [];
  var items = [];
  (vol.chapters || []).forEach(function(c, i){
    var t = aiFlowChTitle(c);
    if(aiFlowChKind(t) !== "detail") return;
    var body = aiFlowChLiveText(c);
    if(!body) return;
    items.push({ title: t, body: body, range: aiFlowParseRange(t), i: i, isNew: aiFlowIsNewTitle(t) });
  });
  /* 手写细纲优先：起始章号落在手写区间里的（新）章节跳过，避免同一章出两份 */
  var handSpans = [];
  items.forEach(function(x){ if(!x.isNew && x.range) handSpans.push({ s: x.range.start, e: x.range.end || 0 }); });
  items = items.filter(function(x){
    if(!x.isNew || !x.range) return true;
    for(var hs = 0; hs < handSpans.length; hs++){
      var sp = handSpans[hs];
      if(sp.e ? (x.range.start >= sp.s && x.range.start <= sp.e) : x.range.start >= sp.s) return false;
    }
    return true;
  });
  items.sort(function(a, b){
    var sa = a.range ? a.range.start : 1e9;
    var sb = b.range ? b.range.start : 1e9;
    return (sa - sb) || (a.i - b.i);
  });
  var plan = [];
  items.forEach(function(it){
    var segs = aiFlowSplitDetail(it.body);
    var base = it.range ? it.range.start : (plan.length ? plan[plan.length - 1].no + 1 : 1);
    segs.forEach(function(seg, j){
      var no = seg.no > 0 ? seg.no : (base + j);
      plan.push({ no: no, text: seg.text, src: it.title });
    });
  });
  plan.sort(function(a, b){ return a.no - b.no; });
  return plan;
}
function aiFlowCollectRelated(w){
  var vol = aiFlowRefVol(w);
  var res = { vol: vol, volTitle: vol ? String(vol.title || "") : "",
              setting: "", outline: "", detail: "",
              newSetting: "", newOutline: "", newDetail: "", summary: "" };
  if(!vol) return res;
  var handS = [], handO = [], handD = [], newS = [], newO = [], newD = [];
  (vol.chapters || []).forEach(function(c){
    var t = aiFlowChTitle(c);
    var kind = aiFlowChKind(t);
    if(!kind) return;
    var body = aiFlowChLiveText(c);
    var isNew = aiFlowIsNewTitle(t);
    if(kind === "setting"){ (isNew ? newS : handS).push({ t: t, body: body }); }
    else if(kind === "outline"){ (isNew ? newO : handO).push({ t: t, body: body }); }
    else {
      var rg = aiFlowParseRange(t);
      handD.push({ t: t, body: body, ord: aiFlowDetailOrder(t), range: rg });
      if(isNew) newD.push({ t: t, body: body, range: rg });
    }
  });
  handD.sort(function(a, b){ return a.ord - b.ord; });
  var join = function(list){
    return list.map(function(x){ return x.body; }).filter(function(x){ return x && x.trim(); }).join("\n\n").trim();
  };
  /* 细纲特殊：AI 生成的一般只补后面区间，要和手写细纲合并；
     若（新）章节的起始章号已落在手写章节覆盖的区间内，跳过它避免重复 */
  var handSpans = [];
  handD.forEach(function(x){ if(x.range) handSpans.push({ s: x.range.start, e: x.range.end || 0 }); });
  newD = newD.filter(function(nd){
    if(!nd.range) return true;
    for(var si = 0; si < handSpans.length; si++){
      var sp = handSpans[si];
      if(sp.e ? (nd.range.start >= sp.s && nd.range.start <= sp.e) : nd.range.start >= sp.s) return false;
    }
    return true;
  });
  res.setting = join(handS); res.newSetting = join(newS);
  res.outline = join(handO); res.newOutline = join(newO);
  res.detail = [join(handD), join(newD)].filter(function(x){ return x; }).join("\n\n");
  res.newDetail = join(newD);
  var cnt = function(list, txt){
    if(!txt) return "0 字";
    return txt.length + " 字" + (list.length > 1 ? "（合并 " + list.length + " " + UZ() + "）" : "");
  };
  res.summary = "设定 " + cnt(handS, res.setting) + " · 大纲 " + cnt(handO, res.outline) + " · 细纲 " + cnt(handD, res.detail);
  return res;
}
/* 正文进度：按章号统计每章已写字数，找出「只写了一半」的章（目标字数的六成以下算没写完） */
function aiFlowBodyProgress(w, targetChars){
  var target = targetChars || 2000;
  var rows = [];
  bookChapterList(w).forEach(function(c){
    var m = String(c.title || "").match(/第\s*(\d+)\s*[章集]/);
    if(!m) return;
    rows.push({ no: parseInt(m[1], 10), len: String(c.content || "").trim().length });
  });
  rows.sort(function(x, y){ return x.no - y.no; });
  var lastNo = rows.length ? rows[rows.length - 1].no : 0;
  var firstUnfinished = 0;
  for(var i = 0; i < rows.length; i++){
    if(rows[i].len === 0 || (rows[i].len > 0 && rows[i].len < target * 0.6)){ firstUnfinished = rows[i].no; break; }
  }
  if(!firstUnfinished) firstUnfinished = lastNo + 1;
  return { rows: rows, lastNo: lastNo, firstUnfinished: firstUnfinished, target: target };
}
/* 短篇：每章约 1000 字（按正文字数推算章数，设定 / 大纲 / 细纲都按这个量级排） */
var AI_FLOW_SHORT_CHAPTER = 1000;
/* 短篇每章字数：优先读设定页输入框，其次读作品里保存的，最后默认 1000 */
function aiFlowShortChapterChars(p){
  var el = document.getElementById("aiFlowShortChars");
  var v = el ? parseInt(el.value, 10) : NaN;
  if(!isNaN(v) && v >= 200) return v;
  v = parseInt(p && p.shortChars, 10);
  if(!isNaN(v) && v >= 200) return v;
  return AI_FLOW_SHORT_CHAPTER;
}
function aiFlowShortChapters(p){
  var tw = parseInt((p && (p.targetWords || p.shortTotal)) || 0, 10) || 8000;
  var n = Math.round(tw / aiFlowShortChapterChars(p));
  return Math.max(1, n);
}
/* 本次细纲要写的章号区间：直接按「第 X 章到第 Y 章」走，默认从第一个没写完的章开始 */
var aiFlowDetailRangeBook = "";
function aiFlowDetailBounds(w){
  var p = aiFlowPlan();
  var elC = document.getElementById("aiFlowChars");
  var target = (elC && parseInt(elC.value, 10)) || (p && p.charsPerChapter) || 2000;
  var pr = aiFlowBodyProgress(w, target);
  var elF = document.getElementById("aiFlowDetailFrom");
  var elT = document.getElementById("aiFlowDetailTo");
  var from = elF ? parseInt(elF.value, 10) : NaN;
  var to = elT ? parseInt(elT.value, 10) : NaN;
  var start = (!isNaN(from) && from >= 1) ? from : pr.firstUnfinished;
  var end;
  if(!isNaN(to) && to >= start) end = to;
  else {
    var n = (edType === "short") ? aiFlowShortChapters(p) : ((edType === "drama" && p && p.episodes) ? (parseInt(p.episodes, 10) || 20) : ((p && p.detailN) || 20));
    if(isNaN(n) || n < 1) n = 20;
    end = start + n - 1;
  }
  return { start: start, end: end, n: end - start + 1, progress: pr };
}
function aiFlowUpdateDetailRange(force){
  var el = document.getElementById("aiFlowDetailRange");
  var w = getEdWork();
  if(!el) return;
  if(!w){ el.textContent = ""; return; }
  var p = aiFlowPlan();
  var elC = document.getElementById("aiFlowChars");
  var target = (elC && parseInt(elC.value, 10)) || (p && p.charsPerChapter) || 2000;
  var pr0 = aiFlowBodyProgress(w, target);
  var elF = document.getElementById("aiFlowDetailFrom");
  var elT = document.getElementById("aiFlowDetailTo");
  var bookKey = String(w.id || w.title || "");
  /* 只有首次打开 / 换了书 / 明确要求时，才把章号回填成默认（保留用户改过的值） */
  if((force || aiFlowDetailRangeBook !== bookKey) && elF && elT){
    var n = (edType === "short") ? aiFlowShortChapters(p) : ((edType === "drama" && p && p.episodes) ? (parseInt(p.episodes, 10) || 20) : ((p && p.detailN) || 20));
    if(isNaN(n) || n < 1) n = 20;
    elF.value = pr0.firstUnfinished;
    elT.value = pr0.firstUnfinished + n - 1;
    aiFlowDetailRangeBook = bookKey;
  }
  var b = aiFlowDetailBounds(w);
  var pr = b.progress;
  var startRow = null;
  pr.rows.forEach(function(r){ if(r.no === b.start) startRow = r; });
  var desc = "本次将写第 " + b.start + " " + UZ() + "到第 " + b.end + " " + UZ() + "（共 " + b.n + " " + UZ() + "）";
  if(pr.rows.length){
    desc += "，正文目前到第 " + pr.lastNo + " " + UZ();
    if(startRow && startRow.len > 0 && startRow.len < pr.target * 0.6) desc += "；第 " + b.start + " " + UZ() + "只有 " + startRow.len + " 字，像是写了一半，会基于这半" + UZ() + "续写";
    else if(startRow && startRow.len === 0) desc += "；第 " + b.start + " " + UZ() + "还是空白";
  }else{
    desc += "，还没有正文";
  }
  el.textContent = desc;
}
/* 抓取并回填面板展示框（手写优先，（新）版本兜底） */
/* AI 常输出 Markdown：**加粗**、## 标题、`代码`。面板预览框是 textarea，渲染不了，
   所以预览前先去掉这些标记符，免得正文里冒出一堆星号和井号 */
/* ===== 自报字数校验：AI 爱写「只答了四个字：我成全你们」，数字常对不上 ===== */
var SC_CN = ["零","一","二","三","四","五","六","七","八","九","十","十一","十二","十三","十四","十五","十六","十七","十八","十九","二十"];
function scNumVal(s){
  if(/^[0-9]+$/.test(s)) return parseInt(s, 10);
  var map = { "一":1, "二":2, "两":2, "三":3, "四":4, "五":5, "六":6, "七":7, "八":8, "九":9, "十":10 };
  if(s.length === 1) return map[s] === undefined ? -1 : map[s];
  if(s.charAt(0) === "十" && s.length === 2) return 10 + (map[s.charAt(1)] || 0);
  if(s.length === 2 && s.charAt(1) === "十") return (map[s.charAt(0)] || 0) * 10;
  if(s.length === 3 && s.charAt(1) === "十") return (map[s.charAt(0)] || 0) * 10 + (map[s.charAt(2)] || 0);
  return -1;
}
function scNumStr(n, arabic){
  if(arabic) return String(n);
  if(n === 2) return "两";
  return SC_CN[n] === undefined ? String(n) : SC_CN[n];
}
/* 只数汉字/字母，标点、空格不算 */
function scCoreLen(s){
  return String(s).replace(/[，。！？；：、"'‘’（）()…—·\s]/g, "").length;
}
/* 找出并修正所有「X个字：……」，返回改后文本 + 改动清单
   注意：引号里的话要原样保留，特别是 "同意，支持。" 这种带逗号句号的，不能只截前半句 */
function scFixText(text){
  var src = String(text == null ? "" : text);
  var fixes = [];
  if(!src) return { text: src, fixes: fixes };
  var re = /([一二三四五六七八九十两0-9]{1,3})个字([：:])(\s*)([“"「『]?)([^”」』\n]{1,26})/g;
  var out = src.replace(re, function(m, num, colon, sp, open, body){
    var quoted = body, close = "", rest = "";
    if(open){
      var closer = open === "“" ? "”" : (open === "「" ? "」" : (open === "『" ? "』" : '"'));
      var ci = body.indexOf(closer);
      if(ci >= 0){ quoted = body.slice(0, ci); close = closer; rest = body.slice(ci + 1); }
      else {
        var mm = body.match(/^[^，。！？\n]*/);
        quoted = mm ? mm[0] : body;
        rest = body.slice(quoted.length);
      }
    }else{
      var m2 = body.match(/^[^，。！？\n]*/);
      quoted = m2 ? m2[0] : body;
      rest = body.slice(quoted.length);
    }
    if(!close && quoted.length >= 26) return m;   /* 引号没闭合又被截断，判断不了，不动 */
    if(quoted.indexOf("<") >= 0) return m;
    var real = scCoreLen(quoted);
    var said = scNumVal(num);
    if(!real || real > 20 || said < 0 || said === real) return m;
    var fixed = scNumStr(real, /^[0-9]+$/.test(num));
    var head = "个字" + colon + sp + open;
    fixes.push({ before: num + head + quoted + close, after: fixed + head + quoted + close });
    return fixed + head + quoted + close + rest;
  });
  return { text: out, fixes: fixes };
}
/* 全书校对：只扫不写 */
function scScanBook(w){
  var rows = [];
  if(!w) return rows;
  (w.vols || []).forEach(function(v){
    (v.chapters || []).forEach(function(c){
      var r = scFixText(c.content || "");
      if(r.fixes.length) rows.push({ ch: c, vol: v, fixes: r.fixes, after: r.text });
    });
  });
  return rows;
}
function aiFlowMdToText(t){
  return String(t || "")
    .replace(/\r\n/g, "\n")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/(^|[^*])\*(?!\s)([^*\n]+?)\*(?!\*)/g, "$1$2")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*+]\s+/gm, "");
}
/* 写进「作品相关」章节时把 Markdown 转成 HTML：加粗变 <b>，标题变加粗行，一行一段 */
function aiFlowMdToHtml(txt){
  var lines = String(txt || "").replace(/\r\n/g, "\n").split("\n");
  var out = [];
  lines.forEach(function(line){
    var t = line.replace(/^\s+|\s+$/g, "");
    var isHead = false;
    if(/^#{1,6}\s+/.test(t)){ isHead = true; t = t.replace(/^#{1,6}\s+/, ""); }
    if(/^[-*+]\s+/.test(t)) t = "· " + t.replace(/^[-*+]\s+/, "");
    var safe = edEscHtml(t).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/__([^_]+)__/g, "<b>$1</b>").replace(/`([^`]+)`/g, "$1");
    if(!safe){ out.push('<div style="text-indent:0px"><br></div>'); return; }
    out.push('<div style="text-indent:0px">' + (isHead ? "<b>" + safe + "</b>" : safe) + "</div>");
  });
  return out.join("");
}
function aiFlowPullRelated(){
  var w = getEdWork();
  if(!w) return null;
  var g = aiFlowCollectRelated(w);
  var setting = g.setting || g.newSetting || "";
  var outline = g.outline || g.newOutline || "";
  var detail = g.detail || g.newDetail || "";
  var st = document.getElementById("aiFlowSettingText");
  var ot = document.getElementById("aiFlowOutlineText");
  var dt = document.getElementById("aiFlowDetailText");
  setting = aiFlowMdToText(setting);
  outline = aiFlowMdToText(outline);
  detail = aiFlowMdToText(detail);
  if(st) st.value = setting;
  if(ot) ot.value = outline;
  if(dt) dt.value = detail;
  var p = aiFlowPlan();
  if(p){ p.setting = setting; p.outline = outline; p.detail = detail; }
  return g;
}
/* AI 生成结果写到作品相关的新章节「（新）设定 / 大纲 / 细纲」，不覆盖手写章节 */
function aiFlowWriteNewChapter(w, kind, text, customName){
  if(!w) return "";
  var vol = aiFlowRefVol(w);
  if(!vol){
    vol = { id: "v" + Date.now(), title: "作品相关", chapters: [], isRel: true };
    if(!Array.isArray(w.vols)) w.vols = [];
    w.vols.unshift(vol);
  }
  if(!Array.isArray(vol.chapters)) vol.chapters = [];
  try{ text = scFixText(text).text; }catch(eSC){}
  if(text && !/<(div|p|br|b|strong)\b/i.test(String(text))) text = aiFlowMdToHtml(text);
  var name = customName || ("（新）" + kind);
  var hit = null;
  vol.chapters.forEach(function(c){ if(aiFlowChTitle(c) === name) hit = c; });
  var len = stripTags(text || "").length;
  if(hit){ hit.content = text; hit.words = len; hit.__fmt = true; }
  else vol.chapters.push({ id: "c" + Date.now(), title: name, content: text, words: len, __fmt: true });
  try { if(edType && current === edType) renderEdChapters(); } catch(e0){}
  return name;
}
/* 每次调用 AI 前的全量上下文：设定 + 大纲 + 细纲 + 已写正文（都可以带最新手改内容） */
/* 通读预算：设定 + 大纲 + 细纲（最多 12000 字）全部放进去，剩下的额度留给正文。
   书不大时（正文总字数 ≤ 余额）就是整本正文全文通读；书很大时读最近的若干章 */
var AI_FLOW_CTX_BUDGET = 24000;
function aiFlowBodyBudget(setting, outline, detail){
  var used = String(setting || "").length + String(outline || "").length + Math.min(String(detail || "").length, 12000);
  var b = AI_FLOW_CTX_BUDGET - used;
  return b < 5000 ? 5000 : b;
}
/* 正文生成可以只挑一段章号来写：默认从第一个没写完的章，到细纲覆盖的最后一章 */
/* 正文页可选的细纲来源：把细纲章节按「出自哪一章」分组，用户可只拿其中一段来写正文 */
function aiFlowDetailSources(w){
  var chs = aiFlowDetailChapters(w);
  var map = {}, order = [];
  chs.forEach(function(c){
    var k = String(c.src || "（未命名细纲）");
    if(!map[k]){ map[k] = { src: k, chs: [], min: c.no, max: c.no, chars: 0 }; order.push(k); }
    var s = map[k];
    s.chs.push(c);
    if(c.no < s.min) s.min = c.no;
    if(c.no > s.max) s.max = c.no;
    s.chars += String(c.text || "").length;
  });
  order.sort(function(x, y){ return map[x].min - map[y].min; });
  return order.map(function(k){ return map[k]; });
}
function fillAiFlowDetailSources(keep){
  var sel = document.getElementById("aiFlowDetailSource");
  if(!sel) return;
  var w = getEdWork();
  var srcs = w ? aiFlowDetailSources(w) : [];
  var cur = sel.value || "";
  if(!cur){ var pSrc = aiFlowPlan(); cur = (pSrc && pSrc.detailSource) || "all"; }
  var opts = ['<option value="all">全部细纲（按' + UZ() + '号合并）</option>'];
  srcs.forEach(function(s){
    opts.push('<option value="@{v}">@{t}（第 @{a}-@{b} ' + UZ() + '，@{c} 字）</option>'.replace("@{v}", escAiHtml(s.src)).replace("@{t}", escAiHtml(s.src)).replace("@{a}", String(s.min)).replace("@{b}", String(s.max)).replace("@{c}", String(s.chars)));
  });
  sel.innerHTML = opts.join("");
  var ok = false;
  for(var i = 0; i < sel.options.length; i++){ if(sel.options[i].value === cur){ ok = true; break; } }
  sel.value = ok ? cur : "all";
  var row = document.getElementById("aiFlowDetailSourceRow");
  if(row) row.style.display = (edType === "short") ? "none" : "flex";
}
/* 当前选中的细纲来源（all 或某个章节名），拿不到就退回全部 */
function aiFlowBodyPickChapters(w){
  var chs = aiFlowDetailChapters(w);
  var sel = document.getElementById("aiFlowDetailSource");
  var v = sel && sel.value ? sel.value : "all";
  if(v === "all") return chs;
  var out = chs.filter(function(c){ return String(c.src) === v; });
  return out.length ? out : chs;
}
function aiFlowBodyRange(w){
  w = w || getEdWork();
  var p = aiFlowPlan();
  var elC = document.getElementById("aiFlowChars");
  var target = (elC && parseInt(elC.value, 10)) || (p && p.charsPerChapter) || 2000;
  var chs = aiFlowBodyPickChapters(w);
  var nos = [];
  chs.forEach(function(c){ if(c.no) nos.push(c.no); });
  nos.sort(function(x, y){ return x - y; });
  var minNo = nos.length ? nos[0] : 1;
  var maxNo = nos.length ? nos[nos.length - 1] : 20;
  var pr = aiFlowBodyProgress(w, target);
  var defFrom = pr.firstUnfinished || minNo;
  if(defFrom < minNo) defFrom = minNo;
  if(defFrom > maxNo) defFrom = maxNo;
  var elF = document.getElementById("aiFlowBodyFrom");
  var elT = document.getElementById("aiFlowBodyTo");
  var from = elF ? parseInt(elF.value, 10) : NaN;
  var to = elT ? parseInt(elT.value, 10) : NaN;
  if(isNaN(from)) from = defFrom;
  if(isNaN(to)) to = maxNo;
  from = Math.min(maxNo, Math.max(minNo, from));
  to = Math.min(maxNo, Math.max(minNo, to));
  if(to < from) to = from;
  return { from: from, to: to, minNo: minNo, maxNo: maxNo, defFrom: defFrom, count: chs.length };
}
var aiFlowBodyRangeBook = "";
function aiFlowUpdateBodyRange(force){
  var elF = document.getElementById("aiFlowBodyFrom");
  var elT = document.getElementById("aiFlowBodyTo");
  var tip = document.getElementById("aiFlowBodyRangeTip");
  if(!elF || !elT || !tip) return;
  var w = getEdWork();
  /* 只在第一次进入、或换了另一本书时填默认值；用户自己改过的章号保持不变 */
  var wid = (w && w.id) || "none";
  if(wid !== aiFlowBodyRangeBook){ aiFlowBodyRangeBook = wid; force = true; }
  var r = aiFlowBodyRange(null);
  if(force || !parseInt(elF.value, 10)) elF.value = r.defFrom;
  if(force || !parseInt(elT.value, 10)) elT.value = r.maxNo;
  var from = parseInt(elF.value, 10) || r.defFrom;
  var to = parseInt(elT.value, 10) || r.maxNo;
  if(to < from) to = from;
  if(!r.count){ tip.textContent = "还没有细纲：先到「细纲」步骤写或生成，正文生成才知道每" + UZ() + "要写什么。"; return; }
  var n = to - from + 1;
  var elC = document.getElementById("aiFlowChars");
  var target = (elC && parseInt(elC.value, 10)) || 2000;
  /* 短篇的「正文字数」填的是全文总字数，不是每章字数：每章按章数均分，别再乘一遍 */
  var per = target, words = n * target, shortTotal = false;
  if(edType === "short"){
    shortTotal = true;
    per = Math.max(1, Math.round(target / Math.max(1, n)));
    words = target;
  }
  var pr = aiFlowBodyProgress(w, per);
  var note = "";
  for(var i = 0; i < pr.rows.length; i++){
    if(pr.rows[i].no !== from) continue;
    if(pr.rows[i].len === 0) note = "；第 " + from + " " + UZ() + "还是空白";
    else if(pr.rows[i].len < per * 0.6) note = "；第 " + from + " " + UZ() + "只有 " + pr.rows[i].len + " 字，会接着这半" + UZ() + "往下写";
    break;
  }
  var selS = document.getElementById("aiFlowDetailSource");
  var srcName = (selS && selS.value && selS.value !== "all") ? selS.value : "全部细纲";
  tip.textContent = "本次将写第 " + from + " " + UZ() + "到第 " + to + " " + UZ() + "（共 " + n + " " + UZ() + "，约 " + words + " 字" +
    (shortTotal ? "，平均每" + UZ() + "约 " + per + " 字" : "") + "）" + note + "。用「" + srcName + "」，覆盖第 " + r.minNo + "-" + r.maxNo + " " + UZ() + "。";
}
/* ===== 个人素材库文风：默认每次生成都带上，优先用已学习的风格档案，没学过就拿素材原文当样本 ===== */
var AI_FLOW_PERSONAL_STYLE = "";
var AI_FLOW_LIB_STYLE = "";
function aiFlowLibKey(){ return edType === "drama" ? "drama" : (edType === "short" ? "short" : "novel"); }
async function refreshAiFlowPersonalStyle(){
  var lib = aiFlowLibKey();
  AI_FLOW_PERSONAL_STYLE = "";
  AI_FLOW_LIB_STYLE = "";
  try { AI_FLOW_LIB_STYLE = await buildLibStyleBlock(); } catch(e){ AI_FLOW_LIB_STYLE = ""; }
  if(!window.xywx) return "";
  try {
    if(window.xywx.dbStyleLoad){
      var r = await window.xywx.dbStyleLoad({ lib: lib, cat: PERSONAL_CAT });
      if(r && r.ok && r.text && r.text.trim()){
        AI_FLOW_PERSONAL_STYLE = "【作者本人文风（个人素材库 · 已学习档案）】\n" + r.text.trim().slice(0, 3200) + "\n（这是作者自己的写作风格与习惯：句式、用词、语感、段落节奏、标点习惯都要照着来。禁止直接照抄素材原文句子，也不要提到这些资料。）";
        return AI_FLOW_PERSONAL_STYLE;
      }
    }
    if(window.xywx.dbList && window.xywx.dbRead){
      var list = await window.xywx.dbList();
      var files = ((list && list.files) || []).filter(function(f){ return f.lib === lib && f.cat === PERSONAL_CAT; });
      if(!files.length) return "";
      var samples = [];
      for(var i = 0; i < files.length && samples.length < 2; i++){
        var rd = await window.xywx.dbRead({ lib: lib, cat: PERSONAL_CAT, name: files[i].name });
        if(rd && rd.ok && rd.text && rd.text.trim()){
          samples.push("·《" + String(files[i].name).replace(/\.[^.]+$/, "") + "》节选：\n" + rd.text.trim().slice(0, 1500));
        }
      }
      if(samples.length){
        AI_FLOW_PERSONAL_STYLE = "【作者本人文风样本（个人素材库原文节选）】\n" + samples.join("\n\n") + "\n（以上都是作者自己写的：正文必须模仿它的句式长短、用词偏好、语感与叙事节奏。禁止照抄原句，也不要提到这些样本。）";
      }
    }
  } catch(e){ AI_FLOW_PERSONAL_STYLE = ""; }
  return AI_FLOW_PERSONAL_STYLE;
}
/* ===== 模板库：结构与写法范本 =====
   位置：<素材库根>\模板库\，文件名即模板名；独立于三类素材库与个人素材库，不参与自动学习。
   AI 创作助手 / IP 改编里可选一个模板，也可不选；选了就按模板的结构、篇幅分配与节奏写。 */
var TPL_FILES = [], TPL_DIR = "", TPL_LOADED = false;
var TPL_TEXT_CACHE = {};
var AI_FLOW_TPL = null;
function tplEsc(s){
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function tplBaseName(n){ return String(n || "").replace(/\.[^.]+$/, ""); }
function tplCn2Num(s){
  var map = { "零":0,"〇":0,"一":1,"二":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9 };
  s = String(s || "").trim();
  if(/^[0-9]+$/.test(s)) return parseInt(s, 10);
  if(s === "十") return 10;
  if(s.indexOf("十") === 0) return 10 + (map[s.charAt(1)] || 0);
  var i = s.indexOf("十");
  if(i > 0){
    var tens = map[s.charAt(i - 1)] || 0;
    var ones = s.charAt(i + 1) ? (map[s.charAt(i + 1)] || 0) : 0;
    return tens * 10 + ones;
  }
  return map[s] || 0;
}
function tplFind(name){
  for(var i = 0; i < TPL_FILES.length; i++){ if(TPL_FILES[i].name === name) return TPL_FILES[i]; }
  return null;
}
function tplEffKind(it){
  var s = it && it.scope;
  if(s && s !== "auto") return s;
  return (it && it.auto) || "full";
}
function tplEffCount(it, kind){
  if(kind === "outline" || kind === "full") return 0;
  var c = (it && it.count) || 0;
  return c > 0 ? c : 10;
}
function tplKindLabel(it){
  var k = tplEffKind(it);
  if(k === "chapters") return "前" + tplEffCount(it, k) + "章模板";
  if(k === "series") return "前" + tplEffCount(it, k) + "集模板";
  if(k === "outline") return "剧情大纲模板";
  return "全文模板";
}
function tplInfoText(name){
  if(!name) return "不套模板";
  var it = tplFind(name);
  if(!it) return "模板已不在库中，这次按自由写法生成";
  var k = tplEffKind(it), c = tplEffCount(it, k);
  if(k === "chapters") return "前 " + c + " 章按模板对应章的结构、篇幅与节奏写";
  if(k === "series") return "前 " + c + " 集按模板对应集的场次与节奏写";
  if(k === "outline") return "按模板的大纲层级与字段生成";
  return "整体结构、篇幅与节奏按模板";
}
function tplLoadText(name){
  if(!name) return Promise.resolve(null);
  if(TPL_TEXT_CACHE[name]) return Promise.resolve(TPL_TEXT_CACHE[name]);
  if(!window.xywx || !window.xywx.dbTplRead) return Promise.resolve(null);
  var it = tplFind(name) || {};
  var kind = tplEffKind(it);
  return window.xywx.dbTplRead(name).then(function(r){
    if(!r || !r.ok) return null;
    var obj = {
      name: name,
      text: String(r.text || ""),
      kind: kind,
      count: tplEffCount(it, kind),
      unit: it.unit || (kind === "series" ? "集" : "章")
    };
    TPL_TEXT_CACHE[name] = obj;
    return obj;
  }).catch(function(){ return null; });
}
function tplTextExcerpt(text, budget){
  var s = String(text || "").trim();
  if(s.length <= budget) return s;
  var head = Math.round(budget * 0.72);
  var tail = Math.max(600, budget - head - 40);
  return s.slice(0, head) + "\n……（模板中间部分省略，仅保留开头与结尾）……\n" + s.slice(-tail);
}
function tplSliceSection(text, num, unit){
  var s = String(text || "");
  var re = new RegExp("第\\s*([0-9]+|[零〇一二三四五六七八九十]+)\\s*" + (unit === "集" ? "集" : "章"), "g");
  var hits = [], m;
  while((m = re.exec(s))){
    var n = tplCn2Num(m[1]);
    if(n > 0) hits.push({ n: n, i: m.index });
  }
  for(var i = 0; i < hits.length; i++){
    if(hits[i].n !== num) continue;
    var start = hits[i].i, end = s.length;
    for(var j = i + 1; j < hits.length; j++){ if(hits[j].i > start){ end = hits[j].i; break; } }
    return s.slice(start, end).trim();
  }
  return "";
}
/* 把模板写成提示词块（创作助手所有生成步骤共用） */
function aiFlowTplBlock(){
  var t0 = AI_FLOW_TPL;
  if(!t0 || !t0.text) return "";
  var rules;
  if(t0.kind === "chapters" || t0.kind === "series"){
    var unit = t0.unit || (t0.kind === "series" ? "集" : "章");
    rules = "这是前 " + t0.count + " " + unit + "的写法范本：写第 1~" + t0.count + " " + unit + "时，对照模板对应那" + unit + "的段落/场次数量、每段字数、叙事节奏、冲突位置和结尾钩子来写；超过 " + t0.count + " " + unit + "之后沿用同样写法，不再套用模板的情节。";
  } else if(t0.kind === "outline"){
    rules = "这是剧情大纲/梗概的写法范本：生成设定、大纲、细纲时按它的层级、字段顺序、信息颗粒度与句子长度组织；情节必须原创。";
  } else {
    rules = "这是一篇完整作品的写法范本：整体结构、章节/分集数量级、各段篇幅比例、叙事视角、开头与结尾的处理都按它来。";
  }
  return "【结构与写法模板：" + tplBaseName(t0.name) + "】\n" + tplTextExcerpt(t0.text, 8000) + "\n（模板只提供结构与写法：禁止照抄其中的句子、人名、地名和情节。）\n" + rules;
}
/* IP 改编用模板块（按集/按阶段取原文） */
async function ipTplBlock(stage, ep){
  var p0 = ipPlan();
  if(!p0 || !p0.tpl) return "";
  var t0 = await tplLoadText(p0.tpl);
  if(!t0 || !t0.text) return "";
  var kind = t0.kind, count = t0.count, unit = t0.unit || "集";
  var head = "【剧本模板：" + tplBaseName(t0.name) + "】";
  var rules, bodyText = "";
  if(kind === "series" || kind === "chapters"){
    rules = "这是前 " + count + " " + unit + "的剧本写法范本（含人物行、场次行、∆动作行、台词格式）。第 1~" + count + " " + unit + "必须按模板对应那" + unit + "的场次数量、场景写法、对话密度和结尾钩子来写；超过 " + count + " " + unit + "之后沿用同样写法。模板情节只作结构示例，禁止照搬。";
    if(stage === "body" && ep && ep >= 1 && ep <= count){
      var seg = tplSliceSection(t0.text, ep, unit);
      if(seg) bodyText = "【模板第 " + ep + " " + unit + "原文（本" + unit + "照它的结构写）】\n" + tplTextExcerpt(seg, 4000) + "\n\n";
    }
    if(!bodyText) bodyText = "【模板节选】\n" + tplTextExcerpt(t0.text, 6000) + "\n\n";
  } else if(kind === "outline"){
    rules = "这是剧情大纲/梗概范本：设定、分集大纲、分集细纲按它的层级、字段和颗粒度来写；正文按它的主线节奏展开。情节必须来自本作品原著，不得套用模板故事。";
    bodyText = "【模板节选】\n" + tplTextExcerpt(t0.text, 7000) + "\n\n";
  } else {
    rules = "这是完整剧本的写法范本：整体结构、分集篇幅、场次密度、开头与结尾处理都按它来；情节必须来自本作品原著。";
    bodyText = "【模板节选】\n" + tplTextExcerpt(t0.text, 7000) + "\n\n";
  }
  return "\n\n" + head + "\n" + bodyText + "（禁止照抄模板的句子、人名、地名和情节。）\n" + rules;
}
/* 素材库页的模板库卡片 */
function renderTemplates(){
  var listEl = document.getElementById("tplList");
  var cntEl = document.getElementById("tplCount");
  var pathEl = document.getElementById("tplPathTxt");
  if(!listEl) return Promise.resolve();
  if(!window.xywx || !window.xywx.dbTplList){
    listEl.innerHTML = '<div class="tpl-empty">当前环境不支持模板库。</div>';
    return Promise.resolve();
  }
  listEl.innerHTML = '<div class="tpl-empty">读取中…</div>';
  return window.xywx.dbTplList().then(function(r){
    if(!r || !r.ok){
      listEl.innerHTML = '<div class="tpl-empty">模板库读取失败：' + tplEsc((r && r.error) || "未知错误") + '</div>';
      return;
    }
    TPL_FILES = (r.items || []);
    TPL_DIR = r.dir || "";
    TPL_LOADED = true;
    TPL_TEXT_CACHE = {};
    if(pathEl) pathEl.textContent = TPL_DIR || "未获取";
    if(cntEl) cntEl.textContent = TPL_FILES.length + " 个模板";
    if(!TPL_FILES.length){
      listEl.innerHTML = '<div class="tpl-empty">还没有模板：点右上「导入模板」选 txt / docx / doc；也可以直接把文件放进模板文件夹，文件名就是模板名。</div>';
    } else {
      var rows = TPL_FILES.map(function(it){
        var opts = [
          ["auto", "自动识别"],
          ["chapters", "按章节（前N章）"],
          ["series", "按集数（前N集）"],
          ["full", "全文模板"],
          ["outline", "剧情大纲"]
        ].map(function(o){
          return '<option value="' + o[0] + '"' + ((it.scope || "auto") === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join("");
        return '<div class="tpl-row">'
          + '<span class="tpl-name" title="' + tplEsc(it.name) + '">' + tplEsc(tplBaseName(it.name)) + '</span>'
          + '<span class="tpl-kind">' + tplEsc(tplKindLabel(it)) + '</span>'
          + '<span class="tpl-size">' + fmtSize(it.size) + '</span>'
          + '<select class="tpl-scope" data-name="' + tplEsc(it.name) + '">' + opts + '</select>'
          + '<span class="tpl-act"><button class="btn-ghost" data-act="preview" data-name="' + tplEsc(it.name) + '">预览</button>'
          + '<button class="btn-ghost" data-act="delete" data-name="' + tplEsc(it.name) + '">删除</button></span>'
          + '</div>';
      });
      listEl.innerHTML = rows.join("");
      bindTplListEvents();
    }
    tplRefreshSelectors();
  }).catch(function(e){
    listEl.innerHTML = '<div class="tpl-empty">模板库读取失败：' + tplEsc(e && e.message) + '</div>';
  });
}
function bindTplListEvents(){
  var listEl = document.getElementById("tplList");
  if(!listEl) return;
  var btns = listEl.querySelectorAll("button[data-act]");
  Array.prototype.forEach.call(btns, function(b){
    b.addEventListener("click", function(){
      var name = b.getAttribute("data-name"), act = b.getAttribute("data-act");
      if(act === "preview") previewTplFile(name);
      else if(act === "delete") deleteTplFile(name);
    });
  });
  var sels = listEl.querySelectorAll("select.tpl-scope");
  Array.prototype.forEach.call(sels, function(s){
    s.addEventListener("change", function(){
      var name = s.getAttribute("data-name"), scope = s.value;
      window.xywx.dbTplMetaSet({ name: name, scope: scope }).then(function(r){
        if(!r || !r.ok){ toast("模板类型保存失败"); return; }
        toast("已记为「" + tplKindLabel({ name: name, scope: scope, auto: "full", count: 0 }) + "」");
        renderTemplates();
      });
    });
  });
}
function previewTplFile(name){
  var box = document.getElementById("libPreview");
  var nameEl = document.getElementById("libPreviewName");
  var textEl = document.getElementById("libPreviewText");
  if(!box || !textEl) return;
  if(nameEl) nameEl.textContent = "模板：" + tplBaseName(name) + "（" + tplKindLabel(tplFind(name) || {}) + "）";
  textEl.textContent = "读取中…";
  box.style.display = "";
  window.xywx.dbTplRead(name).then(function(r){
    if(!r || !r.ok){ textEl.textContent = "读取失败：" + ((r && r.error) || "未知错误"); return; }
    textEl.textContent = String(r.text || "").slice(0, 12000) + (String(r.text || "").length > 12000 ? "\n\n（预览只显示前 12000 字，全文共 " + String(r.text || "").length + " 字）" : "");
  });
}
function deleteTplFile(name){
  if(!confirm("删除模板「" + tplBaseName(name) + "」？\n文件会移到 模板库\\.已删除\\ 里，不会立刻消失。")) return;
  window.xywx.dbTplDelete(name).then(function(r){
    if(!r || !r.ok){ toast("删除失败：" + ((r && r.error) || "")); return; }
    toast("已删除（可在 模板库\\.已删除 里找回）");
    TPL_TEXT_CACHE = {};
    renderTemplates();
  });
}
function tplFillSelect(sel, current){
  if(!sel) return;
  var opts = ['<option value="">不使用模板</option>'];
  TPL_FILES.forEach(function(it){
    opts.push('<option value="' + tplEsc(it.name) + '">' + tplEsc(tplBaseName(it.name)) + '（' + tplEsc(tplKindLabel(it)) + '）</option>');
  });
  sel.innerHTML = opts.join("");
  sel.value = current || "";
  if(sel.value !== (current || "")) sel.value = "";
}
function tplRefreshSelectors(){
  var w = getEdWork();
  var selA = document.getElementById("aiFlowTplSel");
  var curA = selA ? selA.value : "";
  if(w && w.aiPlan && w.aiPlan.tpl !== undefined) curA = w.aiPlan.tpl || "";
  tplFillSelect(selA, curA);
  var infoA = document.getElementById("aiFlowTplInfo");
  if(infoA) infoA.textContent = tplInfoText(selA ? selA.value : "");
  if(selA && selA.value !== (curA || "") && w && w.aiPlan){ w.aiPlan.tpl = selA.value; }
  var selB = document.getElementById("ipTplSel");
  var curB = selB ? selB.value : "";
  if(w && w.ipAdapt && w.ipAdapt.tpl !== undefined) curB = w.ipAdapt.tpl || "";
  tplFillSelect(selB, curB);
  var infoB = document.getElementById("ipTplInfo");
  if(infoB) infoB.textContent = selB && selB.value ? tplInfoText(selB.value) : "不套模板：按内置剧本格式生成";
}
/* 创作助手：把下拉里的模板读进 AI_FLOW_TPL（生成前调用，同步函数读缓存） */
function aiFlowTplSync(){
  var sel = document.getElementById("aiFlowTplSel");
  var name = sel ? sel.value : "";
  var info = document.getElementById("aiFlowTplInfo");
  if(info) info.textContent = tplInfoText(name);
  return tplLoadText(name).then(function(t0){ AI_FLOW_TPL = t0; });
}
function aiFlowTplChanged(){
  var sel = document.getElementById("aiFlowTplSel");
  var name = sel ? sel.value : "";
  var w = getEdWork();
  if(w){ var p0 = aiFlowPlan(); if(p0){ p0.tpl = name; persist(); } }
  return aiFlowTplSync();
}
/* IP 弹窗：模板选择写回改编参数 */
function ipTplChanged(){
  var sel = document.getElementById("ipTplSel");
  var name = sel ? sel.value : "";
  var info = document.getElementById("ipTplInfo");
  if(info) info.textContent = name ? tplInfoText(name) : "不套模板：按内置剧本格式生成";
  var p0 = ipPlan();
  if(p0){ p0.tpl = name; persist(); }
}

/* 判断是不是「服务端 110 秒执行超时 / 502」这类失败：这种失败换小一点的分段还能接着写 */
function aiFlowIsTimeoutErr(msg){
  var t = String(msg || "");
  return /执行超时|超时|timed?\s*out|timeout|502|WORKBUDDY_FAILED|AbortError/i.test(t);
}
/* 用户在「选题」里写的创作想法是本次生成的最高优先级要求：
   旧设定 / 大纲里被它否掉的东西必须真删，不能“保守保留” */
function aiFlowTopicReq(p){
  var idea = "", sel = "";
  var el = document.getElementById("aiFlowIdeaText");
  if(el && el.value && el.value.trim()) idea = el.value.trim();
  if(p && p.topic){
    if(!idea && p.topic.idea) idea = String(p.topic.idea).trim();
    if(p.topic.selected) sel = String(p.topic.selected).trim();
  }
  if(!idea && !sel) return "";
  var selAt = (p && p.topic && p.topic.selectedAt) || 0;
  var ideaAt = (p && p.topic && p.topic.ideaAt) || 0;
  var lines = [];
  lines.push("【用户选题要求（最高优先级，最新一次）】");
  if(sel) lines.push("已选定的选题方向：" + sel);
  if(idea) lines.push("用户创作想法 / 手改要求：" + idea);
  lines.push("");
  lines.push("上面是用户定下的题目，优先级高于后面所有旧内容：");
  if(sel && idea){
    if(ideaAt > selAt){
      lines.push("· 创作想法是用户最新一次的手改要求，必须照它改；但故事仍然是「" + sel + "」这个方向的故事，不许换成别的方向，也不许换成人设/背景相似的近邻方向。");
    }else{
      lines.push("· 「" + sel + "」是用户刚选定的方向，本次必须写这个方向；创作想法只作补充，和它冲突时以选题方向为准。");
    }
  }else if(sel){
    lines.push("· 本次必须写「" + sel + "」这个方向：主要人物、身份关系、核心冲突、世界背景都要落在它上面。");
  }else{
    lines.push("· 本次必须按上面的创作想法来写，不许跑题。");
  }
  lines.push("· 不许改用选题列表里的其它方向（别的行、别的卡片），也不许把几个方向混在一起。");
  lines.push("· 参考例文只借写法、结构和节奏，不许把例文里的世界观、行业、人物关系、桥段原样搬过来；写出来的背景人物若和例文高度雷同，就是照抄，必须重写。");
  lines.push("· 它要求取消、删掉、不要的设定（人物、金手指、桥段、身份、情节、世界观机制），必须真的删掉：不许保留、不许换个名字或换个说法留下来、不许在别处再出现。");
  lines.push("· 它和【作品设定】【作品大纲】【细纲】任何一处冲突，一律按它改；它新提出的要求必须落进本次输出。");
  lines.push("");
  return lines.join("\n");
}
/* ===== 中文成稿兜底清理（v0.6.38）=====
   本地模型偶尔会在中文里塞英文单词（trigger / hook / plot / CEO），或者用 ** 加粗，
   以前这些会原样落进设定、细纲和正文。这里统一过一遍：
   ① 去掉 Markdown 记号（** __ ~~ 反引号 # 标题井号 - 列表符）；
   ② 常见英文写作词按词表换成中文（trigger→触发、hook→钩子…）；
   ③ 仍残留的英文词直接删掉，并收拾多余空格与重复标点。 */
var ZH_WORD_MAP = [
  ["worldbuilding", "世界观"], ["foreshadowing", "铺垫"], ["cliffhanger", "悬念"],
  ["storyline", "故事线"], ["protagonist", "主角"], ["antagonist", "反派"],
  ["characters", "人物"], ["subplot", "支线"], ["dialogue", "对白"],
  ["suspense", "悬念"], ["conflict", "冲突"], ["flashback", "闪回"],
  ["logline", "一句话卖点"], ["trigger", "触发"], ["triggers", "触发"],
  ["pacing", "节奏"], ["beats", "节点"], ["beat", "节点"],
  ["plot", "情节"], ["twist", "反转"], ["climax", "高潮"],
  ["arc", "主线"], ["setting", "设定"], ["character", "人物"],
  ["ending", "结局"], ["trope", "套路"], ["hooks", "钩子"], ["hook", "钩子"],
  ["scene", "场景"], ["mood", "氛围"], ["tone", "基调"], ["emo", "情绪"],
  ["pitch", "卖点"], ["boss", "老板"], ["ceo", "总裁"], ["ppt", "幻灯片"],
  ["pdf", "文件"], ["app", "应用"], ["vip", "贵宾"], ["gps", "导航"],
  ["dna", "基因"], ["kpi", "指标"], ["hr", "人事"], ["ok", "好"],
  ["her", "她"], ["him", "他"], ["his", "他的"], ["she", "她"], ["he", "他"],
  ["they", "他们"], ["them", "他们"], ["and", "和"], ["but", "但"], ["very", "很"]
];
function zhClean(t){
  var s = String(t || "");
  if(!s) return s;
  /* ① Markdown 记号 */
  s = s.replace(/\*\*/g, "").replace(/__/g, "").replace(/~~/g, "").replace(/`/g, "");
  s = s.split("\n").map(function(ln){
    var l = ln.replace(/^[ \t]*#{1,6}[ \t]*/, "");
    if(/^[ \t]*[-*+][ \t]+/.test(l)) l = l.replace(/^[ \t]*[-*+][ \t]+/, "");
    return l;
  }).join("\n");
  /* ② 常见英文词换中文（不区分大小写，按整词匹配） */
  ZH_WORD_MAP.forEach(function(pair){
    s = s.replace(new RegExp("\\b" + pair[0] + "\\b", "gi"), pair[1]);
  });
  /* ③ 残留英文词（2 个字母以上）直接删；单个字母、1V1 这类混排保留 */
  s = s.replace(/[A-Za-z]{2,12}/g, "");
  /* 收拾空格与重复标点 */
  s = s.replace(/[ \t]{2,}/g, " ");
  s = s.replace(/([\u4e00-\u9fa5，。！？、；：“”‘’（）《》—…])[ \t]+([\u4e00-\u9fa5，。！？、；：“”‘’（）《》—…])/g, "$1$2");
  s = s.replace(/^[ \t]+|[ \t]+$/gm, "");
  s = s.replace(/，\s*，/g, "，").replace(/。\s*。/g, "。").replace(/^\s+/, "");
  return s;
}
function aiFlowBuildBase(p, opts){
  opts = opts || {};
  var w0 = getEdWork();
  var g0 = w0 ? aiFlowCollectRelated(w0) : null;
  var setting = (g0 && (g0.setting || g0.newSetting)) || (p && p.setting) || "";
  var outline = (g0 && (g0.outline || g0.newOutline)) || (p && p.outline) || "";
  var detail = (g0 && (g0.detail || g0.newDetail)) || (p && p.detail) || "";
  var parts = [];
  var topicReq0 = aiFlowTopicReq(p);
  if(topicReq0) parts.push(topicReq0);
  if(setting.trim()) parts.push("【作品设定（当前最新）】\n" + setting.trim());
  if(outline.trim()) parts.push("【作品大纲（当前最新）】\n" + outline.trim());
  if(detail.trim()){
    var d = detail.trim();
    if(d.length > 12000) d = d.slice(0, 12000) + "\n（细纲后文略）";
    parts.push("【细纲（当前最新）】\n" + d);
  }
  if(opts.body !== false){
    var body = aiFlowLatestBodyText(getEdWork(), opts.bodyBudget || aiFlowBodyBudget(setting, outline, detail));
    if(body) parts.push(body);
  }
  if(AI_FLOW_LIB_STYLE) parts.push(AI_FLOW_LIB_STYLE);
  if(AI_FLOW_PERSONAL_STYLE) parts.push(AI_FLOW_PERSONAL_STYLE);
  parts.push("【语言与符号（硬性）】整篇只用中文写：不许出现英文单词、英文缩写（trigger、hook、plot、CEO、PPT 这类一律换成中文说法；人名、地名、专有名词也写成中文）。不许用 **、__、##、- 这类 Markdown 记号做加粗或标题，要强调就用中文标点或直接叙述。写完自查一遍：正文里不该有一个英文字母。");
  parts.push("【硬性规矩·自报字数】不许写「只答了四个字：……」「说了三个字：……」这类句子——要写台词就直接写台词，不要替读者数字数。万一必须保留这种写法，数字必须和引号里的实际字数完全一致（引号里几个字就写几个字，标点不计）。");
  parts.push(aiFlowModeRule(p));
  /* 短篇：把「预估字数」告诉 AI，让它据此规划章节数，避免章数过多或过少 */
  if(edType === "short"){
    var twBase = parseInt((p && (p.targetWords || p.shortTotal)) || 0, 10);
    if(twBase > 0){
      var perCh = aiFlowShortChapterChars(p);
      var chN = Math.max(1, Math.round(twBase / perCh));
      parts.push("【目标篇幅】这是短篇小说，正文目标约 " + twBase + " 字（只算正文，不含设定、大纲、细纲和导语），每章约 " + perCh + " 字（约 " + chN + " 章）。设定、大纲、细纲的章节数量必须与这个量级匹配：既不要按长篇铺开写成十几二十章，也不要压缩成一两章；每章按 " + perCh + " 字左右来安排，单章不要明显超出这个字数。这必须是一篇写完的完整故事：开头、发展、转折、高潮、结局都要在目标字数内写完，最后必须落到明确结局（人物目标有结果、核心矛盾有答案），不许停在半截，也不许用悬念或「未完待续」收尾。");
    }
  }
  /* 长篇：把「预计完本字数（万）」「预计章节」告诉 AI，设定/大纲/支线按这个总篇幅铺 */
  if(edType === "novel"){
    var twNovel = parseFloat((p && p.totalWords) || 0) || 100;
    var perChN = parseInt((p && p.charsPerChapter) || 0, 10) || 2000;
    var inferredCh = Math.max(1, Math.round(twNovel * 10000 / perChN));
    var totalChN = parseInt((p && p.totalCh) || 0, 10);
    if(!(totalChN > 0)) totalChN = inferredCh;
    parts.push("【目标篇幅】这是长篇小说，正文预计完本约 " + twNovel + " 万字（只算正文，不含设定、大纲、细纲），每章约 " + perChN + " 字，全书共 " + totalChN + " 章（按字数推算约 " + inferredCh + " 章）。设定里的人物数量、势力阵营、主线阶段和支线安排，都要撑得起 " + totalChN + " 章、" + twNovel + " 万字的容量：主线分阶段贯穿到最后一章，主要支线有起有收，不要写成短篇的单线结构，也不要把后面卷的情节提前在开头用完。无论本次只生成其中哪一段章节，这段都不是全书结局：主线和核心矛盾要延续到后面的章节，不许在这一段里把故事写完、收束结局。");
  }
  /* 世界观一致性：防止仙侠/古代题材冒出屏幕、手机、二维码这类现代物件（用户实测踩过） */
  parts.push("【世界观一致性（硬性）】这个世界的器物、称谓、制度必须自洽，写完一句先自查：这句话里的东西，这个世界有吗？没有就换成这个世界有的。\n"
    + "· 设定是仙侠 / 修真 / 古代 / 江湖 / 王朝 / 异世等非现代世界：禁止出现屏幕、手机、电脑、二维码、扫码、身份证、短信、APP、微信、网络、联网、数据库、系统提示、监控、电梯、汽车、飞机、空调、密码、打印、快递、外卖、直播这类现代科技与现代生活物件；也不要用「刷了一下」「跳出一行字」「记录在案」这种现代说法。\n"
    + "· 查人、验身份、核对编号，要写成这个世界成立的方式：翻宗门名册 / 请出旧谱、验玉牒上的灵光与道纹、问执事长老、神识探查、卜算问卦、对暗号切口。\n"
    + "· 设定是都市 / 现代：也不能出现与年代、职业、身份矛盾的器物和制度（比如八十年代开直播、古代人用电梯）。\n"
    + "· 器物、货币、招式、称谓、官职称呼前后统一：这章是灵石，下章不能变金币；这章叫掌门，下章不能变宗主还不解释。\n"
    + "· 信息合理：人物只能知道自己能知道的事，不许凭空冒出设定里没有的人物、宝物、前情；每个人的行动都要有因果和动机。");
  parts.push(aiFlowChannelRule(p && p.channel));
  var ex = aiFlowExamplesText();
  if(ex) parts.push("【参考例文】\n" + ex + "\n（例文来自另一个设定和题材：只借鉴其写法、结构、节奏与情绪曲线；例文里的器物、职业、场景、称谓必须换成当前世界观里成立的对应物，尤其不许把例文里的现代物件（屏幕、手机、二维码、微信等）搬进仙侠 / 古代 / 异世设定。禁止复制或照搬例文中的句子）");
  var __exParas = (edType !== "drama") ? aiFlowExampleParas() : [];
  var __emap = aiFlowExampleMap(p);
  if(__emap) parts.push(__emap);
  if(edType === "short" && __exParas.length >= 3){
    var __modeT = (p && p.mode) || aiFlowMode || "original";
    if(__modeT !== "original"){
      var __perSecT = Math.max(200, aiFlowShortChapterChars(p));
      var __twT = parseInt((p && (p.targetWords || p.shortTotal)) || 0, 10) || 8000;
      var __secsT = Math.max(2, Math.min(40, Math.round(__twT / __perSecT)));
      var __eachT = Math.max(1, Math.round(__exParas.length / __secsT));
      parts.push("【" + (__modeT === "exact" ? "1:1 对照规矩" : "高仿对照规矩") + "（硬性）】参考例文共 " + __exParas.length + " 段，本次正文 " + __secsT + " 节，平均每节约对应例文 " + __eachT + " 段。"
        + "必须按例文的段落顺序一一往下走：例文这一段在做什么（开场 / 对话 / 动作 / 转折 / 钩子），你这一节就做同一件事；"
        + "不许跳段、不许把两三段挤成一句话带过、不许自己加例文里没有的桥段、不许把例文后面段落的情节提前挪上来。"
        + "段落长短照例文的节奏来：例文那段只有一句话就写成一句话，例文那段长你就写长，不要统一拉平。");
    }
  }
  var tplBlock = aiFlowTplBlock();
  if(tplBlock) parts.push(tplBlock);
  return parts.join("\n\n");
}
/* 短篇正文：把模型返回的「导语 + 正文」拆开（兼容模型没按格式输出时全部当正文） */
function aiFlowSplitIntro(raw){
  var s = String(raw || "").trim();
  var m = s.match(/【\s*导语\s*】([\s\S]*?)【\s*正文\s*】/);
  if(!m) return { intro: "", body: s };
  var intro = m[1].trim();
  var body = s.replace(m[0], "").replace(/【\s*导语\s*】/g, "").replace(/【\s*正文\s*】/g, "").trim();
  return { intro: intro, body: body };
}
/* 按提示词长度给输出预算：短提示 8192，长提示（多章细纲 / 大章正文）给到 16384 */
function aiFlowOutTokens(usr){
  var n = String(usr || "").length;
  if(n > 3000) return 16384;
  return 8192;
}
async function aiFlowGenerate(stepLabel, sys, usr){
  await refreshAiFlowPersonalStyle();
  var cfg = aiCfgFromPanel();
  if(!cfg || !cfg.baseUrl){ aiFlowStatus("请先到「设置 → AI 写作」配置接口地址", true); return null; }
  if(!cfg.model){ aiFlowStatus("模型名为空：请到设置里选中服务并点「测试连接」", true); return null; }
  if(!window.xywx || !window.xywx.aiChat){ aiFlowStatus("当前环境不支持 AI 写作", true); return null; }
  var p = aiFlowPlan();
  var mode = (p && p.mode) || aiFlowMode || "original";
  if(mode !== "original" && (!p || !p.examples || !p.examples.length)){
    aiFlowStatus("「高仿 / 1:1 高仿」模式需要先上传参考例文，请先在顶部例文区上传", true);
    return null;
  }
  aiFlowGenBusy = true;
  aiFlowStatus(stepLabel + "中…");
  try{ aiBusyCardStart(true); }catch(eB0){}
  try {
    var r = await aiChatOnce(cfg, sys, usr, aiFlowOutTokens(usr));
    if(!r || !r.ok) throw new Error((r && r.error) || "请求失败");
    var out = zhClean(String(r.text || "").trim());
    if(!out){
      aiFlowGenBusy = false;
      var why = "模型没有返回正文";
      if(r.finishReason === "length") why = "输出预算被用完了（模型先把 token 花在思考上，正文没写出来）";
      else if(r.reasoningChars > 0) why = "模型只输出了思考过程 " + r.reasoningChars + " 字，正文是空的";
      aiFlowStatus(stepLabel + "失败：" + why + "。请重试，或把「本次生成章数」调小一点再生成。", true);
      return null;
    }
    aiFlowGenBusy = false;
    aiFlowStatus("生成完成，内容已填入（以最新内容为准，可继续修改或重新生成）");
    return out;
  } catch(e){
    aiFlowGenBusy = false;
    aiFlowStatus(stepLabel + "失败：" + e.message, true);
    return null;
  }
}
document.getElementById("aiFlowGenSetting").addEventListener("click", async function(){
  if(aiGenVeryBusy()){
    if(aiGenQueueAdd("setting")){ toast("正在生成中：已把《" + ((getEdWork() || {}).title || "") + "》的设定排进队列，前一本书写完后自动开始"); }
    else { toast("这本的设定已经在排队了，等前面的任务跑完"); }
    return;
  }
  aiGenHoldStart();
  aiFlowPullRelated();
  saveAiFlowPlan();
  var p = aiFlowPlan();
  if(!p) return;
  var w = getEdWork();
  var kind = edType === "novel" ? "长篇小说" : edType === "drama" ? "短剧剧本" : "短篇小说";
  /* 选题要求由 aiFlowBuildBase 统一放在最前面（见 aiFlowTopicReq），这里不再重复拼 */
  var topicPart = "";
  await aiFlowTplSync();
  var base = aiFlowBuildBase(p);
  var epsSet = (edType === "drama") ? (parseInt(p.episodes, 10) || 60) : 0;
  var charsSet = parseInt(document.getElementById("aiFlowChars").value, 10) || (p.charsPerChapter || 2000);
  var res = await aiFlowGenerate("AI 生成设定",
    "你是资深" + kind + "策划，擅长构建世界观、人物体系与核心规则。只输出设定正文，不要多余说明，禁止照搬例文语句。",
    topicPart + base + "\n\n请为《" + w.title + "》更新完善作品设定，包含：1）故事背景/世界观 2）主要人物（姓名、身份、性格、目标）3）核心设定（金手指/特殊规则/悬念钩子）4）写作注意事项（视角、基调）。**要求：输出一份完整、干净的设定，不是在旧文本上缝补。旧设定里没被【用户选题要求】否掉的部分可以沿用；被它否掉的人物、金手指、桥段必须整段删掉——名字、伏笔、影子都不留，不许换个说法塞回来。用户手改过的其它内容要保留。分节输出：**"
    + (edType === "drama" ? "\n\n【体量要求】本剧共 " + epsSet + " 集，每集约 " + charsSet + " 字（合计约 " + (epsSet * charsSet) + " 字）：人物数量、支线和冲突层级按这个体量铺，不要按单本小说的容量写。" : ""));
  if(res){
    p.setting = res;
    document.getElementById("aiFlowSettingText").value = res;
    var nmS = aiFlowWriteNewChapter(w, "设定", res);
    persist();
    aiFlowStatus("已写入作品相关新" + UZD() + "「" + nmS + "」");
    toast("已写入「" + nmS + "」");
  }
});
document.getElementById("aiFlowGenOutline").addEventListener("click", async function(){
  if(aiGenVeryBusy()){
    if(aiGenQueueAdd("outline")){ toast("正在生成中：已把《" + ((getEdWork() || {}).title || "") + "》的大纲排进队列，前一本书写完后自动开始"); }
    else { toast("这本的大纲已经在排队了，等前面的任务跑完"); }
    return;
  }
  aiGenHoldStart();
  aiFlowPullRelated();
  saveAiFlowPlan();
  var p = aiFlowPlan();
  if(!p) return;
  var w = getEdWork();
  await aiFlowTplSync();
  var base = aiFlowBuildBase(p);
  var kind = edType === "novel" ? "长篇小说" : edType === "drama" ? "短剧剧本" : "短篇小说";
  var res = await aiFlowGenerate("AI 生成大纲",
    "你是资深" + kind + "编剧/作者。只输出大纲正文，不要多余说明，禁止照搬例文语句。",
    base
      + (edType === "drama" ? "\n\n【集数要求】全剧共 " + (parseInt(p.episodes, 10) || 60) + " 集：大纲必须正好排 " + (parseInt(p.episodes, 10) || 60) + " 集，一集一条、一集不漏，不许合并几集写一条，也不许多排。" : "")
      + (edType === "drama" && ((p.mode || aiFlowMode) !== "original") ? "\n\n【剧本 1:1 对照要求】大纲的总集数、每集的功能位置（第几集起冲突、第几集反转、第几集收钩子）和事件先后顺序，必须与上面参考剧本分集骨架一一对应；只换人名、身份和具体信息，禁止另编骨架里没有的主线事件。" : "")
      + (edType === "drama"
        ? "\n\n请根据设定与参考例文，为《" + w.title + "》排第 1 集到第 " + (parseInt(p.episodes, 10) || 60) + " 集的分集大纲：一集一行，格式必须是「第1集：核心事件（一句话，含冲突）｜钩子：本集结尾留下什么悬念」，一直写到第" + (parseInt(p.episodes, 10) || 60) + "集。前 3 集开场即冲突，每集结尾都要有钩子。直接输出："
        : "\n\n请根据设定与参考例文，为《" + w.title + "》创作全书大纲：按故事发展阶段分节（开端→发展→高潮→结局），每节说明核心事件、人物转变与悬念安排。" + (edType === "short" ? "短篇控制在 5 个阶段以内，整体紧凑。" : "") + "直接输出："));
  if(res){
    p.outline = res;
    document.getElementById("aiFlowOutlineText").value = res;
    var nmO = aiFlowWriteNewChapter(w, "大纲", res);
    persist();
    aiFlowStatus("已写入作品相关新" + UZD() + "「" + nmO + "」");
    toast("已写入「" + nmO + "」");
  }
});
document.getElementById("aiFlowGenDetail").addEventListener("click", async function(){
  if(aiGenVeryBusy()){
    if(aiGenQueueAdd("detail")){ toast("正在生成中：已把《" + ((getEdWork() || {}).title || "") + "》的细纲排进队列，前一本书写完后自动开始"); }
    else { toast("这本的细纲已经在排队了，等前面的任务跑完"); }
    return;
  }
  aiGenHoldStart();
  aiFlowPullRelated();
  saveAiFlowPlan();
  var p = aiFlowPlan();
  if(!p) return;
  var w = getEdWork();
  var b = aiFlowDetailBounds(w);
  var pr = b.progress;
  await aiFlowTplSync();
  var base = aiFlowBuildBase(p);
  var kind = edType === "novel" ? "长篇小说" : edType === "drama" ? "短剧剧本" : "短篇小说";
  var progressLines = pr.rows.length
    ? pr.rows.map(function(r){
        var st = r.len === 0
          ? "空白，还没开始"
          : (r.len < pr.target * 0.6 ? "只写了 " + r.len + " 字，明显没写完" : "已完成（" + r.len + " 字）");
        return "第" + r.no + "章：" + st;
      }).join("\n")
    : "（还没有正文）";
  var startRow = null;
  pr.rows.forEach(function(r){ if(r.no === b.start) startRow = r; });
  var halfNote = "";
  if(startRow && startRow.len > 0){
    halfNote = "\n【关键】第 " + b.start + " 章已经写了 " + startRow.len + " 字但没写完（内容在下面的【已写正文】里）。第 " + b.start + " 章的细纲要基于这半章已经发生的情节往后推进，把这一章补完整，不要重写已经发生的内容、也不要跳过这半章；然后依次排第 " + (b.start + 1) + " 章到第 " + b.end + " 章。";
  }else if(startRow && startRow.len === 0){
    halfNote = "\n【关键】第 " + b.start + " 章目前是空白，直接从这一章开始排细纲。";
  }
  var refEpBlock = "";
  if(edType === "drama" && ((p.mode || aiFlowMode) !== "original")){
    refEpBlock = ipRefEpisodesBlock(p.examples, b.start, b.end, 3000, 16000);
    if(refEpBlock) refEpBlock = "\n\n【参考剧本·对应集（1:1 对照母本）】\n" + refEpBlock + "\n**每集细纲必须与参考对应集一一对应：场次数量、事件顺序、冲突层级、结尾钩子都照它走，只替换人名与具体信息，不许另编参考里没有的事件。**\n";
  }
  var shortEndBlock = (edType === "short")
    ? ("\n【短篇要写完】这是完整的一篇短篇小说：第 " + b.end + " " + UZ() + "必须是结局" + UZ() + "，把主线收掉——人物的目标要有结果、核心矛盾要有答案，最后一" + UZ() + "不要留续集钩子或悬念。\n") : "";
  var novelRangeBlock = "";
  if(edType === "novel"){
    var _tw = parseFloat((p && p.totalWords) || 0) || 100;
    var _pc = parseInt((p && p.charsPerChapter) || 0, 10) || 2000;
    var _tc = parseInt((p && p.totalCh) || 0, 10);
    if(!(_tc > 0)) _tc = Math.max(1, Math.round(_tw * 10000 / _pc));
    var restFrom = b.end + 1;
    novelRangeBlock = "\n【长篇分段推进】全书共 " + _tc + " 章，本次只排第 " + b.start + " 到第 " + b.end + " 章" + (restFrom <= _tc ? "（后面还有第 " + restFrom + " 到第 " + _tc + " 章）" : "") + "。这批章节只是长篇里的一段推进，不是结局：核心矛盾和主线悬念要留到后面章节继续展开，不许在第 " + b.end + " 章把主线收掉、写成大结局或完结，也不要把后面卷的情节提前用完。\n";
  }
  var res = await aiFlowGenerate("AI 生成细纲",
    "你是资深" + kind + "编剧/作者。只输出每章细纲，禁止照搬例文语句，不要多余说明。",
    base + refEpBlock + novelRangeBlock + shortEndBlock + "\n\n请为《" + w.title + "》创作第 " + b.start + " " + UZ() + "到第 " + b.end + " " + UZ() + "的细纲（共 " + (b.end - b.start + 1) + " " + UZ() + "）。\n【已有正文进度】\n" + progressLines + halfNote + "\n**必须按以下格式输出，每" + UZ() + "单独一段，" + UZ() + "号从第 " + b.start + " " + UZ() + "连续写到第 " + b.end + " " + UZ() + "，不要从第 1 " + UZ() + "重新编号**：\n【第" + b.start + UZ() + "】本" + UZ() + "核心事件……\n【第" + (b.start + 1) + UZ() + "】本" + UZ() + "核心事件……\n每" + UZ() + "细纲 60~120 字，包含：本" + UZ() + "要推进的事件、冲突或反转、出场人物与目的、结尾钩子。直接输出：");
  if(res){
    p.detail = res;
    document.getElementById("aiFlowDetailText").value = res;
    var nmD = aiFlowWriteNewChapter(w, "细纲", res, "（新）细纲（" + b.start + "-" + b.end + "）");
    persist();
    aiFlowStatus("已写入作品相关新" + UZD() + "「" + nmD + "」（第 " + b.start + "-" + b.end + " " + UZ() + "）");
    toast("已写入「" + nmD + "」");
  }
});
/* ===== 正文生成：长篇/短剧逐章生成（每章字数可中途改）；短篇按正文字数一次生成 ===== */
/* 卷序号：第 2 卷 → 第二卷（超过 20 直接写数字） */
function aiFlowCnNumber(n){
  var d = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
  if(n >= 0 && n <= 10) return d[n];
  if(n > 10 && n < 20) return "十" + d[n - 10];
  return String(n);
}

/* 现代词检测：古风/仙侠世界里出现屏幕、手机这类词，多半是模型串味 */
var AI_ANACHRO_WORDS = ["屏幕", "手机", "电脑", "二维码", "扫码", "身份证", "短信", "APP", "app", "微信", "网络", "联网", "数据库", "系统提示", "监控", "电梯", "汽车", "飞机", "空调", "WiFi", "wifi", "密码", "打印", "快递", "外卖", "直播", "视频通话"];
function aiFlowLooksAncient(text){
  return /宗门|修真|修仙|仙门|灵石|仙丹|丹药|法术|修士|掌门|长老|师门|王朝|皇帝|太子|王爷|侯爷|江湖|侠客|镖局|衙门|府尹|县令|妖族|魔族|神族|仙尊|道人|道观/.test(String(text || ""));
}
function aiFlowFindAnachronism(text){
  var t = String(text || "");
  if(!aiFlowLooksAncient(t)) return [];
  var hits = [];
  AI_ANACHRO_WORDS.forEach(function(w){ if(t.indexOf(w) >= 0 && hits.indexOf(w) < 0) hits.push(w); });
  return hits;
}

/* 短篇写章节：同名章节如果是空的就写进去，已经有内容就新建「同名（2）」，避免覆盖上一稿 */
function aiFlowPutChapter(vol, baseTitle, content){
  if(!vol) return null;
  try{ content = scFixText(content).text; }catch(eSC2){}
  if(!vol.chapters) vol.chapters = [];
  var same = [], blank = null;
  vol.chapters.forEach(function(ch){
    var t = String(ch.title || "").trim();
    if(t === baseTitle || t.indexOf(baseTitle + "（") === 0){
      same.push(ch);
      if(!blank && !stripTags(ch.content || "").trim()) blank = ch;
    }
  });
  var target = blank, title = baseTitle;
  if(!target){
    if(same.length) title = baseTitle + "（" + (same.length + 1) + "）";
    target = { id: "c" + Date.now() + Math.random().toString(36).slice(2, 6), title: title, content: "", words: 0 };
    if(baseTitle === "导语") vol.chapters.unshift(target); else vol.chapters.push(target);
  }
  target.content = content;
  target.words = countText(stripTags(content));
  target.__fmt = true;
  return target;
}

/* 短篇正文：把「1 正文……」这种序号和正文挤在同一行的，拆成序号单独一段。
   模型经常把分节序号写在段首，这里统一成「序号独占一段、正文另起一段」。 */
function aiFlowSplitNumberLines(t){
  var s = String(t || "").replace(/\r\n/g, "\n");
  if(!s) return s;
  var unit = "年月日号世纪岁个名位条次点分秒块元角米斤人天周届期级章节页行字倍";
  var out = [];
  s.split("\n").forEach(function(ln){
    var line = ln.replace(/[ \t]+$/g, "");
    var m = line.match(/^([0-9]{1,3})[ \t]*[.．、,，:：)）]?[ \t]+(\S.*)$/);
    if(!m) m = line.match(/^([0-9]{1,3})[.．、)）][ \t]*(\S.*)$/);
    if(!m){ out.push(ln); return; }
    var num = parseInt(m[1], 10), rest = m[2];
    var plain = stripTags(rest).replace(/\s/g, "");
    if(!num || num > 200){ out.push(ln); return; }
    if(unit.indexOf(plain.charAt(0)) >= 0){ out.push(ln); return; }
    if(plain.length < 8){ out.push(ln); return; }
    out.push(String(num));
    out.push("");
    out.push(rest.trim());
  });
  return out.join("\n");
}

/* 短篇正文分节：数一数已经有几处节号（「第X章」「1、」「一、」都算） */
function aiFlowSectionCount(t){
  var lines = String(t || "").replace(/\r\n/g, "\n").split("\n");
  var n = 0;
  for(var i = 0; i < lines.length; i++){
    var s = lines[i].replace(/^\s+|\s+$/g, "");
    if(!s) continue;
    if(/^第\s*[一二三四五六七八九十百零两0-9]{1,4}\s*[章节回]\s*$/.test(s)) n++;
    else if(/^[0-9]{1,3}\s*[、.．]?$/.test(s)) n++;
    else if(/^[（(]?\s*[一二三四五六七八九十]{1,3}\s*[）)、.．]\s*$/.test(s)) n++;
  }
  return n;
}
/* 短篇整篇正文没有任何节号时，按字数均分插入「1、」「2、」「3、」 */
function aiFlowShortSections(t, want){
  var s = String(t || "").replace(/\r\n/g, "\n");
  if(!s.trim()) return s;
  if(aiFlowSectionCount(s) >= 2) return s;
  var paras = [], buf = [];
  s.split("\n").forEach(function(ln){
    if(ln.trim()) buf.push(ln);
    else { if(buf.length){ paras.push(buf.join("\n")); buf = []; } }
  });
  if(buf.length) paras.push(buf.join("\n"));
  if(paras.length < 6) return s;
  var lens = paras.map(function(x){ return countText(stripTags(x)); });
  var totalLen = lens.reduce(function(x, y){ return x + y; }, 0);
  if(totalLen < 1000) return s;
  var n = (want && want >= 2 && want <= 20) ? want : Math.max(3, Math.min(12, Math.round(totalLen / 1200)));
  n = Math.min(n, Math.floor(paras.length / 3));
  if(n < 2) return s;
  var per = totalLen / n;
  var out = [], acc = 0, sec = 1;
  out.push("1、");
  out.push("");
  for(var i = 0; i < paras.length; i++){
    out.push(paras[i]);
    out.push("");
    acc += lens[i];
    if(sec < n && acc >= per * sec && (paras.length - i - 1) >= (n - sec) * 2){
      sec++;
      out.push(sec + "、");
      out.push("");
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
}

/* v0.6.34：把整篇正文按「目标节数」重排——模型自己分节乱、节数不对时，一律按字数均分重排 */
/* v0.6.35：取上文最后几句原文当「衔接锚点」，续写必须从这句往下接 */
function aiFlowTailAnchor(t, n){
  var s = String(t || "").replace(/\r\n/g, "\n").trim();
  if(!s) return "";
  var sents = s.match(/[^。！？!?…\n]*[。！？!?…]+[”』"』」]?|[^。！？!?…\n]+$/g) || [];
  sents = sents.map(function(x){ return x.trim(); }).filter(Boolean);
  if(!sents.length) return s.slice(-240);
  var take = Math.max(1, n || 3);
  var out = sents.slice(-take).join("");
  while(out.length > 320 && sents.length > 2){
    sents = sents.slice(1);
    out = sents.slice(-take).join("");
  }
  return out.length > 320 ? out.slice(-320) : out;
}
function aiFlowShortChopLong(p, max){
  var out = [], rest = String(p || "");
  var guard = 0;
  while(rest && countText(stripTags(rest)) > max && guard++ < 200){
    var len = countText(stripTags(rest)) || 1;
    var cut = Math.max(80, Math.floor(rest.length * max / len));
    var idx = -1, m;
    var re = /[。！？…]/g;
    while((m = re.exec(rest))){
      if(m.index >= cut && m.index <= cut + 240){ idx = m.index; break; }
    }
    if(idx < 0) idx = Math.min(rest.length - 1, cut);
    out.push(rest.slice(0, idx + 1).trim());
    rest = rest.slice(idx + 1).trim();
  }
  if(rest) out.push(rest);
  return out.length ? out : [String(p || "")];
}
function aiFlowForceSections(t, want){
  var s = String(t || "").replace(/\r\n/g, "\n");
  if(!s.trim()) return s;
  want = parseInt(want, 10);
  if(!(want >= 2)) return s;
  var isHead = function(ln){
    if(!ln) return false;
    if(/^第\s*[一二三四五六七八九十百零两0-9]{1,4}\s*[章节回]\s*$/.test(ln)) return true;
    if(/^[0-9]{1,3}\s*[、.．]?\s*$/.test(ln)) return true;
    if(/^[（(]?\s*[一二三四五六七八九十]{1,3}\s*[）)、.．]\s*$/.test(ln)) return true;
    return false;
  };
  var kept = [];
  s.split("\n").forEach(function(ln){
    if(isHead(ln.replace(/^\s+|\s+$/g, ""))){ kept.push(""); return; }
    kept.push(ln);
  });
  var body = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if(!body) return s;
  var paras = body.split(/\n\s*\n/).map(function(x){ return x.trim(); }).filter(Boolean);
  if(!paras.length) return s;
  /* 长段落先按句末标点切开，保证节数能凑够 */
  var units = [];
  paras.forEach(function(p){
    var len = countText(stripTags(p));
    if(len > 900){
      aiFlowShortChopLong(p, 700).forEach(function(x){ units.push(x); });
    }else{
      units.push(p);
    }
  });
  if(!units.length) return s;
  var lens = units.map(function(u){ return Math.max(1, countText(stripTags(u))); });
  var totalLen = lens.reduce(function(a, b){ return a + b; }, 0);
  if(totalLen <= 0) return s;
  var per = totalLen / want;
  /* v0.6.35：切点优先落在场景转换处（换时间/换地点/换人），其次才是字数最接近的位置，
     避免把一节切在一段对话正中间 */
  var cum = [0];
  for(var q = 0; q < units.length; q++) cum.push(cum[q] + lens[q]);
  var sceneRe = /^(第[二三四五六七八九十0-9]{1,2}天|次日|翌日|第二天|当天夜里|入夜|深夜|天亮|天光|清晨|傍晚|午后|黄昏|半个?时辰后|三日后|数日后|一个月后|与此同时|另一边|另一头|镜头一切|转场|回到|再说)/;
  var cutPenalty = function(j){
    var next = String(units[j] || "").replace(/^\s+/, "");
    var prev = String(units[j - 1] || "");
    var p = 0;
    if(/^[「“"『]/.test(next) && /[」”"』]/.test(prev)) p += 0.5;   /* 对话正在连着，别在这切 */
    else if(/^[「“"『]/.test(next)) p += 0.15;
    if(countText(stripTags(next)) < 60) p += 0.25;
    if(countText(stripTags(prev)) < 60) p += 0.25;
    if(sceneRe.test(next)) p -= 0.6;
    return p;
  };
  var cuts = [0], lastJ = 0;
  for(var s2 = 1; s2 < want; s2++){
    var ideal = totalLen * s2 / want;
    var band = Math.max(per * 0.3, 150);
    var bestJ = -1, bestScore = 1e9;
    for(var j = lastJ + 1; j < units.length; j++){
      if(units.length - j < want - s2) break;
      var pos = cum[j];
      if(pos < ideal - band) continue;
      if(pos > ideal + band) break;
      var sc = Math.abs(pos - ideal) / per + cutPenalty(j);
      if(sc < bestScore){ bestScore = sc; bestJ = j; }
    }
    if(bestJ < 0){
      /* 带内没有候选，退回「字数刚够」的那一段 */
      for(var j2 = lastJ + 1; j2 < units.length; j2++){
        if(units.length - j2 < want - s2) break;
        if(cum[j2] >= ideal){ bestJ = j2; break; }
      }
    }
    if(bestJ < 0 || bestJ <= lastJ) break;
    cuts.push(bestJ);
    lastJ = bestJ;
  }
  var secs = [];
  for(var c = 0; c < cuts.length; c++){
    var fromU = cuts[c], toU = (c + 1 < cuts.length) ? cuts[c + 1] : units.length;
    if(toU > fromU) secs.push(units.slice(fromU, toU).join("\n\n"));
  }
  /* 节数不够就拆最长的一节，多了就合并末尾两节 */
  var guard = 0;
  while(secs.length < want && guard++ < 120){
    var idxMax = 0;
    for(var k = 1; k < secs.length; k++){
      if(countText(stripTags(secs[k])) > countText(stripTags(secs[idxMax]))) idxMax = k;
    }
    var big = secs[idxMax];
    var bigLen = countText(stripTags(big));
    if(bigLen < 400) break;
    var parts = aiFlowShortChopLong(big, Math.max(250, Math.floor(bigLen / 2)));
    if(parts.length < 2) break;
    var mid = Math.ceil(parts.length / 2);
    var a = parts.slice(0, mid).join("\n\n"), b = parts.slice(mid).join("\n\n");
    secs.splice(idxMax, 1, a, b);
  }
  while(secs.length > want && secs.length > 2){
    var last = secs.pop();
    secs[secs.length - 1] = secs[secs.length - 1] + "\n\n" + last;
  }
  var out = [];
  secs.forEach(function(x, i){
    out.push((i + 1) + "、");
    out.push("");
    out.push(String(x || "").trim());
    out.push("");
  });
  return out.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
}

async function aiFlowGenBody(){
  if(aiGenVeryBusy()){
    if(aiGenQueueAdd("body")) toast("正在生成中：已把《" + ((getEdWork() || {}).title || "") + "》的正文排进队列，前一本书写完后自动开始");
    else toast("这本的正文已经在排队了，等前面的任务跑完");
    return;
  }
  aiGenHoldStart();
  var p = aiFlowPlan();
  if(!p) return;
  var w = getEdWork();
  var cfg = aiCfgFromPanel();
  if(!cfg || !cfg.baseUrl){ aiFlowStatus("请先到「设置 → AI 写作」配置接口地址", true); return; }
  if(!cfg.model){ aiFlowStatus("模型名为空：请到设置里选中服务并点「测试连接」", true); return; }
  if(!window.xywx || !window.xywx.aiChat){ aiFlowStatus("当前环境不支持 AI 写作", true); return; }
  aiFlowPullRelated();
  await refreshAiFlowPersonalStyle();
  var detailText = document.getElementById("aiFlowDetailText").value;
  if(!detailText || !detailText.trim()){ aiFlowStatus("作品相关里还没有细纲（标题含「细纲」或「10w（1-）」的" + UZD() + "），先写细纲再生成正文", true); setAiFlowStep("detail"); return; }
  saveAiFlowPlan();
  var chs = aiFlowBodyPickChapters(w);
  if(!chs.length){
    var rawChs = parseDetailOutline(detailText);
    chs = rawChs.map(function(c, i){ return { no: i + 1, text: c.text, src: c.title }; });
  }
  if(!chs.length){ aiFlowStatus("细纲为空：在作品相关里写细纲" + UZD() + "（标题含「细纲」或「10w（1-50）」），再生成正文", true); return; }
  var isShort = edType === "short";
  var kind = edType === "novel" ? "长篇小说" : edType === "drama" ? "短剧剧本" : "短篇小说";
  /* 正文只写用户挑的那一段章号 */
  var useChs = chs;
  var gL = aiFlowCollectRelated(w);
  var bodyBudget = aiFlowBodyBudget(gL && gL.setting, gL && gL.outline, gL && gL.detail);
  if(!isShort){
    var rng = aiFlowBodyRange(w);
    useChs = chs.filter(function(ch){ return (ch.no || 0) >= rng.from && (ch.no || 0) <= rng.to; });
    if(!useChs.length){
      aiFlowStatus("第 " + rng.from + "-" + rng.to + " " + UZ() + "在细纲里没有条目：已有细纲只覆盖第 " + rng.minNo + "-" + rng.maxNo + " " + UZ() + "，改一下「生成" + UZ() + "号」再试", true);
      return;
    }
  }
  await aiFlowTplSync();
  var base = aiFlowBuildBase(p, { body: false });
  var targetVol = null;
  for(var i = 0; i < (w.vols || []).length; i++){ if(!w.vols[i].isRel){ targetVol = w.vols[i]; break; } }
  if(!targetVol) targetVol = w.vols[0];
  if(!targetVol){ w.vols = [{ id: "v" + Date.now(), title: "第一卷", chapters: [] }]; targetVol = w.vols[0]; }
  /* 短篇：卷里已经有正文，就新建一卷写这一稿（跟第一次生成一样，新卷里放「导语」+「全文」） */
  if(isShort){
    var __vols = (w.vols || []).filter(function(v){ return !v.isRel; });
    var __hasBody = false;
    __vols.forEach(function(v){
      (v.chapters || []).forEach(function(ch){
        if(!__hasBody && /^全文/.test(String(ch.title || "").trim()) && stripTags(ch.content || "").trim()) __hasBody = true;
      });
    });
    if(__hasBody){
      var __last = __vols.length ? __vols[__vols.length - 1] : null;
      var __lastEmpty = true;
      if(__last){
        (__last.chapters || []).forEach(function(ch){ if(stripTags(ch.content || "").trim()) __lastEmpty = false; });
        if(!(__last.chapters || []).length) __lastEmpty = true;
      }
      if(__last && __lastEmpty && __vols.length > 1){
        targetVol = __last; /* 最后一卷是上次留下的空卷，直接用它 */
      }else{
        var __newVol = { id: "v" + Date.now(), title: "第" + aiFlowCnNumber(__vols.length + 1) + "卷", chapters: [] };
        w.vols.push(__newVol);
        targetVol = __newVol;
      }
    }
  }
  var info = document.getElementById("aiFlowBodyInfo");
  aiFlowGenBusy = true;
  aiFlowStop = false;
  try{ aiBusyCardStart(false); }catch(eB1){}
  document.getElementById("aiFlowStopBody").style.display = "";
  /* v0.6.33：生成时不再禁用按钮，点到别的书就排队（见 aiGenQueueAdd） */
  var created = 0, fail = 0, skipped = 0;
  try {
    if(isShort){
      /* 短篇：按正文字数一次生成（单次调用；过长的按 4000 字分段多次生成后拼接） */
      var total = p.shortTotal || 8000;
      var partsText = [], introText = "", full = "";
      var written = 0, round = 0, maxRound = Math.min(40, Math.ceil(total / 600) + 6);
      var askCap = 1000; /* 撞过超时就把每段字数记住，后面别再撞同一个坑 */
      var shortSys = "你是" + kind + "作者。根据设定、大纲、细纲与参考例文创作正文，遵循例文写法但禁止复制例文中的句子。直接输出正文：";
      /* v0.6.34：节数只由「正文目标字数 ÷ 每节字数」决定；模型自己分的节最后会按字数重排 */
      var __perSec = Math.max(200, aiFlowShortChapterChars(p));
      var __wantSec = Math.max(2, Math.min(40, Math.round(total / __perSec)));
      shortSys += "**分节规则（硬性）**：全文最后是 " + __wantSec + " 节，每节约 " + __perSec + " 字。分节由程序按字数统一处理，**你不要自己写节号**（不要写「1、」「2、」「第X节」「一、」这类编号），只把内容写足、写顺。";
      if(chs && chs.length){
        shortSys += "细纲现在有 " + chs.length + " 条，与 " + __wantSec + " 节不一致时一律以 " + __wantSec + " 节为准：相邻细纲合并进同一节，或一条细纲拆成两节，不要按细纲条数决定节数。";
      }
      shortSys += "每一节约等于一个小场景，节与节之间要有推进感；整篇不许中断、不许停在半截。";
      shortSys += "只用中文写：不许夹英文单词或缩写（trigger、hook、plot 这类换中文说法），不许用 ** 这类 Markdown 符号。";
      var __sysMode = (p && p.mode) || aiFlowMode || "original";
      shortSys += (__sysMode === "original")
        ? "整篇保持同一叙述人称与口吻，段落长度统一；每一段只推进当前场景，不要在一段里跳时间、跳地点、换人。"
        : "整篇保持同一叙述人称与口吻；段落长短照参考例文的节奏来，该短就短、该长就长，不要统一拉平；每一段只推进当前场景，不要在一段里跳时间、跳地点、换人。";
      /* 按「还差多少字」循环补写：模型每段实际写不足目标时继续要，直到凑够正文字数 */
      while(written < total - 80 && round < maxRound && !aiFlowStop){
        round++;
        var need = total - written;
        /* 每段最多 1000 字：本地模型单次写 4000 字要两分钟以上，会被服务端 110 秒上限掐断 */
        var ask = Math.min(askCap, Math.max(600, need));
        var maxTok = Math.min(16384, Math.max(8192, Math.ceil(ask * 2)));
        info.textContent = "短篇生成中：已写 " + written + "/" + total + " 字，本段再写约 " + ask + " 字…";
        var hist = partsText.length ? partsText.join("\n\n").slice(-6000) : aiFlowLatestBodyText(w, 6000);
        var usr;
        if(!partsText.length){
          usr = base + "\n\n" + (hist ? hist + "\n\n" : "") + "请为《" + w.title + "》按细纲创作短篇正文（本次正文约 " + ask + " 字）：" + ((total - 200 <= ask) ? "必须在这一篇里把整个故事写完，开头→发展→转折→高潮→结局，最后落到明确结局，不要留悬念。" : "这一段只把情节推进到高潮之前，不要提前写出结局。") + "\n**先写导语再写正文**：导语 200~300 字，第一句就要抛出最抓人的冲突（人物处境 + 核心矛盾），制造悬念但不剧透结局；导语之后接正文。\n严格按下面的格式输出，不要加任何别的说明：\n【导语】\n（导语内容）\n【正文】\n（正文内容）";
        }else{
          var tailNote = (need <= ask + 200)
            ? "**这是最后一次续写：必须把故事收尾，写出明确结局——主线人物的目标要有结果、核心矛盾要有答案，结尾落在结局上；不许用悬念、「未完待续」或戛然而止结束。**"
            : "**继续推进剧情，不要提前收尾。**";
          var anchor = aiFlowTailAnchor(hist, 3);
          usr = base + "\n\n【已写正文（结尾部分，用于接续）】\n" + hist
            + (anchor ? ("\n\n【衔接锚点·必须从这里往下接】\n" + anchor) : "")
            + "\n\n【续写要求】接着上面的正文往下写，本次约 " + ask + " 字。"
            + "**衔接硬规矩**：① 第一句必须紧接锚点最后一句的动作或台词往下走，不许重新开场、不许重新介绍人物、不许换镜头；② 人称、时态、语气、段落长短与上文保持一致；③ 不许重述已经发生的事，不许把上一段结尾换个说法再写一遍；④ 确实要换场景，先用一两句过渡（时间 / 地点 / 人物动作）交代清楚，不许硬切。" + tailNote
            + "正文目标 " + total + " 字，现在已经写了约 " + written + " 字，还差约 " + need + " 字，这次至少要写 " + ask + " 字，不要提前结束。**只输出正文续写部分**，不要重复导语、不要再输出【导语】【正文】这类标记；**续写里不要写任何节号、不要重新从 1 开始编号**。";
        }
        var __modeNow = (p && p.mode) || aiFlowMode || "original";
        if(__modeNow !== "original" && edType === "short" && !aiFlowStop){
          var __exN2 = aiFlowExampleParas().length;
          if(__exN2 >= 3){
            var __fromP = Math.max(1, Math.min(__exN2, Math.floor(__exN2 * written / Math.max(1, total)) + 1));
            var __toP = Math.max(__fromP, Math.min(__exN2, Math.round(__exN2 * Math.min(1, (written + ask) / Math.max(1, total)))));
            usr += "\n\n【例文对照进度】这次续写对应参考例文第 " + __fromP + "~" + __toP + " 段（全文共 " + __exN2 + " 段）：照这些段的功能与顺序写，别提前用后面段的情节。";
          }
        }
        var r = await aiChatOnce(cfg, shortSys, usr, maxTok);
        if((!r || !r.ok) && aiFlowIsTimeoutErr(r && r.error) && ask > 400){
          /* 撞上服务端执行超时：这一段砍半再要一次，不整篇中断 */
          var askLow = Math.max(400, Math.floor(ask / 2));
          askCap = askLow;
          maxTok = Math.min(16384, Math.max(4096, Math.ceil(askLow * 2)));
          usr = usr.replace(/本次正文约 \d+ 字/g, "本次正文约 " + askLow + " 字").replace(/本次约 \d+ 字/g, "本次约 " + askLow + " 字").replace(/至少要写 \d+ 字/g, "至少要写 " + askLow + " 字");
          info.textContent = "服务端超时，改按约 " + askLow + " 字续写重试…";
          r = await aiChatOnce(cfg, shortSys, usr, maxTok);
        }
        if(!r || !r.ok) throw new Error((r && r.error) || "正文生成失败");
        var seg = zhClean(String(r.text || "").trim());
        if(!seg) break;
        if(!partsText.length){
          /* 第一段里带导语：拆出来单独成章，正文部分才算字数 */
          var sp0 = aiFlowSplitIntro(seg);
          if(sp0.intro) introText = sp0.intro;
          seg = sp0.body || seg;
        }
        partsText.push(seg);
        var addLen = countText(stripTags(seg));
        written += addLen;
        if(addLen < 120) break; /* 模型明显不写了，别再空转 */
      }
      if(written < total - 200 && !aiFlowStop){
        aiFlowStatus("已写 " + written + " 字，模型没再往下写，先按现在这样写入。");
      }
      full = aiFlowSplitNumberLines(partsText.join("\n\n"));
      try{
        /* v0.6.34：按「正文字数 ÷ 每节字数」重排，节数不再跟着细纲条数走 */
        var __forceSec = Math.max(2, Math.min(40, Math.round((total || countText(stripTags(full))) / Math.max(200, aiFlowShortChapterChars(p)))));
        full = aiFlowForceSections(full, __forceSec);
        if(aiFlowSectionCount(full) < 2) full = aiFlowShortSections(full, __forceSec);
        info.textContent = "短篇生成中：已写 " + written + "/" + total + " 字，按每节约 " + aiFlowShortChapterChars(p) + " 字排成 " + aiFlowSectionCount(full) + " 节…";
      }catch(eSec){}
      try{ full = zhClean(full); introText = zhClean(introText); }catch(eZH){}
      if(full && !aiFlowStop){
        /* 先把当前编辑器里的内容存回原章节，再写入新稿，避免旧内容把新稿覆盖掉 */
        try{ saveCurrentChapter(); }catch(e0){}
        /* 导语、全文各自成章：同名章节空着就写进去，已有内容就新建「导语（2）」「全文（2）」 */
        var introCh = null, fullCh = null;
        if(introText) introCh = aiFlowPutChapter(targetVol, "导语", introText);
        fullCh = aiFlowPutChapter(targetVol, "全文", full);
        created = 1;
        try{
          w.words = 0;
          (w.vols || []).forEach(function(v){ (v.chapters || []).forEach(function(x){ w.words += (x.words || 0); }); });
        }catch(e2){}
        persist();
        /* 立刻切到新章节，让用户直接看到新正文（不切的话旧正文还留在编辑区，会被自动保存写回去） */
        if(getEdWork() === w){
          if(fullCh){
            edRelMode = false;
            edVolId = targetVol.id;
            edChapterId = fullCh.id;
          }
          renderEdChapters();
          loadEdChapter();
        }
        try{
          var __act = document.querySelector(".ed-ch-item.active");
          if(__act && __act.scrollIntoView) __act.scrollIntoView({ block: "nearest" });
        }catch(e1){}
        var gotLen = countText(stripTags(full));
        var __nm = fullCh ? fullCh.title : "全文";
        var __im = introCh ? introCh.title : "";
        var __where = "「" + (targetVol.title || "卷") + "」的「" + __nm + "」" + (__im ? "与「" + __im + "」" : "");
        var __bad = aiFlowFindAnachronism(full + "\n" + introText);
        var __badNote = __bad.length ? ("　另外这段里有现代词：" + __bad.join("、") + "，跟设定里的世界观不符，建议改掉。") : "";
        if(gotLen < total * 0.75){
          aiFlowStatus("短篇已写入" + __where + "（" + gotLen + " 字），但比目标 " + total + " 字少了不少，可能没写到结局——建议点「重新生成」，或把正文字数调小一点再生成。" + __badNote);
        }else{
          aiFlowStatus("短篇已写入" + __where + "（" + gotLen + " 字），旧稿保留在原章节没有覆盖。" + __badNote);
        }
      }
    }else{
      /* 长篇 / 短剧：逐章生成，每章字数读最新输入值 */
      for(var k = 0; k < useChs.length; k++){
        if(aiFlowStop) break;
        var c = useChs[k];
        var chapNo = c.no || (k + 1);
        var chars = parseInt(document.getElementById("aiFlowChars").value, 10);
        if(isNaN(chars) || chars <= 0) chars = p.charsPerChapter || 2000;
        p.charsPerChapter = chars;
        /* 这一章可能已经写了一半：接着往下写，不覆盖、不重复建章 */
        var existCh = null, existTxt = "", existLen = 0;
        (targetVol.chapters || []).forEach(function(ec){
          if(existCh) return;
          var et = String(ec.title || "").trim();
          if(new RegExp("^第\\s*" + chapNo + "\\s*[章集](\\s|$|[：:])").test(et)){
            existCh = ec;
            existTxt = stripTags(ec.content || "").trim();
            existLen = existTxt.length;
          }
        });
        var fullMark = Math.floor(chars * 0.6);
        if(existCh && existLen > 0 && existLen >= fullMark){
          /* 这一章已经写到目标字数的六成以上：视为已写完，跳过，避免把多章内容都追加进同一章 */
          skipped++;
          info.textContent = "第 " + chapNo + " " + UZ() + "已有 " + existLen + " 字（目标 " + chars + " 字），这一" + UZ() + "已写够，跳过不重复生成…";
          continue;
        }
        var half = existLen > 0 && existLen < fullMark;
        var need = half ? Math.max(200, chars - existLen) : chars;
        info.textContent = "正在生成第 " + chapNo + " " + UZ() + "（进度 " + (k + 1) + "/" + useChs.length + "，来源细纲「" + (c.src || "") + "」" + (half ? "，本" + UZ() + "已有 " + existLen + " 字，接着往下写" : "") + "，约 " + need + " 字）…";
        var dynBody = aiFlowLatestBodyText(w, bodyBudget);
        var prevText = "";
        if(edType === "drama"){
          prevText = ipContinuityBlock(targetVol, chapNo);
        } else {
          var lastCh = targetVol.chapters.length ? targetVol.chapters[targetVol.chapters.length - 1] : null;
          if(!dynBody && lastCh && lastCh.content && stripTags(lastCh.content).length > 0){
            var pt = stripTags(lastCh.content).slice(-2500);
            prevText = "【前一章结尾（接续参考）】\n" + pt + "\n";
          }
        }
        var dramaExtra = "";
        if(edType === "drama"){
          var refEpOne = ((p.mode || aiFlowMode) !== "original") ? ipRefEpisodesBlock(p.examples, chapNo, chapNo, 8000, 8000) : "";
          var refOneBlock = refEpOne ? ("\n\n【参考剧本第 " + chapNo + " 集（1:1 对照母本）】\n" + refEpOne + "\n剧情与场次 1:1 对照这段参考：场次数量、事件先后、冲突层级、结尾钩子一致，只换人名、身份和具体信息，禁止另编。\n") : "";
          dramaExtra = refOneBlock + "\n\n" + ipContinuityRules(chapNo) + "\n\n" + ipBodyFormatSpec(chapNo, 1, need);
        }
        var sys2 = edType === "drama"
          ? "你是资深短剧编剧，写的是能直接开机拍摄的剧本，不是小说：只输出「场" + chapNo + "-M 时间 内/外 地点」场次行、人物行、∆ 动作行和「角色名（情绪）：台词」台词行；禁止成段叙述、心理描写、环境铺陈和比喻。根据设定、大纲、细纲与参考剧本创作正文，场次与事件对照参考剧本一比一还原，严格衔接上一集结尾，并接着本集已写的部分往下写，不重写已有内容，禁止复制例文原句。直接输出本集剧本："
          : "你是" + kind + "作者。根据设定、大纲、细纲与参考例文创作正文，严格衔接前一章结尾，并接着本章已写的部分往下写，不重写已有内容，遵循例文写法但禁止复制例文中的句子。直接输出本章正文：";
        /* 分段续写：每次只让模型写约 900 字，写完接着要下一段，直到凑够这一章的目标字数。
           本地模型单次写两三千字要两三分钟，会被服务端 110 秒上限直接掐断（HTTP 502）。 */
        var SEG = 900, segCap = SEG, segTexts = [], writtenNew = 0, lastWhy = "", segGuard = 0, bodyText = "";
        while(writtenNew < need && segGuard < 12 && !aiFlowStop){
          segGuard++;
          var ask = Math.min(segCap, Math.max(300, need - writtenNew));
          var soFarAll = (((half ? existTxt : "") + "\n\n" + segTexts.join("\n\n")) || "").replace(/^\s+|\s+$/g, "");
          var soFarTail = soFarAll.length > 2500 ? soFarAll.slice(-2500) : soFarAll;
          var havePart = soFarAll ? ("【本章已写正文（结尾部分）】\n" + soFarTail + "\n**这一章已经写了 " + (existLen + writtenNew) + " 字，还没写完**：请从上面断点接着往下写，只输出续写的那部分，不要重写已有内容、也不要重复已有句子。\n") : "";
          var usr2 = base + "\n\n" + (dynBody ? dynBody + "\n\n" : "") + (prevText ? prevText : "") + havePart +
            "请创作【第" + chapNo + UZ() + "】正文" + (soFarAll ? "的续写部分" : "") + "：\n本章细纲：" + (c.text || "（无细纲，按故事自然推进）") +
            "\n本次字数：约 " + ask + " 字（整章目标约 " + chars + " 字，已写 " + (existLen + writtenNew) + " 字）。" + dramaExtra +
            "\n**只输出这一段正文本身**，不要输出任何说明、章节标题或字数统计。";
          var r2 = await aiChatOnce(cfg, sys2, usr2);
          if((!r2 || !r2.ok) && aiFlowIsTimeoutErr(r2 && r2.error) && ask > 350){
            var askLow2 = Math.max(350, Math.floor(ask / 2));
            segCap = askLow2;
            usr2 = usr2.replace("本次字数：约 " + ask + " 字", "本次字数：约 " + askLow2 + " 字");
            info.textContent = "第 " + chapNo + " " + UZ() + "服务端超时，改按约 " + askLow2 + " 字续写重试…";
            r2 = await aiChatOnce(cfg, sys2, usr2);
          }
          if(!r2 || !r2.ok) throw new Error((r2 && r2.error) || "正文生成失败");
          var seg = zhClean(String(r2.text || "").trim());
          if(!seg) break;
          if(edType === "drama"){
            var startSeq = 1;
            segTexts.forEach(function(t){ startSeq += ipScriptStats(t).scenes; });
            seg = ipFormatBody(seg, chapNo, startSeq);
            var stB = ipScriptStats(seg);
            if(stB.scenes < 1 || stB.dlg < stB.scenes){
              lastWhy = "场次 " + stB.scenes + " 场、∆ " + stB.acts + " 行、台词 " + stB.dlg + " 行";
              break;
            }
          }
          segTexts.push(seg);
          var addLen = countText(stripTags(seg));
          writtenNew += addLen;
          info.textContent = "第 " + chapNo + " " + UZ() + "已写 " + (existLen + writtenNew) + "/" + (existLen + need) + " 字（进度 " + (k + 1) + "/" + useChs.length + "）…";
          if(addLen < 100) break; /* 模型明显不写了，别空转 */
        }
        bodyText = segTexts.join("\n\n").replace(/^\s+|\s+$/g, "");
        try{ bodyText = scFixText(bodyText).text; }catch(eSC3){}
        if(!bodyText){ fail++; info.textContent = "第 " + chapNo + " " + UZ() + "格式不合格（" + (lastWhy || "空文本") + "），跳过"; continue; }
        if(existCh){
          if(existLen > 0) existCh.content = String(existCh.content || "").replace(/\s+$/, "") + "\n\n" + bodyText;
          else existCh.content = bodyText;
          existCh.words = stripTags(existCh.content).length;
        }else{
          targetVol.chapters.push({ id: "c" + Date.now() + k, title: "第" + chapNo + UZ(), content: bodyText, words: stripTags(bodyText).length });
        }
        created++;
        persist();
        if(getEdWork() === w) renderEdChapters();
      }
    }
    info.textContent = (aiFlowStop ? "已停止生成。" : "全部完成。") + "本次生成正文 " + created + " " + UZ() + (fail ? "，" + fail + " " + UZ() + "失败" : "") + (skipped ? "，" + skipped + " " + UZ() + "已写够跳过" : "") + "。已写入目录《" + (targetVol.title || "第一卷") + "》，点击左侧章节可查看。不满意可修改细纲/字数后重新生成（以最新为准）。";
    if(created) toast("正文已生成 " + created + " " + UZ());
  } catch(e){
    info.textContent = "生成中断：" + e.message + "（已生成的" + UZD() + "保留，可重新生成续写）";
  } finally {
    aiFlowGenBusy = false;
    document.getElementById("aiFlowStopBody").style.display = "none";
    document.getElementById("aiFlowGenBody").disabled = false;
  }
}
["aiFlowBodyFrom", "aiFlowBodyTo"].forEach(function(id){
  var el = document.getElementById(id);
  if(el) el.addEventListener("change", function(){ aiFlowUpdateBodyRange(false); saveAiFlowPlan(); });
});
document.getElementById("aiFlowGenBody").addEventListener("click", aiFlowGenBody);
document.getElementById("aiFlowStopBody").addEventListener("click", function(){ aiFlowStop = true; });

/* ===== 小说 IP 改编（短剧剧本专用）=====
   流程：上传小说全文 → 通读扒设定/人物/大纲/剧情 → 重排剧本设定、分集大纲、分集细纲 → 按集生成正文。
   所有中间结果都落进「作品相关」卷（章节名以（IP）开头），正文写进正文卷的「第N集」。
   弹窗里的文本框只作预览：要改内容就去作品相关改对应章节，下一步生成会自动读最新版本。 */
var IP_NOVEL_TEXT = "";
var IP_FILE_NAMES = [];
var ipBusy = false;
var ipStopFlag = false;
/* v0.6.37：IP 弹窗可以转到后台跑（右下角小卡片），五步都能停 */
var ipBgDetached = false, ipBgTimer = null, ipBgDoneTimer = null, ipBgBookTitle = "", ipLastStatus = "", ipBodyLive = false;
var IP_CHUNK_CHARS = 4000;
var IP_MAX_CHUNKS = 60;

function ipPlan(){
  var w = getEdWork();
  if(!w) return null;
  if(!w.ipAdapt || typeof w.ipAdapt !== "object"){
    w.ipAdapt = { episodes: 60, epChars: 1200, keepNames: true, bodyFrom: 1, bodyTo: 0 };
  }
  var p = w.ipAdapt;
  if(!(p.episodes > 0)) p.episodes = 60;
  if(!(p.epChars > 0)) p.epChars = 1200;
  if(p.keepNames === undefined) p.keepNames = true;
  if(!(p.bodyFrom > 0)) p.bodyFrom = 1;
  if(!(p.bodyTo > 0)) p.bodyTo = 0;
  if(p.tpl === undefined) p.tpl = "";
  return p;
}
function ipStatus(t, err){
  ipLastStatus = t || "";
  var el = document.getElementById("ipStatus");
  if(!el) return;
  el.textContent = t || "";
  el.className = "ai-flow-status" + (err ? " err" : "");
}
function ipBodyInfo(t){
  var el = document.getElementById("ipBodyInfo");
  if(el) el.textContent = t || "";
  /* 正文是逐集跑的，进度只走这里：后台卡片要能看到“正在写第几集” */
  if(ipBusy && t){ ipBodyLive = true; ipBgSetMsg(t); }
}
function ipSyncParams(){
  var p = ipPlan();
  if(!p) return;
  var ep = document.getElementById("ipEpisodes");
  var ch = document.getElementById("ipEpChars");
  var kn = document.getElementById("ipKeepNames");
  var bf = document.getElementById("ipBodyFrom");
  var bt = document.getElementById("ipBodyTo");
  if(ep) ep.value = p.episodes;
  if(ch) ch.value = p.epChars;
  if(kn) kn.checked = !!p.keepNames;
  if(bf) bf.value = p.bodyFrom;
  if(bt) bt.value = p.bodyTo || p.episodes;
  var ts = document.getElementById("ipTplSel");
  if(ts) ts.value = p.tpl || "";
  var ti = document.getElementById("ipTplInfo");
  if(ti) ti.textContent = p.tpl ? tplInfoText(p.tpl) : "不套模板：按内置剧本格式生成";
}
function ipSavePlan(){
  var p = ipPlan();
  if(!p) return;
  var ep = parseInt(document.getElementById("ipEpisodes").value, 10);
  var ch = parseInt(document.getElementById("ipEpChars").value, 10);
  var bf = parseInt(document.getElementById("ipBodyFrom").value, 10);
  var bt = parseInt(document.getElementById("ipBodyTo").value, 10);
  var kn = document.getElementById("ipKeepNames").checked;
  if(!isNaN(ep) && ep >= 1 && ep <= 200) p.episodes = ep;
  if(!isNaN(ch) && ch >= 200 && ch <= 6000) p.epChars = ch;
  if(!isNaN(bf) && bf >= 1) p.bodyFrom = bf;
  if(!isNaN(bt) && bt >= 1) p.bodyTo = bt;
  p.keepNames = !!kn;
  var ts = document.getElementById("ipTplSel");
  if(ts) p.tpl = ts.value || "";
  persist();
}
function ipCfg(){
  var cfg = aiCfgFromPanel();
  if(!cfg || !cfg.baseUrl){ ipStatus("请先到「设置 → AI 写作」配置接口地址", true); return null; }
  if(!cfg.model){ ipStatus("模型名为空：请到设置里选中服务并点「测试连接」", true); return null; }
  if(!window.xywx || !window.xywx.aiChat){ ipStatus("当前环境不支持 AI 写作", true); return null; }
  return cfg;
}
function ipClip(text, n){
  var s = String(text || "").trim();
  if(s.length <= n) return s;
  return s.slice(0, n) + "\n（后文略）";
}
function ipRangeStart(t){
  var rg = aiFlowParseRange(t);
  if(rg) return rg.start;
  return aiFlowDetailOrder(t);
}
/* ===== 正文联动（v0.6.39）=====
   作者有时候自己先写了一部分正文，希望 IP 改编排大纲/细纲时按已写的来。
   这里列出本书正文卷里有内容的章节，勾上的会作为「既成事实」塞进提示词。 */
function ipLinkStore(w){
  if(!w) return null;
  if(!w.ipLink || typeof w.ipLink !== "object") w.ipLink = { ids: [], open: false };
  if(!Array.isArray(w.ipLink.ids)) w.ipLink.ids = [];
  return w.ipLink;
}
function ipLinkChapters(w){
  var out = [];
  if(!w) return out;
  (w.vols || []).forEach(function(v){
    if(v.isRel) return;
    try{ if(typeof isRefVol === "function" && isRefVol(v)) return; }catch(eR){}
    (v.chapters || []).forEach(function(c){
      var len = countText(stripTags(c.content || ""));
      if(len > 0) out.push({ id: c.id, title: String(c.title || "未命名"), vol: String(v.title || ""), len: len });
    });
  });
  return out;
}
function ipLinkInfoText(t){
  var el = document.getElementById("ipLinkInfo");
  if(el) el.textContent = t || "";
}
function ipLinkSummary(){
  var w = getEdWork(), st = ipLinkStore(w);
  if(!st) return;
  var list = ipLinkChapters(w);
  var picked = list.filter(function(x){ return st.ids.indexOf(x.id) >= 0; });
  var chars = picked.reduce(function(a, b){ return a + b.len; }, 0);
  if(!picked.length){
    ipLinkInfoText("未链接" + (list.length ? "（本书有 " + list.length + " 节可链接）" : "（正文卷还没内容）"));
    return;
  }
  ipLinkInfoText("已链接 " + picked.length + " 节 · " + chars + " 字");
}
function ipRenderLink(){
  var w = getEdWork();
  var box = document.getElementById("ipLinkList");
  var st = ipLinkStore(w);
  if(!box || !st) return;
  var list = ipLinkChapters(w);
  box.innerHTML = "";
  if(!list.length){
    var none = document.createElement("div");
    none.className = "ip-link-item ip-link-none";
    none.textContent = "本书正文卷还没有已写内容：先自己写几集（或把稿子粘进正文卷），再点这里刷新";
    box.appendChild(none);
  }else{
    list.forEach(function(it){
      var row = document.createElement("label");
      row.className = "ip-link-item";
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = st.ids.indexOf(it.id) >= 0;
      cb.addEventListener("change", function(){
        var arr = st.ids.filter(function(x){ return x !== it.id; });
        if(cb.checked) arr.push(it.id);
        st.ids = arr;
        persist();
        ipLinkSummary();
      });
      var sp = document.createElement("span");
      sp.textContent = (it.vol ? it.vol + " · " : "") + it.title;
      var ln = document.createElement("span");
      ln.className = "ip-link-len";
      ln.textContent = it.len + " 字";
      row.appendChild(cb);
      row.appendChild(sp);
      row.appendChild(ln);
      box.appendChild(row);
    });
  }
  box.classList.toggle("show", !!st.open);
  ipLinkSummary();
}
function ipToggleLinkList(force){
  var w = getEdWork(), st = ipLinkStore(w);
  if(!st) return;
  st.open = (force === undefined) ? !st.open : !!force;
  var box = document.getElementById("ipLinkList");
  if(box) box.classList.toggle("show", !!st.open);
  if(st.open) ipRenderLink();
  persist();
}
/* 取勾选正文的文本，按预算裁剪（超长的只留前面，保证提示词别撑爆） */
function ipLinkedText(w, budget){
  var st = ipLinkStore(w);
  if(!st || !st.ids.length) return "";
  var picked = ipLinkChapters(w).filter(function(x){ return st.ids.indexOf(x.id) >= 0; });
  if(!picked.length) return "";
  var out = [], used = 0;
  picked.forEach(function(it){
    var ch = null;
    (w.vols || []).forEach(function(v){ (v.chapters || []).forEach(function(c){ if(c.id === it.id) ch = c; }); });
    var body = ch ? String(stripTags(ch.content || "")).trim() : "";
    if(!body) return;
    var head = "—已写正文：" + it.title + "（" + countText(body) + " 字）—";
    if(used + head.length + 200 > budget) return;
    var room = Math.max(200, budget - used - head.length);
    var seg = body.length > room ? body.slice(0, room) + "…" : body;
    out.push(head + "\n" + seg);
    used += head.length + seg.length + 2;
  });
  return out.length ? out.join("\n\n") : "";
}
function ipLinkBlock(w, budget, kind){
  var t = ipLinkedText(w, budget);
  if(!t) return "";
  var rule = (kind === "detail")
    ? "【正文联动（硬性）】上面是作者本人已经写好的定稿正文。细纲每一集的场次和事件都必须跟它接得上：已经演过的情节不要重演一遍，也不要改写它的结果；没写的部分要顺着这些正文的结尾往下推；人物称呼、人物关系、设定细节一律沿用，不许另起一套。"
    : "【正文联动（硬性）】上面是作者本人已经写好的定稿正文。编排大纲时，凡涉及已经写过的人和事，必须与它完全一致：事件结果、人物关系、称呼、设定细节都不许改，也不许把已经演完的剧情再排一遍；后面的集数只能顺着它往下推。";
  return "\n\n【作者已写正文（必须承接，不许推翻）】\n" + t + "\n\n" + rule;
}
/* 汇总作品相关里所有（IP）开头的章节 */
function ipCollect(w){
  var vol = aiFlowRefVol(w);
  var res = { vol: vol, dig: "", setting: "", outline: "", detail: "" };
  if(!vol) return res;
  var digs = [], sets = [], outs = [], dets = [];
  (vol.chapters || []).forEach(function(c){
    var t = aiFlowChTitle(c);
    if(!/^[（(]IP[）)]/.test(t)) return;
    var body = aiFlowChLiveText(c);
    if(!body) return;
    if(/扒取/.test(t)) digs.push(body);
    else if(/细纲/.test(t)) dets.push({ t: t, body: body });
    else if(/大纲/.test(t)) outs.push({ t: t, body: body });
    else sets.push(body);
  });
  outs.sort(function(a, b){ return ipRangeStart(a.t) - ipRangeStart(b.t); });
  dets.sort(function(a, b){ return ipRangeStart(a.t) - ipRangeStart(b.t); });
  res.dig = digs.join("\n\n").trim();
  res.setting = sets.join("\n\n").trim();
  res.outline = outs.map(function(o){ return o.body; }).join("\n").trim();
  res.detail = dets.map(function(o){ return o.body; }).join("\n\n").trim();
  return res;
}
/* 分集细纲 → 集号到细纲的映射 */
function ipDetailMap(w){
  var vol = aiFlowRefVol(w);
  var map = {}, maxNo = 0;
  if(!vol) return map;
  (vol.chapters || []).forEach(function(c){
    var t = aiFlowChTitle(c);
    if(!/^[（(]IP[）)]/.test(t) || !/细纲/.test(t)) return;
    var body = aiFlowChLiveText(c);
    if(!body) return;
    var rg = aiFlowParseRange(t);
    var segs = aiFlowSplitDetail(body);
    var base = rg ? rg.start : 1;
    segs.forEach(function(sg, j){
      var no = sg.no > 0 ? sg.no : (base + j);
      if(no > maxNo) maxNo = no;
      map[no] = sg.text;
    });
  });
  return map;
}
function ipRefreshPreviews(){
  var w = getEdWork();
  if(!w) return;
  var g = ipCollect(w);
  var d = document.getElementById("ipDigText");
  var s = document.getElementById("ipSetText");
  var o = document.getElementById("ipOutText");
  var t = document.getElementById("ipDetText");
  if(d) d.value = g.dig;
  if(s) s.value = g.setting;
  if(o) o.value = g.outline;
  if(t) t.value = g.detail;
  var i1 = document.getElementById("ipDigInfo");
  var i2 = document.getElementById("ipSetInfo");
  var i3 = document.getElementById("ipOutInfo");
  var i4 = document.getElementById("ipDetInfo");
  if(i1) i1.textContent = g.dig ? (g.dig.length + " 字") : "未扒取";
  if(i2) i2.textContent = g.setting ? (g.setting.length + " 字") : "未生成";
  if(i3) i3.textContent = g.outline ? (g.outline.length + " 字") : "未生成";
  if(i4) i4.textContent = g.detail ? (g.detail.length + " 字") : "未生成";
}
function ipSyncNovelInfo(){
  var el = document.getElementById("ipNovelInfo");
  var ta = document.getElementById("ipNovelText");
  var n = ta ? ta.value.trim().length : 0;
  if(el) el.textContent = n + " 字" + (IP_FILE_NAMES.length ? " · " + IP_FILE_NAMES.length + " 个文件" : "");
}
function ipRenderFiles(){
  var box = document.getElementById("ipFileList");
  if(!box) return;
  box.innerHTML = "";
  if(!IP_FILE_NAMES.length){
    box.innerHTML = '<span class="ip-file-empty">还没有上传文件（可直接粘贴正文）</span>';
    return;
  }
  IP_FILE_NAMES.forEach(function(f){
    var sp = document.createElement("span");
    sp.className = "ip-file-chip";
    sp.textContent = f.name + "（" + f.chars + " 字）";
    box.appendChild(sp);
  });
}
/* ===== IP 弹窗后台化（v0.6.37）=====
   以前只有第⑤步有「停止生成」，①~④ 跑起来既停不了、点关闭还被挡住；
   现在五步都能停，点关闭不是拦截，而是把弹窗收掉、任务转到右下角小卡片继续跑。 */
function ipBgCardEl(){
  var el = document.getElementById("ipBusyCard");
  if(el) return el;
  el = document.createElement("div");
  el.id = "ipBusyCard";
  el.className = "ai-busy-card";
  el.style.display = "none";
  el.innerHTML = '<div class="abc-head"><span class="abc-dot"></span><span id="ipBgTitle">IP 改编中</span></div>' +
    '<div class="abc-msg" id="ipBgMsg">正在准备…</div>' +
    '<div class="abc-row"><button class="primary" id="ipBgExpand">看进度</button><button id="ipBgStop">停止</button></div>';
  document.body.appendChild(el);
  el.querySelector("#ipBgExpand").addEventListener("click", function(){
    try{ ipOpen(); }catch(e0){}
    if(!ipBusy){ el.style.display = "none"; }
  });
  el.querySelector("#ipBgStop").addEventListener("click", function(){
    ipStopFlag = true;
    ipStatus("正在停止…（当前这一段写完后停下，已写内容保留）");
    var sb = document.getElementById("ipBgStop");
    if(sb) sb.style.display = "none";
  });
  return el;
}
function ipBgTitleText(t){
  var el = document.getElementById("ipBgTitle");
  if(el) el.textContent = t || "IP 改编中";
}
function ipBgSetMsg(t){
  var el = document.getElementById("ipBgMsg");
  if(el && t) el.textContent = t;
}
function ipBgShow(){
  var el = ipBgCardEl();
  ipBgTitleText("《" + (ipBgBookTitle || "") + "》IP 改编中");
  ipBgSetMsg(ipLastStatus || "正在准备…");
  var sb = document.getElementById("ipBgStop");
  if(sb) sb.style.display = ipStopFlag ? "none" : "";
  if(ipBgDoneTimer){ clearTimeout(ipBgDoneTimer); ipBgDoneTimer = null; }
  el.style.display = "block";
  if(ipBgTimer) clearInterval(ipBgTimer);
  ipBgTimer = setInterval(function(){
    if(!ipBusy) return;
    var bi = document.getElementById("ipBodyInfo");
    var bt = (ipBodyLive && bi && bi.textContent) ? bi.textContent : "";
    ipBgSetMsg(bt || ipLastStatus || "正在准备…");
  }, 700);
}
function ipBgHideCard(){
  if(ipBgTimer){ clearInterval(ipBgTimer); ipBgTimer = null; }
  var el = document.getElementById("ipBusyCard");
  if(el) el.style.display = "none";
}
/* 一步生成开跑：锁按钮、亮出「停止生成」，如果弹窗已经被收掉就把卡片接着亮着 */
function ipBusyBegin(btnId, stepName){
  ipBusy = true;
  ipStopFlag = false;
  var w = getEdWork();
  ipBgBookTitle = (w && w.title) || "";
  var btn = document.getElementById(btnId);
  if(btn) btn.disabled = true;
  var sb = document.getElementById("ipStop");
  if(sb) sb.style.display = "";
  ipLastStatus = (stepName || "正在生成") + "…";
  ipBodyLive = false;
  var bs = document.getElementById("ipBgStop");
  if(bs) bs.style.display = "";
  if(ipBgDetached) ipBgShow();
}
/* 一步生成收尾：无论成功、失败还是被停都走这里 */
function ipBusyEnd(btnId){
  var stopped = ipStopFlag;
  ipBusy = false;
  ipStopFlag = false;
  var btn = document.getElementById(btnId);
  if(btn) btn.disabled = false;
  var sb = document.getElementById("ipStop");
  if(sb) sb.style.display = "none";
  if(ipBgTimer){ clearInterval(ipBgTimer); ipBgTimer = null; }
  if(!ipBgDetached){ ipBgHideCard(); return; }
  var el = ipBgCardEl();
  ipBgTitleText("《" + (ipBgBookTitle || "") + "》IP 改编" + (stopped ? "已停止" : "完成"));
  ipBgSetMsg(ipLastStatus || (stopped ? "已停止，已写的内容都保留在作品相关 / 正文卷里。" : "全部完成，点「看进度」可以展开查看。"));
  var bs = document.getElementById("ipBgStop");
  if(bs) bs.style.display = "none";
  el.style.display = "block";
  ipBgDetached = false;
  toast("《" + (ipBgBookTitle || "") + "》IP 改编" + (stopped ? "已停止" : "完成") + "，点右下角「看进度」查看");
  if(ipBgDoneTimer) clearTimeout(ipBgDoneTimer);
  ipBgDoneTimer = setTimeout(function(){ el.style.display = "none"; }, 12000);
}
function ipOpen(){
  var w = getEdWork();
  if(!w){ toast("请先打开一本剧本"); return; }
  if(edType !== "drama"){ toast("小说 IP 改编只用于短剧剧本"); return; }
  ipPlan();
  ipSyncParams();
  var book = document.getElementById("ipBook");
  if(book) book.textContent = " · " + w.title;
  var ta = document.getElementById("ipNovelText");
  if(ta) ta.value = IP_NOVEL_TEXT;
  ipRenderFiles();
  ipSyncNovelInfo();
  ipRefreshPreviews();
  ipRenderLink();
  if(!TPL_LOADED) renderTemplates(); else tplRefreshSelectors();
  if(!ipBusy) ipBgDetached = false;
  ipBgHideCard();
  document.getElementById("ipMask").classList.add("show");
  ipStatus(ipLastStatus || "先上传原著（或粘贴正文），再按 ①→⑤ 依次点按钮；每一步结果都会写进作品相关，可随时手改");
}
function ipClose(){
  ipSavePlan();
  if(ipBusy){
    var el = document.getElementById("ipMask");
    if(el) el.classList.remove("show");
    ipBgDetached = true;
    ipBgShow();
    toast("已转到后台继续生成：完了右下角会提示，点「看进度」可以展开");
    return;
  }
  var el2 = document.getElementById("ipMask");
  if(el2) el2.classList.remove("show");
}
function ipReadFile(file){
  return new Promise(function(resolve){
    var ext = (file.name || "").split(".").pop().toLowerCase();
    if(ext === "doc" || ext === "docx"){
      var p = "";
      try { if(window.xywx && window.xywx.getFilePath) p = window.xywx.getFilePath(file) || ""; } catch(e){ p = ""; }
      if(!p){ resolve({ ok: false, error: "无法读取本地路径" }); return; }
      (window.xywx.readDocText ? window.xywx.readDocText(p) : Promise.resolve({ ok: false })).then(function(r){
        if(r && r.ok && String(r.text || "").trim()) resolve({ ok: true, text: String(r.text || "") });
        else resolve({ ok: false, error: (r && r.error) || "无内容" });
      }).catch(function(e){ resolve({ ok: false, error: e.message }); });
    }else{
      var rd = new FileReader();
      rd.onload = function(){ resolve({ ok: true, text: String(rd.result || "") }); };
      rd.onerror = function(){ resolve({ ok: false, error: "读取失败" }); };
      rd.readAsText(file, "utf-8");
    }
  });
}
/* 按段落切成不超过 size 字的块（超长段落直接硬切） */
function ipChunks(text, size){
  var paras = String(text || "").replace(/\r\n/g, "\n").split(/\n+/).map(function(s){ return s.trim(); }).filter(Boolean);
  var out = [], cur = "";
  paras.forEach(function(p){
    if(p.length > size){
      if(cur){ out.push(cur); cur = ""; }
      for(var i = 0; i < p.length; i += size) out.push(p.substr(i, size));
      return;
    }
    if(cur && (cur.length + p.length + 1) > size){ out.push(cur); cur = p; }
    else cur = cur ? (cur + "\n" + p) : p;
  });
  if(cur) out.push(cur);
  return out;
}
function ipRangeLines(text, from, to){
  var out = [];
  String(text || "").split(/\n+/).forEach(function(l){
    var s = l.trim();
    var m = s.match(/^【?第\s*(\d+)\s*[集]/);
    if(!m) return;
    var n = parseInt(m[1], 10);
    if(n >= from && n <= to) out.push(s);
  });
  return out.join("\n");
}
/* ① 通读原著，扒设定 / 人物 / 大纲 / 剧情 */
async function ipGenDig(){
  if(ipBusy){ ipStatus("正在生成中，请稍候…", true); return; }
  var cfg = ipCfg();
  if(!cfg) return;
  var w = getEdWork();
  if(!w) return;
  var ta = document.getElementById("ipNovelText");
  var novel = ta ? ta.value.trim() : "";
  if(novel.length < 300){ ipStatus("原著正文太短（至少 300 字）：先上传小说文件，或把正文粘贴进来", true); return; }
  var chunks = ipChunks(novel, IP_CHUNK_CHARS);
  var use = chunks.slice(0, IP_MAX_CHUNKS);
  var cut = chunks.length > use.length;
  ipBusyBegin("ipGenDig", "通读原著、扒取改编素材");
  try {
    var notes = [];
    for(var i = 0; i < use.length; i++){
      if(ipStopFlag) break;
      ipStatus("通读原著 " + (i + 1) + "/" + use.length + " 段（共 " + novel.length + " 字）…");
      var sys1 = "你是资深短剧改编策划。只提炼要点，不评论、不扩写、不引用超过 15 字的原文。";
      var usr1 = "小说《" + w.title + "》正文第 " + (i + 1) + "/" + use.length + " 段：\n\n" + use[i] + "\n\n请提炼：\n1）出场人物（姓名 / 身份 / 与主角关系 / 本段表现出的性格）\n2）关键事件（谁—做了什么—结果）\n3）冲突、反转、悬念\n4）重要设定、地点、时间、道具\n5）可直接用作对白的金句（不超过 15 字，可省略）\n用要点列出，宁可少而准。";
      var r = await aiChatOnce(cfg, sys1, usr1, aiFlowOutTokens(usr1));
      if(!r || !r.ok) throw new Error((r && r.error) || "通读失败");
      if(ipStopFlag) break;
      notes.push("【第 " + (i + 1) + " 段】\n" + String(r.text || "").trim());
    }
    if(ipStopFlag){
      ipStatus("已停止：通读了 " + notes.length + "/" + use.length + " 段，还没写入扒取结果", true);
      return;
    }
    ipStatus("合并提炼情节与人物…");
    var merged = notes.join("\n\n");
    if(merged.length > 20000) merged = merged.slice(0, 20000) + "\n（后文要点略）";
    var sys2 = "你是资深短剧改编策划，擅长把小说整理成可直接开写的改编底稿。只输出底稿本身，不要寒暄、不要评论。";
    var usr2 = "以下是从小说《" + w.title + "》全文分 " + use.length + " 段提炼的要点（按原文顺序）：\n\n" + merged + "\n\n请整理成《原著改编底稿》，严格按以下小节输出，每节都要有实际内容：\n一、一句话故事\n二、故事梗概（600~1000 字，按时间顺序，交代结局）\n三、主要人物小传（姓名 / 年龄 / 身份 / 性格 / 想要什么 / 软肋 / 人物关系 / 记忆点）\n四、次要人物（按功能分组：反派帮手、工具人、情感线）\n五、世界观与关键设定（时代、地点、规则、道具、特殊设定）\n六、主线（按阶段拆分，每阶段一句话）\n七、支线与副线\n八、关键情节点清单（按故事顺序编号，30~50 条，每条一句话）\n九、反转与爽点清单（标注大致在第几阶段爆发）\n十、改编提示（哪些情节压缩或删并、哪些必须保留、前 3 集怎么开局最抓人）";
    var r2 = await aiChatOnce(cfg, sys2, usr2, 16384);
    if(!r2 || !r2.ok) throw new Error((r2 && r2.error) || "合并失败");
    if(ipStopFlag){ ipStatus("已停止：还没写入扒取结果，可以稍后重跑第①步", true); return; }
    var dig = String(r2.text || "").trim();
    if(!dig){ ipStatus("模型没有返回扒取结果，请重试", true); return; }
    var nm = aiFlowWriteNewChapter(w, "原著扒取", dig, "（IP）原著扒取");
    persist();
    ipRefreshPreviews();
    ipStatus("扒取完成：已写入作品相关「" + nm + "」" + (cut ? "（原著较长，只通读了前 " + use.length + " 段，约 " + (IP_MAX_CHUNKS * IP_CHUNK_CHARS) + " 字）" : "") + "。下一步生成剧本设定。");
    toast("扒取完成，已写入「" + nm + "」");
  } catch(e){
    ipStatus("扒取失败：" + e.message, true);
  } finally {
    ipBusyEnd("ipGenDig");
  }
}
/* ===== 原著 / 参考稿 1:1 对照：分章切片、按集映射 ===== */
function ipCnNum(s){
  s = String(s || "").trim();
  if(/^[0-9]+$/.test(s)) return parseInt(s, 10);
  var dm = { "零":0, "一":1, "二":2, "两":2, "三":3, "四":4, "五":5, "六":6, "七":7, "八":8, "九":9 };
  var um = { "十":10, "百":100, "千":1000 };
  var n = 0, cur = 0;
  for(var i = 0; i < s.length; i++){
    var ch = s.charAt(i);
    if(dm[ch] !== undefined){ cur = dm[ch]; }
    else if(um[ch]){ n += (cur || 1) * um[ch]; cur = 0; }
  }
  return n + cur;
}
/* 按「第N章 / 第N回 / 第N节 / 第N集」切段；没有标题返回 [] */
function ipNovelUnits(text){
  var t = String(text || "").replace(/\r/g, "");
  if(!t) return [];
  var lines = t.split("\n"), units = [], cur = null, off = 0;
  for(var i = 0; i < lines.length; i++){
    var l = lines[i].trim();
    var m = l.match(/^第\s*([0-9]+|[一二三四五六七八九十百千零两]+)\s*[章回节集]/);
    if(m){
      if(cur) units.push(cur);
      cur = { no: ipCnNum(m[1]), start: off, label: l.slice(0, 30) };
    }
    off += lines[i].length + 1;
  }
  if(cur) units.push(cur);
  if(units.length < 2) return [];
  var L = t.length;
  units.forEach(function(u, i){
    u.end = units[i + 1] ? units[i + 1].start : L;
    u.text = t.slice(u.start, u.end).trim();
  });
  return units;
}
function ipNovelTextNow(){
  var ta = document.getElementById("ipNovelText");
  if(ta && String(ta.value || "").trim()) return String(ta.value).trim();
  return String(IP_NOVEL_TEXT || "").trim();
}
/* 第 epFrom ~ epTo 集对应的原著片段（按字数比例落到对应章） */
function ipNovelSlice(text, totalEps, epFrom, epTo){
  var t = String(text || "").replace(/\r/g, "");
  if(!t) return { text: "", fromUnit: 0, toUnit: 0 };
  var L = t.length, E = Math.max(1, totalEps || 1);
  var c1 = Math.floor((epFrom - 1) / E * L);
  var c2 = Math.floor(epTo / E * L);
  if(c2 <= c1) c2 = Math.min(L, c1 + 200);
  var units = ipNovelUnits(t);
  if(units.length){
    var U = units.length;
    var picked;
    if(U >= E){
      /* 章节数不少于集数：按章平均分，避免相邻集重复同一段 */
      var i1 = Math.floor((epFrom - 1) / E * U);
      var i2 = Math.max(i1, Math.ceil(epTo / E * U) - 1);
      picked = units.slice(i1, i2 + 1);
    }else{
      picked = units.filter(function(u){ return u.end > c1 && u.start < c2; });
      if(!picked.length) picked = units.filter(function(u){ return u.start >= c1 && u.start < c2; });
    }
    if(picked.length){
      return { text: picked.map(function(u){ return u.text; }).join("\n\n"), fromUnit: picked[0].no, toUnit: picked[picked.length - 1].no };
    }
  }
  return { text: t.slice(c1, c2), fromUnit: 0, toUnit: 0 };
}
/* 一集正文用：整段原著，太长就截断并说明不要提前写完 */
function ipNovelEpBlock(text, totalEps, ep, budget){
  var sl = ipNovelSlice(text, totalEps, ep, ep);
  var body = String(sl.text || "").trim();
  if(!body) return "";
  budget = budget || 10000;
  if(body.length > budget) body = body.slice(0, budget) + "\n（这一集对应的原著较长，先改编到这里，后面的情节留给下一集，不要提前写完）";
  return "【本集对应原著（必须 1:1 对照改编，禁止另编剧情）】"
    + (sl.fromUnit ? "（原著第 " + sl.fromUnit + (sl.toUnit && sl.toUnit !== sl.fromUnit ? "-" + sl.toUnit : "") + " 章）" : "")
    + "\n" + body;
}
/* 多集用：每集给一段原著节选，按集贴标签 */
function ipNovelRangeDigest(text, totalEps, from, to, perEp, budget){
  perEp = perEp || 2000;
  budget = budget || 14000;
  var out = [], used = 0;
  for(var ep = from; ep <= to; ep++){
    var sl = ipNovelSlice(text, totalEps, ep, ep);
    var body = String(sl.text || "").replace(/\n{2,}/g, "\n").trim();
    if(!body) continue;
    var head = "—第" + ep + "集对应原著" + (sl.fromUnit ? "（第 " + sl.fromUnit + (sl.toUnit && sl.toUnit !== sl.fromUnit ? "-" + sl.toUnit : "") + " 章）" : "") + "—";
    var seg = body.length > perEp ? body.slice(0, perEp) + "…" : body;
    if(used + seg.length + head.length > budget) break;
    out.push(head + "\n" + seg);
    used += seg.length + head.length;
  }
  return out.join("\n\n");
}
/* 剧本成色统计：场次数 / ∆ 动作行数 / 台词行数（用来判断像不像剧本） */
function ipScriptStats(txt){
  var lines = String(txt || "").replace(/\r/g, "").split("\n"), scenes = 0, acts = 0, dlg = 0;
  lines.forEach(function(raw){
    var l = raw.trim();
    if(!l) return;
    if(/^场\s*[0-9]+\s*[-－—]\s*[0-9]+/.test(l)){ scenes++; return; }
    if(/^∆/.test(l)){ acts++; return; }
    if(/^人物\s*[：:]/.test(l)) return;
    if(/^[^∆场【\s]{1,14}(（[^）]{0,12}）)?[：:]/.test(l)) dlg++;
  });
  return { scenes: scenes, acts: acts, dlg: dlg };
}
/* 参考例文（已上传的剧本）按集取出第 ep 集原文 */
function ipRefEpisodesBlock(exs, from, to, perEp, budget){
  var all = (exs || []).map(function(e){ return String((e && e.text) || ""); }).join("\n\n");
  var units = ipNovelUnits(all);
  if(!units.length) return "";
  perEp = perEp || 3000;
  budget = budget || 16000;
  var out = [], used = 0;
  for(var ep = from; ep <= to; ep++){
    var hit = null;
    units.forEach(function(u){ if(!hit && u.no === ep) hit = u; });
    if(!hit) continue;
    var body = hit.text.trim();
    var seg = body.length > perEp ? body.slice(0, perEp) + "…" : body;
    if(used + seg.length > budget) break;
    out.push("—参考剧本第 " + ep + " 集—\n" + seg);
    used += seg.length;
  }
  return out.join("\n\n");
}
/* ② 剧本设定 */
async function ipGenSetting(){
  if(ipBusy){ ipStatus("正在生成中，请稍候…", true); return; }
  var cfg = ipCfg();
  if(!cfg) return;
  var w = getEdWork();
  if(!w) return;
  var g = ipCollect(w);
  if(!g.dig){ ipStatus("还没扒原著：先点「① 通读原著，扒取改编素材」", true); return; }
  var p = ipPlan();
  ipBusyBegin("ipGenSetting", "生成剧本设定");
  try {
    ipStatus("生成剧本设定…");
    var usr = "【原著改编底稿】\n" + ipClip(g.dig, 14000)
      + "\n\n【改编参数】目标 " + p.episodes + " 集，每集约 " + p.epChars + " 字；"
      + (p.keepNames ? "保留原著人物姓名与核心世界观，只做剧本化改造。" : "可以改人名和部分设定，但核心人物关系与主线必须保留。")
      + (await ipTplBlock("setting")) 
      + "\n\n请输出剧本《" + w.title + "》的设定，严格按小节：\n一、剧名与一句话卖点（可用原著名，或原著名加副标题）\n二、人物表（每个角色：姓名 / 年龄 / 身份 / 性格 / 欲望 / 软肋 / 人物关系 / 外形与服装记忆点）\n三、世界观与规则（时代、地点、阶层关系、行业规则）\n四、主线结构（起—承—转—合，标注大致集数区间）\n五、每集节奏规则（开场 3 秒钩子怎么写、每集结尾钩子类型）\n六、审查与拍摄注意（危险、违法、血腥、成本过高的场面给出替代写法）\n七、台词风格与禁忌（口吻、称呼、不能出现的表达）";
    var r = await aiChatOnce(cfg, "你是资深短剧编剧和剧本策划。只输出设定正文，不要多余说明。", usr, aiFlowOutTokens(usr));
    if(!r || !r.ok) throw new Error((r && r.error) || "请求失败");
    if(ipStopFlag){ ipStatus("已停止：模型已经返回，但没有写入设定", true); return; }
    var txt = String(r.text || "").trim();
    if(!txt){ ipStatus("模型没有返回内容，请重试", true); return; }
    var nm = aiFlowWriteNewChapter(w, "剧本设定", txt, "（IP）剧本设定");
    persist();
    ipRefreshPreviews();
    ipStatus("剧本设定完成：已写入作品相关「" + nm + "」。下一步排分集大纲。");
    toast("剧本设定已写入「" + nm + "」");
  } catch(e){
    ipStatus("生成剧本设定失败：" + e.message, true);
  } finally {
    ipBusyEnd("ipGenSetting");
  }
}
/* 已演/已排剧情清单：把前 N 集的大纲条目压成清单喂给模型，防止 60 集里循环重复 */
function ipPrevBeats(outline, beforeEp, budget, perLine){
  if(!outline || beforeEp < 1) return "";
  budget = budget || 4800; perLine = perLine || 56;
  var list = {};
  String(outline).split(/\n+/).forEach(function(raw){
    var l = raw.trim();
    var m = l.match(/^【?第\s*(\d+)\s*集/);
    if(!m) return;
    var no = parseInt(m[1], 10);
    if(!no || no > beforeEp || list[no]) return;
    var one = "第" + no + "集：" + l.replace(/^【?第\s*\d+\s*集\s*】?\s*[：:]?\s*/, "").replace(/\s+/g, " ").trim();
    if(one.length > perLine) one = one.slice(0, perLine) + "…";
    list[no] = one;
  });
  var arr = [];
  for(var i = 1; i <= beforeEp; i++){ if(list[i]) arr.push(list[i]); }
  var out = arr.join("\n");
  /* 太长就丢掉最早的几集，保留最近的（越近的越容易被重复） */
  while(out.length > budget && arr.length > 1){ arr.shift(); out = arr.join("\n"); }
  return out;
}
/* 行级去重集合（比对两集正文有多像） */
function ipNormLines(txt){
  var out = [], seen = {};
  String(txt || "").split("\n").forEach(function(raw){
    var l = raw.trim().replace(/^∆/, "").replace(/[\s，。！？、,.!?"'（）()：:]/g, "");
    if(l.length < 8 || seen[l]) return;
    seen[l] = 1; out.push(l);
  });
  return out;
}
/* 本集与前面若干集的重复度：命中就返回最像的那一集 */
function ipRepeatHit(txt, vol, ep, windowN){
  var base = ipNormLines(txt);
  if(!base.length) return null;
  var hit = null;
  for(var k = 1; k <= (windowN || 8); k++){
    var prev = ipFindChapterByEp(vol, ep - k);
    if(!prev) continue;
    var set = ipNormLines(stripTags(prev.content || ""));
    if(!set.length) continue;
    var inter = 0, sample = [];
    base.forEach(function(l){ if(set.indexOf(l) >= 0){ inter++; if(sample.length < 2) sample.push(l); } });
    var score = inter / Math.min(base.length, set.length);
    if(!hit || score > hit.score) hit = { ep: ep - k, score: score, sample: sample.join("／") };
  }
  return (hit && hit.score >= 0.4) ? hit : null;
}
/* ③ 分集大纲：每 10 集一组 */
/* ===== ③④ 大纲 / 细纲：分组小、失败重试、还不行自动拆半，重排先清旧章节 ===== */
var IP_OUTLINE_STEP = 5;
function ipRefChapters(w, key){
  var vol = aiFlowRefVol(w);
  if(!vol) return [];
  return (vol.chapters || []).filter(function(c){
    var t = aiFlowChTitle(c);
    return /^[（(]IP[）)]/.test(t) && new RegExp(key).test(t);
  });
}
function ipDropRefChapters(w, key){
  var vol = aiFlowRefVol(w);
  if(!vol || !Array.isArray(vol.chapters)) return 0;
  var n = vol.chapters.length;
  vol.chapters = vol.chapters.filter(function(c){
    var t = aiFlowChTitle(c);
    return !(/^[（(]IP[）)]/.test(t) && new RegExp(key).test(t));
  });
  return n - vol.chapters.length;
}
/* ③ 分集大纲：每 5 集一组。一次请求 110 秒超时的服务上，10 集一组必炸，缩到 5 集；失败重试一次，再不行拆成两组 */
async function ipOutlineGroup(cfg, w, from, to, depth){
  if(ipStopFlag) return false;
  var g2 = ipCollect(w);
  var total = ipPlan().episodes;
  var prev = ipPrevBeats(g2.outline, from - 1, 2600, 44);
  var tplB = await ipTplBlock("outline", from);
  var novelSrc = ipNovelTextNow();
  var novelDig = novelSrc ? ipNovelRangeDigest(novelSrc, total, from, to, 1300, 11000) : "";
  var usr = "【原著改编底稿（节选）】\n" + ipClip(g2.dig, 4500)
    + (novelDig ? "\n\n【原著对应区间（1:1 对照母本，已按集切好）】\n" + novelDig : "")
    + ipLinkBlock(w, 4000, "outline")
    + "\n\n【剧本设定（节选）】\n" + ipClip(g2.setting, 5000) + tplB
    + (prev ? "\n\n【已经排好的前 " + (from - 1) + " 集（这些事件已经用掉，本组绝对不许重演）】\n" + prev : "")
    + "\n\n全剧共 " + total + " 集，本组负责第 " + from + " 集到第 " + to + " 集（占全剧 " + Math.round((from - 1) / total * 100) + "%~" + Math.round(to / total * 100) + "%），本组内容必须落在与这个位置相符的故事阶段。\n"
    + "请为《" + w.title + "》排第 " + from + " 集到第 " + to + " 集的分集大纲。一集一行，格式必须是：\n第" + from + "集：核心事件（一句话，含冲突）｜钩子：本集结尾留下什么悬念\n一直写到第" + to + "集。\n"
    + "【剧情 1:1 硬要求】每集只改编上面「原著对应区间」里属于它那一段已经发生的事：事件顺序、前因后果、人物做了什么、结果如何，必须跟原著一致；允许合并过场、压缩叙述、把描写换成台词和 ∆ 动作，禁止新增原著没有的主线事件、人物和反转，也不许把后面集数的剧情提前挪过来。\n"
    + "【禁止循环硬要求（最重要）】\n"
    + "1）「已经排好的前 N 集」里演过的事件，本组一律不许再演一遍，也不许换个人、换个地点、换个说法重演同一件事：已经摊过牌就不许再摊一次，已经开过庭就不许再开一次，已经跳过楼就不许再跳一次，已经离过婚、已经搬过家都不许再来一轮；\n"
    + "2）本组必须往前推进：时间线单向走，人物状态、已经拿到的证据、已经公开的秘密、已经断裂的关系都要延续，后面不能当没发生过；\n"
    + "3）全剧关键高潮（摊牌、开庭、跳楼、大反转）全剧只允许出现一次，后段只能写它带来的连锁后果——新的麻烦、新的对手、新的阶段；\n"
    + "4）原著素材如果在前面集数已经用完，就接着写「这件事之后」发生的新事件，绝对不许回头把前面的剧情再来一轮；\n"
    + "5）写完自查：本组这几集之间、以及本组与前面各集之间，都不能有两集在讲同一件事。\n"
    + "要求：每集都要有实际推进，不许凑数；开场即冲突；每集结尾都要有钩子；不要输出任何说明、标题或小节。";
  for(var attempt = 0; attempt < 2; attempt++){
    if(ipStopFlag) return false;
    ipStatus("排分集大纲：第 " + from + "-" + to + " 集" + (attempt ? "（超时重试）" : "") + "…");
    var r = null;
    try { r = await aiChatOnce(cfg, "你是资深短剧编剧。只输出分集大纲的条目行，不要说明。", usr, 2048); } catch(e0){ r = null; }
    if(r && r.ok){
      var raw = String(r.text || "");
      var lines2 = raw.split(/\n+/).map(function(l){ return l.trim(); }).filter(function(l){
        return /^【?第\s*\d+\s*[集]/.test(l);
      });
      if(lines2.length){
        aiFlowWriteNewChapter(w, "分集大纲", lines2.join("\n"), "（IP）分集大纲（" + from + "-" + to + "）");
        persist();
        return true;
      }
    }
    await new Promise(function(res){ setTimeout(res, 1000); });
  }
  /* 一次请求跑不完就拆半：5 集 → 2 集 + 3 集，单次生成时间砍一半 */
  if(to - from >= 2 && depth < 2){
    var mid = Math.floor((from + to) / 2);
    ipStatus("第 " + from + "-" + to + " 集没排出来（模型超时或没按格式返回），拆成 " + from + "-" + mid + "、" + (mid + 1) + "-" + to + " 两组重排…", false);
    var a = await ipOutlineGroup(cfg, w, from, mid, depth + 1);
    var b = await ipOutlineGroup(cfg, w, mid + 1, to, depth + 1);
    return a && b;
  }
  return false;
}
async function ipGenOutline(){
  if(ipBusy){ ipStatus("正在生成中，请稍候…", true); return; }
  var cfg = ipCfg();
  if(!cfg) return;
  var w = getEdWork();
  if(!w) return;
  var g = ipCollect(w);
  if(!g.dig){ ipStatus("还没扒原著：先点「① 通读原著，扒取改编素材」", true); return; }
  var p = ipPlan();
  var total = p.episodes;
  /* 没粘原著全文时，全靠底稿改编几十集，素材会不够、最容易前后循环，先提醒一句 */
  if(!ipNovelTextNow() && total > 20){
    toast("提示：还没粘原著全文，只用 " + String(g.dig || "").length + " 字底稿改编 " + total + " 集，素材容易不够、前后剧情会循环；建议把原著全文粘到「原著全文」框里再排大纲");
  }
  /* 重排＝整份重做：先清掉旧的「（IP）分集大纲」章节，免得上一次的半成品和新结果混在一起、组号还错位 */
  var olds = ipRefChapters(w, "分集大纲");
  if(olds.length){
    if(!window.confirm("重排分集大纲会先清掉现有的 " + olds.length + " 个「（IP）分集大纲」章节（手动改过的也一起清），然后整份重排。继续？")) return;
    ipDropRefChapters(w, "分集大纲");
    persist();
    ipRefreshPreviews();
  }
  ipBusyBegin("ipGenOutline", "排分集大纲");
  var made = 0, failedFrom = [];
  try {
    for(var from = 1; from <= total; from += IP_OUTLINE_STEP){
      if(ipStopFlag) break;
      var to = Math.min(total, from + IP_OUTLINE_STEP - 1);
      var ok = await ipOutlineGroup(cfg, w, from, to, 0);
      if(ok) made++; else failedFrom.push(from + "-" + to);
      persist();
      ipRefreshPreviews();
    }
    if(ipStopFlag) ipStatus("已停止：完成 " + made + " 组大纲，结果都在作品相关", true);
    else if(failedFrom.length) ipStatus("大纲部分完成：成功 " + made + " 组，第 " + failedFrom.join("、") + " 集这几组没排出来（模型 110 秒超时）。可以直接再点一次「③ 生成分集大纲」，已排好的会保留，只补没排的组。", true);
    else ipStatus("分集大纲全部完成（共 " + total + " 集，" + made + " 组）。要改某几集，直接改作品相关里对应的「（IP）分集大纲（x-y）」，下一步按最新版本走。");
    if(made) toast("分集大纲已写入作品相关");
  } catch(e){
    ipStatus("生成分集大纲失败：" + e.message + "（已完成 " + made + " 组保留，可直接再点一次续排）", true);
  } finally {
    ipBusyEnd("ipGenOutline");
  }
}
/* ④ 分集细纲：每 5 集一组，同样失败重试、再不行拆半 */
async function ipDetailGroup(cfg, w, from, to, depth){
  if(ipStopFlag) return false;
  var g2 = ipCollect(w);
  var total = ipPlan().episodes;
  var ol = ipRangeLines(g2.outline, from, to);
  var tplB = await ipTplBlock("detail", from);
  var novelSrc2 = ipNovelTextNow();
  var novelDig2 = novelSrc2 ? ipNovelRangeDigest(novelSrc2, total, from, to, 2200, 12000) : "";
  var prevd = ipPrevDetailBeats(g2.detail, from - 1);
  var usr = tplB + (ol ? "【本段分集大纲】\n" + ol + "\n\n" : "")
    + "【原著改编底稿（节选）】\n" + ipClip(g2.dig, 3500)
    + (novelDig2 ? "\n\n【原著对应区间（1:1 对照母本，已按集切好）】\n" + novelDig2 : "")
    + ipLinkBlock(w, 4000, "detail")
    + "\n\n【剧本设定（节选）】\n" + ipClip(g2.setting, 4000)
    + (prevd ? "\n\n【前面已经写过的细纲提要（不许重演这些场次）】\n" + prevd : "")
    + "\n\n请为《" + w.title + "》写第 " + from + " 集到第 " + to + " 集的分集细纲。每集格式严格如下：\n【第" + from + "集】\n场次：1. 内景 地点 时间；2. 外景 地点 时间（2~4 个场次，每场一句话说清发生什么）\n冲突：……\n反转/爽点：……\n结尾钩子：……\n台词要点：2~3 句关键台词（角色名：台词）\n"
    + "【剧情 1:1 硬要求】每集细纲必须对着它那一段原著来排：原著里这一集出了哪几件事、谁跟谁起冲突、结果怎样，场次就按这些事件拆（有几个关键事件就几场，2~4 场），不许增加原著没有的事件，也不许把后面集数的情节提前写进来。\n"
    + "【不许循环】前后各集的场次不能是同一件事：已经写过的冲突、场景、动作不许换个地点再排一遍；如果原著这一段素材前面用掉了，就写它带来的新后果。\n"
    + "每集 100~200 字；场次要能直接拍，不要写心理描写和比喻。一直写到第" + to + "集。";
  for(var attempt = 0; attempt < 2; attempt++){
    if(ipStopFlag) return false;
    ipStatus("写分集细纲：第 " + from + "-" + to + " 集" + (attempt ? "（超时重试）" : "") + "…");
    var r = null;
    try { r = await aiChatOnce(cfg, "你是资深短剧编剧。只输出分集细纲，不要说明。", usr, 4096); } catch(e0){ r = null; }
    if(r && r.ok){
      var txt = String(r.text || "").trim();
      if(txt && /【\s*第\s*\d+\s*集\s*】/.test(txt)){
        aiFlowWriteNewChapter(w, "分集细纲", txt, "（IP）分集细纲（" + from + "-" + to + "）");
        persist();
        return true;
      }
    }
    await new Promise(function(res){ setTimeout(res, 1000); });
  }
  if(to - from >= 2 && depth < 2){
    var mid = Math.floor((from + to) / 2);
    ipStatus("第 " + from + "-" + to + " 集细纲没出来，拆成 " + from + "-" + mid + "、" + (mid + 1) + "-" + to + " 两组重写…", false);
    var a = await ipDetailGroup(cfg, w, from, mid, depth + 1);
    var b = await ipDetailGroup(cfg, w, mid + 1, to, depth + 1);
    return a && b;
  }
  return false;
}
/* 前面已经写过的细纲：「场次」行摘出来，防止后段把同样的场次再排一遍 */
function ipPrevDetailBeats(detail, beforeEp){
  if(!detail || beforeEp < 1) return "";
  var out = [], used = 0;
  var re = /【\s*第\s*(\d+)\s*集\s*】([\s\S]*?)(?=【\s*第\s*\d+\s*集\s*】|$)/g, m = null;
  while((m = re.exec(String(detail)))){
    var no = parseInt(m[1], 10);
    if(!no || no > beforeEp) continue;
    var sc = (m[2].match(/场次[：:]\s*([\s\S]*?)\n/) || [])[1] || "";
    sc = sc.replace(/\s+/g, " ").trim();
    if(!sc) continue;
    var one = "第" + no + "集：" + (sc.length > 60 ? sc.slice(0, 60) + "…" : sc);
    if(used + one.length > 2600) break;
    out.push(one); used += one.length;
  }
  return out.join("\n");
}
async function ipGenDetail(){
  if(ipBusy){ ipStatus("正在生成中，请稍候…", true); return; }
  var cfg = ipCfg();
  if(!cfg) return;
  var w = getEdWork();
  if(!w) return;
  var g = ipCollect(w);
  if(!g.outline){ ipStatus("还没分集大纲：先点「③ 生成分集大纲」", true); return; }
  var p = ipPlan();
  var total = p.episodes;
  var olds = ipRefChapters(w, "分集细纲");
  if(olds.length){
    if(!window.confirm("重写分集细纲会先清掉现有的 " + olds.length + " 个「（IP）分集细纲」章节（手动改过的也一起清），然后整份重写。继续？")) return;
    ipDropRefChapters(w, "分集细纲");
    persist();
    ipRefreshPreviews();
  }
  ipBusyBegin("ipGenDetail", "写分集细纲");
  var made = 0, failedFrom = [];
  try {
    for(var from = 1; from <= total; from += 5){
      if(ipStopFlag) break;
      var to = Math.min(total, from + 4);
      var ok = await ipDetailGroup(cfg, w, from, to, 0);
      if(ok) made++; else failedFrom.push(from + "-" + to);
      persist();
      ipRefreshPreviews();
    }
    if(ipStopFlag) ipStatus("已停止：完成 " + made + " 组细纲，结果都在作品相关", true);
    else if(failedFrom.length) ipStatus("细纲部分完成：成功 " + made + " 组，第 " + failedFrom.join("、") + " 集这几组没写出来（模型 110 秒超时）。可以直接再点一次「④ 写分集细纲」补上。", true);
    else ipStatus("分集细纲全部完成（共 " + total + " 集，" + made + " 组）。下一步按集生成正文。");
    if(made) toast("分集细纲已写入作品相关");
  } catch(e){
    ipStatus("生成分集细纲失败：" + e.message + "（已完成 " + made + " 组保留）", true);
  } finally {
    ipBusyEnd("ipGenDetail");
  }
}
/* 剧本正文格式归一化：场号重排、∆ 动作行、人物行 */
function ipFormatBody(txt, ep, startSeq){
  var lines = String(txt || "").replace(/\r\n/g, "\n").split("\n");
  var out = [], scene = (startSeq || 1) - 1;
  lines.forEach(function(raw){
    var s = raw.replace(/^\s+/, "").replace(/\s+$/, "");
    if(!s){ out.push(""); return; }
    /* 去掉集号标题、分隔线、markdown 标记 */
    if(/^(?:#+\s*)?(?:【?\s*第\s*[0-9一二三四五六七八九十]+\s*集\s*】?|第\s*[0-9一二三四五六七八九十]+\s*集)$/.test(s)) return;
    if(/^[-*_=]{3,}$/.test(s)) return;
    s = s.replace(/^[-*•]\s*/, "");
    /* 动作行统一成 ∆ */
    s = s.replace(/^[△▲Δ▵]\s*/, "∆");
    /* 人物行：统一全角冒号、去掉顿号逗号 */
    if(/^人物\s*[：:]/.test(s)){
      s = "人物：" + s.replace(/^人物\s*[：:]\s*/, "").replace(/[、，,／/]+/g, " ").replace(/\s+/g, " ").trim();
      out.push(s); return;
    }
    /* 场次行：场X-Y / 场 X-Y */
    var m1 = s.match(/^场\s*[0-9]+\s*[-－—]\s*[0-9]+\s*(.*)$/);
    if(m1){
      scene++;
      out.push(("场" + ep + "-" + scene + (m1[1] ? " " + m1[1] : "")).replace(/\s+$/, ""));
      return;
    }
    /* 旧写法：1. 内景 客厅 日 / 1、夜 内 客厅 → 场X-N 日 内 客厅 */
    var m2 = s.match(/^(?:第?\s*)?([0-9]+)\s*[.、．]\s*(.*)$/);
    if(m2 && /^(内景|外景|内|外|日|夜|晨|黄昏|傍晚|清晨|午后)/.test(m2[2])){
      var rest = m2[2].replace(/^内景/, "内").replace(/^外景/, "外");
      var a = rest.match(/^(内|外)\s+(.+?)\s+(日|夜|晨|黄昏|傍晚|清晨|午后)\s*$/);
      var b = rest.match(/^(日|夜|晨|黄昏|傍晚|清晨|午后)\s+(内|外)\s+(.+)$/);
      var body = rest;
      if(a) body = a[3] + " " + a[1] + " " + a[2];
      else if(b) body = b[1] + " " + b[2] + " " + b[3];
      scene++;
      out.push("场" + ep + "-" + scene + " " + body);
      return;
    }
    /* 台词行保留；其余描述性文字统一补 ∆ */
    if(/^∆/.test(s) || /^[^：:\s]{1,12}(?:（[^）]*）)?[：:]/.test(s)){ out.push(s); return; }
    out.push("∆" + s);
  });
  var res = [];
  out.forEach(function(l){ if(l === "" && res.length && res[res.length - 1] === "") return; res.push(l); });
  return res.join("\n").trim();
}
/* ===== 剧本连续性工具：拆场、场次骨架、上一集结尾状态 ===== */
function ipSceneList(text){
  var lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  var scenes = [], cur = null;
  lines.forEach(function(raw){
    var s = raw.trim();
    if(!s) return;
    if(/^场\s*[0-9]+\s*[-－—]\s*[0-9]+/.test(s)){
      if(cur) scenes.push(cur);
      cur = { header: s, lines: [] };
      return;
    }
    if(cur) cur.lines.push(s);
  });
  if(cur) scenes.push(cur);
  return scenes;
}
function ipSceneGist(sc, budget){
  var parts = [sc.header];
  var person = "", acts = [];
  sc.lines.forEach(function(l){
    if(!person && /^人物\s*[：:]/.test(l)){ person = l; return; }
    if(acts.length < 2 && !/^人物\s*[：:]/.test(l)) acts.push(l);
  });
  if(person) parts.push(person);
  parts = parts.concat(acts);
  var s = parts.join("\n");
  return s.length > (budget || 180) ? s.slice(0, budget || 180) + "…" : s;
}
function ipSceneListBrief(text, budget, maxScenes){
  var scenes = ipSceneList(text);
  if(!scenes.length) return "";
  var picked = scenes.slice(-(maxScenes || 10));
  var s = picked.map(function(sc){ return ipSceneGist(sc, 180); }).join("\n");
  return s.length > (budget || 1200) ? s.slice(0, budget || 1200) + "…" : s;
}
function ipLastScene(text, budget){
  var scenes = ipSceneList(text);
  if(!scenes.length) return "";
  var last = scenes[scenes.length - 1];
  var s = last.header + "\n" + last.lines.join("\n");
  return s.length > (budget || 1400) ? "…" + s.slice(-(budget || 1400)) : s;
}
function ipFindChapterByEp(vol, no){
  var found = null;
  (vol && vol.chapters || []).forEach(function(c){
    if(found) return;
    if(new RegExp("^第\\s*" + no + "\\s*集").test(String(c.title || "").trim())) found = c;
  });
  return found;
}
/* 上一集结尾状态：最后一场原文 + 上一集场次骨架 + 上上集骨架 */
function ipContinuityBlock(vol, ep){
  var prev = ipFindChapterByEp(vol, ep - 1);
  if(!prev) return "";
  var prevTxt = stripTags(prev.content || "").trim();
  if(!prevTxt) return "";
  var parts = ["【上一集（第 " + (ep - 1) + " 集）结尾状态 —— 本集必须从这里接上】"];
  var last = ipLastScene(prevTxt, 1400);
  if(last) parts.push("上一集最后一场（原文）：\n" + last);
  var list = ipSceneListBrief(prevTxt, 1200, 10);
  if(list) parts.push("上一集场次骨架：\n" + list);
  var prev2 = ipFindChapterByEp(vol, ep - 2);
  if(prev2){
    var p2 = stripTags(prev2.content || "").trim();
    var l2 = ipSceneListBrief(p2, 600, 6);
    if(l2) parts.push("第 " + (ep - 2) + " 集场次骨架（更早前情，只作人物与线索延续参考）：\n" + l2);
  }
  return parts.join("\n\n") + "\n\n";
}
/* 连贯性硬要求：集与集、场与场都要接上 */
function ipContinuityRules(ep){
  var head;
  if(ep <= 1){
    head = "1）这是第 1 集：第一场开场 3 秒内进冲突，直接演正在发生的事，不要写前史交代、不要从起床吃饭写起；\n"
      + "2）第一场就落到具体地点、具体时间和在场人物，第一句台词就要带冲突；\n";
  }else{
    head = "1）本集第一场必须直接承接上面「上一集最后一场」的时间、地点、在场人物和没做完的动作：同一天同一地点就原地接着演；要换地点，第一行用 ∆ 写清怎么到的（推门进来 / 跟过去 / 赶到 / 电话打进来），禁止无交代硬跳；\n"
      + "2）第一场第一句台词或第一个 ∆ 要立刻回应上一集结尾那句话/那个动作（上一集谁说完什么、谁刚做什么，这一集马上有反应）；\n";
  }
  return "【连贯性硬要求（比字数重要）】\n" + head
    + "3）场与场之间必须因果相连：后一场由前一场的结果触发；每场第一行 ∆ 写清承接（例：∆陈静把检查单塞进包里，跟着刘凤兰进了客厅）；\n"
    + "4）人物不凭空出现、不凭空消失：上一场在场的人要离场，必须有动作交代（∆xx转身出门）；新人物登场先有敲门、推门、电话、喊人、跟进来等动作；\n"
    + "5）道具与信息连续：手机、录音、检查单、欠条、伤口、车钥匙、衣物一旦出现，后面场次要交代它的状态（在谁手里、有没有被发现）；\n"
    + "6）时间连续：同一夜的连续场次，场次行照写 夜，第一行 ∆ 带「还在 / 跟着 / 回到 / 赶到」这类连续词；要跨时间必须由台词或 ∆字幕卡 明说（三天后 / 第二天一早），不许默默跳；\n"
    + "7）情绪与关系连续：上一场吵到什么程度，下一场不能突然和好；态度转变必须有触发事件；\n"
    + "8）本集最后一场收在本集钩子上，并留下一个下一集第一场能直接接住的动作或台词；\n"
    + "9）禁止「另一边 / 与此同时 / 画面一转」这类硬切；必须切场景时用 ∆ 明写切换并交代因果。";
}
/* 剧本正文格式规范：IP 改编与创作助手共用 */
function ipBodyFormatSpec(ep, startSeq, need){
  var sceneHint = need <= 800 ? "2~3 场" : (need <= 1500 ? "3~4 场" : "4~6 场");
  var fmtSpec = "剧本格式（严格按这个格式写，不要写成小说）：\n"
    + "场" + ep + "-" + startSeq + " 夜 内 客厅\n"
    + "人物：角色A 角色B 角色C\n"
    + "∆角色A把文件拍在桌上，角色B抬头看他。\n"
    + "角色B（冷笑）：这事今天必须说清楚，谁也别想躲。\n"
    + "角色A（内心独白）：又来了，每次都这样。\n"
    + "场" + ep + "-" + (startSeq + 1) + " 夜 内 走廊\n"
    + "人物：角色A 角色D\n"
    + "∆角色A快步冲进门，角色D迎上来。\n"
    + "角色A：到底出了什么事？\n\n"
    + "规则：\n"
    + "1）本集写 " + sceneHint + "，场次号写「场" + ep + "-场序」：从 场" + ep + "-" + startSeq + " 开始，往后依次 场" + ep + "-" + (startSeq + 1) + "、场" + ep + "-" + (startSeq + 2) + "；\n"
    + "2）场次行一行写全：场号 + 空格 + 时间（日/夜）+ 空格 + 内/外 + 空格 + 地点；\n"
    + "3）场次行下面紧跟一行「人物：」，列出本场出场人物，用空格隔开，不加顿号逗号；\n"
    + "4）动作、表情、镜头、关键道具单独成行，行首写 ∆，一行一个动作，用短句；禁止心理描写、比喻、环境铺陈、氛围预告；\n"
    + "5）台词单独一行：角色名（情绪或动作）：台词；内心独白写「角色名（内心独白）：……」，不要旁白解释；\n"
    + "6）不要写集号标题，不要写「第一场」「场景一」这类小标题，不要加粗，不要任何说明文字；\n"
    + "7）开场三秒进冲突，最后一场留钩子。";
  return fmtSpec;
}
/* ⑤ 分集正文 */
async function ipGenBody(){
  if(ipBusy){ ipStatus("正在生成中，请稍候…", true); return; }
  var cfg = ipCfg();
  if(!cfg) return;
  var w = getEdWork();
  if(!w) return;
  ipSavePlan();
  var p = ipPlan();
  var g = ipCollect(w);
  if(!g.outline && !g.detail){ ipStatus("还没有分集大纲和细纲：先做「③ 生成分集大纲」", true); return; }
  var total = p.episodes;
  var from = Math.max(1, Math.min(total, p.bodyFrom || 1));
  var to = Math.max(from, Math.min(total, p.bodyTo || total));
  var dmap = ipDetailMap(w);
  var chars = parseInt(document.getElementById("ipEpChars").value, 10);
  if(isNaN(chars) || chars <= 0) chars = p.epChars;
  /* 勾了「已写的集也重写」就整集覆盖，不接着旧内容续写 */
  var bodyOverOn = false;
  var overEl = document.getElementById("ipBodyOver");
  if(overEl) bodyOverOn = !!overEl.checked;
  var targetVol = null;
  for(var i = 0; i < (w.vols || []).length; i++){ if(!w.vols[i].isRel && !isRefVol(w.vols[i])){ targetVol = w.vols[i]; break; } }
  if(!targetVol){
    w.vols = Array.isArray(w.vols) ? w.vols : [];
    targetVol = { id: "v" + Date.now(), title: "第一卷", chapters: [] };
    w.vols.push(targetVol);
  }
  if(!Array.isArray(targetVol.chapters)) targetVol.chapters = [];
  ipBusyBegin("ipGenBody", "按集生成正文");
  /* 编辑器自动建的空章「第一集」直接拿来当第 1 集，避免多出一个空章 */
  if(Array.isArray(targetVol.chapters)){
    var cnMap = { "一":1,"二":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9,"十":10 };
    targetVol.chapters.forEach(function(c){
      if(stripTags(c.content || "").trim()) return;
      var tt = String(c.title || "").trim();
      var m = tt.match(/^第\s*([0-9]{1,3}|[一二三四五六七八九十]{1,3})\s*集$/);
      if(!m) return;
      var key = m[1], cn = 0;
      if(/^[0-9]+$/.test(key)) cn = parseInt(key, 10);
      else if(key === "十") cn = 10;
      else if(key.length === 1) cn = cnMap[key] || 0;
      else if(key.length === 2 && key.charAt(0) === "十") cn = 10 + (cnMap[key.charAt(1)] || 0);
      else if(key.length === 2 && key.charAt(1) === "十") cn = (cnMap[key.charAt(0)] || 0) * 10;
      else if(key.length === 3 && key.charAt(1) === "十") cn = (cnMap[key.charAt(0)] || 0) * 10 + (cnMap[key.charAt(2)] || 0);
      if(cn > 0) c.title = "第" + cn + "集";
    });
  }
  var filled = 0, skipped = 0, failList = [];
  try {
    ipStatus("准备文风参考…");
    await refreshAiFlowPersonalStyle();
    for(var ep = from; ep <= to; ep++){
      if(ipStopFlag) break;
      var exist = null;
      targetVol.chapters.forEach(function(c){
        if(exist) return;
        var m = String(c.title || "").trim().match(new RegExp("^第\\s*" + ep + "\\s*集"));
        if(m) exist = c;
      });
      var existLen = exist ? stripTags(exist.content || "").trim().length : 0;
      var overWrite = !!(bodyOverOn && exist && existLen > 0);
      if(overWrite) existLen = 0;
      if(exist && existLen > 0 && existLen >= Math.floor(chars * 0.6)){
        skipped++;
        ipBodyInfo("第 " + ep + " 集已有 " + existLen + " 字（目标 " + chars + " 字），已写够，跳过");
        continue;
      }
      var half = !!(exist && existLen > 0);
      var need = half ? Math.max(200, chars - existLen) : chars;
      ipBodyInfo("正在生成第 " + ep + " 集（" + (ep - from + 1) + "/" + (to - from + 1) + "）" + (half ? "，本集已有 " + existLen + " 字，接着往下写" : "") + "，约 " + need + " 字…");
      var epDetail = dmap[ep] || "";
      var ol = ipRangeLines(g.outline, ep, ep);
      var novelEp = ipNovelEpBlock(ipNovelTextNow(), ipPlan().episodes, ep, 6000);
      var contBlock = ipContinuityBlock(targetVol, ep);
      /* 全剧已演过的事件清单：模型看不到就会把前面的冲突再演一遍 */
      var beats = ipPrevBeats(g.outline, ep - 1, 2800, 40);
      var startSeq = 1;
      if(half){
        var smRe = /场\s*[0-9]+\s*[-－—]\s*([0-9]+)/g, sm = null, maxSeq = 0;
        while((sm = smRe.exec(String(exist.content || "")))){
          var n = parseInt(sm[1], 10);
          if(!isNaN(n) && n > maxSeq) maxSeq = n;
        }
        startSeq = maxSeq + 1;
      }
      var fmtSpec = ipBodyFormatSpec(ep, startSeq, need);
      var tplB = await ipTplBlock("body", ep);
      var halfBlock = "";
      if(half && exist){
        var exTxt = stripTags(exist.content || "").trim();
        halfBlock = "【本集已写部分（从断点接着写，不要重复）】\n"
          + (exTxt.length > 2500 ? "…" + exTxt.slice(-2500) : exTxt)
          + "\n\n【本集断点处的最后一场】\n" + ipLastScene(exTxt, 1200)
          + "\n（续写的第一场必须接着这一场的时间、地点和动作往下走，场次号从 场" + ep + "-" + startSeq + " 开始）\n\n";
      }
      var usr = tplB + (g.setting ? "【剧本设定（节选）】\n" + ipClip(g.setting, 4000) + "\n\n" : "")
        + (beats ? "【已经演过的剧情（第 1-" + (ep - 1) + " 集，禁止重演）】\n" + beats + "\n\n" : "")
        + (ol ? "【本集大纲】\n" + ol + "\n\n" : "")
        + (epDetail ? "【本集细纲】\n" + epDetail + "\n\n" : "")
        + (novelEp ? novelEp + "\n\n" : "")
        + contBlock
        + halfBlock
        + (AI_FLOW_LIB_STYLE ? AI_FLOW_LIB_STYLE + "\n\n" : "")
        + "请写【第" + ep + "集】的短剧剧本正文，约 " + need + " 字" + (half ? "（本集已有 " + existLen + " 字，接着往下写，只输出续写部分，不要重复已有内容，场次号从 场" + ep + "-" + startSeq + " 开始）" : "")
        + "。剧情 1:1 对照上面「本集对应原著」：这一集演的事、先后顺序、人物做了什么、结果如何必须跟原著一致，只做剧本化（把叙述改成 ∆ 动作和台词），禁止另编剧情、禁止把下一集的事提前写。只写这一集，写完就停。\n\n"
        + "【不许循环】上面「已经演过的剧情」里列过的事件不许再演一遍：同样的砸东西、同样的拿刀、同样的爬窗台、同样的摊牌、同样的开庭，只许在台词里一句话带过，不许整场重演；如果原著这一段素材已经被前面用掉，就演它带来的新后果、新冲突，本集必须推进到新状态。\n\n"
        + ipContinuityRules(ep) + "\n\n" + fmtSpec;
      var txt = "", lastErr = "", tries = 0, repNote = "";
      while(tries < 3){
        var r = await aiChatOnce(cfg, "你是资深短剧编剧，写的是能直接开机拍摄的短剧剧本，不是小说：只写场次行「场N-M 时间 内/外 地点」、人物行、∆ 开头的动作行、台词行「角色名（情绪）：台词」，禁止成段叙述、心理描写、环境铺陈和比喻。按分集细纲和原著对应片段写剧本正文，剧情必须 1:1 对照原著，严格衔接上一集结尾" + (half ? "，并接着本集已写内容往下写，不重复已有内容" : "") + "。必须输出正文，不能留空。直接输出本集剧本：", usr + repNote, aiFlowOutTokens(usr));
        if(!r || !r.ok){ lastErr = (r && r.error) || "请求失败"; txt = ""; }
        else {
          var cand = ipFormatBody(String(r.text || ""), ep, startSeq);
          var scN = ipSceneList(cand).length;
          var scNeed = need >= 600 ? 2 : 1;
          var stC = ipScriptStats(cand);
          if(cand && scN >= scNeed && stC.dlg >= stC.scenes && stC.acts >= stC.scenes) txt = cand;
          else if(cand && scN === 0) { txt = ""; lastErr = "写成小说段落了：没有场次行「场" + ep + "-M 时间 内/外 地点」，也没写成台词"; }
          else if(cand && scN < scNeed) { txt = ""; lastErr = "只写出 " + scN + " 场（至少 " + scNeed + " 场），场与场没分开"; }
          else { txt = ""; lastErr = "写成小说不像剧本（场次 " + stC.scenes + " 场、∆ 动作 " + stC.acts + " 行、台词 " + stC.dlg + " 行）"; }
        }
        /* 重复检测：与最近 8 集高度重合就判为循环，带着「上一版重复了什么」重写一次 */
        if(txt){
          var __rep = ipRepeatHit(txt, targetVol, ep, 8);
          if(__rep && tries < 2){
            repNote = "\n\n【上一版被判为重复，必须重写】你上一次写的内容和第 " + __rep.ep + " 集高度重复（相似度约 " + Math.round(__rep.score * 100) + "%），重复的句子例如：" + __rep.sample + "。本集必须写本集大纲/细纲里还没演过的新事件，禁止再演这些内容。";
            lastErr = "与第 " + __rep.ep + " 集重复（约 " + Math.round(__rep.score * 100) + "%）";
            txt = "";
          }
        }
        if(txt) break;
        if(ipStopFlag) break;
        tries++;
        if(tries < 3){
          ipBodyInfo("第 " + ep + " 集没有返回可用内容（" + (lastErr || "空文本") + "），重试第 " + tries + " 次…");
          await new Promise(function(res){ setTimeout(res, 800); });
        }
      }
      if(!txt && ipStopFlag) break;
      if(!txt){
        failList.push(ep);
        throw new Error("第 " + ep + " 集连续 3 次没有返回可用内容（" + (lastErr || "空文本") + "），已停止，避免出现空集；可检查 AI 服务或换个模型后重跑");
      }
      if(ipStopFlag) break;
      if(exist){
        if(overWrite) exist.content = txt;
        else if(existLen > 0) exist.content = String(exist.content || "").replace(/\s+$/, "") + "\n\n" + txt;
        else exist.content = txt;
        exist.words = stripTags(exist.content).length;
      }else{
        targetVol.chapters.push({ id: "c" + Date.now() + ep, title: "第" + ep + "集", content: txt, words: stripTags(txt).length });
      }
      filled++;
      persist();
      renderEdChapters();
    }
    ipBodyInfo((ipStopFlag ? "已停止。" : "全部完成。") + "本次生成 " + filled + " 集" + (failList.length ? "，" + failList.length + " 集失败（第 " + failList.join("、") + " 集）" : "") + (skipped ? "，" + skipped + " 集已写够跳过" : "") + "。已写入目录《" + (targetVol.title || "第一卷") + "》，点左侧章节可查看。");
    if(filled) toast("正文已生成 " + filled + " 集");
    ipStatus(filled ? ("正文生成完成：本次 " + filled + " 集" + (failList.length ? "，" + failList.length + " 集失败" : "")) : "本次没有生成新内容", !filled || !!failList.length);
  } catch(e){
    ipStatus("正文生成中断：" + e.message + "（已生成的集保留，可改集号区间后继续）", true);
  } finally {
    ipBusyEnd("ipGenBody");
  }
}
/* 弹窗事件绑定 */
document.getElementById("ipAdaptBtn").addEventListener("click", ipOpen);
/* 模板库：导入 / 打开 / 刷新 / 下拉选择 */
document.getElementById("tplImportBtn").addEventListener("click", function(){
  window.xywx.dbTplPick().then(function(r){
    if(!r || !r.ok){ toast("导入失败：" + ((r && r.error) || "")); return; }
    var added = (r.added || []).length, failed = (r.failed || []).length;
    if(!added && !failed){ toast("没有选择文件"); return; }
    toast(failed ? ("已导入 " + added + " 个，失败 " + failed + " 个") : ("已导入 " + added + " 个模板"));
    TPL_TEXT_CACHE = {};
    renderTemplates();
  });
});
document.getElementById("tplOpenBtn").addEventListener("click", function(){
  window.xywx.dbTplOpen().then(function(r){
    if(r && r.dir) toast("模板库位置：" + r.dir);
  });
});
document.getElementById("tplRefreshBtn").addEventListener("click", function(){
  TPL_TEXT_CACHE = {};
  renderTemplates().then(function(){ toast("模板库已刷新"); });
});
var aiFlowTplSelEl = document.getElementById("aiFlowTplSel");
if(aiFlowTplSelEl) aiFlowTplSelEl.addEventListener("change", function(){ aiFlowTplChanged(); });
var ipTplSelEl = document.getElementById("ipTplSel");
if(ipTplSelEl) ipTplSelEl.addEventListener("change", function(){ ipTplChanged(); });
document.getElementById("ipClose").addEventListener("click", ipClose);
document.getElementById("ipUploadBtn").addEventListener("click", function(){ document.getElementById("ipFileInput").click(); });
document.getElementById("ipClearNovel").addEventListener("click", function(){
  IP_NOVEL_TEXT = "";
  IP_FILE_NAMES = [];
  document.getElementById("ipNovelText").value = "";
  ipRenderFiles();
  ipSyncNovelInfo();
  ipStatus("已清空原著正文（作品相关里的扒取结果不受影响）");
});
document.getElementById("ipNovelText").addEventListener("input", function(){
  IP_NOVEL_TEXT = this.value;
  ipSyncNovelInfo();
});
document.getElementById("ipFileInput").addEventListener("change", async function(){
  var files = this.files;
  if(!files || !files.length){ this.value = ""; return; }
  var list = [];
  for(var i = 0; i < files.length; i++) list.push(files[i]);
  this.value = "";
  var ta = document.getElementById("ipNovelText");
  IP_NOVEL_TEXT = ta ? ta.value : IP_NOVEL_TEXT;
  var added = 0, failed = [];
  for(var j = 0; j < list.length; j++){
    ipStatus("正在读取「" + list[j].name + "」…");
    var r = await ipReadFile(list[j]);
    if(r.ok && String(r.text || "").trim()){
      var txt = String(r.text).replace(/\r\n/g, "\n").trim();
      IP_NOVEL_TEXT = (IP_NOVEL_TEXT ? IP_NOVEL_TEXT + "\n\n" : "") + txt;
      IP_FILE_NAMES.push({ name: list[j].name, chars: txt.length });
      added++;
      if(ta) ta.value = IP_NOVEL_TEXT;
    }else{
      failed.push(list[j].name + "（" + (r.error || "无内容") + "）");
    }
  }
  ipRenderFiles();
  ipSyncNovelInfo();
  if(failed.length) ipStatus("已读取 " + added + " 个文件；这些没读出来：" + failed.join("、") + "（旧版 .doc 建议另存为 .docx/.txt）", true);
  else ipStatus("已读取 " + added + " 个文件，共 " + IP_NOVEL_TEXT.length + " 字");
});
document.getElementById("ipGenDig").addEventListener("click", ipGenDig);
document.getElementById("ipGenSetting").addEventListener("click", ipGenSetting);
document.getElementById("ipGenOutline").addEventListener("click", ipGenOutline);
document.getElementById("ipGenDetail").addEventListener("click", ipGenDetail);
document.getElementById("ipGenBody").addEventListener("click", ipGenBody);
document.getElementById("ipStop").addEventListener("click", function(){
  ipStopFlag = true;
  ipStatus("正在停止…（当前这一段写完后停下，已写内容保留）");
  var bs = document.getElementById("ipBgStop");
  if(bs) bs.style.display = "none";
});
document.getElementById("ipMask").addEventListener("click", function(e){ if(e.target === this) ipClose(); });
document.getElementById("ipLinkPick").addEventListener("click", function(){ ipToggleLinkList(); });
document.getElementById("ipLinkAll").addEventListener("click", function(){
  var w = getEdWork(), st = ipLinkStore(w);
  if(!st) return;
  st.ids = ipLinkChapters(w).map(function(x){ return x.id; });
  ipToggleLinkList(true);
  ipRenderLink();
  persist();
});
document.getElementById("ipLinkNone").addEventListener("click", function(){
  var w = getEdWork(), st = ipLinkStore(w);
  if(!st) return;
  st.ids = [];
  ipRenderLink();
  persist();
});
["ipEpisodes", "ipEpChars", "ipBodyFrom", "ipBodyTo"].forEach(function(id){
  var el = document.getElementById(id);
  if(el) el.addEventListener("change", function(){ ipSavePlan(); });
});
document.getElementById("ipKeepNames").addEventListener("change", function(){ ipSavePlan(); });

/* ===== 整本书上下文：通读全书学习风格；长书自动压缩（风格样本 + 近期正文完整） ===== */
var AI_BOOK_CTX_BUDGET = 20000; /* 通读预算（字符）。全书总字数不超过该值则全文通读；超过则压缩。中文字符约 1 字符 ≈ 1.2~1.4 token，20000 字符对常见 32k 窗口安全 */

function gatherBookContext(work, currentText){
  if(!work || !Array.isArray(work.vols)) return { full: true, note: "（本书还没有正文内容）", text: "" };
  var parts = [];
  var total = 0;
  work.vols.forEach(function(v){
    if(v.isRel) return; /* 作品相关卷（设定/素材）不进入生成上下文 */
    (Array.isArray(v.chapters) ? v.chapters : []).forEach(function(c){
      var t = c.id === edChapterId && currentText ? currentText : stripTags(c.content || "").trim();
      if(!t) return;
      parts.push({ v: v.title || "", c: c.title || "", t: t });
      total += t.length;
    });
  });
  if(!parts.length) return { full: true, note: "（本书还没有正文内容）", text: "" };
  if(total <= AI_BOOK_CTX_BUDGET){
    var all = [];
    parts.forEach(function(p){ all.push("【" + p.v + " / " + p.c + "】\n" + p.t); });
    return { full: true, note: "（已通读全书 " + parts.length + " " + UZ() + "，" + total + " 字）", text: all.join("\n\n") };
  }
  /* 超预算：尾部（近期正文）完整保留 55% + 全书风格样本 45% */
  var tailBudget = Math.floor(AI_BOOK_CTX_BUDGET * 0.55);
  var sampleBudget = AI_BOOK_CTX_BUDGET - tailBudget;
  var tail = [];
  var used = 0;
  for(var i = parts.length - 1; i >= 0; i--){
    var p = parts[i];
    var need = p.t.length + 12;
    if(used + need > tailBudget) break;
    tail.unshift(p);
    used += need;
  }
  /* 兜底：单章就超预算时，至少保留最近一章并截断到预算内 */
  if(!tail.length && parts.length){
    var last = parts[parts.length - 1];
    var seg = last.t;
    if(seg.length > tailBudget - 40) seg = seg.slice(-(tailBudget - 40));
    tail.push({ v: last.v, c: last.c, t: seg });
    used = seg.length;
  }
  var early = parts.slice(0, parts.length - tail.length);
  var samples = [];
  if(early.length){
    var per = Math.max(200, Math.floor(sampleBudget / early.length));
    early.forEach(function(p){
      var seg = p.t;
      if(seg.length > per) seg = seg.slice(0, per) + "\n（本章中后文省略…）";
      samples.push("【" + p.v + " / " + p.c + "】\n" + seg);
    });
  }
  var head = "【全书风格样本（各章节节选）】\n" + samples.join("\n\n");
  var body = "【近期正文（完整）】\n" + tail.map(function(p){ return "【" + p.v + " / " + p.c + "】\n" + p.t; }).join("\n\n");
  return {
    full: false,
    note: "（全书共 " + total + " 字，超通读上限，已压缩为：风格样本 " + samples.length + " 段 + 近期正文 " + tail.length + " " + UZ() + "）",
    text: (samples.length ? head + "\n\n" : "") + body,
    tailText: body
  };
}

function buildAiPrompt(mode, custom, selText, bookCtx, chapterText, archive){
  var cap = 8000;
  var target = (selText || chapterText || "");
  if(target.length > cap) target = target.slice(-cap);
  var tgt = "【需要处理的正文】\n" + target;
  var ctx;
  if(archive){
    var parts = ["【本书情节脉络（AI 预摘要，覆盖全书）】\n" + (archive.outline || "")];
    if(archive.style) parts.push("【本书风格要点（AI 提炼）】\n" + archive.style);
    if(archive.retrieved) parts.push("【与当前情节相关的全书片段（检索前文所得）】\n" + archive.retrieved);
    if(archive.tail) parts.push("【近期正文（完整）】\n" + archive.tail);
    ctx = parts.join("\n\n");
  }else{
    ctx = "【本书已有内容（用于学习整本书风格、格式与写法）】\n" + (bookCtx ? bookCtx.text : "");
  }
  if(mode === "continue") return "请通读【本书已有内容】，学习整本书的文风、叙事节奏、视角、格式和写作习惯，顺着【需要处理的正文】的结尾继续续写接下来的内容，保持情节与人物状态连贯，直接输出续写正文：\n\n" + ctx + "\n\n" + tgt;
  if(mode === "polish") return "请通读【本书已有内容】学习整本书的风格与表达习惯，润色【需要处理的正文】，保持原意、提升文笔并贴合本书文风，直接输出润色后的完整正文：\n\n" + ctx + "\n\n" + tgt;
  if(mode === "expand") return "请通读【本书已有内容】学习整本书的风格与表达习惯，扩写【需要处理的正文】，丰富细节与描写，保持本书文风与情节逻辑，直接输出扩写后的完整正文：\n\n" + ctx + "\n\n" + tgt;
  return custom + (ctx ? "\n\n" + ctx : "");
}

async function aiGenerate(){
  var providerId = document.getElementById("aiPanelProvider").value;
  var cfg = getAiConfig(providerId);
  /* 面板若单独选了模型，则覆盖设置里的模型 */
  var pmsel = document.getElementById("aiPanelModel");
  if(pmsel && pmsel.value) cfg.model = pmsel.value;
  if(!cfg.baseUrl){ setAiStatus("请先在主页「设置 → AI 写作」里配置接口地址", true); return; }
  if(!cfg.model){ setAiStatus("模型名为空：请在「设置 → AI 写作」里选中本服务并点「测试连接」，会自动填入可用模型", true); return; }
  if(!window.xywx || !window.xywx.aiChat){ setAiStatus("当前环境不支持 AI 写作", true); return; }
  var mode = document.getElementById("aiMode").value;
  var custom = document.getElementById("aiCustomPrompt").value.trim();
  if(mode === "custom" && !custom){ setAiStatus("请先输入自定义提示", true); return; }
  var selText = getEditorSelectionText();
  var el = document.getElementById("edContent");
  var chapterText = stripTags(el ? el.innerHTML : "").trim();
  var w = getEdWork();
  var bookCtx = gatherBookContext(w, chapterText);
  /* 全书档案模式：超长书且有档案 → 注入 情节脉络 + 风格要点 + 检索片段 + 近期正文 */
  var archive = null;
  if(!bookCtx.full){
    var lp = await loadBookProfile(w);
    if(lp && lp.ok && lp.profile && lp.profile.outline){
      archive = {
        outline: lp.profile.outline,
        style: lp.profile.style,
        retrieved: await retrieveBlocks(lp.profile, w, chapterText, 6),
        tail: bookCtx.tailText || ""
      };
    }
  }
  var userContent = buildAiPrompt(mode, custom, selText, bookCtx, chapterText, archive);
  /* 风格档案：AI 已从关联素材库分类提炼的风格共性（学习产物，非素材原文） */
  userContent = await applyStyleArchive(userContent, w);
  var btn = document.getElementById("aiGenerate");
  btn.disabled = true; btn.textContent = "生成中…";
  setAiStatus("已通读全书，正在请求" + (cfg.name || "") + (cfg.model ? "（" + cfg.model + "）" : "") + bookCtx.note + "…", false);
  logAiConversation(cfg, "user", userContent);
  window.xywx.aiChat({
    kind: cfg.kind, baseUrl: cfg.baseUrl, model: cfg.model, apiKey: cfg.key,
    messages: [
      { role: "system", content: "你是中文网络文学写作助手，善于通读作者整本书已有的内容，学习其文风、叙事节奏、格式与写作习惯，然后贴合本书风格续写、扩写、润色。始终忠实于本书风格，直接输出正文内容，不解释、不加标题、不输出任何额外说明。" },
      { role: "user", content: userContent }
    ]
  }).then(function(r){
    btn.disabled = false; btn.textContent = "开始生成";
    if(r.ok){
      document.getElementById("aiResult").value = r.text || "";
      setAiStatus("生成完成，可点击「插入正文末尾」", false);
      logAiConversation(cfg, "assistant", r.text || "");
      logAiGeneration(cfg, mode, userContent, r.text || "");
    }else{
      setAiStatus("生成失败：" + (r.error || "未知错误"), true);
    }
  }).catch(function(err){
    btn.disabled = false; btn.textContent = "开始生成";
    setAiStatus("生成失败：" + err.message, true);
  });
}

document.getElementById("aiGenerate").addEventListener("click", aiGenerate);
document.getElementById("aiRegen").addEventListener("click", aiGenerate);

document.getElementById("aiInsert").addEventListener("click", function(){
  var text = document.getElementById("aiResult").value;
  if(!text || !text.trim()){ setAiStatus("没有可插入的内容", true); return; }
  var el = document.getElementById("edContent");
  var parts = String(text).trim().split("\n");
  parts.forEach(function(line){
    var d = document.createElement("div");
    if(line.trim()) d.textContent = line;
    el.appendChild(d);
  });
  document.getElementById("aiResult").value = "";
  scheduleSave();
  setAiStatus("已插入正文末尾", false);
});
/* 新建章节（卷头 + 与顶栏按钮共用）：v 为空时建到当前选中卷 */
function addChapterToVol(v){
  saveCurrent();
  var w = getEdWork();
  if(!v) v = getEdVol() || (w.vols && w.vols[0]);
  if(!v) return;
  v.chapters.push({ id: "c" + Date.now(), title: nextChapterTitle(v), content: "", words: 0 });
  edRelMode = false;
  edVolId = v.id;
  edChapterId = v.chapters[v.chapters.length - 1].id;
  edCollapsed[v.id] = false;
  persist();
  renderEdChapters();
  loadEdChapter();
  var ta = document.getElementById("edContent");
  ta.focus();
  setTimeout(function(){ if(edType !== null) ta.focus(); }, 80);
}

document.getElementById("edAddChapter").addEventListener("click", function(){
  addChapterToVol(null);
});
/* 新建卷 */
document.getElementById("edAddVol").addEventListener("click", function(){
  saveCurrent();
  var w = getEdWork();
  if(!Array.isArray(w.vols)) w.vols = [];
  var n = w.vols.filter(function(x){ return !x.isRel; }).length + 1;
  var title = "第" + numToCn(n) + "卷";
  var v = { id: "v" + Date.now(), title: title, chapters: [] };
  w.vols.push(v);
  edVolId = v.id;
  edChapterId = null;
  edCollapsed[v.id] = false;
  persist();
  renderEdChapters();
  loadEdChapter();
  toast("已新建卷「" + title + "」");
});
document.getElementById("edBack").addEventListener("click", edMinimize);
edTabBind();
document.getElementById("edFontMinus").addEventListener("click", function(){
  edFontSize = Math.max(13, edFontSize - 1);
  document.getElementById("edContent").style.fontSize = edFontSize + "px";
});
document.getElementById("edFontPlus").addEventListener("click", function(){
  edFontSize = Math.min(28, edFontSize + 1);
  document.getElementById("edContent").style.fontSize = edFontSize + "px";
});
document.getElementById("edTheme").addEventListener("click", function(e){
  e.stopPropagation();
  var panel = document.getElementById("edBgPanel");
  renderBgPanel();
  panel.classList.toggle("open");
});
document.addEventListener("click", function(e){
  var panel = document.getElementById("edBgPanel");
  if(panel && panel.classList.contains("open")){
    var inPanel = panel.contains(e.target);
    var btn = document.getElementById("edTheme");
    if(!inPanel && e.target !== btn) panel.classList.remove("open");
  }
});
document.getElementById("edBgUpload").addEventListener("click", function(){
  if(!window.xywx || !window.xywx.pickBg) return;
  window.xywx.pickBg().then(function(r){
    if(!r || r.canceled || !r.name) return;
    bgList.push(r);
    renderBgPanel();
    applyEdBg({ k: "custom:" + r.fileName, url: r.url });
    toast("已应用自定义背景");
  });
});

/* ===== 编辑器自定义字体 / 背景 ===== */
var ED_BG_PRESETS = [
  { k: "default", label: "默认", css: "" },
  { k: "cream", label: "米黄", css: "background:#F2EBDD" },
  { k: "green", label: "淡绿", css: "background:#E9F1E3" },
  { k: "gray", label: "浅灰", css: "background:#E8ECEF" },
  { k: "warm", label: "暖白", css: "background:#FBF7EF" },
  { k: "sepia", label: "羊皮纸", css: "background:linear-gradient(135deg,#F5EDD9,#EFE3C6)" },
  { k: "blue", label: "淡蓝", css: "background:#EAF1F8" },
  { k: "dark", label: "深色", css: "background:#26251F", dark: true }
];
var bgList = [];
var curBgK = "", curBgUrl = "";
var _edStyle = {};

function registerFont(name, url){
  try{
    var ff = new FontFace('"' + name + '"', "url('" + url + "')");
    return ff.load().then(function(loaded){ document.fonts.add(loaded); return true; }).catch(function(){ return false; });
  }catch(e){ return Promise.resolve(false); }
}
function addFontOption(name){
  var sel = document.getElementById("fmtFont");
  if(!sel) return;
  var opt = document.createElement("option");
  opt.value = "custom:" + name;
  opt.textContent = "自定义·" + name;
  sel.appendChild(opt);
}
function pickCustomFont(){
  if(!window.xywx || !window.xywx.pickFont){ toast("当前环境不支持上传字体"); return; }
  window.xywx.pickFont().then(function(r){
    if(!r || r.canceled || !r.name) return;
    registerFont(r.name, r.url).then(function(ok){
      if(!ok){ toast("字体加载失败，请换一个字体文件（ttf/otf）"); return; }
      addFontOption(r.name);
      var sel = document.getElementById("fmtFont");
      sel.value = "custom:" + r.name;
      edFmt(function(){ applyWholeFont("fontFamily", '"' + r.name + '"'); });
      saveEdStyle({ font: r.name });
      toast("已上传并使用字体：" + r.name);
    });
  });
}
function applyEdBg(p){
  var ev = document.getElementById("editorView");
  if(!ev) return;
  ev.classList.remove("theme-green", "theme-dark");
  var main = ev.querySelector(".ed-main");
  var status = ev.querySelector(".ed-status");
  var st = { background: "", backgroundImage: "", backgroundSize: "", backgroundRepeat: "", backgroundPosition: "" };
  if(p && p.k === "default"){
    curBgK = "default"; curBgUrl = "";
  } else if(p && p.k.indexOf("custom:") === 0){
    curBgK = p.k; curBgUrl = p.url || "";
    st.backgroundImage = "url('" + curBgUrl + "')";
    st.backgroundSize = "100% 100%";
    st.backgroundRepeat = "no-repeat";
    st.backgroundPosition = "center";
  } else if(p && p.css){
    curBgK = p.k; curBgUrl = "";
    st.background = p.css.slice(p.css.indexOf(":") + 1);
    if(p.dark){ ev.classList.add("theme-dark"); }
  }
  [main, status].forEach(function(el){
    if(!el) return;
    el.style.background = st.background;
    el.style.backgroundImage = st.backgroundImage;
    el.style.backgroundSize = st.backgroundSize;
    el.style.backgroundRepeat = st.backgroundRepeat;
    el.style.backgroundPosition = st.backgroundPosition;
  });
  renderBgPanel();
  saveEdStyle({ bg: { k: curBgK, url: curBgUrl } });
}
function renderBgPanel(){
  var grid = document.getElementById("edBgGrid");
  if(!grid) return;
  grid.innerHTML = "";
  ED_BG_PRESETS.forEach(function(p){
    var d = document.createElement("div");
    d.className = "ed-bg-card" + (curBgK === p.k ? " active" : "");
    if(p.css) d.style.cssText = p.css;
    if(p.dark) d.style.background = "#26251F";
    var lbl = document.createElement("span");
    lbl.className = "lbl";
    lbl.textContent = p.label;
    d.appendChild(lbl);
    d.onclick = function(){ applyEdBg(p); };
    grid.appendChild(d);
  });
  bgList.forEach(function(b){
    var d = document.createElement("div");
    d.className = "ed-bg-card" + (curBgK === "custom:" + b.fileName ? " active" : "");
    d.style.backgroundImage = "url('" + b.url + "')";
    d.style.backgroundSize = "cover";
    var lbl = document.createElement("span");
    lbl.className = "lbl";
    lbl.textContent = (b.name || "").slice(0, 8);
    d.appendChild(lbl);
    d.onclick = function(){ applyEdBg({ k: "custom:" + b.fileName, url: b.url }); };
    grid.appendChild(d);
  });
}
function saveEdStyle(patch){
  for(var k in patch) _edStyle[k] = patch[k];
  try{ if(window.xywx && window.xywx.edStyleSave) window.xywx.edStyleSave(_edStyle); }catch(e){}
}
function initEdStyle(){
  try{
    if(!window.xywx || !window.xywx.edStyleLoad) return;
    window.xywx.edStyleLoad().then(function(r){
      var s = (r && r.style) || {};
      _edStyle = s || {};
      if(window.xywx.listFonts){
        window.xywx.listFonts().then(function(rf){
          var fonts = (rf && rf.list) || [];
          fonts.forEach(function(f){ registerFont(f.name, f.url); addFontOption(f.name); });
          var sel = document.getElementById("fmtFont");
          if(sel && s.font){
            var sys = ["宋体", "黑体", "楷体", "仿宋", "微软雅黑", ""];
            if(sys.indexOf(s.font) >= 0){
              sel.value = s.font;
              if(s.font) applyWholeFont("fontFamily", s.font);
            } else {
              sel.value = "custom:" + s.font;
              applyWholeFont("fontFamily", '"' + s.font + '"');
            }
          }
        });
      }
      if(window.xywx.listBgs){
        window.xywx.listBgs().then(function(rb){
          bgList = (rb && rb.list) || [];
          if(s.bg && s.bg.k) applyEdBg(s.bg);
        });
      }
    });
  }catch(e){}
}
document.getElementById("edFull").addEventListener("click", function(){
  if(document.fullscreenElement){
    document.exitFullscreen();
  }else{
    document.documentElement.requestFullscreen();
  }
});

/* ===== 导出章节 / 导出书籍 ===== */
/* HTML 内容 → 纯文本（保留段落换行） */
function htmlToText(html, gap){
  var d = document.createElement("div");
  d.innerHTML = html || "";
  /* 注意：临时节点没挂到文档上时 innerText 等于 textContent，<div> 段落会被拼成一整坨，
     导出的 doc/docx/txt 就没有分段了。这里按块级标签手动补换行。 */
  var out = [];
  function brk(){
    if(!out.length) return;
    if(out[out.length - 1].slice(-1) !== "\n") out.push("\n");
  }
  (function walk(node){
    Array.prototype.slice.call(node.childNodes).forEach(function(n){
      if(n.nodeType === 3){ out.push(n.nodeValue); return; }
      if(n.nodeType !== 1) return;
      var tag = n.tagName;
      if(tag === "BR"){ out.push("\n"); return; }
      var blk = /^(DIV|P|LI|H[1-6]|BLOCKQUOTE|SECTION|ARTICLE|TR|TABLE|UL|OL)$/.test(tag);
      if(blk) brk();
      walk(n);
      if(blk) brk();
    });
  })(d);
  var t = out.join("").replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if(gap){
    t = t.split("\n").filter(function(x){ return x.trim(); }).join("\n\n");
  }
  return t;
}
function exportNotify(r, okMsg){
  if(r && r.ok){ toast(okMsg + "：\n" + r.path); }
  else if(r && r.error && r.error !== "已取消"){ toast("导出失败：" + r.error); }
}
document.getElementById("edExportChapter").addEventListener("click", async function(){
  var w = getEdWork(), c = getEdChapter(), v = getEdVol();
  if(!w || !c){ toast("当前没有可导出的" + UZD()); return; }
  var text = "《" + w.title + "》\n" + (c.title || "未命名" + UZD()) + "\n\n" + htmlToText(document.getElementById("edContent").innerHTML, !!(works.settings && works.settings.paraGap));
  var r = await window.xywx.exportText("《" + w.title + "》-" + (c.title || "未命名" + UZD()), text);
  exportNotify(r, UZD() + "已导出");
});
document.getElementById("edExportBook").addEventListener("click", async function(){
  var w = getEdWork();
  if(!w || !Array.isArray(w.vols)){ toast("当前没有可导出的书籍"); return; }
  var lines = ["《" + w.title + "》"];
  if(w.desc) lines.push("简介：" + htmlToText(w.desc, !!(works.settings && works.settings.paraGap)));
  lines.push("");
  var any = false;
  /* 只有多卷书才插卷名；单卷书（默认「第一卷」）不出现卷名 */
  var __multiVol = w.vols.filter(function(v){ return Array.isArray(v.chapters) && v.chapters.length; }).length > 1;
  w.vols.forEach(function(v){
    var chs = Array.isArray(v.chapters) ? v.chapters : [];
    if(!chs.length) return;
    any = true;
    if(__multiVol) lines.push(v.title || "卷");
    chs.forEach(function(c){
      lines.push((c.title || "未命名" + UZD()) + "\n" + htmlToText(c.content || "", !!(works.settings && works.settings.paraGap)));
      lines.push("");
    });
  });
  if(!any){ toast("这本书还没有" + UZD() + "内容"); return; }
  var text = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  var r = await window.xywx.exportText("《" + w.title + "》全文", text);
  exportNotify(r, "书籍已导出");
});

document.getElementById("edBatchBtn").addEventListener("click", function(){
  var on = document.body.classList.toggle("ed-batch-on");
  this.classList.toggle("on", on);
  if(on){ openBatchExp(); } else { edSel = {}; renderEdChapters(); }
});
document.getElementById("edBatchAll").addEventListener("click", edBatchSelectAll);
document.getElementById("edBatchExport").addEventListener("click", openBatchExp);
document.getElementById("batchExpClose").addEventListener("click", closeBatchExp);
document.getElementById("batchExpMask").addEventListener("click", function(e){ if(e.target === this) closeBatchExp(); });
document.getElementById("batchExpTree").addEventListener("click", function(e){
  var to = e.target.closest(".be-to");
  if(to){ batchExpRangeTo(parseInt(to.getAttribute("data-to"), 10)); return; }
  var row = e.target.closest(".be-row");
  if(!row) return;
  var idx = parseInt(row.getAttribute("data-idx"), 10);
  if(isNaN(idx) || idx < 0){ batchExpAll(); return; }
  var r = beRows[idx];
  if(!r) return;
  if(r.kind === "vol") batchExpToggleVol(r.vol); else batchExpToggleCh(r.ch);
});
document.getElementById("batchExpDo").addEventListener("click", function(){
  var picks = batchExpPicks();
  edBatchDoExport(picks, function(){ edSel = {}; closeBatchExp(); renderEdChapters(); });
});
document.getElementById("edBatchDel").addEventListener("click", edBatchDel);
document.getElementById("edBatchClear").addEventListener("click", edBatchClear);

/* ===== 编辑器内右键菜单（卷 / 章节改名） ===== */
var edCtxTarget = null;

function openEdCtxMenu(e, kind, vol, ch){
  saveCurrent();   /* 右键前先保存当前编辑内容，避免改名/删除后正文回退 */
  edCtxTarget = { kind: kind, vol: vol, ch: ch };
  var isVol = kind === "vol";
  document.getElementById("edCtxRename").textContent = isVol ? "修改卷名" : ("修改" + UZD() + "名");
  document.getElementById("edCtxDel").textContent = isVol ? "删除卷" : ("删除本" + UZ());
  /* 卷与章节都显示删除项 */
  document.getElementById("edCtxDel").classList.remove("hidden");
  document.getElementById("edCtxSep").classList.remove("hidden");
  var m = document.getElementById("edCtxMenu");
  m.classList.add("open");
  var x = Math.min(e.clientX, window.innerWidth - m.offsetWidth - 8);
  var y = Math.min(e.clientY, window.innerHeight - m.offsetHeight - 8);
  m.style.left = Math.max(4, x) + "px";
  m.style.top = Math.max(4, y) + "px";
}

function closeEdCtxMenu(){ document.getElementById("edCtxMenu").classList.remove("open"); }

document.getElementById("edCtxRename").addEventListener("click", function(){
  closeEdCtxMenu();
  var t = edCtxTarget;
  if(!t) return;
  if(t.kind === "vol"){
    var v = t.vol;
    if(!v) return;
    openNameModal("修改卷名", v.title || "第一卷", function(val){
      v.title = val;
      persist();
      renderEdChapters();
      toast("卷名已更新");
    });
  }else{
    var c = t.ch;
    if(!c) return;
    openNameModal("修改" + UZD() + "名", c.title || "", function(val){
      c.title = val;
      persist();
      renderEdChapters();
      loadEdChapter();
      updateEdStatus();
      toast(UZD() + "名已更新");
    });
  }
});

document.getElementById("edCtxDel").addEventListener("click", function(){
  closeEdCtxMenu();
  var t = edCtxTarget;
  if(!t) return;
  if(t.kind === "vol"){
    var v = t.vol;
    if(!v) return;
    var w = getEdWork();
    var vi = w.vols.indexOf(v);
    if(vi < 0) return;
    var cnt = v.chapters.length;
    var title = v.title || "第一卷";
    if(!window.confirm("将删除卷「" + title + "」" + (cnt ? "及其 " + cnt + " " + UZ() : "") + "？整卷会放进本书回收站，可随时恢复。")) return;
    if(!w.trash) w.trash = { vols: [], chapters: [] };
    if(!Array.isArray(w.trash.vols)) w.trash.vols = [];
    /* 整卷进回收站，卷里的章节跟着卷一起，恢复时一次性回来 */
    w.trash.vols.push({ vol: v, deletedAt: new Date().toLocaleString("zh-CN"), deletedTs: Date.now() });
    w.vols.splice(vi, 1);
    if(edVolId === v.id || edChapterId === null){
      edVolId = w.vols[0] ? w.vols[0].id : null;
      edChapterId = edVolId && w.vols[0].chapters[0] ? w.vols[0].chapters[0].id : null;
    }
    persist();
    renderEdChapters();
    loadEdChapter();
    updateEdStatus();
    toast("整卷已移入本书回收站");
    return;
  }
  var vv = t.vol, c = t.ch;
  if(!vv || !c) return;
  var name = c.title || ("本" + UZ());
  if(!window.confirm("将" + UZD() + "「" + name + "」移入回收站？可随时恢复。")) return;
  var ci = vv.chapters.indexOf(c);
  if(ci < 0) return;
  var w = getEdWork();
  if(!w.trash) w.trash = { vols: [], chapters: [] };
  if(!Array.isArray(w.trash.chapters)) w.trash.chapters = [];
  w.trash.chapters.push({
    volId: vv.id, volTitle: vv.title || "第一卷", chapter: c,
    deletedAt: new Date().toLocaleString("zh-CN"), deletedTs: Date.now()
  });
  vv.chapters.splice(ci, 1);
  if(edChapterId === c.id) edChapterId = vv.chapters[0] ? vv.chapters[0].id : null;
  persist();
  renderEdChapters();
  loadEdChapter();
  updateEdStatus();
  toast(UZD() + "已移入回收站");
});

/* ===== 作品右键菜单 ===== */
var ctxType = null, ctxIndex = -1;

function openCtxMenu(e, type, idx){
  ctxType = type;
  ctxIndex = idx;
  var m = document.getElementById("ctxMenu");
  m.classList.add("open");
  document.getElementById("ctxLibCat").style.display = "";
  var x = Math.min(e.clientX, window.innerWidth - m.offsetWidth - 8);
  var y = Math.min(e.clientY, window.innerHeight - m.offsetHeight - 8);
  m.style.left = Math.max(4, x) + "px";
  m.style.top = Math.max(4, y) + "px";
}

function closeCtxMenu(){ document.getElementById("ctxMenu").classList.remove("open"); }

document.addEventListener("click", function(e){
  if(!e.target.closest(".ctx-menu")){
    closeCtxMenu();
    closeEdCtxMenu();
  }
});
window.addEventListener("blur", function(){
  closeCtxMenu();
  closeEdCtxMenu();
});
/* ===== 快捷键系统（WPS 默认，支持在设置中自定义） ===== */
var ED_SHORTCUTS = [
  { id: "save",  name: "保存" + UZD(),   def: "Ctrl+S",       fn: function(){ saveCurrentChapter(); toast("已保存"); } },
  { id: "bold",  name: "加粗",       def: "Ctrl+B",       fn: function(){ edFmt(function(){ document.execCommand("styleWithCSS", false, true); document.execCommand("bold"); }); } },
  { id: "italic",name: "斜体",       def: "Ctrl+I",       fn: function(){ edFmt(function(){ document.execCommand("styleWithCSS", false, true); document.execCommand("italic"); }); } },
  { id: "underline", name: "下划线", def: "Ctrl+U",       fn: function(){ edFmt(function(){ document.execCommand("styleWithCSS", false, true); document.execCommand("underline"); }); } },
  { id: "undo",  name: "撤销",       def: "Ctrl+Z",       fn: function(){ edFmt(function(){ document.execCommand("undo"); }); } },
  { id: "redo",  name: "重做",       def: "Ctrl+Y",       fn: function(){ edFmt(function(){ document.execCommand("redo"); }); } },
  { id: "alignL",name: "左对齐",     def: "Ctrl+L",       fn: function(){ edFmt(function(){ document.execCommand("styleWithCSS", false, true); document.execCommand("justifyLeft"); }); } },
  { id: "alignC",name: "居中",       def: "Ctrl+E",       fn: function(){ edFmt(function(){ document.execCommand("styleWithCSS", false, true); document.execCommand("justifyCenter"); }); } },
  { id: "alignR",name: "右对齐",     def: "Ctrl+R",       fn: function(){ edFmt(function(){ document.execCommand("styleWithCSS", false, true); document.execCommand("justifyRight"); }); } },
  { id: "alignJ",name: "两端对齐",   def: "Ctrl+J",       fn: function(){ edFmt(function(){ document.execCommand("styleWithCSS", false, true); document.execCommand("justifyFull"); }); } },
  { id: "font",  name: "字体下拉",   def: "Ctrl+Shift+F", fn: function(){ var s = document.getElementById("fmtFont"); if(s){ s.focus(); } } },
  { id: "size",  name: "字号下拉",   def: "Ctrl+Shift+P", fn: function(){ var s = document.getElementById("fmtSize"); if(s){ s.focus(); } } }
];
var _edShortcutMap = null;
var _scRecordingId = null;

function edComboStr(e){
  if(e.key === "Control" || e.key === "Alt" || e.key === "Shift" || e.key === "Meta") return "";
  var parts = [];
  if(e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if(e.altKey) parts.push("Alt");
  if(e.shiftKey) parts.push("Shift");
  var k = e.key;
  var map = { " ": "Space", "ArrowUp": "↑", "ArrowDown": "↓", "ArrowLeft": "←", "ArrowRight": "→",
    "Enter": "Enter", "Tab": "Tab", "Delete": "Delete", "Backspace": "Backspace", "Home": "Home", "End": "End",
    "PageUp": "PageUp", "PageDown": "PageDown", "Escape": "Esc",
    "F1":"F1","F2":"F2","F3":"F3","F4":"F4","F5":"F5","F6":"F6","F7":"F7","F8":"F8","F9":"F9","F10":"F10","F11":"F11","F12":"F12" };
  if(k.length === 1){ k = k.toUpperCase(); } else { k = map[k] || k; }
  if(parts.length === 0) return k;
  return parts.join("+") + "+" + k;
}
function buildShortcutMap(){
  _edShortcutMap = {};
  var cust = (works && works.settings && works.settings.shortcuts) || {};
  ED_SHORTCUTS.forEach(function(s){ _edShortcutMap[s.id] = cust[s.id] || s.def; });
}
function ensureShortcutMap(){ if(!_edShortcutMap) buildShortcutMap(); }

function renderShortcutList(){
  var cust = (works && works.settings && works.settings.shortcuts) || {};
  var html = '<div class="sc-group-label">写作与排版（点击条目后按新组合键修改）</div>';
  ED_SHORTCUTS.forEach(function(s){
    var keys = cust[s.id] || s.def;
    var rec = _scRecordingId === s.id;
    html += '<div class="sc-row' + (rec ? ' recording' : '') + '" data-sc="' + s.id + '">' +
            '<span class="sc-name">' + s.name + '</span>' +
            '<span class="sc-keys' + (rec ? ' recording' : '') + '">' + (rec ? '请按新快捷键…' : keys) + '</span></div>';
  });
  html += '<div class="sc-group-label">系统内置（浏览器自带，不可修改）</div>';
  [["剪切","Ctrl+X"],["复制","Ctrl+C"],["粘贴","Ctrl+V"],["全选","Ctrl+A"],["到文首","Ctrl+Home"],["到文末","Ctrl+End"],["上移段落","Ctrl+↑"],["下移段落","Ctrl+↓"]].forEach(function(x){
    html += '<div class="sc-row" style="cursor:default;opacity:.75"><span class="sc-name">' + x[0] + '</span><span class="sc-keys" style="color:var(--ink-2)">' + x[1] + '</span></div>';
  });
  document.getElementById("shortcutList").innerHTML = html;
}

document.getElementById("shortcutBtn").addEventListener("click", function(){
  _scRecordingId = null;
  renderShortcutList();
  document.getElementById("shortcutMask").classList.add("show");
});
document.getElementById("shortcutList").addEventListener("click", function(e){
  var row = e.target.closest(".sc-row");
  if(!row || !row.getAttribute("data-sc")) return;
  var id = row.getAttribute("data-sc");
  if(_scRecordingId === id){ _scRecordingId = null; } else { _scRecordingId = id; }
  renderShortcutList();
});
document.getElementById("shortcutReset").addEventListener("click", function(){
  if(works && works.settings && works.settings.shortcuts) delete works.settings.shortcuts;
  buildShortcutMap();
  persist();
  renderShortcutList();
  toast("已恢复默认快捷键");
});
document.getElementById("shortcutClose").addEventListener("click", function(){
  _scRecordingId = null;
  document.getElementById("shortcutMask").classList.remove("show");
});
document.getElementById("shortcutMask").addEventListener("click", function(e){
  if(e.target === this){ _scRecordingId = null; this.classList.remove("show"); }
});

document.addEventListener("keydown", function(e){
  if(_scRecordingId){
    e.preventDefault();
    e.stopPropagation();
    if(e.key === "Escape"){ _scRecordingId = null; renderShortcutList(); return; }
    var c = edComboStr(e);
    if(!c || c.length < 3 || (c.indexOf("Ctrl+") !== 0 && c.indexOf("Alt+") !== 0)) return;
    var cust = (works && works.settings && works.settings.shortcuts) || {};
    for(var i = 0; i < ED_SHORTCUTS.length; i++){
      var s = ED_SHORTCUTS[i];
      if(s.id === _scRecordingId) continue;
      if((cust[s.id] || s.def) === c){
        toast("快捷键 " + c + " 已被「" + s.name + "」使用，请换一个");
        _scRecordingId = null;
        renderShortcutList();
        return;
      }
    }
    if(!works.settings) works.settings = {};
    if(!works.settings.shortcuts) works.settings.shortcuts = {};
    works.settings.shortcuts[_scRecordingId] = c;
    buildShortcutMap();
    persist();
    toast("已设置：" + c);
    _scRecordingId = null;
    renderShortcutList();
    return;
  }
  if(e.key === "Escape"){
    closeCtxMenu();
    closeEdCtxMenu();
    return;
  }
  ensureShortcutMap();
  var combo = edComboStr(e);
  if(!combo) return;
  for(var j = 0; j < ED_SHORTCUTS.length; j++){
    var hit = ED_SHORTCUTS[j];
    if(_edShortcutMap[hit.id] === combo){
      var tag = e.target ? e.target.tagName : "";
      if(hit.id !== "save" && (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT")) return;
      e.preventDefault();
      hit.fn();
      return;
    }
  }
});

document.getElementById("ctxCover").addEventListener("click", function(){
  closeCtxMenu();
  setWorkCover();
});
document.getElementById("ctxRename").addEventListener("click", function(){
  closeCtxMenu();
  openEditModal("title");
});
document.getElementById("ctxDesc").addEventListener("click", function(){
  closeCtxMenu();
  openEditModal("desc");
});
document.getElementById("ctxDelete").addEventListener("click", function(){
  closeCtxMenu();
  deleteWork();
});

/* 素材库分类选择（右键重新选择数据库） */
var libCatPickSel = "";
function openLibCatPicker(){
  var w = works[ctxType][ctxIndex];
  var lib = ctxType === "drama" ? "drama" : (ctxType === "short" ? "short" : "novel");
  libCatPickSel = normalizeLibCat(lib, w.libCat || "");
  document.getElementById("libCatPickRow").innerHTML = buildLibCatOptsHtml(lib);
  document.querySelectorAll("#libCatPickRow .type-opt").forEach(function(b){
    b.classList.toggle("selected", b.getAttribute("data-libcat") === libCatPickSel);
  });
  var none = document.getElementById("libCatPickNone");
  none.classList.toggle("sel", !libCatPickSel);
  document.getElementById("libCatMask").classList.add("show");
}
document.getElementById("ctxLibCat").addEventListener("click", function(){
  closeCtxMenu();
  openLibCatPicker();
});
document.getElementById("libCatPickRow").addEventListener("click", function(e){
  var b = e.target.closest(".type-opt");
  if(!b) return;
  libCatPickSel = b.getAttribute("data-libcat");
  document.querySelectorAll("#libCatPickRow .type-opt").forEach(function(x){
    x.classList.toggle("selected", x === b);
  });
  document.getElementById("libCatPickNone").classList.remove("sel");
});
document.getElementById("libCatPickNone").addEventListener("click", function(){
  libCatPickSel = "";
  document.querySelectorAll("#libCatPickRow .type-opt").forEach(function(x){ x.classList.remove("selected"); });
  this.classList.add("sel");
});
document.getElementById("libCatCancel").addEventListener("click", function(){
  document.getElementById("libCatMask").classList.remove("show");
});
document.getElementById("libCatSave").addEventListener("click", function(){
  var w = works[ctxType][ctxIndex];
  if(!w) return;
  w.libCat = libCatPickSel || "";
  if(!w.libCat) delete w.libCat;
  persist();
  document.getElementById("libCatMask").classList.remove("show");
  renderGrid(ctxType);
  toast(w.libCat ? (ctxType === "short" ? "已关联短篇小说素材库（整个库）" : "已关联素材库分类：「" + String(w.libCat).replace(/\//g, " · ") + "」") : "已取消素材库关联");
});

function setWorkCover(){
  if(window.xywx && window.xywx.pickCover){
    window.xywx.pickCover().then(function(r){
      if(!r || r.canceled) return;
      works[ctxType][ctxIndex].cover = r.url;
      persist();
      renderGrid(ctxType);
      toast("封面已更新");
    }).catch(function(){ toast("封面设置失败"); });
  }else{
    document.getElementById("coverInput").click();
  }
}

document.getElementById("coverInput").addEventListener("change", function(){
  var f = this.files && this.files[0];
  if(!f) return;
  var rd = new FileReader();
  rd.onload = function(){
    works[ctxType][ctxIndex].cover = rd.result;
    persist();
    renderGrid(ctxType);
    toast("封面已更新");
  };
  rd.readAsDataURL(f);
  this.value = "";
});

/* ===== 编辑弹窗（书名 / 简介 / 卷名 / 章节名） ===== */
var editMode = "title";
var nameOnOk = null;

function openEditModal(mode){
  editMode = mode;
  var w = works[ctxType][ctxIndex];
  if(!w) return;
  document.getElementById("editTitle").textContent = mode === "title" ? "修改书名" : "编辑简介";
  var input = document.getElementById("editInput");
  var ta = document.getElementById("editTextarea");
  if(mode === "title"){
    input.style.display = "";
    ta.style.display = "none";
    input.value = w.title;
  }else{
    input.style.display = "none";
    ta.style.display = "";
    ta.value = w.desc || "";
  }
  document.getElementById("editError").style.display = "none";
  document.getElementById("aiPanel").classList.remove("show");
  document.getElementById("editMask").classList.add("show");
  /* 先让弹窗显示出来再聚焦，否则部分环境下面板还不可见时聚焦会失败 */
  if(mode === "title"){
    hardFocus(input, true);
    setTimeout(function(){ if(document.activeElement !== input) hardFocus(input, false); }, 100);
  }else{
    hardFocus(ta, false);
    setTimeout(function(){ if(document.activeElement !== ta) hardFocus(ta, false); }, 100);
  }
}

/* 通用改名弹窗：卷名 / 章节名 */
function openNameModal(h2, initial, onOk){
  editMode = "name";
  nameOnOk = onOk;
  document.getElementById("editTitle").textContent = h2;
  var input = document.getElementById("editInput");
  var ta = document.getElementById("editTextarea");
  input.style.display = "";
  ta.style.display = "none";
  input.value = initial;
  document.getElementById("editError").textContent = "请输入名称";
  document.getElementById("editError").style.display = "none";
  document.getElementById("aiPanel").classList.remove("show");
  document.getElementById("editMask").classList.add("show");
  /* 先显示再聚焦，再补一次兜底 */
  hardFocus(input, true);
  setTimeout(function(){ if(document.activeElement !== input) hardFocus(input, false); }, 100);
}

function closeEditModal(){
  document.getElementById("editMask").classList.remove("show");
  /* 归还焦点：编辑器打开时回到正文输入框，避免弹窗关闭后出现"打不了字" */
  setTimeout(function(){
    var ev = document.getElementById("editorView");
    if(ev && ev.classList.contains("open")){
      var ta = document.getElementById("edContent");
      if(ta && !document.getElementById("edChTitle").readOnly) ta.focus();
    }
  }, 60);
}

document.getElementById("editCancel").addEventListener("click", closeEditModal);
document.getElementById("editMask").addEventListener("click", function(e){
  if(e.target === this) closeEditModal();
});
document.getElementById("editConfirm").addEventListener("click", function(){
  var input = document.getElementById("editInput");
  var ta = document.getElementById("editTextarea");
  if(editMode === "name" && nameOnOk){
    var nv = input.value.trim();
    if(!nv){
      document.getElementById("editError").style.display = "block";
      return;
    }
    nameOnOk(nv);
    nameOnOk = null;
    closeEditModal();
    return;
  }
  var w = works[ctxType][ctxIndex];
  if(!w) return;
  if(editMode === "title"){
    var v = input.value.trim();
    if(!v){
      document.getElementById("editError").style.display = "block";
      return;
    }
    w.title = v;
    toast("书名已更新");
  }else{
    w.desc = ta.value.trim();
    toast("简介已更新");
  }
  persist();
  closeEditModal();
  renderGrid(ctxType);
  renderStats();
});
/* 改名框点一下就定位光标（不依赖弹窗打开那一刻的聚焦是否成功） */
document.getElementById("editInput").addEventListener("mousedown", function(){
  setTimeout(function(){ hardFocus(document.getElementById("editInput"), false); }, 0);
});
document.getElementById("editInput").addEventListener("keydown", function(e){
  /* 中文输入法组合期间按 Enter 上屏（isComposing=true）不应提交，
     否则候选词还没上屏弹窗就关闭，导致"章节名改不了" */
  if(e.key === "Enter" && !e.isComposing) document.getElementById("editConfirm").click();
});

/* ===== 回收站 ===== */
var TRASH_KEEP_MS = 30 * 24 * 60 * 60 * 1000;   /* 30 天自动清除 */
var preTrashView = null;

/* 自动清除超过 30 天的回收站条目（无 deletedTs 的旧数据保留，不误删） */
function cleanTrash(){
  var expired = Date.now() - TRASH_KEEP_MS;
  var n = 0;
  ["novel", "short", "drama"].forEach(function(t){
    (works[t] || []).forEach(function(x){ n += cleanBookTrash(x); });
  });
  if(!works.trash){
    if(n > 0) toast("已自动清理 " + n + " 条超过 30 天的回收站内容");
    return n;
  }
  if(Array.isArray(works.trash.books)){
    var bb = works.trash.books.filter(function(e){ return e.deletedTs !== undefined && e.deletedTs <= expired; });
    n += bb.length;
    if(bb.length) works.trash.books = works.trash.books.filter(function(e){ return e.deletedTs === undefined || e.deletedTs > expired; });
  }
  if(Array.isArray(works.trash.chapters)){
    var cc = works.trash.chapters.filter(function(e){ return e.deletedTs !== undefined && e.deletedTs <= expired; });
    n += cc.length;
    if(cc.length) works.trash.chapters = works.trash.chapters.filter(function(e){ return e.deletedTs === undefined || e.deletedTs > expired; });
  }
  if(n > 0){
    persist();
    toast("已自动清理 " + n + " 条超过 30 天的回收站内容");
  }
  return n;
}

function showTrash(){
  if(edType !== null){ edMinimize(); }
  preTrashView = current;
  cleanTrash();
  var bbBar = document.getElementById("batchBar");
  if(bbBar) bbBar.classList.remove("show");
  document.querySelectorAll(".view").forEach(function(s){
    s.classList.toggle("active", s.id === "trashView");
  });
  renderTrash();
}

function closeTrash(){
  switchView(preTrashView || "novel");
}

function renderTrash(){
  var books = works.trash.books || [], chs = works.trash.chapters || [];
  var bcnt = document.getElementById("trashBookCount"); if(bcnt) bcnt.textContent = books.length;
  var ccnt = document.getElementById("trashChCount"); if(ccnt) ccnt.textContent = chs.length;
  var chSec = document.getElementById("trashChSection");
  if(chSec) chSec.style.display = chs.length ? "" : "none";
  var bl = document.getElementById("trashBooks");
  bl.innerHTML = "";
  if(!books.length){
    bl.innerHTML = '<div class="trash-empty">回收站没有书籍</div>';
  }
  books.forEach(function(e, i){
    var row = document.createElement("div");
    row.className = "trash-item";
    var typeName = TYPE_NAME[e.type] || e.type;
    row.innerHTML =
      '<span class="t-name">《' + esc(e.work.title || "未命名") + '》</span>' +
      '<span class="t-meta">' + typeName + ' · ' + esc(e.deletedAt || "") + '</span>' +
      '<span class="t-actions">' +
        '<button class="t-btn restore">恢复</button>' +
        '<button class="t-btn purge">彻底删除</button>' +
      '</span>';
    row.querySelector(".t-btn.restore").addEventListener("click", function(){ restoreBook(i); });
    row.querySelector(".t-btn.purge").addEventListener("click", function(){ purgeBook(i); });
    bl.appendChild(row);
  });
  var cl = document.getElementById("trashChapters");
  cl.innerHTML = "";
  if(!chs.length){
    cl.innerHTML = '<div class="trash-empty">回收站没有' + UZD() + '</div>';
  }
  chs.forEach(function(e, i){
    var row = document.createElement("div");
    row.className = "trash-item";
    row.innerHTML =
      '<span class="t-name">「' + esc(e.chapter.title || "未命名") + '」</span>' +
      '<span class="t-meta">《' + esc(e.bookTitle || "") + '》 · ' + esc(e.volTitle || "") + ' · ' + esc(e.deletedAt || "") + '</span>' +
      '<span class="t-actions">' +
        '<button class="t-btn restore">恢复</button>' +
        '<button class="t-btn purge">彻底删除</button>' +
      '</span>';
    row.querySelector(".t-btn.restore").addEventListener("click", function(){ restoreChapter(i); });
    row.querySelector(".t-btn.purge").addEventListener("click", function(){ purgeChapter(i); });
    cl.appendChild(row);
  });
}

function restoreBook(ei){
  var e = works.trash.books[ei];
  if(!e) return;
  if(!Array.isArray(works[e.type])) works[e.type] = [];
  works[e.type].push(e.work);
  works.trash.books.splice(ei, 1);
  persist();
  renderTrash();
  renderGrid(current);
  renderStats();
  toast("已恢复《" + (e.work.title || "") + "》");
}

function purgeBook(ei){
  var e = works.trash.books[ei];
  if(!e) return;
  if(!window.confirm("彻底删除《" + (e.work.title || "") + "》？删除后无法恢复。")) return;
  works.trash.books.splice(ei, 1);
  persist();
  renderTrash();
  toast("已彻底删除");
}

function restoreChapter(ei){
  var e = works.trash.chapters[ei];
  if(!e) return;
  var w = works[e.bookType].filter(function(x){ return x.id === e.bookId; })[0];
  if(!w){ toast("所属书籍已不存在，无法恢复"); return; }
  var v = w.vols.filter(function(x){ return x.id === e.volId; })[0];
  if(!v){
    /* 原卷已被删除：自动重建同名卷，保证章节可完整恢复 */
    v = { id: e.volId, title: e.volTitle || "第一卷", chapters: [] };
    w.vols.push(v);
  }
  v.chapters.push(e.chapter);
  works.trash.chapters.splice(ei, 1);
  persist();
  renderTrash();
  toast(UZD() + "已恢复");
}

function purgeChapter(ei){
  var e = works.trash.chapters[ei];
  if(!e) return;
  if(!window.confirm("彻底删除" + UZD() + "「" + (e.chapter.title || "") + "」？删除后无法恢复。")) return;
  works.trash.chapters.splice(ei, 1);
  persist();
  renderTrash();
  toast("已彻底删除");
}

/* ===== 本书回收站（卷 / 章节，按书单独存放） ===== */
var edTrashTab = "vol";

function bookTrash(w){
  if(!w) return { vols: [], chapters: [] };
  if(!w.trash) w.trash = { vols: [], chapters: [] };
  if(!Array.isArray(w.trash.vols)) w.trash.vols = [];
  if(!Array.isArray(w.trash.chapters)) w.trash.chapters = [];
  return w.trash;
}

/* 旧版把章节回收站挂在书库全局，这里一次性搬进各自的书籍 */
function migrateTrashIntoBooks(ws){
  if(!ws || !ws.trash || !Array.isArray(ws.trash.chapters) || !ws.trash.chapters.length) return;
  var legacy = ws.trash.chapters.slice();
  var keep = [];
  legacy.forEach(function(e){
    var bk = null;
    ["novel", "short", "drama"].forEach(function(t){
      (ws[t] || []).forEach(function(x){ if(!bk && x && x.id === e.bookId) bk = x; });
    });
    if(bk){
      if(!bk.trash) bk.trash = { vols: [], chapters: [] };
      if(!Array.isArray(bk.trash.chapters)) bk.trash.chapters = [];
      bk.trash.chapters.push(e);
    }else{
      keep.push(e);
    }
  });
  ws.trash.chapters = keep;
}

function cleanBookTrash(w){
  if(!w || !w.trash) return 0;
  var expired = Date.now() - TRASH_KEEP_MS;
  var n = 0;
  ["vols", "chapters"].forEach(function(k){
    if(!Array.isArray(w.trash[k])) { w.trash[k] = []; return; }
    var keep = [];
    w.trash[k].forEach(function(e){
      if(e.deletedTs !== undefined && e.deletedTs <= expired) n++;
      else keep.push(e);
    });
    if(keep.length !== w.trash[k].length) w.trash[k] = keep;
  });
  if(n) persist();
  return n;
}

function syncEdTrashBtn(){
  var btn = document.getElementById("edTrashBtn");
  if(!btn) return;
  var w = null;
  try{ w = getEdWork(); }catch(e){}
  var t = w ? bookTrash(w) : null;
  var n = t ? (t.vols.length + t.chapters.length) : 0;
  var lab = document.getElementById("edTrashBtnText");
  if(lab) lab.textContent = n ? ("回收站 · " + n + " 项") : "回收站";
  btn.classList.toggle("has", n > 0);
  var panel = document.getElementById("edTrashPanel");
  if(panel && panel.style.display && panel.style.display !== "none") renderEdTrash();
}

function openEdTrash(tab){
  var w = getEdWork();
  if(!w) return;
  saveCurrent();
  bookTrash(w);
  cleanBookTrash(w);
  edTrashTab = tab || edTrashTab || "vol";
  /* 默认落在有东西的那一页 */
  if(!(edTrashTab === "vol" ? bookTrash(w).vols.length : bookTrash(w).chapters.length)){
    if(edTrashTab === "vol" && bookTrash(w).chapters.length) edTrashTab = "ch";
    else if(edTrashTab === "ch" && bookTrash(w).vols.length) edTrashTab = "vol";
  }
  var panel = document.getElementById("edTrashPanel");
  var aside = document.querySelector(".ed-chapters");
  var tt = document.getElementById("edTrashTitle");
  if(tt) tt.textContent = "《" + (w.title || "") + "》回收站";
  if(panel) panel.style.display = "flex";
  if(aside) aside.classList.add("trash-open");
  renderEdTrash();
}

function closeEdTrash(){
  var panel = document.getElementById("edTrashPanel");
  if(panel) panel.style.display = "none";
  var aside = document.querySelector(".ed-chapters");
  if(aside) aside.classList.remove("trash-open");
}

function renderEdTrash(){
  var w = getEdWork();
  var box = document.getElementById("edTrashList");
  if(!w || !box) return;
  var t = bookTrash(w);
  var vc = document.getElementById("edTrashVolCount");
  var cc = document.getElementById("edTrashChCount");
  if(vc) vc.textContent = t.vols.length;
  if(cc) cc.textContent = t.chapters.length;
  document.querySelectorAll("#edTrashPanel .ed-trash-tab").forEach(function(b){
    b.classList.toggle("active", b.getAttribute("data-tab") === edTrashTab);
  });
  box.innerHTML = "";
  var list = edTrashTab === "vol" ? t.vols : t.chapters;
  if(!list.length){
    box.innerHTML = '<div class="ed-trash-empty">' + (edTrashTab === "vol" ? "本书没有删除过的卷" : "本书没有删除过的" + UZD()) + '</div>';
    return;
  }
  list.forEach(function(e, i){
    var row = document.createElement("div");
    row.className = "ed-trash-item";
    var name, meta, fnR, fnP;
    if(edTrashTab === "vol"){
      var v = e.vol || {};
      var cnt = (v.chapters || []).length, wd = 0;
      (v.chapters || []).forEach(function(c){ wd += (c.words || 0); });
      name = "卷 · " + (v.title || "第一卷");
      meta = cnt + " " + UZ() + " · " + wd.toLocaleString() + " 字 · " + (e.deletedAt || "");
      fnR = function(){ restoreEdVol(i); };
      fnP = function(){ purgeEdVol(i); };
    }else{
      var c2 = e.chapter || {};
      name = "「" + (c2.title || "未命名") + "」";
      meta = "原卷：" + (e.volTitle || "第一卷") + " · " + (c2.words || 0) + " 字 · " + (e.deletedAt || "");
      fnR = function(){ restoreEdChapter(i); };
      fnP = function(){ purgeEdChapter(i); };
    }
    row.innerHTML = '<div class="et-name">' + esc(name) + '</div><div class="et-meta">' + esc(meta) + '</div>' +
      '<div class="et-acts"><button class="et-btn restore">恢复</button><button class="et-btn purge">彻底删除</button></div>';
    row.querySelector(".et-btn.restore").addEventListener("click", fnR);
    row.querySelector(".et-btn.purge").addEventListener("click", fnP);
    box.appendChild(row);
  });
}

function restoreEdVol(i){
  var w = getEdWork();
  if(!w) return;
  var t = bookTrash(w);
  var e = t.vols[i];
  if(!e || !e.vol) return;
  var v = e.vol;
  if(!Array.isArray(v.chapters)) v.chapters = [];
  var dup = (w.vols || []).some(function(x){ return x.id === v.id; });
  if(dup) v.id = "v" + Date.now() + Math.floor(Math.random() * 1000);
  w.vols.push(v);
  t.vols.splice(i, 1);
  if(!edVolId) edVolId = v.id;
  persist();
  renderEdChapters();
  renderEdTrash();
  toast("卷「" + (v.title || "第一卷") + "」已恢复");
}

function purgeEdVol(i){
  var w = getEdWork();
  if(!w) return;
  var t = bookTrash(w);
  var e = t.vols[i];
  if(!e) return;
  var v = e.vol || {};
  if(!window.confirm("彻底删除卷「" + (v.title || "第一卷") + "」及其全部内容？删除后无法恢复。")) return;
  t.vols.splice(i, 1);
  persist();
  renderEdChapters();
  renderEdTrash();
  toast("已彻底删除");
}

function restoreEdChapter(i){
  var w = getEdWork();
  if(!w) return;
  var t = bookTrash(w);
  var e = t.chapters[i];
  if(!e || !e.chapter) return;
  var v = (w.vols || []).filter(function(x){ return x.id === e.volId; })[0];
  if(!v){
    v = { id: e.volId || ("v" + Date.now() + Math.floor(Math.random() * 1000)), title: e.volTitle || "第一卷", chapters: [] };
    w.vols.push(v);
  }
  if(!Array.isArray(v.chapters)) v.chapters = [];
  var dup = v.chapters.some(function(x){ return x.id === e.chapter.id; });
  if(dup) e.chapter.id = "c" + Date.now() + Math.floor(Math.random() * 1000);
  v.chapters.push(e.chapter);
  t.chapters.splice(i, 1);
  persist();
  renderEdChapters();
  renderEdTrash();
  toast(UZD() + "已恢复");
}

function purgeEdChapter(i){
  var w = getEdWork();
  if(!w) return;
  var t = bookTrash(w);
  var e = t.chapters[i];
  if(!e) return;
  if(!window.confirm("彻底删除" + UZD() + "「" + ((e.chapter || {}).title || "") + "」？删除后无法恢复。")) return;
  t.chapters.splice(i, 1);
  persist();
  renderEdChapters();
  renderEdTrash();
  toast("已彻底删除");
}

function clearEdTrash(){
  var w = getEdWork();
  if(!w) return;
  var t = bookTrash(w);
  if(!t.vols.length && !t.chapters.length){ toast("回收站已经是空的"); return; }
  if(!window.confirm("清空本书回收站（" + t.vols.length + " 个卷、" + t.chapters.length + " 个" + UZD() + "）？删除后无法恢复。")) return;
  t.vols = [];
  t.chapters = [];
  persist();
  renderEdChapters();
  renderEdTrash();
  toast("本书回收站已清空");
}

document.getElementById("edTrashBtn").addEventListener("click", function(){
  var panel = document.getElementById("edTrashPanel");
  if(panel && panel.style.display !== "none" && panel.style.display !== "") closeEdTrash();
  else openEdTrash(edTrashTab);
});
document.getElementById("edTrashClose").addEventListener("click", closeEdTrash);
document.getElementById("edTrashClear").addEventListener("click", clearEdTrash);
document.querySelectorAll("#edTrashPanel .ed-trash-tab").forEach(function(b){
  b.addEventListener("click", function(){ edTrashTab = b.getAttribute("data-tab"); renderEdTrash(); });
});

document.getElementById("trashBtn").addEventListener("click", showTrash);
document.getElementById("trashBackBtn").addEventListener("click", closeTrash);

function deleteWork(){
  var w = works[ctxType][ctxIndex];
  if(!w) return;
  if(!window.confirm("将《" + w.title + "》移入回收站？可随时恢复。")) return;
  works.trash.books.push({ type: ctxType, work: w, deletedAt: new Date().toLocaleString("zh-CN"), deletedTs: Date.now() });
  works[ctxType].splice(ctxIndex, 1);
  persist();
  renderGrid(ctxType);
  renderStats();
  toast("已移入回收站");
}

/* ===== 素材库（长篇/短篇/剧本，供 AI 学习参考） ===== */
var LIB_NAMES_FRONT = { novel: "长篇小说", short: "短篇小说", drama: "剧本" };
/* 剧本库两级结构：国内 / 国外，各自再分 脑洞 / 传统 / 新媒体；cat 值形如 "国内/脑洞" */
var DRAMA_SUBCATS = ["新媒体", "脑洞", "传统"];
var DRAMA_GROUPS = [
  { name: "国内", cats: ["国内/新媒体", "国内/脑洞", "国内/传统"] },
  { name: "国外", cats: ["国外/新媒体", "国外/脑洞", "国外/传统"] }
];
var LIB_CAT_ICONS = { "新媒体": "📱", "脑洞": "💡", "传统": "📚" };
function normalizeLibCat(lib, cat){
  var c = String(cat || "");
  /* 旧数据：剧本只有裸分类（新媒体/脑洞/传统），统一归入「国内」 */
  if(lib === "drama" && c && c.indexOf("/") < 0 && DRAMA_SUBCATS.indexOf(c) >= 0) return "国内/" + c;
  return c;
}
function buildLibCatOptsHtml(lib){
  if(lib === "short"){
    /* 短篇只有一个库：点上=关联整个短篇素材库，不点=不关联 */
    return '<div class="type-row"><button class="type-opt lib-cat-opt" data-libcat="全部"><span class="t-ico">📚</span>短篇小说素材库（整个库）</button></div>';
  }
  if(lib === "drama"){
    return DRAMA_GROUPS.map(function(g){
      return '<div class="libcat-group"><div class="libcat-group-name">' + g.name + '</div><div class="type-row">' +
        DRAMA_SUBCATS.map(function(sc){
          var v = g.name + "/" + sc;
          return '<button class="type-opt lib-cat-opt" data-libcat="' + v + '"><span class="t-ico">' + (LIB_CAT_ICONS[sc] || "") + '</span>' + sc + '</button>';
        }).join('') + '</div></div>';
    }).join('');
  }
  return '<div class="type-row">' + ["新媒体", "脑洞", "传统"].map(function(c){
    return '<button class="type-opt lib-cat-opt" data-libcat="' + c + '"><span class="t-ico">' + (LIB_CAT_ICONS[c] || "") + '</span>' + c + '</button>';
  }).join('') + '</div>';
}
var PERSONAL_CAT = "个人素材库";
var LIB_DEFS = [
  { lib: "novel", title: "长篇小说", cats: ["新媒体", "脑洞", "传统"] },
  { lib: "short", title: "短篇小说", cats: [] },
  { lib: "drama", title: "剧本", groups: DRAMA_GROUPS }
];
var libFiles = [];
function fmtSize(n){
  if(n < 1024) return n + " B";
  if(n < 1048576) return (n / 1024).toFixed(1) + " KB";
  return (n / 1048576).toFixed(1) + " MB";
}
function fmtLibFiles(list){
  if(!list.length) return '<div class="lib-file empty">暂无文件，可直接放入文件夹或点「导入文件」</div>';
  return list.map(function(f){
    var ext = String(f.name).split('.').pop().toLowerCase();
    return '<div class="lib-file" data-lib="' + escAiHtml(f.lib) + '" data-cat="' + escAiHtml(f.cat || "") + '" data-name="' + escAiHtml(f.name) + '">' +
      '<span class="ext">' + escAiHtml(ext) + '</span><span class="fname">' + escAiHtml(f.name) + '</span><span class="fsize">' + fmtSize(f.size) + '</span></div>';
  }).join('');
}
function renderLibrary(){
  var cont = document.getElementById("libContainer");
  if(!cont) return;
  fillStylePath();
  if(!window.xywx || !window.xywx.dbList){ cont.innerHTML = '<div class="lib-tip">当前环境不支持素材库。</div>'; return; }
  window.xywx.dbList().then(function(r){
    if(!r || !r.ok){ cont.innerHTML = '<div class="lib-tip">素材库读取失败：' + ((r && r.error) || "") + '</div>'; return; }
    libFiles = r.files || [];
    var lp = document.getElementById("libPath");
    if(lp) lp.textContent = "库位置（可直接放入文件）：" + (r.root || "");
    cont.innerHTML = LIB_DEFS.map(function(def){
      var files = libFiles.filter(function(f){ return f.lib === def.lib; });
      var catsHtml;
      if(def.groups){
        catsHtml = '<div class="lib-groups">' + def.groups.map(function(g){
          return '<div class="lib-group"><div class="lib-group-name">' + g.name + '</div>' +
            '<div class="lib-cats">' + g.cats.map(function(c){
              var cf = files.filter(function(f){ return f.cat === c; });
              var shortName = String(c).split("/").pop();
              return '<div class="lib-cat" data-lib="' + def.lib + '" data-cat="' + c + '">' +
                '<div class="lib-cat-name">' + shortName + '<span class="count">' + cf.length + ' 个</span></div>' +
                '<div class="lib-files">' + fmtLibFiles(cf) + '</div></div>';
            }).join('') + '</div></div>';
        }).join('') + '</div>';
      }else if(def.cats.length){
        catsHtml = '<div class="lib-cats">' + def.cats.map(function(c){
          var cf = files.filter(function(f){ return f.cat === c; });
          return '<div class="lib-cat" data-lib="' + def.lib + '" data-cat="' + c + '">' +
            '<div class="lib-cat-name">' + c + '<span class="count">' + cf.length + ' 个</span></div>' +
            '<div class="lib-files">' + fmtLibFiles(cf) + '</div></div>';
        }).join('') + '</div>';
      }else{
        var rootFiles = files.filter(function(f){ return !f.cat; });
        catsHtml = '<div class="lib-cats"><div class="lib-cat" data-lib="' + def.lib + '" data-cat="">' +
          '<div class="lib-cat-name">全部文件<span class="count">' + rootFiles.length + ' 个</span></div>' +
          '<div class="lib-files">' + fmtLibFiles(rootFiles) + '</div></div></div>';
      }
      var pf = files.filter(function(f){ return f.cat === PERSONAL_CAT; });
      var personalHtml = '<div class="lib-cats"><div class="lib-cat personal" data-lib="' + def.lib + '" data-cat="' + PERSONAL_CAT + '">' +
        '<div class="lib-cat-name"><span>个人素材库<span class="lib-personal-tag">正文默认模仿这里的文风</span></span><span class="count">' + pf.length + ' 个</span></div>' +
        '<div class="lib-files">' + fmtLibFiles(pf) + '</div></div></div>';
      return '<div class="lib-card"><div class="lib-card-head"><h3>' + def.title + '</h3><span class="count">' + files.length + ' 个文件</span></div>' + catsHtml + personalHtml + '</div>';
    }).join('');
    bindLibEvents();
  }).catch(function(e){ cont.innerHTML = '<div class="lib-tip">素材库读取失败。</div>'; });
}
function bindLibEvents(){
  document.querySelectorAll("#libContainer .lib-cat-name").forEach(function(el){
    el.addEventListener("click", function(){
      var cat = el.parentElement;
      var willOpen = !cat.classList.contains("open");
      document.querySelectorAll("#libContainer .lib-cat").forEach(function(c){ c.classList.remove("open"); });
      if(willOpen) cat.classList.add("open");
    });
  });
  document.querySelectorAll("#libContainer .lib-file").forEach(function(el){
    el.addEventListener("click", function(){
      previewLibFile({
        lib: el.getAttribute("data-lib"),
        cat: el.getAttribute("data-cat"),
        name: el.getAttribute("data-name")
      });
    });
  });
}
function previewLibFile(key){
  var box = document.getElementById("libPreview");
  var nameEl = document.getElementById("libPreviewName");
  var textEl = document.getElementById("libPreviewText");
  if(!box || !nameEl || !textEl || !window.xywx.dbRead) return;
  nameEl.textContent = "预览：" + key.name;
  textEl.textContent = "读取中…";
  box.style.display = "block";
  window.xywx.dbRead(key).then(function(r){
    textEl.textContent = (r && r.ok) ? (r.text || "（文件内容为空）") : ("读取失败：" + ((r && r.error) || "未知错误"));
  });
}
document.getElementById("libPreviewClose").addEventListener("click", function(){
  document.getElementById("libPreview").style.display = "none";
});
document.getElementById("libOpenBtn").addEventListener("click", function(){
  if(window.xywx && window.xywx.dbOpen) window.xywx.dbOpen(null);
});
document.getElementById("libRefreshBtn").addEventListener("click", function(){
  if(current === "library"){ renderLibrary(); renderTemplates(); }
  fillStylePath();
  scheduleAutoLearn(4000);
  toast("素材库已刷新");
});

/* ===== 素材库后台自动学习：不需要按钮，软件打开后按分类逐层学习 =====
   层级：细分层（长篇小说 新媒体/脑洞/传统；剧本 国内/国外 × 三类）→ 组层（剧本 国内/国外）→ 库层（长篇/短篇/剧本 整库）
   每个目标：抽样 → 分批精读（批级笔记按素材签名缓存，可断点续学）→ 汇总；上层只归纳下层档案，不下钻原文。
   产物：<素材库根>\\.style\\<lib>\\<分类>.txt；状态：<素材库根>\\.style\\.learn-state.json（换素材库路径时一并复制） */
var LEARN_RANK_NAME = { cat: "细分层", group: "组层", lib: "库层" };
var LEARN = { running: false, total: 0, done: 0, fail: 0, skipped: 0, cur: "", state: null, lastErr: "" };
var LEARN_BATCH_FILES = 4;
var LEARN_BATCH_CHARS = 6800;
var LEARN_SAMPLE_FILES = 12;
var LEARN_GAP_MS = 1200;
var autoLearnTimer = null;

function learnSleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
function learnNow(){
  var d = new Date();
  return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2) + " " +
    ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
}
function learnTargetLabel(lib, cat){
  if(!cat) return (LIB_NAMES_FRONT[lib] || lib) + "（整个库）";
  if(lib === "drama" && String(cat).indexOf("/") < 0) return "剧本（" + cat + " · 全部）";
  return (LIB_NAMES_FRONT[lib] || lib) + "（" + String(cat).replace(/\//g, " / ") + "）";
}
function learnTargets(){
  var list = [];
  ["新媒体", "脑洞", "传统"].forEach(function(c){ list.push({ lib: "novel", cat: c, rank: "cat" }); });
  ["国内", "国外"].forEach(function(g){
    ["新媒体", "脑洞", "传统"].forEach(function(c){ list.push({ lib: "drama", cat: g + "/" + c, rank: "cat" }); });
  });
  ["国内", "国外"].forEach(function(g){ list.push({ lib: "drama", cat: g, rank: "group" }); });
  list.push({ lib: "novel", cat: "", rank: "lib" });
  list.push({ lib: "short", cat: "", rank: "lib" });
  list.push({ lib: "drama", cat: "", rank: "lib" });
  return list;
}
function learnChildTargets(t){
  if(t.lib === "novel" && !t.cat) return ["新媒体", "脑洞", "传统"].map(function(c){ return { lib: "novel", cat: c, rank: "cat" }; });
  if(t.lib === "drama" && !t.cat) return ["国内", "国外"].map(function(g){ return { lib: "drama", cat: g, rank: "group" }; });
  if(t.lib === "drama" && t.cat && String(t.cat).indexOf("/") < 0) return ["新媒体", "脑洞", "传统"].map(function(c){ return { lib: "drama", cat: t.cat + "/" + c, rank: "cat" }; });
  return [];
}
function learnFilesFor(all, lib, cat){
  return (all || []).filter(function(f){
    if(f.lib !== lib || f.cat === PERSONAL_CAT) return false;   /* 个人素材库不参与自动学习 */
    if(!cat) return true;
    if(lib === "drama" && String(cat).indexOf("/") < 0) return String(f.cat || "").indexOf(cat + "/") === 0;
    return f.cat === cat;
  });
}
function learnSig(files){
  var s = (files || []).map(function(f){ return f.name + ":" + f.size + ":" + Math.round(f.mtime || 0); }).sort().join("|");
  var h = 0;
  for(var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (files || []).length + "-" + (h >>> 0).toString(36);
}
function learnSample(files, n){
  if(files.length <= n) return files.slice();
  var out = [], step = files.length / n;
  for(var i = 0; i < n; i++) out.push(files[Math.floor(i * step)]);
  return out;
}
function setLearnStatus(text, busy){
  var el = document.getElementById("libLearnStatus");
  if(!el) return;
  el.textContent = text;
  el.className = "lib-learn-chip" + (busy ? " busy" : "");
}
function fillStylePath(){
  if(!window.xywx || !window.xywx.dbStylePath) return;
  window.xywx.dbStylePath().then(function(r){
    var el = document.getElementById("libStylePath");
    if(el && r && r.ok && r.dir) el.textContent = r.dir;
  }).catch(function(){});
}
async function learnStateLoad(){
  var empty = { version: 1, targets: {}, batches: {} };
  if(!window.xywx || !window.xywx.dbStateGet) return empty;
  try {
    var r = await window.xywx.dbStateGet();
    var st = (r && r.ok && r.state) ? r.state : null;
    if(!st) return empty;
    if(!st.targets) st.targets = {};
    if(!st.batches) st.batches = {};
    return st;
  } catch(e){ return empty; }
}
async function learnStateSave(){
  if(!window.xywx || !window.xywx.dbStateSet || !LEARN.state) return;
  LEARN.state.updated = new Date().toISOString();
  try { await window.xywx.dbStateSet(LEARN.state); } catch(e){}
}
async function learnAi(cfg, sys, usr){
  var out = await window.xywx.aiChat({ kind: cfg.kind, baseUrl: cfg.baseUrl, model: cfg.model, apiKey: cfg.key, maxTokens: 4096, messages: [ { role: "system", content: sys }, { role: "user", content: usr } ] });
  if(!out || !out.ok) throw new Error((out && out.error) || "AI 无响应");
  var txt = String(out.text || "").trim();
  if(!txt) throw new Error("AI 未返回内容");
  return txt;
}
var LEARN_SYS = "你是资深中文网络文学与剧本编辑，擅长从同类作品里提炼可复用的写作规律。只输出分析结论，禁止引用或复述原文句子。";
function learnBatchUser(label, idx, total, segs){
  return "以下是素材库「" + label + "」分类下的素材节选（第 " + idx + "/" + total + " 批，共 " + segs.length + " 篇，同属一个类型）：\n\n" + segs.join("\n\n") +
    "\n请提炼这一批的共同写法，按 6 条输出（每条 2-4 句短句、直接可执行）：\n1）文风与用词\n2）叙事结构与节奏\n3）人物与关系套路\n4）开篇与结尾手法\n5）题材与情节偏好\n6）格式与排版习惯\n只写结论，不要提到素材文件名，不要引用原句。";
}
function learnMergeUser(label, notes, nFiles){
  return "以下是「" + label + "」分类下 " + nFiles + " 篇素材、分 " + notes.length + " 批精读后的笔记（同属一个类型）：\n\n" + notes.join("\n\n") +
    "\n请合并成一份风格档案：去掉重复与互相矛盾的说法，按下面固定小标题输出：\n一、文风与语言\n二、叙事结构与节奏\n三、人物与关系套路\n四、开篇与结尾\n五、题材与情节偏好\n六、格式与排版\n七、类型边界（写明这份档案只适用于「" + label + "」，并说清最容易混用的相邻类型差在哪里、写作时不得套用哪些特征）\n每个小标题下 3-6 条短句要点，直接可执行；禁止引用原句。";
}
function learnRollupUser(label, rankName, blocks){
  var edge = rankName === "组层"
    ? "细分差异与边界（逐条对比本组内各细分，写清绝不能互相套用的地方）"
    : "各组与各细分的差异边界（写清国内/国外之间、脑洞/传统/新媒体之间绝不能互相套用的地方）";
  return "以下是「" + label + "」之下各细分类型已经提炼好的风格档案，现在要做" + rankName + "归纳：\n\n" + blocks.join("\n\n") +
    "\n请归纳出这一层的共性，并写清各细分之间的差异与边界，按固定小标题输出：\n一、这一层的共同文风与语言\n二、共同的结构与节奏\n三、常见人物与关系套路\n四、开篇与结尾惯例\n五、题材与情节偏好\n六、格式与排版\n七、" + edge + "\n只写结论，不要引用原句。";
}
function learnArchive(label, rankName, body, meta){
  return "【风格档案 · " + label + " · " + rankName + "】\n（" + meta + "）\n\n" + body.trim() + "\n";
}
async function learnBatchGroups(t, sample){
  var groups = [];
  var cur = { files: [], segs: [], len: 0 };
  for(var i = 0; i < sample.length; i++){
    var rd = await window.xywx.dbRead({ lib: t.lib, cat: t.cat || "", name: sample[i].name });
    if(!rd || !rd.ok || !rd.text || !rd.text.trim()) continue;
    var seg = "《" + String(sample[i].name).replace(/\.[^.]+$/, "") + "》\n" + rd.text.trim().slice(0, 2200);
    if(cur.files.length && (cur.files.length >= LEARN_BATCH_FILES || cur.len + seg.length > LEARN_BATCH_CHARS)){
      groups.push(cur);
      cur = { files: [], segs: [], len: 0 };
    }
    cur.files.push(sample[i]);
    cur.segs.push(seg);
    cur.len += seg.length;
  }
  if(cur.files.length) groups.push(cur);
  return groups;
}
async function learnOneTarget(t, allFiles, cfg){
  var key = t.lib + "|" + (t.cat || "");
  var label = learnTargetLabel(t.lib, t.cat);
  var rankName = LEARN_RANK_NAME[t.rank];
  var files = learnFilesFor(allFiles, t.lib, t.cat);
  if(!files.length) return { ok: true, skipped: "empty" };
  var sig = learnSig(files);
  var rec = LEARN.state.targets[key] || {};
  var hasArchive = false;
  try { var ar = await window.xywx.dbStyleLoad({ lib: t.lib, cat: t.cat }); hasArchive = !!(ar && ar.ok && ar.text && ar.text.trim()); } catch(e){}
  if(rec.sig === sig && hasArchive) return { ok: true, skipped: "fresh" };

  var kids = learnChildTargets(t);
  var body = "", meta = "";
  if(kids.length){
    /* 上层：等下层全部学完，再归纳下层档案（不下钻原文，保证层级一致） */
    for(var i = 0; i < kids.length; i++){
      var kFiles = learnFilesFor(allFiles, kids[i].lib, kids[i].cat);
      if(!kFiles.length) continue;
      var kr = LEARN.state.targets[kids[i].lib + "|" + (kids[i].cat || "")];
      if(!kr || kr.sig !== learnSig(kFiles)) return { ok: true, skipped: "wait-children" };
    }
    var blocks = [], n = 0;
    for(var j = 0; j < kids.length; j++){
      var cr = await window.xywx.dbStyleLoad({ lib: kids[j].lib, cat: kids[j].cat });
      if(cr && cr.ok && cr.text && cr.text.trim()){
        blocks.push("【" + learnTargetLabel(kids[j].lib, kids[j].cat) + "】\n" + cr.text.trim().slice(0, 1600));
        n++;
      }
    }
    if(!blocks.length) return { ok: true, skipped: "no-children" };
    setLearnStatus("AI 学习：归纳「" + label + "」…", true);
    body = await learnAi(cfg, LEARN_SYS, learnRollupUser(label, rankName, blocks));
    meta = "归纳自 " + n + " 个下层档案 · 自动学习 " + learnNow();
  }else{
    var sample = learnSample(files, LEARN_SAMPLE_FILES);
    var cache = LEARN.state.batches[key] || (LEARN.state.batches[key] = {});
    var groups = await learnBatchGroups(t, sample);
    if(!groups.length) return { ok: true, skipped: "no-content" };
    var notes = [], usedFiles = 0;
    for(var b = 0; b < groups.length; b++){
      var g = groups[b];
      usedFiles += g.files.length;
      var bsig = learnSig(g.files);
      var note = cache[bsig];
      if(!note || !String(note).trim()){
        setLearnStatus("AI 学习：精读「" + label + "」第 " + (b + 1) + "/" + groups.length + " 批…", true);
        note = await learnAi(cfg, LEARN_SYS, learnBatchUser(label, b + 1, groups.length, g.segs));
        cache[bsig] = note;
        await learnStateSave();
        await learnSleep(LEARN_GAP_MS);
      }
      notes.push("【第 " + (b + 1) + " 批】\n" + note);
    }
    setLearnStatus("AI 学习：汇总「" + label + "」…", true);
    body = await learnAi(cfg, LEARN_SYS, learnMergeUser(label, notes, usedFiles));
    meta = "样本 " + usedFiles + " 篇 / " + notes.length + " 批精读后汇总 · 自动学习 " + learnNow();
  }
  var text = learnArchive(label, rankName, body, meta);
  var sv = await window.xywx.dbStyleSave({ lib: t.lib, cat: t.cat, text: text });
  if(!sv || !sv.ok) throw new Error((sv && sv.error) || "档案保存失败");
  LEARN.state.targets[key] = { sig: sig, at: new Date().toISOString(), files: files.length, label: label, rank: rankName };
  return { ok: true, learned: true };
}
async function autoLearnRun(opts){
  opts = opts || {};
  if(LEARN.running) return;
  if(!window.xywx || !window.xywx.dbList || !window.xywx.dbStyleSave || !window.xywx.aiChat || !window.xywx.dbStateGet){
    setLearnStatus("AI 学习：当前环境不支持后台学习");
    return;
  }
  for(var w = 0; w < 12 && !aiConfigLoaded; w++) await learnSleep(400);
  var cfg = aiCfgFromPanel();
  if(!cfg || !cfg.baseUrl || !cfg.model){
    setLearnStatus("AI 学习：还没配置接口（设置 → AI 写作 里填好地址和模型后自动开始）");
    return;
  }
  LEARN.running = true;
  LEARN.done = 0; LEARN.fail = 0; LEARN.skipped = 0; LEARN.lastErr = "";
  try {
    var lr = await window.xywx.dbList();
    var allFiles = (lr && lr.ok ? (lr.files || []) : []);
    LEARN.state = await learnStateLoad();
    var targets = learnTargets();
    LEARN.total = targets.length;
    var todo = 0;
    for(var p = 0; p < targets.length; p++){
      var tf = learnFilesFor(allFiles, targets[p].lib, targets[p].cat);
      if(!tf.length) continue;
      var trec = LEARN.state.targets[targets[p].lib + "|" + (targets[p].cat || "")];
      if(!trec || trec.sig !== learnSig(tf)) todo++;
    }
    if(!todo){
      setLearnStatus("AI 学习：已学完 " + targets.length + " 个分类（素材有改动会自动重学）");
      return;
    }
    for(var i = 0; i < targets.length; i++){
      var t = targets[i];
      var label = learnTargetLabel(t.lib, t.cat);
      LEARN.cur = label;
      setLearnStatus("AI 学习：后台学习中 " + (i + 1) + "/" + targets.length + " · " + label + (LEARN.fail ? "（失败 " + LEARN.fail + "）" : ""), true);
      try {
        var r = await learnOneTarget(t, allFiles, cfg);
        if(r && r.learned) LEARN.done++;
        else LEARN.skipped++;
      } catch(e){
        LEARN.fail++;
        LEARN.lastErr = String((e && e.message) || e).slice(0, 120);
      }
      await learnStateSave();
      await learnSleep(LEARN_GAP_MS);
    }
    LEARN.state = await learnStateLoad();
    var learnedN = Object.keys(LEARN.state.targets || {}).length;
    setLearnStatus("AI 学习：已学完 " + learnedN + " 个分类" + (LEARN.done ? " · 本次更新 " + LEARN.done + " 个" : "") + (LEARN.fail ? "（" + LEARN.fail + " 个失败，稍后自动重试）" : ""));
    if(LEARN.fail && !opts.silent) scheduleAutoLearn(180000);
  } catch(e){
    setLearnStatus("AI 学习：出错 " + String((e && e.message) || e).slice(0, 120));
    if(!opts.silent) scheduleAutoLearn(240000);
  } finally {
    LEARN.running = false;
  }
}
function scheduleAutoLearn(ms){
  if(autoLearnTimer){ clearTimeout(autoLearnTimer); autoLearnTimer = null; }
  autoLearnTimer = setTimeout(function(){ autoLearnTimer = null; autoLearnRun({ silent: false }); }, ms || 5000);
}
async function refreshLearnStatusText(){
  if(LEARN.running) return;
  var st = await learnStateLoad();
  var n = Object.keys(st.targets || {}).length;
  if(!n){ setLearnStatus("AI 学习：准备中…"); return; }
  var at = st.updated ? new Date(st.updated) : null;
  setLearnStatus("AI 学习：已学完 " + n + " 个分类" + (at ? "（最近更新 " + at.toLocaleString("zh-CN") + "）" : ""));
}
/* 打开学习档案文件夹（学习数据可整体拷走迁移） */
(function(){
  function bind(){
    var openBtn = document.getElementById("libStyleOpen");
    if(openBtn) openBtn.addEventListener("click", function(){
      if(window.xywx && window.xywx.dbOpenStyle) window.xywx.dbOpenStyle().then(function(r){
        if(r && r.dir) toast("已打开学习档案：" + r.dir);
      });
    });
    fillStylePath();
    refreshLearnStatusText();
  }
  if(document.readyState === "loading"){ document.addEventListener("DOMContentLoaded", bind); } else { bind(); }
})();

/* 更改素材库路径 */
document.getElementById("libPathBtn").addEventListener("click", function(){
  var mask = document.getElementById("libPathMask");
  if(!mask) return;
  if(window.xywx && window.xywx.dbGetRoot){
    window.xywx.dbGetRoot().then(function(r){
      if(r && r.ok){
        document.getElementById("libPathNow").textContent = r.root;
        document.getElementById("libPathNew").value = r.root;
      }
    });
  }
  mask.classList.add("show");
});
document.getElementById("libPathCancel").addEventListener("click", function(){
  document.getElementById("libPathMask").classList.remove("show");
});
document.getElementById("libPathBrowse").addEventListener("click", function(){
  if(!window.xywx || !window.xywx.dbPickDir) return;
  window.xywx.dbPickDir().then(function(r){
    if(r && r.ok && r.path) document.getElementById("libPathNew").value = r.path;
  });
});
document.getElementById("libPathSave").addEventListener("click", function(){
  var root = document.getElementById("libPathNew").value.trim();
  var migrate = document.getElementById("libPathMigrate").checked;
  var mask = document.getElementById("libPathMask");
  if(!root){ toast("请输入素材库路径", true); return; }
  if(!window.xywx || !window.xywx.dbSetRoot) return;
  var saveBtn = document.getElementById("libPathSave");
  saveBtn.disabled = true;
  window.xywx.dbSetRoot({ root: root, migrate: migrate }).then(function(r){
    saveBtn.disabled = false;
    if(r && r.ok){
      mask.classList.remove("show");
      toast("素材库路径已更改：" + r.root);
      renderLibrary();
      fillStylePath();
      scheduleAutoLearn(4000);
    }else{
      toast("更改失败：" + ((r && r.error) || "未知错误"), true);
    }
  });
});
/* 导入：选库/分类 → 选文件 → 入库 */
var importTarget = { lib: "novel", cat: "新媒体" };
function fillLibImportSel(){
  var libSel = document.getElementById("libImportLib");
  var catSel = document.getElementById("libImportCat");
  var catLabel = document.getElementById("libImportCatLabel");
  if(!libSel || !catSel) return;
  libSel.innerHTML = LIB_DEFS.map(function(d){
    return '<option value="' + d.lib + '">' + d.title + '</option>';
  }).join('');
  libSel.value = importTarget.lib;
  var syncCats = function(){
    var def = null;
    LIB_DEFS.forEach(function(d){ if(d.lib === libSel.value) def = d; });
    var list = (def && def.cats && def.cats.length) ? def.cats.slice() : [""];
    list.push(PERSONAL_CAT);
    catSel.style.display = "";
    if(catLabel) catLabel.style.display = "";
    catSel.innerHTML = list.map(function(c){ return '<option value="' + c + '">' + (c || "（根目录）") + '</option>'; }).join('');
    if(!catSel.value || list.indexOf(catSel.value) < 0) catSel.value = PERSONAL_CAT;
  };
  syncCats();
  libSel.onchange = syncCats;
}
document.getElementById("libImportBtn").addEventListener("click", function(){
  fillLibImportSel();
  document.getElementById("libImportMask").classList.add("show");
});
document.getElementById("libImportCancel").addEventListener("click", function(){
  document.getElementById("libImportMask").classList.remove("show");
});
document.getElementById("libImportGo").addEventListener("click", function(){
  var lib = document.getElementById("libImportLib").value;
  var cat = document.getElementById("libImportCat").value || "";
  document.getElementById("libImportMask").classList.remove("show");
  if(!window.xywx || !window.xywx.dbPick) return;
  window.xywx.dbPick(lib, cat).then(function(r){
    if(r && r.ok){
      if(r.added && r.added.length) toast("已导入 " + r.added.length + " 个文件到「" + (LIB_NAMES_FRONT[lib] || lib) + (cat ? " / " + cat : "") + "」");
      if(r.failed && r.failed.length) toast("有 " + r.failed.length + " 个文件导入失败：" + r.failed[0].reason, true);
      if((!r.added || !r.added.length) && (!r.failed || !r.failed.length)) toast("已取消导入");
      renderLibrary();
      scheduleAutoLearn(4000);
    }else{
      toast("导入失败：" + ((r && r.error) || ""), true);
    }
  });
});
/* ===== 云同步：云服务器 + 网盘（侧边栏连接状态） ===== */
var svrCfgCache = null, netCfgCache = null;
function connSet(id, on, text){
  var dot = document.getElementById(id + 'Dot'), st = document.getElementById(id + 'State');
  if(dot) dot.className = 'conn-dot' + (on ? ' on' : '');
  if(st) st.textContent = text || (on ? '已连接' : '未连接');
}
function setConnStatus(id, msg, isErr){
  var el = document.getElementById(id + 'Status');
  if(!el) return;
  el.textContent = msg || '';
  el.className = 'sync-status' + (isErr ? ' err' : (msg ? ' ok' : ''));
}
function collectSettingsJson(){
  try {
    var keys = Object.keys(localStorage).filter(function(k){ return k.indexOf('xywx_') === 0; });
    var o = {};
    keys.forEach(function(k){ try { o[k] = localStorage.getItem(k); } catch(e){} });
    o._exportTime = new Date().toLocaleString('zh-CN');
    return JSON.stringify(o, null, 2);
  } catch(e){ return '{}'; }
}
function refreshConnStates(){
  if(window.xywx && window.xywx.svrGetConfig){
    window.xywx.svrGetConfig().then(function(r){
      if(r && r.ok && r.cfg && r.cfg.ip && r.cfg.connected){ connSet('svr', true, '已连接'); }
      else { connSet('svr', false, '未连接'); }
    });
  }
  if(window.xywx && window.xywx.netStatus){
    window.xywx.netStatus({ provider: (netCfgCache && netCfgCache.provider) || 'baidu' }).then(function(r){
      if(r && r.ok && r.online){ connSet('net', true, '已连接'); }
      else { connSet('net', false, '未连接'); }
    });
  }
}
/* —— 云服务器弹窗 —— */
document.getElementById('connSvr').addEventListener('click', function(){
  if(window.xywx && window.xywx.svrGetConfig){
    window.xywx.svrGetConfig().then(function(r){
      if(r && r.ok){ svrCfgCache = r.cfg || {}; }
      fillSvr();
    });
  } else fillSvr();
});
document.getElementById('svrLoginBtn').addEventListener('click', function(){ document.getElementById('connSvr').click(); });
function fillSvr(){
  var c = svrCfgCache || {};
  document.getElementById('svrIp').value = c.ip || '';
  document.getElementById('svrPort').value = c.port || '22';
  document.getElementById('svrPass').value = c.pass || '';
  document.getElementById('svrAuto').checked = !!c.auto;
  setConnStatus('svr', '');
  document.getElementById('svrMask').classList.add('show');
}
function readSvr(){
  return {
    ip: document.getElementById('svrIp').value.trim(),
    port: document.getElementById('svrPort').value.trim() || '22',
    pass: document.getElementById('svrPass').value,
    auto: document.getElementById('svrAuto').checked
  };
}
document.getElementById('svrTestBtn').addEventListener('click', function(){
  var cfg = readSvr();
  if(!cfg.ip){ setConnStatus('svr', '请填写公网 IP', true); return; }
  if(!cfg.pass){ setConnStatus('svr', '请填写服务器密码', true); return; }
  var btn = document.getElementById('svrTestBtn');
  btn.disabled = true; setConnStatus('svr', '正在连接服务器…');
  window.xywx.svrTest(cfg).then(function(r){
    btn.disabled = false;
    if(r && r.ok){
      cfg.connected = true;
      svrCfgCache = cfg;
      window.xywx.svrSaveConfig(cfg);
      connSet('svr', true, '已连接');
      setConnStatus('svr', r.msg + '，正在自动上传…');
      window.xywx.svrUpload(cfg, collectSettingsJson()).then(function(u){
        if(u && u.ok){ setConnStatus('svr', u.msg); }
        else { setConnStatus('svr', (u && u.error) || '自动上传失败', true); }
      });
    } else {
      setConnStatus('svr', (r && r.error) || '连接失败', true);
      if(r && r.ok === false && (r.error || '').indexOf('认证') >= 0){ connSet('svr', false, '未连接'); }
    }
  }).catch(function(){ btn.disabled = false; setConnStatus('svr', '连接失败：请检查网络', true); });
});
document.getElementById('svrUploadBtn').addEventListener('click', function(){
  var cfg = Object.assign({}, svrCfgCache || {}, readSvr());
  if(!cfg.ip || !cfg.pass){ setConnStatus('svr', '请先完成服务器连接', true); return; }
  var btn = document.getElementById('svrUploadBtn');
  btn.disabled = true; setConnStatus('svr', '正在打包并上传…');
  window.xywx.svrUpload(cfg, collectSettingsJson()).then(function(r){
    btn.disabled = false;
    if(r && r.ok){ setConnStatus('svr', r.msg); }
    else { setConnStatus('svr', (r && r.error) || '上传失败', true); }
  }).catch(function(){ btn.disabled = false; setConnStatus('svr', '上传失败：请检查网络', true); });
});
document.getElementById('svrAuto').addEventListener('change', function(){
  var cfg = Object.assign({}, svrCfgCache || {}, readSvr());
  if(window.xywx && window.xywx.svrSaveConfig) window.xywx.svrSaveConfig(cfg);
  setConnStatus('svr', this.checked ? '已开启自动同步（每 30 分钟自动上传）' : '已关闭自动同步');
});
document.getElementById('svrClose').addEventListener('click', function(){
  var cfg = Object.assign({}, svrCfgCache || {}, readSvr());
  if(cfg.ip && window.xywx && window.xywx.svrSaveConfig) window.xywx.svrSaveConfig(cfg);
  document.getElementById('svrMask').classList.remove('show');
});
document.getElementById('svrMask').addEventListener('click', function(e){
  if(e.target === this) this.classList.remove('show');
});
/* —— 网盘弹窗（百度/夸克独立账号密码与路径） —— */
var netCfgCache = {};
document.getElementById('connNet').addEventListener('click', function(){
  if(window.xywx && window.xywx.netGetConfig){
    window.xywx.netGetConfig().then(function(r){
      if(r && r.ok){ netCfgCache = r.cfg || {}; }
      fillNet();
    });
  } else fillNet();
});
function netField(prov, k){
  return document.getElementById('net' + (prov === 'quark' ? 'Quark' : 'Baidu') + k);
}
function readNetBlock(prov){
  var mode = 'dir';
  var dirEl = netField(prov, 'ModeDir');
  var directEl = netField(prov, 'ModeDirect');
  if(directEl && directEl.checked) mode = 'direct';
  else if(dirEl && dirEl.checked) mode = 'dir';
  return {
    provider: prov,
    mode: mode,
    account: netField(prov, 'Account').value.trim(),
    pass: netField(prov, 'Pass').value,
    exe: netField(prov, 'Exe').value.trim(),
    path: netField(prov, 'Path').value.trim(),
    bduss: netField(prov, 'Bduss') ? netField(prov, 'Bduss').value.trim() : '',
    auto: !!netField(prov, 'Auto').checked,
    autoMin: Math.max(1, Number(netField(prov, 'AutoMin').value) || 20)
  };
}
function fmtLastUpload(iso){
  if(!iso) return '';
  var d = new Date(iso);
  if(isNaN(d.getTime())) return '';
  function p(n){ return (n < 10 ? '0' : '') + n; }
  return '上次上传：' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function refreshLastUpload(prov, iso){
  netField(prov, 'LastUpload').textContent = fmtLastUpload(iso);
}
function refreshNetMode(prov){
  var mode = (netCfgCache && netCfgCache[prov] && netCfgCache[prov].mode) || 'dir';
  if(prov === 'baidu'){
    netField('baidu', 'ModeDir').checked = mode !== 'direct';
    netField('baidu', 'ModeDirect').checked = mode === 'direct';
    document.getElementById('netBaiduDirArea').style.display = mode === 'direct' ? 'none' : '';
    document.getElementById('netBaiduDirectArea').style.display = mode === 'direct' ? '' : 'none';
  }
}
function fillNet(){
  var b = (netCfgCache && netCfgCache.baidu) || {};
  var q = (netCfgCache && netCfgCache.quark) || {};
  netField('baidu', 'Account').value = b.account || '';
  netField('baidu', 'Pass').value = b.pass || '';
  netField('baidu', 'Exe').value = b.exe || '';
  netField('baidu', 'Path').value = b.path || '';
  netField('baidu', 'Bduss').value = b.bduss || '';
  netField('baidu', 'Auto').checked = !!b.auto;
  netField('baidu', 'AutoMin').value = b.autoMin || 20;
  refreshLastUpload('baidu', b.lastUpload);
  refreshNetMode('baidu');
  netField('quark', 'Account').value = q.account || '';
  netField('quark', 'Pass').value = q.pass || '';
  netField('quark', 'Exe').value = q.exe || '';
  netField('quark', 'Path').value = q.path || '';
  netField('quark', 'Auto').checked = !!q.auto;
  netField('quark', 'AutoMin').value = q.autoMin || 20;
  refreshLastUpload('quark', q.lastUpload);
  setConnStatus('netBaidu', '');
  setConnStatus('netQuark', '');
  document.getElementById('netMask').classList.add('show');
  refreshNetSide();
}
function persistNetBlock(prov, statusId, extraMsg){
  var cfg = readNetBlock(prov);
  netCfgCache = Object.assign({}, netCfgCache);
  netCfgCache[prov] = Object.assign({}, netCfgCache[prov] || {}, cfg);
  window.xywx.netSaveConfig(netCfgCache).then(function(r){
    setConnStatus(statusId, (r && r.ok ? '已保存' : '保存失败') + (extraMsg || ''));
  });
}
function netBlockStatusId(prov){ return prov === 'quark' ? 'netQuark' : 'netBaidu'; }
function netDo(prov, action, opts){
  var cfg = readNetBlock(prov);
  var sid = netBlockStatusId(prov);
  var fn = window.xywx && window.xywx[action];
  if(!fn) return;
  var msgs = opts && opts.msgs || {};
  setConnStatus(sid, msgs.busy || '正在处理…');
  fn(cfg, opts && opts.settingsJson).then(function(r){
    if(r && r.ok){
      if(action === 'netUpload'){
        var now = new Date().toISOString();
        netCfgCache[prov] = Object.assign({}, netCfgCache[prov] || {}, { lastUpload: now });
        refreshLastUpload(prov, now);
      }
      if(opts && opts.autoSave) persistNetBlock(prov, sid, '');
      if(r.warn) setConnStatus(sid, r.warn.replace(/^（注意：/, '') , true);
      else setConnStatus(sid, r.msg || '成功');
      refreshNetSide();
    } else if(r && r.needWake){
      setConnStatus(sid, (r.error || ''), true);
    } else {
      setConnStatus(sid, (r && r.error) || '失败', true);
    }
  }).catch(function(){ setConnStatus(sid, '操作失败：请检查网络', true); });
}
/* 保存设置 */
document.getElementById('netBaiduSave').addEventListener('click', function(){ persistNetBlock('baidu', 'netBaidu'); });
document.getElementById('netQuarkSave').addEventListener('click', function(){ persistNetBlock('quark', 'netQuark'); });
/* 唤醒客户端 */
document.getElementById('netBaiduWake').addEventListener('click', function(){ netDo('baidu', 'netWake'); });
document.getElementById('netQuarkWake').addEventListener('click', function(){ netDo('quark', 'netWake'); });
/* 上传 */
document.getElementById('netBaiduUpload').addEventListener('click', function(){
  netDo('baidu', 'netUpload', { settingsJson: collectSettingsJson(), autoSave: true });
});
document.getElementById('netQuarkUpload').addEventListener('click', function(){
  netDo('quark', 'netUpload', { settingsJson: collectSettingsJson(), autoSave: true });
});
/* 自动上传勾选/间隔：修改即保存生效 */
function bindNetAuto(prov){
  netField(prov, 'Auto').addEventListener('change', function(){
    persistNetBlock(prov, netBlockStatusId(prov), this.checked ? '（已开启自动上传）' : '（已关闭自动上传）');
  });
  netField(prov, 'AutoMin').addEventListener('change', function(){
    persistNetBlock(prov, netBlockStatusId(prov), '（自动上传间隔已更新）');
  });
}
bindNetAuto('baidu');
bindNetAuto('quark');
/* 百度上传方式切换：立即保存并切换可见区域 */
netField('baidu', 'ModeDir').addEventListener('change', function(){
  if(!this.checked) return;
  netCfgCache.baidu = Object.assign({}, netCfgCache.baidu || {}, { mode: 'dir' });
  refreshNetMode('baidu');
  persistNetBlock('baidu', 'netBaidu', '（上传方式：客户端自动备份目录）');
});
netField('baidu', 'ModeDirect').addEventListener('change', function(){
  if(!this.checked) return;
  netCfgCache.baidu = Object.assign({}, netCfgCache.baidu || {}, { mode: 'direct' });
  refreshNetMode('baidu');
  persistNetBlock('baidu', 'netBaidu', '（上传方式：直接上传网盘）');
});
netField('baidu', 'Bduss').addEventListener('change', function(){
  persistNetBlock('baidu', 'netBaidu', '（百度登录凭证已保存）');
});
/* 内置登录：点「登录百度账号」→ 弹窗登录 → 自动获取并保存凭证 */
document.getElementById('netBaiduLogin').addEventListener('click', async function(){
  var btn = this;
  var msg = document.getElementById('netBaiduBdTestMsg');
  if(!window.xywx || !window.xywx.netBdLogin){ msg.textContent = '当前版本不支持内置登录'; msg.className = 'sync-status err'; return; }
  btn.disabled = true;
  msg.textContent = '正在打开百度登录窗口，请在弹出的窗口中扫码或输入账号登录…';
  msg.className = 'sync-status';
  var r = await window.xywx.netBdLogin();
  btn.disabled = false;
  if(r && r.ok){
    if(r.cookie) netField('baidu', 'Bduss').value = r.cookie;
    netCfgCache = Object.assign({}, netCfgCache);
    netCfgCache.baidu = Object.assign({}, netCfgCache.baidu || {}, { bduss: r.cookie || netField('baidu', 'Bduss').value.trim() });
    msg.textContent = '登录成功，凭证已保存，可直接上传'; msg.className = 'sync-status ok';
    refreshNetSide();
  } else {
    msg.textContent = (r && r.error) || '登录未完成'; msg.className = 'sync-status err';
  }
});
/* 验证 BDUSS 是否有效 */
document.getElementById('netBaiduBdTest').addEventListener('click', async function(){
  var v = netField('baidu', 'Bduss').value.trim();
  var msg = document.getElementById('netBaiduBdTestMsg');
  if(!v){ msg.textContent = '请先粘贴 BDUSS'; msg.className = 'sync-status err'; return; }
  msg.textContent = '正在验证…'; msg.className = 'sync-status';
  var r = await window.xywx.netBdTest(v);
  if(r && r.ok){ msg.textContent = '凭证有效，可直接上传'; msg.className = 'sync-status ok'; }
  else { msg.textContent = (r && r.error) || '验证失败'; msg.className = 'sync-status err'; }
});
/* 目录选择 */
document.getElementById('netBaiduPick').addEventListener('click', function(){
  if(!window.xywx || !window.xywx.netPickDir) return;
  window.xywx.netPickDir().then(function(r){
    if(r && r.ok && r.path) netField('baidu', 'Path').value = r.path;
  });
});
document.getElementById('netBaiduExePick').addEventListener('click', function(){
  if(!window.xywx || !window.xywx.netPickFile) return;
  window.xywx.netPickFile().then(function(r){
    if(r && r.ok && r.path) netField('baidu', 'Exe').value = r.path;
  });
});
document.getElementById('netQuarkPick').addEventListener('click', function(){
  if(!window.xywx || !window.xywx.netPickDir) return;
  window.xywx.netPickDir().then(function(r){
    if(r && r.ok && r.path) netField('quark', 'Path').value = r.path;
  });
});
document.getElementById('netQuarkExePick').addEventListener('click', function(){
  if(!window.xywx || !window.xywx.netPickFile) return;
  window.xywx.netPickFile().then(function(r){
    if(r && r.ok && r.path) netField('quark', 'Exe').value = r.path;
  });
});
document.getElementById('netClose').addEventListener('click', function(){
  document.getElementById('netMask').classList.remove('show');
});
document.getElementById('netMask').addEventListener('click', function(e){
  if(e.target === this) this.classList.remove('show');
});
/* 侧边栏网盘状态：任一网盘在线即显示 */
function refreshNetSide(){
  if(!window.xywx || !window.xywx.netStatus){ connSet('net', false, '未连接'); return; }
  Promise.all(['baidu', 'quark'].map(function(p){
    return window.xywx.netStatus({ provider: p }).then(function(r){
      return r && r.ok && r.online ? p : null;
    }).catch(function(){ return null; });
  })).then(function(rs){
    var on = rs.filter(function(x){ return x; });
    if(on.length){
      var names = on.map(function(p){ return p === 'quark' ? '夸克' : '百度'; }).join('/');
      connSet('net', true, names + '已连接');
    } else {
      connSet('net', false, '未连接');
    }
  });
}
function refreshConnStates(){
  if(window.xywx && window.xywx.svrGetConfig){
    window.xywx.svrGetConfig().then(function(r){
      if(r && r.ok && r.cfg && r.cfg.ip && r.cfg.connected){ connSet('svr', true, '已连接'); }
      else { connSet('svr', false, '未连接'); }
    });
  }
  refreshNetSide();
}
refreshConnStates();
initEdStyle();

/* 编辑中的低频快照：首见即留一份，之后每 3 分钟或内容变化 200 字以上再留 */
var __snapMeta = {};
function maybeSnap(ch){
  try{
    if(!ch || !ch.id || !window.xywx || !window.xywx.snapSave) return;
    var w = getEdWork();
    if(!w || !w.id) return;
    var body = String(ch.words || 0) + "";
    if(!body.length) return;
    var m = __snapMeta[ch.id] || { ts: 0, len: 0 };
    var now = Date.now();
    if(m.ts && now - m.ts < 180000 && Math.abs((ch.words || 0) - (m.len || 0)) < 200) return;
    __snapMeta[ch.id] = { ts: now, len: (ch.words || 0) };
    window.xywx.snapSave({ bookId: w.id, chId: ch.id, title: ch.title || "", content: ch.content || "" });
  }catch(e){}
}
/* 进入章节时留一份基线：该章目录为空则生成第一份，已有同内容则跳过 */
function snapBaseline(ch){
  try{
    if(!ch || !ch.id || !window.xywx || !window.xywx.snapSave) return;
    var w = getEdWork();
    if(!w || !w.id) return;
    if(!stripTags(ch.content || "").replace(/\s/g, "").length) return;
    window.xywx.snapSave({ bookId: w.id, chId: ch.id, title: ch.title || "", content: ch.content || "" });
  }catch(e){}
}
/* ================= 章节历史（切换章节时自动留存） ================= */
function snapShot(prevChId){
  try{
    if(!prevChId || !window.xywx || !window.xywx.snapSave) return;
    var w = getEdWork();
    if(!w || !w.id) return;
    var ch = null;
    (w.vols || []).forEach(function(v){ (v.chapters || []).forEach(function(x){ if(x.id === prevChId) ch = x; }); });
    if(!ch) return;
    if(!stripTags(ch.content || "").replace(/\s/g, "").length) return;
    window.xywx.snapSave({ bookId: w.id, chId: ch.id, title: ch.title || "", content: ch.content || "" });
  }catch(e){}
}
function fmtSnapTime(ts){
  var d = new Date(ts);
  if(isNaN(d.getTime())) return "未知时间";
  function p(n){ return n < 10 ? "0" + n : "" + n; }
  var now = new Date();
  if(d.toDateString() === now.toDateString()) return "今天 " + p(d.getHours()) + ":" + p(d.getMinutes());
  return p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}
var histMask = document.getElementById("histMask");
var histItems = [], histPick = null;
function openHistory(){
  var w = getEdWork(), c = getEdChapter();
  if(!w || !c){ toast("先打开一" + UZ() + "再查看历史", true); return; }
  histPick = null;
  histMask.classList.add("show");
  document.getElementById("histChName").textContent = " · " + (c.title || "未命名" + UZD());
  document.getElementById("histList").innerHTML = '<div class="hist-empty">读取中…</div>';
  document.getElementById("histPrev").textContent = "选择左侧任一版本查看内容。";
  document.getElementById("histRestore").disabled = true;
  if(!window.xywx || !window.xywx.snapList){ document.getElementById("histList").innerHTML = '<div class="hist-empty">当前环境不支持</div>'; return; }
  window.xywx.snapList({ bookId: w.id, chId: c.id }).then(function(r){
    histItems = (r && r.items) || [];
    var box = document.getElementById("histList");
    if(!histItems.length){ box.innerHTML = '<div class="hist-empty">还没有历史版本。切到别的' + UZD() + '、或继续编辑后会自动留存。</div>'; return; }
    box.innerHTML = histItems.map(function(it, i){
      return '<div class="hist-item" data-i="' + i + '">' + fmtSnapTime(it.ts) + '<span>' + (it.words || 0).toLocaleString() + ' 字</span></div>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll(".hist-item"), function(el){
      el.addEventListener("click", function(){
        Array.prototype.forEach.call(box.querySelectorAll(".hist-item"), function(x){ x.classList.remove("on"); });
        el.classList.add("on");
        pickHistory(parseInt(el.getAttribute("data-i"), 10));
      });
    });
  });
}
function pickHistory(i){
  var it = histItems[i];
  var w = getEdWork(), c = getEdChapter();
  if(!it || !w || !c) return;
  window.xywx.snapRead({ bookId: w.id, chId: c.id, file: it.file }).then(function(r){
    if(!r || !r.ok){ toast("读取失败：" + ((r && r.error) || "未知"), true); return; }
    histPick = r;
    document.getElementById("histPrev").textContent = stripTags(r.content || "");
    document.getElementById("histRestore").disabled = false;
  });
}
document.getElementById("histClose").addEventListener("click", function(){ histMask.classList.remove("show"); });
histMask.addEventListener("click", function(e){ if(e.target === histMask) histMask.classList.remove("show"); });
document.getElementById("histRestore").addEventListener("click", function(){
  if(!histPick) return;
  var w = getEdWork(), c = getEdChapter();
  if(!w || !c) return;
  /* 先把当前内容也存一份，避免恢复后又后悔 */
  saveCurrent();
  if(window.xywx && window.xywx.snapSave){
    window.xywx.snapSave({ bookId: w.id, chId: c.id, title: c.title || "", content: c.content || "" });
  }
  c.content = histPick.content || "";
  c.__fmt = true;
  c.words = countText(stripTags(c.content));
  w.words = 0;
  w.vols.forEach(function(v){ v.chapters.forEach(function(x){ w.words += (x.words || 0); }); });
  persist();
  loadEdChapter();
  updateEdStatus();
  histMask.classList.remove("show");
  toast("已恢复到 " + fmtSnapTime(histPick.ts) + " 的版本");
});
document.getElementById("edHistory").addEventListener("click", openHistory);

/* ================= 全文搜索 ================= */
var searchMask = document.getElementById("searchMask");
var __searchResult = null;
function hlKw(text, kw){
  var e = esc(text || "");
  if(!kw) return e;
  var k = esc(kw).replace(/[.*+?^\${}()|[\]\\]/g, "\\$&");
  try{ return e.replace(new RegExp(k, "gi"), function(m){ return '<mark>' + m + '</mark>'; }); }catch(err){ return e; }
}
function openSearch(){
  searchMask.classList.add("show");
  setTimeout(function(){
    var i = document.getElementById("searchInput");
    if(i){ i.focus(); i.select(); }
  }, 80);
}
function doSearch(){
  var kw = document.getElementById("searchInput").value.trim();
  var box = document.getElementById("searchBody");
  if(!kw){ box.innerHTML = '<div class="search-empty">输入关键词再搜</div>'; return; }
  if(!window.xywx || !window.xywx.searchAll){ box.innerHTML = '<div class="search-empty">当前环境不支持搜索</div>'; return; }
  box.innerHTML = '<div class="search-empty">搜索中…</div>';
  window.xywx.searchAll(kw).then(function(r){
    __searchResult = r || { books: [], files: [] };
    var books = __searchResult.books || [], files = __searchResult.files || [];
    if(!books.length && !files.length){
      box.innerHTML = '<div class="search-empty">没找到「' + esc(kw) + '」</div>';
      return;
    }
    var html = "";
    if(books.length){
      html += '<div class="search-group">书稿 · ' + books.length + ' 处</div>';
      books.forEach(function(b, i){
        html += '<div class="search-item" data-bi="' + i + '"><b>《' + esc(b.bookTitle) + '》</b> ' +
          esc(b.volTitle || "") + ' · ' + esc(b.chTitle || "") + ' · ' + (b.hits || 1) + ' 处' +
          '<div class="search-snip">' + hlKw(b.snippet || "", kw) + '</div></div>';
      });
    }
    if(files.length){
      html += '<div class="search-group">素材库 · ' + files.length + ' 个文件</div>';
      files.forEach(function(f, i){
        html += '<div class="search-item" data-fi="' + i + '"><b>' + esc(f.name) + '</b> ' +
          '<span style="color:var(--ink-3);font-size:11.5px">' + esc(f.rel || "") + '</span>' +
          '<div class="search-snip">' + hlKw(f.snippet || "", kw) + '</div></div>';
      });
    }
    box.innerHTML = html;
    Array.prototype.forEach.call(box.querySelectorAll(".search-item"), function(el){
      el.addEventListener("click", function(){
        if(el.hasAttribute("data-bi")){
          jumpToChapter(__searchResult.books[parseInt(el.getAttribute("data-bi"), 10)]);
        } else {
          var f = __searchResult.files[parseInt(el.getAttribute("data-fi"), 10)];
          if(!f) return;
          if(window.xywx.openPath) window.xywx.openPath(f.path).then(function(rr){
            if(!rr || !rr.ok) toast("打不开这个文件", true);
          });
        }
      });
    });
  }).catch(function(){
    box.innerHTML = '<div class="search-empty">搜索失败，请重试</div>';
  });
}
function jumpToChapter(b){
  if(!b) return;
  searchMask.classList.remove("show");
  var arr = (works[b.type] || []);
  var idx = -1;
  for(var i = 0; i < arr.length; i++){ if(arr[i].id === b.bookId){ idx = i; break; } }
  if(idx < 0){ toast("这本作品已不存在", true); return; }
  openEditor(b.type, idx);
  setTimeout(function(){
    var w = getEdWork();
    if(!w) return;
    var hit = false;
    (w.vols || []).forEach(function(v){
      (v.chapters || []).forEach(function(c){ if(c.id === b.chId){ edVolId = v.id; edChapterId = c.id; hit = true; } });
    });
    if(!hit){ toast("这一" + UZ() + "可能已被删除", true); return; }
    renderEdChapters();
    loadEdChapter();
    var ta = document.getElementById("edContent");
    if(ta) ta.focus();
  }, 90);
}
document.getElementById("globalSearchBtn").addEventListener("click", openSearch);
document.getElementById("searchClose").addEventListener("click", function(){ searchMask.classList.remove("show"); });
searchMask.addEventListener("click", function(e){ if(e.target === searchMask) searchMask.classList.remove("show"); });
document.getElementById("searchGo").addEventListener("click", doSearch);
document.getElementById("searchInput").addEventListener("keydown", function(e){
  if(e.key === "Enter"){ e.preventDefault(); doSearch(); }
});
document.addEventListener("keydown", function(e){
  if((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "F" || e.key === "f")){
    e.preventDefault();
    openSearch();
  }
});

/* ================= 数据与备份 ================= */
var backupExportBtn = document.getElementById("backupExportBtn");
var backupImportBtn = document.getElementById("backupImportBtn");
if(backupExportBtn) backupExportBtn.addEventListener("click", function(){
  if(!window.xywx || !window.xywx.backupExport){ toast("当前环境不支持", true); return; }
  var btn = this, old = btn.textContent;
  btn.disabled = true;
  btn.textContent = "打包中…";
  window.xywx.backupExport().then(function(r){
    btn.disabled = false;
    btn.textContent = old;
    if(r && r.ok){
      var mb = Math.round((r.size || 0) / 1048576 * 10) / 10;
      toast("已导出：" + r.path + "\n共 " + r.entries + " 项，约 " + mb + " MB");
    } else if(!(r && r.error === "已取消")){
      toast("导出失败：" + ((r && r.error) || "未知错误"), true);
    }
  }).catch(function(){ btn.disabled = false; btn.textContent = old; toast("导出失败", true); });
});
if(backupImportBtn) backupImportBtn.addEventListener("click", function(){
  if(!window.xywx || !window.xywx.backupImport){ toast("当前环境不支持", true); return; }
  if(!window.confirm("恢复会覆盖当前全部书稿与设置（旧数据会自动备份一份 .bak）。\n\n确认继续？")) return;
  var btn = this;
  btn.disabled = true;
  window.xywx.backupImport().then(function(r){
    btn.disabled = false;
    if(r && r.ok){
      var ask = window.confirm("已恢复 " + r.entries + " 项数据。\n\n现在重启软件让新数据生效？");
      if(ask && window.xywx.appRelaunch) window.xywx.appRelaunch();
      else toast("数据已恢复，重启软件后生效");
    } else if(!(r && r.error === "已取消")){
      toast("恢复失败：" + ((r && r.error) || "未知错误"), true);
    }
  }).catch(function(){ btn.disabled = false; toast("恢复失败", true); });
});

/* ================= 真实码字统计（数据来自 main 进程 stats.json） ================= */
function statsDayKey(d){
  var x = d || new Date();
  var p = function(n){ return (n < 10 ? "0" : "") + n; };
  return x.getFullYear() + "-" + p(x.getMonth() + 1) + "-" + p(x.getDate());
}
function computeWeek(days, todayKey){
  var NAMES = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  var out = [];
  for(var i = 6; i >= 0; i--){
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    var k = statsDayKey(d);
    out.push({ d: i === 0 ? "今天" : NAMES[d.getDay()], v: days[k] || 0, key: k });
  }
  return out;
}
function weekOption(){
  return {
    grid:{left:8,right:16,top:22,bottom:6,containLabel:true},
    tooltip:{trigger:"axis",axisPointer:{type:"shadow"},backgroundColor:"#33312B",borderWidth:0,textStyle:{color:"#F5F2EA",fontSize:12}},
    xAxis:{type:"category",data:WEEK_DATA.map(function(d){return d.d;}),axisLine:{lineStyle:{color:"#D4CDB9"}},axisTick:{show:false},axisLabel:{color:"#7A7466",fontSize:12,interval:0}},
    yAxis:{type:"value",splitLine:{lineStyle:{color:"#EFEADD"}},axisLabel:{color:"#A39C8C",fontSize:11}},
    series:[{
      type:"bar",
      data:WEEK_DATA.map(function(d){return d.v;}),
      barWidth:22,
      itemStyle:{color:"#2F6F6A",borderRadius:[5,5,0,0]},
      emphasis:{itemStyle:{color:"#245551"}},
      label:{show:true,position:"top",color:"#7A7466",fontSize:11,formatter:function(p){ return p.value ? p.value : ""; }}
    }]
  };
}
function loadStatsData(){
  if(!window.xywx || !window.xywx.statsGet) return;
  window.xywx.statsGet().then(function(r){
    if(!r || !r.ok) return;
    statsCache.days = r.days || {};
    statsCache.target = r.target || 4000;
    statsCache.today = r.today || statsDayKey();
    try{ renderStats(); }catch(e){}
  }).catch(function(){});
}
function trackWords(delta){
  if(!delta || delta <= 0) return;
  statsPending += delta;
  if(statsTimer) clearTimeout(statsTimer);
  statsTimer = setTimeout(flushWords, 1200);
}
function flushWords(){
  if(statsTimer){ clearTimeout(statsTimer); statsTimer = null; }
  var n = statsPending;
  if(!n) return;
  statsPending = 0;
  var k = statsDayKey();
  statsCache.days[k] = (statsCache.days[k] || 0) + n;
  try{ renderStats(); }catch(e){}
  if(!window.xywx || !window.xywx.statsAdd) return;
  window.xywx.statsAdd(n).then(function(r){
    if(r && r.ok && typeof r.today === "number"){
      statsCache.days[k] = r.today;
      try{ renderStats(); }catch(e){}
    }
  }).catch(function(){});
}
window.addEventListener("beforeunload", function(){ flushWords(); });

document.getElementById("goalSave").addEventListener("click", function(){
  var v = parseInt(document.getElementById("goalInput").value, 10);
  if(isNaN(v) || v < 0) v = 0;
  if(!window.xywx || !window.xywx.statsSetTarget){ toast("当前版本不支持该设置"); return; }
  window.xywx.statsSetTarget(v).then(function(r){
    if(r && r.ok){
      statsCache.target = r.target;
      document.getElementById("goalInput").value = r.target;
      try{ renderStats(); }catch(e){}
      toast("今日目标已设为 " + r.target.toLocaleString() + " 字");
    }
  }).catch(function(){});
});

/* ================= 查找替换 ================= */
/* 命中上限，防止一本书里搜「的」把列表撑爆 */
var RP_LIMIT = 400;
var __rp = { find: "", cs: false, ranges: [], cur: -1, chId: "", items: [], listed: false };

function rpRange(){
  var el = document.querySelector('input[name="rpScope"]:checked');
  return el ? el.value : "chapter";
}
function rpNeedle(){
  return document.getElementById("rpFind").value || "";
}
function rpCaseSensitive(){
  var c = document.getElementById("rpCase");
  return !!(c && c.checked);
}
function countInHtml(html, find, cs){
  if(!find) return 0;
  var t = stripTags(html);
  var hay = cs ? t : t.toLowerCase();
  var needle = cs ? find : find.toLowerCase();
  var c = 0, i = hay.indexOf(needle);
  while(i >= 0){ c++; i = hay.indexOf(needle, i + find.length); }
  return c;
}
function replaceInHtml(html, find, rep, cs){
  var d = document.createElement("div");
  d.innerHTML = html || "";
  if(!find) return { html: d.innerHTML, count: 0 };
  var walker = document.createTreeWalker(d, NodeFilter.SHOW_TEXT, null);
  var nodes = [], node;
  while((node = walker.nextNode())) nodes.push(node);
  var needle = cs ? find : find.toLowerCase();
  var count = 0;
  nodes.forEach(function(nd){
    var t = nd.nodeValue || "";
    var hay = cs ? t : t.toLowerCase();
    var i = hay.indexOf(needle);
    if(i < 0) return;
    var out = "", from = 0, hit = 0;
    while(i >= 0){
      out += t.slice(from, i) + rep;
      from = i + find.length;
      hit++;
      i = hay.indexOf(needle, from);
    }
    out += t.slice(from);
    if(hit){ nd.nodeValue = out; count += hit; }
  });
  return { html: d.innerHTML, count: count };
}
function rpTargets(){
  var w = getEdWork();
  if(!w) return [];
  var out = [];
  if(rpRange() === "chapter"){
    var c = getEdChapter();
    if(c) out.push({ ch: c, vol: getEdVol() });
    return out;
  }
  (w.vols || []).forEach(function(v){
    (v.chapters || []).forEach(function(c){ out.push({ ch: c, vol: v }); });
  });
  return out;
}
/* 一章里的全部命中位置（纯文本偏移） */
function rpOffsets(text, find, cs){
  var out = [];
  if(!find || !text) return out;
  var hay = cs ? text : text.toLowerCase();
  var needle = cs ? find : find.toLowerCase();
  var i = hay.indexOf(needle);
  while(i >= 0 && out.length < RP_LIMIT){
    out.push(i);
    i = hay.indexOf(needle, i + needle.length);
  }
  return out;
}
/* 编辑器正文里的全部命中（Range，用于高亮和定位） */
function rpEditorRanges(find, cs){
  var el = document.getElementById("edContent");
  var out = [];
  if(!el || !find) return out;
  var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
  var node, map = [], pos = 0, all = "";
  while((node = walker.nextNode())){
    var t = node.nodeValue || "";
    if(!t) continue;
    map.push({ node: node, start: pos, text: t });
    all += t;
    pos += t.length;
  }
  rpOffsets(all, find, cs).forEach(function(off){
    var m = null;
    for(var i = map.length - 1; i >= 0; i--){ if(map[i].start <= off){ m = map[i]; break; } }
    if(!m) return;
    if(off + find.length > m.start + m.text.length) return;
    try{
      var rg = document.createRange();
      rg.setStart(m.node, off - m.start);
      rg.setEnd(m.node, off - m.start + find.length);
      out.push(rg);
    }catch(e){}
  });
  return out;
}
function rpClearHi(){
  try{
    if(window.CSS && CSS.highlights){
      CSS.highlights.delete("rp-all");
      CSS.highlights.delete("rp-cur");
    }
  }catch(e){}
}
function rpPaintHi(){
  rpClearHi();
  var st = __rp;
  if(!st.ranges.length) return;
  try{
    if(window.CSS && CSS.highlights && window.Highlight){
      /* 注意：Highlight 是 Set 子类，只能用构造 + add，不能 apply */
      var all = new Highlight();
      st.ranges.forEach(function(r){ try{ all.add(r); }catch(e){ } });
      CSS.highlights.set("rp-all", all);
      if(st.cur >= 0 && st.ranges[st.cur]){
        var one = new Highlight();
        one.add(st.ranges[st.cur]);
        CSS.highlights.set("rp-cur", one);
      }
    }
  }catch(e){ console.log("rpPaintHi fail", e && e.message); }
}
/* 把某个命中滚到编辑器中间 */
function rpScrollToRange(rg){
  var box = document.getElementById("edContent");
  if(!box || !rg) return;
  var r = null;
  try{ r = rg.getBoundingClientRect(); }catch(e){ return; }
  if(!r) return;
  var br = box.getBoundingClientRect();
  var top = r.top - br.top + box.scrollTop;
  box.scrollTop = Math.max(0, top - box.clientHeight / 2 + r.height / 2);
}
function rpSelectRange(rg){
  if(!rg) return;
  try{
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(rg);
  }catch(e){}
  rpScrollToRange(rg);
}
/* 绑定当前章的命中：算出全部 Range、全部高亮，并可指定选中第几处 */
function rpBindEditor(find, cs, selectIdx){
  var st = __rp;
  st.find = find;
  st.cs = cs;
  st.chId = edChapterId;
  st.ranges = rpEditorRanges(find, cs);
  st.cur = (typeof selectIdx === "number" && selectIdx >= 0 && selectIdx < st.ranges.length) ? selectIdx : -1;
  rpPaintHi();
  if(st.cur >= 0) rpSelectRange(st.ranges[st.cur]);
  return st.ranges.length;
}
/* 命中行的小上下文 */
function rpSnip(text, off, len){
  var from = Math.max(0, off - 16), to = Math.min(text.length, off + len + 22);
  return {
    pre: (from > 0 ? "…" : "") + text.slice(from, off),
    hit: text.slice(off, off + len),
    post: text.slice(off + len, to) + (to < text.length ? "…" : "")
  };
}
function rpEsc(s){ return esc(String(s || "")); }
/* 算出整份清单（不渲染） */
function rpCollect(){
  var find = rpNeedle(), cs = rpCaseSensitive();
  var groups = [], total = 0, capped = false;
  rpTargets().forEach(function(t){
    var text = stripTags(t.ch.content || "");
    var offs = rpOffsets(text, find, cs);
    if(!offs.length) return;
    var items = [];
    offs.forEach(function(off){
      if(total >= RP_LIMIT){ capped = true; return; }
      items.push({ ch: t.ch, vol: t.vol, occ: items.length, off: off, text: text });
      total++;
    });
    if(items.length) groups.push({ ch: t.ch, vol: t.vol, items: items, n: offs.length });
  });
  return { find: find, cs: cs, groups: groups, total: total, capped: capped, flat: (function(){
    var f = [];
    groups.forEach(function(g){ g.items.forEach(function(it){ f.push(it); }); });
    return f;
  })() };
}
function rpScan(){
  var find = rpNeedle();
  var sum = document.getElementById("rpSum");
  var list = document.getElementById("rpList");
  document.getElementById("rpDo").disabled = true;
  __rp.items = [];
  __rp.listed = false;
  rpBarHide();
  rpClearHi();
  if(!find){
    sum.textContent = "先输入要查找的文字。";
    list.className = "rp-list";
    list.innerHTML = "";
    return 0;
  }
  var r = rpCollect();
  if(!r.total){
    sum.textContent = "没有找到「" + find + "」。" + (rpRange() === "chapter" ? "可以切到「整本书」再查一次。" : "");
    list.className = "rp-list on";
    list.innerHTML = '<div class="rp-empty">没有命中</div>';
    rpClearHi();
    return 0;
  }
  __rp.items = r.flat;
  __rp.listed = true;
  __rp.find = find;
  __rp.cs = r.cs;
  sum.textContent = r.total + " 处命中，点任意一条直接跳到那一句" +
    (r.capped ? "（只列出前 " + RP_LIMIT + " 处，可缩小范围再查）" : "") +
    "；点「全部替换」会替换" + (rpRange() === "chapter" ? "本章全部" : "全书全部") + "。";
  var html = "", lastCh = null;
  r.groups.forEach(function(g){
    if(rpRange() === "book"){
      html += '<div class="rp-ch"><b>' + rpEsc(g.ch.title || "未命名" + UZD()) + '</b><em>' + g.n + ' 处</em></div>';
    }
    g.items.forEach(function(it){
      var s = rpSnip(it.text, it.off, find.length);
      html += '<div class="rp-item" data-ch="' + rpEsc(it.ch.id) + '" data-occ="' + it.occ + '">' +
        '<em class="rp-no">第' + (it.occ + 1) + '处</em>' +
        '<span>' + rpEsc(s.pre) + '<mark>' + rpEsc(s.hit) + '</mark>' + rpEsc(s.post) + '</span></div>';
    });
  });
  list.className = "rp-list on";
  list.innerHTML = html;
  document.getElementById("rpDo").disabled = false;
  /* 当前章：直接把命中全部标出来，边看边点 */
  if(rpRange() === "chapter") rpBindEditor(find, r.cs, -1);
  return r.total;
}
function openReplace(){
  saveCurrent();
  document.getElementById("replaceMask").classList.add("show");
  document.getElementById("rpSum").textContent = "输入文字后点「检查命中」，会把每一处都列出来。";
  document.getElementById("rpList").className = "rp-list";
  document.getElementById("rpList").innerHTML = "";
  document.getElementById("rpDo").disabled = true;
  __rp.listed = false;
  rpBarHide();
  try{ if(document.activeElement && document.activeElement.blur) document.activeElement.blur(); }catch(e0){}
  setTimeout(function(){ var f = document.getElementById("rpFind"); if(f){ f.focus(); f.select(); } }, 60);
  setTimeout(function(){ var f = document.getElementById("rpFind"); if(f && document.activeElement !== f){ f.focus(); f.select(); } }, 220);
}
function closeReplace(){
  document.getElementById("replaceMask").classList.remove("show");
}
/* 底部悬浮条：显示第几处，可前后翻 */
function rpBarShow(){
  var bar = document.getElementById("rpBar");
  if(!bar) return;
  var n = __rp.ranges.length;
  if(!n){ rpBarHide(); return; }
  bar.classList.add("on");
  document.getElementById("rpBarPos").textContent = "第 " + (__rp.cur + 1) + " / " + n + " 处";
}
function rpBarHide(){
  var bar = document.getElementById("rpBar");
  if(bar) bar.classList.remove("on");
}
function rpStep(dir){
  var st = __rp;
  if(!st.find) return;
  if(st.chId !== edChapterId || !st.ranges.length){
    var cnt = rpBindEditor(st.find, st.cs, -1);
    if(!cnt){ rpBarHide(); toast("这一" + UZ() + "里没有「" + st.find + "」了"); return; }
  }
  var n = st.ranges.length;
  st.cur = (st.cur + dir + n) % n;
  rpPaintHi();
  rpSelectRange(st.ranges[st.cur]);
  rpBarShow();
}
/* 点清单某一条：切章 → 高亮全部 → 选中这一处 */
function rpJumpTo(chId, occ){
  var w = getEdWork();
  if(!w || !chId) return false;
  var find = __rp.find || rpNeedle();
  var cs = __rp.cs;
  if(!find) return false;
  var vol = null, ch = null;
  (w.vols || []).forEach(function(v){
    (v.chapters || []).forEach(function(c){ if(c.id === chId){ vol = v; ch = c; } });
  });
  if(!ch){ toast("这一" + UZ() + "已经不在书里了"); return false; }
  if(chId !== edChapterId){
    var prev = edChapterId;
    saveCurrent();
    snapShot(prev);
    edVolId = vol.id;
    edChapterId = ch.id;
    edRelMode = !!(vol && (vol.isRel || /作品相关/.test(String(vol.title || ""))));
    renderEdChapters();
    loadEdChapter();
  }
  closeReplace();
  var n = rpBindEditor(find, cs, occ || 0);
  if(!n){ setTimeout(function(){ rpBindEditor(find, cs, occ || 0); rpBarShow(); }, 60); }
  rpBarShow();
  return true;
}
(function(){
  var list = document.getElementById("rpList");
  if(!list) return;
  list.addEventListener("click", function(e){
    var it = e.target && e.target.closest ? e.target.closest(".rp-item") : null;
    if(!it) return;
    rpJumpTo(it.getAttribute("data-ch"), parseInt(it.getAttribute("data-occ"), 10) || 0);
  });
  var bar = document.getElementById("rpBar");
  if(bar){
    bar.addEventListener("click", function(e){
      var b = e.target && e.target.closest ? e.target.closest("button") : null;
      if(!b) return;
      var k = b.getAttribute("data-act");
      if(k === "prev") rpStep(-1);
      else if(k === "next") rpStep(1);
      else if(k === "close"){ rpBarHide(); rpClearHi(); }
    });
  }
})();
/* 快捷键：Ctrl+F 查找、Ctrl+H 替换、F3 下一处、Shift+F3 上一处、Esc 关闭 */
document.addEventListener("keydown", function(e){
  var k = (e.key || "").toLowerCase();
  var mask = document.getElementById("replaceMask");
  var open = !!(mask && mask.classList.contains("show"));
  if((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === "f"){
    e.preventDefault();
    if(!open) openReplace();
    var f = document.getElementById("rpFind");
    if(f){ f.focus(); f.select(); }
    return;
  }
  if((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === "h"){
    e.preventDefault();
    if(!open) openReplace();
    var r = document.getElementById("rpRep");
    if(r){ r.focus(); r.select(); }
    return;
  }
  if(k === "f3"){
    if(!__rp.find) return;
    e.preventDefault();
    rpStep(e.shiftKey ? -1 : 1);
    return;
  }
  if(k === "escape"){
    if(open){ e.preventDefault(); closeReplace(); return; }
    var bar = document.getElementById("rpBar");
    if(bar && bar.classList.contains("on")){ e.preventDefault(); rpBarHide(); rpClearHi(); }
  }
}, true);
function rpDoReplace(){
  var find = rpNeedle(), rep = document.getElementById("rpRep").value || "";
  if(!find){ toast("先输入要查找的文字"); return; }
  var cs = rpCaseSensitive();
  var targets = rpTargets();
  var total = 0, chs = 0;
  targets.forEach(function(t){
    var r = replaceInHtml(t.ch.content || "", find, rep, cs);
    if(!r.count) return;
    t.ch.content = r.html;
    t.ch.words = countText(stripTags(t.ch.content));
    t.ch.__fmt = true;
    total += r.count;
    chs++;
  });
  if(!total){ toast("没有命中，未做改动"); return; }
  var w = getEdWork();
  if(w){
    w.words = 0;
    w.vols.forEach(function(v){ (v.chapters || []).forEach(function(c){ w.words += (c.words || 0); }); });
  }
  persist();
  renderEdChapters();
  updateEdStatus();
  try{ loadEdChapter(); }catch(e){}
  closeReplace();
  rpBarHide();
  rpClearHi();
  __rp.listed = false;
  __rp.ranges = [];
  toast("已替换 " + total + " 处，涉及 " + chs + " " + UZ());
}
document.getElementById("edReplace").addEventListener("click", openReplace);
document.getElementById("rpClose").addEventListener("click", closeReplace);
document.getElementById("replaceMask").addEventListener("click", function(e){ if(e.target === this) closeReplace(); });
document.getElementById("rpScan").addEventListener("click", rpScan);
document.getElementById("rpDo").addEventListener("click", rpDoReplace);
document.getElementById("rpFind").addEventListener("keydown", function(e){
  if(e.key !== "Enter") return;
  e.preventDefault();
  if(!__rp.listed || __rp.find !== rpNeedle()){ rpScan(); rpJumpTo(__rp.items.length ? __rp.items[0].ch.id : "", 0); return; }
  var st = __rp;
  if(st.chId !== edChapterId || !st.ranges.length){ rpBindEditor(st.find, st.cs, -1); }
  var n = st.ranges.length;
  if(!n) return;
  st.cur = (st.cur + (e.shiftKey ? -1 : 1) + n) % n;
  rpPaintHi();
  rpSelectRange(st.ranges[st.cur]);
  closeReplace();
  rpBarShow();
});
document.getElementById("rpList").addEventListener("keydown", function(e){ if(e.key === "Enter") e.preventDefault(); });

/* ===== 自报字数校对弹窗 ===== */
function scOpenCheck(){
  var w = getEdWork();
  if(!w){ toast("先打开一本书"); return; }
  saveCurrent();
  var rows = scScanBook(w);
  var mask = document.getElementById("fixMask");
  var list = document.getElementById("fixList");
  var sum = document.getElementById("fixSum");
  if(!mask || !list) return;
  mask.classList.add("show");
  if(!rows.length){
    sum.textContent = "没查出数字对不上的句子。";
    list.innerHTML = '<div class="rp-empty">没有需要修改的地方</div>';
    document.getElementById("fixDo").disabled = true;
    document.getElementById("fixDo").setAttribute("data-n", "0");
    return;
  }
  var total = 0;
  var html = "";
  rows.forEach(function(r){
    html += '<div class="rp-ch"><b>' + esc(r.ch.title || "未命名" + UZD()) + '</b><em>' + r.fixes.length + ' 处</em></div>';
    r.fixes.forEach(function(f){
      total++;
      html += '<div class="rp-item"><span>' + esc(f.before) + '　→　<mark>' + esc(f.after) + '</mark></span></div>';
    });
  });
  sum.textContent = "查出 " + total + " 处数字对不上，确认后点「全部修正」。";
  list.className = "rp-list on";
  list.innerHTML = html;
  document.getElementById("fixDo").disabled = false;
  document.getElementById("fixDo").setAttribute("data-n", String(total));
  window.__scRows = rows;
}
function scCloseCheck(){
  var mask = document.getElementById("fixMask");
  if(mask) mask.classList.remove("show");
  window.__scRows = null;
}
function scApplyCheck(){
  var rows = window.__scRows || [];
  if(!rows.length){ toast("没有需要修改的地方"); scCloseCheck(); return; }
  var total = 0;
  rows.forEach(function(r){
    r.ch.content = r.after;
    r.ch.words = countText(stripTags(r.ch.content));
    r.ch.__fmt = true;
    total += r.fixes.length;
    r.fixes.forEach(function(f){
      try{ scLog(f.before, f.after, r.ch.title); }catch(e){ }
    });
  });
  var w = getEdWork();
  if(w){
    w.words = 0;
    w.vols.forEach(function(v){ (v.chapters || []).forEach(function(c){ w.words += (c.words || 0); }); });
  }
  persist();
  scCloseCheck();
  try{ renderEdChapters(); loadEdChapter(); }catch(e2){}
  toast("已修正 " + total + " 处");
}
/* 记一份校对流水，方便回头核对（存在设置里） */
function scLog(before, after, chTitle){
  try{
    if(!works.settings) works.settings = {};
    if(!Array.isArray(works.settings.scLog)) works.settings.scLog = [];
    works.settings.scLog.unshift({ t: Date.now(), ch: String(chTitle || ""), before: before, after: after });
    if(works.settings.scLog.length > 300) works.settings.scLog.length = 300;
  }catch(e){}
}
(function(){
  var btn = document.getElementById("scCheckBtn");
  if(btn) btn.addEventListener("click", function(){ try{ settingsMask.classList.remove("show"); }catch(e){} scOpenCheck(); });
  var c = document.getElementById("fixClose");
  if(c) c.addEventListener("click", scCloseCheck);
  var d = document.getElementById("fixDo");
  if(d) d.addEventListener("click", scApplyCheck);
  var mask = document.getElementById("fixMask");
  if(mask) mask.addEventListener("click", function(e){ if(e.target === mask) scCloseCheck(); });
})();

/* ================= 导出 Word ================= */
function htmlToPlain(html){
  var s = String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|blockquote|tr)>/gi, "\n");
  var d = document.createElement("div");
  d.innerHTML = s;
  var t = d.textContent || "";
  return t.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
document.getElementById("edExportWord").addEventListener("click", async function(){
  var w = getEdWork();
  if(!w || !Array.isArray(w.vols)){ toast("当前没有可导出的书籍"); return; }
  saveCurrent();
  var chapters = [];
  w.vols.forEach(function(v){
    (v.chapters || []).forEach(function(c){
      chapters.push({ title: (c.title || "未命名" + UZD()), text: htmlToPlain(c.content || "") });
    });
  });
  if(!chapters.length){ toast("这本书还没有" + UZD() + "内容"); return; }
  if(!window.xywx || !window.xywx.exportWord){ toast("当前版本不支持导出 Word"); return; }
  var r = await window.xywx.exportWord({ title: "《" + w.title + "》", fileName: w.title + "（Word）", chapters: chapters });
  if(r && r.ok){ toast("已导出 Word：\n" + r.path); }
  else if(r && r.error && r.error !== "已取消"){ toast("导出失败：" + r.error); }
});

/* 启动后拉取真实统计 */
setTimeout(loadStatsData, 400);

/* ===== 打赏作者入口 ===== */
(function(){
  function bindReward(){
  var entry = document.getElementById("rewardEntry");
  var mask = document.getElementById("rewardMask");
  var closeBtn = document.getElementById("rewardClose");
  if(entry && mask){
    entry.addEventListener("click", function(){ mask.classList.add("show"); });
    mask.addEventListener("click", function(e){ if(e.target === mask) mask.classList.remove("show"); });
  }
  if(closeBtn && mask){ closeBtn.addEventListener("click", function(){ mask.classList.remove("show"); }); }
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape" && mask && mask.classList.contains("show")) mask.classList.remove("show");
  });
  }
  if(document.readyState === "loading"){ document.addEventListener("DOMContentLoaded", bindReward); }
  else { bindReward(); }
})();

/* 软件打开后自动在后台学习（不阻塞界面，素材有改动才重学） */
(function(){
  function boot(){
    setTimeout(function(){ autoLearnRun({}); }, 9000);
  }
  if(document.readyState === "loading"){ document.addEventListener("DOMContentLoaded", boot); } else { boot(); }
})();
