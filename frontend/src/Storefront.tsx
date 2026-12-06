import {MyOrders} from './MyOrders'
import {CustomerProfile} from './CustomerProfile'
import {CustomerAuth, ShoppingCart, AddItem, type ShoppingProps} from './CustomerShop'
import {useEffect,useState,type FormEvent} from 'react'
import {ArrowLeft,ArrowRight,ArrowUpRight,BatteryCharging,Box,Cable,Headphones,MonitorSmartphone,Search,Shield,Smartphone} from 'lucide-react'
import {ApiError,type Catalogue,type Category,type PublicProduct,type createStoreApi} from './api'
import './storefront.css'
import './storeHome.css'
import {Checkout,Complete} from './Checkout'
import {DeviceInstall} from './DeviceInstall'
import {unified,desktop} from './deployment'

type Props=ShoppingProps & {api:ReturnType<typeof createStoreApi>;section:string;lang:string;t:(tr:string,en:string)=>string}
export function isStore(section:string){return /^shop(?:$|[/?])/.test(section)}
const icons:Record<string,typeof Box>={'Phone Cases':Smartphone,'Screen Protectors':Shield,'Chargers & Cables':Cable,'Power Banks':BatteryCharging,'Headphones & Earbuds':Headphones,'Holders & Mounts':MonitorSmartphone}
const turkishCategories:Record<string,string>={
  'Phone Cases':'Telefon kılıfları',
  'Screen Protectors':'Ekran koruyucular',
  'Chargers & Cables':'Şarj cihazları ve kablolar',
  'Power Banks':'Taşınabilir şarj cihazları',
  'Headphones & Earbuds':'Kulaklıklar',
  'Holders & Mounts':'Tutucular ve standlar',
}

function categoryName(name:string,t:Props['t']){
  return t(turkishCategories[name]??name,name)
}

function catalogLink(query=''){
  return '#shop/products'+(query?'?'+query:'')
}

function Photo({p}:{p:PublicProduct}){
  const [failed,setFailed]=useState(false)
  const Icon=icons[p.category]||Box
  return <div className="storephoto">{!failed&&p.image_url&&/^https?:\/\//i.test(p.image_url)?
    <img alt={p.name} src={p.image_url} loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:<Icon size={64} strokeWidth={1.2} aria-hidden="true"/>}</div>
}

export function Storefront(props:Props){
  const [path,query='']=props.section.split('?')
  if(unified&&path==='shop/install')return desktop?<StoreHome {...props}/>:<DeviceInstall t={props.t}/>
  const history=/^shop\/orders(?:\/(\d+))?$/.exec(path)
  const legacyPayment=/^shop\/payment\/(\d+)$/.exec(path)
  const target=legacyPayment?'shop/complete?order='+legacyPayment[1]:props.section
  const requiresCustomer=history||legacyPayment||['shop/profile','shop/cart','shop/checkout','shop/complete'].includes(path)
  if (requiresCustomer && !props.customer) return <CustomerAuth key={target} {...props} register={false} next={target}/>
  if (path==='shop/sign-in'||path==='shop/register') {
    return <CustomerAuth key={path} {...props} register={path==='shop/register'} next={new URLSearchParams(query).get('next')||'shop'}/>
  }
  if (props.customer) {
    const key=props.customer.user.id+'-'+target
    if (path==='shop/profile') return <CustomerProfile key={key} {...props} customer={props.customer}/>
    if (history) return <MyOrders key={key} {...props} customer={props.customer} orderId={history[1]}/>
    if (path==='shop/cart') return <ShoppingCart key={key} {...props} token={props.customer.token}/>
    if (path==='shop/checkout') return <Checkout key={key} {...props}/>
    if (path==='shop/complete'||legacyPayment) return <Complete key={key} {...props} section={target}/>
  }
  if (path==='shop'&&!query) return <StoreHome {...props}/>
  if (path==='shop'||path==='shop/products') return <Listing key={query} {...props} query={query}/>
  return <Detail key={path} {...props} id={path.slice(5)} query={query}/>
}

function ProductCard({product,currency,t,query='',nested=false}:{
  product:PublicProduct;currency:Intl.NumberFormat;t:Props['t'];query?:string;nested?:boolean
}){
  const Heading=nested?'h3':'h2'
  return <a className="panel storecard" href={'#shop/'+product.id+(query?'?'+query:'')}>
    <Photo p={product}/>
    <div className="storecopy">
      <small>{categoryName(product.category,t)}</small>
      <Heading>{product.name}</Heading>
      <p>{product.availability==='in_stock'?t('Stokta','In stock'):t('Stokta yok','Out of stock')}</p>
      <footer><strong>{currency.format(product.price)}</strong><ArrowUpRight size={17} aria-hidden="true"/></footer>
    </div>
  </a>
}

function StoreHome({api,t,lang}:Props){
  const [content,setContent]=useState<{categories:Category[];products:PublicProduct[]}|null>(null)
  const [failed,setFailed]=useState(false)
  const [attempt,setAttempt]=useState(0)
  useEffect(()=>{
    let active=true
    setFailed(false)
    Promise.all([
      api.catalogueCategories(),
      api.catalogue(new URLSearchParams({sort:'newest',page_size:'4'})),
    ]).then(([groups,catalogue])=>{
      if(active)setContent({categories:groups.categories,products:catalogue.products})
    }).catch(()=>{if(active)setFailed(true)})
    return ()=>{active=false}
  },[api,attempt])

  const currency=new Intl.NumberFormat(lang,{style:'currency',currency:'TRY'})
  return <main className="storemain store-home">
    <section className="store-home-hero" aria-labelledby="store-home-heading">
      <img className="store-home-art" src="./store-home.webp" alt="" fetchPriority="high"/>
      <div className="store-home-intro">
        <h1 id="store-home-heading">{t('Yaşam tarzınıza uygun mobil aksesuarlar','Mobile accessories for your lifestyle')}</h1>
        <p>{t('Telefonunuz için kılıfları, taşınabilir şarj cihazlarını, ekran koruyucuları ve daha fazlasını keşfedin.','Explore cases, power banks, screen protectors and more for your phone.')}</p>
        <a className="store-home-cta" href={catalogLink()}>{t('Alışverişe başla','Shop now')} <ArrowRight size={18} aria-hidden="true"/></a>
      </div>
    </section>
    {failed?<div className="panel store-home-status" role="alert">
      {t('Kategoriler ve ürünler yüklenemedi.','Categories and products could not be loaded.')}
      <button type="button" onClick={()=>setAttempt(n=>n+1)}>{t('Tekrar dene','Retry')}</button>
    </div>:!content?<p role="status">{t('Mağaza yükleniyor…','Loading store…')}</p>:
      <>
        <section aria-labelledby="store-home-categories">
          <div className="store-home-heading"><h2 id="store-home-categories">{t('Kategoriye göre alışveriş','Shop by category')}</h2></div>
          {content.categories.length?<div className="store-home-categories">
            {content.categories.map(category=>{
              const Icon=icons[category.name]||Box
              return <a className="panel store-home-category" key={category.id} href={catalogLink('category_id='+category.id)}>
                <span className="store-home-icon"><Icon size={22} strokeWidth={1.6} aria-hidden="true"/></span>
                <span><strong>{categoryName(category.name,t)}</strong><small>{category.product_count} {t('ürün',category.product_count===1?'product':'products')}</small></span>
              </a>
            })}
          </div>:<p>{t('Henüz kategori eklenmedi.','No categories are available yet.')}</p>}
        </section>
        <section aria-labelledby="store-home-latest">
          <div className="store-home-heading">
            <h2 id="store-home-latest">{t('Yeni gelenler','New arrivals')}</h2>
            <a href={catalogLink('sort=newest')}>{t('Tüm ürünleri gör','View all products')} <ArrowRight size={16} aria-hidden="true"/></a>
          </div>
          {content.products.length?<div className="storegrid store-home-products">
            {content.products.map(product=><ProductCard key={product.id} product={product} currency={currency} t={t} query="sort=newest" nested/>)}
          </div>:<p>{t('Henüz ürün eklenmedi.','No products are available yet.')}</p>}
        </section>
      </>
    }
  </main>
}

function Listing({api,t,lang,query}:Props&{query:string}){
  const params=new URLSearchParams(query)
  const [result,setResult]=useState<Catalogue|null>(null),[categories,setCategories]=useState<Category[]>([])
  const [error,setError]=useState(''),[revision,reload]=useState(0)
  useEffect(()=>{
    let current=true
    const args=new URLSearchParams(query);args.set('page_size','12')
    setError('');setResult(null)
    Promise.all([api.catalogue(args),api.catalogueCategories()]).then(([data,groups])=>{
      if(current){setResult(data);setCategories(groups.categories)}
    }).catch(e=>{if(current)setError(e.message)})
    return ()=>{current=false}
  },[query,api,revision])
  function apply(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const args=new URLSearchParams()
    for(const [key,value] of new FormData(e.currentTarget))if(String(value).trim())args.set(key,String(value).trim())
    location.hash=catalogLink(args.toString())
  }
  function pageLink(n:number){const args=new URLSearchParams(query);args.set('page',String(n));return catalogLink(args.toString())}
  const page=result?.page??1, pages=result?Math.ceil(result.total/result.page_size):0
  const currency=new Intl.NumberFormat(lang,{style:'currency',currency:'TRY'})
  return <main className="storemain catalog"><div className="sectionhead"><div><h1>{t('Mobil aksesuarlar','Mobile accessories')}</h1></div>{result&&<small>{result.total} {t('ürün','products')}</small>}</div>
    <div className="storelayout"><form className="panel storefilters" onSubmit={apply}>
      <label>{t('Ürün ara','Search products')}<div className="searchfield"><Search size={16}/><input name="q" type="search" defaultValue={params.get('q')||''} placeholder={t('Ürün veya model','Product or model')}/></div></label>
      <label>{t('Kategori','Category')}<select aria-label={t('Kategori','Category')} name="category_id" key={categories.length} defaultValue={params.get('category_id')||''}><option value="">{t('Tüm kategoriler','All categories')}</option>{categories.map(c=><option key={c.id} value={c.id}>{categoryName(c.name,t)} ({c.product_count})</option>)}</select></label>
      <label>{t('Sıralama','Sort by')}<select aria-label={t('Sıralama','Sort by')} name="sort" defaultValue={params.get('sort')||'name'}>{[['name',t('Ada göre','Name')],['price_asc',t('En düşük fiyat','Price: low to high')],['price_desc',t('En yüksek fiyat','Price: high to low')],['newest',t('En yeni','Newest')]].map(([v,label])=><option value={v} key={v}>{label}</option>)}</select></label>
      <label className="stockcheck"><input type="checkbox" name="in_stock" value="true" defaultChecked={params.get('in_stock')==='true'}/>{t('Sadece stoktakiler','In stock only')}</label>
      <button className="primary">{t('Uygula','Apply filters')}</button>{query&&<a href={catalogLink()}>{t('Filtreleri temizle','Clear filters')}</a>}
    </form><div>{error?<p role="alert">{error} <button onClick={()=>reload(v=>v+1)}>{t('Tekrar dene','Retry')}</button></p>:!result?<p role="status">{t('Yükleniyor…','Loading…')}</p>:
    <><section className="storegrid">{result.products.map(p=><ProductCard key={p.id} product={p} currency={currency} t={t} query={query}/>)}</section>
    {!result.products.length&&<p className="empty">{t('Ürün bulunamadı.','No matching products.')}</p>}
    {(pages>1||page>1)&&<div className="storepages">{page>1&&<a href={pageLink(page-1)}>{t('Önceki','Previous')}</a>}<small>{page} / {Math.max(pages,1)}</small>{page<pages&&<a href={pageLink(page+1)}>{t('Sonraki','Next')}</a>}</div>}</>}</div></div></main>
}

function Detail({api,t,lang,id,query,section,customer,updateCustomer}:Props&{id:string;query:string}){
  const [product,setProduct]=useState<PublicProduct|null>(null),[error,setError]=useState(''),[revision,reload]=useState(0)
  useEffect(()=>{
    let active=true;setError('')
    if(!/^\d+$/.test(id)){setError('missing');return}
    api.publicProduct(id).then(r=>{if(active)setProduct(r.product)}).catch(e=>{if(active)setError(e instanceof ApiError&&e.status===404?'missing':e.message)})
    return ()=>{active=false}
  },[api,id,revision])
  const p=product
  return <main className="storemain"><a className="storeback" href={catalogLink(query)}><ArrowLeft size={16}/>{t('Kataloğa dön','Back to catalogue')}</a>
    {error?<p role="alert">{error==='missing'?t('Bu ürün mevcut değil.','This product is unavailable.'):error} {error!=='missing'&&<button onClick={()=>reload(v=>v+1)}>{t('Tekrar dene','Retry')}</button>}</p>:!p?<p role="status">{t('Yükleniyor…','Loading…')}</p>:
    <article className="panel storedetail"><Photo p={p}/><div><small>{categoryName(p.category,t)}</small><h1>{p.name}</h1><strong className="storeprice">{new Intl.NumberFormat(lang,{style:'currency',currency:'TRY'}).format(p.price)}</strong>
    <p>{p.description}</p><dl>{[['SKU',p.sku],[t('Uyumlu modeller','Compatible models'),p.compatible_models||'—'],[t('Stok durumu','Availability'),p.stock_qty>0?p.stock_qty+' '+t('adet stokta','in stock'):t('Stokta yok','Out of stock')]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><AddItem api={api} t={t} current={section} product={p} customer={customer} updateCustomer={updateCustomer}/></div></article>}</main>
}








