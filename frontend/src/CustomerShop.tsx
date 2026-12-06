import {useEffect,useRef,useState,type FormEvent} from 'react'
import {customerSessionKey,demoAccounts} from './deployment'
import {ApiError,type Cart,type PublicProduct,type Session,type createStoreApi} from './api'

export type ShoppingProps={customer:Session|null;updateCustomer:(next:Session|null)=>void}
type Props=ShoppingProps & {api:ReturnType<typeof createStoreApi>;t:(tr:string,en:string)=>string}

export function loadCustomer():Session|null {
  try {
    const s=JSON.parse(sessionStorage.getItem(customerSessionKey)||'null')
    return s?.user.role==='customer'&&Date.parse(s.expires_at)>Date.now()?s:null
  } catch{return null}
}
function destination(next:string){return /^shop(?:\/products|\/install|\/cart|\/checkout|\/complete|\/profile|\/orders(?:\/\d+)?|\/payment\/\d+|\/\d+)?(?:\?.*)?$/.test(next)?next:'shop'}
export function customerLoginLink(next:string){return '#shop/sign-in?'+new URLSearchParams({next:destination(next)})}

export function CustomerAuth({api,t,register,next,updateCustomer}:Props & {register:boolean;next:string}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[created,setCreated]=useState(false)
  const signingUp=register&&!created
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return
    const f=new FormData(e.currentTarget), email=String(f.get('email')).trim(),password=String(f.get('password'))
    setBusy(true);setError('')
    try{
      if(signingUp){await api.registerCustomer(String(f.get('name')).trim(),email,password);setCreated(true)}
      const s=await api.login(email,password)
      if(s.user.role!=='customer'){await api.logout(s.token);throw Error(t('Müşteri hesabıyla giriş yapın.','Use a customer account here.'))}
      updateCustomer(s);location.hash=destination(next)
    } catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(false)}
  }
  return <main className="login panel"><h1>{signingUp?t('Hesap oluştur','Create account'):t('Müşteri girişi','Customer sign in')}</h1>
    <form onSubmit={submit}>{signingUp&&<label>{t('Ad soyad','Full name')}<input name="name" autoComplete="name" required maxLength={100}/></label>}
    <label>{t('E-posta','Email')}<input key={'email-'+signingUp} name="email" type="email" autoComplete="email" defaultValue={demoAccounts&&!signingUp?'customer@store.test':''} maxLength={120} required/></label>
    <label>{t('Şifre','Password')}<input key={'password-'+signingUp} name="password" type="password" autoComplete={signingUp?'new-password':'current-password'} defaultValue={demoAccounts&&!signingUp?'Customer123':''} minLength={signingUp?8:undefined} required/></label>
    {signingUp&&<small>{t('En az 8 karakter, bir harf ve bir rakam.','Use at least 8 characters, including a letter and a number.')}</small>}
    {error&&<p role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{signingUp?t('Hesap oluştur','Create account'):t('Giriş yap','Sign in')}</button></form>
    <a className="browse-link" href={signingUp?customerLoginLink(next):'#shop/register?'+new URLSearchParams({next:destination(next)})}>{signingUp?t('Mevcut hesapla giriş yap','Sign in with an existing account'):t('Hesap oluştur','Create account')}</a></main>
}

export function AddItem({api,t,current,product,customer,updateCustomer}:Props&{current:string;product:PublicProduct}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('')
  async function add(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!customer||busy)return
    const qty=Number(new FormData(e.currentTarget).get('qty'))
    setBusy(true);setError('');setMessage('')
    try{const r=await api.addToCart(customer.token,product.id,qty);setMessage(r.warning||t('Sepete eklendi.','Added to cart.'))}
    catch(e){if(e instanceof ApiError&&e.status===401){updateCustomer(null);location.hash=customerLoginLink(current)}else setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(false)}
  }
  if(!product.stock_qty)return null
  if(!customer)return <a className="primary" href={customerLoginLink(current)}>{t('Sepete eklemek için giriş yap','Sign in to add to cart')}</a>
  return <><form className="cart-actions" onSubmit={add}><label>{t('Adet','Quantity')} <input name="qty" type="number" step="1" min="1" max={Math.min(1000,product.stock_qty)} defaultValue="1" required/></label><button className="primary" disabled={busy}>{t('Sepete ekle','Add to cart')}</button></form>
    {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message} <a href="#shop/cart">{t('Sepeti görüntüle','View cart')}</a></p>}</>
}

export function ShoppingCart({api,t,lang,token,updateCustomer}:Props&{lang:string;token:string}){
  const [cart,setCart]=useState<Cart|null>(null)
  const [busy,setBusy]=useState(false),[revision,reload]=useState(0)
  const [error,setError]=useState(''),[warning,setWarning]=useState(''),[cleared,setCleared]=useState(false)
  const [loadFailed,setLoadFailed]=useState(false)
  const requestVersion=useRef(0)
  const continueLink=useRef<HTMLAnchorElement>(null)

  function reportError(e:unknown){
    if(e instanceof ApiError && e.status===401){
      updateCustomer(null)
      location.hash=customerLoginLink('shop/cart')
      return
    }
    setError(e instanceof Error?e.message:String(e))
  }

  useEffect(()=>{
    const version=++requestVersion.current
    setCart(null)
    setLoadFailed(false)
    api.cart(token).then(({cart})=>{
      if(version===requestVersion.current)setCart(cart)
    }).catch(e=>{
      if(version!==requestVersion.current)return
      setLoadFailed(true)
      reportError(e)
    })
    return ()=>{requestVersion.current++}
  },[api,token,revision])

  async function update(operation:()=>Promise<{cart:Cart;warning?:string}>,clearAll=false){
    if(busy||!cart)return
    const version=requestVersion.current
    setBusy(true)
    setError('')
    setWarning('')
    setCleared(false)
    try{
      const result=await operation()
      if(version!==requestVersion.current)return
      setCart(result.cart)
      setWarning(result.warning||'')
      setCleared(clearAll && result.cart.items.length===0)
      if(!result.cart.items.length)continueLink.current?.focus()
    }catch(e){
      if(version!==requestVersion.current)return
      reportError(e)
      if(!(e instanceof ApiError && e.status===401)){
        setCart(null)
        reload(v=>v+1)
      }
    }finally{
      if(version===requestVersion.current)setBusy(false)
    }
  }

  function clearCart(){
    if(window.confirm(t('Sepetinizdeki tüm ürünler kaldırılsın mı?','Remove all items from your cart?'))){
      void update(()=>api.clearCart(token),true)
    }
  }

  const money=(n:number)=>Intl.NumberFormat(lang,{style:'currency',currency:'TRY'}).format(n)
  return <main className="storemain catalog">
    <div className="sectionhead"><h1>{t('Sepetim','Your cart')}</h1>
      <a ref={continueLink} href="#shop/products">{t('Alışverişe devam et','Continue shopping')}</a>
    </div>
    {error&&<p role="alert">{error}</p>}
    {warning&&<p role="status">{warning}</p>}
    {loadFailed&&<button className="secondary" onClick={()=>{setError('');reload(v=>v+1)}}>{t('Yenile','Refresh')}</button>}
    {!cart&&!loadFailed&&<p role="status">{t('Yükleniyor…','Loading…')}</p>}
    {cart && (cart.items.length===0 ?
      <p className="panel empty" role="status">{cleared?t('Sepetiniz boşaltıldı.','Your cart was cleared.'):t('Sepetiniz boş.','Your cart is empty.')}</p> :
      <section className="panel cart-panel" aria-busy={busy}>
        {cart.items.map(i=><article key={i.product_id} className="cart-row">
          <div><a href={'#shop/'+i.product_id}><strong>{i.name}</strong></a><small>{i.sku} · {money(i.unit_price)}</small>
            {!i.available&&<p>{t('Mevcut stok','Available stock')} · {i.stock_qty}</p>}
          </div>
          <form className="cart-actions" onSubmit={e=>{
            e.preventDefault()
            const quantity=Number(new FormData(e.currentTarget).get('quantity'))
            void update(()=>api.setCartQuantity(token,i.product_id,quantity))
          }}>
            <label>{t('Adet','Quantity')} <input key={i.quantity} name="quantity" required type="number" min="1" max={Math.min(1000,i.stock_qty)} step="1" defaultValue={i.quantity} disabled={busy||!i.stock_qty}/></label>
            <button className="secondary" disabled={busy||!i.stock_qty}>{t('Güncelle','Update')}</button>
            <button type="button" className="secondary" disabled={busy} onClick={()=>void update(()=>api.setCartQuantity(token,i.product_id,0))}>{t('Kaldır','Remove')}</button>
          </form>
          <strong>{money(i.subtotal)}</strong>
        </article>)}
        <footer>
          <span>{t('Ürün adedi','Units')} · {cart.item_count}</span><strong>{t('Toplam','Total')} · {money(cart.total)}</strong>
          <div className="cart-actions">
            <button className="secondary" type="button" disabled={busy} onClick={clearCart}>{t('Sepeti boşalt','Clear cart')}</button>
            {!busy&&cart.items.every(i=>i.available)&&<a className="primary" href="#shop/checkout">{t('Ödemeye geç','Checkout')}</a>}
          </div>
        </footer>
      </section>)}
  </main>
}

