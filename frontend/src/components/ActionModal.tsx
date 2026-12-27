import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

export interface ActionModalOptions {
  title: string;
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button for destructive actions */
  danger?: boolean;
  /** Show a text field; the promise resolves with its value */
  input?: {
    label: string;
    initialValue?: string;
    placeholder?: string;
    hint?: string;
    type?: 'text' | 'number' | 'password';
    inputMode?: 'numeric' | 'text';
    /** Strip anything that isn't a digit as the user types */
    digitsOnly?: boolean;
    maxLength?: number;
    /** Return an error message to block confirming, or null if valid */
    validate?: (value: string) => string | null;
  };
}

export const ActionModalView: React.FC<{ options: ActionModalOptions; onClose: (value: string | null) => void }> = ({
  options,
  onClose,
}) => {
  const { title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger, input } = options;
  const [value, setValue] = useState(input?.initialValue ?? '');
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const error = input?.validate ? input.validate(value) : null;

  // Keep the latest onClose without re-running the mount effect each render
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (error) return;
    onClose(input ? value.trim() : '');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(3px)' }}
      onClick={() => onClose(null)}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-white p-6"
        style={{ borderRadius: 'var(--radius-lg)', boxShadow: '0 20px 50px rgba(0,0,0,0.2)' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="action-modal-title"
      >
        <div className="flex items-start justify-between gap-4 mb-2">
          <h3 id="action-modal-title" className="text-lg font-semibold tracking-tight" style={{ color: 'var(--gray-900)' }}>
            {title}
          </h3>
          <button
            type="button"
            onClick={() => onClose(null)}
            className="p-1 -m-1 rounded-full hover:bg-gray-100"
            aria-label="Close"
          >
            <X className="w-5 h-5" style={{ color: 'var(--gray-500)' }} />
          </button>
        </div>

        {message && (
          <div className="text-sm mb-4" style={{ color: 'var(--gray-500)' }}>
            {message}
          </div>
        )}

        {input && (
          <div className="mb-5">
            <label className="block text-xs font-medium uppercase tracking-wider mb-2" style={{ color: 'var(--gray-500)', letterSpacing: '0.05em' }}>
              {input.label}
            </label>
            <input
              ref={inputRef}
              type={input.type ?? 'text'}
              inputMode={input.inputMode}
              maxLength={input.maxLength}
              placeholder={input.placeholder}
              value={value}
              onChange={(e) => setValue(input.digitsOnly ? e.target.value.replace(/\D/g, '') : e.target.value)}
              onBlur={() => setTouched(true)}
              className="w-full px-4 py-3 text-lg font-semibold focus:outline-none focus:ring-2 focus:ring-green-600"
              style={{
                background: 'var(--gray-100)',
                border: `1px solid ${touched && error ? 'var(--red)' : 'var(--gray-300)'}`,
                borderRadius: 'var(--radius-lg)',
                color: 'var(--gray-900)',
              }}
            />
            {touched && error ? (
              <p className="text-xs mt-1.5" style={{ color: 'var(--red)' }}>{error}</p>
            ) : input.hint ? (
              <p className="text-xs mt-1.5" style={{ color: 'var(--gray-500)' }}>{input.hint}</p>
            ) : null}
          </div>
        )}

        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => onClose(null)}
            className="flex-1 py-2.5 text-sm font-medium hover:bg-gray-50"
            style={{ border: '1px solid var(--gray-300)', borderRadius: '10px', color: 'var(--gray-700)' }}
          >
            {cancelLabel}
          </button>
          <button
            type="submit"
            disabled={touched && !!error}
            className="flex-1 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ background: danger ? 'var(--red)' : 'var(--green-800)', borderRadius: '10px' }}
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};

export default ActionModalView;
