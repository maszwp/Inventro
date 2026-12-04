import {useEffect, useRef, useState, type FormEvent} from 'react'
import {History, SlidersHorizontal, Search, X, RefreshCw, Layers} from 'lucide-react'
import {ApiError, type InventoryItem, type Movement, type createStoreApi} from './api'
import {InventoryMovements} from './InventoryMovements'
import './inventory.css'

type Props = {
  api: ReturnType<typeof createStoreApi>
  token: string
  t: (tr:string,en:string)=>string
  lang: string
  expire: ()=>void
  productId?: number
}
type Mode = 'adjust' | 'threshold' | 'history'

export function Inventory(props:Props) {
  const {api,token,t,expire,productId}=props
  const [rows,setRows]=useState<InventoryItem[]>([])
  const [loading,setLoading]=useState(true), [error,setError]=useState('')
  const [revision,reload]=useState(0), [notice,setNotice]=useState(false)
  const [query,search]=useState(''), [category,setCategory]=useState(''), [level,setLevel]=useState('')
  const [page,setPage]=useState(1), [size,setSize]=useState(10)
  const [panel,setPanel]=useState<{row:InventoryItem;mode:Mode}|null>(null)
  const [view,setView]=useState<'levels'|'movements'>('levels')
  const movementView=view==='movements'&&productId===undefined
  useEffect(()=>{
    let active=true
    setLoading(true); setError('')
    api.inventory(token).then(({inventory})=>{if(active)setRows(inventory)})
      .catch(e=>{if(active){if(e instanceof ApiError && e.status===401)expire();else setError(e.message)}})
      .finally(()=>{if(active)setLoading(false)})
    return ()=>{active=false}
  },[api,token,revision])
  const levels={OK:t('Yeterli','In stock'),LOW:t('Düşük stok','Low stock'),OUT:t('Stokta yok','Out of stock')}
  const filtered=rows.filter(r=>(!category || category===r.category_name) && (!level || level===r.stock_level) &&
    (r.name+' '+r.sku).toLowerCase().includes(query.trim().toLowerCase()))
  const pages=Math.max(1,Math.ceil(filtered.length/size)), current=Math.min(page,pages)
  const threshold=t('Stok eşiği','Threshold'), stock=t('Stok','Stock')
  function open(row:InventoryItem,mode:Mode){setNotice(false);setPanel({row,mode})}
  const linkedProduct=productId===undefined?undefined:rows.find(row=>row.id===productId)
  const activePanel=productId===undefined?panel:linkedProduct?{row:linkedProduct,mode:'history' as const}:null
  function closePanel(){
    setPanel(null)
    if(productId!==undefined){setView('levels');location.hash='inventory'}
  }
  return <main className="catalog inventory"><div className="sectionhead"><div><h1>{t('Stok Yönetimi','Inventory')}</h1>
    <p>{t('Stok miktarlarını, eşikleri ve stok hareketlerini yönetin.','Manage stock quantities, thresholds and adjustments.')}</p></div>
    <button className="refresh" disabled={loading} onClick={()=>reload(revision+1)}><RefreshCw size={16}/>{t('Yenile','Refresh')}</button></div>
    <div className="inventory-tabs">
      <button type="button" className={movementView?'secondary':'primary'} aria-pressed={!movementView} onClick={()=>setView('levels')}>{t('Stok seviyeleri','Stock levels')}</button>
      <button type="button" className={movementView?'primary':'secondary'} aria-pressed={movementView} onClick={()=>setView('movements')}>{t('Stok hareketleri','Stock movements')}</button>
    </div>
    {movementView?error?<p role="alert">{error}</p>:loading&&!rows.length?<p role="status">{t('Yükleniyor…','Loading…')}</p>:
      <InventoryMovements {...props} products={rows}/>:<>
    <div className="filters"><label className="searchfield"><Search size={16}/><input aria-label={t('Ürün ara','Search products')} placeholder={t('Ürün ara (ad, SKU…)','Search products (name, SKU…)')} value={query} onChange={e=>{search(e.target.value);setPage(1)}}/></label>
      <select aria-label={t('Kategori','Category')} value={category} onChange={e=>{setCategory(e.target.value);setPage(1)}}><option value="">{t('Tüm kategoriler','All categories')}</option>{Array.from(new Set(rows.map(r=>r.category_name))).sort().map(c=><option key={c}>{c}</option>)}</select>
      <select aria-label={t('Stok durumu','Stock level')} value={level} onChange={e=>{setLevel(e.target.value);setPage(1)}}><option value="">{t('Tüm durumlar','All statuses')}</option>{Object.entries(levels).map(([v,label])=><option value={v} key={v}>{label}</option>)}</select></div>
    {notice&&<p role="status" className="saved">{t('Stok bilgileri kaydedildi.','Inventory updated.')}</p>}
    {productId!==undefined&&!loading&&!error&&!linkedProduct&&<p role="alert">{t('Ürün bulunamadı.','Product not found.')} <a href="#inventory">{t('Envantere dön','Back to inventory')}</a></p>}
    {error?<p role="alert">{error}</p>:loading?<p role="status">{t('Yükleniyor…','Loading…')}</p>:
    <section className="panel invlist"><table><thead><tr>{[t('Ürün','Product'),stock,threshold,t('Durum','Status'),t('İşlemler','Actions')].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{filtered.slice((current-1)*size,current*size).map(r=><tr key={r.id}>
        <td><div className="productname"><span className="thumbnail"><Layers size={18}/></span><div><strong>{r.name}</strong><small>{r.sku}</small></div></div></td>
        <td data-label={stock}>{r.stock_qty}</td><td data-label={threshold}>{r.low_stock_threshold}</td>
        <td><span className={'badge '+r.stock_level}>{levels[r.stock_level]}</span></td>
        <td><div className="actions"><button onClick={()=>open(r,'adjust')}>{t('Stok ayarla','Adjust')}</button>
          <button title={threshold} aria-label={threshold+' · '+r.name} onClick={()=>open(r,'threshold')}><SlidersHorizontal size={16}/></button>
          <button title={t('Geçmiş','History')} aria-label={t('Geçmiş','History')+' · '+r.name} onClick={()=>open(r,'history')}><History size={16}/></button></div></td>
      </tr>)}</tbody></table>
      {!filtered.length&&<p className="empty">{t('Eşleşen ürün bulunamadı.','No matching products.')}</p>}
      <footer><span>{filtered.length?1+(current-1)*size:0}–{Math.min(current*size,filtered.length)} / {filtered.length}</span>
        <div className="actions"><button aria-label={t('Önceki','Previous')} disabled={current===1} onClick={()=>setPage(current-1)}>‹</button>{current} / {pages}<button aria-label={t('Sonraki','Next')} disabled={current===pages} onClick={()=>setPage(current+1)}>›</button></div>
        <label>{t('Sayfa başına','Per page')} <select value={size} onChange={e=>{setSize(+e.target.value);setPage(1)}}>{[5,10,20,50].map(n=><option key={n}>{n}</option>)}</select></label></footer></section>}
    {activePanel&&<StockPanel key={activePanel.row.id} {...props} {...activePanel} close={closePanel} saved={updated=>{
      setRows(rows=>rows.map(row=>row.id===updated.id?updated:row));setNotice(true);setPanel(null)
    }}/>}
    </>}
  </main>
}

function StockPanel({api,token,t,lang,expire,row,mode,close,saved}:Props & {
  row:InventoryItem; mode:Mode; close:()=>void; saved:(row:InventoryItem)=>void
}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [delta,setDelta]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const [history,setHistory]=useState<Movement[]|null>(null)
  useEffect(()=>{const el=dialog.current;el?.showModal();return ()=>el?.close()},[])
  function fail(e:unknown){if(e instanceof ApiError && e.status===401)expire();else setError(e instanceof Error?e.message:String(e))}
  useEffect(()=>{
    if(mode!=='history')return
    let active=true
    api.movements(token,row.id).then(result=>{if(active)setHistory(result.movements)}).catch(e=>{if(active)fail(e)})
    return ()=>{active=false}
  },[api,token,row.id,mode])
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(busy)return
    const form=new FormData(event.currentTarget), quantity=Number(form.get('quantity')), reason=String(form.get('reason')??'').trim()
    const body=mode==='threshold'?{low_stock_threshold:quantity}:delta?{change:quantity,reason}:{new_quantity:quantity,reason}
    setBusy(true);setError('')
    try{const result=await api.updateInventory(token,row.id,body);saved(result.product)}
    catch(e){fail(e);setBusy(false)}
  }
  const title=mode==='history'?t('Stok hareketleri','Stock movements'):mode==='threshold'?t('Stok eşiği','Stock threshold'):t('Stok ayarla','Adjust stock')
  return <dialog ref={dialog} className="productdialog drawer" aria-labelledby="stock-title" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <header><h2 id="stock-title">{title}</h2><button disabled={busy} aria-label={t('Kapat','Close')} onClick={close}><X size={18}/></button></header>
    <div className="invsummary"><strong>{row.name}</strong><small>{row.sku}</small><p>{t('Mevcut stok','Current stock')} <b>{row.stock_qty}</b></p></div>
    {error&&<p role="alert">{error}</p>}
    {mode==='history'?<div className="movements">{history===null?!error&&<p>{t('Yükleniyor…','Loading…')}</p>:!history.length?<p>{t('Stok hareketi yok.','No stock movements yet.')}</p>:history.map((m,i)=><article key={i}>
      <strong>{m.old_qty} → {m.new_qty} ({m.change_qty>0?'+':''}{m.change_qty})</strong><p>{m.note||m.reason}</p>
      <small>{new Date(m.created_at.replace(' ','T')+'Z').toLocaleString(lang)} · {m.changed_by||'—'}</small></article>)}</div>:
    <form onSubmit={submit}><fieldset disabled={busy}>
      {mode==='adjust'&&<label>{t('İşlem türü','Adjustment type')}<select value={delta?'change':'set'} onChange={e=>setDelta(e.target.value==='change')}><option value="set">{t('Yeni miktar belirle','Set new quantity')}</option><option value="change">{t('Miktarı artır / azalt','Change by amount (+/−)')}</option></select></label>}
      <label>{mode==='threshold'?t('Düşük stok eşiği','Low-stock threshold'):delta?t('Miktar değişimi','Change by amount'):t('Yeni miktar','New quantity')}
        <input key={String(delta)} type="number" step="1" name="quantity" required min={delta?-Math.min(row.stock_qty,1000000):0} max={mode==='threshold'?100000:1000000} defaultValue={mode==='threshold'?row.low_stock_threshold:delta?'':row.stock_qty}/></label>
      {mode==='adjust'&&<label>{t('Neden','Reason')}<input name="reason" required pattern=".*\S.*" maxLength={200}/></label>}
      <footer><button type="button" className="secondary" onClick={close}>{t('İptal','Cancel')}</button><button className="primary">{t('Kaydet','Save changes')}</button></footer>
    </fieldset></form>}
  </dialog>
}
