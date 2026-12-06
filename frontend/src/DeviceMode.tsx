import {useEffect,useState,type FormEvent} from 'react'

export function DeviceMode({lang}:{lang:string}){
  const en=lang!=='tr'
  const [settings,showSettings]=useState(false)
  const [address,setAddress]=useState(()=>localStorage.getItem('inventro-online-address')||'')
  const [ready,setReady]=useState(false)
  const [invalid,setInvalid]=useState(false)
  useEffect(()=>{
    let active=true
    // A native installation already contains every demo resource on disk.
    if(document.querySelector('meta[name="inventro-native"]')){setReady(true);return}
    if('serviceWorker' in navigator)void navigator.serviceWorker.ready.then(()=>{if(active)setReady(true)})
    return ()=>{active=false}
  },[])
  function openOnline(event:FormEvent){
    event.preventDefault()
    try{
      const url=new URL(address.trim())
      if(url.protocol!=='https:'||url.password||url.username||url.search||url.hash)throw Error()
      localStorage.setItem('inventro-online-address',url.href)
      url.hash='shop'
      if(document.querySelector('meta[name="inventro-native"][content="android"]'))location.assign(url.href)
      else window.open(url.href,'_blank','noopener,noreferrer')
      setInvalid(false)
      showSettings(false)
    }catch{setInvalid(true)}
  }
  return <section className="device-mode" aria-label={en?'Store mode':'Mağaza modu'}>
    <div><strong>{en?'Offline demo':'Çevrimdışı demo'}</strong>
      <span role="status">{ready?(en?'Ready offline · Data stays on this device':'Çevrimdışı hazır · Veriler bu cihazda'):(en?'Preparing offline access…':'Çevrimdışı kullanım hazırlanıyor…')}</span></div>
    <button type="button" aria-expanded={settings} onClick={()=>showSettings(!settings)}>{en?'Online store':'Çevrimiçi mağaza'}</button>
    {settings&&<form onSubmit={openOnline}>
      <label>{en?'Live store HTTPS address':'Canlı mağazanın HTTPS adresi'}<input type="url" required placeholder="https://shop.example.com" value={address} onChange={e=>setAddress(e.target.value)}/></label>
      <p>{en?'The live store uses its own accounts and stock. Demo orders stay here.':'Canlı mağazanın hesapları ve stoku ayrıdır. Demo siparişleri burada kalır.'}</p>
      {invalid&&<p role="alert">{en?'Enter an HTTPS site address without credentials or a query.':'Kullanıcı bilgisi veya sorgu içermeyen bir HTTPS adresi girin.'}</p>}
      <button type="submit">{en?'Open online store':'Çevrimiçi mağazayı aç'}</button>
    </form>}
  </section>
}
