import { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Globe,
  Loader2,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  POPULAR_COUNTRY_CODES,
  RADIO_COUNTRIES,
  RADIO_GENRES,
  countryCodeToFlag,
  radioStationToDraft,
  searchRadioStations,
  type RadioStation,
} from '../services/radioService';
import type { ResolvedMediaDraft } from '../types';

interface RadioStationsBrowserProps {
  canControl: boolean;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  onAddTrack: (track: ResolvedMediaDraft, playImmediately: boolean) => void;
}

export function RadioStationsBrowser({
  canControl,
  searchInputRef,
  onAddTrack,
}: RadioStationsBrowserProps) {
  const [countryCode, setCountryCode] = useState('');
  const [genre, setGenre] = useState('');
  const [queryInput, setQueryInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [filtersExpanded, setFiltersExpanded] = useState(false);

  const [stations, setStations] = useState<RadioStation[]>([]);
  const [loading, setLoading] = useState(true);
  const [fromFallback, setFromFallback] = useState(false);
  const [failedIcons, setFailedIcons] = useState<Record<string, boolean>>({});

  const loadStations = useCallback(
    async (opts: { countryCode: string; genre: string; query: string }) => {
      setLoading(true);
      try {
        const res = await searchRadioStations(opts);
        setStations(res.stations);
        setFromFallback(res.fromFallback);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadStations({ countryCode, genre, query: appliedQuery });
  }, [countryCode, genre, appliedQuery, loadStations]);

  const handleSubmitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedQuery(queryInput.trim());
  };

  const handleResetFilters = () => {
    setCountryCode('');
    setGenre('');
    setQueryInput('');
    setAppliedQuery('');
  };

  const activeFilterCount = (countryCode ? 1 : 0) + (genre ? 1 : 0);
  const hasActiveFilters = Boolean(countryCode || genre || appliedQuery);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5">
      {/* Compact Search + Country + Genre + Quick-Filters Toggle */}
      <form onSubmit={handleSubmitSearch} className="flex flex-wrap items-center gap-2 shrink-0">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[var(--sr-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Search live radio stations..."
            aria-label="Search live radio stations"
            className="w-full pl-9 pr-14 py-2 text-sm text-[var(--sr-text-primary)] placeholder-[var(--sr-text-subtle)] bg-[var(--sr-bg-inset)] border border-[var(--sr-border-strong)] rounded-lg focus:outline-none focus:border-[var(--sr-accent)]"
          />
          {queryInput ? (
            <button
              type="button"
              onClick={() => {
                setQueryInput('');
                setAppliedQuery('');
              }}
              aria-label="Clear radio search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-[var(--sr-text-subtle)] bg-[var(--sr-bg-panel)] border border-[var(--sr-border)] rounded absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
              /
            </kbd>
          )}
        </div>

        <select
          value={countryCode}
          onChange={(e) => setCountryCode(e.target.value)}
          aria-label="Filter radio stations by country"
          className="px-2.5 py-2 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-inset)] border border-[var(--sr-border-strong)] rounded-lg focus:outline-none focus:border-[var(--sr-accent)] shrink-0 sm:w-44"
        >
          <option value="">🌐 All Countries</option>
          {RADIO_COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.flag} {c.name}
            </option>
          ))}
        </select>

        <select
          value={genre}
          onChange={(e) => setGenre(e.target.value)}
          aria-label="Filter radio stations by genre"
          className="px-2.5 py-2 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-inset)] border border-[var(--sr-border-strong)] rounded-lg focus:outline-none focus:border-[var(--sr-accent)] shrink-0 sm:w-36"
        >
          {RADIO_GENRES.map((g) => (
            <option key={g.id || 'all'} value={g.id}>
              {g.id ? g.label : 'All Genres'}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setFiltersExpanded((prev) => !prev)}
            aria-expanded={filtersExpanded}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              filtersExpanded || activeFilterCount > 0
                ? 'text-[var(--sr-text-primary)] bg-[var(--sr-bg-active)] border-[var(--sr-accent)]/50'
                : 'text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-inset)] hover:bg-[var(--sr-bg-control)] border-[var(--sr-border-strong)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Quick Filters</span>
            {activeFilterCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 text-[10px] font-semibold rounded bg-[var(--sr-accent)] text-[var(--sr-accent-fg)] tabular-nums">
                {activeFilterCount}
              </span>
            )}
            {filtersExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 text-[var(--sr-text-muted)]" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--sr-text-muted)]" />
            )}
          </button>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>Find</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadStations({ countryCode, genre, query: appliedQuery })}
            title="Refresh station list"
            aria-label="Refresh station list"
            className="w-9 h-9 inline-flex items-center justify-center text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-inset)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-border-strong)] rounded-lg transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </form>

      {/* Collapsible Quick Country Flag + Genre Chips */}
      {filtersExpanded && (
        <div className="p-2.5 rounded-lg bg-[var(--sr-bg-inset)] border border-[var(--sr-border)] space-y-2 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setCountryCode('')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                countryCode === ''
                  ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)] border-[var(--sr-accent)]/60'
                  : 'bg-[var(--sr-bg-panel)] text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] border-[var(--sr-border)]'
              }`}
            >
              <Globe className="w-3 h-3" />
              <span>Global</span>
            </button>

            {POPULAR_COUNTRY_CODES.map((code) => {
              const info = RADIO_COUNTRIES.find((c) => c.code === code);
              if (!info) return null;
              const active = countryCode === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setCountryCode(active ? '' : code)}
                  title={info.name}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)] border-[var(--sr-accent)]/60'
                      : 'bg-[var(--sr-bg-panel)] text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] border-[var(--sr-border)]'
                  }`}
                >
                  <span aria-hidden="true">{info.flag}</span>
                  <span>{code}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {RADIO_GENRES.map((g) => {
              const active = genre === g.id;
              return (
                <button
                  key={g.id || 'all'}
                  type="button"
                  onClick={() => setGenre(active && g.id !== '' ? '' : g.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[var(--sr-accent)] text-[var(--sr-accent-fg)] font-semibold'
                      : 'bg-[var(--sr-bg-panel)] text-[var(--sr-text-muted)] hover:text-[var(--sr-text-primary)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-border)]'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Results Header & Full-Height Station List */}
      {loading ? (
        <div className="flex-1 min-h-[180px] flex items-center justify-center gap-2 text-xs text-[var(--sr-text-muted)] border border-[var(--sr-border)] rounded-lg bg-[var(--sr-bg-inset)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--sr-accent)]" />
          <span>Tuning global HTTPS radio directory...</span>
        </div>
      ) : stations.length === 0 ? (
        <div className="flex-1 min-h-[180px] flex flex-col items-center justify-center gap-2.5 px-4 text-center border border-[var(--sr-border)] rounded-lg bg-[var(--sr-bg-inset)]">
          <p className="text-xs text-[var(--sr-text-secondary)]">
            No live HTTPS radio stations matched those filters.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border)] rounded-md transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Filters</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--sr-text-muted)] px-0.5 shrink-0">
            <span className="tabular-nums">
              {stations.length} {stations.length === 1 ? 'station' : 'stations'} ready
              {fromFallback ? ' · Curated HTTPS stations' : ' · Live global directory'}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-[var(--sr-accent-text)] hover:underline transition-colors"
              >
                Clear filters
              </button>
            )}
          </div>

          <div className="flex-1 min-h-[200px] overflow-y-auto divide-y divide-[var(--sr-border-subtle)] border border-[var(--sr-border)] rounded-lg bg-[var(--sr-bg-inset)]">
            {stations.map((station) => {
              const flag = station.countryCode ? countryCodeToFlag(station.countryCode) : '🌐';
              const showFavicon = Boolean(station.faviconUrl) && !failedIcons[station.id];
              const topTags = station.tags.slice(0, 2).join(', ');
              const draft = radioStationToDraft(station);

              return (
                <div
                  key={station.id}
                  className="flex items-center gap-3 px-3 py-2 hover:bg-[var(--sr-bg-subtle-hover)] transition-colors"
                >
                  <div className="w-9 h-9 rounded bg-[var(--sr-bg-control)] border border-[var(--sr-border-subtle)] flex items-center justify-center overflow-hidden shrink-0">
                    {showFavicon && station.faviconUrl ? (
                      <img
                        src={station.faviconUrl}
                        alt={station.name}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedIcons((prev) => ({ ...prev, [station.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Radio className="w-4 h-4 text-[var(--sr-accent)]" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[var(--sr-text-primary)] truncate">
                      {station.name}
                    </p>
                    <p className="text-xs text-[var(--sr-text-muted)] truncate tabular-nums">
                      <span aria-hidden="true">{flag}</span> {station.countryName}
                      {topTags ? ` · ${topTags}` : ''}
                    </p>
                  </div>

                  {(station.bitrate > 0 || station.codec) && (
                    <span className="hidden sm:inline-block text-[11px] font-mono tabular-nums text-[var(--sr-text-muted)] shrink-0">
                      {station.bitrate > 0 ? `${station.bitrate}k` : ''}
                      {station.bitrate > 0 && station.codec ? ' ' : ''}
                      {station.codec}
                    </span>
                  )}

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAddTrack(draft, false)}
                      className="px-2.5 py-1.5 text-xs font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text-primary)] bg-[var(--sr-bg-control)] hover:bg-[var(--sr-bg-control-hover)] border border-[var(--sr-border-subtle)] rounded-md transition-colors whitespace-nowrap"
                    >
                      Queue
                    </button>
                    {canControl && (
                      <button
                        type="button"
                        onClick={() => onAddTrack(draft, true)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-[var(--sr-accent-fg)] bg-[var(--sr-accent)] hover:bg-[var(--sr-accent-hover)] rounded-md transition-colors whitespace-nowrap"
                      >
                        Play
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
