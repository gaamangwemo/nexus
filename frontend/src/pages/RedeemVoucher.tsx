import React, { useState } from 'react';
import axios from 'axios';
import { apiErrorMessage, apiErrorField } from '../utils/apiError';
import { perkImageUrl } from '../utils/perkImages';
import { CheckCircle, XCircle, Store } from 'lucide-react';

interface VoucherDetails {
  title: string;
  partnerName: string;
  partnerId?: number;
  partnerLogoVersion?: string | null;
  holderFirstName: string;
  expiresAt: string;
}

type Stage =
  | { kind: 'entry' }
  | { kind: 'review'; voucher: VoucherDetails }
  | { kind: 'done'; voucher: VoucherDetails }
  | { kind: 'error'; message: string; voucher?: VoucherDetails };

/**
 * Public page for partner shop staff. They enter the student's voucher code
 * plus their shop PIN, check the voucher, then confirm to mark it redeemed.
 */
const RedeemVoucher: React.FC = () => {
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [stage, setStage] = useState<Stage>({ kind: 'entry' });
  const [busy, setBusy] = useState(false);

  const submit = async (confirm: boolean) => {
    setBusy(true);
    try {
      const res = await axios.post('/perks/redeem', { code, pin, confirm });
      setStage(confirm ? { kind: 'done', voucher: res.data.voucher } : { kind: 'review', voucher: res.data.voucher });
    } catch (err) {
      setStage({
        kind: 'error',
        message: apiErrorMessage(err, 'Could not check voucher. Please try again.'),
        voucher: apiErrorField<VoucherDetails>(err, 'voucher'),
      });
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setCode('');
    setStage({ kind: 'entry' });
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12" style={{ background: 'var(--green-50)' }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-8">
        <div className="flex items-center gap-3 mb-6">
          <img src="/images/node.png" alt="NEXUS" className="w-10 h-10 object-contain" />
          <div>
            <h1 className="text-xl font-bold" style={{ color: 'var(--gray-900)' }}>NEXUS Partner Redemption</h1>
            <p className="text-sm" style={{ color: 'var(--gray-500)' }}>For partner shop staff</p>
          </div>
        </div>

        {stage.kind === 'entry' && (
          <form
            onSubmit={(e) => { e.preventDefault(); submit(false); }}
            className="space-y-4"
          >
            <div>
              <label className="block text-sm font-medium mb-1" style={{ color: 'var(--gray-700)' }}>Voucher code</label>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="VCH-XXXX-XXXX"
                autoComplete="off"
                className="w-full px-4 py-3 border border-gray-300 rounded-xl font-mono text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-green-600"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1" style={{ color: 'var(--gray-700)' }}>Shop PIN</label>
              <input
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                type="password"
                inputMode="numeric"
                maxLength={8}
                autoComplete="off"
                className="w-full px-4 py-3 border border-gray-300 rounded-xl text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-green-600"
                required
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-xl font-semibold text-white disabled:opacity-50"
              style={{ background: 'var(--green-800)' }}
            >
              {busy ? 'Checking…' : 'Check voucher'}
            </button>
          </form>
        )}

        {stage.kind === 'review' && (
          <div>
            <div className="rounded-xl p-5 mb-5" style={{ background: 'var(--green-50)', border: '1px solid var(--green-100)' }}>
              <div className="flex items-center gap-2 mb-3">
                {perkImageUrl('partners', stage.voucher.partnerId, stage.voucher.partnerLogoVersion) ? (
                  <img
                    src={perkImageUrl('partners', stage.voucher.partnerId, stage.voucher.partnerLogoVersion)!}
                    alt={stage.voucher.partnerName}
                    className="w-8 h-8 object-cover"
                    style={{ borderRadius: '8px', border: '1px solid var(--gray-300)' }}
                  />
                ) : (
                  <Store className="w-5 h-5" style={{ color: 'var(--green-800)' }} />
                )}
                <span className="text-sm font-semibold" style={{ color: 'var(--green-800)' }}>Valid voucher</span>
              </div>
              <p className="text-lg font-semibold" style={{ color: 'var(--gray-900)' }}>{stage.voucher.title}</p>
              <p className="text-sm" style={{ color: 'var(--gray-700)' }}>{stage.voucher.partnerName}</p>
              <p className="text-sm mt-2" style={{ color: 'var(--gray-500)' }}>
                Holder: {stage.voucher.holderFirstName} · Expires {new Date(stage.voucher.expiresAt).toLocaleDateString()}
              </p>
            </div>
            <p className="text-sm mb-4" style={{ color: 'var(--gray-500)' }}>
              Hand over the item, then confirm. A voucher can only be redeemed once.
            </p>
            <div className="flex gap-3">
              <button onClick={reset} className="flex-1 py-3 rounded-xl border border-gray-300 font-medium" style={{ color: 'var(--gray-700)' }}>
                Back
              </button>
              <button
                onClick={() => submit(true)}
                disabled={busy}
                className="flex-1 py-3 rounded-xl font-semibold text-white disabled:opacity-50"
                style={{ background: 'var(--green-800)' }}
              >
                {busy ? 'Redeeming…' : 'Confirm redemption'}
              </button>
            </div>
          </div>
        )}

        {stage.kind === 'done' && (
          <div className="text-center">
            <CheckCircle className="w-16 h-16 mx-auto mb-4 text-green-600" />
            <p className="text-xl font-semibold mb-1" style={{ color: 'var(--gray-900)' }}>Redeemed</p>
            <p className="text-sm mb-6" style={{ color: 'var(--gray-500)' }}>
              {stage.voucher.title} for {stage.voucher.holderFirstName}
            </p>
            <button onClick={reset} className="w-full py-3 rounded-xl font-semibold text-white" style={{ background: 'var(--green-800)' }}>
              Redeem another
            </button>
          </div>
        )}

        {stage.kind === 'error' && (
          <div className="text-center">
            <XCircle className="w-16 h-16 mx-auto mb-4 text-red-600" />
            <p className="text-lg font-semibold mb-1" style={{ color: 'var(--gray-900)' }}>{stage.message}</p>
            {stage.voucher && (
              <p className="text-sm mb-2" style={{ color: 'var(--gray-500)' }}>
                {stage.voucher.title} · {stage.voucher.partnerName}
              </p>
            )}
            <button onClick={reset} className="w-full mt-4 py-3 rounded-xl font-semibold text-white" style={{ background: 'var(--green-800)' }}>
              Try again
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default RedeemVoucher;
