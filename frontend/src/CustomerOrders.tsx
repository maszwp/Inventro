import {useEffect,useRef,useState,type FormEvent} from 'react'
import {RefreshCw,Search,X} from 'lucide-react'
import {ApiError,type CustomerOrder,type CustomerOrderSummary,type createStoreApi} from './api'
import {translations} from './orderStatus'

type Props={api:ReturnType<typeof createStoreApi>;token:string;t:(tr:string,en:string)=>string;lang:string;expire:()=>void}
const cancellable=new Set(['Pending Payment','Payment Failed','Confirmed','Preparing','Ready for Dispatch'])

export function CustomerOrders(props:Props){
  const {api,token,t,lang,expire}=props
  const [rows,setRows]=useState<CustomerOrderSummary[]>([])
  const [query,search]=useState(''),[status,filter]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('')
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[revision,reload]=useState(0)
  const [selected,select]=useState<number|null>(null)
  useEffect(()=>{
    let current=true
    setLoading(true);setError('')
    api.customerOrders(token).then(r=>{if(current)setRows(r.orders)})
      .catch(e=>{if(current){if(e instanceof ApiError&&e.status===401)expire();else setError(e.message)}})
      .finally(()=>{if(current)setLoading(false)})
    return ()=>{current=false}
  },[api,token,revision])
  const matches=rows.filter(r=>{
    const day=r.created_at.slice(0,10)
    return (!status||r.status===status)&&(!from||day>=from)&&(!to||day<=to)&&
      [r.order_number,r.customer_name,r.customer_email].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  })
  const money=new Intl.NumberFormat(lang,{style:'currency',currency:'TRY'})
  return <main className="catalog"><div className="sectionhead"><div><h1>{t('Müşteri Siparişleri','Customer orders')}</h1><p>{t('Müşteri siparişlerini, ödemeleri ve sipariş geçmişini inceleyin.','Review purchases, payments and order history.')}</p></div>
    <button className="refresh" disabled={loading} onClick={()=>reload(v=>v+1)}><RefreshCw size={16}/>{t('Yenile','Refresh')}</button></div>
    <div className="filters" style={{flexWrap:'wrap'}}><label className="searchfield"><Search size={16}/><input aria-label={t('Sipariş ara','Search orders')} placeholder={t('Sipariş no, müşteri veya e-posta…','Order number, customer or email…')} value={query} onChange={e=>search(e.target.value)}/></label>
    <select aria-label={t('Durum','Status')} value={status} onChange={e=>filter(e.target.value)}><option value="">{t('Tüm durumlar','All statuses')}</option>{Object.entries(translations).map(([v,tr])=><option key={v} value={v}>{t(tr,v)}</option>)}</select>
    <label>{t('Başlangıç','From')} <input type="date" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label><label>{t('Bitiş','To')} <input type="date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label></div>
    {error?<p role="alert">{error}</p>:loading?<p role="status">{t('Yükleniyor…','Loading…')}</p>:
    <section className="panel invlist"><table><thead><tr>{[t('Sipariş','Order'),t('Müşteri','Customer'),t('Toplam','Total'),t('Durum','Status'),t('İşlemler','Actions')].map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{matches.map(r=><tr key={r.id}><td><strong>{r.order_number}</strong><small>{r.created_at.slice(0,10)}</small></td><td style={{overflowWrap:'anywhere'}}>{r.customer_name}<small>{r.customer_email}</small></td><td>{money.format(r.total_amount)}</td><td>{t(translations[r.status]??r.status,r.status)}</td><td><button className="secondary" onClick={()=>select(r.id)}>{t('Görüntüle','View order')}</button></td></tr>)}</tbody></table>
    {!matches.length&&<p className="empty">{rows.length?t('Eşleşen sipariş bulunamadı.','No matching orders.'):t('Henüz müşteri siparişi yok.','No customer orders yet.')}</p>}</section>}
    {selected!==null&&<Details {...props} id={selected} close={()=>select(null)} changed={()=>reload(v=>v+1)}/>}</main>
}

function Details({api,token,t,lang,expire,id,close,changed}:Props&{id:number;close:()=>void;changed:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [order,setOrder]=useState<CustomerOrder|null>(null)
  const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const [revision,reload]=useState(0)
  function fail(e:unknown){if(e instanceof ApiError&&e.status===401)expire();else setError(e instanceof Error?e.message:String(e))}
  useEffect(()=>{
    const el=dialog.current;el?.showModal()
    return ()=>el?.close()
  },[])
  useEffect(()=>{
    let current=true
    api.customerOrder(token,id).then(r=>{if(current)setOrder(r.order)}).catch(e=>{if(current)fail(e)})
    return ()=>{current=false}
  },[api,token,id,revision])
  async function cancel(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(busy)return
    const reason=String(new FormData(event.currentTarget).get('reason')??'').trim()
    if(!reason)return
    setBusy(true);setError('')
    try{const r=await api.cancelCustomerOrder(token,id,reason);setOrder(r.order);setConfirm(false);changed()}
    catch(e){fail(e);setConfirm(false);setOrder(null);reload(v=>v+1);changed()}
    finally{setBusy(false)}
  }
  const money=new Intl.NumberFormat(lang,{style:'currency',currency:'TRY'})
  const label=(s:string)=>t(translations[s]??s,s)
  return <dialog ref={dialog} className="productdialog drawer" aria-labelledby="customer-order-title" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <header><h2 id="customer-order-title">{order?.order_number??t('Sipariş','Order')}</h2><button disabled={busy} aria-label={t('Kapat','Close')} onClick={close}><X size={18}/></button></header>
    {error&&<p role="alert">{error}</p>}{order?<><div className="invsummary"><strong>{order.customer_name}</strong><small>{order.customer_email} · {order.contact_phone}</small><p>{order.delivery_address}</p><p>{label(order.status)} <b>{money.format(order.total_amount)}</b></p></div>
    <section className="movements"><h3>{t('Ürünler','Items')}</h3>{order.items.map(i=><article key={i.product_id}><strong>{i.product_name}</strong><p>{i.quantity} × {money.format(i.unit_price)} = {money.format(i.line_total)}</p></article>)}</section>
    <section className="movements"><h3>{t('Ödemeler','Payments')}</h3>{order.payments.length?order.payments.map((p,i)=><article key={i}><strong>{money.format(p.amount)} · {p.result}</strong><small>{p.created_at} · {p.reference}</small></article>):<p>{t('Ödeme kaydı yok.','No payments recorded.')}</p>}</section>
    <section className="movements"><h3>{t('Sipariş geçmişi','Order history')}</h3>{order.status_history.map((h,i)=><article key={i}><strong>{label(h.new_status)}</strong><small>{h.changed_at} · {h.changed_by||'—'}</small><p>{h.note}</p></article>)}</section>
    {cancellable.has(order.status)&&(confirm?<form onSubmit={cancel}><fieldset disabled={busy}><label>{t('İptal nedeni','Cancellation reason')}<input name="reason" maxLength={300} required pattern=".*\S.*"/></label>
    <footer><button type="button" className="secondary" onClick={()=>setConfirm(false)}>{t('Geri','Back')}</button><button className="primary">{t('İptali onayla','Confirm cancellation')}</button></footer></fieldset></form>:
    <button className="secondary" onClick={()=>setConfirm(true)}>{t('Siparişi iptal et','Cancel order')}</button>)}</>:!error&&<p>{t('Yükleniyor…','Loading…')}</p>}
  </dialog>
}
