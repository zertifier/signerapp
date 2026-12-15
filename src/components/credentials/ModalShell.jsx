import React from 'react';

// Josep's modal frame from b4290ec DidCredentialsView (styles.modalOverlay / modalContent /
// modalHeader / modalTitle / modalCloseBtn / modalBody / modalFooter), shared by the restored
// credential panels (P3a). Presentational only.
//
//   <ModalShell title="Verification Report" icon={<Award … />} onClose={…} footer={<button…/>}>
//     …body…
//   </ModalShell>
export default function ModalShell({
  title, subtitle, icon, onClose, footer, children,
  contentStyle, bodyStyle, closeOnOverlay = true, hideClose = false, headerIconBox = false, labelledBy
}) {
  return (
    <div style={modalStyles.modalOverlay} onClick={closeOnOverlay ? onClose : undefined}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        // Phones and tablets: the frame fits the screen and the body scrolls inside it.
        className="max-sm:!w-[calc(100vw-2rem)] max-sm:!max-w-[calc(100vw-2rem)] max-lg:!max-h-[90dvh]"
        style={{ ...modalStyles.modalContent, ...contentStyle }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="max-sm:!px-4 max-sm:!py-3 max-lg:gap-2" style={modalStyles.modalHeader}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
            {icon && headerIconBox && <div style={modalStyles.iconBox}>{icon}</div>}
            <div style={{ minWidth: 0 }}>
              <h3 id={labelledBy} className="max-sm:!text-[1.05rem]" style={{ ...modalStyles.modalTitle, margin: 0 }}>
                {icon && !headerIconBox && icon}
                {title}
              </h3>
              {subtitle && <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>{subtitle}</span>}
            </div>
          </div>
          {!hideClose && (
            <button type="button" className="btn-ghost" style={modalStyles.modalCloseBtn} onClick={onClose} aria-label="Close">×</button>
          )}
        </div>
        <div className="max-lg:min-h-0 max-lg:!max-h-none max-lg:flex-1 max-sm:!p-4" style={{ ...modalStyles.modalBody, ...bodyStyle }}>{children}</div>
        {footer && <div className="max-sm:flex-wrap max-sm:!px-4 max-sm:!py-3" style={modalStyles.modalFooter}>{footer}</div>}
      </div>
    </div>
  );
}

const modalStyles = {
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
  modalContent: {
    backgroundColor: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    width: '90%',
    maxWidth: '520px',
    boxShadow: 'var(--shadow-md)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  modalHeader: {
    padding: '1rem 1.5rem',
    borderBottom: '1px solid var(--border)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: '16px',
    fontWeight: 600,
    color: 'var(--text)',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
  },
  modalCloseBtn: {
    color: 'var(--text-muted)',
    fontSize: '1.4rem',
    padding: '0 0.45rem',
    lineHeight: 1,
  },
  modalBody: {
    padding: '1.5rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
    maxHeight: '400px',
    overflowY: 'auto',
    textAlign: 'left',
  },
  modalFooter: {
    padding: '0.85rem 1.5rem',
    borderTop: '1px solid var(--border)',
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '0.5rem',
    backgroundColor: 'var(--surface-subtle)',
  },
  // Kept for the callers that ask for it: a plain icon, no coloured tile.
  iconBox: {
    width: '32px',
    height: '32px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'var(--text-muted)',
    flexShrink: 0
  }
};
