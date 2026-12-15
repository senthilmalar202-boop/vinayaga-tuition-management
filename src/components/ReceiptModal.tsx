import { Download, Printer, X } from 'lucide-react';
import { VinayagarLogo } from './VinayagarLogo.tsx';
import { downloadReceiptPdf, VINAYAGAR_LOGO_PATH } from '../lib/pdf.ts';
import type { Receipt } from '../types.ts';

interface ReceiptModalProps {
  receipt: Receipt;
  centerPhone?: string;
  onClose: () => void;
}

export function ReceiptModal({ receipt, centerPhone = '95971 68863', onClose }: ReceiptModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white w-full max-w-2xl rounded-2xl border-2 border-[#0F2347] shadow-2xl overflow-hidden my-8">
        {/* Toolbar */}
        <div className="bg-[#0F2347] text-white px-6 py-3.5 flex items-center justify-between gap-4 no-print">
          <span className="font-display font-semibold text-sm">
            Digital Fee Receipt · {receipt.receiptNumber}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void downloadReceiptPdf(receipt, centerPhone)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#F5B700] text-[#0F2347] rounded-lg hover:bg-[#e5ab00]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white/15 text-white rounded-lg hover:bg-white/25"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/15"
              aria-label="Close receipt"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Receipt Body with Subtle Baby Lord Vinayagar Watermark */}
        <div className="relative p-6 sm:p-8 bg-white">
          <img
            src={VINAYAGAR_LOGO_PATH}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="pointer-events-none select-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-64 h-64 object-contain opacity-[0.07]"
          />

          <div className="relative z-10">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b-2 border-[#0F2347]">
              <div className="flex items-center gap-3.5">
                <VinayagarLogo size="lg" />
                <div>
                  <h2 className="font-display text-xl font-bold text-[#0F2347]">VINAYAGA TUITION</h2>
                  <p className="text-xs font-semibold text-[#B45309]">Learn • Grow • Excel</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Managed by DIVYABHARATHI MAHENDRAN · Ph: {centerPhone}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold text-slate-500">Receipt Number</p>
                <p className="font-mono text-sm font-bold text-[#0F2347]">{receipt.receiptNumber}</p>
                <p className="text-xs font-semibold mt-1 text-emerald-700">
                  {receipt.status}
                </p>
              </div>
            </div>

            {receipt.isDemo && (
              <div className="mt-4 px-3.5 py-2 rounded-lg bg-[#FFF3E6] border border-[#F5B700]/60 text-xs font-semibold text-[#B45309]">
                DEMO / SAMPLE RECEIPT FOR TESTING — Not a live Razorpay monetary settlement
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 mt-6 text-sm">
              {[
                ['Student Full Name', receipt.studentName],
                ['Student Admission ID', receipt.admissionId],
                ['Standard / Class', receipt.standard],
                ['Parent / Guardian Name', receipt.parentName],
                ['Fee Month', receipt.feeMonth],
                ['Payment Date & Time', new Date(receipt.paidAt).toLocaleString('en-IN')],
                ['Payment Method', receipt.method],
                ['Transaction ID', receipt.transactionId],
              ].map(([label, val]) => (
                <div key={label} className="pb-2 border-b border-slate-200/80">
                  <p className="text-[11px] font-medium text-slate-500">{label}</p>
                  <p className="font-semibold text-[#0F2347] font-mono text-xs sm:text-sm mt-0.5">{val}</p>
                </div>
              ))}
            </div>

            <div className="mt-6 p-4 rounded-xl bg-[#FAF7F0] border border-[#F5B700]/60 space-y-2 text-sm tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-600 font-medium">Total Tuition Fee</span>
                <span className="font-mono font-semibold text-[#0F2347]">
                  ₹{receipt.totalFee.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span className="font-semibold">Amount Paid</span>
                <span className="font-mono font-bold">
                  ₹{receipt.amountPaid.toLocaleString('en-IN')}
                </span>
              </div>
              {receipt.gstAmount ? (
                <div className="flex justify-between text-slate-600">
                  <span>Configured GST</span>
                  <span className="font-mono">₹{receipt.gstAmount.toLocaleString('en-IN')}</span>
                </div>
              ) : null}
              <div className="flex justify-between pt-2 border-t border-slate-200">
                <span className="font-semibold text-[#0F2347]">Remaining Balance</span>
                <span className={`font-mono font-bold ${receipt.remainingBalance > 0 ? 'text-[#B45309]' : 'text-emerald-700'}`}>
                  ₹{receipt.remainingBalance.toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            <div className="mt-8 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>Digitally verified by VINAYAGA TUITION</span>
              <span className="font-semibold text-[#0F2347]">Authorized Signatory: DIVYABHARATHI MAHENDRAN</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
