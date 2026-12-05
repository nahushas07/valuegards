import React from 'react';
import { X } from 'lucide-react';

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-6 border-b border-[#34352F]">
    <div className="min-w-0">
      <h1
        className="text-2xl sm:text-[28px] font-semibold tracking-tight text-[#F3F0E8] leading-tight"
        style={{ fontFamily: 'var(--font-serif)' }}
      >
        {title}
      </h1>
      {subtitle && <p className="mt-1 text-sm text-[#A5A49A]">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
  </div>
);

export const Surface: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div className={`bg-[#20211E] border border-[#34352F] rounded-md ${className}`}>
    {children}
  </div>
);

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
    size?: 'sm' | 'md';
  }
> = ({ variant = 'secondary', size = 'md', className = '', type = 'button', ...props }) => {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium transition-colors duration-150 whitespace-nowrap shrink-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6A66A] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';
  const sizes = size === 'sm' ? 'px-3 py-1.5 text-xs min-h-[34px]' : 'px-4 py-2 text-sm min-h-[40px]';
  const variants = {
    primary: 'bg-[#C6A66A] text-[#111210] hover:bg-[#D8C69E] font-semibold',
    secondary: 'bg-[#272823] text-[#F3F0E8] border border-[#34352F] hover:border-[#C6A66A]/60',
    ghost: 'bg-transparent text-[#A5A49A] hover:text-[#F3F0E8] hover:bg-[#272823]',
    danger: 'bg-[#C77C75]/15 text-[#E4A7A1] border border-[#C77C75]/40 hover:bg-[#C77C75]/25',
  };
  return <button type={type} className={`${base} ${sizes} ${variants[variant]} ${className}`} {...props} />;
};

export const Field: React.FC<{
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}> = ({ label, hint, required, children }) => (
  <label className="block space-y-1.5">
    <span className="block text-xs font-medium text-[#A5A49A]">
      {label}
      {required && <span className="text-[#C6A66A] ml-0.5">*</span>}
    </span>
    {children}
    {hint && <span className="block text-xs text-[#77776F]">{hint}</span>}
  </label>
);

export const inputClass =
  'w-full bg-[#181916] border border-[#34352F] rounded px-3 py-2 text-sm text-[#F3F0E8] placeholder:text-[#77776F] focus:outline-none focus:border-[#C6A66A] transition-colors min-h-[40px]';

export const Modal: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}> = ({ open, title, onClose, children, maxWidthClass = 'max-w-lg' }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full ${maxWidthClass} bg-[#20211E] border border-[#34352F] rounded-md my-auto`}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#34352F]">
          <h2 className="text-base font-semibold text-[#F3F0E8]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 text-[#A5A49A] hover:text-[#F3F0E8] rounded hover:bg-[#272823] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ open, title, message, confirmLabel = 'Confirm', loading = false, onCancel, onConfirm }) => (
  <Modal open={open} title={title} onClose={onCancel} maxWidthClass="max-w-md">
    <p className="text-sm text-[#A5A49A] leading-relaxed">{message}</p>
    <div className="mt-6 flex items-center justify-end gap-2.5">
      <Button variant="secondary" onClick={onCancel} disabled={loading}>
        Cancel
      </Button>
      <Button variant="danger" onClick={onConfirm} disabled={loading}>
        {loading ? 'Processing...' : confirmLabel}
      </Button>
    </div>
  </Modal>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="py-12 px-6 text-center border border-dashed border-[#34352F] rounded-md bg-[#181916]/60">
    <p className="text-base font-medium text-[#F3F0E8]">{title}</p>
    <p className="mt-1.5 text-sm text-[#A5A49A] max-w-md mx-auto">{description}</p>
    {actionLabel && onAction && (
      <div className="mt-5">
        <Button variant="primary" onClick={onAction}>
          {actionLabel}
        </Button>
      </div>
    )}
  </div>
);

export const FeedbackBanner: React.FC<{
  type: 'success' | 'error' | 'info';
  message: string;
  onDismiss?: () => void;
}> = ({ type, message, onDismiss }) => {
  const styles =
    type === 'success'
      ? 'border-[#86A98B]/50 bg-[#86A98B]/10 text-[#C2DCC5]'
      : type === 'error'
        ? 'border-[#C77C75]/50 bg-[#C77C75]/10 text-[#E8B3AE]'
        : 'border-[#C6A66A]/50 bg-[#C6A66A]/10 text-[#D8C69E]';

  return (
    <div className={`flex items-center justify-between gap-3 px-4 py-3 rounded border text-sm ${styles}`}>
      <span>{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="text-current opacity-75 hover:opacity-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
