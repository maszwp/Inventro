import {useEffect, useRef, useState, type FormEvent} from 'react'
import {Plus, Trash2, X} from 'lucide-react'
import {ApiError, type Product, type Supplier, type SupplyOrder, type createStoreApi} from './api'

type Props = {
  api: ReturnType<typeof createStoreApi>
  token: string
  t: (tr: string, en: string) => string
  expire: () => void
  close: () => void
  created: (order: SupplyOrder) => void
}

type Line = {key: number; product: string; quantity: string}
type Options = {suppliers: Supplier[]; products: Product[]}

export function NewSupplyOrder({api, token, t, expire, close, created}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const nextKey = useRef(2)
  const [lines, setLines] = useState<Line[]>([{key: 1, product: '', quantity: '1'}])
  const [supplier, setSupplier] = useState('')
  const [expected, setExpected] = useState('')
  const [options, setOptions] = useState<Options | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  useEffect(() => {
    let active = true
    setLoadFailed(false)
    setOptions(null)
    Promise.all([api.suppliers(token, true), api.products(token)])
      .then(([{suppliers}, {products}]) => {
        if (active) setOptions({suppliers, products})
      })
      .catch(cause => {
        if (!active) return
        if (cause instanceof ApiError && cause.status === 401) expire()
        else setLoadFailed(true)
      })
    return () => {active = false}
  }, [api, token, attempt])

  function changeLine(key: number, patch: Partial<Pick<Line, 'product' | 'quantity'>>) {
    setLines(current => current.map(line => line.key === key ? {...line, ...patch} : line))
    setError('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !options) return
    const items = lines.map(line => ({product_id: Number(line.product), quantity: Number(line.quantity)}))
    if (!supplier || !items.length || items.some(item => !item.product_id || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1_000_000)) {
      setError(t('Bir tedarikçi seçin ve her ürün için 1 ile 1.000.000 arasında bir miktar girin.', 'Choose a supplier and enter a quantity from 1 to 1,000,000 for each product.'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const {supplier_order} = await api.createSupplyOrder(token, Number(supplier), items, expected)
      created(supplier_order)
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        expire()
      } else if (cause instanceof ApiError && cause.message === 'This supplier is inactive') {
        setError(t('Bu tedarikçi artık etkin değil. Başka bir tedarikçi seçin.', 'This supplier is no longer active. Choose another supplier.'))
      } else if (cause instanceof ApiError && cause.status === 409 && cause.message.endsWith('already has an open supplier order')) {
        const name = cause.message.replace(/^'|' already has an open supplier order$/g, '')
        setError(t(name + ' için açık bir tedarik siparişi var. Bu ürünü değiştirin veya çıkarın.', name + ' already has an open supplier order. Change or remove this item.'))
      } else {
        setError(t('Sipariş oluşturulamadı. Bilgileri kontrol edip tekrar deneyin.', 'Could not create the order. Check the details and try again.'))
      }
    } finally {
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="productdialog drawer supply-create" aria-labelledby="create-supply-title" onCancel={event => {event.preventDefault(); if (!busy) close()}}>
    <header>
      <h2 id="create-supply-title">{t('Yeni tedarik siparişi', 'New supplier order')}</h2>
      <button type="button" aria-label={t('Kapat', 'Close')} onClick={close} disabled={busy}><X size={18}/></button>
    </header>
    {loadFailed ? <div className="supply-feedback">
      <p role="alert">{t('Tedarikçiler ve ürünler yüklenemedi.', 'Could not load suppliers and products.')}</p>
      <button type="button" className="secondary" onClick={() => setAttempt(n => n + 1)}>{t('Tekrar dene', 'Retry')}</button>
    </div> : !options ? <p role="status">{t('Yükleniyor…', 'Loading…')}</p> : !options.suppliers.length || !options.products.length ? <div className="supply-feedback">
      {!options.suppliers.length && <><p>{t('Sipariş oluşturmak için etkin bir tedarikçi ekleyin.', 'Add an active supplier to create an order.')}</p><a className="secondary" href="#suppliers">{t('Tedarikçileri yönet', 'Manage suppliers')}</a></>}
      {!options.products.length && <><p>{t('Sipariş oluşturmak için kataloğa bir ürün ekleyin.', 'Add a product to the catalogue to create an order.')}</p><a className="secondary" href="#products">{t('Ürünleri yönet', 'Manage products')}</a></>}
    </div> : <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <label>{t('Tedarikçi', 'Supplier')}
          <select required value={supplier} onChange={event => {setSupplier(event.target.value); setError('')}}>
            <option value="">{t('Tedarikçi seçin', 'Select a supplier')}</option>
            {options.suppliers.map(row => <option key={row.id} value={row.id}>{row.company_name}</option>)}
          </select>
        </label>
        <label>{t('Beklenen tarih (isteğe bağlı)', 'Expected date (optional)')}
          <input type="date" value={expected} onChange={event => setExpected(event.target.value)}/>
        </label>
        <h3>{t('Sipariş kalemleri', 'Order items')}</h3>
        {lines.map((line, index) => {
          const number = index + 1
          return <div className="supply-create-line" key={line.key}>
            <label>{t('Ürün', 'Product')} {number}
              <select required value={line.product} onChange={event => changeLine(line.key, {product: event.target.value})}>
                <option value="">{t('Ürün seçin', 'Select a product')}</option>
                {options.products.map(product => <option key={product.id} value={product.id} disabled={lines.some(other => other.key !== line.key && other.product === String(product.id))}>
                  {product.name} · {product.sku}{!product.is_active && t(' (pasif)', ' (inactive)')}
                </option>)}
              </select>
            </label>
            <div className="supply-line-quantity">
              <label>{t('Miktar', 'Quantity')} {number}
                <input type="number" min="1" max="1000000" step="1" required value={line.quantity} onChange={event => changeLine(line.key, {quantity: event.target.value})}/>
              </label>
              {lines.length > 1 && <button className="secondary" type="button" aria-label={t('Kalemi kaldır', 'Remove item') + ' ' + number} onClick={() => {setLines(current => current.filter(row => row.key !== line.key)); setError('')}}><Trash2 size={16}/></button>}
            </div>
          </div>
        })}
        <button type="button" className="secondary supply-add" disabled={lines.length >= options.products.length} onClick={() => {
          const key = nextKey.current++
          setLines(current => [...current, {key, product: '', quantity: '1'}])
        }}><Plus size={16}/>{t('Kalem ekle', 'Add item')}</button>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" className="secondary" onClick={close}>{t('Vazgeç', 'Cancel')}</button>
          <button type="submit" className="primary">{busy ? t('Kaydediliyor…', 'Saving…') : t('Sipariş oluştur', 'Create order')}</button>
        </footer>
      </fieldset>
    </form>}
  </dialog>
}
