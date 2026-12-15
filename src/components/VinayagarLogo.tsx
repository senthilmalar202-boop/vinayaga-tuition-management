import { useState } from 'react';
import { VINAYAGAR_LOGO_PATH } from '../lib/pdf.ts';

interface VinayagarLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<VinayagarLogoProps['size']>, string> = {
  sm: 'w-11 h-11',
  md: 'w-14 h-14',
  lg: 'w-24 h-24',
  xl: 'w-32 h-32',
};

export function VinayagarLogo({ size = 'md', className = '' }: VinayagarLogoProps) {
  const [imgError, setImgError] = useState(false);

  if (imgError) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} rounded-full bg-[#0F2347] border-2 border-[#F5B700] flex items-center justify-center shrink-0 shadow-sm ${className}`}
        aria-label="VINAYAGA TUITION Baby Lord Vinayagar Emblem"
      >
        <svg viewBox="0 0 64 64" className="w-3/4 h-3/4" fill="none" aria-hidden="true">
          <circle cx="32" cy="34" r="16" fill="#FDE2E4" />
          <path d="M22 20 L32 10 L42 20 Z" fill="#F5B700" />
          <path d="M32 34 C32 42, 39 45, 36 51" stroke="#F4ACB7" strokeWidth="4.5" strokeLinecap="round" />
          <circle cx="26" cy="31" r="2" fill="#0F2347" />
          <circle cx="38" cy="31" r="2" fill="#0F2347" />
          <path d="M16 48 Q32 58 48 48" stroke="#F9A8D4" strokeWidth="4" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  return (
    <div
      className={`${SIZE_CLASSES[size]} flex items-center justify-center shrink-0 ${className}`}
    >
      <img
        src={VINAYAGAR_LOGO_PATH}
        alt="VINAYAGA TUITION Baby Lord Vinayagar Logo"
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="w-full h-full object-contain drop-shadow-sm"
      />
    </div>
  );
}
