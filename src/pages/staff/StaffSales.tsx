import React, { useState, useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'

interface Product {
  id: string
  name: string
  selling_price: number
  cost_price: number
  stock_quantity: number
  barcode?: string
}

interface SaleItem {
  product: Product
  quantity: number
}

const StaffSales = () => {
  const navigate = useNavigate()
  const [products, setProducts] = useState<Product[]>([])
  const [saleItems, setSaleItems] = useState<SaleItem[]>([])
  const [selectedProduct, setSelectedProduct] = useState('')
  const [barcodeInput, setBarcodeInput] = useState('')
  const [todaySales, setTodaySales] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')
  const [showRefundModal, setShowRefundModal] = useState(false)
  const [showVoidModal, setShowVoidModal] = useState(false)
  const [selectedSale, setSelectedSale] = useState<any>(null)
  const [refundReason, setRefundReason] = useState('')
  const [voidReason, setVoidReason] = useState('')
  const [showManagerPinModal, setShowManagerPinModal] = useState(false)
  const [managerPin, setManagerPin] = useState('')
  const [pendingDiscountPrice, setPendingDiscountPrice] = useState(0)
  const [showExpenseModal, setShowExpenseModal] = useState(false)
  const [expenseAmount, setExpenseAmount] = useState('')
  const [expenseCategory, setExpenseCategory] = useState('')
  const [expenseNote, setExpenseNote] = useState('')
  
  let staffSession: any = {};
  try {
    staffSession = JSON.parse(localStorage.getItem('staffSession') || '{}');
  } catch (e) {
    console.error('Failed to parse staffSession from localStorage:', e);
  }
  const businessId = localStorage.getItem('business_id') || staffSession.business_id
  const currency = localStorage.getItem('currency') || 'USD'

  const fetchProducts = useCallback(async () => {
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .eq('business_id', businessId)
      .gt('stock_quantity', 0)
    if (error) {
      setError('Failed to load products: ' + error.message)
    } else {
      setProducts(data || [])
    }
  }, [businessId])

  const fetchTodaySales = useCallback(async () => {
    const businessId = localStorage.getItem('business_id') || staffSession.business_id
    
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    
    const { data, error } = await supabase
      .from('sales')
      .select('*, products(name, cost_price, selling_price, stock_quantity)')
      .eq('business_id', businessId)
      .eq('staff_id', staffSession.id)
      .gte('created_at', todayStart.toISOString())
      .order('created_at', { ascending: false })
    
    console.log('Today sales:', data, error)
    setTodaySales(data || [])
  }, [staffSession.business_id, staffSession.id])

  useEffect(() => {
    if (!staffSession.id) {
      navigate('/staff')
      return
    }
    fetchProducts()
    fetchTodaySales()
  }, [fetchProducts, fetchTodaySales])

  const addProductToSale = (productId: string) => {
    const product = products.find(p => p.id === productId)
    if (!product) return
    const existing = saleItems.find(i => i.product.id === productId)
    if (existing) {
      setSaleItems(saleItems.map(i => 
        i.product.id === productId 
          ? { ...i, quantity: i.quantity + 1 }
          : i
      ))
    } else {
      setSaleItems([...saleItems, { product, quantity: 1 }])
    }
    setSelectedProduct('')
  }

  const handleBarcodeSearch = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      const term = barcodeInput.toLowerCase()
      const product = products.find(p => 
        p.name.toLowerCase().includes(term) ||
        p.barcode === barcodeInput
      )
      if (product) {
        addProductToSale(product.id)
        setSuccess('Product added: ' + product.name)
        setTimeout(() => setSuccess(''), 2000)
      } else {
        setError('Product not found: ' + barcodeInput)
        setTimeout(() => setError(''), 2000)
      }
      setBarcodeInput('')
    }
  }

  const updateQuantity = (productId: string, qty: number) => {
    if (qty <= 0) {
      setSaleItems(saleItems.filter(i => i.product.id !== productId))
    } else {
      setSaleItems(saleItems.map(i =>
        i.product.id === productId ? { ...i, quantity: qty } : i
      ))
    }
  }

  const removeItem = (productId: string) => {
    setSaleItems(saleItems.filter(i => i.product.id !== productId))
  }

  const grandTotal = saleItems.reduce((sum, item) => 
    sum + (item.product.selling_price * item.quantity), 0)

  const recordSale = async () => {
    if (saleItems.length === 0) {
      setError('Add at least one product')
      return
    }
    setLoading(true)
    try {
      for (const item of saleItems) {
        await supabase.from('sales').insert({
          business_id: businessId,
          staff_id: staffSession.id,
          product_id: item.product.id,
          quantity: item.quantity,
          selling_price: item.product.selling_price,
          cost_price: item.product.cost_price,
          expected_selling_price: item.product.selling_price,
          payment_method: 'cash'
        })
        await supabase.from('products').update({
          stock_quantity: item.product.stock_quantity - item.quantity
        }).eq('id', item.product.id)
        await supabase.from('stock_movements').insert({
          business_id: businessId,
          product_id: item.product.id,
          movement_type: 'OUT',
          quantity: item.quantity,
          reason: 'Sale',
          recorded_by: staffSession.name
        })
      }
      setSuccess('Sale recorded successfully!')
      setSaleItems([])
      fetchProducts()
      fetchTodaySales()
      setTimeout(() => setSuccess(''), 3000)
    } catch (err: any) {
      setError('Failed to record sale: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleRefund = async () => {
    if (!selectedSale || !refundReason.trim()) {
      setError('Please provide a reason for the refund')
      return
    }
    setLoading(true)
    try {
      const amount = selectedSale.selling_price * selectedSale.quantity
      await supabase.from('refunds').insert({
        business_id: businessId,
        staff_id: staffSession.id,
        sale_id: selectedSale.id,
        product_id: selectedSale.product_id,
        quantity: selectedSale.quantity,
        amount: amount,
        reason: refundReason
      })
      
      // Restore stock
      await supabase.from('products').update({
        stock_quantity: selectedSale.products?.stock_quantity + selectedSale.quantity
      }).eq('id', selectedSale.product_id)
      
      setSuccess('Refund recorded successfully')
      setShowRefundModal(false)
      setRefundReason('')
      setSelectedSale(null)
      fetchProducts()
      fetchTodaySales()
      setTimeout(() => setSuccess(''), 3000)
    } catch (err: any) {
      setError('Failed to record refund: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleVoid = async () => {
    if (!selectedSale || !voidReason.trim()) {
      setError('Please provide a reason for voiding')
      return
    }
    setLoading(true)
    try {
      await supabase.from('voided_sales').insert({
        business_id: businessId,
        staff_id: staffSession.id,
        sale_id: selectedSale.id,
        reason: voidReason
      })
      
      // Delete the sale
      await supabase.from('sales').delete().eq('id', selectedSale.id)
      
      // Restore stock
      await supabase.from('products').update({
        stock_quantity: selectedSale.products?.stock_quantity + selectedSale.quantity
      }).eq('id', selectedSale.product_id)
      
      setSuccess('Sale voided successfully')
      setShowVoidModal(false)
      setVoidReason('')
      setSelectedSale(null)
      fetchProducts()
      fetchTodaySales()
      setTimeout(() => setSuccess(''), 3000)
    } catch (err: any) {
      setError('Failed to void sale: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleManagerPinAuth = async () => {
    setLoading(true)
    try {
      const { data, error } = await supabase
        .from('staff')
        .select('*')
        .eq('business_id', businessId)
        .eq('pin', managerPin)
        .eq('role', 'Manager')
        .eq('active', true)
        .single()
      
      if (error || !data) {
        setError('Invalid manager PIN')
        return
      }
      
      // Manager authenticated, proceed with discounted sale
      await recordSaleWithDiscount(pendingDiscountPrice)
      setShowManagerPinModal(false)
      setManagerPin('')
      setPendingDiscountPrice(0)
    } catch (err: any) {
      setError('Authentication failed: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  const recordSaleWithDiscount = async (discountPrice: number) => {
    if (saleItems.length === 0) {
      setError('Add at least one product')
      return
    }
    setLoading(true)
    try {
      for (const item of saleItems) {
        await supabase.from('sales').insert({
          business_id: businessId,
          staff_id: staffSession.id,
          product_id: item.product.id,
          quantity: item.quantity,
          selling_price: discountPrice,
          cost_price: item.product.cost_price,
          expected_selling_price: item.product.selling_price,
          payment_method: 'cash'
        })
        await supabase.from('products').update({
          stock_quantity: item.product.stock_quantity - item.quantity
        }).eq('id', item.product.id)
        await supabase.from('stock_movements').insert({
          business_id: businessId,
          product_id: item.product.id,
          movement_type: 'OUT',
          quantity: item.quantity,
          reason: 'Sale with manager discount',
          recorded_by: staffSession.name
        })
      }
      setSuccess('Sale recorded with manager discount!')
      setSaleItems([])
      fetchProducts()
      fetchTodaySales()
      setTimeout(() => setSuccess(''), 3000)
    } catch (err: any) {
      setError('Failed to record sale: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleExpense = async () => {
    if (!expenseAmount || !expenseCategory) {
      setError('Please fill in amount and category')
      return
    }
    const amount = Number(expenseAmount)
    if (isNaN(amount) || amount <= 0) {
      setError('Please enter a valid amount')
      return
    }
    setLoading(true)
    try {
      await supabase.from('expenses').insert({
        business_id: businessId,
        staff_id: staffSession.id,
        amount: amount,
        category: expenseCategory,
        description: expenseNote,
        created_at: new Date().toISOString()
      })
      setSuccess('Expense recorded successfully')
      setShowExpenseModal(false)
      setExpenseAmount('')
      setExpenseCategory('')
      setExpenseNote('')
      setTimeout(() => setSuccess(''), 3000)
    } catch (err: any) {
      setError('Failed to record expense: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-950 text-white">
      <div className="flex items-center justify-between p-4 bg-gray-900 border-b border-gray-800">
        <h1 className="text-xl font-bold text-blue-400">OpsIQ POS</h1>
        <div className="text-right">
          <div className="font-bold">{staffSession.name}</div>
          <div className="text-sm text-gray-400">{staffSession.role}</div>
        </div>
      </div>

      <div className="p-4">
        {success && <div className="bg-green-900 border border-green-500 text-green-300 p-3 rounded-xl mb-4">{success}</div>}
        {error && <div className="bg-red-900 border border-red-500 text-red-300 p-3 rounded-xl mb-4">{error}</div>}

        <div className="mb-4">
          <label className="text-sm text-gray-400 mb-1 block">Scan Barcode or Search Product</label>
          <input
            type="text"
            value={barcodeInput}
            onChange={e => setBarcodeInput(e.target.value)}
            onKeyDown={handleBarcodeSearch}
            placeholder="Scan barcode or type product name + Enter"
            className="w-full bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
            autoFocus
          />
        </div>

        <div className="flex gap-2 mb-4">
          <select
            value={selectedProduct}
            onChange={e => setSelectedProduct(e.target.value)}
            className="flex-1 bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 text-white"
          >
            <option value="">Select product manually...</option>
            {products.map(p => (
              <option key={p.id} value={p.id}>
                {p.name} — {currency} {p.selling_price} (Stock: {p.stock_quantity})
              </option>
            ))}
          </select>
          <button
            onClick={() => selectedProduct && addProductToSale(selectedProduct)}
            className="bg-blue-600 hover:bg-blue-500 px-4 py-3 rounded-xl font-bold"
          >
            Add
          </button>
        </div>

        <div className="bg-gray-900 rounded-xl border border-gray-800 mb-4 overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-800">
                <th className="text-left p-3 text-gray-400 text-sm">Product</th>
                <th className="text-center p-3 text-gray-400 text-sm">Qty</th>
                <th className="text-right p-3 text-gray-400 text-sm">Price</th>
                <th className="text-right p-3 text-gray-400 text-sm">Total</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {saleItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center p-8 text-gray-500">
                    No items added yet. Scan or select a product.
                  </td>
                </tr>
              ) : (
                saleItems.map(item => (
                  <tr key={item.product.id} className="border-b border-gray-800">
                    <td className="p-3">{item.product.name}</td>
                    <td className="p-3 text-center">
                      <input
                        type="number"
                        value={item.quantity}
                        onChange={e => updateQuantity(item.product.id, parseInt(e.target.value))}
                        className="w-16 bg-gray-800 rounded-lg p-1 text-center text-white border border-gray-700"
                        min="1"
                      />
                    </td>
                    <td className="p-3 text-right">{currency} {item.product.selling_price}</td>
                    <td className="p-3 text-right font-bold text-green-400">
                      {currency} {(item.product.selling_price * item.quantity).toFixed(2)}
                    </td>
                    <td className="p-3 text-center">
                      <button onClick={() => removeItem(item.product.id)} className="text-red-400 hover:text-red-300">✕</button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {saleItems.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-gray-700">
                  <td colSpan={3} className="p-3 font-bold text-right">GRAND TOTAL</td>
                  <td className="p-3 text-right font-black text-xl text-green-400">
                    {currency} {grandTotal.toFixed(2)}
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        <button
          onClick={recordSale}
          disabled={loading || saleItems.length === 0}
          className="w-full bg-green-600 hover:bg-green-500 disabled:bg-gray-700 disabled:text-gray-500 text-white font-black text-xl py-4 rounded-2xl transition-all"
        >
          {loading ? 'Recording...' : `RECORD SALE — ${currency} ${grandTotal.toFixed(2)}`}
        </button>

        {saleItems.length > 0 && (
          <button
            onClick={() => {
              const discountPrice = prompt(`Enter discount price (Original: ${currency} ${grandTotal.toFixed(2)}):`, grandTotal.toFixed(2))
              if (discountPrice && !isNaN(Number(discountPrice))) {
                setPendingDiscountPrice(Number(discountPrice))
                setShowManagerPinModal(true)
              }
            }}
            disabled={loading}
            className="w-full mt-3 bg-yellow-600 hover:bg-yellow-500 disabled:bg-gray-700 disabled:text-gray-500 text-white font-bold text-lg py-3 rounded-xl transition-all"
          >
            Request Discount (Requires Manager PIN)
          </button>
        )}

        <button
          onClick={() => setShowExpenseModal(true)}
          disabled={loading}
          className="w-full mt-3 bg-purple-600 hover:bg-purple-500 disabled:bg-gray-700 disabled:text-gray-500 text-white font-bold text-lg py-3 rounded-xl transition-all"
        >
          Record Small Expense
        </button>

        <div className="mt-6">
          <h2 className="font-bold text-gray-300 mb-3">Today's Sales</h2>
          <div className="bg-gray-900 rounded-xl border border-gray-800 overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-800">
                  <th className="text-left p-3 text-gray-400 text-sm">Time</th>
                  <th className="text-left p-3 text-gray-400 text-sm">Product</th>
                  <th className="text-center p-3 text-gray-400 text-sm">Qty</th>
                  <th className="text-right p-3 text-gray-400 text-sm">Amount</th>
                  <th className="p-3 text-center text-gray-400 text-sm">Actions</th>
                </tr>
              </thead>
              <tbody>
                {todaySales.length === 0 ? (
                  <tr><td colSpan={5} className="text-center p-6 text-gray-500">No sales recorded today.</td></tr>
                ) : (
                  todaySales.map(sale => (
                    <tr key={sale.id} className="border-b border-gray-800">
                      <td className="p-3 text-sm text-gray-400">
                        {new Date(sale.created_at).toLocaleTimeString()}
                      </td>
                      <td className="p-3">{sale.products?.name}</td>
                      <td className="p-3 text-center">{sale.quantity}</td>
                      <td className="p-3 text-right text-green-400">
                        {currency} {(sale.selling_price * sale.quantity).toFixed(2)}
                      </td>
                      <td className="p-3 text-center">
                        <div className="flex gap-2 justify-center">
                          <button 
                            onClick={() => { setSelectedSale(sale); setShowRefundModal(true); }}
                            disabled={loading}
                            className="text-yellow-400 hover:text-yellow-300 disabled:opacity-50 text-sm"
                          >
                            Refund
                          </button>
                          <button 
                            onClick={() => { setSelectedSale(sale); setShowVoidModal(true); }}
                            disabled={loading}
                            className="text-orange-400 hover:text-orange-300 disabled:opacity-50 text-sm"
                          >
                            Void
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <button
          onClick={() => { localStorage.removeItem('staffSession'); navigate('/staff') }}
          className="w-full mt-4 text-gray-500 hover:text-gray-300 py-3"
        >
          Sign out
        </button>
      </div>

      {/* Refund Modal */}
      {showRefundModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6 w-full max-w-md">
            <h3 className="text-xl font-bold text-white mb-4">Process Refund</h3>
            {selectedSale && (
              <div className="mb-4 p-3 bg-gray-800 rounded-lg">
                <p className="text-sm text-gray-400">Product: {selectedSale.products?.name}</p>
                <p className="text-sm text-gray-400">Quantity: {selectedSale.quantity}</p>
                <p className="text-sm text-gray-400">Amount: {currency} {(selectedSale.selling_price * selectedSale.quantity).toFixed(2)}</p>
              </div>
            )}
            <label className="block text-sm text-gray-400 mb-2">Reason for refund</label>
            <textarea
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Enter reason..."
              className="w-full bg-gray-800 border border-gray-700 rounded-xl p-3 text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none mb-4"
              rows={3}
            />
            <div className="flex gap-3">
              <button
                onClick={() => { setShowRefundModal(false); setRefundReason(''); setSelectedSale(null); }}
                className="flex-1 h-12 rounded-xl bg-gray-700 text-white font-semibold hover:bg-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={handleRefund}
                disabled={loading}
                className="flex-1 h-12 rounded-xl bg-yellow-600 text-white font-semibold hover:bg-yellow-500 disabled:opacity-60"
              >
                {loading ? 'Processing...' : 'Confirm Refund'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Expense Modal */}
      {showExpenseModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6 w-full max-w-md">
            <h3 className="text-xl font-bold text-white mb-4">Record Small Expense</h3>
            <label className="block text-sm text-gray-400 mb-2">Amount ({currency})</label>
            <input
              type="number"
              value={expenseAmount}
              onChange={(e) => setExpenseAmount(e.target.value)}
              placeholder="Enter amount"
              className="w-full bg-gray-800 border border-gray-700 rounded-xl p-3 text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none mb-4"
            />
            <label className="block text-sm text-gray-400 mb-2">Category</label>
            <select
              value={expenseCategory}
              onChange={(e) => setExpenseCategory(e.target.value)}
              className="w-full bg-gray-800 border border-gray-700 rounded-xl p-3 text-white focus:border-blue-500 focus:outline-none mb-4"
            >
              <option value="">Select category...</option>
              <option value="Transport">Transport</option>
              <option value="Supplies">Supplies</option>
              <option value="Repairs">Repairs</option>
              <option value="Other">Other</option>
            </select>
            <label className="block text-sm text-gray-400 mb-2">Note (optional)</label>
            <textarea
              value={expenseNote}
              onChange={(e) => setExpenseNote(e.target.value)}
              placeholder="Enter note..."
              className="w-full bg-gray-800 border border-gray-700 rounded-xl p-3 text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none mb-4"
              rows={2}
            />
            <div className="flex gap-3">
              <button
                onClick={() => { setShowExpenseModal(false); setExpenseAmount(''); setExpenseCategory(''); setExpenseNote(''); }}
                className="flex-1 h-12 rounded-xl bg-gray-700 text-white font-semibold hover:bg-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={handleExpense}
                disabled={loading}
                className="flex-1 h-12 rounded-xl bg-purple-600 text-white font-semibold hover:bg-purple-500 disabled:opacity-60"
              >
                {loading ? 'Recording...' : 'Record Expense'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manager PIN Modal */}
      {showManagerPinModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6 w-full max-w-md">
            <h3 className="text-xl font-bold text-white mb-4">Manager Authorization Required</h3>
            <div className="mb-4 p-3 bg-gray-800 rounded-lg">
              <p className="text-sm text-gray-400">Discount Price: {currency} {pendingDiscountPrice.toFixed(2)}</p>
              <p className="text-sm text-gray-400">Original Price: {currency} {grandTotal.toFixed(2)}</p>
              <p className="text-sm text-red-400">Discount: {currency} {(grandTotal - pendingDiscountPrice).toFixed(2)}</p>
            </div>
            <label className="block text-sm text-gray-400 mb-2">Enter Manager PIN</label>
            <input
              type="password"
              value={managerPin}
              onChange={(e) => setManagerPin(e.target.value)}
              placeholder="Enter manager PIN"
              className="w-full bg-gray-800 border border-gray-700 rounded-xl p-3 text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none mb-4"
              maxLength={4}
            />
            <div className="flex gap-3">
              <button
                onClick={() => { setShowManagerPinModal(false); setManagerPin(''); setPendingDiscountPrice(0); }}
                className="flex-1 h-12 rounded-xl bg-gray-700 text-white font-semibold hover:bg-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={handleManagerPinAuth}
                disabled={loading}
                className="flex-1 h-12 rounded-xl bg-blue-600 text-white font-semibold hover:bg-blue-500 disabled:opacity-60"
              >
                {loading ? 'Verifying...' : 'Authorize'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Void Modal */}
      {showVoidModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6 w-full max-w-md">
            <h3 className="text-xl font-bold text-white mb-4">Void Sale</h3>
            {selectedSale && (
              <div className="mb-4 p-3 bg-gray-800 rounded-lg">
                <p className="text-sm text-gray-400">Product: {selectedSale.products?.name}</p>
                <p className="text-sm text-gray-400">Quantity: {selectedSale.quantity}</p>
                <p className="text-sm text-gray-400">Amount: {currency} {(selectedSale.selling_price * selectedSale.quantity).toFixed(2)}</p>
              </div>
            )}
            <label className="block text-sm text-gray-400 mb-2">Reason for voiding</label>
            <select
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              className="w-full bg-gray-800 border border-gray-700 rounded-xl p-3 text-white focus:border-blue-500 focus:outline-none mb-4"
            >
              <option value="">Select a reason...</option>
              <option value="Wrong item">Wrong item</option>
              <option value="Wrong quantity">Wrong quantity</option>
              <option value="Customer changed mind">Customer changed mind</option>
              <option value="Other">Other</option>
            </select>
            <div className="flex gap-3">
              <button
                onClick={() => { setShowVoidModal(false); setVoidReason(''); setSelectedSale(null); }}
                className="flex-1 h-12 rounded-xl bg-gray-700 text-white font-semibold hover:bg-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={handleVoid}
                disabled={loading}
                className="flex-1 h-12 rounded-xl bg-orange-600 text-white font-semibold hover:bg-orange-500 disabled:opacity-60"
              >
                {loading ? 'Processing...' : 'Confirm Void'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default StaffSales
