import { useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { VinayagarLogo } from '../components/VinayagarLogo.tsx';
import { apiRequest } from '../lib/api.ts';
import type { Student } from '../types.ts';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AdmissionSection() {
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    fullName: '',
    dob: '2011-06-15',
    gender: 'Female',
    standard: 'Standard 10',
    schoolName: '',
    parentName: '',
    parentPhone: '',
    studentPhone: '',
    email: '',
    address: '',
    admissionDate: today,
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdStudent, setCreatedStudent] = useState<Student | null>(null);

  const computedAge = (() => {
    const b = new Date(form.dob);
    if (Number.isNaN(b.getTime())) return 14;
    return Math.max(4, Math.floor((Date.now() - b.getTime()) / (365.25 * 24 * 60 * 60 * 1000)));
  })();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedEmail = form.email.trim();
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Please enter a valid student or guardian email address.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ student: Student; message: string }>('/api/admissions/register', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          email: trimmedEmail,
        }),
      });
      setCreatedStudent(res.student);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to submit admission.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetForm() {
    setCreatedStudent(null);
    setError(null);
    setForm({
      fullName: '',
      dob: '2011-06-15',
      gender: 'Female',
      standard: 'Standard 10',
      schoolName: '',
      parentName: '',
      parentPhone: '',
      studentPhone: '',
      email: '',
      address: '',
      admissionDate: new Date().toISOString().slice(0, 10),
    });
  }

  return (
    <div className="max-w-4xl mx-auto">
      {createdStudent ? (
        <div className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-xs">
          <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto mb-4" />
          <h2 className="font-display text-2xl font-bold text-[#0F2347] mb-2">
            Admission Request Submitted
          </h2>
          <p className="text-sm text-slate-600 mb-6">
            Welcome to VINAYAGA TUITION! Your admission request has been queued for review and batch assignment by{' '}
            <strong>DIVYABHARATHI MAHENDRAN</strong>.
          </p>
          <div className="p-4 rounded-xl bg-[#FFFDF7] border border-slate-200 text-left space-y-2 text-sm mb-6">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Generated Admission ID</span>
              <span className="font-mono font-bold text-[#0F2347]">{createdStudent.admissionId}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Student Name</span>
              <span className="font-semibold text-[#0F2347]">{createdStudent.fullName}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Standard</span>
              <span className="font-medium text-[#0F2347]">{createdStudent.standard}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Portal Email</span>
              <span className="font-mono text-xs text-[#0F2347]">{createdStudent.email}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Status</span>
              <span className="font-semibold text-[#B45309]">Pending Admin Approval</span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetForm}
            className="px-5 py-2.5 bg-[#0F2347] hover:bg-[#19376D] text-white text-sm font-semibold rounded-lg transition-colors"
          >
            Submit Another Admission
          </button>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs">
          <div className="flex items-center gap-4 pb-6 mb-6 border-b border-slate-200">
            <VinayagarLogo size="md" />
            <div>
              <p className="text-xs font-semibold text-[#B45309] mb-0.5">Student Admission</p>
              <h2 className="font-display text-2xl font-bold text-[#0F2347]">
                VINAYAGA TUITION — Admission Application
              </h2>
              <p className="text-xs text-slate-600">
                Supervised by DIVYABHARATHI MAHENDRAN · Learn • Grow • Excel
              </p>
            </div>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Student Full Name *</label>
                <input
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder="Enter student full name"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Standard / Class *</label>
                <select
                  value={form.standard}
                  onChange={(e) => setForm({ ...form, standard: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                >
                  {Array.from({ length: 12 }, (_, i) => `Standard ${i + 1}`).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Date of Birth *</label>
                <input
                  type="date"
                  required
                  value={form.dob}
                  onChange={(e) => setForm({ ...form, dob: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Calculated Age</label>
                <input
                  readOnly
                  value={`${computedAge} years`}
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Gender (Optional)</label>
                <select
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                >
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Prefer not to say">Prefer not to say</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">School Name *</label>
                <input
                  required
                  value={form.schoolName}
                  onChange={(e) => setForm({ ...form, schoolName: e.target.value })}
                  placeholder="Current school name"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Admission Date *</label>
                <input
                  type="date"
                  required
                  value={form.admissionDate}
                  onChange={(e) => setForm({ ...form, admissionDate: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Guardian Name *</label>
                <input
                  required
                  value={form.parentName}
                  onChange={(e) => setForm({ ...form, parentName: e.target.value })}
                  placeholder="Parent or guardian name"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Guardian Mobile Number *</label>
                <input
                  required
                  value={form.parentPhone}
                  onChange={(e) => setForm({ ...form, parentPhone: e.target.value })}
                  placeholder="e.g. 98765 43210"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Student Mobile (Optional)</label>
                <input
                  value={form.studentPhone}
                  onChange={(e) => setForm({ ...form, studentPhone: e.target.value })}
                  placeholder="Optional student contact number"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Student / Guardian Email ID *</label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="student@example.com"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Residential Address *</label>
              <textarea
                required
                rows={2}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="Enter complete residential address"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <p className="text-xs text-slate-500">
                Student portal credentials are issued upon approval by DIVYABHARATHI MAHENDRAN.
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-3 bg-[#0F2347] hover:bg-[#19376D] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors"
              >
                {submitting ? 'Submitting...' : 'Submit Student Admission'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
