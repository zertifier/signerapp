// Bridge between runTx and the TxConfirmModal (I9): runTx asks for a confirmation, the mounted
// <TxConfirmHost /> (src/components/common/TxConfirmModal.jsx) shows the modal and answers. If no
// host is mounted, a standalone one is mounted on document.body, so a chain write can never
// skip the modal. Without a DOM (tests) and without a presenter, the answer is "rejected".
// Owner: F2 (§3.3).

let presenter = null;

/**
 * Registers the function that shows the modal: (details) => Promise<boolean>. Returns the function
 * that unregisters it. The last registered presenter wins.
 */
export function setTxConfirmPresenter(fn) {
  presenter = typeof fn === 'function' ? fn : null;
  const mine = presenter;
  return () => {
    if (presenter === mine) presenter = null;
  };
}

export function hasTxConfirmPresenter() {
  return presenter !== null;
}

let standalone = null;

async function mountStandalone() {
  if (typeof document === 'undefined' || !document.body) return;
  if (!standalone) {
    standalone = (async () => {
      const [{ createElement }, { createRoot }, { default: TxConfirmModal }] = await Promise.all([
        import('react'),
        import('react-dom/client'),
        import('../components/common/TxConfirmModal.jsx')
      ]);
      const host = document.createElement('div');
      host.setAttribute('data-tx-confirm-host', 'standalone');
      document.body.appendChild(host);
      const root = createRoot(host);
      let busy = false;
      return (details) => new Promise((resolve) => {
        if (busy) {
          resolve(false);
          return;
        }
        busy = true;
        const answer = (ok) => {
          busy = false;
          root.render(null);
          resolve(Boolean(ok));
        };
        root.render(createElement(TxConfirmModal, { details, onConfirm: () => answer(true), onCancel: () => answer(false) }));
      });
    })();
  }
  const fn = await standalone;
  if (!presenter) presenter = fn;
}

/** Shows the modal with `details`; resolves true only when the user pressed Confirm. */
export async function confirmTx(details) {
  if (!presenter) await mountStandalone();
  if (!presenter) return false;
  try {
    return (await presenter(details)) === true;
  } catch {
    return false;
  }
}
