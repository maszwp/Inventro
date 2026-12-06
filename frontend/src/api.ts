export interface PublicProduct {
  id:number
  sku:string
  name:string
  description:string|null
  category:string
  price:number
  compatible_models:string|null
  image_url:string|null
  availability:'in_stock'|'out_of_stock'
  stock_qty:number
}
export interface Catalogue {
  products:PublicProduct[]
  total:number
  page:number
  page_size:number
}
export interface StoreUser {
  id: number
  full_name: string
  email: string
  phone: string | null
  address: string | null
  role: 'admin' | 'staff' | 'customer'
}

export interface Cart {
  item_count:number
  total:number
  items:{product_id:number;name:string;sku:string;unit_price:number;quantity:number;subtotal:number;stock_qty:number;available:boolean}[]
}
export interface Session {
  token: string
  expires_at: string
  user: StoreUser
}

export interface SalesReport {
  orders:number
  revenue:number
  items_sold:number
  average_order_value:number
  per_day:{day:string;orders:number;revenue:number}[]
  best_sellers:{product_id:number;product_name:string;quantity:number;revenue:number}[]
}
export interface StockReport {
  products:(InventoryItem & {stock_value:number;is_active:boolean})[]
  total_stock_value:number
  low_or_out:number
}
export interface SupplierReport {
  supplier_orders:{id:number;supplier:string;status:string;expected_date:string|null;created_at:string;ordered_qty:number;received_qty:number}[]
}
export type ReportKind = 'sales'|'stock'|'supplier-orders'

export interface AdminDashboard {
  orders_by_status: Record<string, number>
  waiting_for_fulfilment: number
  today: { orders: number; revenue: number }
  low_stock_products: number
  out_of_stock_products: number
  open_supplier_orders: number
  active_products: number
  customers: number
  products_with_reorder_pending: number
}

export interface StockAlert {
  product_id: number
  name: string
  sku: string
  category_name: string
  stock_qty: number
  low_stock_threshold: number
  open_supplier_orders: number[]
  alert: 'OUT' | 'LOW'
}

export interface Supplier {
  id: number
  company_name: string
  email: string
  contact_person: string | null
  phone: string | null
  address: string | null
  is_active: boolean
}

export interface CustomerOrderSummary {
  id:number
  order_number:string
  status:string
  customer_name:string
  customer_email:string
  total_amount:number
  created_at:string
}
export type MyOrderSummary = Pick<CustomerOrderSummary,'id'|'order_number'|'status'|'total_amount'|'created_at'> & {item_count:number}
export interface OrderTracking {
  order_number:string
  current_status:string
  timeline:{status:string;changed_at:string}[]
}

export interface CustomerOrder extends CustomerOrderSummary {
  delivery_address:string
  contact_phone:string
  items:{product_id:number;product_name:string;quantity:number;unit_price:number;line_total:number}[]
  payments:{amount:number;result:string;reference:string;created_at:string}[]
  status_history:{new_status:string;note:string|null;changed_at:string;changed_by:string|null}[]
}
export type QueueOrder = Omit<CustomerOrderSummary,'customer_email'> & {item_count:number;next_status:string|null}
export type StaffOrder = CustomerOrder & {next_status:string|null}
export interface SupplyOrderSummary {
  id: number
  status: string
  supplier_name: string
  created_at: string
  expected_date: string | null
  item_count: number
}
export interface SupplyOrder {
  id: number
  status: string
  supplier_name: string
  expected_date: string | null
  items: {product_id:number; name:string; ordered_qty:number; received_qty:number}[]
}
export interface Product {
  id: number
  sku: string
  name: string
  category_id: number
  category_name: string
  description: string
  compatible_models: string
  image_url: string
  price: number
  stock_qty: number
  low_stock_threshold: number
  is_active: boolean
}

export type InventoryItem = Pick<Product, 'id' | 'name' | 'sku' | 'category_name' | 'stock_qty' | 'low_stock_threshold'> & {
  stock_level: 'OK' | 'LOW' | 'OUT'
}
export interface Movement {
  old_qty: number
  new_qty: number
  change_qty: number
  note: string | null
  reason: string
  created_at: string
  changed_by: string | null
}
export interface Category { id: number; name: string; description: string | null; product_count: number }

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export function createStoreApi(baseUrl = '/api', transport:typeof fetch = fetch) {
  const base = baseUrl.replace(/\/+$/, '')

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await transport(base + path, {...init,cache:'no-store'})
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      throw new ApiError(response.status, body?.error || response.statusText)
    }
    return response.json()
  }

  function createSupplyOrder(token:string, supplier:number, items:{product_id:number;quantity:number}[], expected:string) {
    return request<{supplier_order:SupplyOrder}>('/admin/supplier-orders', {
      method:'POST',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({supplier_id:supplier, expected_date:expected || null, items})
    })
  }

  return {
    catalogueCategories() {
      return request<{categories:Category[]}>('/categories')
    },
    catalogue(params:URLSearchParams) {
      return request<Catalogue>('/products?'+params)
    },
    publicProduct(id:string) {
      return request<{product:PublicProduct}>('/products/'+encodeURIComponent(id))
    },
    inventory(token: string) {
      return request<{inventory: InventoryItem[]}>('/admin/inventory', {headers: {Authorization: 'Bearer ' + token}})
    },
    movements(token: string, id: number, signal?:AbortSignal) {
      return request<{movements: Movement[]}>('/admin/inventory/' + id + '/movements', {signal, headers: {Authorization: 'Bearer ' + token}})
    },
    updateInventory(token: string, id: number, update: {low_stock_threshold:number} | {new_quantity:number; reason:string} | {change:number; reason:string}) {
      const threshold = 'low_stock_threshold' in update
      return request<{product:InventoryItem}>('/admin/inventory/' + id + (threshold ? '/threshold' : '/adjust'), {
        method: threshold ? 'PATCH' : 'POST',
        headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
        body: JSON.stringify(update)
      })
    },
    products(token: string) {
      return request<{products: Product[]}>('/admin/products', {headers: {Authorization: 'Bearer ' + token}})
    },
    saveCategory(token: string, id: number | undefined, name: string, description: string) {
      return request<{category: Omit<Category,'product_count'>}>(id === undefined ? '/admin/categories' : '/admin/categories/' + id, {
        method: id === undefined ? 'POST' : 'PUT',
        headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
        body: JSON.stringify({name, description})
      })
    },
    deleteCategory(token: string, id: number) {
      return request<{message:string}>('/admin/categories/' + id, {method:'DELETE', headers:{Authorization:'Bearer ' + token}})
    },
    categories(token: string) {
      return request<{categories: Category[]}>('/admin/categories', {headers: {Authorization: 'Bearer ' + token}})
    },
    saveProduct(token: string, id: number | undefined, fields: Record<string, string | number>) {
      return request<{product: Product}>(id ? '/admin/products/' + id : '/admin/products', {
        method: id ? 'PATCH' : 'POST',
        headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
        body: JSON.stringify(fields),
      })
    },
    setProductActive(token: string, id: number, active: boolean) {
      return request<{product: Product}>('/admin/products/' + id + (active ? '/activate' : '/deactivate'), {
        method: 'POST', headers: {Authorization: 'Bearer ' + token},
      })
    },
    registerCustomer(full_name:string,email:string,password:string) {
      return request<{user:StoreUser}>('/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({full_name,email,password})})
    },
    checkout(token:string, delivery_address:string, contact_phone:string) {
      return request<{order:CustomerOrder}>('/orders',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({delivery_address,contact_phone})})
    },
    myOrders(token:string) {
      return request<{orders:MyOrderSummary[]}>('/orders', {headers:{Authorization:'Bearer '+token}})
    },
    trackOrder(token:string,id:string) {
      return request<OrderTracking>('/orders/'+encodeURIComponent(id)+'/tracking', {headers:{Authorization:'Bearer '+token}})
    },
    profile(token:string) {
      return request<{user:StoreUser}>('/auth/me', {headers:{Authorization:'Bearer '+token}})
    },
    updateProfile(token:string,fields:Partial<Pick<StoreUser,'full_name'|'phone'|'address'>>) {
      return request<{user:StoreUser}>('/auth/me', {
        method:'PUT', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}, body:JSON.stringify(fields)
      })
    },
    myOrder(token:string,id:string) {
      return request<{order:CustomerOrder}>('/orders/'+id,{headers:{Authorization:'Bearer '+token}})
    },
    payOrder(token:string,id:string,simulate:'success'|'fail') {
      return request<{order:CustomerOrder}>('/orders/'+id+'/pay',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({simulate})})
    },
    cart(token:string) {
      return request<{cart:Cart}>('/cart',{headers:{Authorization:'Bearer '+token}})
    },
    clearCart(token:string) {
      return request<{cart:Cart}>('/cart', {method:'DELETE',headers:{Authorization:'Bearer '+token}})
    },
    addToCart(token:string,product_id:number,quantity:number) {
      return request<{cart:Cart;warning?:string}>('/cart/items',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({product_id,quantity})})
    },
    setCartQuantity(token:string,id:number,quantity:number) {
      return request<{cart:Cart;warning?:string}>('/cart/items/'+id,{method:'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({quantity})})
    },
    login(email: string, password: string) {
      return request<Session>('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
    },
    logout(token: string) {
      return request('/auth/logout', {method: 'POST', headers: {Authorization: 'Bearer ' + token}})
    },
    saveSupplier(token:string, id:number | undefined, fields:Omit<Supplier,'id'|'is_active'>) {
      return request<{supplier:Supplier}>(id ? '/admin/suppliers/'+id : '/admin/suppliers', {
        method:id ? 'PUT' : 'POST',
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify(fields)
      })
    },
    setSupplierActive(token:string, id:number, active:boolean) {
      return request<{supplier:Supplier}>('/admin/suppliers/'+id+(active?'/activate':'/deactivate'), {
        method:'POST', headers:{Authorization:'Bearer '+token}
      })
    },
    suppliers(token:string, activeOnly=false) {
      return request<{suppliers:Supplier[]}>('/admin/suppliers'+(activeOnly?'?status=active':''), {headers:{Authorization:'Bearer '+token}})
    },
    staffQueue(token:string,status:string) {
      return request<{orders:QueueOrder[]}>('/staff/orders'+(status?'?'+new URLSearchParams({status}):''),{headers:{Authorization:'Bearer '+token}})
    },
    staffOrder(token:string,id:number) {
      return request<{order:StaffOrder}>('/staff/orders/'+id,{headers:{Authorization:'Bearer '+token}})
    },
    advanceStaffOrder(token:string,id:number,status:string,note:string) {
      const start=status==='Preparing'
      return request<{order:StaffOrder}>('/staff/orders/'+id+(start?'/start':'/status'),{
        method:start?'POST':'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify(start?{}:{status,note})
      })
    },
    customerOrders(token:string) {
      return request<{orders:CustomerOrderSummary[]}>('/admin/orders',{headers:{Authorization:'Bearer '+token}})
    },
    customerOrder(token:string,id:number) {
      return request<{order:CustomerOrder}>('/admin/orders/'+id,{headers:{Authorization:'Bearer '+token}})
    },
    cancelCustomerOrder(token:string,id:number,reason:string) {
      return request<{order:CustomerOrder}>('/admin/orders/'+id+'/cancel',{
        method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({reason})
      })
    },
    supplyOrders(token:string) {
      return request<{supplier_orders:SupplyOrderSummary[]}>('/admin/supplier-orders', {headers:{Authorization:'Bearer '+token}})
    },
    updateSupplyOrder(token:string, id:number, action:'send'|'cancel'|'receive', items?:{product_id:number;received_qty:number}[]) {
      return request<{supplier_order:SupplyOrder}>('/admin/supplier-orders/'+id+'/'+action, {
        method:'POST', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body: JSON.stringify(items ? {items} : {})
      })
    },
    supplyOrder(token: string, id:number) {
      return request<{supplier_order:SupplyOrder}>('/admin/supplier-orders/'+id, {headers:{Authorization:'Bearer '+token}})
    },
    createSupplyOrder,
    replenish(token:string, product:number, supplier:number, quantity:number, expected:string) {
      return createSupplyOrder(token,supplier,[{product_id:product,quantity}],expected)
    },
    alerts(token: string) {
      return request<{alerts: StockAlert[]}>('/admin/alerts', {headers: {Authorization: 'Bearer ' + token}})
    },
    stockReport(token:string) {
      return request<StockReport>('/admin/reports/stock', {headers:{Authorization:'Bearer '+token}})
    },
    supplierReport(token:string, from:string, to:string) {
      return request<SupplierReport>('/admin/reports/supplier-orders?'+new URLSearchParams({from,to}), {headers:{Authorization:'Bearer '+token}})
    },
    async reportCsv(token:string, kind:ReportKind, from:string, to:string) {
      const params=new URLSearchParams({format:'csv'})
      if(kind!=='stock'){params.set('from',from);params.set('to',to)}
      const response=await transport(base+'/admin/reports/'+kind+'?'+params,{headers:{Authorization:'Bearer '+token},cache:'no-store'})
      if(!response.ok)throw new ApiError(response.status,(await response.json().catch(()=>null))?.error || response.statusText)
      return response.blob()
    },
    sales(token: string, from: string, to: string) {
      return request<SalesReport>('/admin/reports/sales?from=' + from + '&to=' + to, {headers: {Authorization: 'Bearer ' + token}})
    },
    dashboard(token: string) {
      return request<AdminDashboard>('/admin/dashboard', {
        headers: { Authorization: 'Bearer ' + token },
      })
    },
  }
}













