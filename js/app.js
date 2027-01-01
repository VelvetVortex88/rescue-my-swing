// App shell: routing (#analyze, #compare, #vault, #plan, #progress), look toggle, boot.
import { $, $$ } from './ui/dom.js';
import { state, save, connectCloud, onChange, syncStatus, syncState } from './store.js';
import { getCurrent } from './ui/analyze.js';
import { setProvider } from './vision/provider.js';
import { sampleHistory, sampleMisses } from './engine/pipeline.js';
import { renderAnalyze, showCompare, leaveAnalyze } from './ui/analyze.js';
import { leaveCompare } from './ui/compare.js';
import { renderVault } from './ui/vault.js';
import { renderPlan } from './ui/plan.js';
import { renderProgress } from './ui/progress.js';
import { openQuick } from './ui/quick.js';

const VIEWS = { analyze: renderAnalyze, vault: renderVault, plan: renderPlan, progress: renderProgress };
let currentView = null;

function applyLook() {
  const viewerTheme = document.documentElement.dataset.theme;
  const look = state.settings.theme || (viewerTheme === 'light' ? 'studio' : viewerTheme === 'dark' ? 'range' : matchMedia('(prefers-color-scheme: light)').matches ? 'studio' : 'range');
  document.documentElement.dataset.look = look;
  $$('button[data-look]').forEach(b => b.setAttribute('aria-pressed', b.dataset.look === look));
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
  $$('button[data-look]').forEach(b => b.onclick = () => { state.settings.theme = b.dataset.look; save(); applyLook(); if (currentView) route(); });
  $('#quickBtn').onclick = () => openQuick();
  new MutationObserver(() => { if (!state.settings.theme) applyLook(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  onChange(() => { const el = $('#sync'); el.textContent = syncStatus(); el.dataset.state = syncState().failed ? 'failed' : syncState().mode; });
  addEventListener('hashchange', route);
  route();
  // Only after the account copy has loaded do we know whether this is really a first visit.
  connectCloud().then(() => {
    if (!state.swings.length && !state.sampleCleared) { state.swings = sampleHistory(); state.misses = [...state.misses, ...sampleMisses()]; save(); }
    $('#sync').textContent = syncStatus();
    if (!(currentView === 'analyze' && getCurrent())) route();
  });
}
boot();
