import {useEffect, useRef, useState, type FormEvent} from 'react'
import {Folder, Pencil, Plus, Search, Trash2, X} from 'lucide-react'
import {ApiError, type Category, type createStoreApi} from './api'
import './categories.css'

type Props = {
  api: ReturnType<typeof createStoreApi>
  token: string
  t: (tr:string, en:string)=>string
  expire: ()=>void
}
type Editor = {mode:'add'} | {mode:'edit'|'delete'; row:Category}

export function Categories({api,token,t,expire}:Props) {
  const [rows,setRows]=useState<Category[]>([])
  const [query,setQuery]=useState('')
  const [revision,reload]=useState(0)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [editor,setEditor]=useState<Editor|null>(null)
  const [saving,setSaving]=useState(false)
  const [formError,setFormError]=useState('')
  const [notice,setNotice]=useState<'saved'|'deleted'|null>(null)
  const [page,setPage]=useState(1), [size,setSize]=useState(10)
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    let current=true
    setLoading(true); setError('')
    api.categories(token).then(({categories})=>{if(current)setRows(categories)})
      .catch(e=>{if(current){if(e instanceof ApiError && e.status===401)expire();else setError(e.message)}})
      .finally(()=>{if(current)setLoading(false)})
    return ()=>{current=false}
  },[token,api,revision])
  useEffect(()=>{
    if(editor)dialog.current?.showModal()
    else dialog.current?.close()
  },[editor])
  function open(next:Editor){setFormError('');setNotice(null);setEditor(next)}
  const row=editor && 'row' in editor ? editor.row : undefined
  const deleting=editor?.mode==='delete'
  const title=deleting?t('Kategori sil','Delete category'):editor?.mode==='edit'?t('Kategori düzenle','Edit category'):t('Kategori ekle','Add category')
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(saving||!editor)return
    const form=new FormData(event.currentTarget)
    setSaving(true);setFormError('')
    try{
      if(editor.mode==='delete'){
        await api.deleteCategory(token,editor.row.id)
        setNotice('deleted')
      } else {
        await api.saveCategory(token,row?.id,String(form.get('name')).trim(),String(form.get('description')).trim())
        setNotice('saved')
      }
      setEditor(null);reload(n=>n+1)
    } catch(e){
      if(e instanceof ApiError && e.status===401)expire()
      else if(e instanceof ApiError && e.status===409)setFormError(deleting?t('Önce ürünleri başka bir kategoriye taşıyın.','Move the products to another category first.'):t('Bu kategori adı zaten kullanılıyor.','This category name is already in use.'))
      else setFormError(e instanceof Error?e.message:String(e))
    } finally {setSaving(false)}
  }
  const matches=rows.filter(c=>(c.name+' '+(c.description??'')).toLowerCase().includes(query.trim().toLowerCase()))
  const pages=Math.max(1,Math.ceil(matches.length/size)),current=Math.min(page,pages)
  const visible=matches.slice((current-1)*size,current*size)
  return <main className="catalog categories">
    <div className="sectionhead"><div><h1>{t('Kategoriler','Categories')}</h1><p>{t('Mağaza kategorilerini ve açıklamalarını yönetin.','Manage product categories and organise your catalogue.')}</p></div>
      <button className="primary" onClick={()=>open({mode:'add'})}><Plus size={16}/>{t('Kategori ekle','Add category')}</button></div>
    <div className="filters"><label className="searchfield"><Search size={16}/><input aria-label={t('Kategori ara','Search categories')} placeholder={t('Kategori ara…','Search categories…')} value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}}/></label></div>
    {notice&&<p role="status" className="saved">{notice==='saved'?t('Kategori kaydedildi.','Category saved.'):t('Kategori silindi.','Category deleted.')}</p>}
    {error?<p role="alert">{error} <button onClick={()=>reload(revision+1)}>{t('Tekrar dene','Retry')}</button></p>:loading?<p role="status">{t('Yükleniyor…','Loading…')}</p>:
    <section className="panel catlist"><table><thead><tr>{[t('Kategori adı','Category name'),t('Açıklama','Description'),t('Ürünler','Products'),t('İşlemler','Actions')].map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{visible.map(c=><tr key={c.id}><td><div className="productname"><span className="thumbnail"><Folder size={17}/></span><strong>{c.name}</strong></div></td><td>{c.description||'—'}</td>
      <td><span className="mobile-count">{t('Ürünler','Products')} · </span>{c.product_count}</td><td><div className="actions">
      <button aria-label={t('Düzenle','Edit')+' '+c.name} onClick={()=>open({mode:'edit',row:c})}><Pencil size={16}/></button>
      <button aria-label={t('Sil','Delete')+' '+c.name} title={c.product_count?t('Önce ürünleri başka kategoriye taşıyın.','Move the products to another category first.'):t('Sil','Delete')} disabled={c.product_count>0} onClick={()=>open({mode:'delete',row:c})}><Trash2 size={16}/></button></div></td></tr>)}</tbody></table>
      {!visible.length&&<p className="empty">{t('Kategori bulunamadı.','No categories found.')}</p>}
      <footer><span>{matches.length?(current-1)*size+1:0}–{Math.min(current*size,matches.length)} / {matches.length}</span>
      <div className="actions"><button aria-label={t('Önceki','Previous')} disabled={current===1} onClick={()=>setPage(current-1)}>‹</button>{current} / {pages}<button aria-label={t('Sonraki','Next')} disabled={current===pages} onClick={()=>setPage(current+1)}>›</button></div>
      <label>{t('Sayfa başına','Per page')} <select value={size} onChange={e=>{setSize(+e.target.value);setPage(1)}}>{[5,10,20,50].map(n=><option key={n}>{n}</option>)}</select></label></footer></section>}
    <dialog ref={dialog} className={'productdialog '+(deleting?'':'drawer')} aria-labelledby="category-title" onCancel={e=>{e.preventDefault();if(!saving)setEditor(null)}}>
      {editor&&<><header><h2 id="category-title">{title}</h2><button aria-label={t('Kapat','Close')} disabled={saving} onClick={()=>setEditor(null)}><X size={18}/></button></header>
      <form onSubmit={submit}><fieldset disabled={saving}>{deleting?<p>{t('Bu boş kategori silinsin mi?','Delete this empty category?')} <strong>{row?.name}</strong></p>:<>
        <label>{t('Kategori adı','Category name')}<input name="name" required pattern=".*\S.*" maxLength={80} defaultValue={row?.name??''}/></label>
        <label>{t('Açıklama','Description')}<textarea name="description" rows={4} maxLength={300} defaultValue={row?.description??''}/></label></>}
        {formError&&<p role="alert">{formError}</p>}
        <footer><button type="button" className="secondary" onClick={()=>setEditor(null)}>{t('İptal','Cancel')}</button><button className="primary">{deleting?t('Sil','Delete'):t('Kaydet','Save changes')}</button></footer>
      </fieldset></form></>}
    </dialog>
  </main>
}
