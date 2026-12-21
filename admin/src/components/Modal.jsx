import React, { useEffect } from 'react';

export default function Modal({ isOpen, onClose, title, children, footer, maxWidth = '640px' }) {
  useEffect(() => {
    if (!isOpen || typeof onClose !== 'function') return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        const overlays = document.querySelectorAll('.sp-modal-overlay');
        if (overlays.length && overlays[overlays.length - 1] !== e.target.closest?.('.sp-modal-overlay')) {
          // Only let the topmost modal react if multiple overlays are mounted
          const last = overlays[overlays.length - 1];
          if (last && !last.dataset.spModalClosing) {
            return;
          }
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="sp-modal-overlay" role="dialog" aria-modal="true" aria-label={title || 'Dialog'} onClick={onClose}>
      <div
        className="sp-modal"
        style={{ maxWidth }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sp-modal-header">
          <h3 className="sp-modal-title">{title}</h3>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#666' }}
          >
            &times;
          </button>
        </div>
        <div className="sp-modal-body">
          {children}
        </div>
        {footer && (
          <div className="sp-modal-footer">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
