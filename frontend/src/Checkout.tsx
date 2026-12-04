import {useEffect, useState, type FormEvent} from 'react'
import {ArrowLeft, CheckCircle2} from 'lucide-react'
import {ApiError, type Cart, type CustomerOrder, type createStoreApi} from './api'
import {customerLoginLink, type ShoppingProps} from './CustomerShop'
import {translations} from './orderStatus'

type Props = ShoppingProps & {
  api: ReturnType<typeof createStoreApi>
  lang: string
  t: (tr:string, en:string)=>string
  section: string
}

function handleExpired(error: unknown, props: Props) {
  if (!(error instanceof ApiError && error.status === 401)) return false
  props.updateCustomer(null)
  location.hash = customerLoginLink(props.section)
  return true
}

export function Checkout(props: Props) {
  const {api, customer, lang, t} = props
  const [cart, setCart] = useState<Cart | null>(null)
  const [deliveryAddress, setDeliveryAddress] = useState(customer?.user.address ?? '')
  const [contactPhone, setContactPhone] = useState(customer?.user.phone ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, refresh] = useState(0)
  useEffect(()=>{
    if (!customer) return
    let current = true
    setCart(null)
    api.cart(customer.token).then(r=>{if (current) setCart(r.cart)}).catch(e=>{
      if (current && !handleExpired(e,props)) setError(e.message)
    })
    return ()=>{current=false}
  },[api,customer,revision])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!customer || busy || !cart?.items.length || cart.items.some(i=>!i.available)) return
    const address = deliveryAddress.trim()
    const phone = contactPhone.trim()
    if (!phone || !address) {
      setError(t('Adres ve telefon girin.','Enter a delivery address and phone number.'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const {order} = await api.checkout(customer.token,address,phone)
      location.hash = 'shop/complete?order=' + order.id
    } catch (e) {
      if (!handleExpired(e,props)) {
        setError(e instanceof Error ? e.message : String(e))
        refresh(n=>n+1)
      }
    } finally {setBusy(false)}
  }

  const money = new Intl.NumberFormat(lang,{style:'currency',currency:'TRY'})
  const unavailable = cart?.items.some(i=>!i.available)
  return <main className="storemain catalog">
    <a className="storeback" href="#shop/cart"><ArrowLeft size={16}/>{t('Sepete dön','Back to cart')}</a>
    <h1>{t('Teslimat ve ödeme','Delivery and payment')}</h1>
    {error && <p role="alert">{error}</p>}
    {!cart && (error ? <button className="secondary" onClick={()=>{setError('');refresh(n=>n+1)}}>{t('Yenile','Refresh')}</button> : <p role="status">{t('Yükleniyor…','Loading…')}</p>)}
    {cart && (cart.items.length === 0 ? <p className="empty">{t('Sepetiniz boş.','Your cart is empty.')}</p> :
      <div className="checkout-grid">
        <form className="panel storefilters" onSubmit={submit}>
          <h2>{t('Teslimat bilgileri','Delivery details')}</h2>
          <label>{t('Adres','Address')}<textarea name="address" autoComplete="street-address" required maxLength={300} value={deliveryAddress} onChange={event=>setDeliveryAddress(event.target.value)}/></label>
          <label>{t('Telefon','Phone')}<input name="phone" type="tel" autoComplete="tel" required maxLength={30} value={contactPhone} onChange={event=>setContactPhone(event.target.value)}/></label>
          <p>{t('Ödeme simülasyonudur. Kart bilgisi gerekmez.','This is a payment simulation. No card details are needed.')}</p>
          <button className="primary" disabled={busy || unavailable}>{t('Sipariş oluştur','Place order')}</button>
        </form>
        <section className="panel storefilters">
          <h2>{t('Sipariş özeti','Order summary')}</h2>
          {cart.items.map(i=><div key={i.product_id}><p>{i.name} × {i.quantity}</p><strong>{money.format(i.subtotal)}</strong>
            {!i.available && <small>{t('Mevcut stok','Available stock')} · {i.stock_qty}</small>}</div>)}
          <h3>{t('Toplam','Total')} · {money.format(cart.total)}</h3>
          {unavailable && <a className="storeback" href="#shop/cart">{t('Sepetteki miktarları güncelle','Update quantities in your cart')}</a>}
        </section>
      </div>)}
  </main>
}

export function Complete(props: Props) {
  const {api,customer,t,lang,section} = props
  const id = new URLSearchParams(section.split('?')[1]).get('order') || ''
  const validId = /^[1-9]\d*$/.test(id)
  const [order,setOrder] = useState<CustomerOrder | null>(null)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [revision,refresh] = useState(0)
  useEffect(()=>{
    if (!customer || !validId) return
    let current=true
    setOrder(null)
    api.myOrder(customer.token,id).then(r=>{if(current)setOrder(r.order)}).catch(e=>{
      if(current && !handleExpired(e,props))setError(e.message)
    })
    return ()=>{current=false}
  },[api,customer,id,validId,revision])

  async function pay(simulate:'success'|'fail') {
    if (!customer || !order || busy) return
    setBusy(true);setError('')
    try {
      const result = await api.payOrder(customer.token,id,simulate)
      setOrder(result.order)
    } catch (e) {
      if (!handleExpired(e,props)) {
        // A stock conflict or lost response can change the stored order. Read its status before offering another payment.
        setOrder(null)
        setError(e instanceof Error ? e.message : String(e))
        refresh(n=>n+1)
      }
    } finally {setBusy(false)}
  }

  const payable = order?.status === 'Pending Payment' || order?.status === 'Payment Failed'
  const cancelled = order?.status === 'Cancelled'
  const paid = !cancelled && order?.payments.some(p=>p.result === 'success')
  const money = new Intl.NumberFormat(lang,{style:'currency',currency:'TRY'})
  return <main className="storemain"><section className="panel complete">
    {paid && <CheckCircle2 size={42} aria-hidden="true"/>}
    <h1>{cancelled?t('Sipariş iptal edildi','Order cancelled'):paid?t('Ödeme onaylandı','Payment confirmed'):t('Sipariş ödemesi','Order payment')}</h1>
    {!validId && <p role="alert">{t('Sipariş bulunamadı.','Order unavailable.')}</p>}
    {error && <p role="alert">{error}</p>}
    {validId && !order && (error ? <button className="secondary" onClick={()=>{setError('');refresh(n=>n+1)}}>{t('Yenile','Refresh')}</button> : <p role="status">{t('Yükleniyor…','Loading…')}</p>)}
    {order && <>
      <h2>{order.order_number}</h2><p role="status">{t(translations[order.status] || order.status,order.status)}</p>
      <p>{t('Toplam','Total')} · {money.format(order.total_amount)}</p>
      {payable && <div className="pay-actions"><p>{t('Simüle edilen ödeme sonucunu seçin.','Choose a simulated payment result.')}</p>
        <button className="primary" disabled={busy} onClick={()=>void pay('success')}>{t('Başarılı ödemeyi simüle et','Simulate successful payment')}</button>
        <button className="secondary" disabled={busy} onClick={()=>void pay('fail')}>{t('Başarısız ödemeyi simüle et','Simulate failed payment')}</button>
      </div>}
      {order.status==='Cancelled' && <a className="browse-link" href="#shop/cart">{t('Sepete dön','Back to cart')}</a>}
      <a className="browse-link" href={'#shop/orders/'+order.id}>{t('Sipariş ayrıntıları','View order details')}</a>
    </>}
    <a className="browse-link" href="#shop/orders">{t('Siparişlerim','My orders')}</a>
  </section></main>
}
