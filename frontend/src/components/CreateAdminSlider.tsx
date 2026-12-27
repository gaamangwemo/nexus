import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Shield, Check } from 'lucide-react';

interface CreateAdminSliderProps {
  /** Resolve true on success so the form resets, false to stay on the last step */
  onSubmit: (username: string, password: string) => Promise<boolean>;
}

type FieldKey = 'username' | 'password' | 'confirm';

interface Step {
  key: FieldKey;
  label: string;
  placeholder: string;
  type: 'text' | 'password';
  autoComplete: string;
  validate: (values: Record<FieldKey, string>) => string | null;
}

const STEPS: Step[] = [
  {
    key: 'username',
    label: 'Admin username',
    placeholder: 'e.g. jane.admin',
    type: 'text',
    autoComplete: 'off',
    validate: (v) => (v.username.trim().length >= 3 ? null : 'At least 3 characters'),
  },
  {
    key: 'password',
    label: 'Password',
    placeholder: 'Min 6 characters',
    type: 'password',
    autoComplete: 'new-password',
    validate: (v) => (v.password.length >= 6 ? null : 'At least 6 characters'),
  },
  {
    key: 'confirm',
    label: 'Confirm password',
    placeholder: 'Type the password again',
    type: 'password',
    autoComplete: 'new-password',
    validate: (v) => (v.confirm && v.confirm === v.password ? null : 'Passwords must match'),
  },
];

/**
 * One-field-at-a-time slider for creating an admin account. Each field slides
 * in only after the previous one is valid.
 */
export const CreateAdminSlider: React.FC<CreateAdminSliderProps> = ({ onSubmit }) => {
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<Record<FieldKey, string>>({ username: '', password: '', confirm: '' });
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const current = STEPS[step];
  const error = current.validate(values);
  const isLast = step === STEPS.length - 1;

  // Focus the visible field once it has slid into view
  useEffect(() => {
    const t = setTimeout(() => inputRefs.current[step]?.focus(), 320);
    return () => clearTimeout(t);
  }, [step]);

  const next = async () => {
    setTouched(true);
    if (error) return;
    if (!isLast) {
      setStep(step + 1);
      setTouched(false);
      return;
    }
    setSubmitting(true);
    const ok = await onSubmit(values.username.trim(), values.password);
    setSubmitting(false);
    if (ok) {
      setValues({ username: '', password: '', confirm: '' });
      setStep(0);
      setTouched(false);
    }
  };

  const back = () => {
    setTouched(false);
    // Re-confirm if the password is being changed
    if (step === 2) setValues((v) => ({ ...v, confirm: '' }));
    setStep(Math.max(0, step - 1));
  };

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); next(); }}
      className="max-w-md"
    >
      {/* Progress */}
      <div className="flex items-center gap-2 mb-5">
        {STEPS.map((s, i) => (
          <div key={s.key} className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--gray-300)' }}>
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: i <= step ? '100%' : '0%', background: 'var(--green-800)' }}
            />
          </div>
        ))}
      </div>
      <p className="text-xs font-medium uppercase tracking-wider mb-3" style={{ color: 'var(--gray-500)', letterSpacing: '0.05em' }}>
        Step {step + 1} of {STEPS.length}
      </p>

      {/* Sliding track: only the active field is in view */}
      <div className="overflow-hidden">
        <div
          className="flex transition-transform duration-300 ease-out"
          style={{ width: `${STEPS.length * 100}%`, transform: `translateX(-${(step * 100) / STEPS.length}%)` }}
        >
          {STEPS.map((s, i) => (
            <div key={s.key} className="px-0.5" style={{ width: `${100 / STEPS.length}%` }} aria-hidden={i !== step}>
              <label htmlFor={`create-admin-${s.key}`} className="block text-sm font-medium mb-2" style={{ color: 'var(--gray-700)' }}>
                {s.label}
              </label>
              <input
                id={`create-admin-${s.key}`}
                ref={(el) => { inputRefs.current[i] = el; }}
                type={s.type}
                autoComplete={s.autoComplete}
                tabIndex={i === step ? 0 : -1}
                value={values[s.key]}
                onChange={(e) => setValues({ ...values, [s.key]: e.target.value })}
                placeholder={s.placeholder}
                className="w-full px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-green-600"
                style={{
                  background: 'var(--gray-100)',
                  border: `1px solid ${touched && i === step && error ? 'var(--red)' : 'var(--gray-300)'}`,
                  borderRadius: 'var(--radius-lg)',
                  color: 'var(--gray-900)',
                }}
              />
              <p className="text-xs mt-1.5 h-4" style={{ color: touched && i === step && error ? 'var(--red)' : 'var(--gray-500)' }}>
                {i === step && touched && error ? error : i === step ? 'Press Enter to continue' : ''}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Completed steps summary */}
      {step > 0 && (
        <p className="text-xs flex items-center gap-1.5 mt-2" style={{ color: 'var(--gray-500)' }}>
          <Check className="w-3.5 h-3.5" style={{ color: 'var(--green-800)' }} />
          Username: <strong style={{ color: 'var(--gray-900)' }}>{values.username.trim()}</strong>
          {step > 1 && <> · Password set</>}
        </p>
      )}

      <div className="flex items-center gap-3 mt-5">
        {step > 0 && (
          <button
            type="button"
            onClick={back}
            disabled={submitting}
            className="px-4 py-3 rounded-lg font-medium flex items-center gap-2 hover:bg-gray-50 disabled:opacity-50"
            style={{ border: '1px solid var(--gray-300)', color: 'var(--gray-700)' }}
          >
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
        )}
        <button
          type="submit"
          disabled={!!error || submitting}
          className="px-6 py-3 rounded-lg font-medium flex items-center gap-2 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
          style={{ background: 'var(--green-800)', color: 'var(--white)' }}
        >
          {isLast ? (
            <>
              <Shield className="w-5 h-5" />
              {submitting ? 'Creating…' : 'Create Admin Account'}
            </>
          ) : (
            <>
              Next <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>
    </form>
  );
};

export default CreateAdminSlider;
