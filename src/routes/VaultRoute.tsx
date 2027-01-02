import { useEffect } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { usePgnUploadStore } from '../state/pgnUploadStore';
import { VaultBrilliantTab } from '../components/vault/VaultBrilliantTab';
import { VaultGamesTab } from '../components/vault/VaultGamesTab';
import { VaultPositionsTab } from '../components/vault/VaultPositionsTab';
import { FILTER_PARAM_NAMES, clearFilterParams } from '../components/vault/vaultFilters';
import {
  BlunderIcon,
  BrilliantIcon,
  Bunting,
  ChronicleIcon,
  MasteredIcon,
  PARCHMENT,
  VAULT_FRAME,
  VaultChest,
} from '../components/vault/vaultPixels';
import { useT } from '../i18n/useT';
import type { MessageKey } from '../i18n/i18n';

type VaultTab = 'games' | 'blunders' | 'brilliant' | 'mastered';

const TABS: Array<[VaultTab, MessageKey, (p: { className?: string }) => JSX.Element]> = [
  ['games', 'vault.tab.games', ChronicleIcon],
  ['blunders', 'vault.tab.blunders', BlunderIcon],
  ['brilliant', 'vault.tab.brilliant', BrilliantIcon],
  ['mastered', 'vault.tab.mastered', MasteredIcon],
];

const isTab = (v: string | null): v is VaultTab => TABS.some(([id]) => id === v);

/**
 * The Vault, your castle's records (Baron B5, 2027-01-01): the Chronicle of
 * your games first (each opens its review), then Blunders, Brilliant and
 * Mastered. `/vault` is the Chronicle; `?tab=` picks a section. A link with
 * position filters and no tab (the old default, `/vault?motif=…`) still opens
 * Blunders. The old ?tab=repertoire lands on the Chronicle.
 */
export function VaultRoute() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const openUpload = usePgnUploadStore((s) => s.openModal);
  const raw = params.get('tab');
  const legacyFilters = !raw && FILTER_PARAM_NAMES.some((n) => params.has(n));
  const tab: VaultTab = isTab(raw) ? raw : legacyFilters ? 'blunders' : 'games';
  const setTab = (next: VaultTab) => {
    // Position filters carry between Blunders and Mastered; the other tabs don't use them.
    const p = next === 'blunders' || next === 'mastered' ? new URLSearchParams(params) : clearFilterParams(params);
    if (next === 'games') p.delete('tab');
    else p.set('tab', next);
    setParams(p, { replace: true });
  };

  // Name the tab in the URL, so clearing the last filter stays on Blunders.
  useEffect(() => {
    if (!legacyFilters) return;
    const p = new URLSearchParams(params);
    p.set('tab', 'blunders');
    setParams(p, { replace: true });
  }, [legacyFilters, params, setParams]);

  // `?upload=1`: "Upload a PGN instead" from a failed import on the landing page.
  const uploadParam = params.get('upload') === '1';
  useEffect(() => {
    if (!uploadParam) return;
    openUpload();
    const p = new URLSearchParams(params);
    p.delete('upload');
    setParams(p, { replace: true });
  }, [uploadParam, openUpload, params, setParams]);

  if (raw === 'stats') return <Navigate to="/dashboard#stats" replace />;

  return (
    <div className="max-w-5xl mx-auto flex flex-col gap-4">
      <header className="border-2 border-text-primary bg-surface shadow-card" data-testid="vault-header">
        <Bunting className="border-b-2 border-text-primary" />
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap sm:gap-4">
          <div
            className="flex h-14 w-14 shrink-0 items-center justify-center border-[3px]"
            style={{ borderColor: VAULT_FRAME, backgroundColor: PARCHMENT }}
          >
            <VaultChest className="h-12 w-12" />
          </div>
          <div className="min-w-0 flex-1 basis-48">
            <h1 className="heading-xl">{t('vault.title')}</h1>
            <p className="text-text-primary text-sm mt-1">{t('vault.lede')}</p>
          </div>
          <button className="btn-outline shrink-0" onClick={openUpload}>
            {t('vault.upload')}
          </button>
        </div>
        <div
          role="tablist"
          aria-label={t('vault.sections')}
          className="grid grid-cols-2 border-t-2 border-text-primary sm:grid-cols-4"
        >
          {TABS.map(([id, label, Icon], i) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`vault-tab-${id}`}
              aria-selected={tab === id}
              aria-controls="vault-panel"
              data-testid={`vault-tab-${id}`}
              onClick={() => setTab(id)}
              className={clsx(
                'inline-flex h-12 min-w-0 items-center justify-center gap-2 whitespace-nowrap px-2 font-mono text-[13px] font-bold uppercase transition-colors',
                // A 2×2 grid on phones, one row from sm up: every cell but the row's first gets a left rule.
                i % 2 === 1 && 'border-l-2 border-text-primary',
                i === 2 && 'sm:border-l-2 sm:border-text-primary',
                i >= 2 && 'border-t-2 border-text-primary sm:border-t-0',
                tab === id ? 'bg-text-primary text-bg' : 'bg-surface text-text-primary hover:bg-accent/10',
              )}
            >
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center border-2 border-text-primary"
                style={{ backgroundColor: PARCHMENT }}
              >
                <Icon className="h-6 w-6" />
              </span>
              <span className="truncate">{t(label)}</span>
            </button>
          ))}
        </div>
      </header>

      <div role="tabpanel" id="vault-panel" aria-labelledby={`vault-tab-${tab}`}>
        {tab === 'games' ? (
          <VaultGamesTab />
        ) : tab === 'brilliant' ? (
          <VaultBrilliantTab />
        ) : (
          <VaultPositionsTab key={tab} mode={tab} />
        )}
      </div>
    </div>
  );
}
