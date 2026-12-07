/**
 * 静态版本地数据层（shim）
 * ------------------------------------------------------------
 * 作用：把原 Node 服务端的 /api/* 接口在浏览器里「就地实现」，让 app.js 一行都不用改。
 *
 * 为什么这么做：
 *   原来的外网地址依赖「本机服务 + 临时隧道」，电脑一关机就挂、隧道重启还会换域名。
 *   部署成纯静态后，任何设备、任何时间都能打开，不需要任何服务器。
 *
 * 数据放在哪：
 *   浏览器 localStorage。每台设备各存各的，评完后用「生成提交码」把结果汇给管理员。
 *
 * 拦截范围（app.js 只会用到这些）：
 *   GET  /api/bootstrap      → 用 data.json 现场组装
 *   POST /api/auth/quick     → 姓名匹配名册
 *   POST /api/auth/logout    → 清登录态
 *   POST /api/scores         → 写 localStorage
 *   其它 /api/*              → 静态版不支持，返回明确错误（前端会优雅降级）
 */
(function () {
  'use strict';

  var LS_USER = 'sa_user';            // 当前登录用户 id
  var LS_SCORES = 'sa_scores_v1';     // 全部评分 { userId: [ {workId,dims,total,updatedAt} ] }
  var LS_THEME = 'ai_contest_theme';

  var DATA = null;                    // data.json 内容
  var DATA_PROMISE = null;

  /* ---------------- 工具 ---------------- */
  function readJSON(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { console.error('[shim] 写入失败', e); return false; }
  }
  function resp(body, status) {
    return new Response(JSON.stringify(body), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }
  function fail(msg, status) {
    return resp({ ok: false, error: msg }, status || 400);
  }
  function nowISO() { return new Date().toISOString(); }

  function loadData() {
    if (DATA) return Promise.resolve(DATA);
    if (!DATA_PROMISE) {
      DATA_PROMISE = fetch('data.json', { cache: 'no-cache' })
        .then(function (r) { return r.json(); })
        .then(function (d) { DATA = d; return d; });
    }
    return DATA_PROMISE;
  }

  /* ---------------- 用户 ---------------- */
  function currentUser() {
    var id = localStorage.getItem(LS_USER);
    if (!id || !DATA) return null;
    return DATA.users.find(function (u) { return u.id === id; }) || null;
  }

  function publicUser(u) {
    if (!u) return null;
    var isCommittee = u.role === 'committee' || u.role === 'owner';
    return {
      id: u.id, name: u.name, dept: u.dept || '', title: u.title || '',
      role: u.role, roleLabel: u.role === 'committee' ? 'AI转型委员会委员' : (u.role === 'owner' ? '总管理员' : '投票人'),
      // 静态版没有管理后台，任何人都不是「管理员」，避免误开空面板
      isAdmin: false, isOwner: false,
      isCommittee: isCommittee,
      canSwitchRole: false,
      viewRole: 'admin',
      avatar: '', source: 'static',
      adAccount: '', email: '', jobNumber: '', rank: '',
      inRoster: true, unionId: '', identitySource: '名册匹配',
      identityReasons: isCommittee ? ['名册中登记为委员'] : ['名册中的在职员工']
    };
  }

  /* ---------------- 评分 ---------------- */
  function allScores() { return readJSON(LS_SCORES, {}); }

  function myScores(userId) {
    var all = allScores();
    return all[userId] || [];
  }

  function saveScore(userId, entry) {
    var all = allScores();
    var list = all[userId] || [];
    var idx = list.findIndex(function (s) { return s.workId === entry.workId; });
    if (idx >= 0) list[idx] = entry; else list.push(entry);
    all[userId] = list;
    writeJSON(LS_SCORES, all);
  }

  /* ---------------- bootstrap ---------------- */
  function buildBootstrap() {
    var me = currentUser();
    var site = Object.assign({}, DATA.site, {
      workTotal: DATA.works.length,
      votesPerUser: DATA.works.length,
      locked: false
    });
    var mine = me ? myScores(me.id) : [];
    var isCommittee = me && (me.role === 'committee' || me.role === 'owner');
    return {
      ok: true,
      me: publicUser(me),
      site: site,
      rubric: DATA.rubric,
      rules: DATA.rules,
      prizes: DATA.prizes,
      prizeTotal: DATA.prizeTotal,
      schedule: DATA.schedule,
      committee: DATA.committee,
      works: DATA.works,
      worksDemo: false,
      myVotes: [],
      myScores: mine,
      myScoreRole: isCommittee ? 'committee' : 'voter',
      staticMode: true
    };
  }

  /* ---------------- 姓名登录 ---------------- */
  function quickLogin(body) {
    // 第二阶段：用户从候选里选定了具体某个人
    if (body && body.key) {
      var person = DATA.users.find(function (u) { return u.id === body.key; });
      if (!person) return fail('未找到该人员，请刷新后重试', 404);
      localStorage.setItem(LS_USER, person.id);
      return resp({ ok: true, token: 'u:' + person.id, me: publicUser(person) });
    }
    var q = String((body && body.q) || '').trim();
    if (q.length < 2) return fail('请至少输入 2 个字');

    // 完全同名优先，其次包含匹配
    var exact = DATA.users.filter(function (u) { return u.name === q; });
    var hits = exact.length ? exact : DATA.users.filter(function (u) { return u.name.indexOf(q) >= 0; });

    if (!hits.length) return fail('没找到这个名字，请检查是否输入完整姓名', 404);
    if (hits.length === 1) {
      var u = hits[0];
      localStorage.setItem(LS_USER, u.id);
      return resp({ ok: true, token: 'u:' + u.id, me: publicUser(u) });
    }
    return resp({
      ok: true, ambiguous: true,
      candidates: hits.slice(0, 12).map(function (x) {
        return { key: x.id, name: x.name, dept: x.dept || '', title: x.title || '', masked: '' };
      })
    });
  }

  /* ---------------- 评分提交 ---------------- */
  function postScore(body) {
    var me = currentUser();
    if (!me) return fail('请先登录', 401);
    var workId = String(body.workId || '');
    var work = DATA.works.find(function (w) { return w.id === workId; });
    if (!work) return fail('作品不存在');

    var dims = {}, total = 0;
    for (var i = 0; i < DATA.rubric.length; i++) {
      var r = DATA.rubric[i];
      var v = Number(body.dims ? body.dims[r.key] : NaN);
      if (!isFinite(v) || v < 0 || v > r.max || Math.round(v * 10) % 10 !== 0) {
        return fail('「' + r.name + '」需填写 0—' + r.max + ' 之间的整数分');
      }
      dims[r.key] = v; total += v;
    }

    var isCommittee = me.role === 'committee' || me.role === 'owner';
    var entry = {
      userId: me.id, userName: me.name, workId: workId,
      dims: dims, total: total,
      role: isCommittee ? 'committee' : 'voter',
      round: 'prelim', updatedAt: nowISO()
    };
    saveScore(me.id, entry);
    return resp({ ok: true, entry: entry });
  }

  /* ---------------- 汇总导出（供 summary.html 使用） ---------------- */
  window.__STATIC_EXPORT__ = function () {
    var me = currentUser();
    if (!me) return null;
    return {
      v: 1,
      userId: me.id, userName: me.name, dept: me.dept || '',
      role: me.role,
      scores: myScores(me.id).map(function (s) {
        return { workId: s.workId, dims: s.dims, total: s.total, updatedAt: s.updatedAt };
      }),
      exportedAt: nowISO()
    };
  };

  /* ---------------- fetch 拦截 ---------------- */
  var nativeFetch = window.fetch.bind(window);

  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();

    // 只拦截本站 /api/ 路径
    var m = url.match(/\/api\/([a-zA-Z0-9/_\-]+)/);
    if (!m) return nativeFetch(input, init);

    var route = '/api/' + m[1];
    var body = null;
    try {
      if (init && init.body && typeof init.body === 'string') body = JSON.parse(init.body);
    } catch (e) { body = null; }

    // 所有 API 都等 data.json 就绪后再处理
    return loadData().then(function () {
      // 登录态：优先用请求头里的 token（app.js 会带 X-Auth-Token），否则看本地
      if (init && init.headers) {
        var h = init.headers;
        var tk = h['X-Auth-Token'] || h['x-auth-token'];
        if (tk && tk.indexOf('u:') === 0) localStorage.setItem(LS_USER, tk.slice(2));
      }

      if (route === '/api/bootstrap' && method === 'GET') return resp(buildBootstrap());

      if (route === '/api/auth/quick' && method === 'POST') return quickLogin(body);

      if (route === '/api/auth/logout') {
        localStorage.removeItem(LS_USER);
        return resp({ ok: true });
      }

      if (route === '/api/scores' && method === 'POST') return postScore(body);
      if (route === '/api/scores' && method === 'GET') {
        var me = currentUser();
        return resp({ ok: true, scores: me ? myScores(me.id) : [] });
      }

      // 材料预览：静态版无法代理（需要服务端抓取），前端会自动降级为新窗口打开原链接
      if (route.indexOf('/api/material/') === 0) {
        return fail('静态版不代理材料预览，请直接打开作品材料链接', 501);
      }

      // 管理后台接口：静态版没有后端，明确拒绝（前端在非管理员时不会调用）
      if (route.indexOf('/api/admin/') === 0) {
        return fail('静态版无管理后台，请用汇总页查看结果', 501);
      }

      // 其它认证方式在静态版不可用
      if (route.indexOf('/api/auth/') === 0) {
        return fail('静态版仅支持姓名登录', 501);
      }

      return fail('静态版不支持该接口：' + route, 501);
    });
  };

  /* ---------------- 主题偏好沿用（app.js 自己也会处理，这里兜底） ---------------- */
  if (!localStorage.getItem(LS_THEME)) localStorage.setItem(LS_THEME, 'dark');
})();
