import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Box, ChevronLeft, ChevronRight, Pencil, Plus, Power, Search, X } from 'lucide-react'
import { ApiError, type Product, type Category, type createStoreApi } from './api'
import './products.css'

type Translate = (tr: string, en: string) => string
type Panel = {mode: 'create'} | {mode: 'edit' | 'detail' | 'visibility'; product: Product}
type Props = {api: ReturnType<typeof createStoreApi>; token: string; lang: string; t: Translate; expire: () => void}

function Thumbnail({product}: {product: Product}) {
  const [failed, setFailed] = useState('')
  return <span className="thumbnail">{product.image_url && /^https?:\/\//i.test(product.image_url) && failed !== product.image_url
    ? <img src={product.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(product.image_url)}/>
    : <Box size={19}/>}</span>
}

export function Products({api, token, lang, t, expire}: Props) {
  const [products,setProducts] = useState<Product[]>([])
  const [categories,setCategories] = useState<Category[]>([])
  const [query,setQuery] = useState(''), [category,setCategory] = useState(''), [status,setStatus] = useState('')
  const [page,setPage] = useState(0), [size,setSize] = useState(10)
  const [loading,setLoading] = useState(true), [retry,setRetry] = useState(0)
  const [error,setError] = useState(''), [formError,setFormError] = useState('')
  const [notice,setNotice] = useState<'saved'|'visibility'|null>(null)
  const [panel,setPanel] = useState<Panel|null>(null), [saving,setSaving] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  function handleError(e: unknown, report: (message:string)=>void) {
    if(e instanceof ApiError && e.status===401) expire()
    else report(e instanceof Error ? e.message : String(e))
  }
  useEffect(()=>{
    let current=true
    setLoading(true); setError('')
    Promise.all([api.products(token),api.categories(token)]).then(([list,groups])=>{
      if(current){setProducts(list.products); setCategories(groups.categories)}
    }).catch(e=>{if(current)handleError(e,setError)}).finally(()=>{if(current)setLoading(false)})
    return ()=>{current=false}
  },[token,retry,api])
  useEffect(()=>{
    if(panel && !dialog.current?.open) dialog.current?.showModal()
    if(!panel) dialog.current?.close()
  },[panel])
  function open(next:Panel) {setNotice(null); setFormError(''); setPanel(next)}
  const filtered=products.filter(p=>
    (!category || String(p.category_id)===category) && (!status || p.is_active===(status==='active')) &&
    (p.name+' '+p.sku).toLocaleLowerCase(lang).includes(query.trim().toLocaleLowerCase(lang)))
  const pages=Math.max(1,Math.ceil(filtered.length/size)), current=Math.min(page,pages-1)
  const visible=filtered.slice(current*size,(current+1)*size)
  const money=(price:number)=>Intl.NumberFormat(lang,{style:'currency',currency:'TRY'}).format(price)
  const stateLabel=(p:Product)=>p.is_active?t('Aktif','Active'):t('Pasif','Inactive')
  const item=panel && 'product' in panel ? panel.product : undefined
  const editing=panel?.mode==='edit' || panel?.mode==='create'
  const title=panel?.mode==='create'?t('Ürün ekle','Add product'):panel?.mode==='edit'?t('Ürünü düzenle','Edit product'):panel?.mode==='detail'?item?.name:item?.is_active?t('Ürün pasifleştirilsin mi?','Deactivate product?'):t('Ürün etkinleştirilsin mi?','Activate product?')

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(!panel || saving) return
    const form=new FormData(event.currentTarget)
    setSaving(true); setFormError('')
    try {
      let result: {product:Product}
      if(panel.mode==='visibility'){
        result=await api.setProductActive(token,panel.product.id,!panel.product.is_active)
      } else {
        const fields: Record<string,string|number>={}
        for(const [key,value] of form.entries()) {
          fields[key]=['category_id','price','stock_qty','low_stock_threshold'].includes(key)?Number(value):String(value).trim()
        }
        result=await api.saveProduct(token,item?.id,fields)
      }
      const updated=result.product
      setProducts(prev=>[...prev.filter(p=>p.id!==updated.id),updated].sort((a,b)=>a.name.localeCompare(b.name)))
      setNotice(panel.mode==='visibility'?'visibility':'saved')
      setPanel(null)
    } catch(e){handleError(e,setFormError)}
    finally {setSaving(false)}
  }
  return <main className="catalog" id="products">
    <div className="sectionhead"><div><h1>{t('Ürünler','Products')}</h1><p>{t('Ürünleri, fiyatları ve mağaza görünürlüğünü yönetin.','Manage your store products, prices and visibility.')}</p></div>
      <button className="primary" disabled={loading || !categories.length} onClick={()=>open({mode:'create'})}><Plus size={16}/>{t('Ürün ekle','Add product')}</button></div>
    <div className="filters"><label className="searchfield"><Search size={17}/><input aria-label={t('Ürün ara','Search products')} placeholder={t('Ürün ara (ad, SKU…)','Search products (name, SKU…)')} value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/></label>
      <select aria-label={t('Kategori filtresi','Category filter')} value={category} onChange={e=>{setCategory(e.target.value);setPage(0)}}><option value="">{t('Tüm kategoriler','All categories')}</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <select aria-label={t('Durum filtresi','Status filter')} value={status} onChange={e=>{setStatus(e.target.value);setPage(0)}}><option value="">{t('Tüm durumlar','All statuses')}</option><option value="active">{t('Aktif','Active')}</option><option value="inactive">{t('Pasif','Inactive')}</option></select></div>
    {notice&&<p role="status" className="saved">{notice==='saved'?t('Ürün kaydedildi.','Product saved.'):t('Görünürlük güncellendi.','Product visibility updated.')}</p>}
    {error?<p role="alert">{error} <button onClick={()=>setRetry(retry+1)}>{t('Tekrar dene','Retry')}</button></p>:loading?<p role="status">{t('Yükleniyor…','Loading…')}</p>:
    <section className="panel productlist"><table><thead><tr>{[t('Ürün','Product'),'SKU',t('Kategori','Category'),t('Fiyat','Price'),t('Stok','Stock'),t('Durum','Status'),t('İşlemler','Actions')].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{visible.map(p=><tr key={p.id}><td><button className="productname" onClick={()=>open({mode:'detail',product:p})}><Thumbnail product={p}/><strong>{p.name}</strong></button></td><td>{p.sku}</td><td>{p.category_name}</td><td>{money(p.price)}</td><td>{p.stock_qty}</td><td><span className={'productstatus '+(p.is_active?'active':'')}>{stateLabel(p)}</span></td><td><div className="actions"><button aria-label={t('Düzenle','Edit')+' '+p.name} onClick={()=>open({mode:'edit',product:p})}><Pencil size={15}/></button><button aria-label={(p.is_active?t('Pasifleştir','Deactivate'):t('Etkinleştir','Activate'))+' '+p.name} onClick={()=>open({mode:'visibility',product:p})}><Power size={15}/></button></div></td></tr>)}</tbody></table>
      {!visible.length&&<p className="empty">{t('Eşleşen ürün bulunamadı.','No matching products.')}</p>}
      <footer><span>{filtered.length?current*size+1:0}–{Math.min((current+1)*size,filtered.length)} / {filtered.length}</span><div className="actions"><button aria-label={t('Önceki sayfa','Previous page')} disabled={!current} onClick={()=>setPage(current-1)}><ChevronLeft size={16}/></button>{current+1} / {pages}<button aria-label={t('Sonraki sayfa','Next page')} disabled={current>=pages-1} onClick={()=>setPage(current+1)}><ChevronRight size={16}/></button></div><label>{t('Sayfa başına','Per page')} <select value={size} onChange={e=>{setSize(+e.target.value);setPage(0)}}>{[5,10,20,50].map(n=><option key={n}>{n}</option>)}</select></label></footer></section>}
    <dialog ref={dialog} className={'productdialog '+(editing?'drawer':'')} aria-labelledby="product-title" onCancel={e=>{e.preventDefault();if(!saving)setPanel(null)}}>
      {panel&&<><header><h2 id="product-title">{title}</h2><button aria-label={t('Kapat','Close')} disabled={saving} onClick={()=>setPanel(null)}><X size={19}/></button></header>
      {panel.mode==='detail'&&item?<><div className="detail"><Thumbnail product={item}/><strong>{money(item.price)}</strong><span>{stateLabel(item)}</span></div><dl>{[['SKU',item.sku],[t('Kategori','Category'),item.category_name],[t('Stok','Stock'),item.stock_qty],[t('Düşük stok eşiği','Low-stock threshold'),item.low_stock_threshold],[t('Uyumlu modeller','Compatible models'),item.compatible_models],[t('Açıklama','Description'),item.description]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v|| (v===0?'0':'—')}</dd></div>)}</dl><button className="primary" onClick={()=>open({mode:'edit',product:item})}>{t('Düzenle','Edit product')}</button></>:
      <form onSubmit={submit} key={panel.mode}><fieldset disabled={saving}>
      {editing?<><label>SKU<input required maxLength={40} name="sku" defaultValue={item?.sku}/></label>
        <label>{t('Ürün adı','Product name')}<input required maxLength={150} name="name" defaultValue={item?.name}/></label>
        <label>{t('Kategori','Category')}<select required name="category_id" defaultValue={item?.category_id??''}><option value="" disabled>{t('Kategori seçin','Select category')}</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>{t('Fiyat','Price')} (TRY)<input required type="number" step=".01" min=".01" max="1000000" name="price" defaultValue={item?.price}/></label>
        <label>{t('Uyumlu modeller','Compatible models')}<input name="compatible_models" maxLength={300} defaultValue={item?.compatible_models??''}/></label>
        <label>{t('Açıklama','Description')}<textarea name="description" rows={3} maxLength={2000} defaultValue={item?.description??''}/></label>
        <label>{t('Görsel URL','Image URL')}<input name="image_url" maxLength={500} defaultValue={item?.image_url??''}/></label>
        <label>{t('Düşük stok eşiği','Low-stock threshold')}<input type="number" required min={0} max={100000} name="low_stock_threshold" defaultValue={item?.low_stock_threshold??5}/></label>
        {!item&&<label>{t('Başlangıç miktarı','Initial quantity')}<input type="number" required min={0} max={1000000} name="stock_qty" defaultValue={0}/></label>}</>:
        <p><strong>{item?.name}</strong> {item?.is_active?t('mağazada gizlenecek.','will be hidden from the store.'):t('mağazada gösterilecek.','will be visible in the store.')}</p>}
        {formError&&<p role="alert">{formError}</p>}
        <footer><button type="button" className="secondary" onClick={()=>setPanel(null)}>{t('İptal','Cancel')}</button><button className="primary">{panel.mode==='visibility'?(item?.is_active?t('Pasifleştir','Deactivate'):t('Etkinleştir','Activate')):panel.mode==='create'?t('Ürün oluştur','Create product'):t('Kaydet','Save changes')}</button></footer>
      </fieldset></form>}</>}
    </dialog>
  </main>
}
