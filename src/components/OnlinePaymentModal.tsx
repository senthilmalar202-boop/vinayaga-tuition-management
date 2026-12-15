import { useState, type FormEvent } from 'react';
import { CreditCard, ShieldCheck, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { PaymentMethod, PaymentTransaction, Receipt, Student } from '../types.ts';

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Razorpay?: any;
  }
}

interface OnlinePaymentModalProps {
  student: Student;
  pendingBalance: number;
  feeMonth: string;
  onSuccess: (payment: PaymentTransaction, receipt: Receipt) => void;
  onClose: () => void;
}

const PAYMENT_METHODS: PaymentMethod[] = [
  'UPI',
  'Google Pay',
  'PhonePe',
  'Paytm',
  'Debit Card',
  'Credit Card',
  'Net Banking',
];

export function OnlinePaymentModal({
  student,
  pendingBalance,
  feeMonth,
  onSuccess,
  onClose,
}: OnlinePaymentModalProps) {
  const defaultAmount = pendingBalance > 0 ? pendingBalance : student.monthlyFee;
  const [amount, setAmount] = useState<number>(defaultAmount);
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoOrder, setDemoOrder] = useState<{
    orderId: string;
    amount: number;
    demoChallenge: string;
  } | null>(null);

  async function handleCreateOrder(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const orderResp = await apiRequest<{
        mode: 'razorpay' | 'demo';
        keyId?: string;
        orderId: string;
        amount: number;
        demoChallenge?: string;
      }>('/api/payments/create-order', {
        method: 'POST',
        body: JSON.stringify({
          studentId: student.id,
          amount,
          method,
          feeMonth,
        }),
      });

      if (orderResp.mode === 'razorpay' && window.Razorpay && orderResp.keyId) {
        const rz = new window.Razorpay({
          key: orderResp.keyId,
          amount: orderResp.amount * 100,
          currency: 'INR',
          name: 'VINAYAGA TUITION',
          description: `Tuition Fee (${feeMonth}) - ${student.fullName}`,
          order_id: orderResp.orderId,
          prefill: {
            name: student.parentName,
            email: student.email || '',
            contact: student.parentPhone,
          },
          theme: { color: '#0F2347' },
          handler: async (response: {
            razorpay_payment_id: string;
            razorpay_order_id: string;
            razorpay_signature: string;
          }) => {
            try {
              const verified = await apiRequest<{ payment: PaymentTransaction; receipt: Receipt }>(
                '/api/payments/verify',
                {
                  method: 'POST',
                  body: JSON.stringify({
                    orderId: response.razorpay_order_id,
                    paymentId: response.razorpay_payment_id,
                    signature: response.razorpay_signature,
                    method,
                  }),
                }
              );
              onSuccess(verified.payment, verified.receipt);
            } catch (verErr: unknown) {
              setError(verErr instanceof Error ? verErr.message : 'Payment signature verification failed.');
            }
          },
        });
        rz.open();
      } else if (orderResp.mode === 'demo' && orderResp.demoChallenge) {
        setDemoOrder({
          orderId: orderResp.orderId,
          amount: orderResp.amount,
          demoChallenge: orderResp.demoChallenge,
        });
      } else {
        setError('Razorpay checkout script did not load. Please retry.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to initiate payment.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmDemoPayment() {
    if (!demoOrder) return;
    setLoading(true);
    setError(null);
    try {
      const verified = await apiRequest<{ payment: PaymentTransaction; receipt: Receipt }>(
        '/api/payments/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            orderId: demoOrder.orderId,
            paymentId: `pay_demo_${Date.now()}`,
            signature: demoOrder.demoChallenge,
            method,
          }),
        }
      );
      onSuccess(verified.payment, verified.receipt);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Demo payment verification failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-lg rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="bg-[#0F2347] text-white px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <CreditCard className="w-5 h-5 text-[#F5B700]" />
            <h2 className="font-display font-bold text-base">Online Tuition Fee Payment</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-white/15">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="p-4 rounded-xl bg-[#FAF7F0] border border-slate-200 text-sm space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-600">Student</span>
              <span className="font-semibold text-[#0F2347]">{student.fullName} ({student.admissionId})</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Standard & Month</span>
              <span className="font-medium text-[#0F2347]">{student.standard} · {feeMonth}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Pending Balance</span>
              <span className="font-mono font-bold text-[#B45309] tabular-nums">
                ₹{pendingBalance.toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error}
            </div>
          )}

          {!demoOrder ? (
            <form onSubmit={handleCreateOrder} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Payment Amount (INR) — Full or Partial Supported
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    max={500000}
                    required
                    value={amount}
                    onChange={(e) => setAmount(Number(e.target.value))}
                    className="flex-1 px-3.5 py-2.5 font-mono text-sm border border-slate-300 rounded-lg"
                  />
                  {pendingBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => setAmount(Math.ceil(pendingBalance / 2))}
                      className="px-3 py-2 text-xs font-semibold bg-slate-100 text-[#0F2347] rounded-lg hover:bg-slate-200 whitespace-nowrap"
                    >
                      50% Partial
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Select Payment Method (Razorpay Gateway)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {PAYMENT_METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMethod(m)}
                      className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                        method === m
                          ? 'bg-[#0F2347] text-white border-[#0F2347]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Backend HMAC-SHA256 verification required before receipt generation. Card/CVV numbers are never stored.</span>
              </p>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-[#0F2347] hover:bg-[#19376D] disabled:opacity-60 text-white text-sm font-semibold rounded-xl"
              >
                {loading ? 'Creating Secure Order...' : `Proceed to Pay ₹${amount.toLocaleString('en-IN')}`}
              </button>
            </form>
          ) : (
            <div className="space-y-4 p-4 rounded-xl bg-[#FFF3E6] border border-[#F5B700]">
              <p className="text-xs font-bold text-[#B45309]">
                DEMO / SANDBOX CHECKOUT (Razorpay Keys Not Configured)
              </p>
              <p className="text-xs text-slate-700 leading-relaxed">
                This clearly-labelled test payment verifies a cryptographic server challenge for Order{' '}
                <span className="font-mono font-semibold">{demoOrder.orderId}</span> ({method}) and issues a DEMO digital receipt.
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleConfirmDemoPayment}
                  className="flex-1 py-2.5 bg-[#0F2347] text-white text-xs font-semibold rounded-lg"
                >
                  {loading ? 'Verifying Signature...' : `Verify & Complete Demo Payment (₹${demoOrder.amount.toLocaleString('en-IN')})`}
                </button>
                <button
                  type="button"
                  onClick={() => setDemoOrder(null)}
                  className="px-4 py-2.5 bg-white border border-slate-300 text-xs font-semibold rounded-lg"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
