import React from 'react';
import { PackageOpen } from 'lucide-react';

export default function EmptyState({
  icon: Icon = PackageOpen,
  title = 'No items found',
  description = 'There are currently no items to display.',
  action = null
}) {
  return (
    <div className="bg-white rounded-2xl border border-dashed border-[#E5E7EB] p-12 text-center">
      <div className="w-12 h-12 bg-[#F3F4F6] text-gray-400 rounded-2xl flex items-center justify-center mx-auto mb-4">
        <Icon size={24} />
      </div>
      <h3 className="text-base font-bold text-[#171717] mb-1">{title}</h3>
      <p className="text-xs text-gray-500 max-w-sm mx-auto mb-6">{description}</p>
      {action && <div>{action}</div>}
    </div>
  );
}
