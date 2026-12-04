import {useEffect,useRef,useState,type FormEvent} from 'react'
import {ArrowRight,Box,ClipboardList,PackageCheck,RefreshCw,Timer} from 'lucide-react'
import {ApiError,type createStoreApi,type QueueOrder,type StoreUser} from './api'
import {translations} from './orderStatus'
import './staffQueue.css'

type Props={
  api:ReturnType<typeof createStoreApi>
  token:string
  t:(tr:string,en:string)=>string
  expire:()=>void
}

function reportError(error:unknown,expire:()=>void,show:(message:string)=>void,t:Props['t']){
  if(error instanceof ApiError && error.status===401){expire();return}
  show(error instanceof TypeError?t('Yerel API bağlantısını kontrol edin.','Check that the local API is running.'):
    error instanceof Error?error.message:String(error))
}

export function StaffOverview({api,token,t,lang,expire}:Props&{lang:string}){
  const [rows,setRows]=useState<QueueOrder[]|null>(null)
  const [error,setError]=useState(''),[revision,reload]=useState(0)
  useEffect(()=>{
    let active=true
    setRows(null)
    setError('')
    api.staffQueue(token,'').then(({orders})=>{if(active)setRows(orders)}).catch(e=>{
      if(active)reportError(e,expire,setError,t)
    })
    return ()=>{active=false}
  },[api,token,revision])
  const metrics=[
    {label:t('Kuyruktaki siparişler','Orders in queue'),icon:ClipboardList,count:rows?.length},
    {label:t('Hazırlık bekliyor','Awaiting preparation'),icon:Timer,count:rows?.filter(r=>r.status==='Confirmed').length},
    {label:t('Hazırlanıyor','Preparing'),icon:Box,count:rows?.filter(r=>r.status==='Preparing').length},
    {label:t('Sevkiyata hazır','Ready for dispatch'),icon:PackageCheck,count:rows?.filter(r=>r.status==='Ready for Dispatch').length}
  ]
  const recent=rows?.slice(-5).reverse()
  return <main className="catalog staff-overview">
    <div className="sectionhead"><h1>{t('Personel genel bakışı','Staff overview')}</h1>
      <button className="refresh" disabled={!rows&&!error} onClick={()=>reload(v=>v+1)}><RefreshCw size={16}/>{t('Yenile','Refresh')}</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {!rows&&!error&&<p role="status">{t('Yükleniyor…','Loading…')}</p>}
    {rows&&<>
      <div className="metrics">{metrics.map(({label,icon:Icon,count},i)=><article className={'panel metric metric'+i} key={i}>
        <div className="tile" aria-hidden="true"><Icon size={20}/></div>
        <div><h2>{label}</h2><strong>{count}</strong></div>
      </article>)}</div>
      <section className="panel staff-recent">
        <div className="panelhead"><h2>{t('Kuyruğa son eklenen siparişler','Recent queue orders')}</h2>
          <a href="#queue">{t('Kuyruğu aç','View queue')} <ArrowRight size={15}/></a>
        </div>
        {recent?.length?<ul>{recent.map(order=><li key={order.id}><a href={'#queue?order='+order.id}>
          <span><strong>{order.order_number}</strong><small>{order.customer_name}</small></span>
          <span className="staff-status" data-status={order.status}>{t(translations[order.status]??order.status,order.status)}</span>
          <time dateTime={order.created_at.replace(' ','T')+'Z'}>{new Date(order.created_at.replace(' ','T')+'Z').toLocaleString(lang,{dateStyle:'medium',timeStyle:'short'})}</time>
        </a></li>)}</ul>:<p>{t('Hazırlama kuyruğu boş.','The fulfilment queue is empty.')}</p>}
      </section>
    </>}
  </main>
}

export function StaffProfile({api,token,t,expire,onSaved}:Props&{onSaved:(user:StoreUser)=>void}){
  const [user,setUser]=useState<StoreUser|null>(null)
  const [name,setName]=useState(''),[phone,setPhone]=useState('')
  const [busy,setBusy]=useState(false),[saved,setSaved]=useState(false)
  const [error,setError]=useState(''),[revision,reload]=useState(0)
  const currentToken=useRef<string|null>(null)

  function displayProfile(profile:StoreUser){
    setUser(profile)
    setName(profile.full_name)
    setPhone(profile.phone??'')
  }
  useEffect(()=>{
    let active=true
    currentToken.current=token
    setUser(null);setError('');setSaved(false)
    api.profile(token).then(({user})=>{if(active)displayProfile(user)}).catch(e=>{
      if(active)reportError(e,expire,setError,t)
    })
    return ()=>{active=false;currentToken.current=null}
  },[api,token,revision])
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(busy||!user)return
    setError('')
    setSaved(false)
    if(!name.trim()||(user.phone&&!phone.trim())){
      setError(t('Gerekli alanları doldurun.','Enter a value for each required field.'))
      return
    }
    setBusy(true)
    try{
      const {user:updated}=await api.updateProfile(token,{full_name:name.trim(),phone:phone.trim()})
      if(currentToken.current!==token)return
      displayProfile(updated)
      onSaved(updated)
      setSaved(true)
    }catch(e){if(currentToken.current===token)reportError(e,expire,setError,t)}
    finally{if(currentToken.current===token)setBusy(false)}
  }
  return <main className="catalog staff-profile">
    <div className="sectionhead"><h1>{t('Personel profili','Staff profile')}</h1></div>
    {error&&<p role="alert">{error}</p>}
    {!user&&(error?<button className="secondary" onClick={()=>reload(n=>n+1)}>{t('Tekrar dene','Retry')}</button>:<p role="status">{t('Yükleniyor…','Loading…')}</p>)}
    {user&&<section className="panel"><h2>{t('İletişim bilgileri','Contact details')}</h2>
      <div className="staff-email"><span>{t('E-posta','Email')}</span><strong>{user.email}</strong></div>
      <form onSubmit={save} onChange={()=>{setSaved(false);setError('')}}>
        <fieldset disabled={busy}>
          <label>{t('Ad soyad','Full name')}<input value={name} onChange={e=>setName(e.target.value)} autoComplete="name" required maxLength={100}/></label>
          <label>{t('Telefon','Phone')}<input value={phone} onChange={e=>setPhone(e.target.value)} type="tel" autoComplete="tel" required={Boolean(user.phone)} maxLength={30}/></label>
          <button className="primary" type="submit">{busy?t('Kaydediliyor…','Saving…'):t('Değişiklikleri kaydet','Save changes')}</button>
        </fieldset>
      </form>
      {saved&&<p className="saved" role="status">{t('Profil kaydedildi.','Profile saved.')}</p>}
    </section>}
  </main>
}
