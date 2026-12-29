import { Globe } from 'lucide-react';

interface CountryFlagProps {
  code?: string | null;
  className?: string;
}

/**
 * Renders crisp inline SVG country flags across Windows, macOS, Linux, and Web.
 * (Windows Segoe UI Emoji renders regional-indicator emoji flags as plain two-letter text,
 * so inline SVGs ensure every country shows a real colored flag on Desktop too.)
 */
export function CountryFlag({ code, className = 'w-4 h-3 rounded-[2px] shrink-0' }: CountryFlagProps) {
  const cc = (code || '').trim().toUpperCase();

  if (!/^[A-Z]{2}$/.test(cc)) {
    return <Globe className="w-3.5 h-3.5 text-[var(--sr-text-muted)] shrink-0" aria-hidden="true" />;
  }

  const renderGraphic = () => {
    switch (cc) {
      case 'RU':
        return (
          <>
            <rect width="24" height="6" y="0" fill="#FFFFFF" />
            <rect width="24" height="6" y="6" fill="#0039A6" />
            <rect width="24" height="6" y="12" fill="#D52B1E" />
          </>
        );
      case 'US':
        return (
          <>
            <rect width="24" height="18" fill="#B22234" />
            <rect width="24" height="2.2" y="2.2" fill="#FFFFFF" />
            <rect width="24" height="2.2" y="6.6" fill="#FFFFFF" />
            <rect width="24" height="2.2" y="11" fill="#FFFFFF" />
            <rect width="24" height="2.2" y="15.4" fill="#FFFFFF" />
            <rect width="10.5" height="9.5" fill="#3C3B6E" />
            <circle cx="2.6" cy="2.6" r="0.7" fill="#FFFFFF" />
            <circle cx="5.2" cy="2.6" r="0.7" fill="#FFFFFF" />
            <circle cx="7.8" cy="2.6" r="0.7" fill="#FFFFFF" />
            <circle cx="3.9" cy="4.8" r="0.7" fill="#FFFFFF" />
            <circle cx="6.5" cy="4.8" r="0.7" fill="#FFFFFF" />
            <circle cx="2.6" cy="7" r="0.7" fill="#FFFFFF" />
            <circle cx="5.2" cy="7" r="0.7" fill="#FFFFFF" />
            <circle cx="7.8" cy="7" r="0.7" fill="#FFFFFF" />
          </>
        );
      case 'GB':
        return (
          <>
            <rect width="24" height="18" fill="#012169" />
            <path d="M0,0 L24,18 M24,0 L0,18" stroke="#FFFFFF" strokeWidth="3.2" />
            <path d="M0,0 L24,18 M24,0 L0,18" stroke="#C8102E" strokeWidth="1.6" />
            <path d="M12,0 V18 M0,9 H24" stroke="#FFFFFF" strokeWidth="5" />
            <path d="M12,0 V18 M0,9 H24" stroke="#C8102E" strokeWidth="3" />
          </>
        );
      case 'DE':
        return (
          <>
            <rect width="24" height="6" y="0" fill="#111111" />
            <rect width="24" height="6" y="6" fill="#DD0000" />
            <rect width="24" height="6" y="12" fill="#FFCE00" />
          </>
        );
      case 'FR':
        return (
          <>
            <rect width="8" height="18" x="0" fill="#0055A4" />
            <rect width="8" height="18" x="8" fill="#FFFFFF" />
            <rect width="8" height="18" x="16" fill="#EF4135" />
          </>
        );
      case 'JP':
        return (
          <>
            <rect width="24" height="18" fill="#FFFFFF" />
            <circle cx="12" cy="9" r="5" fill="#BC002D" />
          </>
        );
      case 'CA':
        return (
          <>
            <rect width="6" height="18" x="0" fill="#D80621" />
            <rect width="12" height="18" x="6" fill="#FFFFFF" />
            <rect width="6" height="18" x="18" fill="#D80621" />
            <path
              d="M12,4.2 L13.1,7 L15.5,6.5 L14.4,9.2 L15.8,10.2 L13.5,11 L13.8,12.5 L12.4,12.2 L12.4,14.2 L11.6,14.2 L11.6,12.2 L10.2,12.5 L10.5,11 L8.2,10.2 L9.6,9.2 L8.5,6.5 L10.9,7 Z"
              fill="#D80621"
            />
          </>
        );
      case 'NL':
        return (
          <>
            <rect width="24" height="6" y="0" fill="#AE1C28" />
            <rect width="24" height="6" y="6" fill="#FFFFFF" />
            <rect width="24" height="6" y="12" fill="#21468B" />
          </>
        );
      case 'ES':
        return (
          <>
            <rect width="24" height="4.5" y="0" fill="#AA151B" />
            <rect width="24" height="9" y="4.5" fill="#F1BF00" />
            <rect width="24" height="4.5" y="13.5" fill="#AA151B" />
            <rect width="2.6" height="3.6" x="5.5" y="7.2" rx="0.6" fill="#AA151B" />
          </>
        );
      case 'IT':
        return (
          <>
            <rect width="8" height="18" x="0" fill="#009246" />
            <rect width="8" height="18" x="8" fill="#FFFFFF" />
            <rect width="8" height="18" x="16" fill="#CE2B37" />
          </>
        );
      case 'BR':
        return (
          <>
            <rect width="24" height="18" fill="#009C3B" />
            <polygon points="12,2.5 21.5,9 12,15.5 2.5,9" fill="#FFDF00" />
            <circle cx="12" cy="9" r="3.4" fill="#002776" />
            <path d="M9.1,8.5 Q12,7.3 15.1,9.7" stroke="#FFFFFF" strokeWidth="0.8" fill="none" />
          </>
        );
      case 'PL':
        return (
          <>
            <rect width="24" height="9" y="0" fill="#FFFFFF" />
            <rect width="24" height="9" y="9" fill="#DC143C" />
          </>
        );
      case 'UA':
        return (
          <>
            <rect width="24" height="9" y="0" fill="#005BBB" />
            <rect width="24" height="9" y="9" fill="#FFD500" />
          </>
        );
      case 'CZ':
        return (
          <>
            <rect width="24" height="9" y="0" fill="#FFFFFF" />
            <rect width="24" height="9" y="9" fill="#D7141A" />
            <polygon points="0,0 11,9 0,18" fill="#11457E" />
          </>
        );
      case 'KZ':
        return (
          <>
            <rect width="24" height="18" fill="#00AFCA" />
            <circle cx="12" cy="8.5" r="3.2" fill="#FEC50C" />
            <rect width="2" height="14" x="2" y="2" fill="#FEC50C" opacity="0.85" />
          </>
        );
      case 'BY':
        return (
          <>
            <rect width="24" height="12" y="0" fill="#D22730" />
            <rect width="24" height="6" y="12" fill="#009739" />
            <rect width="3.5" height="18" x="0" fill="#FFFFFF" />
            <rect width="1.8" height="18" x="0.8" fill="#D22730" opacity="0.65" />
          </>
        );
      case 'CH':
        return (
          <>
            <rect width="24" height="18" fill="#D52B1E" />
            <rect width="4" height="11" x="10" y="3.5" fill="#FFFFFF" />
            <rect width="11" height="4" x="6.5" y="7" fill="#FFFFFF" />
          </>
        );
      case 'AU':
        return (
          <>
            <rect width="24" height="18" fill="#012169" />
            <path d="M0,0 L11,8.5 M11,0 L0,8.5" stroke="#FFFFFF" strokeWidth="1.4" />
            <path d="M5.5,0 V8.5 M0,4.25 H11" stroke="#FFFFFF" strokeWidth="2.4" />
            <path d="M5.5,0 V8.5 M0,4.25 H11" stroke="#C8102E" strokeWidth="1.2" />
            <circle cx="5.5" cy="13.5" r="1.4" fill="#FFFFFF" />
            <circle cx="18" cy="5" r="1" fill="#FFFFFF" />
            <circle cx="20.5" cy="8.5" r="1" fill="#FFFFFF" />
            <circle cx="17.5" cy="12" r="1" fill="#FFFFFF" />
            <circle cx="14.5" cy="9" r="0.8" fill="#FFFFFF" />
          </>
        );
      case 'SE':
        return (
          <>
            <rect width="24" height="18" fill="#006AA7" />
            <rect width="3.6" height="18" x="7" fill="#FECC00" />
            <rect width="24" height="3.6" y="7.2" fill="#FECC00" />
          </>
        );
      case 'NO':
        return (
          <>
            <rect width="24" height="18" fill="#BA0C2F" />
            <rect width="4.6" height="18" x="6.5" fill="#FFFFFF" />
            <rect width="24" height="4.6" y="6.7" fill="#FFFFFF" />
            <rect width="2.4" height="18" x="7.6" fill="#00205B" />
            <rect width="24" height="2.4" y="7.8" fill="#00205B" />
          </>
        );
      case 'FI':
        return (
          <>
            <rect width="24" height="18" fill="#FFFFFF" />
            <rect width="4" height="18" x="7" fill="#003580" />
            <rect width="24" height="4" y="7" fill="#003580" />
          </>
        );
      case 'AT':
        return (
          <>
            <rect width="24" height="6" y="0" fill="#ED2939" />
            <rect width="24" height="6" y="6" fill="#FFFFFF" />
            <rect width="24" height="6" y="12" fill="#ED2939" />
          </>
        );
      case 'BE':
        return (
          <>
            <rect width="8" height="18" x="0" fill="#111111" />
            <rect width="8" height="18" x="8" fill="#FDDA24" />
            <rect width="8" height="18" x="16" fill="#EF3340" />
          </>
        );
      case 'PT':
        return (
          <>
            <rect width="9.5" height="18" x="0" fill="#006600" />
            <rect width="14.5" height="18" x="9.5" fill="#FF0000" />
            <circle cx="9.5" cy="9" r="3.2" fill="#FFCC00" />
          </>
        );
      case 'IE':
        return (
          <>
            <rect width="8" height="18" x="0" fill="#169B62" />
            <rect width="8" height="18" x="8" fill="#FFFFFF" />
            <rect width="8" height="18" x="16" fill="#FF883E" />
          </>
        );
      case 'GR':
        return (
          <>
            <rect width="24" height="18" fill="#0D5EAF" />
            <rect width="24" height="2" y="2" fill="#FFFFFF" />
            <rect width="24" height="2" y="6" fill="#FFFFFF" />
            <rect width="24" height="2" y="10" fill="#FFFFFF" />
            <rect width="24" height="2" y="14" fill="#FFFFFF" />
            <rect width="10" height="10" fill="#0D5EAF" />
            <rect width="2" height="10" x="4" fill="#FFFFFF" />
            <rect width="10" height="2" y="4" fill="#FFFFFF" />
          </>
        );
      case 'RO':
        return (
          <>
            <rect width="8" height="18" x="0" fill="#002B7F" />
            <rect width="8" height="18" x="8" fill="#FCD116" />
            <rect width="8" height="18" x="16" fill="#CE1126" />
          </>
        );
      case 'KR':
        return (
          <>
            <rect width="24" height="18" fill="#FFFFFF" />
            <circle cx="12" cy="9" r="4.2" fill="#C60C30" />
            <path d="M7.8,9 A4.2,4.2 0 0,0 16.2,9 A2.1,2.1 0 0,1 12,9 A2.1,2.1 0 0,0 7.8,9 Z" fill="#003478" />
          </>
        );
      case 'MX':
        return (
          <>
            <rect width="8" height="18" x="0" fill="#006847" />
            <rect width="8" height="18" x="8" fill="#FFFFFF" />
            <rect width="8" height="18" x="16" fill="#CE1126" />
            <circle cx="12" cy="9" r="2" fill="#8B5A2B" />
          </>
        );
      case 'AR':
        return (
          <>
            <rect width="24" height="6" y="0" fill="#74ACDF" />
            <rect width="24" height="6" y="6" fill="#FFFFFF" />
            <rect width="24" height="6" y="12" fill="#74ACDF" />
            <circle cx="12" cy="9" r="2" fill="#F6B40E" />
          </>
        );
      case 'TR':
        return (
          <>
            <rect width="24" height="18" fill="#E30A17" />
            <circle cx="10.2" cy="9" r="4.2" fill="#FFFFFF" />
            <circle cx="11.4" cy="9" r="3.3" fill="#E30A17" />
            <circle cx="15.2" cy="9" r="1.4" fill="#FFFFFF" />
          </>
        );
      case 'IN':
        return (
          <>
            <rect width="24" height="6" y="0" fill="#FF9933" />
            <rect width="24" height="6" y="6" fill="#FFFFFF" />
            <rect width="24" height="6" y="12" fill="#138808" />
            <circle cx="12" cy="9" r="2.1" stroke="#000080" strokeWidth="0.9" fill="none" />
          </>
        );
      case 'NZ':
        return (
          <>
            <rect width="24" height="18" fill="#012169" />
            <path d="M5.5,0 V8.5 M0,4.25 H11" stroke="#FFFFFF" strokeWidth="2.4" />
            <path d="M5.5,0 V8.5 M0,4.25 H11" stroke="#C8102E" strokeWidth="1.2" />
            <circle cx="18" cy="4.8" r="1.1" fill="#C8102E" stroke="#FFFFFF" strokeWidth="0.4" />
            <circle cx="20.5" cy="8.5" r="1.1" fill="#C8102E" stroke="#FFFFFF" strokeWidth="0.4" />
            <circle cx="17.5" cy="13" r="1.2" fill="#C8102E" stroke="#FFFFFF" strokeWidth="0.4" />
            <circle cx="15" cy="8.5" r="1" fill="#C8102E" stroke="#FFFFFF" strokeWidth="0.4" />
          </>
        );
      case 'ZA':
        return (
          <>
            <rect width="24" height="9" y="0" fill="#DE3831" />
            <rect width="24" height="9" y="9" fill="#002395" />
            <path d="M0,0 L11,9 L0,18 M11,9 H24" stroke="#FFFFFF" strokeWidth="4.6" fill="none" />
            <path d="M0,0 L11,9 L0,18 M11,9 H24" stroke="#007A4D" strokeWidth="2.8" fill="none" />
            <polygon points="0,3.2 7,9 0,14.8" fill="#FFB612" />
            <polygon points="0,4.8 5,9 0,13.2" fill="#111111" />
          </>
        );
      case 'DK':
        return (
          <>
            <rect width="24" height="18" fill="#C60C30" />
            <rect width="3.2" height="18" x="7" fill="#FFFFFF" />
            <rect width="24" height="3.2" y="7.4" fill="#FFFFFF" />
          </>
        );
      case 'HU':
        return (
          <>
            <rect width="24" height="6" y="0" fill="#CD2A3E" />
            <rect width="24" height="6" y="6" fill="#FFFFFF" />
            <rect width="24" height="6" y="12" fill="#436F4D" />
          </>
        );
      case 'SK':
        return (
          <>
            <rect width="24" height="6" y="0" fill="#FFFFFF" />
            <rect width="24" height="6" y="6" fill="#0B4EA2" />
            <rect width="24" height="6" y="12" fill="#EE1C25" />
            <rect width="4" height="5" x="5.5" y="6.5" rx="1.2" fill="#EE1C25" stroke="#FFFFFF" strokeWidth="0.7" />
          </>
        );
      case 'HR':
        return (
          <>
            <rect width="24" height="6" y="0" fill="#FF0000" />
            <rect width="24" height="6" y="6" fill="#FFFFFF" />
            <rect width="24" height="6" y="12" fill="#171796" />
            <rect width="4" height="4.5" x="10" y="6.8" rx="0.6" fill="#FF0000" stroke="#FFFFFF" strokeWidth="0.6" />
          </>
        );
      case 'IL':
        return (
          <>
            <rect width="24" height="18" fill="#FFFFFF" />
            <rect width="24" height="2.4" y="2" fill="#0038B8" />
            <rect width="24" height="2.4" y="13.6" fill="#0038B8" />
            <polygon points="12,5.8 14.8,10.8 9.2,10.8" fill="none" stroke="#0038B8" strokeWidth="0.9" />
            <polygon points="12,12.2 14.8,7.2 9.2,7.2" fill="none" stroke="#0038B8" strokeWidth="0.9" />
          </>
        );
      case 'SG':
        return (
          <>
            <rect width="24" height="9" y="0" fill="#EF3340" />
            <rect width="24" height="9" y="9" fill="#FFFFFF" />
            <circle cx="6.2" cy="4.5" r="2.6" fill="#FFFFFF" />
            <circle cx="7.2" cy="4.5" r="2.2" fill="#EF3340" />
          </>
        );
      case 'CL':
        return (
          <>
            <rect width="24" height="9" y="0" fill="#FFFFFF" />
            <rect width="24" height="9" y="9" fill="#D52B1E" />
            <rect width="9" height="9" x="0" y="0" fill="#0039A6" />
            <circle cx="4.5" cy="4.5" r="1.7" fill="#FFFFFF" />
          </>
        );
      default:
        return (
          <>
            <rect width="24" height="18" fill="#2A3140" />
            <text
              x="12"
              y="12.5"
              textAnchor="middle"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="monospace"
              fill="#F3F4F6"
            >
              {cc}
            </text>
          </>
        );
    }
  };

  return (
    <svg
      viewBox="0 0 24 18"
      aria-hidden="true"
      className={`${className} border border-black/15 dark:border-white/10`}
    >
      {renderGraphic()}
    </svg>
  );
}
