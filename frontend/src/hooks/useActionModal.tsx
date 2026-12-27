import React, { useCallback, useState } from 'react';
import { ActionModalView, type ActionModalOptions } from '../components/ActionModal';

interface PendingAction extends ActionModalOptions {
  resolve: (value: string | null) => void;
}

/**
 * Styled replacement for window.prompt / window.confirm.
 *
 *   const [modal, ask] = useActionModal();
 *   const value = await ask({ title: 'New stock', input: { label: 'Stock' } });
 *   // value is null when cancelled, '' when confirmed without an input
 *
 * Render {modal} once anywhere in the component.
 */
export function useActionModal(): [React.ReactNode, (options: ActionModalOptions) => Promise<string | null>] {
  const [pending, setPending] = useState<PendingAction | null>(null);

  const ask = useCallback(
    (options: ActionModalOptions) =>
      new Promise<string | null>((resolve) => setPending({ ...options, resolve })),
    []
  );

  const close = (value: string | null) => {
    pending?.resolve(value);
    setPending(null);
  };

  const modal = pending ? <ActionModalView key={pending.title} options={pending} onClose={close} /> : null;
  return [modal, ask];
}
