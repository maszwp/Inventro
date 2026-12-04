import {useEffect, useRef, useState, type FormEvent} from 'react'
import {RefreshCw, Search, X} from 'lucide-react'
import {ApiError, type StockAlert, type SupplyOrder, type createStoreApi} from './api'

type Props = {api:ReturnType<typeof createStoreApi>; token:string; t:(tr:string,en:string)=>string; expire:()=>void}
type Selection = {row:StockAlert; orderId?:number}

export function StockAlerts(props:Props){
  const {api,token,t,expire}=props
  const [rows,setRows]=useState<StockAlert[]>([])
  const [query,setQuery]=useState(''), [revision,reload]=useState(0)
  const [loading,setLoading]=useState(true), [error,setError]=useState('')
  const [selection,select]=useState<Selection|null>(null), [created,setCreated]=useState<number|null>(null)
  const [page,setPage]=useState(1), [size,setSize]=useState(10)
  useEffect(()=>{
    let current=true
    setLoading(true);setError('')
    api.alerts(token).then(({alerts})=>{if(current)setRows(alerts)})
      .catch(e=>{if(current){if(e instanceof ApiError && e.status===401)expire();else setError(e.message)}})
      .finally(()=>{if(current)setLoading(false)})
    return ()=>{current=false}
  },[api,token,revision])
  const matches=rows.filter(r=>(r.name+' '+r.sku).toLowerCase().includes(query.trim().toLowerCase()))
  const pages=Math.max(1,Math.ceil(matches.length/size)),current=Math.min(page,pages)
  const stock=t('Mevcut stok','Current stock'),threshold=t('Eşik','Threshold')
  return <main className="catalog">
    <div className="sectionhead"><div><h1>{t('Stok Uyarıları','Stock alerts')}</h1><p>{t('Eşik değerine ulaşan ürünleri inceleyin ve tedarik siparişi oluşturun.','Review products at or below their stock threshold and order replenishments.')}</p></div>
      <button className="refresh" disabled={loading} onClick={()=>reload(v=>v+1)}><RefreshCw size={16}/>{t('Yenile','Refresh')}</button></div>
    <div className="filters"><label className="searchfield"><Search size={16}/><input aria-label={t('Ürün ara','Search products')} placeholder={t('Ürün ara (ad, SKU…)','Search products (name, SKU…)')} value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}}/></label></div>
    {created!==null&&<p role="status" className="saved">{t('Tedarik siparişi oluşturuldu','Supplier order created')} · #{created}</p>}
    {error?<p role="alert">{error}</p>:loading?<p role="status">{t('Yükleniyor…','Loading…')}</p>:
    <section className="panel invlist"><table><thead><tr>{[t('Ürün','Product'),stock,threshold,t('Durum','Status'),t('Tedarik siparişi','Supplier order')].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{matches.slice((current-1)*size,current*size).map(r=><tr key={r.product_id}><td><strong>{r.name}</strong><small>{r.sku}</small></td>
        <td data-label={stock}>{r.stock_qty}</td><td data-label={threshold}>{r.low_stock_threshold}</td>
        <td><span className={'badge '+r.alert}>{r.alert==='OUT'?t('Stokta yok','Out of stock'):t('Düşük stok','Low stock')}</span></td>
        <td><div className="actions">{r.open_supplier_orders.length?r.open_supplier_orders.map(id=><button key={id} onClick={()=>select({row:r,orderId:id})}>{t('Siparişi görüntüle','View order')} #{id}</button>):<button onClick={()=>select({row:r})}>{t('Sipariş oluştur','Create order')}</button>}</div></td></tr>)}</tbody></table>
      {!matches.length&&<p className="empty">{rows.length?t('Eşleşen ürün bulunamadı.','No matching products.'):t('Stok uyarısı yok.','No stock alerts.')}</p>}
      <footer><span>{matches.length?(current-1)*size+1:0}–{Math.min(current*size,matches.length)} / {matches.length}</span><div className="actions">
        <button aria-label={t('Önceki','Previous')} disabled={current===1} onClick={()=>setPage(current-1)}>‹</button>{current} / {pages}<button aria-label={t('Sonraki','Next')} disabled={current===pages} onClick={()=>setPage(current+1)}>›</button></div>
        <label>{t('Sayfa başına','Per page')} <select value={size} onChange={e=>{setSize(+e.target.value);setPage(1)}}>{[5,10,20,50].map(n=><option key={n}>{n}</option>)}</select></label></footer></section>}
    {selection&&<OrderPanel {...props} {...selection} close={()=>select(null)} saved={id=>{setCreated(id);select(null);reload(v=>v+1)}}/>}
  </main>
}

function OrderPanel({api,token,t,expire,row,orderId,close,saved}: Props & Selection & {close:()=>void; saved:(id:number)=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [suppliers,setSuppliers]=useState<{id:number;company_name:string}[]|null>(null)
  const [order,setOrder]=useState<SupplyOrder|null>(null)
  const [error,setError]=useState(''), [busy,setBusy]=useState(false)
  function fail(e:unknown){if(e instanceof ApiError&&e.status===401)expire();else setError(e instanceof Error?e.message:String(e))}
  useEffect(()=>{
    const el=dialog.current; el?.showModal()
    let active=true
    const load=orderId ? api.supplyOrder(token,orderId).then(r=>{if(active)setOrder(r.supplier_order)}) :
      api.suppliers(token,true).then(r=>{if(active)setSuppliers(r.suppliers)})
    load.catch(e=>{if(active)fail(e)})
    return ()=>{active=false;el?.close()}
  },[api,token,orderId])
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return
    const f=new FormData(e.currentTarget)
    setBusy(true);setError('')
    try{const r=await api.replenish(token,row.product_id,Number(f.get('supplier')),Number(f.get('quantity')),String(f.get('date')));saved(r.supplier_order.id)}
    catch(e){fail(e);setBusy(false)}
  }
  const statuses:Record<string,string>={'Ordered':'Sipariş verildi','Sent':'Gönderildi','Partially Received':'Kısmen teslim alındı','Received':'Teslim alındı','Cancelled':'İptal edildi'}
  return <dialog ref={dialog} className="productdialog drawer" aria-labelledby="order-title" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <header><h2 id="order-title">{orderId?t('Tedarik siparişi','Supplier order')+' #'+orderId:t('Tedarik siparişi oluştur','Create supplier order')}</h2><button aria-label={t('Kapat','Close')} disabled={busy} onClick={close}><X size={18}/></button></header>
    {error&&<p role="alert">{error}</p>}
    {order?<><div className="invsummary"><strong>{order.supplier_name}</strong><p>{t(statuses[order.status]??order.status,order.status)}</p>{order.expected_date&&<small>{t('Beklenen tarih','Expected date')} · {order.expected_date}</small>}</div>
      <div className="movements">{order.items.map(i=><article key={i.product_id}><strong>{i.name}</strong><p>{t('Sipariş edilen','Ordered')} · {i.ordered_qty}</p><small>{t('Teslim alınan','Received')} · {i.received_qty}</small></article>)}</div></>:
      suppliers?<><div className="invsummary"><strong>{row.name}</strong><small>{row.sku}</small><p>{t('Mevcut stok','Current stock')} <b>{row.stock_qty}</b></p></div>
      {!suppliers.length?<p>{t('Aktif tedarikçi yok.','No active suppliers are available.')}</p>:<form onSubmit={submit}><fieldset disabled={busy}>
        <label>{t('Tedarikçi','Supplier')}<select name="supplier" required defaultValue=""><option value="" disabled>{t('Tedarikçi seçin','Select supplier')}</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.company_name}</option>)}</select></label>
        <label>{t('Sipariş miktarı','Order quantity')}<input name="quantity" type="number" min="1" max="1000000" step="1" required/></label>
        <label>{t('Beklenen tarih (isteğe bağlı)','Expected date (optional)')}<input name="date" type="date"/></label>
        <footer><button type="button" className="secondary" onClick={close}>{t('İptal','Cancel')}</button><button className="primary">{t('Sipariş oluştur','Create order')}</button></footer>
      </fieldset></form>}</>:!error&&<p>{t('Yükleniyor…','Loading…')}</p>}
  </dialog>
}

