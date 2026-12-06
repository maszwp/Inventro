import {useState,useSyncExternalStore} from 'react'
import {ArrowLeft,Download} from 'lucide-react'
import {unified,deviceDemo,desktop} from './deployment'
import './deviceInstall.css'

type T=(tr:string,en:string)=>string
type InstallEvent=Event&{prompt:()=>Promise<void>;userChoice:Promise<{outcome:'accepted'|'dismissed'}>}
let promptEvent:InstallEvent|null=null
const changes=new EventTarget()

export function configureInstallation(){
  if(desktop||!unified||!window.isSecureContext)return
  if(document.querySelector('meta[name="inventro-native"]'))return
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault()
    promptEvent=event as InstallEvent
    changes.dispatchEvent(new Event('change'))
  })
  window.addEventListener('appinstalled',()=>{
    promptEvent=null
    changes.dispatchEvent(new Event('change'))
  })
  if('serviceWorker' in navigator){
    void navigator.serviceWorker.register('./service-worker.js',{scope:'./',updateViaCache:'none'}).catch(error=>{
      console.warn('Inventro offline page could not be enabled.',error)
    })
  }
}

function subscribePrompt(notify:()=>void){
  changes.addEventListener('change',notify)
  return ()=>changes.removeEventListener('change',notify)
}
function subscribeConnectivity(notify:()=>void){
  window.addEventListener('online',notify)
  window.addEventListener('offline',notify)
  return ()=>{window.removeEventListener('online',notify);window.removeEventListener('offline',notify)}
}
export function OfflineNotice({lang}:{lang:string}){
  const online=useSyncExternalStore(subscribeConnectivity,()=>navigator.onLine)
  if(online)return null
  return <p className="offline-notice" role="status">{lang==='tr'?
    'Çevrimdışısınız. Sipariş vermek veya değişiklik kaydetmek için yeniden bağlanın.':
    'You’re offline. Reconnect before placing an order or saving changes.'}</p>
}

export function DeviceInstall({t}:{t:T}){
  const available=useSyncExternalStore(subscribePrompt,()=>Boolean(promptEvent))
  const [failed,setFailed]=useState(false)
  const standalone=window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator&{standalone?:boolean}).standalone
  async function install(){
    const event=promptEvent
    if(!event)return
    promptEvent=null
    changes.dispatchEvent(new Event('change'))
    try {await event.prompt();await event.userChoice}
    catch {setFailed(true)}
  }
  return <main className="storemain catalog install-page">
    <a className="storeback" href="#shop"><ArrowLeft size={16}/>{t('Mağazaya dön','Back to store')}</a>
    <h1>{t('Inventro’yu yükle','Install Inventro')}</h1>
    {standalone&&<p role="status">{t('Inventro şu anda uygulama olarak açık.','Inventro is open as an app.')}</p>}
    {available&&!standalone&&<button className="primary" onClick={()=>void install()}><Download size={16}/>{t('Bu cihaza yükle','Install on this device')}</button>}
    {failed&&<p role="status">{t('Yüklemek için aşağıdaki tarayıcı adımlarını izleyin.','Follow the browser steps below to install.')}</p>}
    <section className="panel"><h2>iPhone</h2><p>{t('Bu siteyi Safari’de açın. Paylaş menüsünden Ana Ekrana Ekle’yi seçin. Görünüyorsa Web Uygulaması Olarak Aç’ı etkinleştirip Ekle’ye dokunun.','Open this site in Safari. From Share, choose Add to Home Screen. Turn on Open as Web App if shown, then tap Add.')}</p></section>
    <section className="panel"><h2>Android</h2><p>{t('Bu siteyi Chrome’da açın. ⋮ menüsünden Uygulamayı yükle veya Ana ekrana ekle’yi seçin ve yüklemeyi onaylayın.','Open this site in Chrome. In the ⋮ menu, choose Install app or Add to Home screen, then confirm installation.')}</p></section>
    {!deviceDemo&&<section className="panel"><h2>{t('Çevrimdışı demo','Offline demo')}</h2>
      <a className="browse-link" href="./demo/">{t('Cihaz demosunu aç','Open the device demo')}</a>
      <p>{t('Demo siparişleri ve stok bu cihazda saklanır.','Demo orders and stock are saved on this device.')}</p>
    </section>}
    {!deviceDemo&&<section className="panel"><h2>Windows</h2>
      <a className="browse-link" href="./downloads/Inventro-Setup.exe" download><Download size={16}/>{t('Windows yükleyicisini indir','Download Windows installer')}</a>
      <p>{t('Windows uygulaması çevrimdışı çalışır. Siparişler ve stok bu bilgisayarda saklanır.','The Windows app works offline. Orders and stock are saved on this computer.')}</p>
    </section>}
  </main>
}
