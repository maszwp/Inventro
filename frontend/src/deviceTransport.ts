type Reply = {id:number; status:number; type:string; body:string; error?:string}
type Pending = {resolve:(reply:Reply)=>void; reject:(reason:Error)=>void}
let worker:Worker|undefined
let sequence=0
const pending=new Map<number,Pending>()

function getWorker(){
  if(worker)return worker
  const instance=new Worker(new URL('./offline/worker.js',document.baseURI))
  instance.onmessage=(event:MessageEvent<Reply>)=>{
    const reply=event.data
    const call=pending.get(reply.id)
    if(!call)return
    pending.delete(reply.id)
    if(reply.error)call.reject(new Error(reply.error))
    else call.resolve(reply)
  }
  instance.onerror=()=>{
    for(const call of pending.values())call.reject(new Error('The offline store could not start. Open the installed app again.'))
    pending.clear()
    instance.terminate()
    worker=undefined
  }
  worker=instance
  return instance
}

export const deviceTransport:typeof fetch=async(input,init)=>{
  const request=new Request(input instanceof Request?input:new URL(String(input),location.origin),init)
  const url=new URL(request.url)
  if(url.origin!==location.origin||!url.pathname.startsWith('/api/'))throw Error('Unknown device store route.')
  const body=request.method==='GET'?'':await request.text()
  if(request.signal.aborted)throw new DOMException('Request cancelled','AbortError')
  const instance=getWorker()
  const id=++sequence
  const cancel=()=>{
    const call=pending.get(id)
    pending.delete(id)
    call?.reject(new DOMException('Request cancelled','AbortError'))
  }
  try{
    const reply=await new Promise<Reply>((resolve,reject)=>{
      pending.set(id,{resolve,reject})
      request.signal.addEventListener('abort',cancel,{once:true})
      instance.postMessage({id,path:url.pathname+url.search,method:request.method,
        token:request.headers.get('Authorization')||'',body})
    })
    return new Response(reply.body,{status:reply.status,headers:{'Content-Type':reply.type}})
  }finally{
    pending.delete(id)
    request.signal.removeEventListener('abort',cancel)
  }
}
