import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

export interface EditableOffer {
  id: number;
  title: string;
  description: string | null;
  credit_cost: string;
  stock: number | null;
  valid_days: number;
  partner_name: string | null;
  perk_type: 'partner_voucher';
  discount_percent: number | null;
}

export interface OfferChanges {
  title: string;
  description: string;
  creditCost: string;
  stock: string; // '' = unlimited
  validDays: string;
}

interface EditOfferModalProps {
  offer: EditableOffer;
  busy: boolean;
  onClose: () => void;
  onSave: (changes: OfferChanges) => void;
}

const fieldStyle: React.CSSProperties = {
  background: 'var(--gray-100)',
  border: '1px solid var(--gray-300)',
  borderRadius: '10px',
  color: 'var(--gray-900)',
};

const Field: React.FC<{ label: string; hint?: string; error?: string | null; children: React.ReactNode }> = ({ label, hint, error, children }) => (
  <div>
    <label className="block text-xs font-medium uppercase tracking-wider mb-1.5" style={{ color: 'var(--gray-500)', letterSpacing: '0.05em' }}>
      {label}
    </label>
    {children}
    {error ? (
      <p className="text-xs mt-1" style={{ color: 'var(--red)' }}>{error}</p>
    ) : hint ? (
      <p className="text-xs mt-1" style={{ color: 'var(--gray-500)' }}>{hint}</p>
    ) : null}
  </div>
);

/** Edit an existing Perk Shop offer's title, description, price, stock and validity. */
export const EditOfferModal: React.FC<EditOfferModalProps> = ({ offer, busy, onClose, onSave }) => {
  const [form, setForm] = useState<OfferChanges>({
    title: offer.title,
    description: offer.description ?? '',
    creditCost: String(parseFloat(offer.credit_cost)),
    stock: offer.stock === null ? '' : String(offer.stock),
    validDays: String(offer.valid_days),
  });
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const errors = {
    title: form.title.trim() ? null : 'Title is required',
    creditCost: parseFloat(form.creditCost) > 0 ? null : 'Enter a cost above 0',
    validDays: parseInt(form.validDays, 10) > 0 ? null : 'Must be at least 1 day',
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const set = (key: keyof OfferChanges) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [key]: e.target.value });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!hasErrors) onSave(form);
  };

  const inputClass = 'w-full px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-600';
  const subtitle = offer.partner_name;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(3px)' }}
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white p-6"
        style={{ borderRadius: 'var(--radius-lg)', boxShadow: '0 20px 50px rgba(0,0,0,0.2)' }}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between gap-4 mb-1">
          <h3 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--gray-900)' }}>Edit offer</h3>
          <button type="button" onClick={onClose} className="p-1 -m-1 rounded-full hover:bg-gray-100" aria-label="Close">
            <X className="w-5 h-5" style={{ color: 'var(--gray-500)' }} />
          </button>
        </div>
        {subtitle && <p className="text-sm mb-5" style={{ color: 'var(--gray-500)' }}>{subtitle}</p>}

        <div className="space-y-4 mb-6">
          <Field label="Title" error={submitted ? errors.title : null}>
            <input className={inputClass} style={fieldStyle} value={form.title} onChange={set('title')} autoFocus />
          </Field>
          <Field label="Description">
            <textarea className={inputClass} style={fieldStyle} rows={2} value={form.description} onChange={set('description')} />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Credits" error={submitted ? errors.creditCost : null}>
              <input className={inputClass} style={fieldStyle} type="number" step="0.5" min="0.5"
                value={form.creditCost} onChange={set('creditCost')} />
            </Field>
            <Field label="Stock" hint="Empty = unlimited">
              <input className={inputClass} style={fieldStyle} inputMode="numeric" placeholder="∞"
                value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value.replace(/\D/g, '') })} />
            </Field>
            <Field label="Valid days" error={submitted ? errors.validDays : null}>
              <input className={inputClass} style={fieldStyle} inputMode="numeric"
                value={form.validDays} onChange={(e) => setForm({ ...form, validDays: e.target.value.replace(/\D/g, '') })} />
            </Field>
          </div>
          <p className="text-xs" style={{ color: 'var(--gray-500)' }}>
            Price changes apply to new claims only. Rewards already claimed keep what was paid.
          </p>
        </div>

        <div className="flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 text-sm font-medium hover:bg-gray-50"
            style={{ border: '1px solid var(--gray-300)', borderRadius: '10px', color: 'var(--gray-700)' }}>
            Cancel
          </button>
          <button type="submit" disabled={busy || (submitted && hasErrors)}
            className="flex-1 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ background: 'var(--green-800)', borderRadius: '10px' }}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default EditOfferModal;
