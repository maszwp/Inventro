import {useEffect, useState} from 'react'
import {ArrowLeft, ChevronRight, RefreshCw} from 'lucide-react'
import {ApiError, type CustomerOrder, type MyOrderSummary, type OrderTracking, type createStoreApi} from './api'
import {customerLoginLink, type ShoppingProps} from './CustomerShop'
import {translations} from './orderStatus'
import './myOrders.css'

type Props = ShoppingProps & {
  api: ReturnType<typeof createStoreApi>
  section: string
  lang: string
  t: (tr: string, en: string) => string
  orderId?: string
}

type Result =
  | {kind: 'list'; orders: MyOrderSummary[]}
  | {kind: 'detail'; order: CustomerOrder; tracking: OrderTracking}

export function MyOrders(props: Props) {
  return <OrderView key={props.customer?.user.id + '/' + (props.orderId ?? '')} {...props}/>
}

function OrderView({api, customer, updateCustomer, section, lang, t, orderId}: Props) {
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [loading, setLoading] = useState(true)
  const [revision, refresh] = useState(0)
  const [status, setStatus] = useState('')
  const token = customer?.token

  useEffect(() => {
    if (!token) return
    let current = true
    setLoading(true)
    setError(null)
    async function read(token: string): Promise<Result> {
      if (!orderId) {
        const {orders} = await api.myOrders(token)
        return {kind: 'list', orders}
      }
      const [{order}, tracking] = await Promise.all([api.myOrder(token, orderId), api.trackOrder(token, orderId)])
      return {kind: 'detail', order, tracking}
    }
    read(token).then(data => {
      if (current) setResult(data)
    }).catch((failure: Error) => {
      if (current) {
        setError(failure)
        setResult(null)
      }
    }).finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [api, token, orderId, revision])

  useEffect(() => {
    if (error instanceof ApiError && error.status === 401) {
      updateCustomer(null)
      location.hash = customerLoginLink(section)
    }
  }, [error, section, updateCustomer])

  const currency = new Intl.NumberFormat(lang, {style: 'currency', currency: 'TRY'})
  const dateTime = new Intl.DateTimeFormat(lang, {dateStyle: 'medium', timeStyle: 'short'})
  function timestamp(value: string) {
    // SQLite records these timestamps in UTC, without an offset.
    return dateTime.format(new Date(value.replace(' ', 'T') + 'Z'))
  }
  function statusLabel(value: string) { return t(translations[value] ?? value, value) }
  const visible = result?.kind === 'list' ? result.orders.filter(order => !status || order.status === status) : []
  return <main className="storemain catalog my-orders">
    <a className="storeback" href={orderId ? '#shop/orders' : '#shop'}>
      <ArrowLeft size={16}/>{orderId ? t('Siparişlerime dön', 'Back to my orders') : t('Mağazaya dön', 'Back to store')}
    </a>
    <div className="sectionhead">
      <h1>{orderId ? (result?.kind === 'detail' ? result.order.order_number : t('Sipariş ayrıntıları', 'Order details')) : t('Siparişlerim', 'My orders')}</h1>
      <button className="refresh" aria-label={t('Yenile', 'Refresh')} disabled={loading} onClick={() => refresh(n => n + 1)}>
        <RefreshCw size={16}/>{t('Yenile', 'Refresh')}
      </button>
    </div>
    {error && <p role="alert">{error instanceof ApiError && error.status === 404
      ? t('Bu sipariş bulunamadı.', 'This order is unavailable.') : t('Sipariş bilgileri yüklenemedi. Tekrar deneyin.', 'Could not load your order information. Please refresh.')}</p>}
    {loading && !result && <p role="status">{t('Yükleniyor…', 'Loading…')}</p>}
    {result?.kind === 'list' && <>
      {result.orders.length > 0 && <label className="order-filter">{t('Durum', 'Status')}
        <select value={status} onChange={event => setStatus(event.target.value)}>
          <option value="">{t('Tümü', 'All statuses')}</option>
          {Object.keys(translations).map(value => <option key={value} value={value}>{statusLabel(value)}</option>)}
        </select>
      </label>}
      {visible.length ? <ul className="order-cards">{visible.map(order => <li key={order.id}>
        <a className="panel order-card" href={'#shop/orders/' + order.id}>
          <div><strong>{order.order_number}</strong><small>{timestamp(order.created_at)}</small></div>
          <div><span>{statusLabel(order.status)}</span><small>{t('Adet', 'Units')} · {order.item_count}</small></div>
          <strong>{currency.format(order.total_amount)}</strong><ChevronRight size={18} aria-hidden="true"/>
        </a>
      </li>)}</ul> : <p className="panel empty">{status ? t('Bu durumda sipariş yok.', 'No orders with this status.') : t('Henüz siparişiniz yok.', 'You have no orders yet.')}</p>}
    </>}
    {result?.kind === 'detail' && <div className="my-order-layout">
      <section className="panel my-order-summary">
        <h2>{t('Sipariş özeti', 'Order summary')}</h2>
        <small>{timestamp(result.order.created_at)}</small>
        <ul>{result.order.items.map(item => <li className="order-line" key={item.product_id}>
          <div><strong>{item.product_name}</strong><small>{item.quantity} × {currency.format(item.unit_price)}</small></div>
          <span>{currency.format(item.line_total)}</span>
        </li>)}</ul>
        <div className="order-total"><span>{t('Toplam', 'Total')}</span><strong>{currency.format(result.order.total_amount)}</strong></div>
        <h3>{t('Teslimat bilgileri', 'Delivery details')}</h3>
        <p>{result.order.delivery_address}</p><small>{result.order.contact_phone}</small>
        {['Pending Payment','Payment Failed'].includes(result.tracking.current_status) &&
          <a className="primary" href={'#shop/complete?order=' + result.order.id}>{t('Ödemeye devam et', 'Continue to payment')}</a>}
      </section>
      <section className="panel my-order-tracking">
        <h2>{t('Sipariş takibi', 'Order tracking')}</h2>
        <p>{statusLabel(result.tracking.current_status)}</p>
        <ol>{result.tracking.timeline.map((event, index) => <li key={index}>
          <strong>{statusLabel(event.status)}</strong><small>{timestamp(event.changed_at)}</small>
        </li>)}</ol>
      </section>
    </div>}
  </main>
}
