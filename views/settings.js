/*
 * views/settings.js —— 设置与数据：备份 / 恢复 / 存储状态 / 清空
 */
(function () {
  'use strict';

  var App = window.LifeApp;
  var C = App.C;
  var UI = App.UI;
  var el = UI.el;

  var MAX_IMPORT_BYTES = 20 * 1024 * 1024;

  function showMsg(text, kind) {
    var m = document.getElementById('data-msg');
    if (!m) return;
    m.textContent = text;
    m.className = 'msg msg-' + (kind || 'ok');
    m.hidden = false;
  }

  function download(filename, text, mime) {
    var url = URL.createObjectURL(new Blob([text], { type: mime }));
    var a = el('a', { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1500);
  }

  function exportJson() {
    App.saveNow();
    var db = App.getDb();
    download('life-os-backup-' + C.logicalToday() + '.json', C.toBackupJson(db), 'application/json');
    if (!App.isReadOnly()) {
      db.meta.lastExportAt = Date.now();
      App.persist();
    }
    showMsg('已导出。请把文件放到云盘或其他安全的地方。');
    renderBackupInfo();
  }

  function exportMarkdown() {
    App.saveNow();
    download('life-os-notes-' + C.logicalToday() + '.md', C.toMarkdown(App.getDb()), 'text/markdown');
    showMsg('已导出 Markdown。它用于阅读和交给 AI 复盘，不能用来恢复数据；要恢复请用 JSON 备份。');
  }

  function importFile(file) {
    if (App.isReadOnly()) {
      showMsg('当前为只读状态，无法导入。请先刷新页面获取最新版本。', 'error');
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      showMsg('文件太大（超过 20MB），不像是备份文件。', 'error');
      return;
    }
    file
      .text()
      .then(function (text) {
        var res = C.parseBackup(text);
        if (!res.ok) {
          showMsg(res.error, 'error');
          return;
        }
        App.saveNow();
        var merged = C.mergeDb(App.getDb(), res.db);
        var s = merged.stats;
        var ok = App.replaceDb(merged.db); // 会重新渲染本页，所以提示要在它之后显示
        var msg =
          '导入完成：新增 ' + s.added + ' 条，更新 ' + s.replaced + ' 条（导入的更新），' +
          '保留本地较新的 ' + s.keptLocal + ' 条，内容相同 ' + s.same + ' 条。';
        showMsg(ok ? msg : msg + ' 但写入浏览器失败，请先导出备份。', ok ? 'ok' : 'error');
      })
      .catch(function () {
        showMsg('读取文件失败，请重试。', 'error');
      });
  }

  function openClearDialog() {
    var n = C.listDates(App.getDb()).length;
    var confirmInput = el('input', { type: 'text', class: 'field', id: 'clear-confirm', autocomplete: 'off' });
    UI.formDialog({
      title: '确认清空全部数据？',
      submitLabel: '确认清空',
      body: [
        el('p', { class: 'muted', text: '将删除这台设备上的全部记录（' + n + ' 天每日记录，以及全部下班复盘、周记录、目标、决策、使命），此操作无法撤销。' }),
        el('button', { type: 'button', class: 'btn btn-ghost btn-block', id: 'clear-export', text: '先导出一份备份', onclick: exportJson }),
        UI.row('请输入「清空」二字以确认', confirmInput)
      ],
      onSubmit: function () {
        if (confirmInput.value.trim() !== '清空') return '请输入「清空」二字以确认。';
        App.clearAll();
        showMsg('已清空全部数据。');
      }
    });
  }

  function renderBackupInfo() {
    var box = document.getElementById('backup-info');
    if (!box) return;
    var db = App.getDb();
    var last = db.meta.lastExportAt
      ? '上次导出：' + C.formatDate(new Date(db.meta.lastExportAt)) + '（' + Math.floor((Date.now() - db.meta.lastExportAt) / 86400000) + ' 天前）'
      : '还没有导出过备份。';
    var goals = C.listGoals(db).length;
    var decisions = C.listDecisions(db).length;
    box.textContent = '共 ' + C.listDates(db).length + ' 天每日记录、' + goals + ' 个目标、' + decisions + ' 条决策、' + Object.keys(db.workReviews).length + ' 条下班复盘。' + last;
  }

  function storageCard() {
    var list = el('ul', { class: 'info-list', id: 'storage-info' });
    var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    list.append(
      el('li', { text: '数据位置：仅保存在这台设备的浏览器里，不联网、不上传。' }),
      el('li', { text: '运行方式：' + (standalone ? '已安装到主屏幕（推荐）' : location.protocol === 'file:' ? '本地文件直接打开' : '在浏览器中打开') })
    );
    var persistLi = el('li', { text: '存储保护：检测中…' });
    list.append(persistLi);
    if (navigator.storage && navigator.storage.persisted) {
      navigator.storage
        .persisted()
        .then(function (p) {
          persistLi.textContent = p
            ? '存储保护：已启用，浏览器不会在空间紧张时自动清理。'
            : '存储保护：未启用，浏览器在空间紧张或长期不用时可能清理数据。请定期导出备份。';
        })
        .catch(function () {
          persistLi.textContent = '存储保护：无法检测。';
        });
    } else {
      persistLi.textContent = '存储保护：当前浏览器不支持，请定期导出备份。';
    }
    if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !standalone) {
      list.append(el('li', { class: 'warn-text', text: 'iPhone 提示：请用 Safari 打开本页并「添加到主屏幕」。否则几天不打开，系统可能清掉数据。' }));
    }
    return el('section', { class: 'card' }, [el('h3', { class: 'card-title', text: '存储状态' }), list]);
  }

  App.registerView('settings', {
    title: '设置与数据',
    render: function (page) {
      var fileInput = el('input', { type: 'file', id: 'import-file', accept: 'application/json,.json', hidden: true });
      fileInput.addEventListener('change', function () {
        var file = fileInput.files && fileInput.files[0];
        if (file) importFile(file);
        fileInput.value = ''; // 允许重复选择同一个文件
      });

      page.append(
        el('header', { class: 'page-head' }, [
          el('p', { class: 'eyebrow', text: 'SETTINGS' }),
          el('h2', { class: 'page-h', text: '设置与数据' }),
          el('p', { class: 'muted', text: '数据只属于你自己：存在本机，备份由你掌控。' })
        ]),
        el('section', { class: 'card' }, [
          el('h3', { class: 'card-title', text: '下班复盘' }),
          el('p', { class: 'hint', text: '启用后，可在复盘中心整理工作记录、查看历史。停用会隐藏入口，保留数据。此开关仅对本机生效。' }),
          el('button', { class: 'btn btn-ghost', id: 'work-toggle', text: App.workEnabled() ? '停用下班复盘' : '启用下班复盘',
            onclick: function () { if (!App.toggleWork()) showMsg('无法保存设置，请检查浏览器存储权限。', 'error'); }
          })
        ]),
        el('section', { class: 'card' }, [
          el('h3', { class: 'card-title', text: '备份与恢复' }),
          el('p', { class: 'hint', text: '完整 JSON 备份包含下班复盘原文与要点，即使已停用也会导出。Markdown 不含下班复盘。' }),
          el('p', { class: 'hint', text: '数据只存在这台设备的浏览器里。清理浏览器数据、换设备都会丢失，请定期导出备份。' }),
          el('p', { class: 'muted', id: 'backup-info' }),
          el('div', { class: 'btn-col' }, [
            el('button', { type: 'button', class: 'btn', id: 'btn-export', text: '导出数据（JSON 备份）', onclick: exportJson }),
            el('button', { type: 'button', class: 'btn btn-ghost', id: 'btn-export-md', text: '导出为 Markdown（方便阅读 / 发给 AI 复盘）', onclick: exportMarkdown }),
            el('button', { type: 'button', class: 'btn btn-ghost', id: 'btn-import', text: '导入数据（与现有数据合并）', onclick: function () { fileInput.click(); } }),
            fileInput
          ]),
          el('p', { class: 'hint', text: '导入只会新增或更新，不会删除你现有的记录；同一条两边都有且内容不同时，保留修改时间较新的那份。' }),
          el('p', { class: 'msg', id: 'data-msg', role: 'status', 'aria-live': 'polite', hidden: true })
        ]),
        storageCard(),
        el('section', { class: 'card card-danger' }, [
          el('h3', { class: 'card-title', text: '清空数据' }),
          el('p', { class: 'hint', text: '删除这台设备上的全部记录，不可恢复。建议先导出备份。' }),
          el('button', { type: 'button', class: 'btn btn-danger', id: 'btn-clear', text: '清空全部数据…', onclick: openClearDialog })
        ])
      );
      renderBackupInfo();
    }
  });
})();
