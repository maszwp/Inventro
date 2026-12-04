import {useEffect, useMemo, useState} from 'react'
import {ApiError, type InventoryItem, type Movement, type createStoreApi} from './api'

type Props = {
  api: ReturnType<typeof createStoreApi>
  token: string
  t: (tr: string, en: string) => string
  lang: string
  expire: () => void
  products: InventoryItem[]
}

const reasons: Record<string, [string, string]> = {
  adjustment: ['Stok ayarı', 'Stock adjustment'],
  order: ['Satış', 'Sale'],
  order_cancel: ['Sipariş iptali', 'Order cancellation'],
  supplier_delivery: ['Tedarik teslimatı', 'Supplier receipt']
}

export function InventoryMovements({api, token, products, lang, t, expire}: Props) {
  const [retry, setRetry] = useState<{catalogue: InventoryItem[]; targets: InventoryItem[]} | null>(null)
  const targets = retry?.catalogue === products ? retry.targets : products
  const [history, setHistory] = useState(new Map<number, Movement[]>())
  const [failures, setFailures] = useState<InventoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [product, setProduct] = useState('')
  const [reason, setReason] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    let next = 0
    const completed = new Map<number, Movement[]>()
    const failed = new Set<number>()
    setLoading(true)
    if (targets === products) {
      setHistory(new Map())
      setFailures([])
    }
    async function readProducts() {
      while (active && next < targets.length) {
        const row = targets[next++]
        try {
          const result = await api.movements(token, row.id, controller.signal)
          completed.set(row.id, result.movements)
        } catch (error) {
          if (!active) return
          if (error instanceof ApiError && error.status === 401) {
            active = false
            controller.abort()
            expire()
            return
          }
          failed.add(row.id)
        }
      }
    }
    const workers = Array.from({length: Math.min(4, targets.length)}, readProducts)
    void Promise.all(workers).then(() => {
      if (!active) return
      setHistory(previous => new Map([...previous, ...completed]))
      setFailures(targets.filter(row => failed.has(row.id)))
      setLoading(false)
    })
    return () => {active = false; controller.abort()}
  }, [api, token, products, targets])

  const entries = useMemo(() => products.flatMap(row =>
    (history.get(row.id) ?? []).map((movement, index) => ({row, movement, index}))
  ).sort((a, b) => b.movement.created_at.localeCompare(a.movement.created_at) || a.row.id - b.row.id || a.index - b.index),
  [products, history])
  const availableReasons = useMemo(() => Array.from(new Set([...Object.keys(reasons), ...entries.map(entry => entry.movement.reason)])), [entries])
  const reasonName = (code: string) => reasons[code] ? t(...reasons[code]) : code
  const invalidRange = !!from && !!to && from > to
  const filtered = useMemo(() => entries.filter(({row, movement}) => {
    const day = movement.created_at.slice(0, 10)
    return (!product || row.id === Number(product)) && (!reason || movement.reason === reason) && (!from || day >= from) && (!to || day <= to)
  }), [entries, product, reason, from, to])
  const affected = failures.filter(row => !product || row.id === Number(product))
  const pages = Math.max(1, Math.ceil(filtered.length / size))
  const current = Math.min(page, pages)
  const start = (current - 1) * size
  const timeFormat = useMemo(() => new Intl.DateTimeFormat(lang, {dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC'}), [lang])
  const columns = [t('Tarih ve saat (UTC)', 'Date and time (UTC)'), t('Ürün', 'Product'), t('Tür', 'Type'), t('Değişim', 'Change'), t('Stok', 'Stock'), t('İşlemi yapan', 'Changed by')]

  return <section aria-label={t('Stok hareketleri', 'Stock movements')}>
    <div className="movement-filters">
      <label>{t('Ürün', 'Product')}
        <select aria-label={t('Ürün', 'Product')} value={product} onChange={event => {setProduct(event.target.value); setPage(1)}}>
          <option value="">{t('Tüm ürünler', 'All products')}</option>
          {products.map(row => <option key={row.id} value={row.id}>{row.name} · {row.sku}</option>)}
        </select>
      </label>
      <label>{t('Hareket türü', 'Movement type')}
        <select aria-label={t('Hareket türü', 'Movement type')} value={reason} onChange={event => {setReason(event.target.value); setPage(1)}}>
          <option value="">{t('Tüm türler', 'All types')}</option>
          {availableReasons.map(code => <option key={code} value={code}>{reasonName(code)}</option>)}
        </select>
      </label>
      <label>{t('Başlangıç', 'From')}<input type="date" value={from} max={to || undefined} onChange={event => {setFrom(event.target.value); setPage(1)}}/></label>
      <label>{t('Bitiş', 'To')}<input type="date" value={to} min={from || undefined} onChange={event => {setTo(event.target.value); setPage(1)}}/></label>
    </div>
    {loading && <p role="status">{t('Stok hareketleri yükleniyor…', 'Loading stock movements…')}</p>}
    {affected.length > 0 && <div className="movement-errors" role="alert">
      <p>{t('Şu ürünlerin stok hareketleri yüklenemedi', 'Stock movements could not be loaded for')} · {affected.map(row => row.name + ' (' + row.sku + ')').join(', ')}</p>
      <button type="button" className="secondary" disabled={loading} onClick={() => setRetry({catalogue: products, targets: [...failures]})}>{t('Tekrar dene', 'Retry')}</button>
    </div>}
    {invalidRange ? <p role="alert">{t('Bitiş tarihi başlangıçtan önce olamaz.', 'End date must be on or after the start date.')}</p> :
      <div className="panel invlist movement-log">
        <table aria-label={t('Stok hareketleri', 'Stock movements')}><thead><tr>{columns.map(column => <th key={column}>{column}</th>)}</tr></thead>
          <tbody>{filtered.slice(start, start + size).map(({row, movement, index}) => <tr key={row.id + '-' + index}>
            <td>{timeFormat.format(new Date(movement.created_at.replace(' ', 'T') + 'Z'))}</td>
            <td><strong>{row.name}</strong><small>{row.sku}</small></td>
            <td>{reasonName(movement.reason)}{movement.note && <small>{movement.note}</small>}</td>
            <td data-label={columns[3]}>{movement.change_qty > 0 ? '+' : ''}{movement.change_qty}</td>
            <td data-label={columns[4]}>{movement.old_qty} → {movement.new_qty}</td>
            <td data-label={columns[5]}>{movement.changed_by || '—'}</td>
          </tr>)}</tbody>
        </table>
        {!loading && !affected.length && !filtered.length && <p className="empty">{t('Bu filtrelerle eşleşen stok hareketi yok.', 'No movements match these filters.')}</p>}
        <footer>
          <span>{filtered.length ? start + 1 : 0}–{Math.min(start + size, filtered.length)} / {filtered.length}</span>
          <div className="actions">
            <button type="button" aria-label={t('Önceki', 'Previous')} onClick={() => setPage(current - 1)} disabled={current === 1}>‹</button>
            {current} / {pages}
            <button type="button" aria-label={t('Sonraki', 'Next')} onClick={() => setPage(current + 1)} disabled={current === pages}>›</button>
          </div>
          <label>{t('Sayfa başına', 'Per page')} <select value={size} onChange={event => {setSize(Number(event.target.value)); setPage(1)}}>
            {[10, 20, 50].map(n => <option key={n}>{n}</option>)}
          </select></label>
        </footer>
      </div>}
  </section>
}
