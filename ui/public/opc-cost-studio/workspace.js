
const params = new URLSearchParams(location.search);
const companyId = params.get('company');
const storeKey = 'opc_cost_studio_v1:' + companyId;
const ledgerUrl = '/api/companies/' + encodeURIComponent(companyId) + '/opc/business/ledger';
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const unassigned = { id: 'unassigned', name: '未归属项目' };
const statusNames = {
  backlog: '待规划', planned: '筹备中', in_progress: '进行中', completed: '已结项', cancelled: '已取消',
};
const billingNames = {
  metered_api: '按量 API', subscription_included: '订阅包含', subscription_overage: '订阅超额',
  credits: '抵扣额度', fixed: '固定费用', unknown: '计费方式待确认',
};
let localState = { projects: [], entries: [], budgets: {}, assignments: {} };
let snapshot = {};

function readStorage(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

function today() {
  return new Date().toLocaleDateString('sv-SE');
}

function fmtCount(value) {
  return Number(value ?? 0).toLocaleString('zh-CN', { maximumFractionDigits: 0 });
}

function amountByCurrency(cents, currency) {
  const amount = Number(cents) / 100;
  if (!Number.isFinite(amount)) return '—';
  return currency + ' ' + amount.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 8,
  });
}

function costCategory(value) {
  if (Object.hasOwn(CATS, value)) return value;
  if (/算力|模型|云服务|服务器/.test(value)) return 'compute';
  if (/洽谈|招待/.test(value)) return 'client';
  if (/外包/.test(value)) return 'outsource';
  if (/差旅|交通|打车/.test(value)) return 'travel';
  if (/软件|订阅/.test(value)) return 'software';
  return 'other';
}

function cashEntries() {
  return (snapshot.cash ?? []).flatMap(row => {
    const amount = Number(row.amountCents) / 100;
    if (!row.id || !Number.isFinite(amount) || amount <= 0) return [];
    return [{
      id: row.id,
      projectId: row.projectId,
      orderId: row.orderId,
      cat: costCategory(row.category),
      date: typeof row.date === 'string' ? row.date.slice(0, 10) : '',
      note: row.note ?? row.notes ?? row.category ?? '',
      source: '财务收支', amount,
      imported: true,
    }];
  });
}

function mergeState() {
  const projectMap = new Map();
  for (const p of snapshot.projects ?? []) {
    projectMap.set(p.id, { id: p.id, name: p.name, code: p.urlKey, status: statusNames[p.status] });
  }
  for (const p of snapshot.usageProjects ?? []) {
    if (p.projectId && !projectMap.has(p.projectId)) {
      projectMap.set(p.projectId, { id: p.projectId, name: p.projectName ?? '历史项目' });
    }
  }
  for (const p of localState.projects) projectMap.set(p.id, p);

  const entries = localState.entries.concat(cashEntries()).map((entry) =>
    projectMap.has(entry.projectId) ? entry : { ...entry, projectId: unassigned.id },
  );
  if (entries.some((entry) => entry.projectId === unassigned.id) ||
      snapshot.usageProjects?.some((p) => !p.projectId)) {
    projectMap.set(unassigned.id, unassigned);
  }
  const projects = Array.from(projectMap.values(), (p, index) => ({
    ...p, budget: localState.budgets[p.id] ?? p.budget ?? 0,
    color: 'var(' + PALETTE[index % PALETTE.length] + ')',
  }));
  state = { projects, entries };
  const notices = [];
  if (snapshot.cashStatus === 'error') notices.push('工作区账本暂时无法读取');
  document.getElementById('dataStatus').textContent = notices.join(' · ') ||
    (snapshot.cashStatus === 'ready' ? '工作区账本已连接' : '正在连接工作区账本');
}

function saveLocal(nextState) {
  try { localStorage.setItem(storeKey, JSON.stringify(nextState)); }
  catch { toast('无法保存，请检查浏览器存储'); return false; }
  localState = nextState;
  mergeState();
  return true;
}

function validBudget(amount) {
  return Number.isFinite(amount) && amount >= 0 && amount <= 1e12;
}

function budgetModal(project) {
  openModal(mhead('设置预算')+'<div class="modal-body"><div class="field">'+
    '<label for="budgetAmount">预算（元）</label><input type="number" id="budgetAmount" min="0" step="0.01" value="'+
    esc(project.budget || '')+'"></div></div><div class="modal-foot">'+
    '<button class="btn" onclick="closeModal()">取消</button><button id="saveBudget" class="btn primary">保存</button></div>');
  document.getElementById('saveBudget').addEventListener('click', function () {
    const amount = Number(document.getElementById('budgetAmount').value);
    if (!validBudget(amount)) { toast('请输入有效预算'); return; }
    const budgets = { ...localState.budgets, [project.id]: Math.round(amount * 100) / 100 };
    if (saveLocal({ ...localState, budgets })) { closeModal(); renderAll(); toast('预算已更新'); }
  });
}

function projectPicker(entry) {
  if (!entry.imported || entry.orderId) return esc(projOf(entry.projectId)?.name ?? '未归属项目');
  const options = [unassigned, ...(snapshot.projects ?? [])];
  return '<select class="sel entry-project" aria-label="支出所属项目" data-assign="'+esc(entry.id)+'">'+
    options.map((p) => '<option value="'+esc(p.id)+'"'+(p.id === entry.projectId ? ' selected' : '')+'>'+esc(p.name)+'</option>').join('')+
    '</select>';
}

function csvCell(value) {
  const text = String(value ?? '');
  const safe = typeof value === 'string' && /^[\s]*[=+\-@\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}

function usageAmount(cents, unpriced, estimates) {
  const qualifiers = [];
  if (Number(cents)) qualifiers.push(amountByCurrency(cents, 'USD') + (estimates ? '（含估算）' : ''));
  if (unpriced) qualifiers.push(fmtCount(unpriced) + ' 条待计价');
  return qualifiers.join(' · ') || '无已计价费用';
}

function projectUsage(id) {
  const row = snapshot.usageProjects?.find((p) => (p.projectId ?? unassigned.id) === id);
  if (!row) return '';
  const cost = usageAmount(row.costCentsExact ?? row.costCents, row.unpricedEventCount, row.estimatedEventCount);
  return '<div class="project-usage"><strong>模型用量</strong><span>'+
    fmtCount(row.eventCount)+' 条 · '+ fmtCount(row.inputTokens)+' 输入 / '+fmtCount(row.outputTokens)+
    ' 输出 tokens</span><span class="num">'+esc(cost)+'</span></div>';
}

function renderUsage() {
  const view = document.getElementById('usageDetail');
  const title = '<div class="card-head"><h3>模型费用与用量</h3><span class="hint">独立于人民币流水</span></div>';
  const summary = snapshot.summary;
  const error = snapshot.usageError ? '<p class="usage-warning">部分模型用量暂时无法读取，可刷新数据重试。</p>' : '';
  if (!summary) {
    view.innerHTML = title + '<div class="usage-body">' + (error || '<p>正在读取模型用量…</p>') + '</div>';
    return;
  }

  const subscriptionEvents = (snapshot.providers ?? []).filter((row) => row.billingType === 'subscription_included')
    .reduce((total, row) => total + (row.eventCount ?? row.subscriptionRunCount ?? 0), 0);
  const usageFacts = [
    usageAmount(summary.spendCentsExact ?? summary.spendCents, summary.unpricedEventCount, summary.estimatedEventCount),
    subscriptionEvents > 0 ? fmtCount(subscriptionEvents) + ' 条订阅内用量' : '',
    summary.pendingRunCount > 0 ? fmtCount(summary.pendingRunCount) + ' 次运行等待回执' : '',
    summary.unknownBillingEventCount > 0 ? fmtCount(summary.unknownBillingEventCount) + ' 条计费方式待确认' : '',
  ].filter(Boolean);
  const reported = (snapshot.finance ?? []).filter((row) =>
    Number(row.providerReportedCentsExact ?? row.providerReportedCents) !== 0 &&
    Number.isFinite(Number(row.providerReportedCentsExact ?? row.providerReportedCents)),
  ).map((row) => amountByCurrency(row.providerReportedCentsExact ?? row.providerReportedCents, row.currency));
  const financeText = snapshot.financeError ? '暂时无法读取'
    : Array.isArray(snapshot.finance) ? reported.join(' · ') || '暂无已同步账单' : '正在读取…';

  const providers = (snapshot.providers ?? []).map((p) => {
    const billing = billingNames[p.billingType] ?? billingNames.unknown;
    const count = p.eventCount ?? p.apiRunCount + p.subscriptionRunCount;
    const amount = p.billingType === 'subscription_included' ? '包含在订阅中'
      : usageAmount(p.costCentsExact ?? p.costCents, p.unpricedEventCount, p.estimatedEventCount);
    return '<tr><td><strong>'+esc(p.model)+'</strong><small>'+esc(p.biller === 'unknown' ? '账单来源待确认' : p.biller)+'</small></td>'+
      '<td>'+billing+'</td><td class="num">'+fmtCount(count)+'</td>'+
      '<td class="num">'+fmtCount(p.inputTokens)+' / '+fmtCount(p.outputTokens)+'</td><td>'+esc(amount)+'</td></tr>';
  }).join('');

  view.innerHTML = title + '<div class="usage-body">' + error +
    '<div class="usage-facts"><div><span>运行费用</span><strong>'+esc(usageFacts.join(' · '))+'</strong></div>'+
    '<div><span>服务商账单</span><strong>'+esc(financeText)+'</strong></div></div></div>'+
    (providers ? '<details class="provider-details"><summary>按模型查看</summary>'+
      '<div class="table-scroll"><table><thead><tr><th>模型</th><th>计费方式</th><th>记录</th><th>输入 / 输出 tokens</th><th>费用</th></tr></thead>'+
      '<tbody>'+providers+'</tbody></table></div></details>' : '');
}

function startWorkspace() {
  const saved = readStorage(storeKey);
  if (Array.isArray(saved?.projects) && Array.isArray(saved?.entries)) {
    localState = { ...localState, ...saved };
  }
  const root = document.documentElement;
  root.dataset.theme = params.get('theme') === 'dark' ? 'dark' : 'light';
  mergeState();
  renderAll();

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== window.parent) return;
    if (event.data?.type !== 'opc-cost:context' || event.data.companyId !== companyId) return;
    root.dataset.theme = event.data.theme;
    for (const [key, value] of Object.entries(event.data.palette)) {
      if (value) root.style.setProperty(key, value);
    }
    snapshot = event.data.snapshot;
    const expanded = document.querySelector('.provider-details')?.open;
    mergeState();
    renderAll();
    if (expanded) {
      const detail = document.querySelector('.provider-details');
      if (detail) detail.open = true;
    }
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== storeKey) return;
    if (event.key === storeKey) {
      localState = readStorage(storeKey) ?? { projects: [], entries: [], budgets: {}, assignments: {} };
    }
    mergeState(); renderAll();
  });
  document.getElementById('btnRefresh').addEventListener('click', () => {
    window.parent.postMessage({type:'opc-cost:refresh', companyId}, location.origin);
  });
  document.getElementById('entryTable').addEventListener('change', async (event) => {
    const select = event.target.closest('[data-assign]');
    if (!select) return;
    select.disabled = true;
    try {
      const current = await fetch(ledgerUrl, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
      if (!current.ok) throw new Error('暂时无法读取账本');
      const ledger = await current.json();
      const row = ledger.txns.find((txn) => txn.id === select.dataset.assign);
      if (!row || row.orderId) throw new Error('请在财务收支核对最新关联订单');
      const projectId = select.value === unassigned.id ? null : select.value;
      const saved = await fetch(ledgerUrl, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ revision: ledger.revision, customers: [], orders: [],
          txns: [{ ...row, projectId }], removed: { customers: [], orders: [], txns: [] } }),
      });
      if (!saved.ok) throw new Error((await saved.json().catch(() => null))?.error || '项目归属没有保存');
      snapshot.cash = (snapshot.cash ?? []).map((entry) => entry.id === row.id ? { ...entry, projectId } : entry);
      mergeState(); renderAll(); toast('项目归属已保存');
      window.parent.postMessage({type:'opc-cost:refresh', companyId}, location.origin);
    } catch (error) {
      renderAll(); toast(error.message);
    } finally { select.disabled = false; }
  });
}

