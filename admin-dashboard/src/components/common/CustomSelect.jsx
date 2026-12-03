import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check } from 'lucide-react';

/**
 * Modern custom dropdown select component matching JesFi dashboard design.
 */
export default function CustomSelect({
  value,
  onChange,
  options = [],
  placeholder = 'Select an option',
  error = false,
  disabled = false,
  className = '',
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  const normalized = options.map((opt) =>
    typeof opt === 'string' ? { value: opt, label: opt } : opt
  );
  const selected = normalized.find((o) => o.value === value);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-xl border bg-white transition text-left ${
          disabled
            ? 'bg-gray-100 text-gray-400 cursor-not-allowed border-gray-200'
            : open
            ? 'border-[#171717] ring-2 ring-[#FFE500] text-[#171717]'
            : error
            ? 'border-[#E52222] text-[#171717]'
            : 'border-gray-200 text-[#171717] hover:border-gray-300'
        }`}
      >
        <span className={`truncate ${selected ? 'text-[#171717]' : 'text-gray-400'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          size={15}
          className={`shrink-0 text-gray-500 transition-transform duration-150 ${
            open ? 'rotate-180 text-[#171717]' : ''
          }`}
        />
      </button>

      {open && (
        <div className="absolute z-50 mt-1.5 w-full bg-white border border-gray-200 rounded-2xl shadow-xl py-1.5 max-h-60 overflow-y-auto">
          {normalized.length === 0 ? (
            <div className="px-3.5 py-2 text-xs text-gray-400">No options available</div>
          ) : (
            normalized.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 text-xs text-left transition ${
                    isSelected
                      ? 'bg-[#FFF9C4] text-[#171717] font-bold'
                      : 'text-gray-700 hover:bg-gray-50 font-medium'
                  }`}
                >
                  <div className="truncate">
                    <div className="truncate">{opt.label}</div>
                    {opt.subtitle && (
                      <div className="text-[10px] text-gray-400 truncate">{opt.subtitle}</div>
                    )}
                  </div>
                  {isSelected && <Check size={14} className="shrink-0 text-[#171717]" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
