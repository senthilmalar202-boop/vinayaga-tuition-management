import { useEffect, useRef, useState, type FormEvent } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import {
  Award,
  BookOpen,
  CalendarCheck,
  CreditCard,
  Globe,
  Loader2,
  Mail,
  MessageCircle,
  Phone,
} from 'lucide-react';
import { AdmissionSection } from './AdmissionPage.tsx';
import { VinayagarLogo } from '../components/VinayagarLogo.tsx';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import type { HomeSectionId } from '../components/PublicHeader.tsx';
import type { CenterSettings, ClassConfig } from '../types.ts';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatInquiryError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  let detail = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed.error) detail = parsed.error;
  } catch {
    // Not JSON-wrapped
  }
  const lower = detail.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    return 'Submission was rejected by database security rules. Please verify all fields and try again, or contact 95971 68863.';
  }
  if (
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('failed to fetch')
  ) {
    return 'Network connection error while saving your inquiry. Please check your internet connection and try again.';
  }
  return 'Unable to submit inquiry right now. Please try again or call 95971 68863.';
}

interface HomePageProps {
  settings: CenterSettings | null;
  classes: ClassConfig[];
  stats: { activeStudents: number; standardsCount: number; batchesCount: number };
  onActiveSectionChange: (sectionId: HomeSectionId) => void;
  navScrollLockUntilRef: { current: number };
}

const SECTION_IDS: HomeSectionId[] = [
  'home-section',
  'about-section',
  'features-section',
  'admission-section',
  'contact-section',
];

export function HomePage({
  settings,
  classes,
  stats,
  onActiveSectionChange,
  navScrollLockUntilRef,
}: HomePageProps) {
  const [contactForm, setContactForm] = useState({
    name: '',
    phone: '',
    email: '',
    studentStandard: 'Standard 10',
    message: '',
  });
  const [contactSending, setContactSending] = useState(false);
  const [contactFeedback, setContactFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const submittingInquiryRef = useRef(false);

  const phone = settings?.phone || '95971 68863';
  const waPhone = settings?.whatsappNumber || '919597168863';
  const officialEmail = settings?.officialEmail || 'darsin.2501028@srec.ac.in';
  const website = settings?.website || 'www.vinayagatuition.com';

  // Track currently visible homepage section using IntersectionObserver
  useEffect(() => {
    const elements = SECTION_IDS.map((id) => document.getElementById(id)).filter(
      (el): el is HTMLElement => Boolean(el)
    );
    if (elements.length === 0) return;

    const visibleRatios = new Map<HomeSectionId, number>();

    const pickActiveSection = () => {
      if (Date.now() < navScrollLockUntilRef.current) return;

      if (window.scrollY < 48) {
        onActiveSectionChange('home-section');
        return;
      }

      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 32) {
        onActiveSectionChange('contact-section');
        return;
      }

      let bestId: HomeSectionId | null = null;
      let bestScore = -1;

      for (const el of elements) {
        const id = el.id as HomeSectionId;
        const rect = el.getBoundingClientRect();
        const ratio = visibleRatios.get(id) ?? 0;
        // Favor sections occupying the upper-middle reading band right below the sticky header
        const headerOffset = 80;
        const inBand = rect.top <= window.innerHeight * 0.45 && rect.bottom > headerOffset;
        const score = (inBand ? 2 : 0) + ratio;
        if (score > bestScore && rect.bottom > headerOffset && rect.top < window.innerHeight * 0.85) {
          bestScore = score;
          bestId = id;
        }
      }

      if (bestId) {
        onActiveSectionChange(bestId);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          visibleRatios.set(entry.target.id as HomeSectionId, entry.intersectionRatio);
        }
        pickActiveSection();
      },
      {
        rootMargin: '-64px 0px -35% 0px',
        threshold: [0, 0.1, 0.25, 0.5, 0.75],
      }
    );

    for (const el of elements) observer.observe(el);
    window.addEventListener('scroll', pickActiveSection, { passive: true });
    pickActiveSection();

    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', pickActiveSection);
    };
  }, [onActiveSectionChange, navScrollLockUntilRef]);

  async function handleContactSubmit(e: FormEvent) {
    e.preventDefault();
    if (submittingInquiryRef.current || contactSending) return;

    const trimmedName = contactForm.name.trim();
    const trimmedPhone = contactForm.phone.trim();
    const trimmedEmail = contactForm.email.trim();
    const trimmedStandard = contactForm.studentStandard.trim() || 'Standard 10';
    const trimmedMessage = contactForm.message.trim();

    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setContactFeedback({
        ok: false,
        text: 'Please enter a valid Student / Guardian Name (2–120 characters).',
      });
      return;
    }

    const digitsOnly = trimmedPhone.replace(/\D/g, '');
    if (digitsOnly.length < 7 || trimmedPhone.length > 25) {
      setContactFeedback({
        ok: false,
        text: 'Please enter a valid Mobile Number (at least 7 digits).',
      });
      return;
    }

    if (trimmedEmail && (!EMAIL_PATTERN.test(trimmedEmail) || trimmedEmail.length > 160)) {
      setContactFeedback({
        ok: false,
        text: 'Please enter a valid Email Address or leave it blank.',
      });
      return;
    }

    if (trimmedMessage.length < 2 || trimmedMessage.length > 2000) {
      setContactFeedback({
        ok: false,
        text: 'Please enter an inquiry message (2–2000 characters).',
      });
      return;
    }

    submittingInquiryRef.current = true;
    setContactSending(true);
    setContactFeedback(null);

    try {
      const payload: Record<string, unknown> = {
        name: trimmedName,
        phone: trimmedPhone,
        studentStandard: trimmedStandard.slice(0, 40),
        message: trimmedMessage,
        createdAt: serverTimestamp(),
      };
      if (trimmedEmail) {
        payload.email = trimmedEmail;
      }

      try {
        await addDoc(collection(db, 'admissionInquiries'), payload);
      } catch (firestoreErr) {
        handleFirestoreError(firestoreErr, OperationType.CREATE, 'admissionInquiries');
      }

      setContactFeedback({
        ok: true,
        text: 'Thank you! Your inquiry has been saved and forwarded for review by DIVYABHARATHI MAHENDRAN.',
      });
      setContactForm({ name: '', phone: '', email: '', studentStandard: 'Standard 10', message: '' });
    } catch (err: unknown) {
      setContactFeedback({
        ok: false,
        text: formatInquiryError(err),
      });
    } finally {
      submittingInquiryRef.current = false;
      setContactSending(false);
    }
  }

  return (
    <div className="bg-[#FFFDF7]">
      {/* 1. HOME / HERO SECTION */}
      <section id="home-section" className="scroll-mt-16 relative overflow-hidden border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            {/* Left Narrative Column */}
            <div className="lg:col-span-6 flex flex-col justify-center">
              <div className="flex items-center gap-4 mb-6">
                <VinayagarLogo size="lg" />
                <div>
                  <p className="text-xs font-semibold text-[#B45309] tracking-wide">
                    Managed & Supervised By DIVYABHARATHI MAHENDRAN
                  </p>
                  <p className="text-xs text-slate-500">
                    Tuition Teacher & Administrator · Ph: {phone}
                  </p>
                </div>
              </div>

              <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-[#0F2347] leading-[1.12] [text-wrap:balance] mb-4">
                VINAYAGA TUITION
              </h1>
              <p className="font-display text-xl sm:text-2xl font-semibold text-[#D99B00] mb-5">
                Learn • Grow • Excel
              </p>
              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                Dedicated coaching for Standards 1 to 12 combining personal mentorship from DIVYABHARATHI MAHENDRAN, structured exam tracking, real-time academic updates, and transparent digital fee receipts.
              </p>
            </div>

            {/* Right Focal Media Column */}
            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[300px] lg:min-h-[420px] rounded-2xl overflow-hidden border border-slate-200 bg-[#EFF6FF] shadow-sm">
                <img
                  src="/src/assets/images/hero_vinayaga_campus_1796824767019.jpg"
                  alt="VINAYAGA TUITION bright classroom learning studio"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0F2347]/80 via-[#0F2347]/20 to-transparent" />
                <div className="absolute bottom-5 left-5 right-5 flex flex-wrap items-end justify-between gap-4 text-white">
                  <div>
                    <p className="text-xs text-[#F5B700] font-semibold">Standards 1 – 12 Coaching</p>
                    <p className="font-display text-lg font-semibold">Small-Batch Personal Attention & Weekly Testing</p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-mono text-xl font-semibold text-white">{stats.activeStudents}+</p>
                    <p className="text-xs text-slate-200">Active Scholars</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. ABOUT SECTION */}
      <section id="about-section" className="scroll-mt-16 py-16 border-b border-slate-200/80 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-5">
              <div className="rounded-2xl overflow-hidden border border-slate-200 bg-[#FFF3E6]">
                <img
                  src="/src/assets/images/students_studying_scene_1796824763558.jpg"
                  alt="Students learning mathematics and science at VINAYAGA TUITION"
                  referrerPolicy="no-referrer"
                  className="w-full h-80 object-cover"
                />
              </div>
            </div>
            <div className="lg:col-span-7 space-y-5">
              <p className="text-xs font-semibold text-[#B45309]">About VINAYAGA TUITION</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#0F2347] [text-wrap:balance]">
                Personal Mentorship, Discipline & Steady Academic Growth
              </h2>
              <p className="text-base text-slate-600 leading-relaxed">
                VINAYAGA TUITION is dedicated to providing quality education, individual attention, and continuous academic development for students across Standards 1 to 12.
              </p>
              <p className="text-base text-slate-600 leading-relaxed">
                Managed and supervised by <strong className="text-[#0F2347]">DIVYABHARATHI MAHENDRAN</strong>, the tuition centre focuses on student learning, discipline, academic improvement, and personal growth — guided by our motto <strong className="text-[#B45309]">Learn • Grow • Excel</strong>.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
                <div className="p-4 rounded-xl bg-[#FFFDF7] border border-slate-200">
                  <p className="font-mono text-2xl font-bold text-[#0F2347] tabular-nums">Std 1–12</p>
                  <p className="text-xs text-slate-600 mt-1">Structured Standard Batches</p>
                </div>
                <div className="p-4 rounded-xl bg-[#EFF6FF] border border-slate-200">
                  <p className="font-mono text-2xl font-bold text-[#0F2347] tabular-nums">100%</p>
                  <p className="text-xs text-slate-600 mt-1">Weekly Progress Tracking</p>
                </div>
                <div className="p-4 rounded-xl bg-[#FDF2F8] border border-slate-200">
                  <p className="font-mono text-2xl font-bold text-[#0F2347] tabular-nums">Dedicated</p>
                  <p className="text-xs text-slate-600 mt-1">Role-Isolated Portal Access</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. FEATURES & LEARNING PROGRESS SECTION */}
      <section id="features-section" className="scroll-mt-16 py-16 border-b border-slate-200/80 bg-[#FAF7F0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-semibold text-[#B45309] mb-2">Platform Features</p>
            <h2 className="font-display text-3xl font-bold text-[#0F2347] [text-wrap:balance]">
              Built for Clarity Across Teachers & Students
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2 bg-white p-6 rounded-2xl border border-slate-200">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] text-[#0F2347] flex items-center justify-center">
                  <BookOpen className="w-5 h-5" />
                </div>
                <h3 className="font-display text-xl font-semibold text-[#0F2347]">
                  01. Student Learning & Academic Progress Tracking
                </h3>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed mb-5">
                Staff and DIVYABHARATHI MAHENDRAN configure subjects by standard, record unit tests and examinations, and add personalized remarks. Students view live subject charts and receive instant real-time updates whenever new marks are published.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                {['Subject-wise Scores', 'Grade & % Calculation', 'Exam Comparisons', 'Instant Alerts'].map((tag) => (
                  <div key={tag} className="px-3 py-2 rounded-lg bg-[#FFFDF7] border border-slate-200 font-medium text-[#0F2347]">
                    {tag}
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[#0F2347] text-white p-6 rounded-2xl flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-white/10 text-[#F5B700] flex items-center justify-center mb-4">
                  <CalendarCheck className="w-5 h-5" />
                </div>
                <h3 className="font-display text-xl font-semibold mb-2">
                  02. Smart Attendance System
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Mark Present, Absent, Late, or Excused per batch with automated monthly percentages and downloadable PDF/CSV reports.
                </p>
              </div>
              <p className="font-mono text-xs text-[#F5B700] mt-6">
                Formula: (Present Days / Working Days) × 100
              </p>
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-200">
              <div className="w-10 h-10 rounded-lg bg-[#FFF3E6] text-[#B45309] flex items-center justify-center mb-4">
                <CreditCard className="w-5 h-5" />
              </div>
              <h3 className="font-display text-lg font-semibold text-[#0F2347] mb-2">
                03. Verified Fee Records & PDF Receipts
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Supports UPI, Google Pay, PhonePe, Paytm, Cards, and Net Banking with transparent digital fee ledgers and automatic Vinayagar-watermarked PDF receipts.
              </p>
            </div>

            <div className="md:col-span-2 bg-white p-6 rounded-2xl border border-slate-200">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-lg bg-[#FDF2F8] text-[#9D174D] flex items-center justify-center">
                  <Award className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg font-semibold text-[#0F2347]">
                  04. Why Families Choose VINAYAGA TUITION
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-slate-600 mt-4">
                <div className="p-3.5 rounded-xl bg-[#FFFDF7] border border-slate-200">
                  <p className="font-semibold text-[#0F2347] mb-1">Direct Teacher Supervision</p>
                  <p className="text-xs">Every student’s attendance, test trajectory, and homework discipline is reviewed by DIVYABHARATHI MAHENDRAN.</p>
                </div>
                <div className="p-3.5 rounded-xl bg-[#FFFDF7] border border-slate-200">
                  <p className="font-semibold text-[#0F2347] mb-1">Secure Role-Isolated Portals</p>
                  <p className="text-xs">Dedicated, password-protected and Google-verified portals for Administrator, Staff, and Students.</p>
                </div>
              </div>
            </div>
          </div>

          {/* Dynamic Configurable Fee Schedule Preview */}
          {classes.length > 0 && (
            <div className="mt-10 bg-white rounded-2xl border border-slate-200 p-6">
              <div className="mb-5">
                <h3 className="font-display text-lg font-bold text-[#0F2347]">
                  Configured Standards & Subjects Overview
                </h3>
                <p className="text-xs text-slate-500">
                  Live fee & curriculum configuration managed by DIVYABHARATHI MAHENDRAN
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {classes.slice(0, 12).map((c) => (
                  <div key={c.id} className="p-3 rounded-xl bg-[#FFFDF7] border border-slate-200">
                    <p className="font-display font-semibold text-sm text-[#0F2347]">{c.standard}</p>
                    <p className="font-mono text-sm font-bold text-[#B45309] tabular-nums mt-0.5">
                      ₹{c.monthlyFee.toLocaleString('en-IN')}/mo
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                      {c.subjects.join(', ')}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 4. ADMISSION SECTION */}
      <section id="admission-section" className="scroll-mt-16 py-16 border-b border-slate-200/80 bg-[#FFFDF7]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <AdmissionSection />
        </div>
      </section>

      {/* 5. CONTACT SECTION */}
      <section id="contact-section" className="scroll-mt-16 py-16 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-5 space-y-5">
              <p className="text-xs font-semibold text-[#B45309]">Get in Touch</p>
              <h2 className="font-display text-3xl font-bold text-[#0F2347]">
                Contact VINAYAGA TUITION
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Reach out for batch timings, admission inquiries for Standards 1–12, or academic consultations with <strong>DIVYABHARATHI MAHENDRAN</strong>.
              </p>

              <div className="space-y-3 pt-2">
                <a
                  href={`tel:${phone.replace(/\s+/g, '')}`}
                  className="flex items-center gap-3 p-4 rounded-xl bg-[#EFF6FF] border border-slate-200 hover:border-[#0F2347]/40 transition-colors"
                >
                  <Phone className="w-5 h-5 text-[#0F2347]" />
                  <div>
                    <p className="text-xs text-slate-500">Call Official Number</p>
                    <p className="font-mono text-base font-semibold text-[#0F2347] tabular-nums">{phone}</p>
                  </div>
                </a>

                <a
                  href={`https://wa.me/${waPhone}?text=${encodeURIComponent('Hello DIVYABHARATHI MAHENDRAN, I would like to inquire about admission at VINAYAGA TUITION.')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-3 p-4 rounded-xl bg-[#ECFDF5] border border-emerald-200 hover:border-emerald-400 transition-colors"
                >
                  <MessageCircle className="w-5 h-5 text-emerald-700" />
                  <div>
                    <p className="text-xs text-emerald-700">WhatsApp Inquiry</p>
                    <p className="text-sm font-semibold text-emerald-900">Message VINAYAGA TUITION on WhatsApp</p>
                  </div>
                </a>

                <a
                  href={`mailto:${officialEmail}`}
                  className="flex items-center gap-3 p-4 rounded-xl bg-[#FFFDF7] border border-slate-200 hover:border-[#0F2347]/40 transition-colors"
                >
                  <Mail className="w-5 h-5 text-[#B45309]" />
                  <div>
                    <p className="text-xs text-slate-500">Official Email</p>
                    <p className="text-sm font-medium text-[#0F2347] break-all">{officialEmail}</p>
                  </div>
                </a>

                <div className="p-4 rounded-xl bg-[#FFFDF7] border border-slate-200 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <Globe className="w-3.5 h-3.5 text-[#0F2347]" />
                    <span>Website: <strong className="text-[#0F2347]">{website}</strong></span>
                  </div>
                  <p className="text-xs text-slate-500 pt-1">Tuition Centre Location</p>
                  <p className="text-sm font-medium text-[#0F2347]">
                    {settings?.address || 'Address configurable in Admin Settings (Coimbatore, Tamil Nadu)'}
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <form
                onSubmit={handleContactSubmit}
                className="bg-[#FFFDF7] p-6 sm:p-8 rounded-2xl border border-slate-200 space-y-4"
              >
                <h3 className="font-display text-xl font-bold text-[#0F2347]">
                  Send an Admission or General Inquiry
                </h3>

                {contactFeedback && (
                  <div
                    className={`p-3.5 rounded-xl text-sm border ${
                      contactFeedback.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    {contactFeedback.text}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">Student / Guardian Name *</label>
                    <input
                      required
                      value={contactForm.name}
                      onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                      placeholder="Enter full name"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">Mobile Number *</label>
                    <input
                      required
                      value={contactForm.phone}
                      onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                      placeholder="e.g. 98765 43210"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email (Optional)</label>
                    <input
                      type="email"
                      value={contactForm.email}
                      onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                      placeholder="name@example.com"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">Student Standard</label>
                    <select
                      value={contactForm.studentStandard}
                      onChange={(e) => setContactForm({ ...contactForm, studentStandard: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                    >
                      {Array.from({ length: 12 }, (_, i) => `Standard ${i + 1}`).map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Message *</label>
                  <textarea
                    required
                    rows={3}
                    value={contactForm.message}
                    onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                    placeholder="Ask about batch timings, syllabus coverage, or fee details..."
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={contactSending}
                  className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#0F2347] hover:bg-[#19376D] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
                >
                  {contactSending && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{contactSending ? 'Sending Inquiry...' : 'Submit Inquiry'}</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
