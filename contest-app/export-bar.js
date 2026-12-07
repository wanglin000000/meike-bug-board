/**
 * 提交码：把「我已评完的分数」压成一行短文本，方便发给统计人汇总。
 *
 * 为什么不用后端：
 *   静态版没有服务器，浏览器之间无法直接共享数据。用一行文本当「提交凭证」，
 *   是最省事、最可靠、且不需要任何账号的办法。
 *
 * 格式（紧凑，约 300~400 字符，一条微信/钉钉消息就能发完）：
 *   AI1|<userId>|<姓名>|<角色>|<分1,分2,分3,分4,分5>;<...>
 *   每段 5 个数字对应 1 个作品（按作品序号排序），未评为空。
 */
(function () {
  'use strict';

  function compactCode(exp) {
    if (!exp) return '';
    // 作品顺序与 data.json 一致，汇总端用同样顺序还原
    return fetch('data.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (d) {
      var order = d.works.map(function (w) { return w.id; });
      var byWork = {};
      exp.scores.forEach(function (s) { byWork[s.workId] = s; });
      var dimKeys = d.rubric.map(function (x) { return x.key; });
      var segs = order.map(function (wid) {
        var s = byWork[wid];
        if (!s || !s.dims) return '-';
        return dimKeys.map(function (k) {
          var v = s.dims[k];
          return (v === undefined || v === null || v === '') ? '-' : v;
        }).join(',');
      });
      var roleCode = exp.role === 'committee' ? 'c' : (exp.role === 'owner' ? 'o' : 'v');
      return ['AI1', exp.userId, exp.userName, roleCode].join('|') + '|' + segs.join(';');
    });
  }

  function buildUI() {
    if (document.getElementById('staticBar')) return;
    var bar = document.createElement('div');
    bar.id = 'staticBar';
    bar.innerHTML =
      '<button id="btnExport" type="button" title="评完点这里，把成绩发给统计人">' +
      '<span class="sb-ico">📤</span><span class="sb-txt">提交我的评分</span></button>';
    document.body.appendChild(bar);

    var mask = document.createElement('div');
    mask.id = 'codeMask';
    mask.className = 'code-mask hidden';
    mask.innerHTML =
      '<div class="code-card">' +
      '  <div class="code-head"><h3>提交码已生成</h3><button id="codeClose" class="code-x">×</button></div>' +
      '  <p class="code-tip">把下面这一整行发到评审群，或直接发给统计人。统计人粘贴到汇总页即可算分。</p>' +
      '  <textarea id="codeText" readonly></textarea>' +
      '  <div class="code-actions">' +
      '    <button id="codeCopy" class="code-btn primary">复制提交码</button>' +
      '    <a id="codeDl" class="code-btn" download="我的评分提交码.txt">下载为文件</a>' +
      '    <a class="code-btn" href="summary.html" target="_blank">我是统计人 →</a>' +
      '  </div>' +
      '  <p class="code-note" id="codeNote"></p>' +
      '</div>';
    document.body.appendChild(mask);

    document.getElementById('btnExport').onclick = function () {
      var exp = window.__STATIC_EXPORT__ && window.__STATIC_EXPORT__();
      if (!exp || !exp.scores || !exp.scores.length) {
        alert('你还没有评分。请先为作品打分，再来提交。');
        return;
      }
      compactCode(exp).then(function (code) {
        document.getElementById('codeText').value = code;
        document.getElementById('codeDl').href = 'data:text/plain;charset=utf-8,' + encodeURIComponent(code);
        document.getElementById('codeNote').textContent =
          '已评 ' + exp.scores.length + ' 个作品 · ' + exp.userName + ' · ' + (exp.role === 'committee' ? '委员' : '投票人');
        document.getElementById('codeMask').classList.remove('hidden');
      });
    };
    document.getElementById('codeClose').onclick = function () {
      document.getElementById('codeMask').classList.add('hidden');
    };
    document.getElementById('codeCopy').onclick = function () {
      var ta = document.getElementById('codeText');
      ta.select(); ta.setSelectionRange(0, 99999);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      if (!ok && navigator.clipboard) {
        navigator.clipboard.writeText(ta.value).then(function () { flash('已复制'); }, function () { flash('请手动全选复制'); });
      } else {
        flash(ok ? '已复制，去粘贴吧' : '请手动全选复制');
      }
    };
    function flash(msg) {
      var n = document.getElementById('codeNote');
      var old = n.textContent;
      n.textContent = '✅ ' + msg;
      setTimeout(function () { n.textContent = old; }, 2000);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildUI);
  else buildUI();
})();
