import React from 'react';
import { Calendar } from 'lucide-react';
import {
  getTodayIstDateStr,
  getYesterdayIstDateStr,
  formatDateDisplayLabel
} from '../../utils/dateUtils';

export default function RiderDateFilterBar({ selectedDate, onChangeDate }) {
  const todayStr = getTodayIstDateStr();
  const yesterdayStr = getYesterdayIstDateStr();

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
      <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
        <Calendar size={15} className="text-amber-600 shrink-0" />
        <span>Delivery KM Date:</span>
        <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-extrabold">
          {formatDateDisplayLabel(selectedDate)}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onChangeDate(todayStr)}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
            selectedDate === todayStr
              ? 'bg-[#FFE500] border-amber-400 text-[#171717] shadow-2xs'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
          }`}
        >
          Today
        </button>

        <button
          type="button"
          onClick={() => onChangeDate(yesterdayStr)}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
            selectedDate === yesterdayStr
              ? 'bg-[#FFE500] border-amber-400 text-[#171717] shadow-2xs'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
          }`}
        >
          Yesterday
        </button>

        <input
          type="date"
          value={selectedDate}
          max={todayStr}
          onChange={(e) => {
            if (e.target.value) onChangeDate(e.target.value);
          }}
          aria-label="Select custom delivery KM date"
          className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-white border border-slate-200 text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
        />
      </div>
    </div>
  );
}
