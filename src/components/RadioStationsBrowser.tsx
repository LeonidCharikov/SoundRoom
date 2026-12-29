import { useCallback, useEffect, useState } from 'react';
import { Globe, Loader2, Radio, RefreshCw, RotateCcw, Search } from 'lucide-react';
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
  onAddTrack: (track: ResolvedMediaDraft, playImmediately: boolean) => void;
}

export function RadioStationsBrowser({ canControl, onAddTrack }: RadioStationsBrowserProps) {
  const [countryCode, setCountryCode] = useState('');
  const [genre, setGenre] = useState('');
  const [queryInput, setQueryInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');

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

  const hasActiveFilters = Boolean(countryCode || genre || appliedQuery);

  return (
    <div className="space-y-3.5">
      {/* Search + Country Select Row */}
      <form onSubmit={handleSubmitSearch} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Search live radio stations..."
            aria-label="Search live radio stations"
            className="w-full pl-8 pr-3 py-2 text-sm text-white placeholder-[#6B7280] bg-[#0B0C0F] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#F97316]"
          />
        </div>

        <select
          value={countryCode}
          onChange={(e) => setCountryCode(e.target.value)}
          aria-label="Filter radio stations by country"
          className="px-3 py-2 text-xs font-medium text-white bg-[#0B0C0F] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#F97316] shrink-0 sm:w-48"
        >
          <option value="">🌐 All Countries</option>
          {RADIO_COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.flag} {c.name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            <span>Find</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadStations({ countryCode, genre, query: appliedQuery })}
            title="Refresh station list"
            aria-label="Refresh station list"
            className="w-9 h-9 inline-flex items-center justify-center text-[#9CA3AF] hover:text-white bg-[#0B0C0F] hover:bg-[#1B1F28] border border-white/[0.1] rounded-lg transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </form>

      {/* Quick Country Flag Filter Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => setCountryCode('')}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
            countryCode === ''
              ? 'bg-[#1F232C] text-white border-[#F97316]/50'
              : 'bg-[#0B0C0F] text-[#9CA3AF] hover:text-white border-white/[0.08]'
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
                  ? 'bg-[#1F232C] text-white border-[#F97316]/50'
                  : 'bg-[#0B0C0F] text-[#9CA3AF] hover:text-white border-white/[0.08]'
              }`}
            >
              <span aria-hidden="true">{info.flag}</span>
              <span>{code}</span>
            </button>
          );
        })}
      </div>

      {/* Genre Filter Strip */}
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
                  ? 'bg-[#F97316] text-[#0B0C0F] font-semibold'
                  : 'bg-[#0B0C0F] text-[#9CA3AF] hover:text-white hover:bg-[#191C24] border border-white/[0.07]'
              }`}
            >
              {g.label}
            </button>
          );
        })}
      </div>

      {/* Station Results List */}
      {loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#9CA3AF] border border-white/[0.07] rounded-lg bg-[#0B0C0F]">
          <Loader2 className="w-4 h-4 animate-spin text-[#F97316]" />
          <span>Tuning global HTTPS radio directory...</span>
        </div>
      ) : stations.length === 0 ? (
        <div className="py-8 px-4 text-center space-y-2.5 border border-white/[0.07] rounded-lg bg-[#0B0C0F]">
          <p className="text-xs text-[#D1D5DB]">
            No live HTTPS radio stations matched those filters.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1F232C] hover:bg-[#2A2F3B] rounded-md transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Filters</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] px-0.5">
            <span className="tabular-nums">
              {stations.length} {stations.length === 1 ? 'station' : 'stations'} ready
              {fromFallback ? ' · Curated HTTPS stations' : ' · Live global directory'}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-[#FB923C] hover:text-white transition-colors"
              >
                Clear filters
              </button>
            )}
          </div>

          <div className="divide-y divide-white/[0.06] border border-white/[0.07] rounded-lg bg-[#0B0C0F] max-h-64 overflow-y-auto">
            {stations.map((station) => {
              const flag = station.countryCode ? countryCodeToFlag(station.countryCode) : '🌐';
              const showFavicon = Boolean(station.faviconUrl) && !failedIcons[station.id];
              const topTags = station.tags.slice(0, 2).join(', ');
              const draft = radioStationToDraft(station);

              return (
                <div
                  key={station.id}
                  className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-white/[0.03] transition-colors"
                >
                  <div className="w-10 h-10 rounded bg-[#1A1D24] border border-white/[0.06] flex items-center justify-center overflow-hidden shrink-0">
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
                      <Radio className="w-4 h-4 text-[#F97316]" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white truncate">{station.name}</p>
                    <p className="text-xs text-[#9CA3AF] truncate tabular-nums">
                      <span aria-hidden="true">{flag}</span> {station.countryName}
                      {topTags ? ` · ${topTags}` : ''}
                      {station.bitrate > 0 ? ` · ${station.bitrate} kbps` : ''}
                      {station.codec ? ` · ${station.codec}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAddTrack(draft, false)}
                      className="px-2.5 py-1.5 text-xs font-medium text-[#D1D5DB] hover:text-white bg-[#1A1D24] hover:bg-[#232730] rounded-md transition-colors whitespace-nowrap"
                    >
                      Queue
                    </button>
                    {canControl && (
                      <button
                        type="button"
                        onClick={() => onAddTrack(draft, true)}
                        className="px-2.5 py-1.5 text-xs font-medium text-[#0B0C0F] bg-[#F97316] hover:bg-[#FB923C] rounded-md transition-colors whitespace-nowrap"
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
