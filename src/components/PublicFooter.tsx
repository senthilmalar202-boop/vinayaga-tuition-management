import { Globe, Mail, MapPin, Phone } from 'lucide-react';
import { VinayagarLogo } from './VinayagarLogo.tsx';
import type { HomeSectionId, PublicRoute } from './PublicHeader.tsx';
import type { CenterSettings } from '../types.ts';

interface PublicFooterProps {
  settings: CenterSettings | null;
  onNavigate: (route: PublicRoute, sectionId?: HomeSectionId) => void;
}

export function PublicFooter({ settings, onNavigate }: PublicFooterProps) {
  const phone = settings?.phone || '95971 68863';
  const officialEmail = settings?.officialEmail || 'darsin.2501028@srec.ac.in';
  const website = settings?.website || 'www.vinayagatuition.com';
  const address = settings?.address || 'Address configurable in Admin Settings (Coimbatore, Tamil Nadu)';

  return (
    <footer className="bg-[#0F2347] text-slate-200 border-t border-[#1D3566] no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
          <div>
            <div className="flex items-center gap-3 mb-4">
              <VinayagarLogo size="md" />
              <div>
                <h3 className="font-display text-lg font-bold text-white">VINAYAGA TUITION</h3>
                <p className="text-xs text-[#F5B700] font-medium">Learn • Grow • Excel</p>
              </div>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed max-w-sm">
              Dedicated to providing quality education, individual attention, and continuous academic development under the supervision of{' '}
              <strong className="text-white">DIVYABHARATHI MAHENDRAN</strong>.
            </p>
          </div>

          <div>
            <h4 className="font-display text-sm font-semibold text-white mb-4">Quick Navigation</h4>
            <ul className="space-y-2.5 text-sm text-slate-300">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('home', 'home-section')}
                  className="hover:text-[#F5B700] transition-colors"
                >
                  Home
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('home', 'about-section')}
                  className="hover:text-[#F5B700] transition-colors"
                >
                  About
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('home', 'features-section')}
                  className="hover:text-[#F5B700] transition-colors"
                >
                  Features
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('home', 'admission-section')}
                  className="hover:text-[#F5B700] transition-colors"
                >
                  Admission
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('home', 'contact-section')}
                  className="hover:text-[#F5B700] transition-colors"
                >
                  Contact
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-display text-sm font-semibold text-white mb-4">Official Contact</h4>
            <div className="space-y-3 text-sm text-slate-300">
              <p className="font-medium text-white">DIVYABHARATHI MAHENDRAN</p>
              <p className="text-xs text-slate-400">Tuition Teacher & Administrator</p>
              <a
                href={`tel:${phone.replace(/\s+/g, '')}`}
                className="flex items-center gap-2 hover:text-[#F5B700] transition-colors tabular-nums"
              >
                <Phone className="w-4 h-4 text-[#F5B700] shrink-0" />
                <span>{phone}</span>
              </a>
              <a
                href={`mailto:${officialEmail}`}
                className="flex items-center gap-2 hover:text-[#F5B700] transition-colors break-all"
              >
                <Mail className="w-4 h-4 text-[#F5B700] shrink-0" />
                <span>{officialEmail}</span>
              </a>
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#F5B700] shrink-0" />
                <span>{website}</span>
              </div>
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-[#F5B700] shrink-0 mt-0.5" />
                <span>{address}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <p>© {new Date().getFullYear()} VINAYAGA TUITION. Supervised by DIVYABHARATHI MAHENDRAN.</p>
          <p>Learn • Grow • Excel</p>
        </div>
      </div>
    </footer>
  );
}
