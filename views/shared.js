/*
 * views/shared.js —— 指挥中心（今天）和复盘中心（任意一天）共用的「某一天」组件。
 * 每个组件都接收 date，直接读写 LifeApp 里的数据。
 */
(function () {
  'use strict';

  var App = window.LifeApp;
  var C = App.C;
  var UI = App.UI;
  var el = UI.el;

  function dayOf(date) {
    return App.getDb().days[date] || C.emptyDay(date);
  }

  /** 目标的截止日文案：截止 2026-12-31 · 还剩 20 天 / 已逾期 3 天 */
  function deadlineText(g, today) {
    if (!g.deadline) return '没有截止日';
    var left = C.daysUntil(g.deadline, today);
    if (left < 0) return '截止 ' + g.deadline + ' · 已逾期 ' + -left + ' 天';
    if (left === 0) return '截止 ' + g.deadline + ' · 今天到期';
    return '截止 ' + g.deadline + ' · 还剩 ' + left + ' 天';
  }

  /** 把输入框绑定到某天的某个字段：输入即保存，失焦立即落盘。 */
  function bindText(node, date, get, set) {
    node.maxLength = node.tagName === 'TEXTAREA' ? C.LIMITS.long : C.LIMITS.short;
    node.value = get(dayOf(date));
    node.addEventListener('input', function () {
      var d = App.ensureDay(date);
      set(d, node.value);
      App.changed(d);
    });
    node.addEventListener('blur', App.saveNow);
    return node;
  }

  /** 今日唯一重点 */
  function oneThingCard(date, opts) {
    opts = opts || {};
    var input = el('input', { type: 'text', class: 'field', id: 'one-thing', autocomplete: 'off', placeholder: '一句话写清楚' });
    bindText(
      input,
      date,
      function (d) { return d.oneThing; },
      function (d, v) { d.oneThing = v; }
    );
    return el('section', { class: 'card', id: 'sec-focus' }, [
      el('label', { class: 'card-title', for: 'one-thing', text: opts.title || '今日唯一重点' }),
      el('p', { class: 'hint', text: opts.hint || '如果今天只能做成一件事，是什么？' }),
      input
    ]);
  }

  /** 今日三个关键行动：勾选、编辑、删除，可关联到目标 */
  function actionsCard(date) {
    var list = el('ul', { class: 'todo-list' });
    var count = el('span', { class: 'muted' });
    var newText = el('input', { type: 'text', class: 'field', id: 'top3-new', maxlength: C.LIMITS.short, autocomplete: 'off', placeholder: '添加一个关键行动，回车确认', 'aria-label': '新增关键行动' });
    var newGoal = App.goalSelect('top3-new-goal', '');
    var msg = el('p', { class: 'hint', hidden: true });
    var form = el('form', { class: 'todo-add', autocomplete: 'off' }, [newText, newGoal, el('button', { type: 'submit', class: 'btn', text: '添加' })]);
    var full = el('p', { class: 'muted', text: '关键行动已满 3 条，先把它们做完。', hidden: true });

    function remove(i) {
      var d = App.ensureDay(date);
      d.top3.splice(i, 1);
      App.changed(d);
      render();
    }

    function render() {
      var day = dayOf(date);
      list.replaceChildren();
      day.top3.forEach(function (item, i) {
        var cb = el('input', { type: 'checkbox', class: 'todo-check', 'aria-label': '标记完成' });
        cb.checked = item.done;
        var txt = el('input', { type: 'text', class: 'field todo-text' + (item.done ? ' is-done' : ''), maxlength: C.LIMITS.short, 'aria-label': '第 ' + (i + 1) + ' 个关键行动' });
        txt.value = item.text;
        var goal = App.goalSelect('top3-goal-' + i, item.goalId);

        cb.addEventListener('change', function () {
          var d = App.ensureDay(date);
          d.top3[i].done = cb.checked;
          txt.classList.toggle('is-done', cb.checked);
          App.changed(d);
          renderCount();
        });
        txt.addEventListener('input', function () {
          var d = App.ensureDay(date);
          d.top3[i].text = txt.value;
          App.changed(d);
        });
        txt.addEventListener('blur', App.saveNow);
        // 编辑后清空文字并离开输入框 = 删除这一条
        txt.addEventListener('change', function () {
          if (txt.value.trim() === '') remove(i);
        });
        goal.addEventListener('change', function () {
          var d = App.ensureDay(date);
          d.top3[i].goalId = goal.value;
          App.changed(d);
        });

        list.append(
          el('li', { class: 'todo-item' }, [
            cb,
            el('div', { class: 'todo-main' }, [txt, goal]),
            el('button', { type: 'button', class: 'icon-btn', 'aria-label': '删除这一条', text: '×', onclick: function () { remove(i); } })
          ])
        );
      });
      var isFull = day.top3.length >= 3;
      form.hidden = isFull;
      full.hidden = !isFull;
      renderCount();
    }

    function renderCount() {
      var day = dayOf(date);
      var done = day.top3.filter(function (t) { return t.done; }).length;
      count.textContent = day.top3.length ? '已完成 ' + done + ' / ' + day.top3.length : '';
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var r = App.addTopAction(date, newText.value, newGoal.value);
      if (!r.ok) {
        msg.textContent = r.reason;
        msg.hidden = false;
        return;
      }
      msg.hidden = true;
      newText.value = '';
      newGoal.value = '';
      render();
      if (dayOf(date).top3.length < 3) newText.focus();
    });

    render();
    return el('section', { class: 'card', id: 'sec-actions' }, [
      el('div', { class: 'card-head' }, [el('h3', { class: 'card-title', text: '今日三个关键行动' }), count]),
      el('p', { class: 'hint', text: '关联到目标后，会计入该目标的「已推进」。' }),
      list,
      form,
      msg,
      full
    ]);
  }

  /** 晨间：当前状态 + 今日计划（补充，折叠） */
  function morningCard(date) {
    var state = el('input', { type: 'text', class: 'field', id: 'morning-state', autocomplete: 'off', placeholder: '例如：睡得一般，精力六成' });
    bindText(state, date, function (d) { return d.morning.state; }, function (d, v) { d.morning.state = v; });
    var plan = el('textarea', { class: 'field', id: 'morning-plan', rows: '4', placeholder: '今天打算怎么安排？' });
    bindText(plan, date, function (d) { return d.morning.plan; }, function (d, v) { d.morning.plan = v; });
    var more = el('details', { class: 'more', open: dayOf(date).morning.plan !== '' }, [el('summary', { text: '补充：今日计划' }), plan]);

    return el('section', { class: 'card', id: 'sec-morning' }, [
      el('h3', { class: 'card-title' }, ['晨间计划 ', UI.tag('选填')]),
      UI.row('当前状态', state),
      more
    ]);
  }

  /** 晚间：评分、情绪、一句话复盘、明日重点；「今天完成了什么」折叠 */
  function eveningCard(date) {
    var scoreRow = el('div', { class: 'score-row', role: 'group', 'aria-labelledby': 'score-label' });
    var moodRow = el('div', { class: 'chip-row', role: 'group', 'aria-labelledby': 'mood-label' });

    function renderScore() {
      var score = dayOf(date).evening.score;
      scoreRow.querySelectorAll('.score-btn').forEach(function (b) {
        b.setAttribute('aria-pressed', String(+b.getAttribute('data-score') === score));
      });
    }
    function renderMoods() {
      var moods = dayOf(date).evening.moods;
      moodRow.querySelectorAll('.chip').forEach(function (b) {
        b.setAttribute('aria-pressed', String(moods.indexOf(b.getAttribute('data-mood')) !== -1));
      });
    }

    for (var i = 1; i <= 10; i++) {
      (function (n) {
        scoreRow.append(
          el('button', {
            type: 'button',
            class: 'score-btn',
            'data-score': n,
            'aria-pressed': 'false',
            text: String(n),
            onclick: function () {
              var d = App.ensureDay(date);
              d.evening.score = d.evening.score === n ? null : n; // 再点一次取消
              App.changed(d);
              renderScore();
            }
          })
        );
      })(i);
    }
    C.MOODS.forEach(function (m) {
      moodRow.append(
        el('button', {
          type: 'button',
          class: 'chip',
          'data-mood': m,
          'aria-pressed': 'false',
          text: m,
          onclick: function () {
            var d = App.ensureDay(date);
            var idx = d.evening.moods.indexOf(m);
            if (idx === -1) d.evening.moods.push(m);
            else d.evening.moods.splice(idx, 1);
            App.changed(d);
            renderMoods();
          }
        })
      );
    });

    var review = el('textarea', { class: 'field', id: 'evening-review', rows: '3', placeholder: '今天最值得记住的一件事 / 想调整什么' });
    bindText(review, date, function (d) { return d.evening.review; }, function (d, v) { d.evening.review = v; });
    var tomorrow = el('input', { type: 'text', class: 'field', id: 'evening-tomorrow', autocomplete: 'off', placeholder: '明天最重要的一件事（明早会出现在「今日关键问题」里）' });
    bindText(tomorrow, date, function (d) { return d.evening.tomorrow; }, function (d, v) { d.evening.tomorrow = v; });
    var done = el('textarea', { class: 'field', id: 'evening-done', rows: '4', placeholder: '按实际发生的写，不用美化' });
    bindText(done, date, function (d) { return d.evening.done; }, function (d, v) { d.evening.done = v; });
    var more = el('details', { class: 'more', open: dayOf(date).evening.done !== '' }, [el('summary', { text: '补充：今天完成了什么' }), done]);

    renderScore();
    renderMoods();
    return el('section', { class: 'card', id: 'sec-evening' }, [
      el('h3', { class: 'card-title', text: '晚间复盘' }),
      el('span', { class: 'label', id: 'score-label' }, ['今日状态评分 ', el('span', { class: 'muted', text: '（1 很差 · 10 很好）' })]),
      scoreRow,
      el('span', { class: 'label', id: 'mood-label' }, ['情绪 ', el('span', { class: 'muted', text: '（可多选）' })]),
      moodRow,
      UI.row('一句话复盘', review),
      UI.row('明日重点', tomorrow),
      more
    ]);
  }

  window.LifeShared = {
    dayOf: dayOf,
    deadlineText: deadlineText,
    bindText: bindText,
    oneThingCard: oneThingCard,
    actionsCard: actionsCard,
    morningCard: morningCard,
    eveningCard: eveningCard
  };
})();
