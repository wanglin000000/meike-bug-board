/* 墨迹天气 · AI 创新大赛 评分投票系统 前端 */
'use strict';

const S = {
  token: localStorage.getItem('ai_contest_token') || '',
  viewRole: localStorage.getItem('ai_contest_view') === 'voter' ? 'voter' : 'admin',
  me: null, data: null, votes: new Set(), admin: null,
  sub: 'progress', workFilter: '', ftab: 'all', dtAttempted: false
};
const $ = s => document.querySelector(s);
const $$ = (s, root) => Array.from((root || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = v => (v == null || v === '') ? '—' : (Math.round(Number(v) * 100) / 100).toFixed(2);
const nf = v => (v == null || v === '') ? '—' : String(v);

// 恢复用户主题偏好
(function() {
  const savedTheme = localStorage.getItem('ai_contest_theme') || 'dark';
  const link = document.getElementById('themeLink');
  if (link) {
    link.href = savedTheme === 'dark' ? 'theme-poster.css' : '';
  }
})();

function toast(msg, kind) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast ' + (kind || '');
  clearTimeout(t._timer); t._timer = setTimeout(() => t.classList.add('hidden'), 2600);
}
async function api(path, method, body, raw) {
  const opt = { method: method || 'GET', headers: {} };
  if (S.token) opt.headers['X-Auth-Token'] = S.token;
  // 视角随请求下发，服务端同步收紧管理权限（不只是前端隐藏按钮）
  if (S.viewRole === 'voter') opt.headers['X-View-Role'] = 'voter';
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const r = await fetch(path, opt);
  if (raw) return r;
  const j = await r.json().catch(() => ({ ok: false, error: '返回数据异常' }));
  if (!r.ok || j.ok === false) {
    // 把响应体挂到 error 上，调用方才能区分「AD 不可达」这类需要特殊提示的错误
    const err = new Error(j.error || ('请求失败 ' + r.status));
    err.status = r.status; err.data = j;
    throw err;
  }
  return j;
}
function copy(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(() => toast('已复制到剪贴板', 'ok'));
  const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta);
  ta.select(); try { document.execCommand('copy'); toast('已复制到剪贴板', 'ok'); } catch (e) { toast('复制失败，请手动选择', 'bad'); }
  ta.remove();
}
function openModal(title, html, onReady) {
  $('#modalTitle').textContent = title; $('#modalBody').innerHTML = html;
  $('#modal').classList.remove('hidden');
  if (onReady) onReady();
}
function closeModal() { $('#modal').classList.add('hidden'); }

/* ---------------- 登录 ---------------- */
async function init() {
  const u = new URL(location.href);
  const t = u.searchParams.get('t');
  if (t) {
    S.token = t; localStorage.setItem('ai_contest_token', t);
    u.searchParams.delete('t'); history.replaceState({}, '', u.pathname + (u.search ? u.search : ''));
  }
  try { await load(); } catch (e) { console.error(e); }
  if (!S.me) {
    const dt = S.data && S.data.site && S.data.site.dingtalkEnabled;
    const inDing = /DingTalk/i.test(navigator.userAgent);
    // 钉钉客户端内仍优先走免登，读取真实钉钉身份
    if (dt && inDing && !S.dtAttempted) {
      S.dtAttempted = true;
      const ok = await tryDingtalk();
      if (ok) return init();
    }
    showLogin(dt);
  }
}
async function load() {
  S.data = await api('/api/bootstrap');
  S.me = S.data.me;
  // 非管理员（或换了账号）不允许残留投票人视角
  if (!S.me || !S.me.canSwitchRole) {
    S.viewRole = 'admin';
    localStorage.removeItem('ai_contest_view');
  } else if (S.me.viewRole && S.me.viewRole !== S.viewRole) {
    S.viewRole = S.me.viewRole;
  }
  if (S.me) renderAll();
}

/** 右上角视角切换：管理员 ⇄ 投票人（同一账号、同一份票与评分） */
async function setView(v) {
  if (!S.me || !S.me.canSwitchRole || S.viewRole === v) return;
  if (v === 'voter') {
    const active = $('.tab.active');
    if (active && active.dataset.tab === 'admin') {
      $$('.tab').forEach(x => x.classList.remove('active'));
      $('.tab[data-tab="board"]').classList.add('active');
      $$('.tab-panel').forEach(p => p.classList.add('hidden'));
      $('#tab-board').classList.remove('hidden');
    }
  }
  S.viewRole = v;
  localStorage.setItem('ai_contest_view', v);
  try { await load(); } catch (e) { toast('切换失败：' + e.message, 'bad'); return; }
  toast(v === 'voter'
    ? '已切换为投票人视角：管理后台已隐藏，本次打分按全员评审计入'
    : '已切换为管理员视角：投票进度、票数排名与授权功能已恢复', 'ok');
}
function showLogin(dingEnabled) {
  $('#loginMask').classList.remove('hidden');
  $('#main').classList.add('hidden'); $('#tabs').classList.add('hidden');

  const site = (S.data && S.data.site) || {};
  const sso = !!site.dingtalkSsoEnabled;
  const quick = !!site.quickLoginEnabled;
  const ssoBtn = $('#dingSsoBtn'), sepEl = $('#loginSep'), hint = $('#loginHint');
  if (ssoBtn) ssoBtn.classList.toggle('hidden', !sso);
  if (sepEl) sepEl.classList.toggle('hidden', !sso);

  // 姓名快捷登录（无密码）作为群里点通用链接的主入口；钉钉免登可用时优先级更高
  const qb = $('#quickBlock'), qsep = $('#loginSepQuick');
  if (qb) qb.classList.toggle('hidden', !quick || sso);
  // 姓名免密为主时，分隔线由「改为域账号密码登录」按钮承担，避免重复提示
  if (qsep) qsep.classList.add('hidden');
  // 姓名免密开启时：域账号密码表单默认收起，只留姓名输入框；需要时点「改为域账号密码登录」展开
  const adBlock = $('#adFormBlock');
  const loginBtn = $('#loginBtn');
  const adToggle = $('#adToggle');
  const quickOnly = quick && !sso;
  if (adBlock) adBlock.classList.add('hidden');              // 先收起，下面按模式决定是否展开
  if (loginBtn) loginBtn.classList.add('hidden');
  if (adToggle) adToggle.classList.toggle('hidden', !quickOnly);
  if (!quickOnly) {                                           // 非姓名免密模式：正常展示账密表单
    if (adBlock) adBlock.classList.remove('hidden');
    if (loginBtn) loginBtn.classList.remove('hidden');
  }
  if (adToggle && !adToggle.dataset.bound) {
    adToggle.dataset.bound = '1';
    adToggle.addEventListener('click', () => {
      if (adBlock) adBlock.classList.remove('hidden');
      if (loginBtn) loginBtn.classList.remove('hidden');
      adToggle.classList.add('hidden');
      const ni = $('#loginName'); if (ni) ni.focus();
    });
  }

  const title = $('#loginTitle'), sub = $('#loginSub');
  if (title) title.textContent = sso ? '登录评审台' : (quick ? '进入评审台' : '域账号登录');
  if (sub) sub.textContent = sso
    ? '建议直接用钉钉登录：自动识别你的姓名与部门，无需输入密码。'
    : (quick
      ? '输入你的姓名即可进入，无需密码。系统会自动带出你的部门与评审权限。'
      : '请使用公司 AD 域账号登录，账号密码由域控统一校验。');
  if (hint) {
    hint.textContent = sso
      ? '钉钉登录后系统会按你的 AD 组织信息自动判定身份（委员 / 普通员工）。域账号密码登录保留为备用方式。'
      : (quick
        ? '姓名只在公司名册内匹配，用于把评分记到你本人名下；同名时会让你按部门再确认一次。'
        : '仅校验通过的域账号可进入；未授权人员请联系管理员分配权限。');
  }

  // 占位符跟随组织域名走，避免写死后与实际域不一致
  // （原「账号说明条」已按需求移除，账号格式只在占位符里提示，界面更干净）
  const nameInput = $('#loginName');
  if (nameInput) {
    const domain = (site.adDomain || '@moji.com').replace(/^@/, '').toLowerCase();
    nameInput.placeholder = `如：lin.wang 或 lin.wang@${domain}`;
  }
  if (quick && !sso) {
    const qi = $('#quickName');
    if (qi && !qi.dataset.bound) {
      qi.dataset.bound = '1';
      qi.addEventListener('input', () => { clearTimeout(qi._tm); qi._tm = setTimeout(() => quickLookup(qi.value), 320); });
      qi.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); quickLookup(qi.value); } });
    }
  }
  if (dingEnabled) $('#dingBtn').classList.remove('hidden');
  const err = new URL(location.href).searchParams.get('err');
  if (err) {
    $('#loginErr').textContent = err;
    $('#loginErr').classList.remove('hidden');
    $('#loginErr').classList.toggle('is-warn', true);
  }
}

/** 姓名检索 → 唯一命中直接进，同名则列出候选让人按部门确认 */
async function quickLookup(q) {
  const kw = String(q || '').trim();
  const box = $('#quickCands'), msg = $('#quickMsg');
  if (!box || !msg) return;
  box.innerHTML = ''; box.classList.add('hidden');
  msg.classList.add('hidden'); msg.textContent = '';
  if (kw.length < 2) return;
  msg.textContent = '正在名册中查找…'; msg.classList.remove('hidden');
  let r;
  try {
    r = await api('/api/auth/quick', 'POST', { q: kw });
  } catch (e) {
    msg.textContent = e.message || '查找失败，请稍后重试';
    return;
  }
  if (r.token) return finishQuickLogin(r);
  if (r.ambiguous && r.candidates && r.candidates.length) {
    msg.textContent = '有 ' + r.candidates.length + ' 位同名/相近的同事，请按部门选你自己：';
    box.classList.remove('hidden');
    box.innerHTML = r.candidates.map(c => `
      <button type="button" class="quick-cand" data-key="${esc(c.key)}">
        <strong>${esc(c.name)}</strong>
        <span>${esc(c.dept || '部门未登记')}${c.title ? ' · ' + esc(c.title) : ''}</span>
        ${c.masked ? `<em>${esc(c.masked)}</em>` : ''}
      </button>`).join('');
    $$('.quick-cand', box).forEach(b => b.onclick = async () => {
      b.disabled = true;
      try {
        const rr = await api('/api/auth/quick', 'POST', { key: b.dataset.key });
        if (rr.token) finishQuickLogin(rr);
      } catch (e) {
        b.disabled = false;
        msg.textContent = e.message || '登录失败';
      }
    });
  }
}
async function finishQuickLogin(r) {
  setToken(r.token);
  const mask = $('#loginMask'); if (mask) mask.classList.add('hidden');
  await load();
  if (S.me) toast('欢迎 ' + S.me.name + '，已按你的身份载入评审台', 'ok');
}
function setToken(token) {
  S.token = token; localStorage.setItem('ai_contest_token', token);
}
async function guestLogin() {
  try {
    const r = await api('/api/auth/guest', 'POST', {});
    if (!r.ok || !r.token) return false;
    setToken(r.token);
    await load();
    return !!S.me;
  } catch (e) { return false; }
}
function loginErr(msg, kind) {
  const el = $('#loginErr');
  el.textContent = msg;
  el.classList.remove('hidden');
  el.classList.toggle('is-warn', kind === 'adDown');
  // AD 不可达时，把「应急登录」真正亮出来 —— 之前文案提到它但界面上没有入口
  toggleEmergency(kind === 'adDown');
}

/** 应急登录面板：仅管理员在 AD 不可达时使用；账号名由服务端配置决定 */
function toggleEmergency(show) {
  const box = $('#emgBlock');
  if (!box) return;
  box.classList.toggle('hidden', !show);
  if (show) {
    const acc = $('#emgName');
    if (acc && !acc.value) acc.value = (S.data && S.data.site && S.data.site.emergencyAccount) || 'admin';
  }
}

/** 用应急账号登录：复用 /api/auth/ad，服务端只在 AD 不可达时放行 */
async function emergencyLogin() {
  const username = ($('#emgName') || {}).value || '';
  const password = ($('#emgPass') || {}).value || '';
  if (!username) return loginErr('请输入应急账号');
  if (!password) return loginErr('请输入应急密码');
  const btn = $('#emgBtn');
  const raw = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '正在验证…'; }
  try {
    const r = await api('/api/auth/ad', 'POST', { username, password });
    setToken(r.token);
    const p = $('#emgPass'); if (p) p.value = '';
    $('#loginMask').classList.add('hidden');
    await load();
    toast('应急登录成功，请及时排查域控连通性', 'ok');
  } catch (e) {
    const p = $('#emgPass'); if (p) p.value = '';
    loginErr(e.message || '应急登录失败', 'adDown');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = raw; }
  }
}

/** 域账号登录：走 AD LDAP 校验，通过后才签发本地令牌 */
async function manualLogin() {
  const username = ($('#loginName').value || '').trim();
  const password = ($('#loginPass') || {}).value || '';
  $('#loginErr').classList.add('hidden');
  if (!username) return loginErr('请输入域账号');
  if (!password) return loginErr('请输入密码');

  const btn = $('#loginBtn');
  const raw = btn.textContent;
  btn.disabled = true; btn.textContent = '正在校验域账号…';
  try {
    const r = await api('/api/auth/ad', 'POST', { username, password });
    setToken(r.token);
    $('#loginPass').value = '';
    $('#loginMask').classList.add('hidden');
    await load();
    toast('登录成功，欢迎 ' + r.me.name, 'ok');
  } catch (e) {
    // 密码输入错误后清空密码框，保留账号便于重试
    $('#loginPass').value = '';
    loginErr(e.message || '登录失败，请检查账号密码', e.data && e.data.adDown ? 'adDown' : '');
  } finally {
    btn.disabled = false; btn.textContent = raw;
  }
}
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = src;
    s.onload = resolve; s.onerror = () => reject(new Error('钉钉 JSAPI 加载失败'));
    document.head.appendChild(s);
  });
}
async function tryDingtalk() {
  try {
    await loadScript('https://g.alicdn.com/dingding/dingtalk-jsapi/2.10.3/dingtalk.open.js');
    const cfg = await api('/api/auth/dingtalk/jsapi?url=' + encodeURIComponent(location.href.split('#')[0]));
    const dd = window.dd;
    if (!dd || !dd.config) throw new Error('未在钉钉客户端内打开');
    dd.config({ agentId: cfg.agentId, corpId: cfg.corpId, timeStamp: String(cfg.timeStamp), nonceStr: cfg.nonceStr, signature: cfg.signature, jsApiList: ['runtime.permission.requestAuthCode'] });
    return await new Promise(resolve => {
      let done = false;
      dd.ready(() => {
        dd.runtime.permission.requestAuthCode({
          corpId: cfg.corpId,
          onSuccess: async info => {
            try { const r = await api('/api/auth/dingtalk', 'POST', { code: info.code }); setToken(r.token); done = true; resolve(true); }
            catch (e) { console.warn('免登失败', e); done = true; resolve(false); }
          },
          onFail: () => { done = true; resolve(false); }
        });
      });
      dd.error(() => { if (!done) resolve(false); });
      setTimeout(() => { if (!done) resolve(false); }, 8000);
    });
  } catch (e) { console.warn('钉钉免登不可用：', e.message); return false; }
}

/* ---------------- 渲染 ---------------- */
function renderAll() {
  const d = S.data;
  document.title = d.site.title;
  $('#siteTitle').textContent = d.site.title;
  $('#siteSubtitle').textContent = d.site.subtitle;
  $('#userName').textContent = S.me.name;
  // 右上角只显示「角色 · 部门」——视角说明与职位不必在这里堆叠
  const roleTxt = S.me.roleLabel || roleName(S.me.role);
  const deptTxt = S.me.dept || '';
  $('#userDept').textContent = deptTxt ? (roleTxt + ' · ' + deptTxt) : roleTxt;
  // 身份判定依据放到整块的悬浮提示里（不占视觉位置，需要时可查）
  const box = $('#userBox');
  if (box) {
    const src = { unionId: '已绑定钉钉身份', dingUserId: '已绑定钉钉身份', 'roster-adAccount': '与名单中的域账号一致', 'roster-name': '按姓名匹配到名单（建议核对）' }[S.me.identitySource] || '';
    const reasons = (S.me.identityReasons || []).map(r => r.detail).filter(Boolean).join('\n');
    const extra = [S.me.title, S.me.rank, S.me.jobNumber && ('工号 ' + S.me.jobNumber)].filter(Boolean).join(' · ');
    box.title = [extra, src && ('识别方式：' + src), reasons].filter(Boolean).join('\n');
  }
  const av = $('#userAvatar');
  if (S.me.avatar) av.innerHTML = '<img src="' + esc(S.me.avatar) + '" alt="">';
  else av.textContent = S.me.name.slice(0, 1);
  $('#userBox').classList.remove('hidden');
  $('#viewSwitch').classList.toggle('hidden', !S.me.canSwitchRole);
  $$('#viewSwitch button').forEach(b => b.classList.toggle('active', b.dataset.view === S.viewRole));
  $('#main').classList.remove('hidden'); $('#tabs').classList.remove('hidden');
  $$('.admin-only').forEach(el => el.classList.toggle('hidden', !S.me.isAdmin));
  $$('.owner-only').forEach(el => el.classList.toggle('hidden', !S.me.isOwner));
  $('#adminBadge').textContent = S.me.isOwner ? '总管理员' : '授权管理员';
  renderBoard(); renderBoardMeta();
  // 顶部提示随评审规则变化，避免出现「每人只有 8 票」这种和当前赛制不符的旧文案
  const tipEl = $("#boardTip");
  if (tipEl) {
    const site = d.site || {};
    const n = site.votesPerUser || 8;
    if (site.requireAllWorks) {
      tipEl.innerHTML = S.me.isCommittee
        ? '请为<strong>全部 ' + n + ' 个作品</strong>打分 · 委员评分占比更高'
        : '请为<strong>全部 ' + n + ' 个作品</strong>打分 · 你的评分计入全员评审';
    } else {
      tipEl.innerHTML = '每人最多 <strong>' + n + ' 票</strong>，选出心目中最好的作品打分';
    }
  }
  if (S.me.isAdmin) refreshAdmin();
  maybeWelcome();
}

/* ---------------- 首次进入的引导（按身份给不同语气，不打断操作） ---------------- */
/**
 * 设计要点：
 *  - 只在「还有没评的作品」时出现，评完就不再提，绝不打扰已完成的评委
 *  - 委员与普通员工用不同文案：委员强调权重更重、期待全部看完；普通员工强调每一票都有用
 *  - 用「想请你…」的邀约语气，不用「必须 / 违反 / 未完成」这类命令或问责措辞
 *  - 同一人同一轮次只提示一次（localStorage 记住），点「稍后再评」也算看过
 */
function welcomeKey() {
  return 'ai_contest_welcome_v1_' + (S.me && S.me.id ? S.me.id : 'anon');
}
function maybeWelcome() {
  const box = $('#welcome');
  if (!box || !S.me || S.me.isAdmin) return;   // 管理员不弹，避免干扰管理操作
  const site = S.data.site || {};
  const limit = site.votesPerUser || 8;
  const used = scoredWorkCount();
  if (used >= limit) return;                    // 已评完，不再打扰
  try { if (localStorage.getItem(welcomeKey()) === 'seen') return; } catch (e) { }

  const isCommittee = !!S.me.isCommittee;
  const rest = limit - used;

  $('#welcomeBadge').textContent = isCommittee ? '委员' : '全员评审';
  $('#welcomeBadge').className = 'welcome-badge' + (isCommittee ? ' wb-committee' : ' wb-voter');

  // 提示语只讲评分规则本身（五个维度、每项三档对号入座），不提分数如何合成
  const dims = (S.data.rubric || []).map(r => r.name).join('、');
  const threeBands = (S.data.rubric || []).length > 0 &&
    (S.data.rubric || []).every(r => (r.bands || []).length === 3);
  const ruleLine = '看五个维度：<strong>' + dims + '</strong>，' +
    (threeBands ? '每项都分三档，对照作品对号入座选一档。' : '每项按档位打分。');

  if (isCommittee) {
    $('#welcomeTitle').textContent = S.me.name + '委员，欢迎回来';
    $('#welcomeBody').innerHTML = ruleLine +
      '想麻烦你把 <strong>' + limit + ' 个作品都看一遍</strong>，点开材料，五项各选一档。' +
      (used ? '目前你已经评了 ' + used + ' 个，还剩 ' + rest + ' 个。' : '');
  } else {
    $('#welcomeTitle').textContent = S.me.name + '，欢迎来当评委';
    $('#welcomeBody').innerHTML = ruleLine +
      '想请你把 <strong>' + limit + ' 个作品都过一遍</strong>，点开材料，五项各选一档。' +
      (used ? '目前你已经评了 ' + used + ' 个，还剩 ' + rest + ' 个。' : '');
  }

  $('#welcomeFill').style.width = Math.min(100, used / limit * 100) + '%';
  $('#welcomeCount').textContent = used + ' / ' + limit + ' 个作品已评';
  box.classList.remove('hidden');
}
function closeWelcome(silent) {
  const box = $('#welcome');
  if (box) box.classList.add('hidden');
  try { localStorage.setItem(welcomeKey(), 'seen'); } catch (e) { }
  if (!silent) {
    // 直接滚到第一个未评的作品，减少「还要自己找」的摩擦
    const scored = new Set((S.data.myScores || []).map(x => x.workId));
    const first = $$('.review-card', $('#boardBody')).find(c => !scored.has(c.dataset.row) && !c.classList.contains('hidden'));
    if (first) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}
function roleName(r) { return ({ owner: '总管理员', admin: '授权管理员', committee: '数智化委员', voter: '投票人' })[r] || r; }
/* ---------------- 评审台：方案 B 卡片式（左边评分标准 / 右边实际得分，逐行对照） ---------------- */
function scoredWorkCount() { return new Set((S.data.myScores || []).map(s => s.workId)).size; }
function updateScoreCounter() {
  const site = S.data.site || {};
  const limit = site.votesPerUser || 8;
  const all = !!site.requireAllWorks;
  const used = scoredWorkCount();
  const el = $('#boardVoteCounter');
  if (el) el.textContent = all
    ? '已评 ' + used + ' / ' + limit + ' 个作品' + (used >= limit ? ' · 全部完成' : '')
    : '已打分 ' + used + ' / ' + limit + ' 个作品';
  const fill = $('#qpFill'), txt = $('#qpText');
  if (fill) fill.style.width = Math.min(100, used / limit * 100) + '%';
  if (txt) txt.textContent = used + ' / ' + limit;
  const done = used >= limit;
  const banner = $('#quotaBanner');
  if (banner) {
    banner.classList.toggle('hidden', !done);
    banner.innerHTML = done
      ? (all
        ? '<strong>全部作品已评完</strong>，辛苦了。如需调整，直接改分数再保存即可。'
        : '<strong>投票已完成</strong>：你已为 ' + limit + ' 个作品打分，达到每人上限，不能再对新的作品投票。已打分作品仍可修改分数。')
      : '';
  }
  // 达到上限后，未打分的作品锁定输入，避免误操作
  $$('.review-card', $('#boardBody')).forEach(card => {
    const scored = (S.data.myScores || []).some(x => x.workId === card.dataset.row);
    const locked = S.data.site.locked || (done && !scored);
    $$('.dim-input', card).forEach(i => { i.disabled = locked; });
    $$('[data-save]', card).forEach(b => {
      b.disabled = locked;
      if (locked && !scored) b.textContent = all ? '全部作品已评完' : '已达上限';
    });
    card.classList.toggle('is-quota-locked', locked && !scored);
  });
}
function compactRange(range) { return String(range).replace(/\s*分/g, '').replace('—', '-'); }
function bandTip(r) { return r.bands.map(b => b.range + '：' + b.desc).join('；'); }

/* ---------------- 作品材料预览（无需 CF / 内网权限） ---------------- */
/**
 * 点击「查看材料」时先在弹窗里直接渲染，评审不用登录 CF、也不用连内网。
 * 按来源分四种处理：
 *   cf        → 服务端代理正文 + 图片/视频/PPT，直接内嵌
 *   intranet  → 服务端反向代理整页（服务器在内网，手机也能看）
 *   iframe    → 公网站点直接 iframe
 *   external  → 不在白名单，只能新窗口打开
 */
const PV_BADGE = { cf: 'CF 文档', intranet: '内网应用', iframe: '网页 DEMO', external: '外链', none: '无材料' };

async function openMaterial(url, workName, workId) {
  if (!url) { toast('该作品尚未录入材料链接', 'bad'); return; }
  const box = $('#preview');
  const body = $('#pvBody'), foot = $('#pvFoot'), noteEl = $('#pvNote');
  $('#pvTitle').textContent = workName || '作品材料';
  $('#pvOpen').href = url;
  $('#pvBadge').textContent = '加载中';
  noteEl.classList.add('hidden');
  noteEl.textContent = '';
  body.innerHTML = '<div class="pv-loading"><span class="spinner"></span>正在获取内容，请稍候…</div>';
  foot.innerHTML = '';
  box.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  let info;
  try {
    info = await api('/api/material/info', 'POST', { url, workId: workId || '' });
  } catch (e) {
    info = { kind: 'external' };
  }

  // 需要口令 / 账号的作品：在弹窗顶部常驻提示，评审不用回头翻 CF
  if (info.accessNote) {
    noteEl.innerHTML = '<span class="pv-note-ico">🔑</span><span>' + esc(info.accessNote) + '</span>';
    noteEl.classList.remove('hidden');
  }

  $('#pvBadge').textContent = info.autoLogin ? '已自动登录' : (PV_BADGE[info.kind] || '材料');

  if (info.kind === 'cf') {
    try {
      const doc = await api('/api/material/cf-doc?url=' + encodeURIComponent(url));
      renderCfDoc(doc);
      return;
    } catch (e) {
      toast('CF 文档读取失败：' + e.message, 'bad');
      renderFallback(url, 'CF 文档暂时无法读取（可能没有访问权限），可点右上角「原链接」在新窗口打开。');
      return;
    }
  }

  if (info.kind === 'intranet' || info.kind === 'iframe') {
    // 内网应用走服务器代理（外网/手机也能开）；公网站点直接 iframe 原站，避免破坏其自身请求
    const src = info.proxyUrl || url;
    renderFrame(src, url, info.kind, info);
    return;
  }

  if (info.kind === 'cf-unreadable') {
    renderFallback(url, info.reason || '该文档没有读取权限');
    return;
  }

  renderFallback(url, '该链接不在可预览范围内');
}

function renderCfDoc(doc) {
  const body = $('#pvBody'), foot = $('#pvFoot');
  S.lastDoc = doc;
  const vids = (doc.attachments || []).filter(a => a.kind === 'video');
  const ppfs = (doc.attachments || []).filter(a => a.kind === 'ppt');
  const files = (doc.attachments || []).filter(a => a.kind === 'file');

  body.innerHTML = '<div class="cf-doc">' + (doc.html || '<p class="muted">该文档没有正文内容</p>') + '</div>';

  let f = '';
  if (ppfs.length) {
    f += '<div class="pv-sec"><div class="pv-sec-t">汇报材料 ' + ppfs.length + ' 份（点击在本页预览）</div><div class="pv-files">' +
      ppfs.map(a => '<a class="pv-file" href="' + esc(a.pdfUrl || a.url) + '" data-ppt="' + esc(a.pdfUrl || a.url) + '" data-pptname="' + esc(a.title) + '" rel="noopener">' +
        '<span class="pv-fi">PPT</span><span class="pv-fn">' + esc(a.title) + '</span><span class="pv-fs">' + Mat2size(a.size) + '</span></a>').join('') +
      '</div></div>';
  }
  if (vids.length) {
    f += '<div class="pv-sec"><div class="pv-sec-t">演示视频 ' + vids.length + ' 个</div><div class="pv-files">' +
      vids.map(a => '<a class="pv-file" href="' + esc(a.url) + '" target="_blank" rel="noopener">' +
        '<span class="pv-fi vid">▶</span><span class="pv-fn">' + esc(a.title) + '</span><span class="pv-fs">' + Mat2size(a.size) + '</span></a>').join('') +
      '</div></div>';
  }
  if (files.length) {
    f += '<div class="pv-sec"><div class="pv-sec-t">其它附件 ' + files.length + ' 个</div><div class="pv-files">' +
      files.map(a => '<a class="pv-file" href="' + esc(a.url) + '" target="_blank" rel="noopener">' +
        '<span class="pv-fi">文件</span><span class="pv-fn">' + esc(a.title) + '</span><span class="pv-fs">' + Mat2size(a.size) + '</span></a>').join('') +
      '</div></div>';
  }
  foot.innerHTML = f || '<span class="muted small">该文档无附件</span>';
  $('#pvBadge').textContent = 'CF 文档 · ' + (doc.space || '');
}

function Mat2size(n) {
  const b = Number(n) || 0;
  if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
  if (b >= 1024) return Math.round(b / 1024) + ' KB';
  return b + ' B';
}

function renderFrame(src, originalUrl, kind, info) {
  const body = $('#pvBody');
  info = info || {};
  body.innerHTML = '<iframe class="pv-frame" src="' + esc(src) + '" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"></iframe>';
  if (info.autoLogin) {
    $('#pvFoot').innerHTML = '<span class="muted small">已用作品演示账号自动登录，可直接点菜单浏览；如提示登录，刷新本弹窗即可。</span>';
  } else if (kind === 'intranet') {
    $('#pvFoot').innerHTML = '<span class="muted small">此为内网应用，已由服务器代理转发，你在外网/手机也能访问。</span>';
  } else {
    $('#pvFoot').innerHTML = '<span class="muted small">若页面空白，可能是对方站点禁止被嵌入，请点右上角「原链接」直接打开。</span>';
  }
}

function renderFallback(url, reason) {
  $('#pvBody').innerHTML =
    '<div class="pv-fallback"><div class="pv-fb-icon">🔗</div>' +
    '<p>' + esc(reason || '无法在内嵌预览') + '</p>' +
    '<a class="btn primary" href="' + esc(url) + '" target="_blank" rel="noopener">在新窗口打开原链接 ↗</a></div>';
  $('#pvFoot').innerHTML = '';
}

function closePreview() {
  $('#preview').classList.add('hidden');
  $('#pvBody').innerHTML = '';
  document.body.style.overflow = '';
}

/** 输入分数后高亮该维度对应的档位；三档标准始终显示 */
function renderScale(input, r) {
  const row = input.closest('.rc-row');
  if (!row) return;
  const v = input.value === '' ? null : Number(input.value);
  const idx = (v == null || !Number.isFinite(v)) ? -1 : r.bands.findIndex(b => v >= b.min && v <= b.max);
  $$('.rc-band', row).forEach((el, i) => el.classList.toggle('on', i === idx));
}

function renderBoard() {
  const d = S.data, locked = !!d.site.locked;
  $('#lockedBanner').classList.toggle('hidden', !locked);
  if (locked) $('#lockedBanner').textContent = '评审已截止（' + (d.site.deadlineLabel || d.site.deadline) + '），评分已锁定。';
  $('#boardScoreRole').textContent = d.myScoreRole === 'committee' ? '委员评分' : '全员评分';
  $('#boardScoreRole').className = 'tag ' + (d.myScoreRole === 'committee' ? 'gold' : 'gray');

  const list = d.works;
  $('#boardEmpty').classList.toggle('hidden', list.length > 0);
  const scores = d.myScores || [];
  const limit = d.site.votesPerUser || 8;
  const quotaUsed = new Set(scores.map(x => x.workId)).size;
  const quotaFull = quotaUsed >= limit;
  $('#boardBody').innerHTML = list.map(w => {
    const sc = scores.find(s => s.workId === w.id);
    // 中间区：五个维度逐行对照，左「评分标准（三档简写）」右「实际得分」
    const rows = d.rubric.map(r => {
      const v = sc ? (sc.dims[r.key] ?? '') : '';
      const bands = r.bands.map(b =>
        '<span class="rc-band" title="' + esc(b.desc) + '"><b>' + esc(compactRange(b.range)) + '</b><i>' + esc(b.short || '') + '</i></span>').join('');
      return '<div class="rc-row" data-dim="' + esc(r.key) + '">' +
        '<div class="rc-dim">' + esc(r.name) + '</div>' +
        '<div class="rc-criteria">' + bands + '</div>' +
        '<div class="rc-score"><input class="dim-input" type="number" min="0" max="' + r.max + '" step="1" data-key="' + esc(r.key) +
        '" value="' + esc(v) + '" placeholder="—" title="' + esc(bandTip(r)) + '"' + (locked || (quotaFull && !sc) ? ' disabled' : '') + '>' +
        '<span class="dim-max">/' + r.max + '</span></div></div>';
    }).join('');
    // 作品信息：标签化的四个字段，左标签右取值，值缺失显示「待录入」
    const field = (label, value) => '<div class="rc-field"><span>' + label + '</span><div class="rc-value">' + value + '</div></div>';
    const nameField = value => '<div class="rc-field rc-field-name"><span>作品名称</span><div class="rc-value">' + value + '</div></div>';
    const clean = v => (v && !String(v).includes('待导入')) ? esc(v) : '<em>待录入</em>';
    // 材料改为弹窗内预览，评审无需 CF / 内网权限
    // 入口优先级：能直接体验作品（DEMO）就放主按钮，材料退居次位
    const pvAttrs = (u, tag) => 'href="' + esc(u) + '" data-pv="' + esc(u) + '" data-pvname="' + esc(w.name + (tag || '')) + '" data-pvw="' + esc(w.id) + '"';
    // 口令/账号提示只做小图标（悬浮显示全文），避免撑高左侧信息区、破坏各卡片三档对齐
    const keyIcon = w.accessNote ? '<span class="wl-key" title="' + esc(w.accessNote) + '">🔑</span>' : '';
    let primary, secondary = '';
    if (w.demoUrl && w.materialUrl) {
      primary = '<a class="work-link wl-main" ' + pvAttrs(w.demoUrl, ' · 作品体验') + '>▶ 体验作品' + keyIcon + '</a>';
      secondary = '<a class="work-link" ' + pvAttrs(w.materialUrl, ' · 参赛材料') + '>参赛材料</a>';
    } else if (w.demoUrl) {
      primary = '<a class="work-link wl-main" ' + pvAttrs(w.demoUrl, ' · 作品体验') + '>▶ 体验作品' + keyIcon + '</a>';
    } else if (w.materialUrl) {
      primary = '<a class="work-link wl-main" ' + pvAttrs(w.materialUrl, ' · 参赛材料') + '>查看材料' + keyIcon + '</a>';
    } else {
      primary = '<span class="work-link muted-link" title="管理员尚未录入链接">待录入</span>';
    }
    // 口令/账号提示只做小图标（悬浮显示全文），避免撑高左侧信息区、破坏各卡片三档对齐
    const fields = nameField('<strong>' + esc(w.name) + '</strong>') +
      field('部门', clean(w.dept)) + field('提交人', clean(w.submitter || w.team)) +
      field('作品链接', '<div class="wl-row">' + primary + secondary + '</div>');
    return '<article class="review-card" data-row="' + esc(w.id) + '">' +
      '<div class="rc-work"><div class="rc-seq">' + String(w.seq).padStart(2, '0') + '</div>' +
        '<div class="rc-fields">' + fields + '</div></div>' +
      '<div class="rc-body"><div class="rc-head"><span>评分维度</span><span>评分标准 · 三档</span><span>得分</span></div>' +
        '<div class="rc-rows">' + rows + '</div></div>' +
      '<div class="rc-summary"><div class="rc-total-label">合计</div>' +
        '<div class="rc-total"><strong data-total="' + esc(w.id) + '">' + (sc ? sc.total : 0) + '</strong><span>/ 100</span></div>' +
        '<button class="btn primary save-btn" data-save="' + esc(w.id) + '"' + (locked || (quotaFull && !sc) ? ' disabled' : '') + '>' + (sc ? '已保存' : (quotaFull ? (d.site.requireAllWorks ? '全部作品已评完' : '已达上限') : '保存评分')) + '</button></div>' +
    '</article>';
  }).join('');
  $$('.dim-input', $('#boardBody')).forEach(i => renderScale(i, S.data.rubric.find(r => r.key === i.dataset.key)));
  bindBoardEvents();
  applyFilter();
  updateScoreCounter();
}

/** 页签筛选：全部 / 未打分 / 已打分（纯 DOM 切换，不重建表格） */
function applyFilter() {
  const tab = S.ftab || 'all';
  const scored = new Set((S.data.myScores || []).map(x => x.workId));
  let shown = 0;
  $$('.review-card', $('#boardBody')).forEach(card => {
    const done = scored.has(card.dataset.row);
    const ok = tab === 'all' || (tab === 'todo' && !done) || (tab === 'done' && done);
    card.classList.toggle('hidden', !ok);
    if (ok) shown++;
  });
  $$('.ftab').forEach(b => b.classList.toggle('active', b.dataset.ftab === tab));
  const counts = { all: $$('.review-card', $('#boardBody')).length, todo: 0, done: scored.size };
  counts.todo = counts.all - counts.done;
  $$('.ftab').forEach(b => {
    const k = b.dataset.ftab;
    const base = { all: '全部作品', todo: '未打分', done: '已打分' }[k];
    b.textContent = base + '（' + (counts[k] || 0) + '）';
  });
  $('#boardEmptyFilter').classList.toggle('hidden', shown > 0 || counts.all === 0);
  fitReviewViewport();
}

/** 作品滚动框：高度锁定为「最多 3 个作品」，超出部分在框内滑动 */
function fitReviewViewport() {
  const list = $('#boardBody');
  if (!list) return;
  const cards = $$('.review-card', list).filter(c => !c.classList.contains('hidden'));
  if (cards.length <= 3) {
    // 不足 3 个就不需要滚动框，自然展开，避免出现空白
    list.style.maxHeight = 'none';
    list.classList.remove('scrollable');
    renderScrollHint(cards.length, 0);
    return;
  }
  const gap = parseFloat(getComputedStyle(list).rowGap) || 12;
  let threeH = 0;
  for (let i = 0; i < 3; i++) threeH += cards[i].getBoundingClientRect().height;
  threeH += gap * 2;
  // 上限 3 个作品；同时受视口高度约束，保证底部提示条始终在屏幕内
  const listTop = list.getBoundingClientRect().top;
  const avail = window.innerHeight - listTop - 84;
  const h = Math.min(threeH, Math.max(avail, 220));
  list.style.maxHeight = Math.ceil(h) + 'px';
  list.classList.add('scrollable');
  if (list.scrollTop > list.scrollHeight) list.scrollTop = 0;
  renderScrollHint(cards.length, 0);
}

/** 底部提示：共多少个 / 当前看到第几个 */
function renderScrollHint(total, _unused) {
  const el = $('#scrollHint');
  if (!el) return;
  if (total <= 3) { el.classList.add('hidden'); return; }
  const list = $('#boardBody');
  const cards = $$('.review-card', list).filter(c => !c.classList.contains('hidden'));
  const listRect = list.getBoundingClientRect();
  let first = 0;
  cards.forEach((c, i) => { if (c.getBoundingClientRect().top <= listRect.top + 6) first = i; });
  const shown = Math.min(3, cards.length - first);
  const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 4;
  el.classList.remove('hidden');
  el.innerHTML = '共 <b>' + total + '</b> 个作品 · 滚动框显示 <b>' + (first + 1) + '–' + (first + shown) + '</b> 个 · ' +
    (atEnd ? '已滑到底部' : '框内向下滚动查看剩余 <b>' + (cards.length - first - shown) + '</b> 个 <span class="arw">↓</span>');
}

function renderBoardMeta() {
  const d = S.data, R = d.rules;
  $('#rubricSummary').textContent = d.rubric.map(r => r.name + ' ' + r.max).join(' + ') + ' = ' + R.totalScore + ' 分';
  $('#rubricFull').innerHTML = '<table class="table rubric-table"><thead><tr><th>评分维度</th><th>满分</th><th>高档</th><th>中档</th><th>低档</th></tr></thead><tbody>' +
    d.rubric.map(r => '<tr><td><strong>' + esc(r.name) + '</strong><div class="tiny muted">' + esc(r.desc) + '</div></td><td class="num">' + r.max + '</td>' +
      r.bands.map(b => '<td><b>' + esc(b.range) + '</b><div>' + esc(b.desc) + '</div></td>').join('') + '</tr>').join('') +
    '</tbody></table>';
  $('#rulesBox').innerHTML = [
    ['总分', R.totalScore + ' 分'], ['轮次', R.rounds], ['入围评审', R.finalist],
    ['现场评审', R.onsite], ['排名', R.ranking],
    ['每人额度', d.site.requireAllWorks
      ? '需评完全部 ' + (d.site.votesPerUser || 8) + ' 个作品（全员逐个评议）'
      : '最多为 ' + (d.site.votesPerUser || 8) + ' 个作品打分（打分即投票）'],
    ['现场节奏', R.onsiteSchedule]
  ].map(x => '<div><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>').join('');
}

function bindBoardEvents() {
  $$('.dim-input', $('#boardBody')).forEach(i => i.oninput = () => {
    // 不允许超过该维度标准分，也不允许负数 / 小数
    if (i.value !== '') {
      const max = Number(i.max);
      let v = Math.round(Number(i.value));
      if (!Number.isFinite(v)) v = 0;
      if (v > max) {
        v = max;
        const r = S.data.rubric.find(x => x.key === i.dataset.key);
        toast('「' + (r ? r.name : '该维度') + '」满分为 ' + max + ' 分，已自动修正', 'bad');
      }
      if (v < 0) v = 0;
      i.value = String(v);
    }
    const r = S.data.rubric.find(x => x.key === i.dataset.key);
    renderScale(i, r);
    const card = i.closest('.review-card');
    let t = 0;
    $$('.dim-input', card).forEach(x => { const n = Number(x.value); if (Number.isFinite(n)) t += n; });
    const total = $('[data-total="' + card.dataset.row + '"]'); if (total) total.textContent = t;
    const btn = $('[data-save="' + card.dataset.row + '"]'); if (btn) btn.textContent = '保存评分';
  });
  $$('[data-save]', $('#boardBody')).forEach(b => b.onclick = () => saveBoardScore(b.dataset.save));
}

async function saveBoardScore(workId) {
  if (S.data.site.locked) { toast('评审已截止，评分已锁定', 'bad'); return; }
  const limit = S.data.site.votesPerUser || 8;
  S.data.myScores = S.data.myScores || [];
  const isNew = !S.data.myScores.some(s => s.workId === workId);
  if (isNew && scoredWorkCount() >= limit) {
    toast('每人最多为 ' + limit + ' 个作品打分，请选出心目中最好的 ' + limit + ' 个作品', 'bad'); return;
  }
  const card = $('[data-row="' + workId + '"]');
  const dims = {};
  for (const i of $$('.dim-input', card)) {
    const r = S.data.rubric.find(x => x.key === i.dataset.key);
    const v = Number(i.value);
    if (i.value === '' || !Number.isFinite(v) || v < 0 || v > r.max || !Number.isInteger(v)) {
      toast('「' + r.name + '」需填写 0—' + r.max + ' 的整数分', 'bad'); i.focus(); return;
    }
    dims[r.key] = v;
  }
  try {
    const r = await api('/api/scores', 'POST', { workId, dims });
    toast('评分已保存：' + r.entry.total + ' 分', 'ok');
    const btn = $('[data-save="' + workId + '"]'); if (btn) btn.textContent = '已保存';
    const idx = S.data.myScores.findIndex(s => s.workId === workId);
    if (idx >= 0) S.data.myScores[idx] = r.entry; else S.data.myScores.push(r.entry);
    applyFilter();
    updateScoreCounter();
  } catch (e) { toast(e.message, 'bad'); }
}

/* ---------------- 管理后台 ---------------- */
async function refreshAdmin() {
  if (!S.me || !S.me.isAdmin) return;
  try {
    S.admin = await api('/api/admin/overview');
    renderAdmin(S.sub);
  } catch (e) { toast('管理数据加载失败：' + e.message, 'bad'); }
}
function renderAdmin(sub) {
  if (!S.admin) return;
  S.sub = sub || 'progress';
  $$('.subtab').forEach(b => b.classList.toggle('active', b.dataset.sub === S.sub));
  $$('.subpanel').forEach(p => p.classList.add('hidden'));
  const panel = $('#admin-' + S.sub); if (panel) panel.classList.remove('hidden');
  const p = S.admin.progress, rk = S.admin.ranking;
  $('#statCards').innerHTML = [
    ['登记人数', p.totalUsers, '人'], ['已投票人数', p.votedUsers, '人'], ['投票率', p.turnout, '%'],
    ['累计票数', p.totalVotes, '票'], ['已打分人数', p.scoredUsers, '人'], ['评分记录', p.totalScoreEntries, '条'],
    ['参赛作品', p.worksCount, '个'], ['评审状态', S.admin.locked ? '已锁定' : '进行中', '']
  ].map(x => '<div class="stat"><span>' + x[0] + '</span><strong>' + x[1] + '</strong><small>' + x[2] + '</small></div>').join('');
  if (S.sub === 'progress') renderProgress();
  if (S.sub === 'ranking') renderRanking();
  if (S.sub === 'people') renderPeople();
  if (S.sub === 'roster') { loadRoster().then(() => { bindRosterPanel(); renderRoster(); }); }
  if (S.sub === 'share') renderShare();
  if (S.sub === 'worksadmin') renderWorksAdmin();
  if (S.sub === 'settings') renderSettings();
}
function exportBtn(type, label) { return '<button class="btn mini" data-export="' + type + '">导出 ' + label + ' CSV</button>'; }
function bindExports(root) {
  $$('[data-export]', root).forEach(b => b.onclick = () => downloadCSV(b.dataset.export));
}
async function downloadCSV(type) {
  try {
    const r = await api('/api/admin/export?type=' + encodeURIComponent(type), 'GET', undefined, true);
    if (!r.ok) throw new Error('导出失败');
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ai-contest-' + type + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    toast('已导出 ' + type, 'ok');
  } catch (e) { toast(e.message, 'bad'); }
}
function renderProgress() {
  const p = S.admin.progress;
  $('#admin-progress').innerHTML =
    '<div class="card"><div class="card-head"><h3>投票与打分进度</h3><div class="toolbar">' + exportBtn('progress', '进度明细') + exportBtn('ballots', '投票明细') + exportBtn('scores', '评分明细') + '<button class="btn mini" id="refreshAdmin">刷新</button></div></div>' +
    '<div class="table-scroll"><table class="table"><thead><tr><th>姓名</th><th>部门</th><th>角色</th><th>是否已投票</th><th>已投票数</th><th>已打分作品数</th><th>最后操作</th></tr></thead><tbody>' +
    p.detail.map(x => '<tr><td><strong>' + esc(x.name) + '</strong></td><td>' + esc(x.dept) + '</td><td>' + roleName(x.role) + '</td>' +
      '<td><span class="tag ' + (x.voted ? 'green' : 'gray') + '">' + (x.voted ? '已投票' : '未投票') + '</span></td>' +
      '<td class="num">' + x.voteCount + '</td><td class="num">' + x.scoredCount + '</td><td class="small muted">' + esc(x.lastAt ? x.lastAt.replace('T', ' ').slice(0, 16) : '—') + '</td></tr>').join('') +
    '</tbody></table></div></div>';
  bindExports($('#admin-progress'));
  $('#refreshAdmin').onclick = refreshAdmin;
}
function renderRanking() {
  const rows = S.admin.ranking || [], finalRows = S.admin.finalRanking || [];
  const cut = S.admin.finalistCount || 8;
  const sc = S.admin.scoring || {};
  const rankRows = rows.length ? rows.map(r => {
    const top = r.rank <= 3;
    return '<tr class="' + (r.isFinalist ? 'row-finalist' : '') + '">' +
      '<td><span class="rank-badge ' + (top ? 'top' : '') + '">' + r.rank + '</span></td>' +
      '<td><strong>' + esc(r.name) + '</strong><div class="small muted">' + esc([r.dept, r.submitter || r.team].filter(Boolean).join(' · ')) + '</div></td>' +
      '<td>' + (r.isFinalist ? '<span class="tag green">入围终审</span>' : '<span class="tag gray">未入围</span>') + '</td>' +
      '<td class="num">' + r.votes + '</td>' +
      '<td class="num">' + r.committeeCount + ' 人<div class="small muted">均 ' + fmt(r.committeeAvg) + '</div></td>' +
      '<td class="num">' + r.publicCount + ' 人<div class="small muted">均 ' + fmt(r.publicAvg) + '</div></td>' +
      '<td class="num strong-score">' + fmt(r.combinedScore) + '</td>' +
      '<td class="small muted">' + esc(r.basis || '尚无评分') + '</td></tr>';
  }).join('') : '<tr><td colspan="8" class="muted">暂无作品数据</td></tr>';

  const finalTable = finalRows.filter(r => r.combinedScore != null).length
    ? '<table class="table"><thead><tr><th>终审名次</th><th>作品</th><th>终审委员数</th><th>终审平均分</th></tr></thead><tbody>' +
      finalRows.map(r => '<tr><td><span class="rank-badge ' + (r.rank <= 3 && r.combinedScore != null ? 'top' : '') + '">' + (r.combinedScore == null ? '—' : r.rank) + '</span></td>' +
        '<td><strong>' + esc(r.name) + '</strong><div class="small muted">' + esc(r.submitter || r.team || '') + '</div></td>' +
        '<td class="num">' + r.committeeCount + '</td><td class="num strong-score">' + fmt(r.combinedScore) + '</td></tr>').join('') +
      '</tbody></table>'
    : '<div class="muted small" style="padding:14px 0">终审尚未开始。初评结束后，委员可对前 ' + cut + ' 名作品从 0 分重新打分。</div>';

  $('#admin-ranking').innerHTML =
    '<div class="card"><div class="card-head"><h3>初评排名 · 前 ' + cut + ' 名入围终审</h3>' +
      '<div class="toolbar">' + exportBtn('ranking', '初评汇总') + exportBtn('final', '终审汇总') + '<span class="tag gray">仅管理员可见</span></div></div>' +
      '<div class="table-scroll"><table class="table"><thead><tr><th>名次</th><th>作品</th><th>入围状态</th><th>票数</th><th>委员评分</th><th>全员评分</th><th>综合得分</th><th>计分依据</th></tr></thead><tbody>' + rankRows + '</tbody></table></div>' +
      '<div class="formula-box">综合得分 = 委员均分 × ' + Math.round((sc.committeeWeight == null ? 0.5 : sc.committeeWeight) * 100) + '% + 全员均分 × ' + Math.round((sc.publicWeight == null ? 0.5 : sc.publicWeight) * 100) + '%' +
      '<span class="muted">（池子归属：' + (sc.poolRule === 'dual' ? '委员分数双池计算' : '委员只计委员池，全员只计全员池，一人一票不重复放大') +
      '；任一池无有效样本时按另一池 100% 计并标注）</span></div></div>' +
    '<div class="card"><div class="card-head"><h3>终审排名（从 0 分重新打分，与初评独立）</h3></div>' + finalTable + '</div>';
  bindExports($('#admin-ranking'));
}
function renderPeople() {
  const p = S.admin.progress;
  $('#admin-people').innerHTML =
    '<div class="card"><div class="card-head"><h3>人员与权限</h3><span class="tag gray">仅总管理员可授权</span></div>' +
    '<div class="toolbar"><input id="newName" placeholder="姓名" style="max-width:150px"><input id="newDept" placeholder="部门" style="max-width:150px"><input id="newTitle" placeholder="岗位" style="max-width:150px"><button class="btn mini primary" id="addUser">新增人员</button></div>' +
    '<div class="table-scroll"><table class="table"><thead><tr><th>姓名</th><th>部门</th><th>邮箱</th><th>当前角色</th><th>域账号（登录用）</th><th>操作</th></tr></thead><tbody>' +
    p.detail.map(x => '<tr><td><strong>' + esc(x.name) + '</strong>' + (x.title ? '<div class="small muted">' + esc(x.title) + '</div>' : '') + (x.unionId ? '<span class="tag green tiny-tag">钉钉已绑定</span>' : '') + '</td><td>' + esc(x.dept) + '</td>' +
      '<td class="small">' + (x.email ? esc(x.email) : '<span class="muted">—</span>') + '</td>' +
      '<td>' + roleName(x.role) + '</td>' +
      '<td><input class="ad-account" data-id="' + esc(x.id) + '" value="' + esc(x.adAccount || '') + '" placeholder="如 lin.wang" style="width:140px;padding:4px 6px;font-size:12px"></td>' +
      '<td>' + (x.role === 'owner' ? '<span class="tag gold">总管理员（固定）</span>' :
        (S.me.isOwner ? '<button class="btn mini" data-grant="' + esc(x.id) + '" data-role="admin">设为管理员</button> <button class="btn mini" data-grant="' + esc(x.id) + '" data-role="committee">设为委员</button> <button class="btn mini danger" data-grant="' + esc(x.id) + '" data-role="voter">降为投票人</button>' : '<span class="muted small">仅总管理员可授权</span>')) +
      '</td></tr>').join('') +
    '</tbody></table></div></div>';
  $('#addUser').onclick = async () => {
    const name = $('#newName').value.trim();
    if (!name) return toast('请填写姓名', 'bad');
    try { await api('/api/admin/users', 'POST', { name, dept: $('#newDept').value.trim(), title: $('#newTitle').value.trim() }); toast('已新增人员', 'ok'); refreshAdmin(); }
    catch (e) { toast(e.message, 'bad'); }
  };
  // 域账号绑定：失焦或回车即保存
  $$('.ad-account', $('#admin-people')).forEach(inp => {
    const save = async () => {
      const v = inp.value.trim();
      if (v === (inp.dataset.saved || '')) return;
      try {
        await api('/api/admin/users/bind-ad', 'POST', { id: inp.dataset.id, adAccount: v });
        inp.dataset.saved = v;
        toast(v ? '已绑定域账号 ' + v : '已解绑域账号', 'ok');
      } catch (e) { toast(e.message, 'bad'); refreshAdmin(); }
    };
    inp.dataset.saved = inp.value.trim();
    inp.onblur = save;
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } };
  });

  $$('[data-grant]', $('#admin-people')).forEach(b => b.onclick = async () => {
    const role = b.dataset.role;
    if (role === 'admin' && !confirm('确认授予该用户管理员权限？授权后 TA 将能看到管理后台（含票数与排名）。')) return;
    try { await api('/api/admin/role', 'POST', { userId: b.dataset.grant, role }); toast('权限已更新', 'ok'); refreshAdmin(); }
    catch (e) { toast(e.message, 'bad'); }
  });
  $$('[data-qr]', $('#admin-people')).forEach(b => b.onclick = async () => {
    try {
      const r = await api('/api/admin/links', 'POST', { userIds: [b.dataset.qr] });
      showQR(b.dataset.name + ' 的专属登录二维码', r.baseUrl, r.rows[0]);
    } catch (e) { toast(e.message, 'bad'); }
  });
  bindRosterPanel();
}

/* ---------------- 人员目录：导入「姓名 + 邮箱」清单并匹配 ---------------- */
function bindRosterPanel() {
  const box = $('#admin-roster');
  if (!box) return;

  const importBtn = $('#rosterImport');
  if (importBtn) importBtn.onclick = async () => {
    const text = ($('#rosterText').value || '').trim();
    const filePeople = S.rosterFileData;
    if (!text && !(filePeople && filePeople.length)) return toast('请先粘贴清单或选择 .json 文件', 'bad');
    const fillEmpty = $('#rosterFill').checked;
    const createUsers = $('#rosterCreate').checked;
    const overwriteDept = !!(($('#rosterDept') || {}).checked);
    // 有文件数据时优先用它（含工号/职级等完整字段，比纯文本更全）
    const payload = (filePeople && filePeople.length && !textIncludeOnlyNames())
      ? { people: filePeople, fillEmpty, createUsers, overwriteDept }
      : { text, fillEmpty, createUsers, overwriteDept };
    importBtn.disabled = true;
    const raw = importBtn.textContent;
    importBtn.textContent = '正在匹配…';
    try {
      const r = await api('/api/admin/roster/import', 'POST', { text, fillEmpty, createUsers });
      const st = r.stats || {};
      toast('已导入 ' + r.count + ' 人：匹配 ' + st.matched + '，未匹配 ' + st.unmatched +
        (r.filled ? '，补全邮箱 ' + r.filled + ' 人' : '') + (r.created ? '，新建 ' + r.created + ' 人' : ''), 'ok');
      await refreshAdmin();
    } catch (e) { toast(e.message, 'bad'); }
    finally { importBtn.disabled = false; importBtn.textContent = raw; }
  };

  // 选择 .json 文件：把 prepare_roster.py 的产物直接读进来
  const fileInput = $('#rosterFile');
  if (fileInput) fileInput.onchange = async () => {
    const f = fileInput.files && fileInput.files[0];
    if (!f) return;
    try {
      const txt = await f.text();
      const j = JSON.parse(txt);
      const list = Array.isArray(j) ? j : (j.people || []);
      if (!list.length) throw new Error('文件里没有 people 数组');
      // 填进文本框便于核对（只显示前若干行，避免卡顿）
      const preview = list.slice(0, 300).map(x => [x.name, x.email].join(',')).join('\n');
      $('#rosterText').value = (list.length > 300 ? '姓名,邮箱\n' : '') + preview;
      S.rosterFileData = list;
      toast('已读取 ' + list.length + ' 人，点「导入并匹配」生效', 'ok');
    } catch (e) {
      toast('文件解析失败：' + e.message, 'bad');
    } finally {
      fileInput.value = '';
    }
  };

  const clearBtn = $('#rosterClear');
  if (clearBtn) clearBtn.onclick = async () => {
    if (!confirm('清空已导入的人员目录？系统里的人员不会被删除。')) return;
    try { await api('/api/admin/roster', 'DELETE'); toast('已清空人员目录', 'ok'); refreshAdmin(); }
    catch (e) { toast(e.message, 'bad'); }
  };

  const dlBtn = $('#rosterDownload');
  if (dlBtn) dlBtn.onclick = () => {
    const rows = [['姓名', '邮箱', '匹配状态', '对应系统账号', '依据']];
    ((S.roster && S.roster.rows) || []).forEach(r => rows.push([r.name, r.email, rosterStatusLabel(r.status), r.userName || '', r.note || '']));
    const csv = '\uFEFF' + rows.map(r => r.map(c => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = '人员目录匹配结果-' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };
}

function rosterStatusLabel(s) {
  return ({ matched: '已匹配', unmatched: '未匹配', ambiguous: '同名多人', duplicate: '重复占用' })[s] || s || '';
}

function textIncludeOnlyNames() {
  // 文本框被用户手工改过时，以文本为准；否则用文件数据
  const t = ($('#rosterText').value || '').trim();
  return !t || t.split('\n').length > 320;
}

async function loadRoster() {
  try { S.roster = await api('/api/admin/roster'); }
  catch (e) { S.roster = { rows: [], stats: {}, missing: [], count: 0 }; }
  return S.roster;
}

function renderRoster() {
  const d = S.roster || { rows: [], stats: {}, missing: [], count: 0 };
  const st = d.stats || {};
  const rows = d.rows || [];
  const badge = (s) => {
    const map = { matched: ['green', '已有账号'], unmatched: ['gray', '待建档'], ambiguous: ['gold', '需确认'], duplicate: ['gold', '重复'] };
    const m = map[s] || ['gray', s];
    return '<span class="tag ' + m[0] + '">' + m[1] + '</span>';
  };

  const head = d.count
    ? '<div class="roster-stat">已导入 <strong>' + d.count + '</strong> 人 · 已有账号 <strong>' + (st.matched || 0) + '</strong> · 待首次登录建档 <strong>' + (st.unmatched || 0) + '</strong>' +
      (st.ambiguous ? ' · 同名待定 <strong>' + st.ambiguous + '</strong>' : '') +
      (d.updatedAt ? '<span class="muted small">（' + esc(d.updatedAt.replace('T', ' ').slice(0, 16)) + ' 导入）</span>' : '') + '</div>'
    : '';

  const table = rows.length
    ? '<div class="table-scroll"><table class="table"><thead><tr><th>姓名</th><th>邮箱</th><th>状态</th><th>对应系统账号</th><th>匹配依据</th></tr></thead><tbody>' +
      rows.map(r => '<tr><td><strong>' + esc(r.name) + '</strong></td><td class="small">' + esc(r.email || '—') + '</td>' +
        '<td>' + badge(r.status) + '</td><td>' + (r.userName ? esc(r.userName) + (r.role ? ' <span class="small muted">' + esc(roleName(r.role)) + '</span>' : '') : '<span class="muted small">—</span>') + '</td>' +
        '<td class="small muted">' + esc(r.note || '') + '</td></tr>').join('') +
      '</tbody></table></div>'
    : '<p class="muted small">还没有导入人员清单。把「姓名,邮箱」两列贴到上面的框里即可。</p>';

  const missing = (d.missing || []).length
    ? '<div class="roster-missing"><strong>系统里有、清单里没有（' + d.missing.length + ' 人）：</strong>' +
      d.missing.map(m => esc(m.name) + '<span class="muted small">（' + esc(roleName(m.role)) + '）</span>').join('、') + '</div>'
    : '';

  const el = $('#rosterResult');
  if (el) el.innerHTML = head + table + missing;
}
function renderShare() {
  const base = S.admin.baseUrl || S.data.site.baseUrl;
  const genUrl = base + '/';
  $('#admin-share').innerHTML =
    '<div class="share-grid"><div class="qr-box"><h3>移动端通用入口二维码</h3>' +
    '<img src="/api/qr.png?text=' + encodeURIComponent(genUrl) + '" alt="通用入口二维码">' +
    '<div class="small muted">钉钉扫一扫打开 → 自动读取钉钉身份并登录<br>未配置钉钉凭据时进入登录页</div>' +
    '<div class="toolbar" style="justify-content:center;margin-top:12px"><a class="btn mini primary" href="/api/qr.png?text=' + encodeURIComponent(genUrl) + '" download="AI大赛-通用入口二维码.png">下载 PNG</a>' +
    '<a class="btn mini" href="/api/qr.svg?text=' + encodeURIComponent(genUrl) + '" download="AI大赛-通用入口二维码.svg">下载 SVG</a></div></div>' +
    '<div class="card"><h3>PC 访问链接</h3><div class="link-box" id="genUrl">' + esc(genUrl) + '</div>' +
    '<div class="toolbar" style="margin-top:12px"><button class="btn mini primary" id="copyGen">复制链接</button><button class="btn mini" id="copyAllLinks">复制全部专属链接</button></div>' +
    '<p class="small muted" style="margin-top:12px">· <strong>链接点击直接获取用户信息</strong>：管理员分发下方「专属链接」，点开即自动识别身份登录，无需输入。<br>' +
    '· <strong>二维码自动完成登录</strong>：每人专属二维码内含身份令牌，钉钉/手机扫码即自动登录；配置钉钉企业应用凭据后，通用二维码在钉钉内扫码会直接读取姓名、部门、userId 免登。<br>' +
    '· 专属链接仅对本人有效，不会授予管理员权限。</p></div></div>' +
    '<div class="card"><div class="card-head"><h3>全员专属链接与二维码</h3><button class="btn mini" id="reloadLinks">重新生成</button></div>' +
    '<div id="personalLinks" class="table-scroll"><div class="muted">正在生成…</div></div></div>';
  $('#copyGen').onclick = () => copy(genUrl);
  $('#reloadLinks').onclick = loadPersonalLinks;
  $('#copyAllLinks').onclick = () => {
    if (!S._links) return toast('请先等待链接生成', 'bad');
    copy(S._links.map(r => r.name + '\t' + r.url).join('\n'));
  };
  loadPersonalLinks();
}
async function loadPersonalLinks() {
  try {
    const r = await api('/api/admin/links', 'POST', {});
    S._links = r.rows;
    $('#personalLinks').innerHTML = '<table class="table"><thead><tr><th>姓名</th><th>角色</th><th>专属链接（点击即自动登录）</th><th>二维码</th></tr></thead><tbody>' +
      r.rows.map(x => '<tr><td><strong>' + esc(x.name) + '</strong><div class="small muted">' + esc(x.dept) + '</div></td><td>' + roleName(x.role) + '</td>' +
        '<td><div class="person-link"><span class="u">' + esc(x.url) + '</span><button class="btn mini" data-copy="' + esc(x.url) + '">复制</button></div></td>' +
        '<td><button class="btn mini" data-pqr="' + esc(x.id) + '" data-name="' + esc(x.name) + '">二维码</button> <a class="btn mini" href="' + esc(x.qr) + '" download="' + esc(x.name) + '-登录二维码.png">下载</a></td></tr>').join('') +
      '</tbody></table>';
    $$('[data-copy]', $('#personalLinks')).forEach(b => b.onclick = () => copy(b.dataset.copy));
    $$('[data-pqr]', $('#personalLinks')).forEach(b => b.onclick = () => {
      const row = S._links.find(x => x.id === b.dataset.pqr); showQR(b.dataset.name + ' 的专属登录二维码', '', row);
    });
  } catch (e) { $('#personalLinks').innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
}
function showQR(title, base, row) {
  if (!row) return toast('未找到该用户', 'bad');
  openModal(title,
    '<div class="qr-box" style="border:none;box-shadow:none"><img src="' + esc(row.qr) + '" alt="二维码">' +
    '<div class="link-box" style="margin:12px 0">' + esc(row.url) + '</div>' +
    '<div class="toolbar" style="justify-content:center"><button class="btn mini primary" id="mCopy">复制链接</button>' +
    '<a class="btn mini" href="' + esc(row.qr) + '" download="' + esc(row.name) + '-登录二维码.png">下载 PNG</a></div>' +
    '<p class="small muted" style="margin-top:12px">扫码 / 点击后自动识别「' + esc(row.name) + '」并登录，无需输入姓名。</p></div>',
    () => { $('#mCopy').onclick = () => copy(row.url); });
}
function renderWorksAdmin() {
  const works = S.data.works;
  $('#admin-worksadmin').innerHTML =
    '<div class="card"><div class="card-head"><h3>作品与材料链接</h3><div class="toolbar">' +
    '<button class="btn mini primary" id="addWork">+ 新增作品</button><button class="btn mini" id="importWork">批量导入</button>' +
    (S.data.worksDemo ? '<button class="btn mini danger" id="clearDemo">清空演示数据</button>' : '') + '</div></div>' +
    '<div class="table-scroll"><table class="table"><thead><tr><th>序号</th><th>作品名称</th><th>团队/提报人</th><th>CF 材料链接</th><th>DEMO 链接</th><th>操作</th></tr></thead><tbody>' +
    (works.length ? works.map(w => '<tr><td class="num">' + w.seq + '</td><td><strong>' + esc(w.name) + '</strong></td><td>' + esc([w.team, w.submitter].filter(Boolean).join(' / ')) + '</td>' +
      '<td>' + (w.materialUrl ? '<a href="' + esc(w.materialUrl) + '" target="_blank" rel="noopener" class="small">打开 ↗</a>' : '<span class="muted small">未接入</span>') + '</td>' +
      '<td>' + (w.demoUrl ? '<a href="' + esc(w.demoUrl) + '" target="_blank" rel="noopener" class="small">打开 ↗</a>' : '<span class="muted small">—</span>') + '</td>' +
      '<td><button class="btn mini" data-edit="' + esc(w.id) + '">编辑</button> <button class="btn mini danger" data-del="' + esc(w.id) + '">删除</button></td></tr>').join('') :
      '<tr><td colspan="6" class="muted">暂无作品</td></tr>') +
    '</tbody></table></div><p class="hint">导入默认跳过同名作品，绝不覆盖已录入内容；如需替换请勾选「覆盖同名」。</p></div>';
  $('#addWork').onclick = () => workForm(null);
  $('#importWork').onclick = importForm;
  if ($('#clearDemo')) $('#clearDemo').onclick = async () => {
    if (!confirm('确认清空演示占位作品？仅删除带「演示数据」标记的示例，不会删除任何已录入作品。')) return;
    try { await api('/api/admin/works', 'POST', { action: 'clear-demo' }); toast('演示数据已清空', 'ok'); await load(); refreshAdmin(); }
    catch (e) { toast(e.message, 'bad'); }
  };
  $$('[data-edit]', $('#admin-worksadmin')).forEach(b => b.onclick = () => workForm(S.data.works.find(w => w.id === b.dataset.edit)));
  $$('[data-del]', $('#admin-worksadmin')).forEach(b => b.onclick = async () => {
    const w = S.data.works.find(x => x.id === b.dataset.del);
    if (!confirm('确认删除作品「' + w.name + '」？该操作会保留备份但会移除该作品的链接展示。')) return;
    try { await api('/api/admin/works', 'POST', { action: 'delete', id: w.id }); toast('已删除', 'ok'); await load(); refreshAdmin(); }
    catch (e) { toast(e.message, 'bad'); }
  });
}
function workForm(w) {
  const v = k => esc(w ? (w[k] ?? '') : '');
  openModal(w ? '编辑作品' : '新增作品',
    '<div class="grid"><label>作品名称 *</label><input id="f_name" value="' + v('name') + '" placeholder="必填">' +
    '<label>团队 / 提报人</label><input id="f_team" value="' + v('team') + '">' +
    '<label>提报人</label><input id="f_submitter" value="' + v('submitter') + '">' +
    '<label>部门</label><input id="f_dept" value="' + v('dept') + '">' +
    '<label>作品简介</label><input id="f_summary" value="' + v('summary') + '">' +
    '<label>CF 材料链接（点击直接打开）</label><input id="f_materialUrl" value="' + v('materialUrl') + '" placeholder="https://…">' +
    '<label>DEMO 链接</label><input id="f_demoUrl" value="' + v('demoUrl') + '" placeholder="https://…">' +
    '<label>序号</label><input id="f_seq" type="number" value="' + esc(w ? w.seq : '') + '" placeholder="自动编号">' +
    '<label>标签（逗号分隔）</label><input id="f_tags" value="' + esc(w ? (w.tags || []).join(',') : '') + '"></div>' +
    '<button class="btn primary block" id="f_save">保存</button>',
    () => {
      $('#f_save').onclick = async () => {
        const get = id => $('#' + id).value.trim();
        if (!get('f_name')) return toast('作品名称必填', 'bad');
        const body = {
          action: 'upsert', id: w ? w.id : undefined, seq: get('f_seq') || undefined,
          name: get('f_name'), team: get('f_team'), submitter: get('f_submitter'), dept: get('f_dept'),
          summary: get('f_summary'), materialUrl: get('f_materialUrl'), demoUrl: get('f_demoUrl'),
          tags: get('f_tags') ? get('f_tags').split(/[,，]/).map(x => x.trim()).filter(Boolean) : []
        };
        try { await api('/api/admin/works', 'POST', body); closeModal(); toast('已保存', 'ok'); await load(); refreshAdmin(); }
        catch (e) { toast(e.message, 'bad'); }
      };
    });
}
function importForm() {
  openModal('批量导入作品（CSV / TSV / JSON）',
    '<p class="small muted">支持表头：序号, 作品名称, 团队/提报人, 部门, 简介, 材料链接, DEMO 链接<br>也可只粘两列「作品名称, 材料链接」；从 Excel 直接复制粘贴（制表符分隔）同样支持。</p>' +
    '<textarea id="impText" placeholder="作品名称,材料链接\n智能气象助手,https://cf.example.com/a\n智能客服质检,https://cf.example.com/b"></textarea>' +
    '<label style="margin-top:10px"><input id="impReplace" type="checkbox" style="width:auto;margin-right:6px">覆盖同名作品（默认关闭＝只新增、跳过已有）</label>' +
    '<button class="btn primary block" id="impGo">导入</button>',
    () => {
      $('#impGo').onclick = async () => {
        const txt = $('#impText').value.trim();
        if (!txt) return toast('请粘贴内容', 'bad');
        let rows = [];
        try {
          if (txt.startsWith('[')) rows = JSON.parse(txt);
          else {
            const lines = txt.split(/\r?\n/).filter(x => x.trim());
            const split = line => line.split(/\t|,/).map(x => x.trim().replace(/^["']|["']$/g, ''));
            const first = split(lines[0]);
            const hasHeader = /作品|名称|name|链接|url|团队|部门/i.test(lines[0]);
            const head = hasHeader ? first.map(x => x.toLowerCase()) : [];
            const bodyLines = hasHeader ? lines.slice(1) : lines;
            rows = bodyLines.map(line => {
              const c = split(line);
              if (head.length) {
                const o = {}; c.forEach((v, i) => { if (head[i]) o[head[i]] = v; });
                return {
                  seq: o['序号'] || o['seq'] || '', name: o['作品名称'] || o['名称'] || o['name'] || c[0],
                  team: o['团队/提报人'] || o['团队'] || o['team'] || '', submitter: o['提报人'] || '',
                  dept: o['部门'] || o['dept'] || '', summary: o['简介'] || o['summary'] || '',
                  materialUrl: o['材料链接'] || o['链接'] || o['url'] || o['materialurl'] || '',
                  demoUrl: o['demo链接'] || o['demourl'] || ''
                };
              }
              return { name: c[0], materialUrl: c[1] || '', team: c[2] || '', demoUrl: c[3] || '' };
            });
          }
        } catch (e) { return toast('解析失败：' + e.message, 'bad'); }
        rows = rows.filter(r => r && r.name);
        if (!rows.length) return toast('未解析出有效作品', 'bad');
        try {
          const r = await api('/api/admin/works', 'POST', { action: 'import', rows, replaceExisting: $('#impReplace').checked });
          closeModal(); toast('导入完成：新增 ' + r.added + ' 个，跳过同名 ' + r.skipped + ' 个', 'ok');
          await load(); refreshAdmin();
        } catch (e) { toast(e.message, 'bad'); }
      };
    });
}
function renderSettings() {
  const s = S.data.site;
  $('#admin-settings').innerHTML =
    '<div class="card"><h3>系统配置</h3><p class="small muted">仅总管理员可修改。修改后立即生效。</p>' +
    '<div class="two-col"><div><label>每人票数上限</label><input id="set_votes" type="number" min="1" max="99" value="' + esc(s.votesPerUser) + '">' +
    '<label>截止时间（ISO）</label><input id="set_deadline" value="' + esc(s.deadline) + '">' +
    '<label>截止时间显示文案</label><input id="set_deadlineLabel" value="' + esc(s.deadlineLabel) + '"></div>' +
    '<div><label>排名依据</label><select id="set_rankBy"><option value="votes"' + (s.rankBy === 'votes' ? ' selected' : '') + '>按票数</option><option value="finalist"' + (s.rankBy === 'finalist' ? ' selected' : '') + '>按入围综合分</option></select>' +
    '<label>对外访问地址（生成二维码/链接用，公网域名填这里）</label><input id="set_baseUrl" value="' + esc(s.baseUrl) + '" placeholder="https://ai-contest.example.com">' +
    '<label>截止后锁定评分与投票</label><select id="set_lock"><option value="true"' + (s.lockAfterDeadline ? ' selected' : '') + '>是</option><option value="false"' + (!s.lockAfterDeadline ? ' selected' : '') + '>否</option></select></div></div>' +
    '<button class="btn primary block" id="set_save">保存配置</button></div>' +
    '<div class="card"><h3>钉钉免登接入状态</h3><div class="kv-list"><div><b>当前状态</b><span>' + (S.admin.dingtalkEnabled ? '<span class="tag green">已启用</span>' : '<span class="tag gold">未配置</span>（当前使用专属链接 / 手动登录）') + '</span></div>' +
    '<div><b>启用方式</b><span>在服务器 config.json → auth.dingtalk 填入 corpId / appKey / appSecret / agentId / qrAppId / qrAppSecret 并把 enabled 改为 true，重启服务。</span></div>' +
    '<div><b>生效效果</b><span>钉钉扫一扫打开通用二维码 → 自动读取姓名、部门、userId 并静默登录；PC 浏览器打开链接 → 钉钉扫码登录。</span></div></div></div>';
  $('#set_save').onclick = async () => {
    try {
      await api('/api/admin/config', 'POST', {
        votesPerUser: Number($('#set_votes').value), deadline: $('#set_deadline').value.trim(),
        deadlineLabel: $('#set_deadlineLabel').value.trim(), rankBy: $('#set_rankBy').value,
        baseUrl: $('#set_baseUrl').value.trim(), lockAfterDeadline: $('#set_lock').value === 'true'
      });
      toast('配置已保存', 'ok'); await load(); refreshAdmin();
    } catch (e) { toast(e.message, 'bad'); }
  };
}

/* ---------------- 事件绑定 ---------------- */
$$('#viewSwitch button').forEach(b => b.onclick = () => setView(b.dataset.view));
$('#loginBtn').onclick = manualLogin;
$('#loginName').onkeydown = e => { if (e.key === 'Enter') $('#loginPass').focus(); };
$('#loginPass').onkeydown = e => { if (e.key === 'Enter') manualLogin(); };
{ const eb = $('#emgBtn'); if (eb) eb.onclick = emergencyLogin; }
{ const ep = $('#emgPass'); if (ep) ep.onkeydown = e => { if (e.key === 'Enter') emergencyLogin(); }; }
$('#dingBtn').onclick = () => { location.href = '/api/auth/qrconnect'; };

// 钉钉单点登录：整页跳到钉钉授权页，回调后服务端完成「钉钉身份 → AD 匹配 → 判定委员」
const ssoBtnEl = $('#dingSsoBtn');
if (ssoBtnEl) ssoBtnEl.onclick = () => {
  const next = new URL(location.href).searchParams.get('next') || '';
  location.href = '/api/auth/dingtalk/start' + (next ? '?next=' + encodeURIComponent(next) : '');
};
$('#logoutBtn').onclick = async () => {
  try { await api('/api/auth/logout', 'POST', {}); } catch (e) { }
  localStorage.removeItem('ai_contest_token');
  location.href = '/';
};
$('#themeToggle').onclick = () => {
  const link = $('#themeLink');
  const isDark = link.href.includes('theme-poster.css');
  if (isDark) {
    // 切换到白色主题：移除深色主题
    link.href = '';
    localStorage.setItem('ai_contest_theme', 'light');
    toast('已切换到白色主题', 'ok');
  } else {
    // 切换到深色主题：加载海报主题
    link.href = 'theme-poster.css';
    localStorage.setItem('ai_contest_theme', 'dark');
    toast('已切换到深色主题', 'ok');
  }
};
$('#modalClose').onclick = closeModal;
$('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };
$$('.tab').forEach(b => b.onclick = () => {
  $$('.tab').forEach(x => x.classList.remove('active')); b.classList.add('active');
  $$('.tab-panel').forEach(p => p.classList.add('hidden'));
  $('#tab-' + b.dataset.tab).classList.remove('hidden');
  if (b.dataset.tab === 'admin') refreshAdmin();
});
$$('.subtab').forEach(b => b.onclick = () => renderAdmin(b.dataset.sub));
$('#boardSearch').oninput = e => {
  const kw = e.target.value.trim().toLowerCase();
  $$('.review-card', $('#boardBody')).forEach(card => { card.style.display = (!kw || card.textContent.toLowerCase().includes(kw)) ? '' : 'none'; });
};
$('#rubricToggle').onclick = () => {
  const hidden = $('#rubricFull').classList.toggle('hidden');
  $('#rubricToggle').textContent = hidden ? '查看完整标准 ↓' : '收起完整标准 ↑';
};

// 作品筛选页签（全部 / 未打分 / 已打分）——纯功能修复，不涉及样式
$$('.ftab').forEach(b => b.onclick = () => { S.ftab = b.dataset.ftab; applyFilter(); });

// 材料预览：点击「体验作品 / 参赛材料」在弹窗内打开，阻止默认跳转
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('[data-pv]');
  if (!a) return;
  e.preventDefault();
  openMaterial(a.dataset.pv, a.dataset.pvname || '', a.dataset.pvw || '');
});
$('#pvClose').onclick = closePreview;

// 引导卡：三个出口都不能让用户卡住
const wStart = $('#welcomeStart'), wLater = $('#welcomeLater'), wClose = $('#welcomeClose');
if (wStart) wStart.onclick = () => closeWelcome(false);
if (wLater) wLater.onclick = () => closeWelcome(true);
if (wClose) wClose.onclick = () => closeWelcome(true);
$('#preview').onclick = e => { if (e.target.id === 'preview') closePreview(); };

// PPT 材料：在本弹窗内直接翻阅（服务端转 PDF 后内嵌），不跳新窗口
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('[data-ppt]');
  if (!a) return;
  e.preventDefault();
  openPpt(a.dataset.ppt, a.dataset.pptname || '汇报材料');
});

async function openPpt(url, title) {
  $('#pvBadge').textContent = 'PPT 预览';
  $('#pvTitle').textContent = title;
  $('#pvBody').innerHTML = '<div class="pv-loading"><span class="spinner"></span>正在转换幻灯片（首次约 10—20 秒），请稍候…</div>';
  $('#pvFoot').innerHTML = '';
  const m = /[?&]page=([^&]+)&name=([^&]+)/.exec(url) || [];
  if (!m[1] || !m[2]) { window.open(url, '_blank', 'noopener'); return; }

  let data;
  try {
    data = await api('/api/material/ppt-slides?page=' + m[1] + '&name=' + m[2]);
  } catch (e) {
    $('#pvBody').innerHTML = '<div class="pv-fallback"><div class="pv-fb-icon">📄</div><p>' +
      esc(e.message || 'PPT 转换失败') + '</p><a class="btn primary" href="' + esc(url) + '" target="_blank" rel="noopener">下载原文件 ↗</a></div>';
    return;
  }

  let cur = 1;
  const total = data.count;
  const render = () => {
    $('#pvBody').innerHTML =
      '<div class="ppt-wrap"><img class="ppt-slide" src="' + esc(data.images[cur - 1]) + '" alt="第 ' + cur + ' 页">' +
      '<div class="ppt-nav">' +
      '<button class="btn mini" id="pptPrev"' + (cur <= 1 ? ' disabled' : '') + '>← 上一页</button>' +
      '<span class="ppt-idx">' + cur + ' / ' + total + '</span>' +
      '<button class="btn mini" id="pptNext"' + (cur >= total ? ' disabled' : '') + '>下一页 →</button>' +
      '</div></div>';
    const prev = document.getElementById('pptPrev'), next = document.getElementById('pptNext');
    if (prev) prev.onclick = () => { if (cur > 1) { cur--; render(); } };
    if (next) next.onclick = () => { if (cur < total) { cur++; render(); } };
    $('#pvBadge').textContent = 'PPT · ' + total + ' 页';
  };
  render();
  $('#pvFoot').innerHTML = '<button class="btn mini" id="pvBack">← 返回材料正文</button>' +
    '<a class="btn mini" href="' + esc(url) + '" target="_blank" rel="noopener">下载原文件 ↗</a>';
  const back = document.getElementById('pvBack');
  if (back) back.onclick = () => { if (S.lastDoc) renderCfDoc(S.lastDoc); };

  // 左右方向键翻页
  if (!window.__pptKey) {
    window.__pptKey = true;
    document.addEventListener('keydown', e => {
      if ($('#preview').classList.contains('hidden')) return;
      const p = document.getElementById('pptPrev'), n = document.getElementById('pptNext');
      if (e.key === 'ArrowLeft' && p && !p.disabled) p.click();
      if (e.key === 'ArrowRight' && n && !n.disabled) n.click();
    });
  }
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#preview').classList.contains('hidden')) closePreview(); });

// 作品滚动框：滚动时更新提示，窗口尺寸变化时重算高度
const boardScrollEl = document.getElementById('boardBody');
if (boardScrollEl) {
  boardScrollEl.addEventListener('scroll', () => {
    const cards = $$('.review-card', boardScrollEl).filter(c => !c.classList.contains('hidden'));
    renderScrollHint(cards.length, 0);
  }, { passive: true });
}
window.addEventListener('resize', () => { if (S.data) fitReviewViewport(); });



init();
