/*
 * views/command.js —— 指挥中心：今天的行动界面
 * 今日关键问题 · 当前阶段 · 今日唯一重点 · 本周唯一核心结果 · 今日三个关键行动 · 方向与项目 · 本周概览
 */
(function () {
  'use strict';

  var App = window.LifeApp;
  var C = App.C;
  var UI = App.UI;
  var S = window.LifeShared;
  var el = UI.el;

  function keyQuestionCard(db, today) {
    var q = C.dailyPrompt(db, today);
    return el('section', { class: 'card card-soft', id: 'sec-question' }, [
      el('h3', { class: 'card-title', text: '今日关键问题' }),
      el('p', { class: 'lead', id: 'daily-question', text: q.text }),
      el('p', { class: 'hint', text: q.source + ' · 根据你自己的记录生成，不联网、不用 AI' })
    ]);
  }

  function phaseCard(db) {
    var p = db.profile;
    return el('section', { class: 'card', id: 'sec-phase' }, [
      el('h3', { class: 'card-title', text: '当前阶段' }),
      el('p', { class: 'lead-sm', text: p.quarterFocus || '尚未设置' }),
      el('p', { class: 'hint', text: p.yearTheme ? '年度主题：' + p.yearTheme : '年度主题：尚未设置' }),
      el('a', { class: 'link', href: '#/strategy/mission', text: '去设置 →' })
    ]);
  }

  /** 本周唯一核心结果：这一周只盯一个结果，写在 weeks 里 */
  function weekCoreCard(db, today) {
    var key = C.weekKey(today);
    var dates = C.weekDates(today);
    var week = db.weeks[key] || C.emptyWeek(key);
    var input = el('input', { type: 'text', class: 'field', id: 'week-core', maxlength: C.LIMITS.short, autocomplete: 'off', placeholder: '定义本周唯一核心结果' });
    input.value = week.coreResult;
    var done = el('input', { type: 'checkbox', id: 'week-core-done', class: 'todo-check' });
    done.checked = week.coreDone;

    input.addEventListener('input', function () {
      var w = App.ensureWeek(key);
      w.coreResult = input.value;
      App.changed(w);
    });
    input.addEventListener('blur', App.saveNow);
    done.addEventListener('change', function () {
      var w = App.ensureWeek(key);
      w.coreDone = done.checked;
      App.changed(w);
    });

    return el('section', { class: 'card', id: 'sec-week' }, [
      el('div', { class: 'card-head' }, [
        el('label', { class: 'card-title', for: 'week-core', text: '本周唯一核心结果' }),
        el('span', { class: 'muted', text: key.slice(5) + ' · ' + dates[0].slice(5) + ' ~ ' + dates[6].slice(5) })
      ]),
      input,
      el('label', { class: 'check-line', for: 'week-core-done' }, [done, el('span', { text: '已达成' })])
    ]);
  }

  function directionCard(db, today) {
    var goals = C.listGoals(db)
      .filter(function (g) { return g.status === 'active'; })
      .slice(0, 3);
    var body;
    if (!goals.length) {
      body = UI.emptyState('还没有进行中的目标。有了目标，每天的关键行动才有方向。', el('a', { class: 'btn btn-small', href: '#/strategy/goals', text: '去创建第一个目标' }));
    } else {
      body = el(
        'ul',
        { class: 'goal-mini-list' },
        goals.map(function (g) {
          var stats = C.goalActionStats(db, g.id);
          return el('li', null, [
            el(
              'button',
              { type: 'button', class: 'goal-mini', onclick: function () { App.actions.openGoal(g.id); } },
              [
                el('span', { class: 'goal-mini-head' }, [
                  el('strong', { text: g.title }),
                  UI.tag(C.HORIZON_LABEL[g.horizon]),
                  C.isGoalRisk(g, today) ? UI.tag('风险', 'danger') : null
                ]),
                UI.progress(g.progress),
                el('span', { class: 'muted', text: g.progress + '% · ' + S.deadlineText(g, today) + ' · 已推进 ' + stats.done + ' 次' })
              ]
            )
          ]);
        })
      );
    }
    return el('section', { class: 'card', id: 'sec-direction' }, [
      el('div', { class: 'card-head' }, [el('h3', { class: 'card-title', text: '方向与项目' }), el('a', { class: 'link', href: '#/strategy/goals', text: '全部目标 →' })]),
      body
    ]);
  }

  function weekOverview(db, today) {
    var s = C.weekStats(db, today);
    var m = C.goalMetrics(db, today);
    return el('div', { class: 'stat-row', id: 'week-stats' }, [
      UI.stat('本周记录', s.recorded + ' / 7 天'),
      UI.stat('平均状态评分', s.avgScore === null ? '—' : s.avgScore, { sub: s.avgScore === null ? '还没有评分' : '满分 10' }),
      UI.stat('关键行动完成', s.actionsDone + ' / ' + s.actionsTotal),
      UI.stat('待复盘决策', m.pendingDecisions, { href: '#/strategy/decisions', tone: m.pendingDecisions ? 'warn' : '' })
    ]);
  }

  App.registerView('command', {
    title: '指挥中心',
    render: function (page) {
      var db = App.getDb();
      var today = App.today();

      page.append(
        el('header', { class: 'page-head' }, [
          el('p', { class: 'eyebrow', text: '今天的行动界面' }),
          el('h2', { class: 'page-h', text: '保持聚焦，推进真正重要的结果。' }),
          el('p', { class: 'muted', id: 'today-date', text: C.formatDateCN(today) + ' ' + C.weekdayCN(today) }),
          el('div', { class: 'head-actions' }, [
            el('button', { type: 'button', class: 'btn btn-ghost btn-small', id: 'btn-go-morning', text: '写晨间计划', onclick: function () { App.actions.openDay(today, 'morning-state'); } }),
            el('button', { type: 'button', class: 'btn btn-ghost btn-small', id: 'btn-go-evening', text: '写晚间复盘', onclick: function () { App.actions.openDay(today, 'evening-review'); } })
          ])
        ]),
        el('div', { class: 'grid grid-wide-narrow' }, [keyQuestionCard(db, today), phaseCard(db)]),
        el('div', { class: 'grid grid-2' }, [S.oneThingCard(today), weekCoreCard(db, today)]),
        S.actionsCard(today),
        directionCard(db, today),
        weekOverview(db, today)
      );
    }
  });
})();
