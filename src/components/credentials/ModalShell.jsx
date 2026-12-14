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
              {subtitle && <span style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))' }}>{subtitle}</span>}
            </div>
          </div>
          {!hideClose && (
            <button type="button" style={modalStyles.modalCloseBtn} onClick={onClose} aria-label="Close">×</button>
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
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    backdropFilter: 'blur(8px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
  modalContent: {
    backgroundColor: 'hsl(var(--bg-card))',
    border: '1px solid var(--border-color)',
    borderRadius: '16px',
    width: '90%',
    maxWidth: '520px',
    boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5), 0 0 25px rgba(139, 92, 246, 0.15)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  modalHeader: {
    padding: '1.25rem 1.5rem',
    borderBottom: '1px solid var(--border-color)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: '1.15rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-primary))',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    fontFamily: 'var(--font-display)',
  },
  modalCloseBtn: {
    background: 'none',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    fontSize: '1.5rem',
    cursor: 'pointer',
    padding: 0,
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
    padding: '1rem 1.5rem',
    borderTop: '1px solid var(--border-color)',
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '0.5rem',
    backgroundColor: 'var(--bg-card-subtle)',
  },
  iconBox: {
    width: '36px',
    height: '36px',
    borderRadius: '8px',
    background: 'rgba(2, 132, 199, 0.12)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: '1px solid rgba(2, 132, 199, 0.25)',
    flexShrink: 0
  }
};
