/*
 * views/strategy.js —— 战略中心：让今天的选择与长期想成为的人保持一致
 * 战略概览 · 使命与价值观 · 目标地图 · 目标列表 · 决策日志
 */
(function () {
  'use strict';

  var App = window.LifeApp;
  var C = App.C;
  var UI = App.UI;
  var S = window.LifeShared;
  var el = UI.el;

  var TABS = [
    { key: 'overview', label: '战略概览', href: '#/strategy/overview' },
    { key: 'mission', label: '使命与价值观', href: '#/strategy/mission' },
    { key: 'map', label: '目标地图', href: '#/strategy/map' },
    { key: 'goals', label: '目标列表', href: '#/strategy/goals' },
    { key: 'decisions', label: '决策日志', href: '#/strategy/decisions' }
  ];

  var filter = { status: 'active', horizon: 'all' }; // 目标列表的筛选条件，切换页面后保留

  // ───────────── 卡片 ─────────────

  /** 一个目标的卡片。点击打开编辑弹窗。 */
  function goalCard(g, today, extraTag) {
    var db = App.getDb();
    var stats = C.goalActionStats(db, g.id);
    var tags = [UI.tag(C.HORIZON_LABEL[g.horizon]), UI.tag('优先级 ' + C.PRIORITY_LABEL[g.priority])];
    if (g.status !== 'active') tags.push(UI.tag(C.STATUS_LABEL[g.status], g.status === 'done' ? 'ok' : ''));
    if (C.isGoalRisk(g, today)) tags.push(UI.tag('风险', 'danger'));
    if (extraTag) tags.push(UI.tag(extraTag));

    return el(
      'button',
      {
        type: 'button',
        class: 'goal-card' + (g.status === 'active' ? '' : ' is-dim'),
        'data-goal': g.id,
        onclick: function () { openGoal(g.id); }
      },
      [
        el('span', { class: 'goal-card-head' }, [el('strong', { text: g.title })].concat(tags)),
        UI.progress(g.progress),
        el('span', { class: 'muted', text: g.progress + '% · ' + S.deadlineText(g, today) + ' · 已推进 ' + stats.done + ' 次' }),
        g.why ? el('span', { class: 'goal-why', text: g.why }) : null
      ]
    );
  }

  function decisionCard(d, today) {
    var pending = d.reviewDate && d.reviewDate <= today && d.outcome.trim() === '';
    var state = pending ? UI.tag('待复盘', 'warn') : d.outcome.trim() ? UI.tag('已复盘', 'ok') : d.reviewDate ? UI.tag('复盘日 ' + d.reviewDate) : UI.tag('未设复盘日');
    return el(
      'button',
      { type: 'button', class: 'goal-card' + (pending ? ' is-pending' : ''), 'data-decision': d.id, onclick: function () { openDecision(d.id); } },
      [
        el('span', { class: 'goal-card-head' }, [el('strong', { text: d.title }), state]),
        el('span', { class: 'muted', text: (d.date || '未记日期') + (d.choice ? ' · 选择：' + d.choice.replace(/\s+/g, ' ').slice(0, 60) : '') }),
        d.expected ? el('span', { class: 'goal-why', text: '预期：' + d.expected }) : null,
        d.outcome ? el('span', { class: 'goal-why', text: '实际：' + d.outcome }) : null
      ]
    );
  }

  // ───────────── 战略概览 ─────────────

  function renderOverview(body, db, today) {
    var m = C.goalMetrics(db, today);
    var top = C.topGoal(db);
    var p = db.profile;

    var missionBody = p.missions.length
      ? el('ul', { class: 'pill-list' }, p.missions.map(function (t) { return el('li', { class: 'pill', text: t }); }))
      : UI.emptyState('还没写人生使命。', el('a', { class: 'link', href: '#/strategy/mission', text: '去写 →' }));

    body.append(
      el('div', { class: 'grid grid-wide-narrow' }, [
        el('section', { class: 'card card-soft', id: 'sec-top-goal' }, [
          el('h3', { class: 'card-title', text: '现在最重要的目标' }),
          top
            ? goalCard(top, today)
            : UI.emptyState('创建一个进行中的目标，并把优先级设为「高」，它会出现在这里。', el('button', { type: 'button', class: 'btn btn-small', id: 'btn-empty-new-goal', text: '创建目标', onclick: function () { openGoal(); } }))
        ]),
        el('section', { class: 'card', id: 'sec-missions' }, [el('h3', { class: 'card-title', text: '当前人生使命' }), missionBody])
      ]),
      el('div', { class: 'stat-row', id: 'strategy-stats' }, [
        UI.stat('活跃目标', m.active, { href: '#/strategy/goals' }),
        UI.stat('风险目标', m.risk, { tone: m.risk ? 'danger' : '', sub: '逾期，或 ' + C.RISK_WINDOW_DAYS + ' 天内到期且进度不足 ' + C.RISK_PROGRESS + '%' }),
        UI.stat(C.RISK_WINDOW_DAYS + ' 天内到期', m.due30),
        UI.stat('待复盘决策', m.pendingDecisions, { href: '#/strategy/decisions', tone: m.pendingDecisions ? 'warn' : '' })
      ]),
      el('div', { class: 'grid grid-2' }, [
        el('section', { class: 'card' }, [el('h3', { class: 'card-title', text: '年度主题' }), el('p', { class: 'lead-sm', text: p.yearTheme || '尚未设置' })]),
        el('section', { class: 'card' }, [el('h3', { class: 'card-title', text: '季度重点' }), el('p', { class: 'lead-sm', text: p.quarterFocus || '尚未设置' })])
      ])
    );

    var risky = C.listGoals(db).filter(function (g) { return C.isGoalRisk(g, today); });
    if (risky.length) {
      body.append(el('section', { class: 'card', id: 'sec-risk' }, [el('h3', { class: 'card-title', text: '需要关注的风险目标' }), el('div', { class: 'stack' }, risky.map(function (g) { return goalCard(g, today); }))]));
    }
    var pending = C.pendingDecisions(db, today);
    if (pending.length) {
      body.append(el('section', { class: 'card', id: 'sec-pending' }, [el('h3', { class: 'card-title', text: '到期待复盘的决策' }), el('div', { class: 'stack' }, pending.map(function (d) { return decisionCard(d, today); }))]));
    }
  }

  // ───────────── 使命与价值观 ─────────────

  /** 可增删的单行文本列表（人生使命用） */
  function missionEditor(p) {
    var list = el('ul', { class: 'edit-list' });
    var input = el('input', { type: 'text', class: 'field', id: 'mission-new', maxlength: C.LIMITS.mission, autocomplete: 'off', placeholder: '一句话，例如：经济独立', 'aria-label': '新增人生使命' });
    var form = el('form', { class: 'todo-add', autocomplete: 'off' }, [input, el('button', { type: 'submit', class: 'btn', text: '添加' })]);
    var full = el('p', { class: 'muted', text: '最多 ' + C.MAX_MISSIONS + ' 条。少而重要才有力量。', hidden: true });

    function render() {
      list.replaceChildren();
      p.missions.forEach(function (m, i) {
        var inp = el('input', { type: 'text', class: 'field', maxlength: C.LIMITS.mission, 'aria-label': '人生使命 ' + (i + 1) });
        inp.value = m;
        inp.addEventListener('input', function () { p.missions[i] = inp.value; App.changed(p); });
        inp.addEventListener('blur', App.saveNow);
        inp.addEventListener('change', function () {
          if (inp.value.trim() === '') remove(i);
        });
        list.append(el('li', { class: 'edit-row' }, [inp, el('button', { type: 'button', class: 'icon-btn', 'aria-label': '删除', text: '×', onclick: function () { remove(i); } })]));
      });
      var isFull = p.missions.length >= C.MAX_MISSIONS;
      form.hidden = isFull;
      full.hidden = !isFull;
    }
    function remove(i) {
      p.missions.splice(i, 1);
      App.changed(p);
      render();
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var t = input.value.trim();
      if (!t || p.missions.length >= C.MAX_MISSIONS) return;
      p.missions.push(t.slice(0, C.LIMITS.mission));
      App.changed(p);
      App.saveNow();
      input.value = '';
      render();
      input.focus();
    });
    render();
    return el('section', { class: 'card', id: 'sec-mission-edit' }, [
      el('h3', { class: 'card-title', text: '人生使命' }),
      el('p', { class: 'hint', text: '你想成为什么样的人、过什么样的生活？最多 ' + C.MAX_MISSIONS + ' 条，每条一句话。' }),
      list,
      form,
      full
    ]);
  }

  /** 核心价值观：名称 + 一句说明 */
  function valuesEditor(p) {
    var list = el('ul', { class: 'edit-list' });
    var name = el('input', { type: 'text', class: 'field', id: 'value-new', maxlength: C.LIMITS.valueName, autocomplete: 'off', placeholder: '价值观，例如：诚实', 'aria-label': '新增核心价值观' });
    var form = el('form', { class: 'todo-add', autocomplete: 'off' }, [name, el('button', { type: 'submit', class: 'btn', text: '添加' })]);
    var full = el('p', { class: 'muted', text: '最多 ' + C.MAX_VALUES + ' 条。', hidden: true });

    function render() {
      list.replaceChildren();
      p.values.forEach(function (v, i) {
        var n = el('input', { type: 'text', class: 'field value-name', maxlength: C.LIMITS.valueName, 'aria-label': '价值观名称 ' + (i + 1) });
        n.value = v.name;
        var note = el('input', { type: 'text', class: 'field', maxlength: C.LIMITS.valueNote, placeholder: '这对我意味着什么？（选填）', 'aria-label': '价值观说明 ' + (i + 1) });
        note.value = v.note;
        n.addEventListener('input', function () { p.values[i].name = n.value; App.changed(p); });
        note.addEventListener('input', function () { p.values[i].note = note.value; App.changed(p); });
        n.addEventListener('blur', App.saveNow);
        note.addEventListener('blur', App.saveNow);
        n.addEventListener('change', function () {
          if (n.value.trim() === '') remove(i);
        });
        list.append(el('li', { class: 'edit-row' }, [n, note, el('button', { type: 'button', class: 'icon-btn', 'aria-label': '删除', text: '×', onclick: function () { remove(i); } })]));
      });
      var isFull = p.values.length >= C.MAX_VALUES;
      form.hidden = isFull;
      full.hidden = !isFull;
    }
    function remove(i) {
      p.values.splice(i, 1);
      App.changed(p);
      render();
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var t = name.value.trim();
      if (!t || p.values.length >= C.MAX_VALUES) return;
      p.values.push({ name: t.slice(0, C.LIMITS.valueName), note: '' });
      App.changed(p);
      App.saveNow();
      name.value = '';
      render();
    });
    render();
    return el('section', { class: 'card', id: 'sec-values-edit' }, [
      el('h3', { class: 'card-title', text: '核心价值观' }),
      el('p', { class: 'hint', text: '做决定拿不准时，拿它们当尺子。' }),
      list,
      form,
      full
    ]);
  }

  function phaseEditor(p) {
    function bind(id, label, field, placeholder) {
      var input = el('input', { type: 'text', class: 'field', id: id, maxlength: C.LIMITS.title, autocomplete: 'off', placeholder: placeholder });
      input.value = p[field];
      input.addEventListener('input', function () { p[field] = input.value; App.changed(p); });
      input.addEventListener('blur', App.saveNow);
      return UI.row(label, input);
    }
    return el('section', { class: 'card', id: 'sec-phase-edit' }, [
      el('h3', { class: 'card-title', text: '阶段焦点' }),
      el('p', { class: 'hint', text: '会显示在指挥中心的「当前阶段」。' }),
      bind('year-theme', '年度主题', 'yearTheme', '例如：建立可持续的事业系统'),
      bind('quarter-focus', '季度重点', 'quarterFocus', '例如：完成第一轮客户访谈')
    ]);
  }

  function renderMission(body, db) {
    body.append(missionEditor(db.profile), valuesEditor(db.profile), phaseEditor(db.profile));
  }

  // ───────────── 目标地图 ─────────────

  function renderMap(body, db, today) {
    var all = C.listGoals(db);
    var byId = Object.create(null);
    var children = Object.create(null);
    var roots = [];
    all.forEach(function (g) { byId[g.id] = g; });
    all.forEach(function (g) {
      var parent = g.parentId ? byId[g.parentId] : null;
      if (parent) (children[parent.id] = children[parent.id] || []).push(g);
      else roots.push(g);
    });
    // 年度在前，其次季度、月度（稳定排序，同层级保持原有的优先级顺序）
    roots.sort(function (a, b) { return C.HORIZON_RANK[b.horizon] - C.HORIZON_RANK[a.horizon]; });

    function node(g, isRoot) {
      var li = el('li', { class: 'map-node' }, [goalCard(g, today, isRoot && g.horizon !== 'year' ? '未归属上级' : '')]);
      var kids = children[g.id];
      if (kids && kids.length) li.append(el('ul', { class: 'map-children' }, kids.map(function (k) { return node(k, false); })));
      return li;
    }

    body.append(
      el('section', { class: 'card' }, [
        el('div', { class: 'card-head' }, [
          el('h3', { class: 'card-title', text: '目标地图' }),
          el('button', { type: 'button', class: 'btn btn-small', id: 'btn-new-goal-map', text: '＋ 新建目标', onclick: function () { openGoal(); } })
        ]),
        el('p', { class: 'hint', text: '年度 → 季度 → 月度，一层层拆下去。新建或编辑目标时选择「上级目标」即可挂到这棵树上。' }),
        roots.length ? el('ul', { class: 'map-tree' }, roots.map(function (g) { return node(g, true); })) : UI.emptyState('还没有目标。先建一个年度目标，再往下拆。')
      ])
    );
  }

  // ───────────── 目标列表 ─────────────

  function renderGoals(body, db, today) {
    var status = UI.select('flt-status', [['active', '进行中'], ['all', '全部状态'], ['paused', '暂停'], ['done', '已完成'], ['dropped', '已放弃']], filter.status);
    var horizon = UI.select('flt-horizon', [['all', '全部层级'], ['year', '年度'], ['quarter', '季度'], ['month', '月度']], filter.horizon);
    status.addEventListener('change', function () { filter.status = status.value; App.rerender(); });
    horizon.addEventListener('change', function () { filter.horizon = horizon.value; App.rerender(); });

    var goals = C.listGoals(db).filter(function (g) {
      return (filter.status === 'all' || g.status === filter.status) && (filter.horizon === 'all' || g.horizon === filter.horizon);
    });

    body.append(
      el('section', { class: 'card' }, [
        el('div', { class: 'card-head' }, [
          el('h3', { class: 'card-title', text: '目标列表' }),
          el('button', { type: 'button', class: 'btn btn-small', id: 'btn-new-goal', text: '＋ 新建目标', onclick: function () { openGoal(); } })
        ]),
        el('div', { class: 'filter-row' }, [status, horizon]),
        goals.length
          ? el('div', { class: 'stack', id: 'goal-list' }, goals.map(function (g) { return goalCard(g, today); }))
          : UI.emptyState(filter.status === 'active' && filter.horizon === 'all' ? '还没有进行中的目标。' : '没有符合筛选条件的目标。')
      ])
    );
  }

  // ───────────── 决策日志 ─────────────

  function renderDecisions(body, db, today) {
    var list = C.listDecisions(db);
    body.append(
      el('section', { class: 'card' }, [
        el('div', { class: 'card-head' }, [
          el('h3', { class: 'card-title', text: '决策日志' }),
          el('button', { type: 'button', class: 'btn btn-small', id: 'btn-new-decision', text: '＋ 记录决策', onclick: function () { openDecision(); } })
        ]),
        el('p', { class: 'hint', text: '重要的决定当时就写下「为什么选它、预期会怎样」，到复盘日再对照实际结果，避免事后编故事。' }),
        list.length ? el('div', { class: 'stack', id: 'decision-list' }, list.map(function (d) { return decisionCard(d, today); })) : UI.emptyState('还没有决策记录。')
      ])
    );
  }

  // ───────────── 弹窗：目标 ─────────────

  function openGoal(id) {
    var db = App.getDb();
    var existing = id ? db.goals[id] : null;
    if (id && (!existing || existing.deleted)) return;
    var isNew = !existing;
    var src = existing || {};

    var title = el('input', { type: 'text', class: 'field', id: 'goal-title', maxlength: C.LIMITS.title, autocomplete: 'off', placeholder: '例如：年底前完成 3 个可展示的作品' });
    title.value = src.title || '';
    var horizon = UI.select('goal-horizon', C.HORIZONS.map(function (h) { return [h, C.HORIZON_LABEL[h]]; }), src.horizon || 'quarter');
    var priority = UI.select('goal-priority', C.PRIORITIES.map(function (p) { return [p, C.PRIORITY_LABEL[p]]; }), src.priority || 'mid');
    var status = UI.select('goal-status', C.STATUSES.map(function (s) { return [s, C.STATUS_LABEL[s]]; }), src.status || 'active');
    var deadline = el('input', { type: 'date', class: 'field', id: 'goal-deadline' });
    deadline.value = src.deadline || '';

    var parent = el('select', { class: 'field', id: 'goal-parent' });
    function fillParents() {
      var keep = parent.value || src.parentId || '';
      parent.replaceChildren(el('option', { value: '', text: '无上级目标' }));
      C.listGoals(App.getDb()).forEach(function (p) {
        if (p.id === src.id) return;
        if (C.HORIZON_RANK[p.horizon] <= C.HORIZON_RANK[horizon.value]) return; // 上级的层级必须更高
        parent.append(el('option', { value: p.id, text: C.HORIZON_LABEL[p.horizon] + '｜' + p.title }));
      });
      parent.value = keep; // 选项里没有时会自动回到「无上级目标」
    }
    horizon.addEventListener('change', fillParents);
    fillParents();

    var progress = el('input', { type: 'range', class: 'range', id: 'goal-progress', min: '0', max: '100', step: '5' });
    progress.value = String(src.progress || 0);
    var out = el('output', { class: 'range-out', for: 'goal-progress', text: progress.value + '%' });
    progress.addEventListener('input', function () { out.textContent = progress.value + '%'; });

    var why = el('textarea', { class: 'field', id: 'goal-why', rows: '3', maxlength: C.LIMITS.long, placeholder: '做成它，对你意味着什么？' });
    why.value = src.why || '';

    UI.formDialog({
      title: isNew ? '新建目标' : '编辑目标',
      body: [
        UI.row('目标', title),
        el('div', { class: 'form-grid' }, [UI.row('层级', horizon), UI.row('优先级', priority), UI.row('状态', status)]),
        el('div', { class: 'form-grid' }, [UI.row('截止日期', deadline), UI.row('上级目标', parent)]),
        el('div', { class: 'form-row' }, [el('label', { class: 'label', for: 'goal-progress', text: '进度' }), el('div', { class: 'range-line' }, [progress, out])]),
        UI.row('为什么重要', why)
      ],
      onSubmit: function () {
        var t = title.value.trim();
        if (!t) return '请先写下目标标题。';
        var d = App.getDb();
        var gid = src.id || C.newId('g');
        var st = status.value;
        var rec = C.normalizeGoal(
          {
            title: t,
            why: why.value,
            horizon: horizon.value,
            status: st,
            priority: priority.value,
            deadline: deadline.value,
            progress: st === 'done' ? 100 : +progress.value, // 标记完成时进度自动到 100
            parentId: parent.value,
            createdAt: src.createdAt || Date.now()
          },
          gid
        );
        d.goals[gid] = rec;
        App.commit(rec);
        App.toast(isNew ? '目标已创建' : '目标已保存');
      },
      onDelete: isNew
        ? null
        : function () {
            var rec = App.getDb().goals[src.id];
            rec.deleted = true;
            App.commit(rec);
            App.toast('目标已删除');
          },
      deleteConfirm: '确定删除这个目标吗？已关联的关键行动会保留，只是不再显示目标名。',
      onClose: App.rerender
    });
  }

  // ───────────── 弹窗：决策 ─────────────

  function openDecision(id) {
    var db = App.getDb();
    var existing = id ? db.decisions[id] : null;
    if (id && (!existing || existing.deleted)) return;
    var isNew = !existing;
    var src = existing || {};

    var title = el('input', { type: 'text', class: 'field', id: 'dec-title', maxlength: C.LIMITS.title, autocomplete: 'off', placeholder: '例如：要不要接这个外包项目' });
    title.value = src.title || '';
    var date = el('input', { type: 'date', class: 'field', id: 'dec-date' });
    date.value = src.date || App.today();
    var reviewDate = el('input', { type: 'date', class: 'field', id: 'dec-review-date' });
    reviewDate.value = src.reviewDate || '';

    function area(id2, rows, placeholder, value) {
      var t = el('textarea', { class: 'field', id: id2, rows: String(rows), maxlength: C.LIMITS.long, placeholder: placeholder });
      t.value = value || '';
      return t;
    }
    var context = area('dec-context', 3, '当时的背景、有哪些选项？', src.context);
    var choice = area('dec-choice', 2, '我最终选了什么？为什么？', src.choice);
    var expected = area('dec-expected', 2, '我预期会发生什么？（复盘时对照用）', src.expected);
    var outcome = area('dec-outcome', 3, '到复盘日再填：实际发生了什么？', src.outcome);

    UI.formDialog({
      title: isNew ? '记录决策' : '编辑决策',
      body: [
        UI.row('决策', title),
        el('div', { class: 'form-grid' }, [UI.row('决策日期', date), UI.row('复盘日期', reviewDate, '到这天会提醒你回头看')]),
        UI.row('背景与选项', context),
        UI.row('我的选择', choice),
        UI.row('预期结果', expected),
        UI.row('实际结果（复盘）', outcome)
      ],
      onSubmit: function () {
        var t = title.value.trim();
        if (!t) return '请先写下这个决策是什么。';
        var d = App.getDb();
        var did = src.id || C.newId('d');
        var rec = C.normalizeDecision(
          {
            title: t,
            date: date.value,
            context: context.value,
            choice: choice.value,
            expected: expected.value,
            reviewDate: reviewDate.value,
            outcome: outcome.value,
            createdAt: src.createdAt || Date.now()
          },
          did
        );
        d.decisions[did] = rec;
        App.commit(rec);
        App.toast(isNew ? '决策已记录' : '决策已保存');
      },
      onDelete: isNew
        ? null
        : function () {
            var rec = App.getDb().decisions[src.id];
            rec.deleted = true;
            App.commit(rec);
            App.toast('决策已删除');
          },
      deleteConfirm: '确定删除这条决策记录吗？',
      onClose: App.rerender
    });
  }

  // ───────────── 视图 ─────────────

  App.registerView('strategy', {
    title: '战略中心',
    render: function (page, route) {
      var tab = TABS.some(function (t) { return t.key === route.tab; }) ? route.tab : 'overview';
      var db = App.getDb();
      var today = App.today();
      var body = el('div', { class: 'tab-body' });

      page.append(
        el('header', { class: 'page-head' }, [
          el('p', { class: 'eyebrow', text: 'STRATEGY SYSTEM' }),
          el('h2', { class: 'page-h', text: '战略中心' }),
          el('p', { class: 'muted', text: '让今天的选择，与长期想成为的人保持一致。' })
        ]),
        UI.tabs(TABS, tab),
        body
      );

      if (tab === 'overview') renderOverview(body, db, today);
      else if (tab === 'mission') renderMission(body, db);
      else if (tab === 'map') renderMap(body, db, today);
      else if (tab === 'goals') renderGoals(body, db, today);
      else renderDecisions(body, db, today);
    }
  });

  App.actions.openGoal = openGoal;
  App.actions.openDecision = openDecision;
})();
