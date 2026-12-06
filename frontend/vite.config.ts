import {defineConfig} from 'vite'
import tailwindcss from '@tailwindcss/vite'
export default defineConfig(({mode})=>({
  base:'./',
  define:{
    __INVENTRO_UNIFIED__:JSON.stringify(['distribution','device','desktop'].includes(mode)),
    __INVENTRO_DEVICE__:JSON.stringify(mode==='device'),
    __INVENTRO_DESKTOP__:JSON.stringify(mode==='desktop'),
  },
  plugins:[
    tailwindcss(),
    {
      name:'inventro-installation',
      transformIndexHtml(){
        if(mode==='desktop')return [{tag:'link',attrs:{rel:'icon',href:'./icons/icon-192.png'}}]
        if(!['distribution','device'].includes(mode))return []
        return [
          {tag:'meta',attrs:{name:'inventro-deployment',content:'unified'}},
          {tag:'meta',attrs:{name:'theme-color',content:'#151827'}},
          {tag:'meta',attrs:{name:'mobile-web-app-capable',content:'yes'}},
          {tag:'link',attrs:{rel:'icon',type:'image/png',href:'./icons/icon-192.png'}},
          {tag:'link',attrs:{rel:'apple-touch-icon',sizes:'180x180',href:'./icons/apple-touch-icon.png'}},
          {tag:'link',attrs:{rel:'manifest',href:'./manifest.webmanifest'}}
        ]
      }
    }
  ]
}))
