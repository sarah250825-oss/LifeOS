/*
 * views/review.js —— 复盘中心：每日复盘（可翻到任意一天）· 历史记录
 */
(function () {
  'use strict';

  var App = window.LifeApp;
  var C = App.C;
  var UI = App.UI;
  var S = window.LifeShared;
  var el = UI.el;

  var reviewDate = null; // 每日复盘当前看的是哪一天；null 表示跟随今天
  var pendingFocus = ''; // 从别处跳进来时，渲染完要聚焦哪个输入框

  var TABS = [
    { key: 'daily', label: '每日复盘', href: '#/review/daily' },
    { key: 'history', label: '历史记录', href: '#/review/history' }
  ];

  function currentDate() {
    var today = App.today();
    if (!reviewDate || !C.isValidDate(reviewDate) || reviewDate > today) reviewDate = today;
    return reviewDate;
  }

  function gotoDate(date) {
    if (!C.isValidDate(date)) return App.rerender();
    if (date > App.today()) date = App.today(); // 不允许写未来的日期
    App.saveNow();
    reviewDate = date;
    App.rerender();
  }

  function dateBar(date) {
    var today = App.today();
    var diff = C.daysUntil(today, date);
    var rel = diff === 0 ? '今天' : diff === 1 ? '昨天' : diff === 2 ? '前天' : diff + ' 天前';
    var picker = el('input', { type: 'date', id: 'date-picker', 'aria-label': '跳转到某一天', max: today });
    picker.value = date;
    picker.addEventListener('change', function () { gotoDate(picker.value); });

    return el('div', { class: 'date-block' }, [
      el('div', { class: 'date-bar' }, [
        el('button', { type: 'button', class: 'icon-btn', id: 'btn-prev', 'aria-label': '前一天', text: '‹', onclick: function () { gotoDate(C.shiftDate(date, -1)); } }),
        el('div', { class: 'date-main' }, [
          el('h3', { class: 'date-title', id: 'date-title', text: C.formatDateCN(date) }),
          el('p', { class: 'date-sub', text: C.weekdayCN(date) + ' · ' + rel })
        ]),
        el('button', { type: 'button', class: 'icon-btn', id: 'btn-next', 'aria-label': '后一天', text: '›', disabled: date >= today, onclick: function () { gotoDate(C.shiftDate(date, 1)); } })
      ]),
      el('div', { class: 'date-tools' }, [
        picker,
        el('button', { type: 'button', class: 'btn btn-small', id: 'btn-go-today', text: '回到今天', hidden: date === today, onclick: function () { gotoDate(today); } })
      ])
    ]);
  }

  function renderDaily(body) {
    var date = currentDate();
    body.append(
      dateBar(date),
      S.oneThingCard(date, { title: '当天唯一重点' }),
      S.actionsCard(date),
      S.morningCard(date),
      S.eveningCard(date)
    );
  }

  var fields = { summary: '工作记录', stuck: '遇到的困难', insight: '发现与收获', next: '下一步' };

  function workHistory(body) {
    var items = C.listWorkReviews(App.getDb());
    var section = el('section', { class: 'card work-log' }, [
      el('h3', { class: 'card-title', text: '下班复盘 · ' + items.length + ' 条' })
    ]);
    if (!items.length) section.append(UI.emptyState('确认入库后，可以在这里按日期回看。'));
    items.forEach(function (item) {
      var title = item.summary || item.stuck || item.insight || item.next || item.source;
      var entry = el('details', null, [
        el('summary', { text: item.date + ' · ' + title.split('\n')[0].slice(0, 40) })
      ]);
      Object.keys(fields).forEach(function (key) {
        if (item[key]) entry.append(el('strong', { text: fields[key] }), el('p', { text: item[key] }));
      });
      entry.append(el('details', null, [el('summary', { text: '查看原文' }), el('p', { text: item.source })]));
      section.append(entry);
    });
    body.append(section);
  }

  function renderWork(body) {
    var date = App.today();
    var source = el('textarea', { class: 'field', rows: 5, maxlength: 6000, id: 'work-source',
      placeholder: '今天交付了报告，卡在数据核对。发现两个表的口径不同，明天先找同事确认。' });
    var preview = el('div');
    var status = el('p', { role: 'status', class: 'hint' });
    var extract = el('button', { class: 'btn', id: 'work-extract', text: '提取要点', onclick: function () {
      if (!source.value.trim()) {
        status.textContent = '请先写一段工作记录。';
        source.focus();
        return;
      }
      var draft = C.extractWorkReview(source.value);
      draft.source = source.value;
      draft.date = date;
      source.readOnly = true;
      extract.hidden = true;
      status.textContent = '按关键词分句整理，请核对分类。可以修改或留空，原文会一起保存。';
      var inputs = {};
      Object.keys(fields).forEach(function (key) {
        var input = el('textarea', { id: 'work-' + key, class: 'field', rows: 2, maxlength: 6000 });
        input.value = draft[key];
        inputs[key] = input;
        preview.append(UI.row(fields[key], input));
      });
      preview.append(el('div', { class: 'btn-col' }, [
        el('button', { class: 'btn', id: 'work-confirm', text: '确认入库', onclick: function () {
          Object.keys(fields).forEach(function (key) { draft[key] = inputs[key].value.trim(); });
          if (!App.saveWorkReview(draft)) {
            status.textContent = '保存失败，草稿仍在。请先复制内容，再检查存储空间和权限。';
            status.scrollIntoView({ block: 'center' });
            return;
          }
          body.replaceChildren();
          renderWork(body);
          body.querySelector('[role="status"]').textContent = '已保存到 ' + date + '，可在下方回看。';
          body.scrollIntoView();
        }}),
        el('button', { class: 'btn btn-ghost', id: 'work-back', text: '返回原文，放弃要点修改', onclick: function () {
          preview.replaceChildren();
          source.readOnly = false;
          extract.hidden = false;
          status.textContent = '';
          source.focus();
        }})
      ]));
      status.scrollIntoView({ block: 'center' });
    }});
    body.append(el('section', { class: 'card' }, [
      el('h3', { class: 'card-title', text: '下班复盘 · ' + date }),
      UI.row('今天工作怎么样？', source, '仅在本机整理。确认前不会保存，离开页面会丢弃草稿。'),
      extract, status, preview
    ]));
    workHistory(body);
  }

  function renderHistory(body) {
    var db = App.getDb();
    var dates = C.listDates(db);
    var list = el('ul', { class: 'history-list' });

    dates.forEach(function (date) {
      var d = db.days[date];
      var title = d.oneThing || (d.top3[0] && d.top3[0].text) || d.evening.review || '（没有写标题）';
      var head = [el('span', { class: 'history-date', text: C.formatDateCN(date).slice(5) + ' ' + C.weekdayCN(date) })];
      if (d.evening.score !== null) head.push(el('span', { class: 'badge', text: d.evening.score + '/10' }));

      var meta = [];
      if (d.top3.length) {
        var done = d.top3.filter(function (t) { return t.done; }).length;
        meta.push(el('span', { class: 'muted', text: '关键行动 ' + done + '/' + d.top3.length }));
      }
      d.evening.moods.forEach(function (m) {
        meta.push(el('span', { class: 'mini-chip', text: m }));
      });

      list.append(
        el('li', null, [
          el(
            'button',
            { type: 'button', class: 'history-item', onclick: function () { App.actions.openDay(date); } },
            [el('span', { class: 'history-head' }, head), el('span', { class: 'history-title', text: title }), el('span', { class: 'history-meta' }, meta)]
          )
        ])
      );
    });

    body.append(
      el('section', { class: 'card' }, [
        el('div', { class: 'card-head' }, [el('h3', { class: 'card-title', text: '历史记录' }), el('span', { class: 'muted', text: dates.length ? '共 ' + dates.length + ' 天' : '' })]),
        dates.length ? list : UI.emptyState('还没有记录。去「每日复盘」写下第一条吧。')
      ])
    );
  }

  App.registerView('review', {
    title: '复盘中心',
    render: function (page, route) {
      var tabs = TABS.slice();
      if (App.workEnabled()) tabs.splice(1, 0, { key: 'work', label: '下班复盘', href: '#/review/work' });
      var tab = tabs.some(function (t) { return t.key === route.tab; }) ? route.tab : 'daily';
      var body = el('div', { class: 'tab-body' });
      page.append(
        el('header', { class: 'page-head' }, [
          el('p', { class: 'eyebrow', text: 'REVIEW LOOP' }),
          el('h2', { class: 'page-h', text: '复盘中心' }),
          el('p', { class: 'muted', text: '用真实记录校准行动、精力与方向。' })
        ]),
        UI.tabs(tabs, tab),
        body
      );
      if (tab === 'daily') renderDaily(body);
      else if (tab === 'work') renderWork(body);
      else {
        renderHistory(body);
        if (App.workEnabled()) workHistory(body);
      }

      if (pendingFocus) {
        var id = pendingFocus;
        pendingFocus = '';
        // 路由渲染完会把页面滚回顶部，所以等下一个事件循环再滚动并聚焦
        setTimeout(function () {
          var target = document.getElementById(id);
          if (!target) return;
          target.scrollIntoView({ block: 'center' });
          target.focus({ preventScroll: true });
        }, 0);
      }
    }
  });

  /** 打开某一天的复盘页（搜索、历史、指挥中心的快捷按钮都走这里）。focusId：渲染后聚焦的输入框 */
  App.actions.openDay = function (date, focusId) {
    reviewDate = date;
    pendingFocus = focusId === 'sec-evening' ? 'evening-review' : focusId || '';
    App.navigate('review/daily');
  };
})();
