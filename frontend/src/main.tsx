import { loadCustomer, customerLoginLink } from './CustomerShop'
import { Storefront, isStore } from './Storefront'
import { StaffQueue } from './StaffQueue'
import { StaffOverview, StaffProfile } from './StaffWorkspace'
import { Reports } from './Reports'
import { CustomerOrders } from './CustomerOrders'
import { translations } from './orderStatus'
import { SupplierOrders } from './SupplierOrders'
import { Suppliers } from './Suppliers'
import { StockAlerts } from './StockAlerts'
import { Categories } from './Categories'
import { Inventory } from './Inventory'
import { Products } from './Products'
import { useState, useEffect, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { FolderTree, Box, House, ChartNoAxesCombined, TriangleAlert, Sun, Moon, LogOut, RefreshCw, Wallet, ShoppingCart, ClipboardList, Truck, ArrowRight, Menu, X, Layers, CircleDollarSign, UserRound } from 'lucide-react'
import { createStoreApi, ApiError, type Session, type StockAlert, type AdminDashboard } from './api'
import './style.css'
import {configureInstallation,OfflineNotice} from './DeviceInstall'
import {connectionMessage,unified,deviceDemo,desktop,demoAccounts,teamSessionKey,customerSessionKey} from './deployment'
import {DeviceMode} from './DeviceMode'
import {deviceTransport} from './deviceTransport'

const api = createStoreApi(unified?'/api':'http://127.0.0.1:5000/api',deviceDemo?deviceTransport:fetch)
configureInstallation()
const colors = ['#8473ff','#e9b65f','#5bafdf','#4cc99a','#d186d6','#8999b7','#e98886','#b8a8ff']

type T = (tr:string, en:string)=>string
function Brand(){return <div className="brand"><Box size={34} strokeWidth={1.7}/>inventro<span>.</span></div>}
function loadSession(): Session|null {
  try {
    const s = JSON.parse(sessionStorage.getItem(teamSessionKey) || 'null')
    return ['admin','staff'].includes(s?.user?.role) && Date.parse(s.expires_at)>Date.now() ? s : null
  } catch {return null}
}

function App(){
 const [lang,setLang] = useState('en')
 return <>{deviceDemo?<DeviceMode lang={lang}/>:unified&&!desktop&&<OfflineNotice lang={lang}/>}<Workspace lang={lang} setLang={setLang}/></>
}
function Workspace({lang,setLang}:{lang:string;setLang:(next:string)=>void}){
 const [customer,setCustomer]=useState<Session|null>(loadCustomer)
 const [theme,setTheme] = useState(localStorage.getItem('inventro-theme') || 'dark')
 const [session,setSession] = useState<Session|null>(loadSession)
 const [error,setError] = useState('')
 const [busy,setBusy] = useState(false)
 const [section,setSection] = useState(()=>location.hash.slice(1) || 'overview')
 const [pageName, query=''] = section.split('?')
 useEffect(()=>{
   function navigate(){setSection(location.hash.slice(1) || 'overview')}
   window.addEventListener('hashchange',navigate)
   return ()=>window.removeEventListener('hashchange',navigate)
 },[])
 useEffect(()=>{
   if(session?.user.role==='staff' && !['queue','staff-overview','staff-profile'].includes(pageName) && !isStore(section))location.replace('#queue')
 },[session,section])
 const [menu,setMenu] = useState(false)
 const t:T = (tr,en)=>lang==='tr'?tr:en
 useEffect(()=>{document.documentElement.dataset.theme=theme; localStorage.setItem('inventro-theme',theme)},[theme])
 useEffect(()=>{document.documentElement.lang=lang},[lang])
 function clear(){sessionStorage.removeItem(teamSessionKey); setSession(null);setLang('en');setMenu(false)}
 async function signIn(e:FormEvent<HTMLFormElement>){
   e.preventDefault(); const f=new FormData(e.currentTarget);setBusy(true);setError('')
   try {
     const next=await api.login(String(f.get('email')),String(f.get('password')))
     if(!['admin','staff'].includes(next.user.role)){await api.logout(next.token);throw Error(t('Yönetici veya personel hesabı gerekli.','Use an administrator or staff account.'))}
     sessionStorage.setItem(teamSessionKey,JSON.stringify(next));setSession(next)
   } catch(e){setError(e instanceof TypeError?connectionMessage(t):String((e as Error).message))}
   finally {setBusy(false)}
 }
 async function logout(){try{await api.logout(session!.token)}finally{clear()}}
 const controls=<div className="controls"><div className="switch">{['en','tr'].map(l=><button key={l} aria-pressed={lang===l} onClick={()=>setLang(l)}>{l.toUpperCase()}</button>)}</div><button className="iconbtn" aria-label={t('Temayı değiştir','Switch theme')} onClick={()=>setTheme(theme==='dark'?'light':'dark')}>{theme==='dark'?<Sun/>:<Moon/>}</button></div>
 function updateCustomer(next:Session|null){
   if(next)sessionStorage.setItem(customerSessionKey,JSON.stringify(next))
   else sessionStorage.removeItem(customerSessionKey)
   setCustomer(next)
 }
 function signOutCustomer(){
   if(!customer)return
   const token=customer.token
   updateCustomer(null)
   location.hash='shop'
   void api.logout(token).catch(()=>{})
 }
 if(isStore(section))return <div className="store">
   <header className="storebar">
     <a href="#shop" aria-label={t('Mağaza ana sayfası','Store home')}><Brand/></a>
     <a href="#shop/products" aria-current={section==='shop/products'||section.startsWith('shop/products?')||section.startsWith('shop?')?'page':undefined}>{t('Ürünler','Products')}</a>
     <a href="#shop/cart">{t('Sepet','Cart')}</a>
     {customer?<><a href="#shop/orders">{t('Siparişlerim','My orders')}</a>
       <a href="#shop/profile">{t('Profilim','My profile')}</a>
       <button onClick={signOutCustomer}>{t('Çıkış yap','Sign out')}</button></>:
       <a href={customerLoginLink(section)}>{t('Müşteri girişi','Customer sign in')}</a>}
     <a href={session?.user.role==='staff'?'#queue':'#overview'}>{session?t('Panele dön','Back to workspace'):t('Ekip girişi','Team sign in')}</a>
     {controls}
   </header>
   <Storefront customer={customer} updateCustomer={updateCustomer} api={api} section={section} lang={lang} t={t}/>
   {unified&&!desktop&&pageName!=='shop/install'&&<footer className="store-install-link"><a href="#shop/install">{t('Inventro’yu yükle','Install Inventro')}</a></footer>}
 </div>
 if(!session)return <div className="loginwrap"><header><Brand/>{controls}</header><main className="login panel"><div className="loginicon"><Layers/></div><h1>{t('Mağaza ekibi girişi','Store team sign in')}</h1><p>{t('Mağaza yönetim paneline giriş yapın.','Sign in to your store dashboard.')}</p><form onSubmit={signIn}><label>{t('E-posta','Email')}<input type="email" name="email" autoComplete="username" required defaultValue={unified&&!demoAccounts?'':['queue','staff-overview','staff-profile'].includes(pageName)?'staff@store.test':'admin@store.test'}/></label><label>{t('Şifre','Password')}<input type="password" autoComplete="current-password" name="password" defaultValue={demoAccounts?(['queue','staff-overview','staff-profile'].includes(pageName)?'Staff12345':'Admin12345'):''} required/></label>{error&&<p role="alert">{error}</p>}<button className="primary" disabled={busy}>{t('Giriş yap','Sign in')} <ArrowRight size={17}/></button></form><a className="browse-link" href="#shop">{t('Mağazaya göz at','Browse store')}</a></main></div>
 const staff=session.user.role==='staff'

 const inventoryProduct = new URLSearchParams(query).get('product')
 const inventoryId = inventoryProduct && /^[1-9]\d*$/.test(inventoryProduct) ? Number(inventoryProduct) : undefined
 const queueLink={id:'queue',icon:ClipboardList,title:t('Sipariş Kuyruğu','Order queue')}
 const links=staff?[{id:'staff-overview',icon:House,title:t('Genel Bakış','Overview')},queueLink,{id:'staff-profile',icon:UserRound,title:t('Profilim','My profile')}]:[{id:'overview',icon:House,title:t('Genel Bakış','Overview')},{id:'products',icon:Box,title:t('Ürünler','Products')},{id:'categories',icon:FolderTree,title:t('Kategoriler','Categories')},{id:'inventory',icon:Layers,title:t('Stok Yönetimi','Inventory')},{id:'sales',icon:ChartNoAxesCombined,title:t('Satış Özeti','Sales overview')},{id:'stock',icon:TriangleAlert,title:t('Stok Uyarıları','Stock alerts')},{id:'customer-orders',icon:ShoppingCart,title:t('Müşteri Siparişleri','Customer orders')},{id:'suppliers',icon:Truck,title:t('Tedarikçiler','Suppliers')},{id:'supplier-orders',icon:ClipboardList,title:t('Tedarik Siparişleri','Supplier orders')},{id:'reports',icon:ChartNoAxesCombined,title:t('Raporlar','Reports')},queueLink]
 const CatalogPage = staff || pageName==='queue' ? StaffQueue : pageName==='reports' ? Reports : pageName==='customer-orders' ? CustomerOrders : pageName==='supplier-orders' ? SupplierOrders : pageName==='suppliers' ? Suppliers : pageName==='stock' ? StockAlerts : pageName==='categories' ? Categories : pageName==='inventory' ? Inventory : pageName==='products' ? Products : null
 const workspaceProps = {api, token:session.token, lang, t, expire:()=>{clear();setError('Your session expired.')}}
 function updateTeamUser(user:Session['user']){
   if(!session)return
   const next={...session,user}
   sessionStorage.setItem(teamSessionKey,JSON.stringify(next))
   setSession(next)
 }
 let content
 if(staff && pageName==='staff-overview') content=<StaffOverview {...workspaceProps}/>
 else if(staff && pageName==='staff-profile') content=<StaffProfile {...workspaceProps} onSaved={updateTeamUser}/>
 else if(CatalogPage) content=<CatalogPage {...workspaceProps} productId={pageName==='inventory'?inventoryId:undefined}/>
 else content=<Dashboard {...workspaceProps}/>
 return <div className="shell">
 {menu&&<button className="scrim" aria-label={t('Kapat','Close')} onClick={()=>setMenu(false)}/>}
 <aside id="workspace-navigation" className={menu?'open':''}><Brand/><nav>{links.map(({id,icon:Icon,title})=><a href={'#'+id} key={id} aria-current={pageName===id?'page':undefined} onClick={()=>setMenu(false)}><Icon size={18}/>{title}</a>)}<a href="#shop" onClick={()=>setMenu(false)}><ShoppingCart size={18}/>{t('Mağazaya göz at','Browse store')}</a></nav><div className="account"><div className="flex items-center gap-3"><span className="avatar">{staff?'ST':'AD'}</span><div><strong>{session.user.full_name}</strong><small>{staff?t('Sipariş Personeli','Order staff'):t('Mağaza Yöneticisi','Store administrator')}</small></div></div><button onClick={()=>void logout().catch(()=>{})}><LogOut size={17}/>{t('Çıkış Yap','Sign out')}</button></div></aside>
 <div className="workspace"><header className="bar"><button className="mobile iconbtn" aria-expanded={menu} aria-controls="workspace-navigation" aria-label={t('Menü','Menu')} onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button><span className="crumb">{staff?t('Personel Paneli','Staff panel'):t('Yönetim Paneli','Admin panel')}　/　<b>{(links.find(link=>link.id===pageName) || links[0]).title}</b></span>{controls}</header>{content}</div></div>
}

type Overview={dash:AdminDashboard; alerts:StockAlert[]; days:string[]; values:number[]}
function Dashboard({token,t,lang,expire}:{token:string;t:T;lang:string;expire:()=>void}){
 const [data,setData]=useState<Overview|null>(null),[error,setError]=useState(''),[revision,setRevision]=useState(0),[busy,setBusy]=useState(true)
 useEffect(()=>{
   let active=true;setBusy(true);setError('')
   const now=Date.now(), days=Array.from({length:7},(_,i)=>new Date(now-(6-i)*86400000).toISOString().slice(0,10))
   Promise.all([api.dashboard(token),api.alerts(token),api.sales(token,days[0],days[6])]).then(([dash,{alerts},sales])=>{
     if(active){setData({dash,alerts,days,values:days.map(day=>sales.per_day.find(x=>x.day===day)?.revenue??0)});requestAnimationFrame(()=>document.getElementById(location.hash.slice(1))?.scrollIntoView())}
   }).catch(e=>{if(active){if(e instanceof ApiError && e.status===401)expire();else setError(e.message)}}).finally(()=>{if(active)setBusy(false)})
   return ()=>{active=false}
 },[token,revision])
 const money=(n:number)=>new Intl.NumberFormat(lang,{style:'currency',currency:'TRY',maximumFractionDigits:2}).format(n)
 const d=data?.dash
 return <main id="overview"><div className="sectionhead"><div><h1>{t('Genel Bakış','Overview')}</h1><p>{t('Mağazanızın bugünkü durumuna genel bir bakış.','A snapshot of your store today.')}</p></div><button className="refresh" disabled={busy} onClick={()=>setRevision(revision+1)}><RefreshCw size={15}/>{t('Yenile','Refresh')}</button></div>
 {error&&<p role="alert">{error}</p>}{busy&&!data&&<p role="status">{t('Yükleniyor…','Loading…')}</p>}
 {d&&data&&<><div className="metrics">{[
 {icon:Wallet,label:t('Bugünkü Gelir',"Today's revenue"),value:money(d.today.revenue),note:t('Tamamlanan ödemeler','Successful payments')},
 {icon:ShoppingCart,label:t('Bugünkü Siparişler',"Today's orders"),value:d.today.orders,note:t('Ödenen siparişler','Paid orders')},
 {icon:Box,label:t('Aktif Ürünler','Active products'),value:d.active_products,note:t('Katalogdaki ürünler','Products in catalogue')},
 {icon:TriangleAlert,label:t('Stok Uyarıları','Stock alerts'),value:d.low_stock_products,note:d.out_of_stock_products+' '+t('ürün stokta yok','out of stock')}
 ].map(({icon:Icon,label,value,note},i)=><article key={i} className={'panel metric metric'+i}><span className="tile"><Icon/></span><div><h3>{label}</h3><strong>{value}</strong><small>{note}</small></div></article>)}</div>
 <div className="summaries">{[{href:'#queue',icon:ClipboardList,label:t('Hazırlanmayı Bekleyen Siparişler','Awaiting fulfilment'),value:d.waiting_for_fulfilment},{href:'#supplier-orders',icon:Truck,label:t('Açık Tedarik Siparişleri','Open supplier orders'),value:d.open_supplier_orders}].map(({href,icon:Icon,label,value})=><a href={href} className="panel strip" key={label}><span className="tile"><Icon/></span><div><h3>{label}</h3><b>{value}</b></div></a>)}</div>
 <div id="sales" className="charts"><section className="panel"><div className="panelhead"><h2>{t('Satış Özeti','Sales overview')}</h2><small>{t('Son 7 gün','Last 7 days')}</small></div><p>{t('Günlük satış geliri','Daily sales revenue')} (₺)</p><SalesChart data={data} lang={lang} t={t}/></section><section className="panel"><h2>{t('Sipariş Durumları','Order statuses')}</h2><StatusChart counts={d.orders_by_status} t={t} lang={lang}/></section></div>
 <section id="stock" className="panel stock"><div className="panelhead"><h2>{t('Kritik Stok','Critical stock')}</h2><small>{data.alerts.length} {t('ürün','products')}</small></div><div className="tablewrap"><table><thead><tr>{[t('Ürün','Product'),t('Mevcut Stok','In stock'),t('Stok Eşiği','Threshold'),t('Durum','Status')].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{data.alerts.map(x=><tr key={x.product_id}><td><div className="flex items-center gap-3"><span className="prodicon"><Box size={17}/></span><div><a className="stock-link" href={'#inventory?product='+x.product_id}>{x.name}</a><small>{x.sku}</small></div></div></td><td>{x.stock_qty}</td><td>{x.low_stock_threshold}</td><td><span className={'badge '+x.alert}>{x.alert==='OUT'?t('Stokta yok','Out of stock'):t('Düşük stok','Low stock')}</span></td></tr>)}</tbody></table></div>{!data.alerts.length&&<p>{t('Stok uyarısı yok.','No stock alerts.')}</p>}</section></>}</main>
}

function SalesChart({data,lang,t}:{data:Overview;lang:string;t:T}){
 const max=Math.max(1,...data.values)
 const points=data.values.map((n,i)=>[38+i*54,106-80*n/max])
 return <figure><svg viewBox="0 0 386 138" role="img" aria-label={t('Son yedi günün geliri','Revenue for the past seven days')}><defs><linearGradient id="fill" x2="0" y2="1"><stop stopColor="#8473ff" stopOpacity=".4"/><stop offset="1" stopColor="#8473ff" stopOpacity=".03"/></linearGradient></defs>{[0,1,2].map(i=><g key={i}><line x1="38" x2="362" y1={106-i*40} y2={106-i*40}/><text x="31" y={110-i*40} textAnchor="end">{Intl.NumberFormat(lang,{notation:'compact'}).format(max*i/2)}</text></g>)}<polygon points={'38,106 '+points.map(p=>p.join(',')).join(' ')+' 362,106'} fill="url(#fill)"/><polyline points={points.map(p=>p.join(',')).join(' ')} fill="none" stroke="#8473ff" strokeWidth="3"/>{points.map(([x,y],i)=><g key={x}><circle cx={x} cy={y} r="3" fill="#9487ff"><title>{data.days[i]} · ₺{data.values[i]}</title></circle><text textAnchor="middle" x={x} y="129">{new Date(data.days[i]+'T12:00Z').toLocaleDateString(lang,{weekday:'short',timeZone:'UTC'})}</text></g>)}</svg>{!data.values.some(Boolean)&&<figcaption>{t('Bu dönemde satış yok.','No sales during this period.')}</figcaption>}</figure>
}
function StatusChart({counts,t,lang}:{counts:Record<string,number>;t:T;lang:string}){
 const entries=Object.entries(counts).filter(([,n])=>n>0),total=entries.reduce((a,[,n])=>a+n,0)
 let angle=0
 const segments=entries.map(([,n],i)=>{const start=angle;angle+=360*n/total;return colors[i%colors.length]+' '+start+'deg '+angle+'deg'})
 return <div className="statusChart"><div className="donut" style={{background:total?'conic-gradient('+segments.join(',')+')':undefined}}><div><strong>{total}</strong><small>{t('Toplam sipariş','Total orders')}</small></div></div><div className="legend">{entries.length?entries.map(([key,n],i)=><div key={key}><i style={{background:colors[i%colors.length]}}/>{lang==='tr'?translations[key]||key:key}<b>{n}</b></div>):<p><CircleDollarSign size={17}/>{t('Henüz sipariş yok.','No orders yet.')}</p>}</div></div>
}
createRoot(document.getElementById('root')!).render(<App/>)













