import { useState, useEffect } from 'react';
import { DEFAULT_CREST_URL, isValidSafeHttpsOrLocalAsset } from '../lib/utils';

interface SchoolCrestProps {
  src?: string;
  alt?: string;
  sizeClass?: string;
}

export function SchoolCrest({
  src,
  alt = 'Logo SMAN 1 Majalaya Karawang',
  sizeClass = 'w-10 h-10',
}: SchoolCrestProps) {
  const safeSrc = isValidSafeHttpsOrLocalAsset(src) ? src! : DEFAULT_CREST_URL;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [safeSrc]);

  if (failed) {
    return (
      <div
        className={`${sizeClass} rounded-lg bg-[#0F2942] text-[#E6C56B] flex items-center justify-center shrink-0 border border-[#0F2942]/20`}
        aria-label={alt}
      >
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M12 2L4 5v6c0 5.55 3.84 10.74 8 12 4.16-1.26 8-6.45 8-12V5l-8-3z" />
          <path d="M8 10.5c1.5-.8 3-.8 4 0 1-.8 2.5-.8 4 0V15c-1.5-.8-3-.8-4 0-1-.8-2.5-.8-4 0v-4.5z" />
        </svg>
      </div>
    );
  }

  return (
    <img
      src={safeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} object-contain rounded-lg bg-white shrink-0 border border-slate-200/80`}
    />
  );
}
