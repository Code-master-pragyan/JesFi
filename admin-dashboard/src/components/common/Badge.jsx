import React from 'react';

const VARIANTS = {
  primary: 'bg-amber-50 text-slate-900 border border-amber-300 font-extrabold',
  success: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  warning: 'bg-amber-50 text-amber-700 border border-amber-200',
  danger: 'bg-rose-50 text-rose-700 border border-rose-200',
  neutral: 'bg-slate-100 text-slate-700 border border-slate-200',
  info: 'bg-sky-50 text-sky-700 border border-sky-200',
  dark: 'bg-slate-900 text-white border border-slate-900'
};

export default function Badge({ children, variant = 'neutral', className = '' }) {
  const variantClass = VARIANTS[variant] || VARIANTS.neutral;
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide whitespace-nowrap leading-none select-none transition-colors ${variantClass} ${className}`}
    >
      {children}
    </span>
  );
}
