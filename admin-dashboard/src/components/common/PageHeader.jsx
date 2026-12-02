import React from 'react';

export default function PageHeader({ title, subtitle, action, badge }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-4 sm:mb-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <h1 className="text-xl sm:text-2xl font-black text-[#171717] tracking-tight truncate max-w-full">{title}</h1>
          {badge && <div className="shrink-0">{badge}</div>}
        </div>
        {subtitle && <p className="text-xs sm:text-sm text-gray-500 mt-0.5 sm:mt-1">{subtitle}</p>}
      </div>
      {action && <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">{action}</div>}
    </div>
  );
}
