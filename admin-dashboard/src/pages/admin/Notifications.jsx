import React, { useEffect, useState } from 'react';
import { Bell, Send, CheckCircle2, AlertCircle, Smartphone, Clock, X, Image as ImageIcon, Trash2 } from 'lucide-react';
import {
  sendAdminBroadcastNotification,
  getAdminBroadcastHistory
} from '../../api/admin';

const TARGET_SCREENS = [
  { value: 'Home', label: 'Home Screen (Default)' },
  { value: 'Orders', label: 'My Orders' },
  { value: 'Notifications', label: 'Notifications Inbox' },
  { value: 'Category', label: 'Category / Offers' },
  { value: 'Product', label: 'Specific Product' }
];

export default function AdminNotifications() {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [screen, setScreen] = useState('Home');
  const [targetDetail, setTargetDetail] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState('');

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const fetchHistory = async () => {
    setLoadingHistory(true);
    try {
      const res = await getAdminBroadcastHistory({ limit: 15 });
      setHistory(Array.isArray(res?.broadcasts) ? res.broadcasts : []);
    } catch {
      setHistory([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const handleOpenConfirm = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (!title.trim() || !message.trim()) {
      setFeedback({ type: 'error', text: 'Please enter both a notification title and message.' });
      return;
    }
    setConfirmOpen(true);
  };

  const handleImageSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setImageFile(file);
    setImagePreviewUrl(URL.createObjectURL(file));
  };

  const handleClearImage = () => {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setImageFile(null);
    setImagePreviewUrl('');
  };

  const handleConfirmSend = async () => {
    setSending(true);
    setFeedback(null);
    try {
      let payload;
      if (imageFile) {
        const fd = new FormData();
        fd.append('title', title.trim());
        fd.append('message', message.trim());
        fd.append('screen', screen);
        if (screen === 'Product' && targetDetail.trim()) fd.append('productId', targetDetail.trim());
        if (screen === 'Category' && targetDetail.trim()) fd.append('category', targetDetail.trim());
        if (targetDetail.trim()) fd.append('route', targetDetail.trim());
        fd.append('image', imageFile);
        payload = fd;
      } else {
        payload = {
          title: title.trim(),
          message: message.trim(),
          screen,
          ...(screen === 'Product' && targetDetail.trim() ? { productId: targetDetail.trim() } : {}),
          ...(screen === 'Category' && targetDetail.trim() ? { category: targetDetail.trim() } : {}),
          ...(targetDetail.trim() ? { route: targetDetail.trim() } : {})
        };
      }

      const res = await sendAdminBroadcastNotification(payload);
      const stats = res?.data || {};
      setConfirmOpen(false);
      setTitle('');
      setMessage('');
      setTargetDetail('');
      setScreen('Home');
      handleClearImage();
      setFeedback({
        type: 'success',
        text: `Broadcast sent! Reached ${stats.sent ?? 0} device(s) across ${stats.targetedCustomers ?? 0} customer account(s).`
      });
      fetchHistory();
    } catch (err) {
      setConfirmOpen(false);
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to send broadcast notification.'
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-xl md:text-2xl font-extrabold text-slate-900 flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-[#FFE500] text-slate-900">
              <Bell size={20} />
            </span>
            Customer Push Notifications
          </h1>
          <p className="text-xs md:text-sm text-slate-500 mt-1">
            Broadcast announcements, flash offers, and updates to all active JesFi customers.
          </p>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-start gap-3 p-4 rounded-xl border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 size={18} className="text-emerald-600 mt-0.5 shrink-0" />
          ) : (
            <AlertCircle size={18} className="text-red-600 mt-0.5 shrink-0" />
          )}
          <span className="text-sm font-medium flex-1">{feedback.text}</span>
          <button onClick={() => setFeedback(null)} className="text-slate-400 hover:text-slate-600">
            <X size={16} />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Broadcast Composer */}
        <form
          onSubmit={handleOpenConfirm}
          className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 md:p-6 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900">Compose Broadcast</h2>
            <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">
              All Customers
            </span>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                Notification Title *
              </label>
              <span className="text-[11px] text-slate-400">{title.length}/80</span>
            </div>
            <input
              type="text"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Fresh Mangoes Back in Stock!"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFE500] focus:border-slate-900"
              required
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                Message *
              </label>
              <span className="text-[11px] text-slate-400">{message.length}/240</span>
            </div>
            <textarea
              rows={4}
              maxLength={240}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="e.g. Order farm-fresh groceries delivered to your doorstep in minutes."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFE500] focus:border-slate-900 resize-none"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                Tap Destination Screen
              </label>
              <select
                value={screen}
                onChange={(e) => setScreen(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              >
                {TARGET_SCREENS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                Optional Target ID / Route
              </label>
              <input
                type="text"
                value={targetDetail}
                onChange={(e) => setTargetDetail(e.target.value)}
                placeholder={screen === 'Product' ? 'Product ID' : screen === 'Category' ? 'Category name' : 'Optional route / slug'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
              />
            </div>
          </div>

          {/* Optional Banner Image Upload */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
              Optional Banner Photo (Shown in Push Banner Only)
            </label>
            {imagePreviewUrl ? (
              <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                <img src={imagePreviewUrl} alt="Banner preview" className="w-full h-36 object-cover" />
                <button
                  type="button"
                  onClick={handleClearImage}
                  className="absolute top-2 right-2 p-1.5 rounded-lg bg-slate-900/80 text-white hover:bg-red-600 transition"
                  title="Remove image"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer text-xs font-semibold text-slate-600 transition">
                <ImageIcon size={16} />
                <span>Upload Banner Photo (JPG / PNG)</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageSelect}
                  className="hidden"
                />
              </label>
            )}
          </div>

          <p className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-100">
            This will send an Expo push notification to <strong>all active customers</strong> with registered devices and add it to their in-app notifications feed.
          </p>

          <button
            type="submit"
            disabled={sending}
            className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
          >
            <Send size={16} />
            Review & Send Broadcast
          </button>
        </form>

        {/* Right: Live Preview + Recent Broadcasts */}
        <div className="lg:col-span-5 space-y-6">
          {/* Live Mobile Preview */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">
              <Smartphone size={14} />
              Live Notification Preview
            </div>

            <div className="bg-slate-900 rounded-2xl p-4 text-white">
              <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-md bg-[#FFE500] text-slate-900 font-black flex items-center justify-center text-[10px]">
                    J
                  </span>
                  <span className="font-bold text-slate-200">JesFi</span>
                </div>
                <span>now</span>
              </div>
              <div className="font-bold text-sm text-white leading-snug">
                {title.trim() || 'Your notification title'}
              </div>
              <div className="text-xs text-slate-300 mt-1 leading-relaxed">
                {message.trim() || 'Your promotional or announcement message will appear here on customer phones.'}
              </div>
              {imagePreviewUrl && (
                <img
                  src={imagePreviewUrl}
                  alt="Notification banner preview"
                  className="w-full h-32 object-cover rounded-xl mt-2.5"
                />
              )}
              <div className="mt-2.5 pt-2 border-t border-slate-800 text-[10px] text-slate-400">
                Opens: <span className="text-[#FFE500] font-semibold">{screen}</span>
                {targetDetail.trim() ? ` (${targetDetail.trim()})` : ''}
              </div>
            </div>
          </div>

          {/* Recent Broadcasts */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Clock size={15} className="text-slate-400" />
                Recent Broadcasts
              </h3>
              <button
                type="button"
                onClick={fetchHistory}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900"
              >
                Refresh
              </button>
            </div>

            {loadingHistory ? (
              <div className="text-xs text-slate-400 py-6 text-center">Loading history...</div>
            ) : history.length === 0 ? (
              <div className="text-xs text-slate-400 py-6 text-center">No customer broadcasts sent yet.</div>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {history.map((item) => (
                  <div key={item._id} className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-xs text-slate-900">{item.title}</div>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {item.createdAt ? new Date(item.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2">{item.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Confirmation Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-extrabold text-slate-900">Confirm Customer Broadcast</h3>
            <p className="text-xs text-slate-600">
              You are about to send this push notification to <strong>all active JesFi customers</strong>. Please verify the message before sending:
            </p>
            <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 space-y-1">
              <div className="text-sm font-bold text-slate-900">{title.trim()}</div>
              <div className="text-xs text-slate-600">{message.trim()}</div>
              <div className="text-[11px] text-slate-400 pt-1">Destination: {screen}</div>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => setConfirmOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={handleConfirmSend}
                className="flex-1 py-2.5 rounded-xl bg-[#FFE500] hover:bg-amber-300 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {sending ? 'Sending...' : 'Confirm & Send'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
