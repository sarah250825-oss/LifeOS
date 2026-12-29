/*
 * app.js —— 应用外壳：本地存储、数据读写 API、路由、顶栏（搜索 / 快速新增 / 主题 / 备份状态）
 *
 * 各页面在 views/*.js 里，通过 LifeApp.registerView 注册；
 * 纯逻辑（日期、校验、统计、合并……）都在 core.js。
 */
(function () {
  'use strict';

  var C = window.LifeCore;
  var UI = window.LifeUI;
  var el = UI.el;
  var $ = UI.$;

  // ───────────── 常量与状态 ─────────────

  var KEY = 'lifeos.db'; // 整个数据库存成一个键，读写都是原子的
  var THEME_KEY = 'lifeos.theme';
  var CORRUPT_PREFIX = 'lifeos.corrupt.'; // 读取失败时，把原始内容另存到这类键，避免被覆盖
  var SAVE_DELAY = 500; // 输入停顿多久后自动保存（毫秒）

  var NAV = [
    { key: 'command', label: '指挥中心', glyph: '◎' },
    { key: 'strategy', label: '战略中心', glyph: '◈' },
    { key: 'review', label: '复盘中心', glyph: '↻' },
    { key: 'settings', label: '设置与数据', glyph: '≡' }
  ];

  var db;
  var todayCache;
  var storageOk = true; // localStorage 是否可用
  var readOnly = false; // 本机数据来自更新版本时进入只读，防止旧版本把新数据写坏
  var corruptKey = ''; // 读取失败时另存的键名
  var dirty = false;
  var saveTimer = null;
  var statusTimer = null;
  var persistAsked = false;
  var views = {};
  var current = { view: 'command', tab: '' };

  // ───────────── 本地存储 ─────────────

  function probeStorage() {
    try {
      localStorage.setItem('lifeos.probe', '1');
      localStorage.removeItem('lifeos.probe');
      return true;
    } catch (e) {
      return false;
    }
  }

  function findCorruptKey() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(CORRUPT_PREFIX) === 0) return k;
      }
    } catch (e) {
      /* 忽略 */
    }
    return '';
  }

  function loadDb() {
    var fresh = C.createEmptyDb(Date.now());
    if (!storageOk) return fresh;

    var raw = null;
    try {
      raw = localStorage.getItem(KEY);
    } catch (e) {
      storageOk = false;
      return fresh;
    }
    if (raw === null) return fresh;

    var res = C.parseBackup(raw);
    if (res.ok) return res.db;
    if (res.newer) {
      readOnly = true;
      return fresh;
    }
    // 内容损坏：先原样另存一份，再用空库继续，绝不直接覆盖
    try {
      var k = CORRUPT_PREFIX + Date.now();
      localStorage.setItem(k, raw);
      corruptKey = k;
    } catch (e) {
      /* 空间不足时也只能放弃另存 */
    }
    return fresh;
  }

  function setStatus(kind, text) {
    var s = $('save-status');
    clearTimeout(statusTimer);
    s.className = 'save-status' + (kind ? ' is-' + kind : '');
    var labels = { saving: '保存中…', saved: '已保存', error: '保存失败，请先导出备份' };
    s.textContent = text || labels[kind] || '';
    if (kind === 'saved') {
      statusTimer = setTimeout(function () {
        setStatus('');
      }, 2200);
    }
  }

  function requestPersist() {
    if (persistAsked) return;
    persistAsked = true;
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(function () {});
    }
  }

  /** 立即写入存储。成功返回 true。 */
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!dirty) return true;
    if (readOnly || !storageOk) {
      setStatus('error', '未保存');
      return false;
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
      dirty = false;
      setStatus('saved');
      requestPersist();
      return true;
    } catch (e) {
      setStatus('error');
      return false;
    }
  }

  function scheduleSave() {
    dirty = true;
    setStatus('saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  // ───────────── 数据读写 API（供各页面使用） ─────────────

  /** 取某天的记录；不存在则创建（只有真正修改时才会走到这里）。 */
  function ensureDay(date) {
    if (!db.days[date]) db.days[date] = C.emptyDay(date);
    return db.days[date];
  }

  function ensureWeek(key) {
    if (!db.weeks[key]) db.weeks[key] = C.emptyWeek(key);
    return db.weeks[key];
  }

  /** 记录被修改：更新修改时间（合并导入时据此判断谁更新）并安排保存。 */
  function changed(record) {
    record.updatedAt = Date.now();
    scheduleSave();
    refreshBackupChip();
  }

  /** 同 changed，但立刻写入存储（用于弹窗保存这类一次性操作）。 */
  function commit(record) {
    record.updatedAt = Date.now();
    dirty = true;
    saveNow();
    refreshBackupChip();
  }

  /** 数据本身没有某条「记录」被改（比如更新了 meta），但需要立刻落盘并刷新顶栏。 */
  function persist() {
    dirty = true;
    var ok = saveNow();
    refreshChrome();
    return ok;
  }

  /** 加一条今日关键行动。返回 { ok, reason }。 */
  function addTopAction(date, text, goalId) {
    text = String(text || '').trim();
    if (!text) return { ok: false, reason: '请先写下这件事。' };
    var day = ensureDay(date);
    if (day.top3.length >= 3) return { ok: false, reason: '关键行动已满 3 条，先把它们做完。' };
    day.top3.push({ text: text.slice(0, C.LIMITS.short), done: false, goalId: goalId || '' });
    changed(day);
    return { ok: true };
  }

  /** 用新的整库替换当前数据并立即保存（导入、清空用）。 */
  function replaceDb(next) {
    db = next;
    dirty = true;
    var ok = saveNow();
    refreshChrome();
    rerender();
    return ok;
  }

  function clearAll() {
    clearTimeout(saveTimer);
    dirty = false;
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('lifeos.') === 0 && k !== THEME_KEY) keys.push(k);
      }
      keys.forEach(function (k) {
        localStorage.removeItem(k);
      });
    } catch (e) {
      /* 忽略 */
    }
    db = C.createEmptyDb(Date.now());
    readOnly = false;
    corruptKey = '';
    refreshChrome();
    rerender();
  }

  // ───────────── 提示条、备份状态 ─────────────

  function renderBanners() {
    var box = $('banners');
    box.replaceChildren();

    function add(kind, text, actionLabel, action) {
      var kids = [el('span', { text: text })];
      if (actionLabel) kids.push(el('button', { type: 'button', class: 'btn btn-small', text: actionLabel, onclick: action }));
      box.append(el('div', { class: 'banner banner-' + kind, role: 'alert' }, kids));
    }

    if (!storageOk) add('error', '浏览器禁用了本地存储（可能是无痕模式），记录无法保存。请换用普通窗口打开。');
    if (readOnly) add('error', '这台设备上的数据来自更新版本的系统。为避免损坏，当前为只读，请刷新页面获取最新版本。');
    if (corruptKey) add('warn', '上次读取本地数据时发现内容损坏，已把原始内容另存在浏览器中（' + corruptKey + '），没有被覆盖。');
    var days = C.daysSinceBackup(db);
    if (!readOnly && days >= C.BACKUP_REMIND_DAYS) {
      add('warn', '已经 ' + days + ' 天没有备份了。浏览器清理数据就会丢失记录。', '去备份', function () {
        navigate('settings');
      });
    }
  }

  function refreshBackupChip() {
    var chip = $('backup-chip');
    var has = C.hasAnyData(db);
    var text = '仅保存在此设备';
    var warn = false;
    if (has) {
      if (!db.meta.lastExportAt) {
        text += ' · 尚未备份';
        warn = true;
      } else {
        var days = Math.floor((Date.now() - db.meta.lastExportAt) / 86400000);
        text += days <= 0 ? ' · 今天已备份' : ' · ' + days + ' 天前备份';
        warn = days >= C.BACKUP_REMIND_DAYS;
      }
    }
    chip.textContent = text;
    chip.classList.toggle('is-warn', warn);
  }

  function refreshChrome() {
    renderBanners();
    refreshBackupChip();
  }

  var toastTimer = null;
  function toast(text) {
    var t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.hidden = true;
    }, 2600);
  }

  // ───────────── 路由 ─────────────

  function parseHash() {
    var parts = location.hash.replace(/^#\/?/, '').split('/');
    var view = views[parts[0]] ? parts[0] : 'command';
    return { view: view, tab: parts[1] || '' };
  }

  function navigate(path) {
    var h = '#/' + path;
    if (location.hash === h) renderRoute(false);
    else location.hash = h;
  }

  function renderRoute(keepScroll) {
    var route = parseHash();
    current = route;
    var def = views[route.view];
    var page = $('page');
    var y = window.scrollY;
    page.replaceChildren();
    def.render(page, route);

    if (readOnly) {
      page.querySelectorAll('input, textarea, select, button').forEach(function (n) {
        n.disabled = true;
      });
    }
    $('page-title').textContent = def.title;
    document.title = def.title + ' · 人生管理系统';
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      a.setAttribute('aria-current', a.getAttribute('data-nav') === route.view ? 'page' : 'false');
    });
    window.scrollTo(0, keepScroll ? y : 0);
  }

  function rerender() {
    renderRoute(true);
  }

  function registerView(name, def) {
    views[name] = def;
  }

  // ───────────── 全局搜索、快速新增 ─────────────

  var TYPE_LABEL = { goal: '目标', decision: '决策', day: '记录' };

  /** 关闭并立刻移除弹窗（不等异步的 close 事件，避免旧弹窗残留）。 */
  function closeAndRemove(dlg) {
    if (dlg.open) dlg.close();
    dlg.remove();
  }

  function openSearch() {
    if (document.querySelector('.dialog-search')) return;
    var input = el('input', { type: 'search', class: 'field', id: 'search-input', placeholder: '搜索目标、决策、每日记录…', autocomplete: 'off', 'aria-label': '全局搜索' });
    var list = el('ul', { class: 'search-list' });
    var dlg = el('dialog', { class: 'dialog dialog-wide dialog-search', 'aria-label': '全局搜索' }, [
      input,
      list,
      el('div', { class: 'dialog-actions' }, [el('button', { type: 'button', class: 'btn btn-ghost', text: '关闭', onclick: function () { closeAndRemove(dlg); } })])
    ]);

    function renderResults() {
      list.replaceChildren();
      var q = input.value.trim();
      if (!q) return;
      var hits = C.search(db, q);
      if (!hits.length) {
        list.append(el('li', { class: 'muted', text: '没有找到相关内容。' }));
        return;
      }
      hits.forEach(function (h) {
        list.append(
          el('li', null, [
            el(
              'button',
              {
                type: 'button',
                class: 'search-item',
                onclick: function () {
                  closeAndRemove(dlg);
                  openResult(h);
                }
              },
              [
                el('span', { class: 'search-head' }, [UI.tag(TYPE_LABEL[h.type]), el('strong', { text: h.title })]),
                el('span', { class: 'muted', text: h.snippet })
              ]
            )
          ])
        );
      });
    }

    input.addEventListener('input', renderResults);
    dlg.addEventListener('close', function () {
      dlg.remove();
    });
    document.body.append(dlg);
    dlg.showModal();
    input.focus();
  }

  function openResult(h) {
    if (h.type === 'goal' && App.actions.openGoal) App.actions.openGoal(h.id);
    else if (h.type === 'decision' && App.actions.openDecision) App.actions.openDecision(h.id);
    else if (h.type === 'day' && App.actions.openDay) App.actions.openDay(h.id);
  }

  function openQuickAdd() {
    var dlg;
    function item(label, hint, fn) {
      return el(
        'button',
        {
          type: 'button',
          class: 'quick-item',
          onclick: function () {
            closeAndRemove(dlg);
            fn();
          }
        },
        [el('strong', { text: label }), el('span', { class: 'muted', text: hint })]
      );
    }
    dlg = el('dialog', { class: 'dialog', 'aria-label': '快速新增' }, [
      el('h3', { text: '快速新增' }),
      el('div', { class: 'quick-list' }, [
        item('今日关键行动', '加到今天的三个关键行动里', quickAction),
        item('目标', '年度 / 季度 / 月度目标', function () {
          if (App.actions.openGoal) App.actions.openGoal();
        }),
        item('决策', '记下一个重要决定，到期再复盘', function () {
          if (App.actions.openDecision) App.actions.openDecision();
        }),
        item('今晚复盘', '打开今天的复盘', function () {
          if (App.actions.openDay) App.actions.openDay(todayCache, 'sec-evening');
        })
      ]),
      el('div', { class: 'dialog-actions' }, [el('button', { type: 'button', class: 'btn btn-ghost', text: '关闭', onclick: function () { closeAndRemove(dlg); } })])
    ]);
    dlg.addEventListener('close', function () {
      dlg.remove();
    });
    document.body.append(dlg);
    dlg.showModal();
  }

  /** 目标下拉：不关联 + 进行中的目标（当前值即使不在其中也保留） */
  function goalSelect(id, value) {
    var s = el('select', { class: 'field goal-select', id: id, 'aria-label': '关联目标' });
    s.append(el('option', { value: '', text: '不关联目标' }));
    var seen = false;
    C.listGoals(db).forEach(function (g) {
      if (g.status !== 'active' && g.id !== value) return;
      s.append(el('option', { value: g.id, text: g.title }));
      if (g.id === value) seen = true;
    });
    if (value && !seen) s.append(el('option', { value: value, text: '（目标已删除）' }));
    s.value = value || '';
    return s;
  }

  function quickAction() {
    var text = el('input', { type: 'text', class: 'field', id: 'qa-text', maxlength: C.LIMITS.short, placeholder: '这件事是什么？' });
    var goal = goalSelect('qa-goal', '');
    UI.formDialog({
      title: '新增今日关键行动',
      submitLabel: '添加',
      body: [UI.row('关键行动', text), UI.row('关联目标', goal)],
      onSubmit: function () {
        var r = addTopAction(todayCache, text.value, goal.value);
        if (!r.ok) return r.reason;
        saveNow();
        toast('已加入今日关键行动');
        rerender();
      }
    });
  }

  // ───────────── 主题 ─────────────

  function applyTheme(t) {
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
  }

  function isDark() {
    var t = document.documentElement.getAttribute('data-theme');
    if (t) return t === 'dark';
    return !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function toggleTheme() {
    var next = isDark() ? 'light' : 'dark';
    applyTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch (e) {
      /* 忽略 */
    }
  }

  // ───────────── 跨天、多标签同步 ─────────────

  function typingNow() {
    var a = document.activeElement;
    return !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT'));
  }

  /** 每分钟检查一次是否跨过了凌晨 4 点，自动翻到新的一天。 */
  function checkRollover() {
    var t = C.logicalToday();
    if (t === todayCache) return;
    if (typingNow()) return; // 正在输入，下次再翻
    saveNow();
    todayCache = t;
    refreshChrome();
    rerender();
  }

  // ───────────── 外壳搭建与启动 ─────────────

  function buildChrome() {
    var side = $('nav');
    var bottom = $('bottom-nav');
    NAV.forEach(function (n) {
      side.append(
        el('a', { class: 'nav-item', href: '#/' + n.key, 'data-nav': n.key }, [el('span', { class: 'nav-glyph', 'aria-hidden': 'true', text: n.glyph }), el('span', { text: n.label })])
      );
      bottom.append(
        el('a', { class: 'bottom-item', href: '#/' + n.key, 'data-nav': n.key }, [el('span', { class: 'nav-glyph', 'aria-hidden': 'true', text: n.glyph }), el('span', { text: n.label })])
      );
    });

    $('btn-search').addEventListener('click', openSearch);
    $('btn-quick').addEventListener('click', openQuickAdd);
    $('btn-theme').addEventListener('click', toggleTheme);

    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openSearch();
      }
    });
    window.addEventListener('hashchange', function () {
      saveNow();
      renderRoute(false);
    });

    // 切走页面、关闭标签前，把没写入的内容写入
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') saveNow();
      else checkRollover();
    });
    window.addEventListener('pagehide', saveNow);

    // 另一个标签页改了数据：同步过来，避免互相覆盖
    window.addEventListener('storage', function (e) {
      if (e.key !== KEY && e.key !== null) return;
      if (dirty) return;
      db = loadDb();
      refreshChrome();
      if (!typingNow()) rerender();
    });

    setInterval(checkRollover, 60 * 1000);
  }

  function start() {
    storageOk = probeStorage();
    db = loadDb();
    corruptKey = corruptKey || findCorruptKey();
    todayCache = C.logicalToday();

    buildChrome();
    refreshChrome();
    renderRoute(false);

    // 离线可用 + 可安装到手机主屏幕。file:// 下不支持 Service Worker，直接跳过。
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }

  var App = (window.LifeApp = {
    C: C,
    UI: UI,
    actions: {}, // 各页面把「打开某个弹窗 / 某一天」登记在这里，供搜索、快速新增调用
    workEnabled: function () {
      try { return localStorage.getItem('lifeos.work') === '1'; }
      catch (e) { return false; }
    },
    toggleWork: function () {
      try { localStorage.setItem('lifeos.work', App.workEnabled() ? '0' : '1'); }
      catch (e) { return false; }
      rerender();
      return true;
    },
    saveWorkReview: function (draft) {
      if (!App.workEnabled() || readOnly || !C.isValidDate(draft.date) || draft.date > C.logicalToday()) return false;
      var id = C.newId('w');
      var item = C.normalizeWorkReview(draft, id);
      if (!item.source.trim()) return false;
      item.updatedAt = Date.now();
      db.workReviews[id] = item;
      if (persist()) return true;
      delete db.workReviews[id];
      return false;
    },
    getDb: function () { return db; },
    today: function () { return todayCache; },
    isReadOnly: function () { return readOnly; },
    isStorageOk: function () { return storageOk; },
    registerView: registerView,
    ensureDay: ensureDay,
    ensureWeek: ensureWeek,
    changed: changed,
    commit: commit,
    persist: persist,
    saveNow: saveNow,
    addTopAction: addTopAction,
    goalSelect: goalSelect,
    replaceDb: replaceDb,
    clearAll: clearAll,
    navigate: navigate,
    rerender: rerender,
    refreshChrome: refreshChrome,
    toast: toast,
    typingNow: typingNow,
    start: start
  });
})();
