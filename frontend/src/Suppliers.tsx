import {useEffect, useRef, useState, type FormEvent} from 'react'
import {Pencil, Plus, Power, Search, Truck, X} from 'lucide-react'
import {ApiError, type createStoreApi, type Supplier} from './api'

type Props = {api:ReturnType<typeof createStoreApi>; token:string; t:(tr:string,en:string)=>string; expire:()=>void}
type Panel = {mode:'add'} | {mode:'edit'|'status'; supplier:Supplier}

export function Suppliers({api,token,t,expire}:Props) {
  const [rows,setRows]=useState<Supplier[]>([])
  const [query,search]=useState(''), [status,setStatus]=useState('')
  const [loading,setLoading]=useState(true), [retry,reload]=useState(0), [error,setError]=useState('')
  const [panel,setPanel]=useState<Panel|null>(null), [formError,setFormError]=useState('')
  const [busy,setBusy]=useState(false), [saved,setSaved]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    let current=true
    setLoading(true);setError('')
    api.suppliers(token).then(result=>{if(current)setRows(result.suppliers)})
      .catch(e=>{if(current){if(e instanceof ApiError && e.status===401)expire();else setError(e.message)}})
      .finally(()=>{if(current)setLoading(false)})
    return ()=>{current=false}
  },[api,token,retry])
  useEffect(()=>{
    if(panel)dialog.current?.showModal()
    else dialog.current?.close()
  },[panel])
  function open(next:Panel){setFormError('');setSaved(false);setPanel(next)}
  const supplier=panel && 'supplier' in panel ? panel.supplier : undefined
  const toggle=panel?.mode==='status'
  const action=(active:boolean)=>active?t('Pasifleştir','Deactivate'):t('Etkinleştir','Activate')
  const title=toggle?action(!!supplier?.is_active):supplier?t('Tedarikçi düzenle','Edit supplier'):t('Tedarikçi ekle','Add supplier')
  const matches=rows.filter(s=>(!status||s.is_active===(status==='active')) &&
    [s.company_name,s.contact_person,s.email,s.phone].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(!panel||busy)return
    const form=new FormData(event.currentTarget)
    const value=(key:string)=>String(form.get(key)??'').trim()
    setBusy(true);setFormError('')
    try{
      const {supplier:updated}=panel.mode==='status'
        ? await api.setSupplierActive(token,panel.supplier.id,!panel.supplier.is_active)
        : await api.saveSupplier(token,supplier?.id,{
          company_name:value('company_name'),email:value('email'),phone:value('phone'),
          contact_person:value('contact_person'),address:value('address')
        })
      setRows(prev=>[...prev.filter(s=>s.id!==updated.id),updated].sort((a,b)=>a.company_name.localeCompare(b.company_name)))
      setPanel(null);setSaved(true)
    } catch(e){
      if(e instanceof ApiError && e.status===401)expire()
      else if(e instanceof ApiError && e.status===409)setFormError(toggle?t('Önce açık tedarik siparişlerini teslim alın veya iptal edin.','Receive or cancel this supplier’s open orders first.'):t('Bu şirket adı zaten kullanılıyor.','This company name is already in use.'))
      else setFormError(e instanceof Error?e.message:String(e))
    } finally {setBusy(false)}
  }
  return <main className="catalog">
    <div className="sectionhead"><div><h1>{t('Tedarikçiler','Suppliers')}</h1><p>{t('Tedarikçi iletişim bilgilerini ve durumlarını yönetin.','Manage supplier contacts and availability.')}</p></div>
      <button className="primary" disabled={loading} onClick={()=>open({mode:'add'})}><Plus size={16}/>{t('Tedarikçi ekle','Add supplier')}</button></div>
    <div className="filters"><label className="searchfield"><Search size={16}/><input aria-label={t('Tedarikçi ara','Search suppliers')} placeholder={t('Şirket veya kişi ara…','Search company or contact…')} value={query} onChange={e=>search(e.target.value)}/></label>
      <select aria-label={t('Durum','Status')} value={status} onChange={e=>setStatus(e.target.value)}><option value="">{t('Tüm durumlar','All statuses')}</option><option value="active">{t('Aktif','Active')}</option><option value="inactive">{t('Pasif','Inactive')}</option></select></div>
    {saved&&<p role="status" className="saved">{t('Tedarikçi kaydedildi.','Supplier saved.')}</p>}
    {error?<p role="alert">{error} <button onClick={()=>reload(v=>v+1)}>{t('Tekrar dene','Retry')}</button></p>:loading?<p role="status">{t('Yükleniyor…','Loading…')}</p>:
    <section className="panel catlist"><table><thead><tr>{[t('Şirket','Company'),t('İletişim','Contact'),t('Durum','Status'),t('İşlemler','Actions')].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{matches.map(s=><tr key={s.id}><td><div className="productname"><span className="thumbnail"><Truck size={18}/></span><div><strong>{s.company_name}</strong>{s.contact_person&&<small>{s.contact_person}</small>}</div></div></td>
        <td>{s.email}{s.phone&&<small>{s.phone}</small>}</td><td><span className={'productstatus '+(s.is_active?'active':'')}>{s.is_active?t('Aktif','Active'):t('Pasif','Inactive')}</span></td><td><div className="actions">
          <button aria-label={t('Düzenle','Edit')+' '+s.company_name} onClick={()=>open({mode:'edit',supplier:s})}><Pencil size={16}/></button>
          <button aria-label={action(s.is_active)+' '+s.company_name} onClick={()=>open({mode:'status',supplier:s})}><Power size={16}/></button></div></td></tr>)}</tbody></table>
      {!matches.length&&<p className="empty">{t('Tedarikçi bulunamadı.','No suppliers found.')}</p>}</section>}
    <dialog ref={dialog} className={'productdialog '+(toggle?'':'drawer')} aria-labelledby="supplier-title" onCancel={e=>{e.preventDefault();if(!busy)setPanel(null)}}>
      {panel&&<><header><h2 id="supplier-title">{title}</h2><button aria-label={t('Kapat','Close')} disabled={busy} onClick={()=>setPanel(null)}><X size={18}/></button></header>
      <form onSubmit={submit}><fieldset disabled={busy}>{toggle?<p><strong>{supplier?.company_name}</strong> {supplier?.is_active?t('yeni siparişler için pasifleştirilecek.','will be unavailable for new supply orders.'):t('yeni siparişler için etkinleştirilecek.','will be available for new supply orders.')}</p>:<>
        <label>{t('Şirket adı','Company name')}<input name="company_name" required pattern=".*\S.*" maxLength={150} defaultValue={supplier?.company_name??''}/></label>
        <label>{t('Yetkili kişi','Contact person')}<input name="contact_person" maxLength={100} defaultValue={supplier?.contact_person??''}/></label>
        <label>{t('E-posta','Email')}<input name="email" type="email" required maxLength={120} defaultValue={supplier?.email??''}/></label>
        <label>{t('Telefon','Phone')}<input name="phone" type="tel" maxLength={30} defaultValue={supplier?.phone??''}/></label>
        <label>{t('Adres','Address')}<textarea name="address" rows={3} maxLength={300} defaultValue={supplier?.address??''}/></label></>}
        {formError&&<p role="alert">{formError}</p>}
        <footer><button type="button" className="secondary" onClick={()=>setPanel(null)}>{t('İptal','Cancel')}</button><button className="primary">{toggle?title:t('Kaydet','Save changes')}</button></footer>
      </fieldset></form></>}
    </dialog>
  </main>
}
