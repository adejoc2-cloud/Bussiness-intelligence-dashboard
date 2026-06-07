import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';

interface Product {
  id: string;
  name: string;
  cost_price: number;
  selling_price: number;
  stock_quantity: number;
}

export function StaffSalesPage() {
  const navigate = useNavigate();
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'transfer' | 'pos'>('cash');
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discountPrice, setDiscountPrice] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');

  let staffSession: any = {};
  try {
    staffSession = JSON.parse(localStorage.getItem('staffSession') || '{}');
  } catch (e) {
    console.error('Failed to parse staffSession from localStorage:', e);
  }
  const businessId = localStorage.getItem('business_id') || staffSession.business_id;
  const currency = localStorage.getItem('currency') || 'USD';

  useEffect(() => {
    if (!staffSession.id) {
      navigate('/staff');
      return;
    }
    fetchProducts();
  }, []);

  const fetchProducts = useCallback(async () => {
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .eq('business_id', businessId)
      .gt('stock_quantity', 0);
    
    if (error) {
      setError('Failed to load products: ' + error.message);
    } else {
      setProducts(data || []);
    }
  }, [businessId]);

  const selectedProduct = products.find(p => p.id === selectedProductId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!selectedProduct) {
      setError('Please select a product');
      return;
    }
    
    if (quantity < 1) {
      setError('Quantity must be at least 1');
      return;
    }

    if (discountEnabled && (!discountPrice || Number(discountPrice) <= 0)) {
      setError('Please enter a valid discount price');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const actualPrice = discountEnabled ? Number(discountPrice) : selectedProduct.selling_price;
      
      const { error } = await supabase.from('sales').insert({
        business_id: businessId,
        staff_id: staffSession.id,
        product_id: selectedProduct.id,
        quantity: quantity,
        selling_price: actualPrice,
        cost_price: selectedProduct.cost_price,
        expected_selling_price: selectedProduct.selling_price,
        payment_method: paymentMethod
      });

      if (error) throw error;

      // Update stock
      await supabase.from('products').update({
        stock_quantity: selectedProduct.stock_quantity - quantity
      }).eq('id', selectedProduct.id);

      setSuccess('Sale recorded successfully!');
      setSelectedProductId('');
      setQuantity(1);
      setPaymentMethod('cash');
      setDiscountEnabled(false);
      setDiscountPrice('');
      fetchProducts();

      setTimeout(() => setSuccess(''), 3000);
    } catch (err: any) {
      setError('Failed to record sale: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = () => {
    localStorage.removeItem('staffSession');
    navigate('/staff');
  };

  return (
    <div className="min-h-screen w-full bg-gray-950 text-white">
      <div className="mx-auto w-full max-w-lg px-4 py-6">
        <div className="mb-6 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-white">Staff Sales</h1>
            <p className="text-sm text-gray-400">{staffSession.name}</p>
          </div>
          <button
            onClick={handleSignOut}
            className="flex h-12 min-w-[3rem] items-center justify-center rounded-xl bg-gray-800 px-4 text-base text-gray-300 hover:bg-gray-700"
          >
            Exit
          </button>
        </div>

        {success && (
          <div className="mb-4 rounded-xl border border-green-500/30 bg-green-500/10 p-4 text-base text-green-200">
            {success}
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-base text-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex w-full flex-col gap-4">
          <div>
            <label className="mb-1 block text-sm text-gray-400">Product</label>
            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              className="h-12 w-full rounded-xl border border-gray-700 bg-gray-800 px-4 text-base text-white focus:border-blue-500 focus:outline-none"
              required
            >
              <option value="">Select a product...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {currency} {p.selling_price} (Stock: {p.stock_quantity})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-sm text-gray-400">Quantity</label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setQuantity(Math.max(1, quantity - 1))}
                className="h-12 w-12 rounded-xl bg-gray-800 text-2xl font-bold text-white hover:bg-gray-700"
              >
                -
              </button>
              <input
                type="number"
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
                min="1"
                className="h-12 flex-1 rounded-xl border border-gray-700 bg-gray-800 px-4 text-center text-base text-white focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setQuantity(quantity + 1)}
                className="h-12 w-12 rounded-xl bg-gray-800 text-2xl font-bold text-white hover:bg-gray-700"
              >
                +
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm text-gray-400">Payment Method</label>
            <div className="flex gap-2">
              {(['cash', 'transfer', 'pos'] as const).map((method) => (
                <button
                  key={method}
                  type="button"
                  onClick={() => setPaymentMethod(method)}
                  className={`flex-1 h-12 rounded-xl border px-4 text-base font-semibold capitalize transition ${
                    paymentMethod === method
                      ? 'border-blue-500 bg-blue-600 text-white'
                      : 'border-gray-700 bg-gray-800 text-gray-300 hover:bg-gray-700'
                  }`}
                >
                  {method}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <input
              type="checkbox"
              id="discount"
              checked={discountEnabled}
              onChange={(e) => setDiscountEnabled(e.target.checked)}
              className="h-5 w-5 rounded border-gray-700 bg-gray-800 text-blue-600 focus:ring-blue-500"
            />
            <label htmlFor="discount" className="text-sm text-gray-400">
              Apply Discount
            </label>
          </div>

          {discountEnabled && selectedProduct && (
            <div>
              <label className="mb-1 block text-sm text-gray-400">
                Discount Price (Original: {currency} {selectedProduct.selling_price})
              </label>
              <input
                type="number"
                value={discountPrice}
                onChange={(e) => setDiscountPrice(e.target.value)}
                placeholder="Enter discounted price"
                min="0"
                step="0.01"
                className="h-12 w-full rounded-xl border border-gray-700 bg-gray-800 px-4 text-base text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none"
                required
              />
            </div>
          )}

          {selectedProduct && (
            <div className="rounded-xl border border-gray-800 bg-gray-900 p-4">
              <p className="text-sm text-gray-400">Total Amount</p>
              <p className="mt-1 text-2xl font-bold text-white">
                {currency} {((discountEnabled ? Number(discountPrice) || 0 : selectedProduct.selling_price) * quantity).toFixed(2)}
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !selectedProduct}
            className="h-12 w-full rounded-xl bg-green-600 text-base font-bold text-white transition hover:bg-green-500 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? 'Recording...' : 'Record Sale'}
          </button>
        </form>
      </div>
    </div>
  );
}
