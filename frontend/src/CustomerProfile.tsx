import {useEffect, useRef, useState, type FormEvent} from 'react'
import {ArrowLeft} from 'lucide-react'
import {ApiError, type StoreUser, type createStoreApi} from './api'
import {customerLoginLink, type ShoppingProps} from './CustomerShop'

type Props = ShoppingProps & {
  api: ReturnType<typeof createStoreApi>
  t: (tr: string, en: string) => string
}

export function CustomerProfile({api, customer, updateCustomer, t}: Props) {
  const [profile, setProfile] = useState<StoreUser | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const activeToken = useRef<string | null>(null)
  const token = customer?.token

  function handleError(cause: unknown) {
    if (cause instanceof ApiError && cause.status === 401) {
      updateCustomer(null)
      location.hash = customerLoginLink('shop/profile')
      return
    }
    setError(cause instanceof Error ? cause.message : String(cause))
  }

  useEffect(() => {
    if (!token) return
    let current = true
    activeToken.current = token
    setProfile(null)
    setError('')
    api.profile(token)
      .then(({user}) => { if (current) setProfile(user) })
      .catch(cause => { if (current) handleError(cause) })
    return () => {
      current = false
      activeToken.current = null
    }
  }, [api, token, revision])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!customer || !profile || saving) return
    const form = new FormData(event.currentTarget)
    const fields = {
      full_name: String(form.get('full_name')).trim(),
      phone: String(form.get('phone')).trim(),
      address: String(form.get('address')).trim(),
    }
    if (!fields.full_name || (profile.phone && !fields.phone) || (profile.address && !fields.address)) {
      setError(t('Lütfen alanları boşlukla doldurmayın.', 'Enter a value for each required field.'))
      return
    }
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const {user} = await api.updateProfile(customer.token, fields)
      if (activeToken.current !== customer.token) return
      setProfile(user)
      updateCustomer({...customer, user})
      setSaved(true)
    } catch (cause) {
      if (activeToken.current === customer.token) handleError(cause)
    } finally {
      if (activeToken.current === customer.token) setSaving(false)
    }
  }

  return <main className="storemain catalog checkout">
    <a className="storeback" href="#shop"><ArrowLeft size={16}/>{t('Mağazaya dön', 'Back to store')}</a>
    <h1>{t('Profilim', 'My profile')}</h1>
    {error && <p role="alert">{error} {!profile && <button onClick={() => setRevision(n => n + 1)}>{t('Tekrar dene', 'Retry')}</button>}</p>}
    {!profile && !error && <p role="status">{t('Yükleniyor…', 'Loading…')}</p>}
    {profile && <div className="checkout-grid">
      <section className="panel">
        <h2>{t('İletişim bilgileri', 'Contact details')}</h2>
        <form onSubmit={save} onChange={() => {setSaved(false); setError('')}}>
          <fieldset disabled={saving}>
            <label>{t('Ad soyad', 'Full name')}<input name="full_name" required maxLength={100} autoComplete="name" defaultValue={profile.full_name}/></label>
            <label>{t('Telefon', 'Phone')}<input name="phone" type="tel" required={Boolean(profile.phone)} maxLength={30} autoComplete="tel" defaultValue={profile.phone ?? ''}/></label>
            <label>{t('Teslimat adresi', 'Delivery address')}<textarea name="address" required={Boolean(profile.address)} rows={3} maxLength={300} autoComplete="street-address" defaultValue={profile.address ?? ''}/></label>
            <button type="submit" className="primary">{saving ? t('Kaydediliyor…', 'Saving…') : t('Değişiklikleri kaydet', 'Save changes')}</button>
            {saved && <p role="status" className="saved">{t('Profil kaydedildi.', 'Profile saved.')}</p>}
          </fieldset>
        </form>
      </section>
      <section className="panel">
        <h2>{t('Hesap', 'Account')}</h2>
        <div className="checkout-line"><span>{t('E-posta', 'Email')}</span><strong>{profile.email}</strong></div>
        <a className="browse-link" href="#shop/orders">{t('Siparişlerim', 'My orders')}</a>
      </section>
    </div>}
  </main>
}
