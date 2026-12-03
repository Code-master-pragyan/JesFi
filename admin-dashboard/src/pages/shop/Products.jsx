import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  getMerchantProducts,
  getProductCategories,
  createProduct,
  updateProduct,
  deleteProduct
} from '../../api/products';
import { getLocationShops } from '../../api/shops';
import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import EmptyState from '../../components/common/EmptyState';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ProductModal from '../../components/products/ProductModal';
import StockModal from '../../components/products/StockModal';
import {
  Plus,
  Search,
  Filter,
  RefreshCw,
  Package,
  AlertCircle,
  CheckCircle2,
  Edit2,
  Trash2,
  Image as ImageIcon,
  ArrowUpDown,
  Tag,
  AlertTriangle,
  Store,
  X
} from 'lucide-react';

export default function ShopProducts() {
  const { shop, user, town } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const urlShopId = searchParams.get('shopId');
  const shopName = shop?.name || 'Assigned Shop';
  const townName = town?.name || shop?.town?.name || 'Town';

  // Products and Summary State
  const [products, setProducts] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    available: 0,
    unavailable: 0,
    outOfStock: 0,
    lowStock: 0
  });
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  // Filter & Search State
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [selectedSort, setSelectedSort] = useState('updated_desc');
  const [shopsInLocation, setShopsInLocation] = useState([]);
  const [selectedShopFilter, setSelectedShopFilter] = useState(urlShopId || 'all');

  useEffect(() => {
    setSelectedShopFilter(urlShopId || 'all');
    setPage(1);
  }, [urlShopId]);

  const activeScopedShop =
    selectedShopFilter !== 'all'
      ? shopsInLocation.find((s) => (s._id || s.id) === selectedShopFilter) || null
      : null;
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalMatching, setTotalMatching] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadMoreSentinelRef = useRef(null);

  // Modal States
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);

  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [stockProduct, setStockProduct] = useState(null);

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [productToDelete, setProductToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Fetch Products from Backend (10 items per page)
  const fetchProducts = useCallback(async () => {
    const isInitialPage = page === 1;
    if (isInitialPage) {
      setLoading(true);
    } else {
      setLoadingMore(true);
    }
    setError('');
    try {
      const res = await getMerchantProducts({
        search: search.trim(),
        category: selectedCategory,
        status: selectedStatus,
        sort: selectedSort,
        shopId: selectedShopFilter !== 'all' ? selectedShopFilter : undefined,
        page,
        limit: 10
      });

      if (res && res.success) {
        const incoming = res.data || [];
        setProducts((prev) => {
          if (isInitialPage) return incoming;
          const seen = new Set(prev.map((item) => item._id || item.id));
          const merged = [...prev];
          for (const item of incoming) {
            const key = item._id || item.id;
            if (!seen.has(key)) {
              seen.add(key);
              merged.push(item);
            }
          }
          return merged;
        });
        if (res.summary) {
          setSummary(res.summary);
        }
        if (res.pagination) {
          setTotalPages(res.pagination.totalPages || 1);
          setTotalMatching(res.pagination.total !== undefined ? res.pagination.total : incoming.length);
        }
      } else {
        throw new Error(res.message || 'Failed to fetch merchant products.');
      }
    } catch (err) {
      setError(err.message || 'Failed to load products. Backend might be unreachable.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [search, selectedCategory, selectedStatus, selectedSort, selectedShopFilter, page]);

  // Initial Fetch & Category/Shop Load
  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  // Infinite scroll observer to load next 10 products when scrolled to bottom
  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;
    if (loading || loadingMore || page >= totalPages) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loading && !loadingMore && page < totalPages) {
          setPage((prev) => prev + 1);
        }
      },
      { rootMargin: '120px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loading, loadingMore, page, totalPages]);

  useEffect(() => {
    getLocationShops()
      .then((res) => {
        if (res && res.data) setShopsInLocation(res.data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    // Load categories
    getProductCategories(shop?._id || shop?.id)
      .then((res) => {
        if (res && res.data) {
          setCategories(res.data.filter((c) => c !== 'All'));
        }
      })
      .catch(() => {});
  }, [shop]);

  // Feedback Auto-dismiss
  useEffect(() => {
    if (feedback.message) {
      const timer = setTimeout(() => setFeedback({ type: '', message: '' }), 4000);
      return () => clearTimeout(timer);
    }
  }, [feedback]);

  // Handler: Save (Create or Update) Product
  const handleSaveProduct = async (payload, id) => {
    if (id) {
      // Update
      const res = await updateProduct(id, payload);
      setFeedback({ type: 'success', message: `Product "${payload.name}" updated successfully.` });
    } else {
      // Create
      const res = await createProduct(payload);
      setFeedback({ type: 'success', message: `Product "${payload.name}" created successfully.` });
    }
    fetchProducts();
  };

  // Handler: Quick Stock Update
  const handleSaveStock = async (newStock, id) => {
    await updateProduct(id, { stock: newStock });
    setFeedback({ type: 'success', message: 'Stock level updated.' });
    fetchProducts();
  };

  // Handler: Toggle Availability
  const handleToggleAvailability = async (product) => {
    const nextState = !product.isAvailable;
    try {
      await updateProduct(product._id || product.id, { isAvailable: nextState });
      setFeedback({
        type: 'success',
        message: `Product is now ${nextState ? 'Available' : 'Hidden from customers'}.`
      });
      fetchProducts();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to update availability.' });
    }
  };

  // Handler: Delete Product
  const handleConfirmDelete = async () => {
    if (!productToDelete) return;
    setDeleting(true);
    try {
      await deleteProduct(productToDelete._id || productToDelete.id);
      setFeedback({ type: 'success', message: `Product "${productToDelete.name}" deleted.` });
      setDeleteConfirmOpen(false);
      setProductToDelete(null);
      fetchProducts();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to delete product.' });
    } finally {
      setDeleting(false);
    }
  };

  // Status Badge Helper
  const renderStatusBadge = (p) => {
    if (!p.isAvailable) {
      return <Badge variant="neutral">Unavailable</Badge>;
    }
    if (p.stock <= 0) {
      return <Badge variant="danger">Out of Stock</Badge>;
    }
    if (p.stock <= 5) {
      return <Badge variant="warning">Low Stock ({p.stock})</Badge>;
    }
    return <Badge variant="success">In Stock ({p.stock})</Badge>;
  };

  return (
    <div>
      {/* Page Header */}
      <PageHeader
        title={activeScopedShop ? `${activeScopedShop.name} — Products & Stock` : `${townName} Products & Inventory`}
        subtitle={
          activeScopedShop
            ? `${activeScopedShop.category || 'Store'} in ${townName} · Dedicated store catalog & stock control`
            : `Town Location Manager Console · Manage catalog across all ${shopsInLocation.length || ''} local stores`
        }
        action={
          <div className="flex flex-wrap items-center gap-2.5">
            {activeScopedShop && (
              <>
                <button
                  onClick={() => navigate('/shop/shops')}
                  className="px-3 py-2 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-xl text-xs font-bold transition shadow-xs"
                >
                  ← Back to Shops
                </button>
                <button
                  onClick={() => {
                    setSelectedShopFilter('all');
                    setSearchParams({});
                    setPage(1);
                  }}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
                >
                  View All Town Products
                </button>
              </>
            )}
            <button
              onClick={fetchProducts}
              disabled={loading}
              className="p-2.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-xl text-xs font-bold transition shadow-xs"
              title="Refresh catalog"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
            <Button
              variant="primary"
              size="md"
              icon={Plus}
              onClick={() => {
                setEditingProduct(null);
                setProductModalOpen(true);
              }}
            >
              {activeScopedShop ? `Add to ${activeScopedShop.name}` : 'Add Product'}
            </Button>
          </div>
        }
      />

      {/* Action Feedback Banner */}
      {feedback.message && (
        <div
          className={`mb-6 p-4 rounded-xl flex items-center justify-between text-xs font-bold transition-all ${
            feedback.type === 'error'
              ? 'bg-red-50 text-[#E52222] border border-red-200'
              : 'bg-green-50 text-green-800 border border-green-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
            <span>{feedback.message}</span>
          </div>
          <button onClick={() => setFeedback({ type: '', message: '' })}>
            <X size={16} />
          </button>
        </div>
      )}

      {/* Summary KPI Cards (Computed from authoritative backend counts) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card className="p-4 sm:p-5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Total Products</span>
          <div className="text-2xl font-black text-[#171717] mt-1">{summary.total}</div>
          <p className="text-[11px] text-gray-500 mt-1">Catalog items owned by shop</p>
        </Card>

        <Card className="p-4 sm:p-5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-green-700">Available</span>
          <div className="text-2xl font-black text-green-700 mt-1">{summary.available}</div>
          <p className="text-[11px] text-gray-500 mt-1">Ready for customer discovery</p>
        </Card>

        <Card className="p-4 sm:p-5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#E52222]">Out of Stock</span>
          <div className="text-2xl font-black text-[#E52222] mt-1">{summary.outOfStock}</div>
          <p className="text-[11px] text-gray-500 mt-1">0 units on shelf (hidden)</p>
        </Card>

        <Card className="p-4 sm:p-5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Unavailable</span>
          <div className="text-2xl font-black text-gray-600 mt-1">{summary.unavailable}</div>
          <p className="text-[11px] text-gray-500 mt-1">Temporarily disabled items</p>
        </Card>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-white rounded-2xl border border-[#E5E7EB] p-4 mb-6 shadow-xs flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        {/* Search Field */}
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by product name or description..."
            className="w-full text-xs pl-10 pr-8 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-[#171717] focus:outline-none focus:ring-2 focus:ring-[#FFE500] focus:bg-white transition"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Filter Dropdowns */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:flex md:flex-wrap items-center gap-2">
          {/* Shop Filter (Location Manager Multi-Shop Scope) */}
          {shopsInLocation.length > 0 && (
            <select
              value={selectedShopFilter}
              onChange={(e) => {
                setSelectedShopFilter(e.target.value);
                setPage(1);
              }}
              className="text-xs py-2 px-3 bg-white border border-gray-200 rounded-xl font-bold text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
            >
              <option value="all">All Shops in Location ({shopsInLocation.length})</option>
              {shopsInLocation.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name} ({s.category})
                </option>
              ))}
            </select>
          )}

          {/* Category Filter */}
          <select
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value);
              setPage(1);
            }}
            className="text-xs py-2 px-3 bg-white border border-gray-200 rounded-xl font-bold text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
          >
            <option value="All">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          {/* Status Filter */}
          <select
            value={selectedStatus}
            onChange={(e) => {
              setSelectedStatus(e.target.value);
              setPage(1);
            }}
            className="text-xs py-2 px-3 bg-white border border-gray-200 rounded-xl font-bold text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
          >
            <option value="all">All Status</option>
            <option value="in_stock">In Stock (&gt;5)</option>
            <option value="low_stock">Low Stock (1-5)</option>
            <option value="out_of_stock">Out of Stock (0)</option>
            <option value="available">Active Only</option>
            <option value="unavailable">Unavailable Only</option>
          </select>

          {/* Sort Dropdown */}
          <select
            value={selectedSort}
            onChange={(e) => {
              setSelectedSort(e.target.value);
              setPage(1);
            }}
            className="text-xs py-2 px-3 bg-white border border-gray-200 rounded-xl font-bold text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#FFE500]"
          >
            <option value="updated_desc">Recently Updated</option>
            <option value="name_asc">Name: A to Z</option>
            <option value="name_desc">Name: Z to A</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="stock_asc">Stock: Low to High</option>
            <option value="stock_desc">Stock: High to Low</option>
          </select>
        </div>
      </div>

      {/* Main Content: Products Table / Error / Skeletons */}
      {error ? (
        <div className="bg-white rounded-2xl border border-red-200 p-10 text-center">
          <AlertCircle size={40} className="text-[#E52222] mx-auto mb-3 opacity-80" />
          <h3 className="text-sm font-extrabold text-[#171717]">Failed to Load Products</h3>
          <p className="text-xs text-gray-500 mt-1 max-w-md mx-auto mb-4">{error}</p>
          <Button variant="secondary" size="md" onClick={fetchProducts} icon={RefreshCw}>
            Retry Request
          </Button>
        </div>
      ) : loading ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-4">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="animate-pulse flex items-center justify-between py-3 border-b border-gray-100 last:border-none">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-gray-200 rounded-xl" />
                <div className="space-y-1.5">
                  <div className="w-36 h-4 bg-gray-200 rounded" />
                  <div className="w-24 h-3 bg-gray-100 rounded" />
                </div>
              </div>
              <div className="w-20 h-4 bg-gray-200 rounded" />
              <div className="w-16 h-6 bg-gray-200 rounded-full" />
              <div className="w-16 h-8 bg-gray-200 rounded-lg" />
            </div>
          ))}
        </div>
      ) : products.length === 0 ? (
        search || selectedCategory !== 'All' || selectedStatus !== 'all' ? (
          <EmptyState
            icon={Search}
            title="No matching products found"
            description="No items match your active search or filters. Try adjusting your criteria or clearing search."
            action={
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setSearch('');
                  setSelectedCategory('All');
                  setSelectedStatus('all');
                }}
              >
                Clear All Filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Package}
            title="No products in this shop yet"
            description={`Your shop ${shopName} does not have any items listed yet. Add your first product to begin selling.`}
            action={
              <Button
                variant="primary"
                size="md"
                icon={Plus}
                onClick={() => {
                  setEditingProduct(null);
                  setProductModalOpen(true);
                }}
              >
                Add First Product
              </Button>
            }
          />
        )
      ) : (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          {/* Mobile Product Cards View */}
          <div className="md:hidden divide-y divide-gray-100">
            {products.map((p) => {
              const retail = p.retailPrice !== undefined ? p.retailPrice : p.price;
              const wholesale = p.wholesalePrice !== undefined ? p.wholesalePrice : (p.costPrice || 0);
              const margin = Math.round((retail - wholesale) * 100) / 100;
              return (
                <div key={`m-${p._id || p.id}`} className="p-4 space-y-3 bg-white hover:bg-gray-50/50 transition">
                  <div className="flex items-start gap-3">
                    <div className="w-14 h-14 rounded-xl bg-gray-100 border border-gray-200 overflow-hidden shrink-0 flex items-center justify-center">
                      {p.image ? (
                        <img src={p.image} alt={p.name} className="w-full h-full object-cover" />
                      ) : (
                        <ImageIcon size={20} className="text-gray-400 opacity-60" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold text-gray-500 bg-gray-100 px-2 py-0.5 rounded uppercase tracking-wider">
                          {p.category}
                        </span>
                        {renderStatusBadge(p)}
                      </div>
                      <h4 className="font-extrabold text-[#171717] text-sm mt-1 truncate">{p.name}</h4>
                      <p className="text-[11px] text-gray-500 truncate flex items-center gap-1 mt-0.5">
                        <Store size={11} className="text-gray-400 shrink-0" />
                        <span className="font-semibold text-gray-700">{p.shop?.name || shopName}</span>
                        {p.unit && <span className="text-gray-400">&bull; {p.unit}</span>}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-gray-50 border border-gray-100 text-xs">
                    <div>
                      <span className="text-[10px] text-gray-400 block font-semibold">Selling Price</span>
                      <div className="flex items-baseline gap-1 mt-0.5">
                        <span className="font-black text-[#171717] text-sm">&#8377;{retail}</span>
                        {p.originalPrice && p.originalPrice > retail && (
                          <span className="text-[10px] text-gray-400 line-through">&#8377;{p.originalPrice}</span>
                        )}
                      </div>
                    </div>
                    <div>
                      <span className="text-[10px] text-gray-400 block font-semibold">Cost & Margin</span>
                      <span className="font-bold text-emerald-700 mt-0.5 block">
                        &#8377;{margin} ({retail > 0 ? Math.round((margin / retail) * 100) : 0}%)
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2">
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(p.isAvailable)}
                          onChange={() => handleToggleAvailability(p)}
                          className="sr-only peer"
                        />
                        <div className="w-8 h-4 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[1px] after:left-[1px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-green-500"></div>
                      </label>
                      <span className="text-xs font-semibold text-gray-600">
                        {p.isAvailable ? 'Active' : 'Disabled'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => {
                          setStockProduct(p);
                          setStockModalOpen(true);
                        }}
                        className="px-2.5 py-1 text-xs bg-white hover:bg-gray-100 text-gray-700 font-bold border border-gray-200 rounded-lg shadow-2xs"
                      >
                        Stock: {p.stock || 0}
                      </button>
                      <button
                        onClick={() => {
                          setEditingProduct(p);
                          setProductModalOpen(true);
                        }}
                        className="p-1.5 text-gray-600 hover:text-[#171717] bg-gray-100 rounded-lg"
                        title="Edit details"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        onClick={() => {
                          setProductToDelete(p);
                          setDeleteConfirmOpen(true);
                        }}
                        className="p-1.5 text-red-500 hover:text-red-700 bg-red-50 rounded-lg"
                        title="Delete product"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#171717] text-white uppercase font-bold text-[10px] tracking-wider">
                <tr>
                  <th className="p-4">Product</th>
                  <th className="p-4">Store</th>
                  <th className="p-4">Category</th>
                  <th className="p-4">Price / Margin</th>
                  <th className="p-4">Stock Level</th>
                  <th className="p-4">Availability</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {products.map((p) => (
                  <tr key={p._id || p.id} className="hover:bg-gray-50/70 transition">
                    {/* Column 1: Image & Name */}
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-xl bg-gray-100 border border-gray-200 overflow-hidden shrink-0 flex items-center justify-center">
                          {p.image ? (
                            <img src={p.image} alt={p.name} className="w-full h-full object-cover" />
                          ) : (
                            <ImageIcon size={18} className="text-gray-400 opacity-60" />
                          )}
                        </div>
                        <div className="truncate max-w-[200px] sm:max-w-xs">
                          <p className="font-extrabold text-[#171717] text-sm truncate">{p.name}</p>
                          <p className="text-[11px] text-gray-500 truncate">
                            {p.unit || '1 unit'} {p.description ? `• ${p.description}` : ''}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Column 2: Store / Shop */}
                    <td className="p-4">
                      <div className="flex items-center gap-1.5 font-bold text-gray-800">
                        <Store size={13} className="text-gray-400 shrink-0" />
                        <span className="truncate max-w-[120px]">{p.shop?.name || shopName}</span>
                      </div>
                      <span className="text-[10px] text-gray-400 block truncate">{p.shop?.category || ''}</span>
                    </td>

                    {/* Column 2: Category */}
                    <td className="p-4">
                      <span className="inline-flex items-center gap-1 text-gray-700 font-semibold bg-gray-100 px-2 py-0.5 rounded-md">
                        <Tag size={10} className="text-gray-400" />
                        {p.category}
                      </span>
                    </td>

                    {/* Column 3: Pricing */}
                    <td className="p-4">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-extrabold text-sm text-[#171717]">&#8377;{p.retailPrice !== undefined ? p.retailPrice : p.price}</span>
                          {p.originalPrice && p.originalPrice > (p.retailPrice || p.price) && (
                            <span className="text-[10px] text-gray-400 line-through">
                              &#8377;{p.originalPrice}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-gray-500 mt-0.5">
                          Wholesale: &#8377;{p.wholesalePrice !== undefined ? p.wholesalePrice : (p.costPrice || 0)}
                        </p>
                        {(() => {
                          const retail = p.retailPrice !== undefined ? p.retailPrice : p.price;
                          const wholesale = p.wholesalePrice !== undefined ? p.wholesalePrice : (p.costPrice || 0);
                          const margin = Math.round((retail - wholesale) * 100) / 100;
                          return (
                            <p className="text-[10px] text-emerald-700 font-bold mt-0.5">
                              Margin: &#8377;{margin} ({retail > 0 ? Math.round((margin / retail) * 100) : 0}%)
                            </p>
                          );
                        })()}
                      </div>
                    </td>

                    {/* Column 4: Stock */}
                    <td className="p-4">
                      <div className="flex items-center gap-2">
                        {renderStatusBadge(p)}
                        <button
                          onClick={() => {
                            setStockProduct(p);
                            setStockModalOpen(true);
                          }}
                          className="px-2 py-1 text-[11px] bg-white hover:bg-gray-100 text-gray-700 font-bold border border-gray-200 rounded-lg transition shadow-2xs"
                          title="Quick update stock"
                        >
                          Edit Stock
                        </button>
                      </div>
                    </td>

                    {/* Column 5: Store Availability Toggle */}
                    <td className="p-4">
                      <div className="flex items-center gap-2">
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(p.isAvailable)}
                            onChange={() => handleToggleAvailability(p)}
                            className="sr-only peer"
                          />
                          <div className="w-8 h-4 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[1px] after:left-[1px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-green-500"></div>
                        </label>
                        <span className="text-[11px] font-semibold text-gray-600">
                          {p.isAvailable ? 'Enabled' : 'Disabled'}
                        </span>
                      </div>
                    </td>

                    {/* Column 6: Actions */}
                    <td className="p-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => {
                            setEditingProduct(p);
                            setProductModalOpen(true);
                          }}
                          className="p-1.5 text-gray-600 hover:text-[#171717] hover:bg-gray-100 rounded-lg transition"
                          title="Edit details"
                        >
                          <Edit2 size={15} />
                        </button>
                        <button
                          onClick={() => {
                            setProductToDelete(p);
                            setDeleteConfirmOpen(true);
                          }}
                          className="p-1.5 text-gray-400 hover:text-[#E52222] hover:bg-red-50 rounded-lg transition"
                          title="Delete product"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {loadingMore &&
                  Array.from({ length: 3 }).map((_, idx) => (
                    <tr key={`skeleton-row-${idx}`} className="animate-pulse">
                      <td className="p-4">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-xl bg-gray-200 shrink-0" />
                          <div className="space-y-1.5">
                            <div className="w-36 h-3.5 bg-gray-200 rounded" />
                            <div className="w-20 h-3 bg-gray-100 rounded" />
                          </div>
                        </div>
                      </td>
                      <td className="p-4"><div className="w-24 h-3.5 bg-gray-200 rounded" /></td>
                      <td className="p-4"><div className="w-16 h-4 bg-gray-200 rounded" /></td>
                      <td className="p-4"><div className="w-20 h-5 bg-gray-200 rounded-full" /></td>
                      <td className="p-4"><div className="w-16 h-4 bg-gray-200 rounded" /></td>
                      <td className="p-4 text-right"><div className="w-14 h-6 bg-gray-200 rounded ml-auto" /></td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Skeleton Rows while loading next 10 */}
          {loadingMore && (
            <div className="md:hidden divide-y divide-gray-100 border-t border-gray-100">
              {Array.from({ length: 2 }).map((_, idx) => (
                <div key={`m-skel-${idx}`} className="p-4 animate-pulse flex items-center gap-3">
                  <div className="w-14 h-14 rounded-xl bg-gray-200 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="w-36 h-4 bg-gray-200 rounded" />
                    <div className="w-24 h-3 bg-gray-100 rounded" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Infinite Scroll Sentinel */}
          <div ref={loadMoreSentinelRef} className="h-1 w-full" />

          {/* Table Footer with Total Count & Load More Fallback */}
          <div className="px-6 py-4 bg-gray-50 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
            <span>
              Showing {products.length} of {totalMatching || summary.total} products
              {activeScopedShop ? ` in ${activeScopedShop.name}` : ` in ${townName}`}
            </span>
            {page < totalPages ? (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => setPage((prev) => prev + 1)}
                className="px-3 py-1.5 bg-white border border-gray-200 rounded-lg font-bold text-[#171717] hover:bg-gray-100 disabled:opacity-50"
              >
                {loadingMore ? 'Loading next 10...' : 'Load next 10 products'}
              </button>
            ) : (
              <span className="text-[11px] font-medium text-gray-400">All matching products loaded</span>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal */}
      <ProductModal
        isOpen={productModalOpen}
        onClose={() => {
          setProductModalOpen(false);
          setEditingProduct(null);
        }}
        onSave={handleSaveProduct}
        product={editingProduct}
        categories={categories}
        shops={shopsInLocation}
        defaultShopId={selectedShopFilter !== 'all' ? selectedShopFilter : ''}
      />

      {/* Quick Stock Adjustment Modal */}
      <StockModal
        isOpen={stockModalOpen}
        onClose={() => {
          setStockModalOpen(false);
          setStockProduct(null);
        }}
        onSave={handleSaveStock}
        product={stockProduct}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={deleteConfirmOpen}
        onClose={() => {
          setDeleteConfirmOpen(false);
          setProductToDelete(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Delete Catalog Product"
        message={`Are you sure you want to permanently delete "${productToDelete?.name}"? Customers will no longer be able to discover or order this product.`}
        confirmText="Permanently Delete"
        loading={deleting}
      />
    </div>
  );
}
