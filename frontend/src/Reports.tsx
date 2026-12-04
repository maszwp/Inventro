import {useEffect,useState} from 'react'
import {Download,RefreshCw} from 'lucide-react'
import {ApiError,type createStoreApi,type SalesReport,type StockReport,type SupplierReport,type ReportKind} from './api'
import './reports.css'

type Props={api:ReturnType<typeof createStoreApi>;token:string;t:(tr:string,en:string)=>string;lang:string;expire:()=>void}
type Result={kind:'sales';data:SalesReport}|{kind:'stock';data:StockReport}|{kind:'supplier-orders';data:SupplierReport}

function ReportTable({title,columns,rows,empty}:{title:string;columns:string[];rows:(string|number)[][];empty:string}){
  return <section className="panel report-table"><h2>{title}</h2><div className="tablewrap"><table aria-label={title}><thead><tr>{columns.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>
    {rows.map(row=><tr key={row[0]}>{row.map((cell,i)=><td key={columns[i]}>{cell}</td>)}</tr>)}
  </tbody></table></div>{!rows.length&&<p className="empty">{empty}</p>}</section>
}

export function Reports(props:Props){
  const {t}=props
  const [kind,select]=useState<ReportKind>('sales')
  const [from,setFrom]=useState(''),[to,setTo]=useState('')
  const titles:Record<ReportKind,string>={sales:t('Satış','Sales'),stock:t('Stok','Stock'),'supplier-orders':t('Tedarik siparişleri','Supplier orders')}
  return <main className="catalog report-page"><div className="sectionhead"><div><h1>{t('Raporlar','Reports')}</h1><p>{t('Satışları, stok değerini ve tedarik teslimatlarını inceleyin.','Review sales, stock value and supplier deliveries.')}</p></div></div>
    <div className="report-tabs">{(Object.keys(titles) as ReportKind[]).map(k=><button key={k} className={k===kind?'primary':'secondary'} aria-pressed={kind===k} onClick={()=>select(k)}>{titles[k]}</button>)}</div>
    {kind!=='stock'&&<div className="filters report-dates"><label>{t('Başlangıç','From')} <input type="date" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label>
    <label>{t('Bitiş','To')} <input type="date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label></div>}
    {kind!=='stock'&&from&&to&&from>to?<p role="alert">{t('Bitiş tarihi başlangıçtan önce olamaz.','End date must be on or after the start date.')}</p>:
    <ReportBody key={[kind,from,to].join('/')} {...props} kind={kind} from={from} to={to}/>}</main>
}

function ReportBody({api,token,t,lang,expire,kind,from,to}:Props & {kind:ReportKind;from:string;to:string}){
  const [result,setResult]=useState<Result|null>(null),[error,setError]=useState(''),[revision,reload]=useState(0)
  const [exporting,setExporting]=useState(false)
  function fail(e:unknown){if(e instanceof ApiError&&e.status===401)expire();else setError(e instanceof Error?e.message:String(e))}
  useEffect(()=>{
    let current=true
    async function read():Promise<Result>{
      if(kind==='stock')return {kind,data:await api.stockReport(token)}
      if(kind==='sales')return {kind,data:await api.sales(token,from,to)}
      return {kind,data:await api.supplierReport(token,from,to)}
    }
    setResult(null);setError('')
    read().then(r=>{if(current)setResult(r)}).catch(e=>{if(current)fail(e)})
    return ()=>{current=false}
  },[api,token,kind,from,to,revision])
  async function download(){
    setExporting(true);setError('')
    try{
      const blob=await api.reportCsv(token,kind,from,to)
      const url=URL.createObjectURL(blob),link=document.createElement('a')
      link.href=url;link.download=kind.replace('-','_')+'_report.csv';link.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),30000)
    }catch(e){fail(e)}finally{setExporting(false)}
  }
  const currency=new Intl.NumberFormat(lang,{style:'currency',currency:'TRY'})
  const money=(n:number)=>currency.format(n)
  const empty=t('Bu dönem için kayıt yok.','No records for this period.')
  const cards=result?.kind==='sales'?[
    [t('Gelir','Revenue'),money(result.data.revenue)],[t('Siparişler','Orders'),result.data.orders],
    [t('Satılan adet','Units sold'),result.data.items_sold],[t('Ortalama sipariş','Average order value'),money(result.data.average_order_value)]
  ]:result?.kind==='stock'?[[t('Aktif stok değeri','Active stock value'),money(result.data.total_stock_value)],[t('Düşük veya tükenmiş aktif ürünler','Active products low or out of stock'),result.data.low_or_out]]:[]
  const statuses:Record<string,string>={Ordered:'Sipariş verildi',Sent:'Gönderildi','Partially Received':'Kısmen teslim alındı',Received:'Teslim alındı',Cancelled:'İptal edildi'}
  return <><div className="report-actions"><button className="refresh" onClick={()=>reload(v=>v+1)}><RefreshCw size={16}/>{t('Yenile','Refresh')}</button>
    <button className="refresh" disabled={!result||exporting} onClick={download}><Download size={16}/>{t('CSV indir','Download CSV')}</button></div>
    {error&&<p role="alert">{error}</p>}{!result&&!error&&<p role="status">{t('Yükleniyor…','Loading…')}</p>}
    {!!cards.length&&<div className="report-cards">{cards.map(([label,value])=><article key={label} className="panel"><small>{label}</small><strong>{value}</strong></article>)}</div>}
    {result?.kind==='sales'&&<>
      <ReportTable title={t('Günlük satışlar','Daily sales')} columns={[t('Tarih','Date'),t('Siparişler','Orders'),t('Gelir','Revenue')]} rows={result.data.per_day.map(d=>[d.day,d.orders,money(d.revenue)])} empty={empty}/>
      <ReportTable title={t('En çok satanlar','Best sellers')} columns={[t('Ürün','Product'),t('Adet','Units'),t('Gelir','Revenue')]} rows={result.data.best_sellers.map(p=>[p.product_name,p.quantity,money(p.revenue)])} empty={empty}/></>}
    {result?.kind==='stock'&&<ReportTable title={t('Stok listesi','Stock breakdown')} columns={['SKU',t('Ürün','Product'),t('Kategori','Category'),t('Adet','Units'),t('Eşik','Threshold'),t('Durum','Status'),t('Aktif','Active'),t('Stok değeri','Stock value')]}
      rows={result.data.products.map(p=>[p.sku,p.name,p.category_name,p.stock_qty,p.low_stock_threshold,p.stock_level==='OK'?t('Yeterli','In stock'):p.stock_level==='LOW'?t('Düşük','Low'):t('Tükendi','Out of stock'),p.is_active?t('Evet','Yes'):t('Hayır','No'),money(p.stock_value)])} empty={t('Ürün yok.','No products.')}/>}
    {result?.kind==='supplier-orders'&&<ReportTable title={t('Tedarik teslimatları','Supplier deliveries')} columns={[t('Sipariş','Order'),t('Tedarikçi','Supplier'),t('Oluşturuldu','Created'),t('Beklenen tarih','Expected date'),t('Durum','Status'),t('Sipariş edilen','Ordered'),t('Teslim alınan','Received')]}
      rows={result.data.supplier_orders.map(o=>['#'+o.id,o.supplier,o.created_at.slice(0,10),o.expected_date||'—',t(statuses[o.status]??o.status,o.status),o.ordered_qty,o.received_qty])} empty={empty}/>}</>
}
