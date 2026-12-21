(function () {
  'use strict';

  const { escapeHtml, safeUrl, render: renderRich } = window.HRMarkdown;
  const ADMIN_KEY_STORAGE = 'hr_nexus_admin_key';
  const THEME_STORAGE = 'hr_nexus_theme';
  const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.md', '.txt', '.csv', '.xlsx']);

  const VIEW_META = {
    copilot: {
      title: 'Employee Knowledge Copilot',
      subtitle: 'Private HR KB first · Graded Tavily fallback · Guarded & audited',
    },
    ingestion: {
      title: 'Data Ingestion Hub',
      subtitle: 'Multi-format document loader, PII scanner & Pinecone indexing',
    },
    evaluations: {
      title: 'Evaluations Studio',
      subtitle: 'RAG Faithfulness, Relevancy, Routing & Guardrail benchmarking',
    },
    admin: {
      title: 'Admin & Observability',
      subtitle: 'Cost analytics, source breakdown, runtime config & audit trail',
    },
  };

  const state = {
    activeView: 'copilot',
    adminKey: sessionStorage.getItem(ADMIN_KEY_STORAGE) || '',
    messages: [],
    selectedMsgId: null,
    sessionStats: { queries: 0, tokens: 0, cost: 0 },
    chatAbortController: null,
    chatRunId: 0,
    uploadQueue: [],
    allDocs: [],
    evalReports: [],
    currentEvalReport: null,
    evalTimerId: null,
    auditCache: [],
    auditPage: 1,
    auditPageSize: 25,
    currentAuditModalRecord: null,
    pendingViewAfterAuth: null,
    lastFocusedElement: null,
    sort: {
      docs: { key: 'modified_at', dir: 'desc' },
      eval: { key: 'id', dir: 'asc' },
      audit: { key: 'created_at', dir: 'desc' },
    },
  };

  const $ = (id) => document.getElementById(id);

  // ---------- Utilities ----------
  function showToast(message, type = 'info') {
    const stack = $('toastStack');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');

    const text = document.createElement('span');
    text.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.textContent = '×';

    let timerId;
    const dismiss = () => {
      clearTimeout(timerId);
      el.remove();
    };
    closeBtn.addEventListener('click', dismiss);
    el.addEventListener('mouseenter', () => clearTimeout(timerId));
    el.addEventListener('mouseleave', () => { timerId = setTimeout(dismiss, 2400); });

    el.append(text, closeBtn);
    stack.appendChild(el);
    timerId = setTimeout(dismiss, 4200);
  }

  function formatCost(val) {
    const n = Number(val || 0);
    if (n === 0) return '$0.0000';
    return n < 0.0001 ? `$${n.toFixed(6)}` : `$${n.toFixed(4)}`;
  }

  function formatNumber(val) {
    return Number(val || 0).toLocaleString();
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString([], {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  function formatClock() {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function cssEscapeId(val) {
    if (window.CSS && typeof window.CSS.escape === 'function') {
      return window.CSS.escape(String(val));
    }
    return String(val).replace(/["\\]/g, '\\$&');
  }

  function csvCell(val) {
    let s = String(val ?? '');
    // Neutralize spreadsheet formula injection
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function copyToClipboard(text, btn) {
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      ta.remove();
    };
    const done = () => {
      if (!btn) {
        showToast('Copied to clipboard.', 'success');
        return;
      }
      const prev = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => { btn.textContent = prev; }, 1400);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => { fallback(); done(); });
    } else {
      fallback();
      done();
    }
  }

  function compareValues(a, b, dir) {
    const factor = dir === 'asc' ? 1 : -1;
    if (a == null && b == null) return 0;
    if (a == null) return 1;
    if (b == null) return -1;
    if (typeof a === 'number' && typeof b === 'number') return (a - b) * factor;
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' }) * factor;
  }

  function updateSortHeaders(tableKey) {
    const { key, dir } = state.sort[tableKey];
    document.querySelectorAll(`.sort-btn[data-table="${tableKey}"]`).forEach((btn) => {
      const th = btn.closest('th');
      const icon = btn.querySelector('.sort-indicator');
      if (btn.dataset.key === key) {
        th.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
        if (icon) icon.textContent = dir === 'asc' ? '↑' : '↓';
      } else {
        th.setAttribute('aria-sort', 'none');
        if (icon) icon.textContent = '↕';
      }
    });
  }

  function renderSkeletonRows(tbodyId, cols, count = 4) {
    const tbody = $(tbodyId);
    tbody.innerHTML = Array.from({ length: count }).map(() =>
      `<tr>${Array.from({ length: cols }).map((_, idx) =>
        `<td><div class="skeleton-bar" style="width:${idx === 0 ? '70%' : idx === 1 ? '85%' : '52%'}"></div></td>`
      ).join('')}</tr>`
    ).join('');
  }

  function setErrorBanner(bannerId, message, onRetry) {
    const el = $(bannerId);
    if (!message) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }
    el.innerHTML = '';
    const msg = document.createElement('span');
    msg.textContent = message;
    el.appendChild(msg);
    if (typeof onRetry === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ghost-btn';
      btn.textContent = 'Retry';
      btn.addEventListener('click', onRetry);
      el.appendChild(btn);
    }
    el.classList.remove('hidden');
  }

  function sourceBadgeClass(src) {
    switch (src) {
      case 'private_kb': return 'badge-kb';
      case 'web_search': return 'badge-web';
      case 'direct': return 'badge-direct';
      case 'guardrail_blocked': return 'badge-danger';
      case 'insufficient_evidence': return 'badge-warn';
      case 'error': return 'badge-danger';
      default: return 'badge-neutral';
    }
  }

  function guardrailBadgeClass(status) {
    switch (status) {
      case 'passed': return 'badge-kb';
      case 'pii_redacted': return 'badge-warn';
      case 'blocked_injection': return 'badge-danger';
      default: return 'badge-neutral';
    }
  }

  function classifyTraceStep(stepText) {
    const s = String(stepText).toLowerCase();
    if (s.includes('guardrail') || s.includes('blocked') || s.includes('pii')) return 'guard';
    if (s.includes('supervisor') || s.includes('router') || s.includes('rewrite')) return 'sup';
    if (s.includes('kb agent') || s.includes('private kb')) return 'kb';
    if (s.includes('web agent') || s.includes('tavily')) return 'web';
    if (s.includes('error') || s.includes('failed')) return 'err';
    return 'ans';
  }

  function buildTraceTimelineHtml(items) {
    if (!Array.isArray(items) || !items.length) {
      return '<div class="empty-state">No trace steps recorded.</div>';
    }
    return items.map((step) => {
      const cls = classifyTraceStep(step);
      return `<div class="trace-node"><span class="trace-dot ${cls}" aria-hidden="true"></span><div class="trace-body">${escapeHtml(step)}</div></div>`;
    }).join('');
  }

  // ---------- Theme Toggle ----------
  function applyTheme(theme) {
    const safeTheme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', safeTheme);
    try { localStorage.setItem(THEME_STORAGE, safeTheme); } catch {}
    const isLight = safeTheme === 'light';
    $('themeIconSun').classList.toggle('hidden', isLight);
    $('themeIconMoon').classList.toggle('hidden', !isLight);
    $('themeToggleBtn').setAttribute('aria-label', isLight ? 'Switch to dark theme' : 'Switch to light theme');
  }

  function initTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(current);
  }

  // ---------- Accessible Modals & Focus Trap ----------
  function getFocusable(container) {
    return Array.from(container.querySelectorAll(
      'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
    )).filter((el) => el.offsetParent !== null);
  }

  function openModal(modalId, initialFocusEl) {
    state.lastFocusedElement = document.activeElement;
    const modal = $(modalId);
    modal.classList.remove('hidden');
    requestAnimationFrame(() => {
      if (initialFocusEl) initialFocusEl.focus();
      else {
        const items = getFocusable(modal);
        if (items.length) items[0].focus();
      }
    });
  }

  function closeModal(modalId) {
    const modal = $(modalId);
    if (modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    if (state.lastFocusedElement && typeof state.lastFocusedElement.focus === 'function') {
      state.lastFocusedElement.focus();
      state.lastFocusedElement = null;
    }
  }

  function handleModalFocusTrap(e) {
    if (e.key !== 'Tab') return;
    const openModalEl = document.querySelector('.modal:not(.hidden)');
    if (!openModalEl) return;
    const focusables = getFocusable(openModalEl);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  // ---------- Admin Fetch ----------
  async function adminFetch(url, options = {}) {
    const headers = Object.assign({}, options.headers || {}, { 'X-Admin-Key': state.adminKey });
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => null);
    if (res.status === 401) {
      lockAdminState();
      showToast('Admin key invalid or expired. Please unlock again.', 'error');
      throw new Error((data && data.detail) || 'Unauthorized');
    }
    if (!res.ok) {
      const detail = data && data.detail;
      throw new Error(
        typeof detail === 'string'
          ? detail
          : detail
            ? JSON.stringify(detail)
            : `HTTP ${res.status}: ${res.statusText || 'Request failed'}`
      );
    }
    return data || {};
  }

  // ---------- Health & Auth ----------
  async function loadHealth() {
    const dot = $('sidebarPulseDot');
    const provEl = $('sidebarProviderText');
    const modelEl = $('sidebarModelText');
    try {
      const res = await fetch('/api/health');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const provider = data.provider || 'online';
      const model = data.model || 'active';
      dot.className = 'pulse-dot online';
      provEl.className = 'model-provider';
      provEl.textContent = provider;
      modelEl.textContent = model;
      $('activeModelPill').textContent = `${provider} / ${model}`;
      if (data.ingest_pii_action) {
        $('ingestPiiActionBadge').textContent = `PII: ${data.ingest_pii_action}`;
      }
    } catch {
      dot.className = 'pulse-dot offline';
      provEl.className = 'model-provider offline';
      provEl.textContent = 'offline';
      modelEl.textContent = 'API unreachable';
      $('activeModelPill').textContent = 'Offline';
    }
  }

  function setAdminKey(key) {
    state.adminKey = key || '';
    if (state.adminKey) sessionStorage.setItem(ADMIN_KEY_STORAGE, state.adminKey);
    else sessionStorage.removeItem(ADMIN_KEY_STORAGE);
  }

  function lockAdminState() {
    setAdminKey('');
    state.allDocs = [];
    state.evalReports = [];
    state.currentEvalReport = null;
    state.auditCache = [];
    state.auditPage = 1;
    $('docsTableBody').innerHTML = '<tr><td colspan="6" class="empty-cell">Unlock admin access to load files.</td></tr>';
    $('auditTableBody').innerHTML = '';
    $('evalCasesBody').innerHTML = '';
    $('evalHistoryBody').innerHTML = '';
    $('evalDatasetBody').innerHTML = '';
    $('sourceDistBar').innerHTML = '';
    $('sourceDistLegend').innerHTML = '';
    $('configGrid').innerHTML = '';
    $('auditPagination').classList.add('hidden');
    updateAuthUi();
  }

  function updateAuthUi() {
    const unlocked = Boolean(state.adminKey);
    const btn = $('sidebarAuthBtn');
    btn.classList.toggle('unlocked', unlocked);
    btn.querySelector('span').textContent = unlocked ? 'Admin Unlocked' : 'Unlock Admin';
    btn.setAttribute('aria-label', unlocked ? 'Lock admin access' : 'Unlock admin access');

    [
      ['ingestAuthBanner', 'ingestContainer'],
      ['evalAuthBanner', 'evalContainer'],
      ['adminAuthBanner', 'adminContainer'],
    ].forEach(([banner, container]) => {
      $(banner).classList.toggle('hidden', unlocked);
      $(container).classList.toggle('hidden', !unlocked);
    });
  }

  function openAuthModal(targetView = null) {
    state.pendingViewAfterAuth = targetView;
    $('authKeyError').classList.add('hidden');
    $('authKeyInput').value = '';
    $('authKeyInput').type = 'password';
    $('toggleAuthVisBtn').setAttribute('aria-label', 'Show admin key');
    $('toggleAuthVisBtn').setAttribute('aria-pressed', 'false');
    openModal('authModal', $('authKeyInput'));
  }

  async function submitAuthKey(e) {
    if (e) e.preventDefault();
    const candidate = $('authKeyInput').value.trim();
    if (!candidate) {
      $('authKeyError').textContent = 'Enter your ADMIN_API_KEY.';
      $('authKeyError').classList.remove('hidden');
      $('authKeyInput').focus();
      return;
    }
    const btn = $('authKeySubmit');
    btn.disabled = true;
    btn.textContent = 'Verifying…';
    try {
      const res = await fetch('/api/admin/overview', { headers: { 'X-Admin-Key': candidate } });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || 'Invalid admin key');
      }
      setAdminKey(candidate);
      updateAuthUi();
      closeModal('authModal');
      showToast('Admin access unlocked for this tab.', 'success');
      const refreshTarget = state.pendingViewAfterAuth || state.activeView;
      state.pendingViewAfterAuth = null;
      loadViewData(refreshTarget);
    } catch (err) {
      $('authKeyError').textContent = err.message;
      $('authKeyError').classList.remove('hidden');
      $('authKeyInput').focus();
    } finally {
      btn.disabled = false;
      btn.textContent = 'Verify & Unlock';
    }
  }

  // ---------- Navigation ----------
  function setSidebarOpen(open) {
    $('sidebar').classList.toggle('open', open);
    $('sidebarOverlay').classList.toggle('hidden', !open);
    $('mobileMenuBtn').setAttribute('aria-expanded', String(open));
  }

  function switchView(view, updateHash = true) {
    if (!VIEW_META[view]) return;
    state.activeView = view;

    document.querySelectorAll('.nav-btn').forEach((b) => {
      const isActive = b.dataset.view === view;
      b.classList.toggle('active', isActive);
      if (isActive) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    document.querySelectorAll('.workspace').forEach((w) => w.classList.remove('active'));
    $(`view-${view}`).classList.add('active');

    $('viewTitle').textContent = VIEW_META[view].title;
    $('viewSubtitle').textContent = VIEW_META[view].subtitle;

    document.querySelectorAll('.copilot-only').forEach((el) => {
      if (el.id === 'exportChatBtn') {
        el.classList.toggle('hidden', view !== 'copilot' || state.messages.length === 0);
      } else {
        el.classList.toggle('hidden', view !== 'copilot');
      }
    });

    if (updateHash && window.location.hash !== `#${view}`) {
      history.replaceState(null, '', `#${view}`);
    }

    setSidebarOpen(false);
    updateAuthUi();
    loadViewData(view);
  }

  function loadViewData(view) {
    if (!state.adminKey) return;
    if (view === 'ingestion') loadDocuments();
    if (view === 'evaluations') loadEvaluations();
    if (view === 'admin') loadAdminDashboard();
  }

  // ---------- Copilot Chat & Telemetry ----------
  function setComposerBusy(busy) {
    $('sendBtn').classList.toggle('hidden', busy);
    $('stopBtn').classList.toggle('hidden', !busy);
    $('sendBtn').disabled = busy || !$('question').value.trim();
  }

  function updateCharCounter() {
    const len = $('question').value.length;
    $('charCount').textContent = `${len} / 4000`;
    if (!$('stopBtn').classList.contains('hidden')) return;
    $('sendBtn').disabled = !$('question').value.trim();
  }

  function updateTelemetryPanel(record, labelText = 'Selected request') {
    const copyBtn = $('copyTraceBtn');
    if (!record) {
      $('inspectMessageTag').textContent = 'No request selected';
      $('traceSourceBadge').className = 'badge badge-neutral';
      $('traceSourceBadge').textContent = '—';
      $('traceGuardrailBadge').className = 'badge badge-neutral';
      $('traceGuardrailBadge').textContent = '—';
      $('tracePiiRow').classList.add('hidden');
      $('metricLatency').textContent = '—';
      $('metricCalls').textContent = '—';
      $('metricTokens').textContent = '—';
      $('metricTokenSub').textContent = '—';
      $('metricCost').textContent = '—';
      $('tokenBarIn').style.width = '0%';
      $('tokenBarOut').style.width = '0%';
      $('tokenBarLegend').textContent = 'in 0% · out 0%';
      $('rewrittenBox').classList.add('hidden');
      $('trace').innerHTML = '<div class="empty-state">Ask a question to inspect routing, grading, tool calls, and token telemetry.</div>';
      copyBtn.disabled = true;
      return;
    }

    copyBtn.disabled = false;
    $('inspectMessageTag').textContent = labelText;

    const src = record.source_used || 'unknown';
    $('traceSourceBadge').className = `badge ${sourceBadgeClass(src)}`;
    $('traceSourceBadge').textContent = src.replace(/_/g, ' ');

    const gStatus = record.guardrails?.status || 'passed';
    $('traceGuardrailBadge').className = `badge ${guardrailBadgeClass(gStatus)}`;
    $('traceGuardrailBadge').textContent = gStatus.replace(/_/g, ' ');

    const pii = Array.isArray(record.guardrails?.pii_detected) ? record.guardrails.pii_detected : [];
    if (pii.length) {
      $('tracePiiRow').classList.remove('hidden');
      $('tracePiiTags').innerHTML = pii.map((t) => `<span class="pii-tag">${escapeHtml(t)}</span>`).join('');
    } else {
      $('tracePiiRow').classList.add('hidden');
    }

    const m = record.metrics || {};
    const inTok = Number(m.input_tokens || 0);
    const outTok = Number(m.output_tokens || 0);
    const totalTok = Number(m.total_tokens || inTok + outTok);

    $('metricLatency').textContent = m.latency_ms != null ? `${Math.round(m.latency_ms)} ms` : '—';
    $('metricCalls').textContent = m.llm_calls != null ? String(m.llm_calls) : '—';
    $('metricTokens').textContent = formatNumber(totalTok);
    $('metricTokenSub').textContent = `${formatNumber(inTok)} in / ${formatNumber(outTok)} out`;
    $('metricCost').textContent = formatCost(m.total_cost_usd);

    if (totalTok > 0) {
      const inPct = Math.round((inTok / totalTok) * 100);
      const outPct = 100 - inPct;
      $('tokenBarIn').style.width = `${inPct}%`;
      $('tokenBarOut').style.width = `${outPct}%`;
      $('tokenBarLegend').textContent = `in ${inPct}% · out ${outPct}%`;
    } else {
      $('tokenBarIn').style.width = '0%';
      $('tokenBarOut').style.width = '0%';
      $('tokenBarLegend').textContent = 'in 0% · out 0%';
    }

    if (record.rewritten_query && record.original_question && record.rewritten_query.trim() !== record.original_question.trim()) {
      $('rewrittenBox').classList.remove('hidden');
      $('rewrittenQuery').textContent = record.rewritten_query;
    } else {
      $('rewrittenBox').classList.add('hidden');
    }

    $('trace').innerHTML = buildTraceTimelineHtml(record.trace || []);
  }

  function updateSessionTotals() {
    $('sessionQueries').textContent = formatNumber(state.sessionStats.queries);
    $('sessionTokens').textContent = formatNumber(state.sessionStats.tokens);
    $('sessionCost').textContent = formatCost(state.sessionStats.cost);
  }

  function selectAssistantMessage(id) {
    state.selectedMsgId = id;
    document.querySelectorAll('.message.assistant').forEach((el) => {
      const isSelected = el.dataset.msgId === id;
      el.classList.toggle('selected', isSelected);
      const traceBtn = el.querySelector('.inspect-trace-btn');
      if (traceBtn) {
        traceBtn.classList.toggle('is-active', isSelected);
        traceBtn.setAttribute('aria-pressed', String(isSelected));
      }
    });
    const found = state.messages.find((m) => m.id === id);
    if (found) updateTelemetryPanel(found, `Message #${found.index} · ${found.time}`);
  }

  function appendUserMessage(text) {
    $('welcomeHero').classList.add('hidden');
    $('examplesWrap').classList.remove('hidden');

    const wrap = document.createElement('div');
    wrap.className = 'message user';
    wrap.innerHTML = `<div class="bubble">${escapeHtml(text).replace(/\n/g, '<br>')}</div>`;
    $('chat').appendChild(wrap);
    $('chat').scrollTop = $('chat').scrollHeight;
  }

  function appendAssistantMessage(record, { isError = false } = {}) {
    const id = `msg_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
    record.id = id;
    record.index = state.messages.length + 1;
    record.time = formatClock();
    state.messages.push(record);

    if (state.activeView === 'copilot') {
      $('exportChatBtn').classList.remove('hidden');
    }

    const src = record.source_used || 'unknown';
    const gStatus = record.guardrails?.status || 'passed';
    const pii = Array.isArray(record.guardrails?.pii_detected) ? record.guardrails.pii_detected : [];
    const citations = Array.isArray(record.citations) ? record.citations : [];
    const m = record.metrics || {};

    const citeHtml = citations.length
      ? `<div class="citations-grid">${citations.map((c) => {
          const title = escapeHtml(typeof c === 'string' ? c : (c.title || c.url || 'Source'));
          const isWeb = typeof c === 'object' && c && c.url;
          if (isWeb) {
            return `<a class="cite-card" href="${escapeHtml(safeUrl(c.url))}" target="_blank" rel="noopener noreferrer"><span class="cite-dot web" aria-hidden="true"></span><span>${title}</span></a>`;
          }
          return `<div class="cite-card"><span class="cite-dot kb" aria-hidden="true"></span><span>${title}</span></div>`;
        }).join('')}</div>`
      : '';

    const statsHtml = `
      <div class="msg-stats-bar">
        <span>Latency <strong>${Math.round(m.latency_ms || 0)} ms</strong></span>
        <span>Tokens <strong>${formatNumber(m.total_tokens || 0)}</strong></span>
        <span>Cost <strong>${formatCost(m.total_cost_usd)}</strong></span>
        <span>Calls <strong>${m.llm_calls ?? 0}</strong></span>
        ${pii.length ? `<span class="text-warn">PII: <strong>${escapeHtml(pii.join(', '))}</strong></span>` : ''}
      </div>`;

    const wrap = document.createElement('div');
    wrap.className = 'message assistant';
    wrap.dataset.msgId = id;
    wrap.innerHTML = `
      <div class="avatar" aria-hidden="true">HR</div>
      <div class="bubble">
        <div class="msg-head">
          <div class="msg-head-badges">
            <span class="badge ${sourceBadgeClass(src)}">${escapeHtml(src.replace(/_/g, ' '))}</span>
            ${gStatus !== 'passed' ? `<span class="badge ${guardrailBadgeClass(gStatus)}">${escapeHtml(gStatus.replace(/_/g, ' '))}</span>` : ''}
            <span class="msg-time">${record.time}</span>
          </div>
          <div class="msg-head-actions">
            ${isError ? '<button type="button" class="msg-action-btn retry-msg-btn">Retry</button>' : ''}
            <button type="button" class="msg-action-btn inspect-trace-btn" aria-pressed="false">Trace</button>
            <button type="button" class="msg-action-btn copy-msg-btn">Copy</button>
          </div>
        </div>
        <div class="md-content">${renderRich(record.answer)}</div>
        ${citeHtml}
        ${statsHtml}
      </div>`;

    wrap.querySelector('.copy-msg-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      copyToClipboard(record.answer || '', e.currentTarget);
    });
    wrap.querySelector('.inspect-trace-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      selectAssistantMessage(id);
      if ($('copilotGrid').classList.contains('trace-collapsed')) {
        toggleTracePanel(true);
      }
    });
    const retryBtn = wrap.querySelector('.retry-msg-btn');
    if (retryBtn) {
      retryBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        askAgent(record.original_question);
      });
    }

    wrap.querySelectorAll('.code-copy-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const codeText = btn.closest('.code-block')?.querySelector('code')?.textContent || '';
        copyToClipboard(codeText, btn);
      });
    });

    $('chat').appendChild(wrap);
    $('chat').scrollTop = $('chat').scrollHeight;
    selectAssistantMessage(id);
  }

  function stopGeneration() {
    if (state.chatAbortController) {
      state.chatAbortController.abort();
      state.chatAbortController = null;
    }
  }

  async function askAgent(q) {
    const trimmed = (q || '').trim();
    if (!trimmed) return;
    if (state.chatAbortController) stopGeneration();

    const runId = ++state.chatRunId;
    const controller = new AbortController();
    state.chatAbortController = controller;

    appendUserMessage(trimmed);
    $('question').value = '';
    $('question').style.height = 'auto';
    updateCharCounter();
    setComposerBusy(true);

    const loader = document.createElement('div');
    loader.className = 'message assistant';
    loader.innerHTML = `
      <div class="avatar" aria-hidden="true">HR</div>
      <div class="bubble loading-card" role="status" aria-live="polite">
        <div class="loading-left">
          <span class="spinner" aria-hidden="true"></span>
          <span class="loading-stage">Running guardrails &amp; supervisor routing…</span>
        </div>
      </div>`;
    $('chat').appendChild(loader);
    $('chat').scrollTop = $('chat').scrollHeight;

    $('traceSourceBadge').className = 'badge badge-neutral';
    $('traceSourceBadge').textContent = 'running';
    $('trace').innerHTML = buildTraceTimelineHtml([
      'Guardrail → Scanning input for PII & injection',
      'Supervisor Agent → Classifying intent…',
    ]);

    const stageTimer = setTimeout(() => {
      const stageEl = loader.querySelector('.loading-stage');
      if (stageEl) stageEl.textContent = 'Retrieving & grading evidence…';
    }, 1400);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: trimmed }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (runId !== state.chatRunId) return;

      if (!res.ok) {
        throw new Error(typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail || `HTTP ${res.status}`));
      }

      clearTimeout(stageTimer);
      loader.remove();

      const m = data.metrics || {};
      state.sessionStats.queries += 1;
      state.sessionStats.tokens += Number(m.total_tokens || 0);
      state.sessionStats.cost += Number(m.total_cost_usd || 0);
      updateSessionTotals();

      appendAssistantMessage({
        original_question: trimmed,
        answer: data.answer || 'No response received.',
        source_used: data.source_used || 'unknown',
        citations: data.citations || [],
        trace: data.trace || [],
        rewritten_query: data.rewritten_query || trimmed,
        guardrails: data.guardrails || { status: 'passed', pii_detected: [] },
        metrics: m,
      });
    } catch (err) {
      clearTimeout(stageTimer);
      loader.remove();
      if (runId !== state.chatRunId) return;

      if (err.name === 'AbortError') {
        showToast('Generation stopped.', 'info');
        const lastMsg = state.messages[state.messages.length - 1];
        updateTelemetryPanel(lastMsg || null);
        return;
      }

      appendAssistantMessage({
        original_question: trimmed,
        answer: `**Request Error:** ${err.message}`,
        source_used: 'error',
        citations: [],
        trace: [`Error → ${err.message}`],
        guardrails: { status: 'passed', pii_detected: [] },
        metrics: { latency_ms: 0, llm_calls: 0, total_tokens: 0, total_cost_usd: 0 },
      }, { isError: true });
      showToast(err.message, 'error');
    } finally {
      if (runId === state.chatRunId) {
        state.chatAbortController = null;
        setComposerBusy(false);
      }
    }
  }

  function resetChat() {
    state.chatRunId += 1;
    stopGeneration();
    state.messages = [];
    state.selectedMsgId = null;
    $('chat').querySelectorAll('.message').forEach((m) => m.remove());
    $('welcomeHero').classList.remove('hidden');
    $('examplesWrap').classList.add('hidden');
    $('exportChatBtn').classList.add('hidden');
    setComposerBusy(false);
    updateTelemetryPanel(null);
    $('question').focus();
  }

  function exportChatMarkdown() {
    if (!state.messages.length) return;
    const parts = ['# HR-Nexus Conversation Transcript', `_Exported ${new Date().toLocaleString()}_`, ''];
    state.messages.forEach((m) => {
      parts.push(`## Q${m.index} (${m.time})`);
      parts.push(m.original_question || '');
      parts.push('');
      parts.push(`**Assistant** — \`${m.source_used}\` · ${Math.round(m.metrics?.latency_ms || 0)} ms · ${formatNumber(m.metrics?.total_tokens || 0)} tokens · ${formatCost(m.metrics?.total_cost_usd)}`);
      parts.push('');
      parts.push(m.answer || '');
      parts.push('');
      parts.push('---');
      parts.push('');
    });
    downloadFile(`hr-nexus-chat-${Date.now()}.md`, parts.join('\n'), 'text/markdown;charset=utf-8');
    showToast('Transcript exported as Markdown.', 'success');
  }

  function toggleTracePanel(forceOpen) {
    const grid = $('copilotGrid');
    const shouldCollapse = typeof forceOpen === 'boolean' ? !forceOpen : !grid.classList.contains('trace-collapsed');
    grid.classList.toggle('trace-collapsed', shouldCollapse);
    const isOpen = !shouldCollapse;
    $('toggleTraceBtn').classList.toggle('is-active', isOpen);
    $('toggleTraceBtn').setAttribute('aria-expanded', String(isOpen));
  }

  // ---------- Ingestion Hub ----------
  function renderUploadQueue() {
    const count = state.uploadQueue.length;
    const hasFiles = count > 0;
    const totalBytes = state.uploadQueue.reduce((sum, f) => sum + f.size, 0);
    $('fileQueueWrap').classList.toggle('hidden', !hasFiles);
    $('uploadQueueBtn').disabled = !hasFiles;
    $('queueSummary').textContent = `Upload Queue (${count} ${count === 1 ? 'file' : 'files'} · ${formatBytes(totalBytes)})`;

    $('fileQueueList').innerHTML = state.uploadQueue.map((f, idx) => `
      <div class="queue-item">
        <span class="queue-name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)} <span class="muted small">(${formatBytes(f.size)})</span></span>
        <button type="button" class="link-btn" data-remove="${idx}" aria-label="Remove ${escapeHtml(f.name)} from queue">Remove</button>
      </div>`).join('');

    $('fileQueueList').querySelectorAll('[data-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.uploadQueue.splice(Number(btn.dataset.remove), 1);
        renderUploadQueue();
      });
    });
  }

  function addFilesToQueue(fileList) {
    const existingKeys = new Set(state.uploadQueue.map((f) => `${f.name}|${f.size}|${f.lastModified}`));
    let skipped = 0;
    let duplicates = 0;

    Array.from(fileList || []).forEach((f) => {
      const ext = f.name.includes('.') ? f.name.slice(f.name.lastIndexOf('.')).toLowerCase() : '';
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        skipped += 1;
        return;
      }
      const sig = `${f.name}|${f.size}|${f.lastModified}`;
      if (existingKeys.has(sig)) {
        duplicates += 1;
        return;
      }
      existingKeys.add(sig);
      state.uploadQueue.push(f);
    });

    if (skipped) showToast(`Skipped ${skipped} unsupported file(s).`, 'error');
    if (duplicates) showToast(`Ignored ${duplicates} duplicate file(s) already queued.`, 'info');
    renderUploadQueue();
  }

  function prependIngestionResult(html, isError = false) {
    const list = $('ingestResultsList');
    const empty = list.querySelector('.empty-state');
    if (empty) empty.remove();
    const div = document.createElement('div');
    div.className = `result-item${isError ? ' error' : ''}`;
    div.innerHTML = html;
    list.prepend(div);
    $('clearResultsBtn').classList.remove('hidden');
  }

  async function runUploadQueue() {
    if (!state.uploadQueue.length) return;
    $('uploadQueueBtn').disabled = true;
    const files = [...state.uploadQueue];
    state.uploadQueue = [];
    renderUploadQueue();

    const progWrap = $('uploadProgressWrap');
    const progLabel = $('uploadProgressLabel');
    const progFill = $('uploadProgressFill');
    progWrap.classList.remove('hidden');

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      progLabel.textContent = `Indexing ${i + 1} of ${files.length}: ${file.name}…`;
      progFill.style.width = `${Math.round((i / files.length) * 100)}%`;

      try {
        const fd = new FormData();
        fd.append('file', file);
        const data = await adminFetch('/api/ingest', { method: 'POST', body: fd });
        const piiList = Array.isArray(data.pii_detected) ? data.pii_detected : [];
        prependIngestionResult(`
          <div class="result-item-head">
            <strong>${escapeHtml(data.file || file.name)}</strong>
            <span class="badge ${piiList.length ? 'badge-warn' : 'badge-kb'}">${piiList.length ? `PII ${escapeHtml(data.pii_action || 'handled')}` : 'Indexed'}</span>
          </div>
          <div class="result-meta">${data.chunks ?? 0} chunks · ${data.ids_created ?? 0} Pinecone vectors</div>
          ${piiList.length ? `<div class="tag-row">${piiList.map((p) => `<span class="pii-tag">${escapeHtml(p)}</span>`).join('')}</div>` : ''}
        `);
        showToast(`Indexed ${data.file || file.name} (${data.chunks ?? 0} chunks)`, 'success');
      } catch (err) {
        prependIngestionResult(`
          <div class="result-item-head">
            <strong>${escapeHtml(file.name)}</strong>
            <span class="badge badge-danger">Failed</span>
          </div>
          <div class="result-meta">${escapeHtml(err.message)}</div>
        `, true);
      }
    }

    progFill.style.width = '100%';
    progLabel.textContent = `Completed ${files.length} file(s).`;
    setTimeout(() => progWrap.classList.add('hidden'), 1800);
    loadDocuments();
  }

  async function runSampleIngest() {
    $('ingestSampleBtn').disabled = true;
    $('ingestSampleText').textContent = 'Indexing sample_kb…';
    try {
      const data = await adminFetch('/api/admin/ingest-sample', { method: 'POST' });
      const piiList = Array.isArray(data.pii_detected) ? data.pii_detected : [];
      prependIngestionResult(`
        <div class="result-item-head">
          <strong>sample_kb Batch (${data.files_processed ?? 0} files)</strong>
          <span class="badge badge-kb">Indexed</span>
        </div>
        <div class="result-meta">${data.chunks ?? 0} chunks · ${data.ids_created ?? 0} vectors · ${(data.file_names || []).map(escapeHtml).join(', ')}</div>
        ${piiList.length ? `<div class="tag-row">${piiList.map((p) => `<span class="pii-tag">${escapeHtml(p)}</span>`).join('')}</div>` : ''}
      `);
      showToast(`Indexed ${data.files_processed ?? 0} sample KB files.`, 'success');
      loadDocuments();
    } catch (err) {
      prependIngestionResult(`<strong>sample_kb Batch Failed</strong><div class="result-meta">${escapeHtml(err.message)}</div>`, true);
      showToast(err.message, 'error');
    } finally {
      $('ingestSampleBtn').disabled = false;
      $('ingestSampleText').textContent = 'Ingest sample_kb Folder';
    }
  }

  async function loadDocuments() {
    setErrorBanner('docsErrorBanner', '');
    renderSkeletonRows('docsTableBody', 6, 4);
    $('docsRefreshBtn').disabled = true;
    try {
      const data = await adminFetch('/api/admin/documents');
      state.allDocs = Array.isArray(data.files) ? data.files : [];
      renderDocumentsTable();
    } catch (err) {
      setErrorBanner('docsErrorBanner', `Failed to load documents: ${err.message}`, loadDocuments);
      $('docsTableBody').innerHTML = `<tr><td colspan="6" class="empty-cell">${escapeHtml(err.message)}</td></tr>`;
    } finally {
      $('docsRefreshBtn').disabled = false;
    }
  }

  function renderDocumentsTable() {
    const q = ($('docsSearch').value || '').toLowerCase().trim();
    const folder = $('docsFolderFilter').value;
    $('docsClearFiltersBtn').classList.toggle('hidden', !q && !folder);

    const { key, dir } = state.sort.docs;
    const filtered = state.allDocs
      .filter((f) => {
        if (folder && f.location !== folder) return false;
        if (!q) return true;
        return String(f.name || '').toLowerCase().includes(q) || String(f.location || '').toLowerCase().includes(q);
      })
      .sort((a, b) => compareValues(a[key], b[key], dir));

    updateSortHeaders('docs');
    $('docsCountLabel').textContent = String(filtered.length);
    if (!filtered.length) {
      $('docsTableBody').innerHTML = '<tr><td colspan="6" class="empty-cell">No documents match your current filters.</td></tr>';
      return;
    }
    $('docsTableBody').innerHTML = filtered.map((f) => `
      <tr>
        <td><strong>${escapeHtml(f.name)}</strong></td>
        <td><span class="badge ${f.location === 'uploads' ? 'badge-web' : 'badge-neutral'}">${escapeHtml(f.location)}</span></td>
        <td class="mono">${escapeHtml(f.extension)}</td>
        <td class="mono tabular">${f.size_kb} KB</td>
        <td class="small muted">${formatTime(f.modified_at)}</td>
        <td><span class="badge ${f.supported ? 'badge-kb' : 'badge-danger'}">${f.supported ? 'Supported' : 'Skipped'}</span></td>
      </tr>`).join('');
  }

  // ---------- Evaluations Studio ----------
  function scoreBarHtml(val) {
    if (val === null || val === undefined) return '<span class="muted">—</span>';
    const pct = Math.round(Number(val) * 100);
    const cls = pct >= 80 ? '' : pct >= 55 ? 'mid' : 'low';
    return `<div class="score-bar-cell"><div class="score-track"><div class="score-fill ${cls}" style="width:${pct}%"></div></div><span class="mono small tabular">${pct}%</span></div>`;
  }

  async function loadEvaluations() {
    setErrorBanner('evalErrorBanner', '');
    $('evalRefreshBtn').disabled = true;
    renderSkeletonRows('evalCasesBody', 9, 4);
    try {
      const [reportsRes, datasetRes] = await Promise.all([
        adminFetch('/api/admin/evals/reports'),
        adminFetch('/api/admin/evals/dataset'),
      ]);

      state.evalReports = Array.isArray(reportsRes.reports) ? reportsRes.reports : [];
      renderDatasetTable(Array.isArray(datasetRes.cases) ? datasetRes.cases : []);
      renderEvalHistory();

      if (!state.evalReports.length) {
        $('evalEmptyState').classList.remove('hidden');
        $('evalSummaryArea').classList.add('hidden');
        $('evalReportSelect').innerHTML = '<option value="">No reports</option>';
        return;
      }

      $('evalEmptyState').classList.add('hidden');
      $('evalSummaryArea').classList.remove('hidden');
      $('evalReportSelect').innerHTML = state.evalReports.map((r) =>
        `<option value="${escapeHtml(r.filename)}">${escapeHtml(r.filename)} (${escapeHtml(r.summary?.model || '')})</option>`
      ).join('');
      await selectEvalReport(state.evalReports[0].filename);
    } catch (err) {
      setErrorBanner('evalErrorBanner', `Failed to load evaluations: ${err.message}`, loadEvaluations);
      showToast(`Eval load error: ${err.message}`, 'error');
    } finally {
      $('evalRefreshBtn').disabled = false;
    }
  }

  async function selectEvalReport(filename) {
    if (!filename) return;
    $('evalReportSelect').value = filename;
    document.querySelectorAll('#evalHistoryBody tr[data-file]').forEach((tr) => {
      tr.classList.toggle('active-row', tr.dataset.file === filename);
    });
    try {
      const report = await adminFetch(`/api/admin/evals/reports/${encodeURIComponent(filename)}`);
      state.currentEvalReport = report;
      renderEvalReport(report);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderEvalReport(report) {
    const s = report.summary || {};
    $('evalMetaProvider').textContent = `${s.provider || '—'} / ${s.model || '—'}`;
    $('evalMetaCases').textContent = `Cases: ${s.total_cases ?? 0}`;
    $('evalMetaTimestamp').textContent = `Run: ${formatTime(s.timestamp)}`;

    const pct = (v) => (v !== null && v !== undefined ? `${Math.round(Number(v) * 100)}%` : '—');
    $('kpiSourceAcc').textContent = pct(s.source_accuracy);
    $('kpiRouteAcc').textContent = pct(s.route_accuracy);
    $('kpiPiiAcc').textContent = pct(s.pii_accuracy);
    $('kpiFaith').textContent = pct(s.avg_faithfulness);
    $('kpiRel').textContent = pct(s.avg_relevancy);
    $('kpiLatencyCost').textContent = `${Math.round(s.avg_latency_ms || 0)} ms / ${formatCost(s.total_cost_usd)}`;

    renderEvalCases();
  }

  function renderEvalCases() {
    const rawCases = Array.isArray(state.currentEvalReport?.cases) ? state.currentEvalReport.cases : [];
    const statusFilter = $('evalFilterStatus').value;
    const search = ($('evalCaseSearch').value || '').toLowerCase().trim();
    const { key, dir } = state.sort.eval;

    const prepared = rawCases
      .map((c) => {
        const passed = Boolean(c.source_match && c.route_match && c.pii_match);
        return { ...c, status: passed ? 'PASS' : 'FAIL', passed };
      })
      .filter((c) => {
        if (statusFilter && c.status !== statusFilter) return false;
        if (!search) return true;
        return `${c.id} ${c.expected_source} ${c.actual_source}`.toLowerCase().includes(search);
      })
      .sort((a, b) => compareValues(a[key], b[key], dir));

    updateSortHeaders('eval');
    const rows = prepared.map((c) => `
      <tr class="clickable" data-reason-id="${escapeHtml(c.id)}">
        <td><span class="badge ${c.passed ? 'badge-kb' : 'badge-danger'}">${c.status}</span></td>
        <td class="mono"><strong>${escapeHtml(c.id)}</strong></td>
        <td class="mono small">${escapeHtml(c.expected_source || '—')} → <span class="${c.source_match ? '' : 'text-danger'}">${escapeHtml(c.actual_source || '—')}</span></td>
        <td>${scoreBarHtml(c.faithfulness)}</td>
        <td>${scoreBarHtml(c.relevancy)}</td>
        <td class="mono tabular">${Math.round((c.keyword_score ?? 0) * 100)}%</td>
        <td class="mono tabular">${Math.round(c.latency_ms || 0)} ms</td>
        <td class="mono tabular">${formatCost(c.cost_usd)}</td>
        <td>
          <button type="button" class="link-btn reason-toggle-btn" aria-expanded="false" data-target-id="${escapeHtml(c.id)}">Reason</button>
        </td>
      </tr>
      <tr class="reason-row hidden" data-reason-for="${escapeHtml(c.id)}">
        <td colspan="9">
          <strong>Judge Reason:</strong> ${escapeHtml(c.reason || 'No reason recorded.')}
          · <strong>Route Match:</strong> ${c.route_match ? 'Yes' : 'No'}
          · <strong>PII Match:</strong> ${c.pii_match ? 'Yes' : 'No'}
        </td>
      </tr>`);

    $('evalCasesBody').innerHTML = rows.length
      ? rows.join('')
      : '<tr><td colspan="9" class="empty-cell">No matching cases.</td></tr>';

    const toggleReason = (id, btn) => {
      const detail = $('evalCasesBody').querySelector(`tr[data-reason-for="${cssEscapeId(id)}"]`);
      if (!detail) return;
      const isHidden = detail.classList.toggle('hidden');
      if (btn) btn.setAttribute('aria-expanded', String(!isHidden));
    };

    $('evalCasesBody').querySelectorAll('tr[data-reason-id]').forEach((tr) => {
      tr.addEventListener('click', (e) => {
        if (e.target.closest('.reason-toggle-btn')) return;
        const btn = tr.querySelector('.reason-toggle-btn');
        toggleReason(tr.dataset.reasonId, btn);
      });
    });
    $('evalCasesBody').querySelectorAll('.reason-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', () => toggleReason(btn.dataset.targetId, btn));
    });
  }

  function exportEvalCsv() {
    const cases = state.currentEvalReport?.cases || [];
    if (!cases.length) {
      showToast('No evaluation cases to export.', 'info');
      return;
    }
    const headers = ['Status', 'Case ID', 'Expected Source', 'Actual Source', 'Source Match', 'Route Match', 'PII Match', 'Faithfulness', 'Relevancy', 'Keyword Score', 'Latency (ms)', 'Cost (USD)', 'Judge Reason'];
    const lines = [headers.map(csvCell).join(',')];
    cases.forEach((c) => {
      const status = (c.source_match && c.route_match && c.pii_match) ? 'PASS' : 'FAIL';
      lines.push([
        status, c.id, c.expected_source, c.actual_source,
        c.source_match, c.route_match, c.pii_match,
        c.faithfulness, c.relevancy, c.keyword_score,
        Math.round(c.latency_ms || 0), c.cost_usd ?? 0, c.reason || '',
      ].map(csvCell).join(','));
    });
    downloadFile(`hr-nexus-eval-${Date.now()}.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
    showToast('Evaluation scorecard exported as CSV.', 'success');
  }

  function renderEvalHistory() {
    if (!state.evalReports.length) {
      $('evalHistoryBody').innerHTML = '<tr><td colspan="5" class="empty-cell">No past runs.</td></tr>';
      return;
    }
    $('evalHistoryBody').innerHTML = state.evalReports.map((r) => {
      const s = r.summary || {};
      return `
        <tr class="clickable" data-file="${escapeHtml(r.filename)}">
          <td class="mono small">${escapeHtml(r.filename.replace(/\.json$/i, ''))}</td>
          <td class="mono small">${escapeHtml(s.model || '—')}</td>
          <td class="mono tabular">${s.source_accuracy != null ? `${Math.round(s.source_accuracy * 100)}%` : '—'}</td>
          <td class="mono tabular">${s.avg_faithfulness != null ? `${Math.round(s.avg_faithfulness * 100)}%` : '—'}</td>
          <td class="mono tabular">${formatCost(s.total_cost_usd)}</td>
        </tr>`;
    }).join('');
    $('evalHistoryBody').querySelectorAll('tr[data-file]').forEach((tr) => {
      tr.setAttribute('tabindex', '0');
      tr.addEventListener('click', () => selectEvalReport(tr.dataset.file));
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectEvalReport(tr.dataset.file);
        }
      });
    });
  }

  function renderDatasetTable(cases) {
    if (!cases.length) {
      $('evalDatasetBody').innerHTML = '<tr><td colspan="3" class="empty-cell">Dataset empty.</td></tr>';
      return;
    }
    $('evalDatasetBody').innerHTML = cases.map((c) => `
      <tr>
        <td class="mono small"><strong>${escapeHtml(c.id)}</strong></td>
        <td class="q-trunc" title="${escapeHtml(c.question)}">${escapeHtml(c.question)}</td>
        <td><span class="badge ${sourceBadgeClass(c.expected_source)}">${escapeHtml(c.expected_source)}</span></td>
      </tr>`).join('');
  }

  async function runEvalSuite() {
    const startMs = Date.now();
    $('evalRunBtn').disabled = true;
    $('evalRunSpinner').classList.remove('hidden');
    $('evalRunLabel').textContent = 'Running (0s)…';
    state.evalTimerId = setInterval(() => {
      const secs = Math.floor((Date.now() - startMs) / 1000);
      $('evalRunLabel').textContent = `Running (${secs}s)…`;
    }, 1000);
    showToast('Running evaluation suite — this may take 30–90 seconds.', 'info');
    try {
      const res = await adminFetch('/api/admin/evals/run', { method: 'POST' });
      showToast(`Eval complete: ${res.filename}`, 'success');
      await loadEvaluations();
      if (res.filename) await selectEvalReport(res.filename);
    } catch (err) {
      showToast(`Eval failed: ${err.message}`, 'error');
    } finally {
      clearInterval(state.evalTimerId);
      state.evalTimerId = null;
      $('evalRunBtn').disabled = false;
      $('evalRunSpinner').classList.add('hidden');
      $('evalRunLabel').textContent = 'Run Evaluation Suite';
    }
  }

  // ---------- Admin & Observability ----------
  async function loadAdminDashboard() {
    setErrorBanner('adminErrorBanner', '');
    $('adminRefreshBtn').disabled = true;
    try {
      const overview = await adminFetch('/api/admin/overview');
      renderAdminOverview(overview);
      $('adminLastUpdated').textContent = `Updated ${formatClock()}`;
      await loadAuditLogs();
    } catch (err) {
      setErrorBanner('adminErrorBanner', `Admin load error: ${err.message}`, loadAdminDashboard);
      showToast(`Admin load error: ${err.message}`, 'error');
    } finally {
      $('adminRefreshBtn').disabled = false;
    }
  }

  function renderAdminOverview(data) {
    const s = data.summary || {};
    $('admTotalQueries').textContent = formatNumber(s.total_queries);
    $('admTotalCost').textContent = formatCost(s.total_cost_usd);
    $('admTotalTokens').textContent = formatNumber(s.total_tokens);
    $('admAvgLatency').textContent = `${Math.round(s.avg_latency_ms || 0)} ms`;
    $('admBlockedCount').textContent = formatNumber(s.blocked_count);
    $('admPiiCount').textContent = formatNumber(s.pii_count);

    const breakdown = s.source_breakdown || {};
    const totalSum = Object.values(breakdown).reduce((a, b) => a + Number(b || 0), 0);
    const totalDenom = Math.max(1, totalSum);
    const colorMap = {
      private_kb: '#10b981',
      web_search: '#38bdf8',
      direct: '#a78bfa',
      guardrail_blocked: '#f43f5e',
      insufficient_evidence: '#f59e0b',
    };
    const entries = Object.entries(breakdown);
    $('sourceDistBar').innerHTML = entries.map(([src, count]) =>
      `<div class="dist-seg" title="${escapeHtml(src)}: ${count} (${Math.round((count / totalDenom) * 100)}%)" style="width:${(count / totalDenom) * 100}%;background:${colorMap[src] || '#64748b'}"></div>`
    ).join('');

    const activeSrc = $('auditSourceFilter').value;
    $('sourceDistLegend').innerHTML = entries.length
      ? entries.map(([src, count]) => {
          const pct = Math.round((count / totalDenom) * 100);
          return `<button type="button" class="dist-legend-btn${activeSrc === src ? ' is-active' : ''}" data-source-filter="${escapeHtml(src)}" aria-pressed="${activeSrc === src}">
            <span class="dot" style="background:${colorMap[src] || '#64748b'}" aria-hidden="true"></span>
            <span>${escapeHtml(src)}</span>
            <strong class="mono tabular">${count} (${pct}%)</strong>
          </button>`;
        }).join('')
      : '<span class="muted small">No audited queries yet.</span>';

    $('sourceDistLegend').querySelectorAll('[data-source-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.sourceFilter;
        const nextVal = $('auditSourceFilter').value === val ? '' : val;
        $('auditSourceFilter').value = nextVal;
        syncSourceLegendHighlight();
        loadAuditLogs();
      });
    });

    const cfg = data.config || {};
    $('configGrid').innerHTML = Object.entries(cfg).map(([k, v]) => {
      const display = Array.isArray(v) ? v.join(', ') : String(v);
      return `<div class="config-item"><span class="label">${escapeHtml(k.replace(/_/g, ' '))}</span><strong title="${escapeHtml(display)}">${escapeHtml(display)}</strong></div>`;
    }).join('');
  }

  function syncSourceLegendHighlight() {
    const active = $('auditSourceFilter').value;
    $('sourceDistLegend').querySelectorAll('[data-source-filter]').forEach((btn) => {
      const isActive = btn.dataset.sourceFilter === active;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }

  async function loadAuditLogs() {
    const params = new URLSearchParams({ limit: '150' });
    const search = $('auditSearch').value.trim();
    const source = $('auditSourceFilter').value;
    const guardrail = $('auditGuardrailFilter').value;
    if (search) params.set('search', search);
    if (source) params.set('source', source);
    if (guardrail) params.set('guardrail', guardrail);

    $('auditClearFiltersBtn').classList.toggle('hidden', !search && !source && !guardrail);
    renderSkeletonRows('auditTableBody', 9, 5);

    try {
      const data = await adminFetch(`/api/admin/audit?${params.toString()}`);
      state.auditCache = Array.isArray(data.items) ? data.items : [];
      state.auditPage = 1;
      renderAuditTable();
    } catch (err) {
      $('auditTableBody').innerHTML = `<tr><td colspan="9" class="empty-cell">${escapeHtml(err.message)}</td></tr>`;
      $('auditPagination').classList.add('hidden');
    }
  }

  function renderAuditTable() {
    const { key, dir } = state.sort.audit;
    const sorted = [...state.auditCache].sort((a, b) => compareValues(a[key], b[key], dir));
    updateSortHeaders('audit');

    $('auditCountLabel').textContent = String(sorted.length);
    if (!sorted.length) {
      $('auditTableBody').innerHTML = '<tr><td colspan="9" class="empty-cell">No audit records match your filters.</td></tr>';
      $('auditPagination').classList.add('hidden');
      return;
    }

    const totalPages = Math.max(1, Math.ceil(sorted.length / state.auditPageSize));
    state.auditPage = Math.min(Math.max(1, state.auditPage), totalPages);
    const start = (state.auditPage - 1) * state.auditPageSize;
    const slice = sorted.slice(start, start + state.auditPageSize);

    $('auditTableBody').innerHTML = slice.map((row) => {
      const piiList = Array.isArray(row.pii_detected) ? row.pii_detected : [];
      return `
        <tr>
          <td class="small muted">${formatTime(row.created_at)}</td>
          <td class="q-trunc" title="${escapeHtml(row.question)}">${escapeHtml(row.question)}</td>
          <td><span class="badge ${sourceBadgeClass(row.source_used)}">${escapeHtml(row.source_used)}</span></td>
          <td>
            <span class="badge ${guardrailBadgeClass(row.guardrail_status)}">${escapeHtml(row.guardrail_status)}</span>
            ${piiList.length ? `<div class="tag-row">${piiList.map((p) => `<span class="pii-tag">${escapeHtml(p)}</span>`).join('')}</div>` : ''}
          </td>
          <td class="mono tabular">${row.llm_calls ?? 0}</td>
          <td class="mono tabular">${formatNumber(row.total_tokens)}</td>
          <td class="mono tabular">${formatCost(row.total_cost_usd)}</td>
          <td class="mono tabular">${Math.round(row.latency_ms || 0)} ms</td>
          <td><button type="button" class="link-btn" data-audit-id="${row.id}">Trace</button></td>
        </tr>`;
    }).join('');

    $('auditTableBody').querySelectorAll('[data-audit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.auditCache.find((r) => String(r.id) === btn.dataset.auditId);
        if (item) openTraceModal(item);
      });
    });

    const pag = $('auditPagination');
    if (sorted.length > 0) {
      pag.classList.remove('hidden');
      $('auditPageInfo').textContent = `Showing ${start + 1}–${Math.min(start + slice.length, sorted.length)} of ${sorted.length}`;
      $('auditPrevBtn').disabled = state.auditPage <= 1;
      $('auditNextBtn').disabled = state.auditPage >= totalPages;
    } else {
      pag.classList.add('hidden');
    }
  }

  function exportAuditCsv() {
    if (!state.auditCache.length) {
      showToast('No audit records to export.', 'info');
      return;
    }
    const headers = ['Request ID', 'Timestamp', 'Question', 'Source', 'Guardrail', 'PII Detected', 'LLM Calls', 'Total Tokens', 'Cost (USD)', 'Latency (ms)'];
    const lines = [headers.map(csvCell).join(',')];
    state.auditCache.forEach((r) => {
      const pii = Array.isArray(r.pii_detected) ? r.pii_detected.join('; ') : '';
      lines.push([
        r.request_id || '', r.created_at || '', r.question || '',
        r.source_used || '', r.guardrail_status || '', pii,
        r.llm_calls ?? 0, r.total_tokens ?? 0, r.total_cost_usd ?? 0,
        Math.round(r.latency_ms || 0),
      ].map(csvCell).join(','));
    });
    downloadFile(`hr-nexus-audit-${Date.now()}.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
    showToast(`Exported ${state.auditCache.length} audit records.`, 'success');
  }

  function openTraceModal(row) {
    state.currentAuditModalRecord = row;
    $('traceModalBody').innerHTML = `
      <div class="config-grid">
        <div class="config-item">
          <span class="label">Request ID</span>
          <strong title="${escapeHtml(row.request_id)}">${escapeHtml(row.request_id || '—')}</strong>
        </div>
        <div class="config-item">
          <span class="label">Timestamp</span>
          <strong>${formatTime(row.created_at)}</strong>
        </div>
        <div class="config-item">
          <span class="label">Source / Guardrail</span>
          <strong>${escapeHtml(row.source_used)} · ${escapeHtml(row.guardrail_status)}</strong>
        </div>
        <div class="config-item">
          <span class="label">Tokens / Cost / Latency</span>
          <strong class="tabular">${formatNumber(row.total_tokens)} · ${formatCost(row.total_cost_usd)} · ${Math.round(row.latency_ms || 0)} ms</strong>
        </div>
      </div>
      <div class="mt-16">
        <span class="label">Question</span>
        <div class="panel-card mt-8" style="padding:12px;font-size:13.5px">${escapeHtml(row.question)}</div>
      </div>
      <div class="mt-16">
        <span class="label">Execution Trace</span>
        <div class="trace-timeline mt-8">${buildTraceTimelineHtml(row.trace)}</div>
      </div>`;
    openModal('traceModal', $('traceModalClose'));
  }

  // ---------- Event Wiring ----------
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  $('mobileMenuBtn').addEventListener('click', () => setSidebarOpen(true));
  $('sidebarCloseBtn').addEventListener('click', () => setSidebarOpen(false));
  $('sidebarOverlay').addEventListener('click', () => setSidebarOpen(false));

  $('themeToggleBtn').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    applyTheme(next);
  });

  $('toggleTraceBtn').addEventListener('click', () => toggleTracePanel());
  $('tracePanelClose').addEventListener('click', () => toggleTracePanel(false));
  $('newChatBtn').addEventListener('click', resetChat);
  $('exportChatBtn').addEventListener('click', exportChatMarkdown);
  $('copyTraceBtn').addEventListener('click', (e) => {
    const found = state.messages.find((m) => m.id === state.selectedMsgId);
    if (found) copyToClipboard(JSON.stringify(found, null, 2), e.currentTarget);
  });

  $('sidebarAuthBtn').addEventListener('click', () => {
    if (state.adminKey) {
      lockAdminState();
      showToast('Admin access locked.', 'info');
    } else {
      openAuthModal(state.activeView);
    }
  });
  document.querySelectorAll('.js-open-auth').forEach((b) => {
    b.addEventListener('click', () => openAuthModal(state.activeView));
  });
  $('authModalForm').addEventListener('submit', submitAuthKey);
  $('authModalClose').addEventListener('click', () => closeModal('authModal'));
  $('toggleAuthVisBtn').addEventListener('click', (e) => {
    const input = $('authKeyInput');
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    e.currentTarget.setAttribute('aria-pressed', String(!showing));
    e.currentTarget.setAttribute('aria-label', showing ? 'Show admin key' : 'Hide admin key');
  });

  $('traceModalClose').addEventListener('click', () => closeModal('traceModal'));
  $('traceCopyJsonBtn').addEventListener('click', (e) => {
    if (state.currentAuditModalRecord) {
      copyToClipboard(JSON.stringify(state.currentAuditModalRecord, null, 2), e.currentTarget);
    }
  });

  // Chat composer
  $('chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    askAgent($('question').value);
  });
  $('stopBtn').addEventListener('click', stopGeneration);
  $('question').addEventListener('input', () => {
    const ta = $('question');
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
    updateCharCounter();
  });
  $('question').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if ($('question').value.trim()) askAgent($('question').value);
    }
  });
  document.querySelectorAll('.example-card, .quick-chip').forEach((el) => {
    el.addEventListener('click', () => askAgent(el.dataset.prompt || el.textContent));
  });

  // Ingestion
  const dz = $('dropZone');
  dz.addEventListener('click', () => $('fileInput').click());
  dz.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      $('fileInput').click();
    }
  });
  $('fileInput').addEventListener('change', (e) => {
    addFilesToQueue(e.target.files);
    e.target.value = '';
  });
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => {
    e.preventDefault();
    dz.classList.add('drag-over');
  }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => {
    e.preventDefault();
    dz.classList.remove('drag-over');
  }));
  dz.addEventListener('drop', (e) => addFilesToQueue(e.dataTransfer.files));

  $('clearQueueBtn').addEventListener('click', () => { state.uploadQueue = []; renderUploadQueue(); });
  $('clearResultsBtn').addEventListener('click', () => {
    $('ingestResultsList').innerHTML = '<div class="empty-state">No ingestion jobs run in this session yet.</div>';
    $('clearResultsBtn').classList.add('hidden');
  });
  $('uploadQueueBtn').addEventListener('click', runUploadQueue);
  $('ingestSampleBtn').addEventListener('click', runSampleIngest);
  $('docsRefreshBtn').addEventListener('click', loadDocuments);
  $('docsSearch').addEventListener('input', renderDocumentsTable);
  $('docsFolderFilter').addEventListener('change', renderDocumentsTable);
  $('docsClearFiltersBtn').addEventListener('click', () => {
    $('docsSearch').value = '';
    $('docsFolderFilter').value = '';
    renderDocumentsTable();
  });

  // Evaluations
  $('evalReportSelect').addEventListener('change', (e) => selectEvalReport(e.target.value));
  $('evalRefreshBtn').addEventListener('click', loadEvaluations);
  $('evalRunBtn').addEventListener('click', runEvalSuite);
  $('evalFilterStatus').addEventListener('change', renderEvalCases);
  $('evalCaseSearch').addEventListener('input', renderEvalCases);
  $('evalExportCsvBtn').addEventListener('click', exportEvalCsv);

  // Admin
  let auditDebounce;
  $('auditSearch').addEventListener('input', () => {
    clearTimeout(auditDebounce);
    auditDebounce = setTimeout(loadAuditLogs, 280);
  });
  $('auditSourceFilter').addEventListener('change', () => {
    syncSourceLegendHighlight();
    loadAuditLogs();
  });
  $('auditGuardrailFilter').addEventListener('change', loadAuditLogs);
  $('auditClearFiltersBtn').addEventListener('click', () => {
    $('auditSearch').value = '';
    $('auditSourceFilter').value = '';
    $('auditGuardrailFilter').value = '';
    syncSourceLegendHighlight();
    loadAuditLogs();
  });
  $('auditExportCsvBtn').addEventListener('click', exportAuditCsv);
  $('adminRefreshBtn').addEventListener('click', loadAdminDashboard);
  $('adminLogoutBtn').addEventListener('click', () => {
    lockAdminState();
    showToast('Admin access locked.', 'info');
  });
  $('auditPageSize').addEventListener('change', (e) => {
    state.auditPageSize = Number(e.target.value) || 25;
    state.auditPage = 1;
    renderAuditTable();
  });
  $('auditPrevBtn').addEventListener('click', () => {
    state.auditPage -= 1;
    renderAuditTable();
  });
  $('auditNextBtn').addEventListener('click', () => {
    state.auditPage += 1;
    renderAuditTable();
  });

  // Universal sortable column headers
  document.querySelectorAll('.sort-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const table = btn.dataset.table;
      const key = btn.dataset.key;
      const current = state.sort[table];
      if (!current) return;
      current.dir = current.key === key && current.dir === 'asc' ? 'desc' : 'asc';
      current.key = key;
      if (table === 'docs') renderDocumentsTable();
      if (table === 'eval') renderEvalCases();
      if (table === 'audit') renderAuditTable();
    });
  });

  // Keyboard shortcuts, Escape & Modal Focus Trap
  document.addEventListener('keydown', (e) => {
    handleModalFocusTrap(e);

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (state.activeView === 'copilot') $('question').focus();
      else if (state.activeView === 'ingestion') $('docsSearch').focus();
      else if (state.activeView === 'evaluations') $('evalCaseSearch').focus();
      else if (state.activeView === 'admin') $('auditSearch').focus();
      return;
    }

    if (e.key === 'Escape') {
      if (!$('authModal').classList.contains('hidden')) closeModal('authModal');
      else if (!$('traceModal').classList.contains('hidden')) closeModal('traceModal');
      else if ($('sidebar').classList.contains('open')) setSidebarOpen(false);
    }
  });

  ['authModal', 'traceModal'].forEach((id) => {
    $(id).addEventListener('click', (e) => {
      if (e.target.id === id) closeModal(id);
    });
  });

  // Collapse telemetry drawer by default on narrow viewports so chat isn't covered
  if (window.matchMedia('(max-width: 1080px)').matches) {
    toggleTracePanel(false);
  }

  // Init
  initTheme();
  const initialHash = window.location.hash.replace('#', '');
  if (VIEW_META[initialHash]) {
    switchView(initialHash, false);
  } else {
    updateAuthUi();
  }
  updateCharCounter();
  loadHealth();
})();