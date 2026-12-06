// All database reads and writes go through the same Flask and SQLite code as the live store.
importScripts('./pyodide.js')
const databaseFile='/inventro/store.db'
let enginePromise

async function openEngine(){
  const runtime=await loadPyodide({indexURL:new URL('./',self.location.href).href})
  await runtime.loadPackage(['sqlite3','hashlib','ssl'])
  const resources=await fetch('./application.zip')
  if(!resources.ok)throw Error('The offline application is missing.')
  runtime.unpackArchive(await resources.arrayBuffer(),'zip',{extractDir:'/inventro'})
  const initial=runtime.FS.readFile('/inventro/demo.db')
  runtime.FS.writeFile(databaseFile,initial)
  runtime.runPython("import sys\nsys.path.insert(0, '/inventro')\nfrom bridge import handle_request")
  const handle=runtime.globals.get('handle_request')
  const storage=await new Promise((resolve,reject)=>{
    const open=indexedDB.open('inventro-university-demo',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('snapshots')
    open.onsuccess=()=>resolve(open.result)
    open.onerror=()=>reject(open.error)
  })
  return {runtime,initial,handle,storage}
}

function readSnapshot(storage){
  return new Promise((resolve,reject)=>{
    const read=storage.transaction('snapshots').objectStore('snapshots').get('current')
    read.onsuccess=()=>resolve(read.result)
    read.onerror=()=>reject(read.error)
  })
}

// Compare the revision and write in ONE transaction. Two open tabs cannot lose a sale.
function saveSnapshot(storage,revision,bytes){
  return new Promise((resolve,reject)=>{
    const txn=storage.transaction('snapshots','readwrite')
    const store=txn.objectStore('snapshots')
    const read=store.get('current')
    let saved=false
    read.onsuccess=()=>{
      if((read.result?.revision||0)!==revision)return
      store.put({revision:revision+1,bytes},'current')
      saved=true
    }
    txn.oncomplete=()=>resolve(saved)
    txn.onabort=()=>reject(txn.error||Error('The device could not save the demo. Check device storage.'))
  })
}

async function run(request){
  enginePromise??=openEngine().catch(error=>{enginePromise=undefined;throw error})
  const {runtime,initial,handle,storage}=await enginePromise
  for(let attempt=0;attempt<5;attempt++){
    const record=await readSnapshot(storage)
    const before=record?.bytes||initial
    runtime.FS.writeFile(databaseFile,before)
    const result=JSON.parse(handle(JSON.stringify(request)))
    const bytes=runtime.FS.readFile(databaseFile)
    // SQLite's file change counter (bytes 24..27) advances at each commit, including
    // lazy writes such as creating an empty cart during its first GET.
    const changed=!record||bytes.length!==before.length||[24,25,26,27].some(i=>bytes[i]!==before[i])
    if(!changed||await saveSnapshot(storage,record?.revision||0,bytes))return result
  }
  throw Error('The demo is busy in another window. Try again.')
}

let queue=Promise.resolve()
self.onmessage=({data})=>{
  queue=queue.then(()=>run(data))
    .then(reply=>self.postMessage({id:data.id,...reply}))
    .catch(error=>self.postMessage({id:data.id,error:error.message||'Device storage is unavailable.'}))
}
