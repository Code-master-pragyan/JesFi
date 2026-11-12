import React, { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import { ShoppingBag, Truck, FileText, CheckCircle, Clock, AlertTriangle, RefreshCw } from 'lucide-react';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/$/, '');
const SOCKET_URL = (import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000').replace(/\/$/, '');

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('jesfi_admin_token') || '');
  const [user, setUser] = useState(null);
  const [tab, setTab] = useState('orders'); // 'orders' | 'slips' | 'riders'
  const [orders, setOrders] = useState([]);
  const [slips, setSlips] = useState([]);
  const [riders, setRiders] = useState([]);
  const [email, setEmail] = useState('admin@jesfi.local');
  const [password, setPassword] = useState('ChangeMe_Admin_123!');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const headers = () => ({
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  });

  const api = async (endpoint, opts = {}) => {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      ...opts,
      headers: { ...headers(), ...(opts.headers || {}) }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Request failed');
    return data;
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });
      if (data.user.role !== 'admin') {
        throw new Error('Access denied: Admin credentials required.');
      }
      setToken(data.token);
      setUser(data.user);
      localStorage.setItem('jesfi_admin_token', data.token);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    setToken('');
    setUser(null);
    localStorage.removeItem('jesfi_admin_token');
  };

  const fetchData = async () => {
    if (!token) return;
    try {
      const [fetchedOrders, fetchedSlips, fetchedRiders] = await Promise.all([
        api('/orders'),
        api('/slips'),
        api('/auth/riders')
      ]);
      setOrders(fetchedOrders);
      setSlips(fetchedSlips);
      setRiders(fetchedRiders);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    if (!token) return;
    api('/auth/me').then(setUser).catch(logout);
    fetchData();

    const socket = io(SOCKET_URL);
    socket.on('orders:changed', fetchData);
    socket.on('slips:changed', fetchData);

    return () => socket.disconnect();
  }, [token]);

  const updateOrderStatus = async (orderId, status, riderId = null) => {
    try {
      await api(`/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, ...(riderId ? { riderId } : {}) })
      });
      fetchData();
    } catch (err) {
      alert(err.message);
    }
  };

  if (!token) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#151515] p-4">
        <div className="bg-white rounded-2xl p-8 max-w-md w-full shadow-2xl">
          <div className="flex items-center gap-3 mb-6">
            <span className="text-3xl">⚡</span>
            <div>
              <h1 className="text-2xl font-black text-black">JesFi Operations</h1>
              <p className="text-sm text-gray-500">Dark Store & Dispatch Console</p>
            </div>
          </div>
          {error && <div className="bg-red-50 text-red-600 p-3 rounded-lg text-sm mb-4">{error}</div>}
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-gray-700">Admin Email</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                className="w-full mt-1 px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-[#FFD21C] outline-none"
                required
              />
            </div>
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-gray-700">Password</label>
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="w-full mt-1 px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-[#FFD21C] outline-none"
                required
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-[#FFD21C] hover:bg-[#E5BD19] text-black font-extrabold py-3.5 rounded-xl transition duration-200"
            >
              {loading ? 'Authenticating...' : 'Sign In to Portal'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F6F8]">
      {/* Top Header */}
      <header className="bg-[#151515] text-white px-8 py-4 flex items-center justify-between sticky top-0 z-50 shadow-md">
        <div className="flex items-center gap-3">
          <span className="text-2xl text-[#FFD21C] font-black">JesFi ⚡ Dispatch</span>
          <span className="text-xs bg-gray-800 text-gray-300 px-2.5 py-1 rounded-full">Dark Store 01</span>
        </div>
        <div className="flex items-center gap-4">
          <button onClick={fetchData} className="p-2 hover:bg-gray-800 rounded-lg text-gray-300 transition">
            <RefreshCw size={18} />
          </button>
          <div className="text-right">
            <p className="text-sm font-bold">{user?.name}</p>
            <p className="text-xs text-gray-400 capitalize">{user?.role}</p>
          </div>
          <button onClick={logout} className="text-xs bg-red-600 hover:bg-red-700 px-3 py-1.5 rounded-lg font-bold">
            Logout
          </button>
        </div>
      </header>

      {/* Main Container */}
      <div className="max-w-7xl mx-auto px-6 py-8">
        {/* Navigation Tabs */}
        <div className="flex gap-3 mb-8">
          {[
            { id: 'orders', label: `Live Orders (${orders.length})`, icon: ShoppingBag },
            { id: 'slips', label: `Shopping Slips (${slips.length})`, icon: FileText },
            { id: 'riders', label: `Active Fleet (${riders.length})`, icon: Truck }
          ].map(t => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-2 px-5 py-3 rounded-xl font-bold text-sm transition ${
                  tab === t.id
                    ? 'bg-[#151515] text-[#FFD21C] shadow-lg'
                    : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200'
                }`}
              >
                <Icon size={18} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab 1: Orders Grid */}
        {tab === 'orders' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {orders.map(order => (
              <div key={order._id} className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-mono font-bold text-gray-500">#{order._id.slice(-6).toUpperCase()}</span>
                    <span className={`text-xs px-2.5 py-1 rounded-full font-extrabold uppercase ${
                      order.status === 'delivered' ? 'bg-green-100 text-green-700' :
                      order.status === 'out_for_delivery' ? 'bg-amber-100 text-amber-800' :
                      'bg-yellow-100 text-yellow-800'
                    }`}>
                      {order.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <h3 className="font-extrabold text-lg text-black">{order.customerName}</h3>
                  <p className="text-sm text-gray-500 mb-2">{order.phone}</p>
                  <p className="text-xs text-gray-700 bg-gray-50 p-2.5 rounded-lg border border-gray-100 mb-4">{order.address}</p>

                  <div className="border-t border-gray-100 pt-3 mb-4">
                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Items</p>
                    <div className="space-y-1">
                      {order.items.map((it, idx) => (
                        <div key={idx} className="flex justify-between text-xs text-gray-700">
                          <span>{it.name} × {it.quantity}</span>
                          <span className="font-semibold">₹{it.price * it.quantity}</span>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-between text-sm font-black text-black pt-2 mt-2 border-t border-gray-100">
                      <span>Total Amount:</span>
                      <span>₹{order.totalAmount}</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-gray-100">
                  {order.status === 'placed' && (
                    <button
                      onClick={() => updateOrderStatus(order._id, 'confirmed')}
                      className="w-full bg-[#151515] text-[#FFD21C] py-2 rounded-xl text-xs font-bold hover:bg-black transition"
                    >
                      Confirm Order
                    </button>
                  )}
                  {order.status === 'confirmed' && (
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-gray-600">Assign Delivery Partner:</p>
                      <select
                        onChange={(e) => {
                          if (e.target.value) updateOrderStatus(order._id, 'assigned', e.target.value);
                        }}
                        defaultValue=""
                        className="w-full text-xs p-2 border border-gray-300 rounded-lg bg-white"
                      >
                        <option value="" disabled>Select active rider...</option>
                        {riders.map(r => (
                          <option key={r._id} value={r._id}>{r.name} ({r.phone})</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {order.status === 'assigned' && (
                    <p className="text-xs text-amber-700 font-semibold bg-amber-50 p-2 rounded-lg">
                      Assigned to {order.rider?.name || 'Rider'}. Awaiting acceptance.
                    </p>
                  )}
                  {order.status === 'out_for_delivery' && (
                    <p className="text-xs text-green-700 font-semibold bg-green-50 p-2 rounded-lg">
                      Rider is in transit with live GPS active.
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Tab 2: Shopping Slips */}
        {tab === 'slips' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {slips.length === 0 ? (
              <div className="col-span-full bg-white rounded-2xl p-12 text-center text-gray-400">
                <FileText size={48} className="mx-auto mb-3 opacity-30" />
                <p className="font-bold">No customer shopping slips pending.</p>
              </div>
            ) : (
              slips.map(slip => (
                <div key={slip._id} className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm">
                  <div className="flex justify-between items-center mb-3">
                    <span className="text-xs font-mono font-bold text-gray-500">#{slip._id.slice(-6).toUpperCase()}</span>
                    <span className="text-xs px-2.5 py-1 rounded-full font-bold uppercase bg-blue-100 text-blue-800">
                      {slip.status}
                    </span>
                  </div>
                  <h3 className="font-bold text-black">{slip.customerName}</h3>
                  <p className="text-xs text-gray-500 mb-3">{slip.phone}</p>
                  {slip.imageUrl && (
                    <img
                      src={slip.imageUrl}
                      alt="Customer Slip"
                      className="w-full h-48 object-cover rounded-xl mb-3 border border-gray-100"
                    />
                  )}
                  <p className="text-xs text-gray-600 bg-gray-50 p-2 rounded-lg mb-3">
                    <strong>Address:</strong> {slip.deliveryAddress?.address}
                  </p>
                  {slip.status === 'submitted' && (
                    <button
                      onClick={() => {
                        const name = prompt('Item name:');
                        const price = prompt('Price (₹):');
                        if (name && price) {
                          api(`/slips/${slip._id}/quote`, {
                            method: 'PATCH',
                            body: JSON.stringify({ quotedItems: [{ name, price: Number(price), quantity: 1 }] })
                          }).then(fetchData);
                        }
                      }}
                      className="w-full bg-[#FFD21C] text-black font-extrabold py-2 rounded-xl text-xs hover:bg-[#E5BD19] transition"
                    >
                      Digitize & Send Quotation
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 3: Active Fleet */}
        {tab === 'riders' && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#151515] text-white text-xs uppercase font-bold">
                <tr>
                  <th className="p-4">Rider Name</th>
                  <th className="p-4">Phone</th>
                  <th className="p-4">Status</th>
                  <th className="p-4">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {riders.map(r => (
                  <tr key={r._id} className="hover:bg-gray-50">
                    <td className="p-4 font-bold">{r.name}</td>
                    <td className="p-4 text-gray-600">{r.phone}</td>
                    <td className="p-4">
                      <span className="text-xs px-2.5 py-1 rounded-full font-bold bg-green-100 text-green-800">
                        Active & Available
                      </span>
                    </td>
                    <td className="p-4 uppercase text-xs font-semibold text-gray-400">{r.role}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

