import {useEffect,useRef,useState,type FormEvent} from 'react'
import {RefreshCw,Search,X} from 'lucide-react'
import {ApiError,type createStoreApi,type QueueOrder,type StaffOrder} from './api'
import {translations} from './orderStatus'
import './staffQueue.css'

type Props={api:ReturnType<typeof createStoreApi>;token:string;t:(tr:string,en:string)=>string;lang:string;expire:()=>void}
const stages=['Confirmed','Preparing','Ready for Dispatch','Shipped','Delivered']
const actions:Record<string,[string,string]>={
  Preparing:['Hazırlamaya başla','Start preparing'],
  'Ready for Dispatch':['Sevkiyata hazır olarak işaretle','Mark ready for dispatch'],
  Shipped:['Gönderildi olarak işaretle','Mark shipped'],
  Delivered:['Teslim edildi olarak işaretle','Mark delivered']
}
const historyNotes:Record<string,string>={
  'Order created':'Sipariş oluşturuldu',
  'Replaced by a new checkout':'Yeni bir siparişle değiştirildi',
  'Payment retry':'Ödeme yeniden denendi',
  'Simulated payment failed':'Ödeme simülasyonu başarısız oldu',
  'Items sold out before payment':'Ödemeden önce ürünler tükendi',
  'Simulated payment successful':'Ödeme simülasyonu başarılı oldu',
  'Preparation started':'Hazırlık başladı'
}
function linkedOrder(){
  const [route,query]=location.hash.slice(1).split('?')
  const value=new URLSearchParams(query).get('order')??''
  const id=Number(value)
  return route==='queue' && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(id)?id:null
}

export function StaffQueue(props:Props){
  const {api,token,t,expire,lang}=props
  const [rows,setRows]=useState<QueueOrder[]>([]),[query,search]=useState(''),[status,filter]=useState('')
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[revision,reload]=useState(0)
  const [selected,select]=useState<number|null>(linkedOrder)
  useEffect(()=>{
    const navigate=()=>select(linkedOrder())
    window.addEventListener('hashchange',navigate)
    return ()=>window.removeEventListener('hashchange',navigate)
  },[])
  function closeOrder(){
    select(null)
    if(linkedOrder())location.replace('#queue')
  }
  useEffect(()=>{
    let current=true
    setLoading(true);setError('')
    api.staffQueue(token,status).then(r=>{if(current)setRows(r.orders)})
      .catch(e=>{if(current){if(e instanceof ApiError&&e.status===401)expire();else setError(e.message)}})
      .finally(()=>{if(current)setLoading(false)})
    return ()=>{current=false}
  },[api,token,status,revision])
  const searchTerm=query.trim().toLocaleLowerCase(lang)
  const matches=rows.filter(r=>(r.order_number+' '+r.customer_name).toLocaleLowerCase(lang).includes(searchTerm))
  const money=new Intl.NumberFormat(lang,{style:'currency',currency:'TRY'})
  return <main className="catalog"><div className="sectionhead"><div><h1>{t('Sipariş Kuyruğu','Order queue')}</h1><p>{t('Siparişleri en eskiden başlayarak hazırlayın ve teslimatlarını takip edin.','Prepare orders oldest first and track them through delivery.')}</p></div>
    <button className="refresh" disabled={loading} onClick={()=>reload(v=>v+1)}><RefreshCw size={16}/>{t('Yenile','Refresh')}</button></div>
    <div className="filters"><label className="searchfield"><Search size={16}/><input aria-label={t('Sipariş ara','Search orders')} placeholder={t('Sipariş no veya müşteri…','Order number or customer…')} value={query} onChange={e=>search(e.target.value)}/></label>
    <select aria-label={t('Durum','Status')} value={status} onChange={e=>filter(e.target.value)}><option value="">{t('Hazırlama kuyruğu','Fulfilment queue')}</option>{stages.map(s=><option key={s} value={s}>{t(translations[s],s)}</option>)}</select></div>
    {error?<p role="alert">{error}</p>:loading?<p role="status">{t('Yükleniyor…','Loading…')}</p>:
    <section className="panel invlist staff-queue"><table><thead><tr>{[t('Sipariş','Order'),t('Müşteri','Customer'),t('Adet','Units'),t('Toplam','Total'),t('Durum','Status'),t('İşlemler','Actions')].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{matches.map(r=><tr key={r.id}>
      <td><strong>{r.order_number}</strong><small>{new Date(r.created_at.replace(' ','T')+'Z').toLocaleString(lang,{dateStyle:'medium',timeStyle:'short'})}</small></td>
      <td data-label={t('Müşteri','Customer')}>{r.customer_name}</td><td data-label={t('Adet','Units')}>{r.item_count}</td>
      <td data-label={t('Toplam','Total')}>{money.format(r.total_amount)}</td>
      <td><span className="staff-status" data-status={r.status}>{t(translations[r.status]??r.status,r.status)}</span></td>
      <td><button className="secondary" onClick={()=>select(r.id)}>{t('Görüntüle','View order')}</button></td>
    </tr>)}</tbody></table>
    {!matches.length&&<p className="empty">{t('Bu görünümde sipariş yok.','No orders in this view.')}</p>}</section>}
    {selected!==null&&<Fulfilment key={selected} {...props} id={selected} close={closeOrder} changed={()=>reload(v=>v+1)}/>}</main>
}

function Fulfilment({api,token,t,id,lang,expire,close,changed}:Props&{id:number;close:()=>void;changed:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [order,setOrder]=useState<StaffOrder|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const [revision,reload]=useState(0),[loadFailed,setLoadFailed]=useState(false)
  function fail(e:unknown){if(e instanceof ApiError&&e.status===401)expire();else setError(e instanceof Error?e.message:String(e))}
  useEffect(()=>{const el=dialog.current;el?.showModal();return ()=>el?.close()},[])
  useEffect(()=>{
    let current=true
    setLoadFailed(false)
    api.staffOrder(token,id).then(r=>{if(current)setOrder(r.order)}).catch(e=>{
      if(current){setLoadFailed(true);fail(e)}
    })
    return ()=>{current=false}
  },[api,token,id,revision])
  async function advance(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(busy||!order?.next_status)return
    const note=String(new FormData(e.currentTarget).get('note')??'').trim()
    setBusy(true);setError('')
    try{const r=await api.advanceStaffOrder(token,id,order.next_status,note);setOrder(r.order);changed()}
    catch(e){fail(e);setOrder(null);reload(n=>n+1);changed()}
    finally{setBusy(false)}
  }
  const action=order?.next_status && actions[order.next_status]
  const stage=order ? stages.indexOf(order.status) : -1
  const money=new Intl.NumberFormat(lang,{style:'currency',currency:'TRY'})
  return <dialog ref={dialog} className="productdialog drawer staff-order" aria-labelledby="queue-title" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <header><h2 id="queue-title">{order?.order_number??t('Sipariş','Order')}</h2><button aria-label={t('Kapat','Close')} disabled={busy} onClick={close}><X size={18}/></button></header>
    {error&&<p role="alert">{error}</p>}
    {order?<><div className="invsummary">
      <b className="staff-status" data-status={order.status}>{t(translations[order.status]??order.status,order.status)}</b>
      <dl>
        <div><dt>{t('Müşteri','Customer')}</dt><dd><strong>{order.customer_name}</strong><small>{order.customer_email}</small><small>{order.contact_phone}</small></dd></div>
        <div><dt>{t('Teslimat adresi','Delivery address')}</dt><dd>{order.delivery_address}</dd></div>
      </dl>
    </div>
    {stage>=0&&<ol className="staff-progress" aria-label={t('Sipariş aşamaları','Fulfilment progress')}>
      {stages.map((s,i)=><li key={s} className={i<=stage?'reached':''} aria-current={i===stage?'step':undefined}>{t(translations[s],s)}</li>)}
    </ol>}
    <section className="movements"><h3>{t('Hazırlanacak ürünler','Order items')}</h3>{order.items.map(i=><article className="staff-item" key={i.product_id}>
      <div><strong>{i.product_name}</strong><small>{i.quantity} × {money.format(i.unit_price)}</small></div><b>{money.format(i.line_total)}</b>
    </article>)}
    <div className="staff-total"><strong>{t('Toplam','Total')}</strong><b>{money.format(order.total_amount)}</b></div></section>
    {action&&<form key={order.status} onSubmit={advance}><fieldset disabled={busy}>{order.next_status!=='Preparing'&&<label>{t('Not (isteğe bağlı)','Note (optional)')}<textarea name="note" maxLength={300} rows={2}/></label>}<footer><button className="primary">{t(...action)}</button></footer></fieldset></form>}
    <section className="movements"><h3>{t('Sipariş geçmişi','Order history')}</h3>{order.status_history.map((h,i)=><article key={i}><strong>{t(translations[h.new_status]??h.new_status,h.new_status)}</strong><small>{new Date(h.changed_at.replace(' ','T')+'Z').toLocaleString(lang,{dateStyle:'medium',timeStyle:'short'})} · {h.changed_by||'—'}</small>{h.note&&<p>{t(Object.hasOwn(historyNotes,h.note)?historyNotes[h.note]:h.note,h.note)}</p>}</article>)}</section></>:
      loadFailed?<button className="secondary" onClick={()=>{setError('');reload(n=>n+1)}}>{t('Yenile','Refresh')}</button>:<p role="status">{t('Yükleniyor…','Loading…')}</p>}
  </dialog>
}
