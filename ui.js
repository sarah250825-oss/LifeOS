/*
 * ui.js —— 界面小工具：创建元素、标签页、表单弹窗、进度条等。
 *
 * 安全约定：所有用户内容只通过 textContent / value / append(字符串) 渲染，
 * 禁止拼接 innerHTML——导入的备份文件也可能含恶意内容。
 */
(function () {
  'use strict';

  function $(id) {
    return document.getElementById(id);
  }

  /** 创建元素。文本一律走 textContent / append(字符串)，天然防 XSS。 */
  function el(tag, props, children) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === undefined || v === null || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : v);
      });
    }
    (children || []).forEach(function (c) {
      if (c !== null && c !== undefined && c !== false) node.append(c);
    });
    return node;
  }

  /** 标签页导航。items: [{ key, label, href }] */
  function tabs(items, active) {
    return el(
      'nav',
      { class: 'subtabs', 'aria-label': '分页' },
      items.map(function (it) {
        return el('a', { class: 'subtab', href: it.href, text: it.label, 'aria-current': it.key === active ? 'page' : 'false' });
      })
    );
  }

  /** 进度条，pct 为 0–100 */
  function progress(pct) {
    var v = Math.max(0, Math.min(100, pct || 0));
    var bar = el('div', { class: 'progress-bar' });
    bar.style.width = v + '%';
    return el('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': String(v), 'aria-valuemin': '0', 'aria-valuemax': '100' }, [bar]);
  }

  /** 数字卡片：label + 大数字 + 可选说明 */
  function stat(label, value, opts) {
    opts = opts || {};
    var tag = opts.href ? 'a' : 'div';
    return el(tag, { class: 'stat' + (opts.tone ? ' stat-' + opts.tone : ''), href: opts.href }, [
      el('span', { class: 'stat-label', text: label }),
      el('span', { class: 'stat-value', text: String(value) }),
      opts.sub ? el('span', { class: 'stat-sub', text: opts.sub }) : null
    ]);
  }

  function emptyState(text, action) {
    return el('div', { class: 'empty' }, [el('p', { text: text }), action || null]);
  }

  function tag(text, tone) {
    return el('span', { class: 'tag' + (tone ? ' tag-' + tone : ''), text: text });
  }

  /** 表单行：label + 控件 + 可选提示。控件需要自己有 id，label 才能关联。 */
  function row(label, control, hint) {
    return el('div', { class: 'form-row' }, [
      el('label', { class: 'label', for: control.id, text: label }),
      control,
      hint ? el('p', { class: 'hint', text: hint }) : null
    ]);
  }

  function select(id, options, value) {
    var s = el('select', { class: 'field', id: id });
    options.forEach(function (o) {
      s.append(el('option', { value: o[0], text: o[1] }));
    });
    s.value = value;
    return s;
  }

  /**
   * 通用表单弹窗。
   * opts: { title, body: Node[], submitLabel, onSubmit() → 返回字符串=错误提示（弹窗保持打开）, onDelete?, deleteConfirm?, onClose? }
   */
  function formDialog(opts) {
    var msg = el('p', { class: 'msg msg-error', role: 'alert', hidden: true });
    var cancel = el('button', { type: 'button', class: 'btn btn-ghost', text: '取消' });
    var submit = el('button', { type: 'submit', class: 'btn', text: opts.submitLabel || '保存' });
    var actions = el('div', { class: 'dialog-actions' });
    var dlg;
    var finished = false;

    // 关闭并立即从页面移除（不等异步的 close 事件，避免旧弹窗残留导致 id 重复）。按 Esc 关闭时走 close 事件，同样会进来。
    function finish() {
      if (finished) return;
      finished = true;
      if (dlg.open) dlg.close();
      dlg.remove();
      if (opts.onClose) opts.onClose();
    }

    if (opts.onDelete) {
      actions.append(
        el('button', {
          type: 'button',
          class: 'btn btn-danger-ghost',
          text: '删除',
          onclick: function () {
            if (window.confirm(opts.deleteConfirm || '确定删除吗？')) {
              opts.onDelete();
              finish();
            }
          }
        }),
        el('span', { class: 'spacer' })
      );
    }
    actions.append(cancel, submit);

    var form = el('form', { class: 'dialog-form' }, [el('h3', { text: opts.title }), el('div', { class: 'dialog-body' }, opts.body), msg, actions]);
    dlg = el('dialog', { class: 'dialog dialog-wide', 'aria-label': opts.title }, [form]);

    cancel.addEventListener('click', finish);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var r = opts.onSubmit();
      if (typeof r === 'string') {
        msg.textContent = r;
        msg.hidden = false;
        return;
      }
      finish();
    });
    dlg.addEventListener('close', finish);

    document.body.append(dlg);
    dlg.showModal();
    var first = dlg.querySelector('input:not([type=hidden]), textarea, select');
    if (first) first.focus();
    return dlg;
  }

  window.LifeUI = {
    $: $,
    el: el,
    tabs: tabs,
    progress: progress,
    stat: stat,
    emptyState: emptyState,
    tag: tag,
    row: row,
    select: select,
    formDialog: formDialog
  };
})();
