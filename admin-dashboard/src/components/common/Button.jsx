import React from 'react';

const VARIANTS = {
  primary: 'bg-[#FFE500] hover:bg-[#ebd300] text-[#171717] font-extrabold shadow-sm',
  secondary: 'bg-white hover:bg-gray-50 text-[#171717] border border-[#E5E7EB] font-bold',
  outline: 'bg-transparent border border-gray-300 hover:bg-gray-50 text-gray-800 font-bold',
  danger: 'bg-[#E52222] hover:bg-[#c91a1a] text-white font-bold',
  ghost: 'bg-transparent hover:bg-gray-100 text-gray-700 font-medium'
};

const SIZES = {
  sm: 'px-3 py-1.5 text-xs rounded-lg',
  md: 'px-4 py-2.5 text-sm rounded-xl',
  lg: 'px-6 py-3.5 text-base rounded-xl'
};

export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  type = 'button',
  disabled = false,
  loading = false,
  onClick,
  className = '',
  icon: Icon = null
}) {
  const variantClass = VARIANTS[variant] || VARIANTS.primary;
  const sizeClass = SIZES[size] || SIZES.md;

  return (
    <button
      type={type}
      disabled={disabled || loading}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 transition duration-150 disabled:opacity-50 disabled:cursor-not-allowed ${variantClass} ${sizeClass} ${className}`}
    >
      {loading ? (
        <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
      ) : Icon ? (
        <Icon size={16} />
      ) : null}
      {children}
    </button>
  );
}
