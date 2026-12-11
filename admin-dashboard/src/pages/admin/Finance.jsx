import React, { useState, useEffect } from 'react';
import {
  CreditCard,
  DollarSign,
  TrendingUp,
  ShieldCheck,
  RefreshCw,
  AlertCircle,
  Truck,
  Store,
  Building2,
  Calendar,
  CheckCircle,
  Clock,
  Info
} from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import { getAdminCodReconciliation, getAnalyticsOverview, getAdminTowns, getAdminShops } from '../../api/admin';

export default function AdminFinance() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Analytics Overview Data
  const [overview, setOverview] = useState(null);

  // COD Reconciliation Data
  const [codSummary, setCodSummary] = useState({});
  const [codOrders, setCodOrders] = useState([]);
  const [towns, setTowns] = useState([]);
  const [shops, setShops] = useState([]);

  // Filters & Pagination
  const [selectedTown, setSelectedTown] = useState('');
  const [selectedShop, setSelectedShop] = useState('');
  const [selectedDepositStatus, setSelectedDepositStatus] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const loadReferenceData = async () => {
    try {
      const [townsRes, shopsRes] = await Promise.all([
        getAdminTowns({ limit: 100 }),
        getAdminShops({ limit: 100 })
      ]);
      setTowns(townsRes.data || []);
      setShops(shopsRes.data || []);
    } catch {
      // Ignore
    }
  };

  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      const [overviewRes, codRes] = await Promise.all([
        getAnalyticsOverview().catch(() => null),
        getAdminCodReconciliation({
          town: selectedTown,
          shop: selectedShop,
          depositStatus: selectedDepositStatus,
          page,
          limit: 15
        }).catch(() => null)
      ]);

      if (overviewRes && overviewRes.success) {
        setOverview(overviewRes.data);
      }

      if (codRes && codRes.success) {
        setCodSummary(codRes.summary || {});
        setCodOrders(codRes.data || []);
        setTotalPages(codRes.pages || 1);
        setTotalCount(codRes.total || 0);
      }
    } catch (err) {
      setError(err.message || 'Failed to retrieve financial monitoring data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReferenceData();
  }, []);

  useEffect(() => {
    fetchData();
  }, [page, selectedTown, selectedShop, selectedDepositStatus]);

  const fin = overview?.financials || {};
  const cod = overview?.cod || codSummary;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform Financials & Settlements"
        subtitle="Gross revenue, merchant payouts, rider fees, and COD cash deposit monitoring"
        badge={<Badge variant="warning">P&L Monitoring</Badge>}
        action={
          <Button
            variant="outline"
            size="sm"
            icon={RefreshCw}
            onClick={fetchData}
            loading={loading}
          >
            Refresh
          </Button>
        }
      />

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center gap-3 text-red-700 text-sm">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* 1. Realized Platform Financials Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <Card className="bg-white p-4 sm:p-5">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Gross Order Value</p>
          <p className="font-mono text-xl sm:text-2xl font-black text-slate-900 mt-1">
            ₹{Number(fin.grossOrderValue || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 font-mono">
            Sales: ₹{Number(fin.grossSales || 0).toLocaleString('en-IN')}
          </p>
        </Card>

        <Card className="bg-white p-4 sm:p-5">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Realized Commission</p>
          <p className="font-mono text-xl sm:text-2xl font-black text-emerald-600 mt-1">
            ₹{Number(fin.realizedCommissionRevenue || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Delivered orders only
          </p>
        </Card>

        <Card className="bg-white p-4 sm:p-5">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Delivery Fees Collected</p>
          <p className="font-mono text-xl sm:text-2xl font-black text-blue-600 mt-1">
            ₹{Number(fin.deliveryFeeRevenue || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 font-mono">
            Payouts: ₹{Number(fin.riderPayoutTotal || 0).toLocaleString('en-IN')}
          </p>
        </Card>

        <Card className="bg-white p-4 sm:p-5">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Net Platform Margin</p>
          <p className="font-mono text-xl sm:text-2xl font-black text-slate-900 mt-1">
            ₹{Number(fin.netPlatformRevenue || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-emerald-600 font-semibold mt-1">
            Realized Contribution
          </p>
        </Card>
      </div>

      {/* 2. COD Cash Collection & Deposit Holdings */}
      <div>
        <h3 className="text-sm font-extrabold text-slate-900 mb-3 flex items-center gap-2">
          <ShieldCheck size={16} className="text-emerald-600" />
          <span>Cash on Delivery (COD) Reconciliation Pipeline</span>
        </h3>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <span className="text-[11px] font-bold text-slate-500 block uppercase tracking-wider">Total Collected</span>
            <span className="font-mono text-xl sm:text-2xl font-black text-slate-900 mt-1 block">
              ₹{Number(cod.totalCollectedCod || cod.totalCollected || codSummary.collectedAmount || 0).toLocaleString('en-IN')}
            </span>
            <span className="text-[11px] text-slate-400 mt-0.5 block">Customer handoffs complete</span>
          </div>

          <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-4 shadow-xs">
            <span className="text-[11px] font-bold text-amber-800 block uppercase tracking-wider">Held by Riders</span>
            <span className="font-mono text-xl sm:text-2xl font-black text-amber-950 mt-1 block">
              ₹{Number(cod.codHeldByRiders || cod.heldByRiders || codSummary.heldByRiderAmount || 0).toLocaleString('en-IN')}
            </span>
            <span className="text-[11px] text-amber-700 mt-0.5 block">Cash in physical transit</span>
          </div>

          <div className="bg-blue-50/70 border border-blue-200/80 rounded-2xl p-4 shadow-xs">
            <span className="text-[11px] font-bold text-blue-800 block uppercase tracking-wider">Deposited at Shops</span>
            <span className="font-mono text-xl sm:text-2xl font-black text-blue-950 mt-1 block">
              ₹{Number(cod.codDepositedAtShops || cod.depositedAtShops || codSummary.depositedAtShopAmount || 0).toLocaleString('en-IN')}
            </span>
            <span className="text-[11px] text-blue-700 mt-0.5 block">Merchant verified deposits</span>
          </div>

          <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-4 shadow-xs">
            <span className="text-[11px] font-bold text-emerald-800 block uppercase tracking-wider">Platform Settled</span>
            <span className="font-mono text-xl sm:text-2xl font-black text-emerald-950 mt-1 block">
              ₹{Number(cod.codSettled || cod.settled || codSummary.settledAmount || 0).toLocaleString('en-IN')}
            </span>
            <span className="text-[11px] text-emerald-700 mt-0.5 block">Reconciled to platform</span>
          </div>
        </div>
      </div>

      {/* Accounting Notice */}
      <div className="bg-gray-100/80 border border-gray-200 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-gray-600">
        <Info size={16} className="text-gray-500 shrink-0 mt-0.5" />
        <p>
          <span className="font-bold text-[#171717]">Accounting Principle:</span> Realized sales and platform commissions are recognized strictly upon order delivery (<code className="text-xs bg-gray-200 px-1 py-0.2 rounded font-mono">delivered</code>). In-flight and pending orders are not counted as platform profit. Cash settlements and rider payouts require physical merchant and bank reconciliation.
        </p>
      </div>

      {/* Filters for COD Orders */}
      <Card>
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2.5 flex-wrap w-full sm:w-auto">
            <select
              value={selectedTown}
              onChange={(e) => {
                setSelectedTown(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-gray-700"
            >
              <option value="">All Towns</option>
              {towns.map((t) => (
                <option key={t._id} value={t._id}>{t.name}</option>
              ))}
            </select>

            <select
              value={selectedShop}
              onChange={(e) => {
                setSelectedShop(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-gray-700"
            >
              <option value="">All Shops</option>
              {shops.map((s) => (
                <option key={s._id} value={s._id}>{s.name}</option>
              ))}
            </select>

            <select
              value={selectedDepositStatus}
              onChange={(e) => {
                setSelectedDepositStatus(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-gray-700"
            >
              <option value="">All Deposit States</option>
              <option value="held_by_rider">Held by Rider</option>
              <option value="deposited_at_shop">Deposited at Shop</option>
              <option value="settled">Settled</option>
            </select>
          </div>
        </div>
      </Card>

      {/* COD Orders Table & Mobile Cards */}
      <Card className="overflow-hidden p-0 bg-white">
        {/* Desktop Table View (>= 768px) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-500 tracking-wider">
                <th className="py-3.5 px-6">Order ID</th>
                <th className="py-3.5 px-6">Merchant Shop</th>
                <th className="py-3.5 px-6">Town</th>
                <th className="py-3.5 px-6">Rider</th>
                <th className="py-3.5 px-6">Order Amount</th>
                <th className="py-3.5 px-6 whitespace-nowrap min-w-[140px]">Payment Status</th>
                <th className="py-3.5 px-6 whitespace-nowrap min-w-[170px]">Deposit Status</th>
                <th className="py-3.5 px-6">Order Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {codOrders.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-12 text-center text-slate-400 font-semibold">
                    {loading ? 'Loading COD orders...' : 'No COD orders matching criteria.'}
                  </td>
                </tr>
              ) : (
                codOrders.map((o) => (
                  <tr key={o._id} className="hover:bg-slate-50/75 transition-colors">
                    <td className="py-4 px-6 font-mono font-extrabold text-slate-900">
                      #{String(o._id).slice(-6).toUpperCase()}
                    </td>
                    <td className="py-4 px-6 font-semibold text-slate-900">
                      {o.shop?.name || 'Shop'}
                    </td>
                    <td className="py-4 px-6 text-slate-600">
                      {o.town?.name || 'Town'}
                    </td>
                    <td className="py-4 px-6 text-slate-700 font-medium">
                      {o.rider?.name || '—'}
                    </td>
                    <td className="py-4 px-6 font-mono font-black text-sm text-slate-900">
                      ₹{o.totalAmount}
                    </td>
                    <td className="py-4 px-6 whitespace-nowrap min-w-[140px] align-middle">
                      <Badge variant={o.payment?.status === 'collected' ? 'success' : 'warning'}>
                        {String(o.payment?.status || 'pending').toUpperCase()}
                      </Badge>
                    </td>
                    <td className="py-4 px-6 whitespace-nowrap min-w-[170px] align-middle">
                      <Badge variant={
                        o.payment?.depositStatus === 'settled'
                          ? 'success'
                          : o.payment?.depositStatus === 'deposited_at_shop'
                          ? 'info'
                          : o.payment?.depositStatus === 'held_by_rider'
                          ? 'warning'
                          : 'neutral'
                      }>
                        {o.payment?.depositStatus === 'settled'
                          ? 'SETTLED'
                          : o.payment?.depositStatus === 'deposited_at_shop'
                          ? 'DEPOSITED AT SHOP'
                          : o.payment?.depositStatus === 'held_by_rider'
                          ? 'HELD BY RIDER'
                          : 'NOT COLLECTED'}
                      </Badge>
                    </td>
                    <td className="py-4 px-6 text-slate-400 text-[11px]">
                      {new Date(o.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Stacked Card View (< 768px) */}
        <div className="block md:hidden divide-y divide-slate-100">
          {codOrders.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs font-semibold">
              {loading ? 'Loading COD orders...' : 'No COD orders matching criteria.'}
            </div>
          ) : (
            codOrders.map((o) => (
              <div key={o._id} className="p-4 space-y-2.5 bg-white">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono font-black text-sm text-slate-900">
                      #{String(o._id).slice(-6).toUpperCase()}
                    </span>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {new Date(o.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                      o.payment?.status === 'collected'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}>
                      {String(o.payment?.status || 'pending').toUpperCase()}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                      o.payment?.depositStatus === 'settled'
                        ? 'bg-emerald-100 text-emerald-800'
                        : o.payment?.depositStatus === 'deposited_at_shop'
                        ? 'bg-blue-100 text-blue-800'
                        : o.payment?.depositStatus === 'held_by_rider'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-100 text-slate-600'
                    }`}>
                      {String(o.payment?.depositStatus || 'pending').replace(/_/g, ' ').toUpperCase()}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs py-1">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Merchant</span>
                    <span className="font-semibold text-slate-800 block truncate">{o.shop?.name || 'Shop'}</span>
                    <span className="text-slate-400 text-[11px]">{o.town?.name || 'Town'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Rider Partner</span>
                    <span className="font-medium text-slate-700 block truncate">{o.rider?.name || 'Unassigned'}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <span className="text-xs text-slate-500 font-medium">Order Total</span>
                  <span className="font-mono font-black text-base text-slate-900">₹{o.totalAmount}</span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="p-4 border-t border-[#E5E7EB] flex items-center justify-between text-xs text-gray-500 font-medium">
            <span>Page {page} of {totalPages} ({totalCount} COD records)</span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(p => p - 1)}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage(p => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
