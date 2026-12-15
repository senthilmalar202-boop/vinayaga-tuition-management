import { useState } from 'react';
import { motion } from 'motion/react';
import { Menu, X } from 'lucide-react';
import { VinayagarLogo } from './VinayagarLogo.tsx';

export type PublicRoute = 'home' | 'login';

export type HomeSectionId =
  | 'home-section'
  | 'about-section'
  | 'features-section'
  | 'admission-section'
  | 'contact-section';

interface PublicHeaderProps {
  currentRoute: PublicRoute;
  activeSection: HomeSectionId;
  onNavigate: (route: PublicRoute, sectionId?: HomeSectionId) => void;
}

const NAV_ITEMS: Array<{ id: HomeSectionId; label: string }> = [
  { id: 'home-section', label: 'Home' },
  { id: 'about-section', label: 'About' },
  { id: 'features-section', label: 'Features' },
  { id: 'admission-section', label: 'Admission' },
  { id: 'contact-section', label: 'Contact' },
];

export function PublicHeader({
  currentRoute,
  activeSection,
  onNavigate,
}: PublicHeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 bg-[#FFFDF7]/95 backdrop-blur border-b border-slate-200/80 no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Brand Lockup */}
        <button
          type="button"
          onClick={() => onNavigate('home', 'home-section')}
          className="flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F2347] rounded-lg shrink-0"
        >
          <VinayagarLogo size="sm" />
          <span className="font-display text-lg font-bold tracking-tight text-[#0F2347] whitespace-nowrap shrink-0">
            VINAYAGA TUITION
          </span>
        </button>

        {/* Zone 2: Section Navigation Links with Sliding Underline */}
        <nav className="relative hidden md:flex items-center gap-6" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = currentRoute === 'home' && activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate('home', item.id)}
                className={`relative pb-1.5 text-sm transition-colors duration-200 whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'text-[#0F2347] font-semibold'
                    : 'text-slate-600 font-medium hover:text-[#0F2347]'
                }`}
              >
                {item.label}
                {isActive && (
                  <motion.span
                    layoutId="public-nav-sliding-underline"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute left-0 right-0 bottom-0 h-0.5 rounded-full bg-[#D99B00]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Top-Right Login Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="hidden sm:inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2347] hover:bg-[#19376D] rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            Login
          </button>
          <button
            type="button"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileOpen((v) => !v)}
            className="md:hidden p-2.5 rounded-lg border border-slate-200 text-[#0F2347] hover:bg-slate-100"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-slate-200 bg-[#FFFDF7] px-4 py-4 space-y-2">
          {NAV_ITEMS.map((item) => {
            const isActive = currentRoute === 'home' && activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onNavigate('home', item.id);
                }}
                className={`block w-full text-left px-3 py-2.5 text-sm rounded-lg transition-colors ${
                  isActive
                    ? 'bg-[#EFF6FF] font-semibold text-[#0F2347] border-l-4 border-[#D99B00]'
                    : 'font-medium text-[#0F2347] hover:bg-[#EFF6FF]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onNavigate('login');
            }}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F2347] rounded-lg"
          >
            Login
          </button>
        </div>
      )}
    </header>
  );
}
