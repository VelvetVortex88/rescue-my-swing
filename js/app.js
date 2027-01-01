// App shell: routing (#analyze, #compare, #vault, #plan, #progress), look toggle, boot.
import { $, $$ } from './ui/dom.js';
import { state, save, connectCloud, onChange, syncStatus, syncState } from './store.js';
import { getCurrent } from './ui/analyze.js';
import { setProvider } from './vision/provider.js';
import { renderAnalyze, showCompare, leaveAnalyze } from './ui/analyze.js';
import { leaveCompare } from './ui/compare.js';
import { renderVault } from './ui/vault.js';
import { renderPlan } from './ui/plan.js';
import { renderProgress } from './ui/progress.js';
import { openQuick } from './ui/quick.js';

const VIEWS = { analyze: renderAnalyze, vault: renderVault, plan: renderPlan, progress: renderProgress };
let currentView = null;

const SUN = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
function applyLook() {
  const viewerTheme = document.documentElement.dataset.theme;
  const look = state.settings.theme || (viewerTheme === 'light' ? 'studio' : viewerTheme === 'dark' ? 'range' : matchMedia('(prefers-color-scheme: light)').matches ? 'studio' : 'range');
  document.documentElement.dataset.look = look;
  const lb = $('#lookBtn'), next = look === 'range' ? 'light' : 'dark';
  if (lb) { lb.innerHTML = look === 'range' ? SUN : MOON; lb.setAttribute('aria-label', `Switch to ${next} colours`); lb.title = `Switch to ${next} colours`; }
}

function route() {
  let name = location.hash.slice(1) || 'analyze';
  if (!VIEWS[name] && name !== 'compare') name = 'analyze';
  const viewKey = name === 'compare' ? 'analyze' : name;
  if (currentView === 'analyze' || currentView === 'compare') { leaveAnalyze(); leaveCompare(); }
  $$('.view').forEach(v => v.hidden = v.id !== 'view-' + viewKey);
  $$('.nav a').forEach(a => { if (a.dataset.view === viewKey) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  currentView = name;
  if (name === 'compare') showCompare(); else VIEWS[name]();
  window.scrollTo(0, 0);
}

function boot() {
  state.settings.provider = setProvider(state.settings.provider || 'mock');
  applyLook();
  $('#lookBtn').onclick = () => { state.settings.theme = document.documentElement.dataset.look === 'range' ? 'studio' : 'range'; save(); applyLook(); if (currentView) route(); };
  $('#quickBtn').onclick = () => openQuick();
  new MutationObserver(() => { if (!state.settings.theme) applyLook(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  onChange(() => { const el = $('#sync'); el.textContent = syncStatus(); el.dataset.state = syncState().failed ? 'failed' : syncState().mode; });
  addEventListener('hashchange', route);
  route();
  // Only after the account copy has loaded do we know whether this is really a first visit.
  connectCloud().then(() => {
    $('#sync').textContent = syncStatus();
    if (!(currentView === 'analyze' && getCurrent())) route();
  });
}
boot();
