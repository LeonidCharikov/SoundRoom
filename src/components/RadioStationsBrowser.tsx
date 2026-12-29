import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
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
  radioStationToDraft,
  searchRadioStations,
  type RadioStation,
} from '../services/radioService';
import type { ResolvedMediaDraft } from '../types';
import { CountryFlag } from './CountryFlag';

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

  const [countryMenuOpen, setCountryMenuOpen] = useState(false);
  const [countryFilter, setCountryFilter] = useState('');
  const countryDropdownRef = useRef<HTMLDivElement | null>(null);
  const countryFilterInputRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    if (!countryMenuOpen) return;
    countryFilterInputRef.current?.focus();

    const handlePointerDown = (e: MouseEvent) => {
      if (
        countryDropdownRef.current &&
        !countryDropdownRef.current.contains(e.target as Node)
      ) {
        setCountryMenuOpen(false);
        setCountryFilter('');
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCountryMenuOpen(false);
        setCountryFilter('');
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [countryMenuOpen]);

  const selectedCountry = useMemo(
    () => RADIO_COUNTRIES.find((c) => c.code === countryCode) ?? null,
    [countryCode],
  );

  const filteredCountries = useMemo(() => {
    const q = countryFilter.trim().toLowerCase();
    if (!q) return RADIO_COUNTRIES;
    return RADIO_COUNTRIES.filter(
      (c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q),
    );
  }, [countryFilter]);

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
      {/* Compact Search + Custom Flag Country Dropdown + Genre + Quick-Filters Toggle */}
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

        {/* Custom Country Selector with inline SVG flags (works on Windows Desktop too) */}
        <div ref={countryDropdownRef} className="relative shrink-0 sm:w-48">
          <button
            type="button"
            onClick={() => setCountryMenuOpen((prev) => !prev)}
            aria-haspopup="listbox"
            aria-expanded={countryMenuOpen}
            aria-label="Filter radio stations by country"
            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-xs font-medium text-[var(--sr-text-primary)] bg-[var(--sr-bg-inset)] hover:bg-[var(--sr-bg-control)] border border-[var(--sr-border-strong)] rounded-lg focus:outline-none focus:border-[var(--sr-accent)] transition-colors"
          >
            <span className="flex items-center gap-2 min-w-0">
              {selectedCountry ? (
                <CountryFlag code={selectedCountry.code} />
              ) : (
                <Globe className="w-3.5 h-3.5 text-[var(--sr-text-muted)] shrink-0" />
              )}
              <span className="truncate">
                {selectedCountry ? selectedCountry.name : 'All Countries'}
              </span>
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[var(--sr-text-muted)] shrink-0 transition-transform ${
                countryMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {countryMenuOpen && (
            <div
              role="listbox"
              aria-label="Select country"
              className="absolute left-0 right-0 sm:w-60 mt-1.5 z-40 rounded-lg bg-[var(--sr-bg-panel)] border border-[var(--sr-border-strong)] shadow-2xl overflow-hidden"
            >
              <div className="p-2 border-b border-[var(--sr-border)] bg-[var(--sr-bg-panel-header)]">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--sr-text-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={countryFilterInputRef}
                    type="text"
                    value={countryFilter}
                    onChange={(e) => setCountryFilter(e.target.value)}
                    placeholder="Filter country..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs text-[var(--sr-text-primary)] placeholder-[var(--sr-text-subtle)] bg-[var(--sr-bg-inset)] border border-[var(--sr-border)] rounded-md focus:outline-none focus:border-[var(--sr-accent)]"
                  />
                </div>
              </div>

              <div className="max-h-60 overflow-y-auto p-1">
                {!countryFilter.trim() && (
                  <button
                    type="button"
                    role="option"
                    aria-selected={countryCode === ''}
                    onClick={() => {
                      setCountryCode('');
                      setCountryMenuOpen(false);
                      setCountryFilter('');
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs rounded-md transition-colors ${
                      countryCode === ''
                        ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)] font-medium'
                        : 'text-[var(--sr-text-secondary)] hover:bg-[var(--sr-bg-subtle-hover)] hover:text-[var(--sr-text-primary)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Globe className="w-3.5 h-3.5 text-[var(--sr-text-muted)] shrink-0" />
                      <span className="truncate">All Countries</span>
                    </span>
                    {countryCode === '' && (
                      <Check className="w-3.5 h-3.5 text-[var(--sr-accent)] shrink-0" />
                    )}
                  </button>
                )}

                {filteredCountries.map((c) => {
                  const selected = countryCode === c.code;
                  return (
                    <button
                      key={c.code}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        setCountryCode(c.code);
                        setCountryMenuOpen(false);
                        setCountryFilter('');
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs rounded-md transition-colors ${
                        selected
                          ? 'bg-[var(--sr-bg-active)] text-[var(--sr-text-primary)] font-medium'
                          : 'text-[var(--sr-text-secondary)] hover:bg-[var(--sr-bg-subtle-hover)] hover:text-[var(--sr-text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <CountryFlag code={c.code} />
                        <span className="truncate">{c.name}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-[10px] text-[var(--sr-text-subtle)]">
                          {c.code}
                        </span>
                        {selected && <Check className="w-3.5 h-3.5 text-[var(--sr-accent)]" />}
                      </span>
                    </button>
                  );
                })}

                {filteredCountries.length === 0 && (
                  <p className="px-2.5 py-3 text-center text-xs text-[var(--sr-text-muted)]">
                    No matching countries
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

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
                  <CountryFlag code={code} />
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
                        loading="lazy"
                        decoding="async"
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
                    <p className="flex items-center gap-1.5 text-xs text-[var(--sr-text-muted)] truncate tabular-nums">
                      <CountryFlag code={station.countryCode} className="w-3.5 h-2.5 rounded-[2px] shrink-0" />
                      <span className="truncate">
                        {station.countryName}
                        {topTags ? ` · ${topTags}` : ''}
                      </span>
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
