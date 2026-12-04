import {useEffect, useRef, useState, type FormEvent} from 'react'
import {Plus, RefreshCw, Search, X} from 'lucide-react'
import {ApiError, type createStoreApi, type SupplyOrder, type SupplyOrderSummary} from './api'
import {NewSupplyOrder} from './NewSupplyOrder'
import './supplierOrders.css'

type Props = {api:ReturnType<typeof createStoreApi>; token:string; t:(tr:string,en:string)=>string; expire:()=>void}
const statuses:Record<string,string> = {
  Ordered:'Sipariş verildi', Sent:'Gönderildi', 'Partially Received':'Kısmen teslim alındı',
  Received:'Teslim alındı', Cancelled:'İptal edildi'
}

export function SupplierOrders(props:Props){
  const {api,token,t,expire}=props
  const [rows,setRows]=useState<SupplyOrderSummary[]>([])
  const [query,search]=useState(''), [status,setStatus]=useState('')
  const [revision,reload]=useState(0), [loading,setLoading]=useState(true), [error,setError]=useState('')
  const [selected,select]=useState<{id:number;order?:SupplyOrder}|null>(null)
  const [creating,setCreating]=useState(false)
  useEffect(()=>{
    let current=true
    setLoading(true);setError('')
    api.supplyOrders(token).then(r=>{if(current)setRows(r.supplier_orders)})
      .catch(e=>{if(current){if(e instanceof ApiError && e.status===401)expire();else setError(e.message)}})
      .finally(()=>{if(current)setLoading(false)})
    return ()=>{current=false}
  },[api,token,revision])
  const matches=rows.filter(r=>(!status||status===r.status) && ('#'+r.id+' '+r.supplier_name).toLowerCase().includes(query.trim().toLowerCase()))
  return <main className="catalog supply-orders"><div className="sectionhead"><div><h1>{t('Tedarik Siparişleri','Supplier orders')}</h1><p>{t('Tedarik siparişlerini takip edin ve teslim alınan miktarları kaydedin.','Track supply orders and record incoming stock.')}</p></div>
    <div className="supply-toolbar">
      <button className="refresh" disabled={loading} onClick={()=>reload(v=>v+1)}><RefreshCw size={16}/>{t('Yenile','Refresh')}</button>
      <button className="primary" onClick={()=>setCreating(true)}><Plus size={16}/>{t('Yeni sipariş','New order')}</button>
    </div></div>
    <div className="filters"><label className="searchfield"><Search size={16}/><input aria-label={t('Sipariş ara','Search orders')} placeholder={t('Sipariş no veya tedarikçi…','Order number or supplier…')} value={query} onChange={e=>search(e.target.value)}/></label>
    <select aria-label={t('Durum','Status')} value={status} onChange={e=>setStatus(e.target.value)}><option value="">{t('Tüm durumlar','All statuses')}</option>{Object.entries(statuses).map(([v,tr])=><option key={v} value={v}>{t(tr,v)}</option>)}</select>
    <a className="secondary" href="#stock">{t('Stok uyarılarından sipariş oluştur','Order from stock alerts')}</a></div>
    {error?<p role="alert">{error}</p>:loading?<p role="status">{t('Yükleniyor…','Loading…')}</p>:
    <section className="panel invlist"><table><thead><tr>{[t('Sipariş','Order'),t('Tedarikçi','Supplier'),t('Beklenen tarih','Expected date'),t('Durum','Status'),t('İşlemler','Actions')].map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{matches.map(r=><tr key={r.id}><td><strong>#{r.id}</strong><small>{r.created_at.slice(0,10)}</small></td><td>{r.supplier_name}</td><td data-label={t('Beklenen tarih','Expected date')}>{r.expected_date||'—'}</td><td>{t(statuses[r.status]??r.status,r.status)}</td><td><button className="secondary" onClick={()=>select({id:r.id})}>{t('Görüntüle','View order')}</button></td></tr>)}</tbody></table>
    {!matches.length&&<p className="empty">{rows.length?t('Eşleşen sipariş bulunamadı.','No matching orders.'):t('Henüz tedarik siparişi yok.','No supplier orders yet.')}</p>}</section>}
    {creating&&<NewSupplyOrder {...props} close={()=>setCreating(false)} created={order=>{
      setCreating(false);select({id:order.id,order});reload(v=>v+1)
    }}/>}
    {selected&&<OrderDetails {...props} id={selected.id} initialOrder={selected.order} close={()=>select(null)} changed={()=>reload(v=>v+1)}/>}</main>
}

function OrderDetails({api,token,t,expire,id,initialOrder,close,changed}:Props & {id:number;initialOrder?:SupplyOrder;close:()=>void;changed:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [order,setOrder]=useState<SupplyOrder|null>(initialOrder??null)
  const [attempt,retry]=useState(0)
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const [mode,setMode]=useState<'view'|'receive'|'cancel'>('view')
  function fail(e:unknown){if(e instanceof ApiError&&e.status===401)expire();else setError(e instanceof Error?e.message:String(e))}
  useEffect(()=>{
    const el=dialog.current;el?.showModal()
    return ()=>el?.close()
  },[])
  useEffect(()=>{
    if(initialOrder && !attempt)return
    let active=true
    setError('')
    api.supplyOrder(token,id).then(r=>{if(active)setOrder(r.supplier_order)}).catch(e=>{if(active)fail(e)})
    return ()=>{active=false}
  },[api,token,id,initialOrder,attempt])
  async function update(action:'send'|'cancel'|'receive',items?:{product_id:number;received_qty:number}[]){
    if(busy)return
    setBusy(true);setError('')
    try{const r=await api.updateSupplyOrder(token,id,action,items);setOrder(r.supplier_order);setMode('view');changed()}
    catch(e){fail(e);setMode('view');setOrder(null);try{const r=await api.supplyOrder(token,id);setOrder(r.supplier_order);changed()}catch(refreshError){fail(refreshError)}}
    finally{setBusy(false)}
  }
  function receive(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const form=new FormData(event.currentTarget)
    const items=(order?.items??[]).map(i=>({product_id:i.product_id,received_qty:Number(form.get(String(i.product_id)))})).filter(i=>i.received_qty>0)
    if(!items.length){setError(t('Bir teslim miktarı girin.','Enter a received quantity for at least one product.'));return}
    void update('receive',items)
  }
  const cancellable=order?.status==='Ordered'||order?.status==='Sent'
  return <dialog ref={dialog} className="productdialog drawer" aria-labelledby="supply-title" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <header><h2 id="supply-title">{t('Tedarik siparişi','Supplier order')} #{id}</h2><button aria-label={t('Kapat','Close')} disabled={busy} onClick={close}><X size={18}/></button></header>
    {error&&<p role="alert">{error}</p>}
    {error&&!order&&<button type="button" className="secondary" onClick={()=>retry(n=>n+1)}>{t('Tekrar dene','Retry')}</button>}
    {order?<><div className="invsummary"><strong>{order.supplier_name}</strong><p>{t(statuses[order.status]??order.status,order.status)}</p>{order.expected_date&&<small>{t('Beklenen tarih','Expected date')} · {order.expected_date}</small>}</div>
    <form onSubmit={receive}><fieldset disabled={busy}><div className="movements">{order.items.map(i=>{
      const remaining=i.ordered_qty-i.received_qty
      return <article key={i.product_id}><strong>{i.name}</strong><p>{t('Sipariş edilen','Ordered')} · {i.ordered_qty}　{t('Teslim alınan','Received')} · {i.received_qty}</p><small>{t('Kalan','Remaining')} · {remaining}</small>
      {mode==='receive'&&remaining>0&&<label>{t('Bu teslimat','This delivery')} · {i.name}<input type="number" step="1" min="0" max={remaining} name={String(i.product_id)} defaultValue="0"/></label>}</article>
    })}</div>
    {mode==='cancel'&&<p>{t('Bu siparişi iptal etmek istiyor musunuz?','Cancel this supplier order?')}</p>}
    <footer style={{flexWrap:'wrap'}}>{mode==='view'?<>
      {order.status==='Ordered'&&<button type="button" className="secondary" onClick={()=>void update('send')}>{t('Gönderildi olarak işaretle','Mark sent')}</button>}
      {cancellable&&<button type="button" className="secondary" onClick={()=>{setMode('cancel');setError('')}}>{t('Siparişi iptal et','Cancel order')}</button>}
      {(cancellable||order.status==='Partially Received')&&<button type="button" className="primary" onClick={()=>{setMode('receive');setError('')}}>{t('Teslim al','Receive stock')}</button>}
    </>:<><button type="button" className="secondary" onClick={()=>{setMode('view');setError('')}}>{t('Geri','Back')}</button>
      {mode==='cancel'?<button type="button" className="primary" onClick={()=>void update('cancel')}>{t('İptali onayla','Confirm cancellation')}</button>:<button className="primary" type="submit">{t('Teslimatı kaydet','Record receipt')}</button>}</>}</footer></fieldset></form></>:!error&&<p>{t('Yükleniyor…','Loading…')}</p>}
  </dialog>
}
