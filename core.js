/*
 * core.js —— 人生管理系统的纯逻辑层
 *
 * 只放「不碰页面」的东西：日期规则、数据结构、校验归一化、目标/决策/周统计、搜索、合并、导出格式。
 * 这样既能在浏览器里用（window.LifeCore），也能在 Node 里直接跑测试：
 *     node --test
 *
 * 注意：本项目不使用 ES Module（type="module"），
 * 因为双击打开 index.html（file://）时，浏览器会拦截模块脚本。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LifeCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ───────────── 常量 ─────────────

  /** 数据结构版本。改结构时 +1，并在 migrate() 里补上升级逻辑。 */
  var SCHEMA_VERSION = 3;

  /** 「一天」从凌晨几点开始算。凌晨 4 点前写的记录，归到前一天。 */
  var DAY_START_HOUR = 4;

  /** 超过这么多天没导出备份，就在页面顶部提醒。 */
  var BACKUP_REMIND_DAYS = 7;

  /** 情绪标签（固定候选）。 */
  var MOODS = ['平静', '开心', '专注', '充实', '疲惫', '焦虑', '烦躁', '低落', '迷茫'];

  var HORIZONS = ['year', 'quarter', 'month'];
  var HORIZON_LABEL = { year: '年度', quarter: '季度', month: '月度' };
  var HORIZON_RANK = { year: 3, quarter: 2, month: 1 }; // 上级目标的层级必须更高

  var STATUSES = ['active', 'paused', 'done', 'dropped'];
  var STATUS_LABEL = { active: '进行中', paused: '暂停', done: '已完成', dropped: '已放弃' };

  var PRIORITIES = ['high', 'mid', 'low'];
  var PRIORITY_LABEL = { high: '高', mid: '中', low: '低' };

  /** 各类文本的长度上限。 */
  var LIMITS = { short: 200, long: 2000, title: 100, mission: 40, valueName: 20, valueNote: 200 };
  var MAX_MISSIONS = 6;
  var MAX_VALUES = 8;

  /** 「风险目标」：已逾期，或距截止不足 RISK_WINDOW_DAYS 天且进度低于 RISK_PROGRESS%。 */
  var RISK_WINDOW_DAYS = 30;
  var RISK_PROGRESS = 50;

  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var WEEK_RE = /^\d{4}-W\d{2}$/;
  // 记录 id：小写字母开头、至少含一个数字。必须含数字，才能挡住 constructor 这类 Object.prototype 上的同名成员。
  var ID_RE = /^[a-z](?=[a-z0-9]*[0-9])[a-z0-9]{5,39}$/;

  // ───────────── 日期工具（一律使用本地时间） ─────────────
  // 绝对不要用 toISOString() 取日期：它是 UTC，东八区早上 8 点前会得到「昨天」。

  function pad(n) {
    return (n < 10 ? '0' : '') + n;
  }

  /** Date → 'YYYY-MM-DD'（本地时间） */
  function formatDate(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  /** 'YYYY-MM-DD' → 当天本地零点的 Date；格式或日期非法返回 null */
  function parseDate(str) {
    if (typeof str !== 'string' || !DATE_RE.test(str)) return null;
    var y = +str.slice(0, 4);
    var m = +str.slice(5, 7);
    var d = +str.slice(8, 10);
    var date = new Date(y, m - 1, d);
    // 回读校验，挡掉 2026-02-31 这类会被自动进位的日期
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
    return date;
  }

  function isValidDate(str) {
    return parseDate(str) !== null;
  }

  /** 「逻辑上的今天」：凌晨 DAY_START_HOUR 点之前仍算前一天。 */
  function logicalToday(now) {
    var t = (now instanceof Date ? now : new Date()).getTime();
    return formatDate(new Date(t - DAY_START_HOUR * 3600 * 1000));
  }

  /** 日期加减 n 天，返回 'YYYY-MM-DD' */
  function shiftDate(str, n) {
    var d = parseDate(str);
    if (!d) return str;
    d.setDate(d.getDate() + n);
    return formatDate(d);
  }

  /** a 比 b 晚多少天（a、b 为 'YYYY-MM-DD'）；非法返回 null */
  function daysUntil(a, b) {
    var x = parseDate(a);
    var y = parseDate(b);
    if (!x || !y) return null;
    return Math.round((x - y) / 86400000);
  }

  /** '2026-12-11' → '2026年12月11日' */
  function formatDateCN(str) {
    var d = parseDate(str);
    if (!d) return str;
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  /** '2026-12-11' → '周五' */
  function weekdayCN(str) {
    var d = parseDate(str);
    return d ? WEEKDAYS[d.getDay()] : '';
  }

  /** 该日期所在的 ISO 周，如 '2026-W50'（周一为一周之始，跨年按 ISO 8601） */
  function weekKey(str) {
    var d = parseDate(str);
    if (!d) return '';
    var dayOfWeek = (d.getDay() + 6) % 7; // 周一 = 0
    d.setDate(d.getDate() - dayOfWeek + 3); // 移到本周周四，周四所在的年份就是 ISO 年份
    var year = d.getFullYear();
    var jan4 = new Date(year, 0, 4);
    var week = 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
    return year + '-W' + pad(week);
  }

  /** 该日期所在周的 7 天（周一到周日） */
  function weekDates(str) {
    var d = parseDate(str);
    if (!d) return [];
    var monday = shiftDate(str, -((d.getDay() + 6) % 7));
    var out = [];
    for (var i = 0; i < 7; i++) out.push(shiftDate(monday, i));
    return out;
  }

  // ───────────── 通用小工具 ─────────────

  function isObj(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function str(v, max) {
    return typeof v === 'string' ? v.slice(0, max) : '';
  }

  function timestamp(v) {
    return typeof v === 'number' && isFinite(v) && v > 0 ? Math.floor(v) : 0;
  }

  function pick(v, list, fallback) {
    return list.indexOf(v) !== -1 ? v : fallback;
  }

  function eachOwn(obj, fn) {
    for (var k in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) fn(k, obj[k]);
    }
  }

  /** 生成记录 id：前缀 + 时间 + 随机 + 一位数字（保证满足 ID_RE 的「至少含数字」） */
  function newId(prefix) {
    return (prefix || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + Math.floor(Math.random() * 10);
  }

  // ───────────── 数据结构 ─────────────

  function emptyProfile() {
    return { missions: [], values: [], yearTheme: '', quarterFocus: '', updatedAt: 0 };
  }

  function createEmptyDb(now) {
    return {
      schemaVersion: SCHEMA_VERSION,
      days: {},
      workReviews: {},
      weeks: {},
      goals: {},
      decisions: {},
      profile: emptyProfile(),
      meta: { createdAt: typeof now === 'number' ? now : Date.now(), lastExportAt: 0 }
    };
  }

  function emptyDay(date) {
    return {
      date: date,
      oneThing: '', // 今天唯一重点
      top3: [], // 今日三个关键行动 [{ text, done, goalId }]，最多 3 条
      morning: { state: '', plan: '' },
      evening: { done: '', score: null, review: '', moods: [], tomorrow: '' },
      updatedAt: 0 // 最后修改时间（毫秒），合并导入时用它判断谁更新
    };
  }

  function emptyWeek(week) {
    return { week: week, coreResult: '', coreDone: false, wentWell: '', stuck: '', nextAdjust: '', updatedAt: 0 };
  }

  /**
   * 把任意输入整理成合法的一天记录：补默认值、纠正类型、截断过长文本。
   * 导入文件、读取旧数据都必须经过它——这是抵御脏数据的唯一关口。
   */
  function normalizeDay(raw, date) {
    var r = isObj(raw) ? raw : {};
    var m = isObj(r.morning) ? r.morning : {};
    var e = isObj(r.evening) ? r.evening : {};

    var top3 = [];
    if (Array.isArray(r.top3)) {
      for (var i = 0; i < r.top3.length && top3.length < 3; i++) {
        var t = r.top3[i];
        if (!isObj(t)) continue;
        var text = str(t.text, LIMITS.short);
        if (text.trim() === '') continue;
        top3.push({
          text: text,
          done: t.done === true,
          goalId: typeof t.goalId === 'string' && ID_RE.test(t.goalId) ? t.goalId : ''
        });
      }
    }

    var score = e.score;
    if (!(typeof score === 'number' && score % 1 === 0 && score >= 1 && score <= 10)) score = null;

    var moods = [];
    if (Array.isArray(e.moods)) {
      for (var j = 0; j < e.moods.length; j++) {
        var mood = e.moods[j];
        if (MOODS.indexOf(mood) !== -1 && moods.indexOf(mood) === -1) moods.push(mood);
      }
    }

    return {
      date: date,
      oneThing: str(r.oneThing, LIMITS.short),
      top3: top3,
      morning: { state: str(m.state, LIMITS.short), plan: str(m.plan, LIMITS.long) },
      evening: {
        done: str(e.done, LIMITS.long),
        score: score,
        review: str(e.review, LIMITS.long),
        moods: moods,
        tomorrow: str(e.tomorrow, LIMITS.short)
      },
      updatedAt: timestamp(r.updatedAt)
    };
  }

  function normalizeWeek(raw, week) {
    var r = isObj(raw) ? raw : {};
    return {
      week: week,
      coreResult: str(r.coreResult, LIMITS.short),
      coreDone: r.coreDone === true,
      wentWell: str(r.wentWell, LIMITS.long),
      stuck: str(r.stuck, LIMITS.long),
      nextAdjust: str(r.nextAdjust, LIMITS.long),
      updatedAt: timestamp(r.updatedAt)
    };
  }

  /** 目标。标题为空视为无效，返回 null。 */
  function normalizeGoal(raw, id) {
    var r = isObj(raw) ? raw : {};
    var title = str(r.title, LIMITS.title).trim();
    if (!title) return null;
    var progress = typeof r.progress === 'number' && isFinite(r.progress) ? Math.round(Math.min(100, Math.max(0, r.progress))) : 0;
    return {
      id: id,
      title: title,
      why: str(r.why, LIMITS.long),
      horizon: pick(r.horizon, HORIZONS, 'quarter'),
      status: pick(r.status, STATUSES, 'active'),
      priority: pick(r.priority, PRIORITIES, 'mid'),
      deadline: isValidDate(r.deadline) ? r.deadline : '',
      progress: progress,
      parentId: typeof r.parentId === 'string' && ID_RE.test(r.parentId) && r.parentId !== id ? r.parentId : '',
      createdAt: timestamp(r.createdAt),
      updatedAt: timestamp(r.updatedAt),
      deleted: r.deleted === true // 墓碑：删除也要能随合并导入传播，不能直接抹掉
    };
  }

  /** 决策日志条目。标题为空视为无效，返回 null。 */
  function normalizeDecision(raw, id) {
    var r = isObj(raw) ? raw : {};
    var title = str(r.title, LIMITS.title).trim();
    if (!title) return null;
    return {
      id: id,
      title: title,
      date: isValidDate(r.date) ? r.date : '',
      context: str(r.context, LIMITS.long),
      choice: str(r.choice, LIMITS.long),
      expected: str(r.expected, LIMITS.long),
      reviewDate: isValidDate(r.reviewDate) ? r.reviewDate : '',
      outcome: str(r.outcome, LIMITS.long), // 到期复盘时填：实际发生了什么
      createdAt: timestamp(r.createdAt),
      updatedAt: timestamp(r.updatedAt),
      deleted: r.deleted === true
    };
  }

  function normalizeProfile(raw) {
    var r = isObj(raw) ? raw : {};
    var missions = [];
    if (Array.isArray(r.missions)) {
      r.missions.forEach(function (m) {
        var s = str(m, LIMITS.mission).trim();
        if (s && missions.length < MAX_MISSIONS) missions.push(s);
      });
    }
    var values = [];
    if (Array.isArray(r.values)) {
      r.values.forEach(function (v) {
        if (!isObj(v)) return;
        var name = str(v.name, LIMITS.valueName).trim();
        if (name && values.length < MAX_VALUES) values.push({ name: name, note: str(v.note, LIMITS.valueNote) });
      });
    }
    return {
      missions: missions,
      values: values,
      yearTheme: str(r.yearTheme, LIMITS.title),
      quarterFocus: str(r.quarterFocus, LIMITS.title),
      updatedAt: timestamp(r.updatedAt)
    };
  }

  function listWorkReviews(db) {
    return Object.values(db.workReviews).sort(function (a, b) {
      return b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt;
    });
  }

  // 按明确线索归类，不确定的内容放在工作记录中供本人核对。
  function extractWorkReview(source) {
    var parts = { summary: [], stuck: [], insight: [], next: [] };
    str(source, 6000).split(/[。！？；;\n]+|[，,](?!\d)|\s+(?=明天|明早|明日|下一步|卡在|发现|学到)|(?=但是|不过|接下来|然后明天)/).forEach(function (part) {
      var s = part.trim();
      if (!s) return;
      var key = /明天|明早|明日|下周|下一步|接下来|计划|打算|下次|待办|后续/.test(s) ? 'next'
        : /卡在|卡住|卡点|困难|阻碍|问题|没能|没完成|未完成|没拿到|缺少|失败|还没|等反馈|延迟|受阻|不顺/.test(s) ? 'stuck'
        : /学到|发现|意识到|收获|反思|体会|明白|教训|感受/.test(s) ? 'insight' : 'summary';
      parts[key].push(s);
    });
    Object.keys(parts).forEach(function (k) { parts[k] = parts[k].join('\n'); });
    return parts;
  }

  function normalizeWorkReview(r, id) {
    return {
      id: id, date: r.date, source: str(r.source, 6000), summary: str(r.summary, 6000),
      stuck: str(r.stuck, 6000), insight: str(r.insight, 6000), next: str(r.next, 6000),
      updatedAt: timestamp(r.updatedAt)
    };
  }

  /** 整库归一化：丢弃非法的 key、非法字段，保证后续代码可以放心读写。 */
  function normalizeDb(raw) {
    var db = createEmptyDb(Date.now());
    if (!isObj(raw)) return db;

    if (isObj(raw.days)) {
      eachOwn(raw.days, function (k, v) {
        if (isValidDate(k)) db.days[k] = normalizeDay(v, k);
      });
    }
    if (isObj(raw.workReviews)) {
      var today = logicalToday();
      eachOwn(raw.workReviews, function (id, r) {
        if (!ID_RE.test(id) || !isObj(r) || !isValidDate(r.date) || r.date > today) return;
        var item = normalizeWorkReview(r, id);
        if (item.source.trim()) db.workReviews[id] = item;
      });
    }
    if (isObj(raw.weeks)) {
      eachOwn(raw.weeks, function (k, v) {
        if (WEEK_RE.test(k)) db.weeks[k] = normalizeWeek(v, k);
      });
    }
    if (isObj(raw.goals)) {
      eachOwn(raw.goals, function (k, v) {
        if (!ID_RE.test(k)) return;
        var g = normalizeGoal(v, k);
        if (g) db.goals[k] = g;
      });
      // 上级目标的层级必须比自己高，否则解除关联（顺带保证不会出现环）
      eachOwn(db.goals, function (k, g) {
        var p = g.parentId && db.goals[g.parentId];
        if (p && HORIZON_RANK[p.horizon] <= HORIZON_RANK[g.horizon]) g.parentId = '';
      });
    }
    if (isObj(raw.decisions)) {
      eachOwn(raw.decisions, function (k, v) {
        if (!ID_RE.test(k)) return;
        var d = normalizeDecision(v, k);
        if (d) db.decisions[k] = d;
      });
    }
    db.profile = normalizeProfile(raw.profile);
    if (isObj(raw.meta)) {
      db.meta.createdAt = timestamp(raw.meta.createdAt) || db.meta.createdAt;
      db.meta.lastExportAt = timestamp(raw.meta.lastExportAt);
    }
    return db;
  }

  /**
   * 旧版本数据升级到当前版本。
   * v1 → v2：新增 goals / decisions / profile、top3.goalId、evening.tomorrow、weeks.coreResult。
   * 这些字段都由 normalize* 补默认值，所以这里只需要抬版本号。
   */
  function migrate(raw) {
    if (raw.schemaVersion === undefined || raw.schemaVersion < 2) raw.schemaVersion = 2;
    if (raw.schemaVersion === 2) {
      raw.workReviews = {};
      raw.schemaVersion = 3;
    }
    return raw;
  }

  /**
   * 解析一段 JSON 文本（备份文件或本地存储的内容）。
   * 返回 { ok:true, db } 或 { ok:false, error, newer? }。
   */
  function parseBackup(text) {
    var raw;
    try {
      raw = JSON.parse(text);
    } catch (e) {
      return { ok: false, error: '这不是有效的 JSON 文件。' };
    }
    if (!isObj(raw) || !isObj(raw.days)) {
      return { ok: false, error: '文件内容不像是本系统导出的备份。' };
    }
    var version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1;
    if (version > SCHEMA_VERSION) {
      return {
        ok: false,
        newer: true,
        error: '这份数据来自更新版本的系统（v' + version + '），当前版本（v' + SCHEMA_VERSION + '）无法安全读取。'
      };
    }
    return { ok: true, db: normalizeDb(migrate(raw)) };
  }

  // ───────────── 判断与列表 ─────────────

  /** 这一天是否没有任何实质内容（打开过页面但什么都没写） */
  function isDayEmpty(day) {
    if (!day) return true;
    return (
      day.oneThing.trim() === '' &&
      day.top3.length === 0 &&
      day.morning.state.trim() === '' &&
      day.morning.plan.trim() === '' &&
      day.evening.done.trim() === '' &&
      day.evening.review.trim() === '' &&
      day.evening.tomorrow.trim() === '' &&
      day.evening.score === null &&
      day.evening.moods.length === 0
    );
  }

  function isWeekEmpty(w) {
    return !w || (!w.coreResult.trim() && !w.wentWell.trim() && !w.stuck.trim() && !w.nextAdjust.trim());
  }

  function isProfileEmpty(p) {
    return !p || (p.missions.length === 0 && p.values.length === 0 && !p.yearTheme.trim() && !p.quarterFocus.trim());
  }

  /** 有内容的日期，从新到旧 */
  function listDates(db) {
    return Object.keys(db.days)
      .filter(function (d) {
        return !isDayEmpty(db.days[d]);
      })
      .sort()
      .reverse();
  }

  /** 排序：进行中 > 暂停 > 已完成 > 已放弃；其次优先级；其次截止日（没有的排后）；其次创建时间 */
  function goalOrder(a, b) {
    var s = STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status);
    if (s) return s;
    var p = PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority);
    if (p) return p;
    if (a.deadline !== b.deadline) {
      if (!a.deadline) return 1;
      if (!b.deadline) return -1;
      return a.deadline < b.deadline ? -1 : 1;
    }
    return a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1);
  }

  /** 未删除的目标，已排序 */
  function listGoals(db) {
    var out = [];
    eachOwn(db.goals, function (k, g) {
      if (!g.deleted) out.push(g);
    });
    return out.sort(goalOrder);
  }

  /** 「现在最重要的目标」：进行中的目标里排第一的 */
  function topGoal(db) {
    var list = listGoals(db);
    for (var i = 0; i < list.length; i++) if (list[i].status === 'active') return list[i];
    return null;
  }

  function isGoalRisk(g, today) {
    if (g.status !== 'active' || !g.deadline) return false;
    var left = daysUntil(g.deadline, today);
    return left < 0 || (left <= RISK_WINDOW_DAYS && g.progress < RISK_PROGRESS);
  }

  /** 某个目标已被推进的证据：关联到它且已完成的关键行动数、最近一次日期 */
  function goalActionStats(db, goalId) {
    var count = 0;
    var last = '';
    eachOwn(db.days, function (date, day) {
      day.top3.forEach(function (t) {
        if (t.goalId === goalId && t.done) {
          count++;
          if (date > last) last = date;
        }
      });
    });
    return { done: count, lastDate: last };
  }

  function listDecisions(db) {
    var out = [];
    eachOwn(db.decisions, function (k, d) {
      if (!d.deleted) out.push(d);
    });
    return out.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return b.createdAt - a.createdAt;
    });
  }

  /** 到了复盘日期、还没写「实际结果」的决策，按复盘日期从早到晚 */
  function pendingDecisions(db, today) {
    return listDecisions(db)
      .filter(function (d) {
        return d.reviewDate && d.reviewDate <= today && d.outcome.trim() === '';
      })
      .sort(function (a, b) {
        return a.reviewDate < b.reviewDate ? -1 : 1;
      });
  }

  function goalMetrics(db, today) {
    var m = { active: 0, risk: 0, due30: 0, pendingDecisions: pendingDecisions(db, today).length };
    listGoals(db).forEach(function (g) {
      if (g.status !== 'active') return;
      m.active++;
      if (isGoalRisk(g, today)) m.risk++;
      if (g.deadline) {
        var left = daysUntil(g.deadline, today);
        if (left >= 0 && left <= 30) m.due30++;
      }
    });
    return m;
  }

  /** 某周的汇总：有记录的天数、评分均值、关键行动完成数 */
  function weekStats(db, dateStr) {
    var dates = weekDates(dateStr);
    var s = { dates: dates, recorded: 0, avgScore: null, actionsDone: 0, actionsTotal: 0 };
    var sum = 0;
    var n = 0;
    dates.forEach(function (d) {
      var day = db.days[d];
      if (!day || isDayEmpty(day)) return;
      s.recorded++;
      if (day.evening.score !== null) {
        sum += day.evening.score;
        n++;
      }
      day.top3.forEach(function (t) {
        s.actionsTotal++;
        if (t.done) s.actionsDone++;
      });
    });
    if (n) s.avgScore = Math.round((sum / n) * 10) / 10;
    return s;
  }

  /** 是否有任何值得备份的内容 */
  function hasAnyData(db) {
    if (Object.keys(db.workReviews).length || listDates(db).length) return true;
    if (listGoals(db).length || listDecisions(db).length) return true;
    if (!isProfileEmpty(db.profile)) return true;
    var any = false;
    eachOwn(db.weeks, function (k, w) {
      if (!isWeekEmpty(w)) any = true;
    });
    return any;
  }

  /** 距离上次备份过了多少天；没有任何数据时返回 0（不需要提醒） */
  function daysSinceBackup(db, now) {
    if (!hasAnyData(db)) return 0;
    var base = db.meta.lastExportAt || db.meta.createdAt;
    var t = typeof now === 'number' ? now : Date.now();
    return Math.max(0, Math.floor((t - base) / 86400000));
  }

  // ───────────── 今日关键问题（本地确定性规则，不用 AI、不联网） ─────────────

  /**
   * 根据你自己的数据，挑一个今天最值得想的问题。优先级从高到低：
   * 昨晚写下的「明日重点」→ 到期未复盘的决策 → 最紧迫的风险目标 → 通用问题。
   */
  function dailyPrompt(db, today) {
    var yesterday = db.days[shiftDate(today, -1)];
    if (yesterday && yesterday.evening.tomorrow.trim()) {
      return {
        source: '来自昨晚的复盘',
        text: '昨晚你写下今天的重点是「' + yesterday.evening.tomorrow.trim() + '」。它现在还是最重要的吗？'
      };
    }
    var pending = pendingDecisions(db, today)[0];
    if (pending) {
      return {
        source: '来自决策日志',
        text: '「' + pending.title + '」到了复盘时间。当初预期：' + (pending.expected.trim() || '（没写）') + '。实际发生了什么？'
      };
    }
    var risky = listGoals(db)
      .filter(function (g) {
        return isGoalRisk(g, today);
      })
      .sort(function (a, b) {
        return a.deadline < b.deadline ? -1 : 1;
      })[0];
    if (risky) {
      var left = daysUntil(risky.deadline, today);
      return {
        source: '来自目标',
        text:
          '「' + risky.title + '」' + (left < 0 ? '已逾期 ' + -left + ' 天' : '还剩 ' + left + ' 天') + '，进度 ' + risky.progress + '%。今天哪一步能让它往前动一格？'
      };
    }
    return { source: '通用问题', text: '如果今天只能做成一件事，会是什么？' };
  }

  // ───────────── 搜索 ─────────────

  function excerpt(text, term) {
    var i = text.toLowerCase().indexOf(term);
    if (i === -1) return '';
    var start = Math.max(0, i - 14);
    return (start > 0 ? '…' : '') + text.slice(start, i + term.length + 30).replace(/\s+/g, ' ');
  }

  function firstHit(fields, term) {
    for (var i = 0; i < fields.length; i++) {
      var hit = fields[i] ? excerpt(fields[i], term) : '';
      if (hit) return hit;
    }
    return '';
  }

  /** 全局搜索：目标、决策、每日记录。大小写不敏感的子串匹配。 */
  function search(db, query, limit) {
    var term = typeof query === 'string' ? query.trim().toLowerCase() : '';
    var out = [];
    if (!term) return out;
    var max = limit || 30;

    listGoals(db).forEach(function (g) {
      var hit = firstHit([g.title, g.why], term);
      if (hit) out.push({ type: 'goal', id: g.id, title: g.title, snippet: hit });
    });
    listDecisions(db).forEach(function (d) {
      var hit = firstHit([d.title, d.context, d.choice, d.expected, d.outcome], term);
      if (hit) out.push({ type: 'decision', id: d.id, title: d.title, snippet: hit });
    });
    listDates(db).forEach(function (date) {
      var d = db.days[date];
      var fields = [d.oneThing, d.evening.review, d.evening.tomorrow, d.evening.done, d.morning.state, d.morning.plan];
      d.top3.forEach(function (t) {
        fields.push(t.text);
      });
      var hit = firstHit(fields, term);
      if (hit) out.push({ type: 'day', id: date, title: formatDateCN(date) + ' ' + weekdayCN(date), snippet: hit });
    });
    return out.slice(0, max);
  }

  // ───────────── 合并导入 ─────────────

  function sameContent(a, b) {
    var x = JSON.stringify(Object.assign({}, a, { updatedAt: 0 }));
    var y = JSON.stringify(Object.assign({}, b, { updatedAt: 0 }));
    return x === y;
  }

  function mergeTable(base, incoming, stats) {
    var out = Object.assign({}, base);
    eachOwn(incoming, function (key, inc) {
      var cur = out[key];
      if (!cur) {
        out[key] = inc;
        stats.added++;
      } else if (sameContent(cur, inc)) {
        stats.same++;
      } else if (inc.updatedAt > cur.updatedAt) {
        out[key] = inc; // 导入的更新 → 采用导入的
        stats.replaced++;
      } else {
        stats.keptLocal++; // 本地的更新（或同时间）→ 保留本地
      }
    });
    return out;
  }

  function mergeProfile(base, inc, stats) {
    if (isProfileEmpty(inc)) return base;
    if (isProfileEmpty(base)) {
      stats.added++;
      return inc;
    }
    if (sameContent(base, inc)) {
      stats.same++;
      return base;
    }
    if (inc.updatedAt > base.updatedAt) {
      stats.replaced++;
      return inc;
    }
    stats.keptLocal++;
    return base;
  }

  /**
   * 合并两份数据，不修改入参。
   * 规则：以「条」为单位（一天、一个目标、一条决策、一周……），
   * 同一条两边都有且内容不同时，updatedAt 更大的赢；相等则保留本地。
   * 本地独有的永远保留——导入不会删除任何已有记录（删除是用 deleted 墓碑表达的，同样按 updatedAt 比较）。
   */
  function mergeDb(base, incoming) {
    var stats = { added: 0, replaced: 0, keptLocal: 0, same: 0 };
    var merged = {
      schemaVersion: SCHEMA_VERSION,
      days: mergeTable(base.days, incoming.days, stats),
      workReviews: mergeTable(base.workReviews, incoming.workReviews, stats),
      weeks: mergeTable(base.weeks, incoming.weeks, stats),
      goals: mergeTable(base.goals, incoming.goals, stats),
      decisions: mergeTable(base.decisions, incoming.decisions, stats),
      profile: mergeProfile(base.profile, incoming.profile, stats),
      meta: Object.assign({}, base.meta)
    };
    return { db: merged, stats: stats };
  }

  // ───────────── 导出 ─────────────

  /** 导出为 JSON 文本（完整备份，可导入恢复） */
  function toBackupJson(db, now) {
    var t = typeof now === 'number' ? now : Date.now();
    var out = {
      app: 'life-os',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: t,
      days: db.days,
      workReviews: db.workReviews,
      weeks: db.weeks,
      goals: db.goals,
      decisions: db.decisions,
      profile: db.profile,
      meta: Object.assign({}, db.meta, { lastExportAt: t })
    };
    return JSON.stringify(out, null, 2);
  }

  function mdField(label, value) {
    if (!value) return [];
    if (value.indexOf('\n') === -1) return ['- ' + label + '：' + value];
    var lines = ['- ' + label + '：'];
    value.split('\n').forEach(function (line) {
      lines.push('  ' + line);
    });
    return lines;
  }

  function mdStrategy(db) {
    var lines = [];
    var p = db.profile;
    var goals = listGoals(db);
    var decisions = listDecisions(db);
    if (isProfileEmpty(p) && !goals.length && !decisions.length) return lines;

    lines.push('## 战略', '');
    if (p.missions.length) lines.push('### 人生使命', '', p.missions.map(function (m) { return '- ' + m; }).join('\n'), '');
    if (p.values.length) {
      lines.push('### 核心价值观', '');
      p.values.forEach(function (v) {
        lines.push('- ' + v.name + (v.note ? '：' + v.note : ''));
      });
      lines.push('');
    }
    lines = lines.concat(mdField('年度主题', p.yearTheme), mdField('季度重点', p.quarterFocus));
    if (p.yearTheme || p.quarterFocus) lines.push('');

    if (goals.length) {
      lines.push('### 目标', '');
      goals.forEach(function (g) {
        var meta = [HORIZON_LABEL[g.horizon], STATUS_LABEL[g.status], '优先级' + PRIORITY_LABEL[g.priority], '进度 ' + g.progress + '%'];
        if (g.deadline) meta.push('截止 ' + g.deadline);
        lines.push('- **' + g.title + '**（' + meta.join('，') + '）');
        if (g.why) lines.push('  - 为什么：' + g.why.replace(/\n/g, ' '));
      });
      lines.push('');
    }
    if (decisions.length) {
      lines.push('### 决策日志', '');
      decisions.forEach(function (d) {
        lines.push('- **' + d.title + '**' + (d.date ? '（' + d.date + '）' : ''));
        if (d.choice) lines.push('  - 选择：' + d.choice.replace(/\n/g, ' '));
        if (d.expected) lines.push('  - 预期：' + d.expected.replace(/\n/g, ' '));
        if (d.outcome) lines.push('  - 实际结果：' + d.outcome.replace(/\n/g, ' '));
        else if (d.reviewDate) lines.push('  - 待复盘：' + d.reviewDate);
      });
      lines.push('');
    }
    return lines;
  }

  /**
   * 导出为 Markdown：给人看，也方便整段丢给 AI 做周/月复盘。
   * 只用于阅读，不能用来导入恢复。
   */
  function toMarkdown(db) {
    var dates = listDates(db).reverse(); // 从旧到新，读起来像时间线
    var goalTitle = function (id) {
      var g = db.goals[id];
      return g && !g.deleted ? g.title : '';
    };
    var lines = ['# 人生管理系统 · 记录导出', '', '共 ' + dates.length + ' 天有记录。', ''];
    lines = lines.concat(mdStrategy(db));

    dates.forEach(function (date) {
      var day = db.days[date];
      lines.push('## ' + date + ' ' + weekdayCN(date), '');
      lines = lines.concat(mdField('唯一重点', day.oneThing));
      if (day.top3.length) {
        lines.push('- 关键行动：');
        day.top3.forEach(function (t) {
          var g = t.goalId ? goalTitle(t.goalId) : '';
          lines.push('  - [' + (t.done ? 'x' : ' ') + '] ' + t.text + (g ? '（目标：' + g + '）' : ''));
        });
      }
      lines = lines.concat(mdField('当前状态', day.morning.state));
      lines = lines.concat(mdField('今日计划', day.morning.plan));
      lines = lines.concat(mdField('完成了什么', day.evening.done));
      if (day.evening.score !== null) lines.push('- 状态评分：' + day.evening.score + '/10');
      if (day.evening.moods.length) lines.push('- 情绪：' + day.evening.moods.join('、'));
      lines = lines.concat(mdField('一句话复盘', day.evening.review));
      lines = lines.concat(mdField('明日重点', day.evening.tomorrow));
      lines.push('');
    });
    return lines.join('\n');
  }

  return {
    SCHEMA_VERSION: SCHEMA_VERSION,
    DAY_START_HOUR: DAY_START_HOUR,
    BACKUP_REMIND_DAYS: BACKUP_REMIND_DAYS,
    MOODS: MOODS,
    HORIZONS: HORIZONS,
    HORIZON_LABEL: HORIZON_LABEL,
    HORIZON_RANK: HORIZON_RANK,
    STATUSES: STATUSES,
    STATUS_LABEL: STATUS_LABEL,
    PRIORITIES: PRIORITIES,
    PRIORITY_LABEL: PRIORITY_LABEL,
    LIMITS: LIMITS,
    MAX_MISSIONS: MAX_MISSIONS,
    MAX_VALUES: MAX_VALUES,
    RISK_WINDOW_DAYS: RISK_WINDOW_DAYS,
    RISK_PROGRESS: RISK_PROGRESS,
    formatDate: formatDate,
    parseDate: parseDate,
    isValidDate: isValidDate,
    logicalToday: logicalToday,
    shiftDate: shiftDate,
    daysUntil: daysUntil,
    formatDateCN: formatDateCN,
    weekdayCN: weekdayCN,
    weekKey: weekKey,
    weekDates: weekDates,
    newId: newId,
    createEmptyDb: createEmptyDb,
    emptyDay: emptyDay,
    emptyWeek: emptyWeek,
    emptyProfile: emptyProfile,
    normalizeDay: normalizeDay,
    normalizeWeek: normalizeWeek,
    normalizeGoal: normalizeGoal,
    normalizeDecision: normalizeDecision,
    normalizeProfile: normalizeProfile,
    listWorkReviews: listWorkReviews,
    extractWorkReview: extractWorkReview,
    normalizeWorkReview: normalizeWorkReview,
    normalizeDb: normalizeDb,
    parseBackup: parseBackup,
    isDayEmpty: isDayEmpty,
    isWeekEmpty: isWeekEmpty,
    isProfileEmpty: isProfileEmpty,
    listDates: listDates,
    listGoals: listGoals,
    topGoal: topGoal,
    isGoalRisk: isGoalRisk,
    goalActionStats: goalActionStats,
    listDecisions: listDecisions,
    pendingDecisions: pendingDecisions,
    goalMetrics: goalMetrics,
    weekStats: weekStats,
    hasAnyData: hasAnyData,
    daysSinceBackup: daysSinceBackup,
    dailyPrompt: dailyPrompt,
    search: search,
    mergeDb: mergeDb,
    toBackupJson: toBackupJson,
    toMarkdown: toMarkdown
  };
});
