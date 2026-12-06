declare const __INVENTRO_UNIFIED__:boolean
declare const __INVENTRO_DEVICE__:boolean
declare const __INVENTRO_DESKTOP__:boolean
export const unified=__INVENTRO_UNIFIED__
export const deviceDemo=__INVENTRO_DEVICE__
export const desktop=__INVENTRO_DESKTOP__
export const demoAccounts=desktop||deviceDemo
export const teamSessionKey=deviceDemo?'inventro-demo-team':'inventro-session'
export const customerSessionKey=deviceDemo?'inventro-demo-customer':'inventro-customer'

export function connectionMessage(t:(tr:string,en:string)=>string){
  if(demoAccounts)return t('Cihazdaki mağaza açılamadı. Uygulamayı yeniden açın.','The device store could not be opened. Reopen the app.')
  return unified?t('Inventro’ya bağlanılamadı. Bağlantınızı kontrol edip tekrar deneyin.','Unable to reach Inventro. Check your connection and try again.'):
    t('Yerel API bağlantısını kontrol edin.','Check that the local API is running.')
}
