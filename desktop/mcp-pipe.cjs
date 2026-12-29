// One authenticated request per local socket. Nothing listens on TCP.
// Session discovery is local to the current account and removed on revocation.
const net=require('node:net')
const {randomUUID}=require('node:crypto')
const fs=require('node:fs')
const path=require('node:path')
const home=process.env.LASERTOOL_USER_DATA||require('node:os').homedir()
const location=path.join(home,'.lasertool-mcp.json')
const address=id=>process.platform==='win32'?'\\\\.\\pipe\\lasertool-'+id:'/tmp/lasertool-'+id+'.sock'
function receive(socket,max,done){
 let data=''
 socket.setEncoding('utf8')
 socket.setTimeout(30000,()=>socket.destroy())
 function read(chunk){
  data+=chunk
  if(data.length>max)return socket.destroy()
  const end=data.indexOf('\n')
  if(end===-1)return
  socket.off('data',read)
  try{done(JSON.parse(data.slice(0,end)))}catch{socket.destroy()}
 }
 socket.on('data',read)
}
function client(){
 let session
 try{session=JSON.parse(fs.readFileSync(location,'utf8'))}catch{throw Error('Enable MCP in LaserTool → Setup first.')}
 const {mode,id,token}=session
 if(!['read','edit'].includes(mode)||!/^[a-f0-9-]{36}$/.test(id)||typeof token!=='string')throw Error('Invalid MCP session.')
 function call(name,args){
  return new Promise((resolve,reject)=>{
   const socket=net.createConnection(address(id))
   socket.on('error',()=>socket.destroy())
   socket.on('close',()=>reject(Error('Desktop session ended. Check LaserTool and reconnect.')))
   socket.on('connect',()=>socket.write(JSON.stringify({token,name,args})+'\n'))
   receive(socket,2100000,response=>{
    socket.destroy()
    if(response.error)reject(Error(response.error))
    else resolve(response.value)
   })
  })
 }
 return {mode,call}
}
function install(ipc,win,page){
 let live=null,pending=null
 function stop(){
  const old=live
  live=null
  if(!old)return
  if(pending){clearTimeout(pending.timer);pending=null}
  old.server.close()
  for(const s of old.sockets)s.destroy()
  try{
   if(JSON.parse(fs.readFileSync(location,'utf8')).id===old.id)fs.unlinkSync(location)
  }catch{}
 }
 const trusted=e=>e.senderFrame===win.webContents.mainFrame&&e.senderFrame.url===page
 ipc.on('mcp-result',(e,{key,value,error})=>{
  if(!trusted(e)||!pending||pending.key!==key)return
  const {socket,timer}=pending
  clearTimeout(timer);pending=null
  const data=JSON.stringify({value,error})
  socket.end((data.length>2000000?'{"error":"Result too large."}':data)+'\n')
 })
 ipc.handle('mcp-access',async(e,mode)=>{
  if(!trusted(e)||!['off','read','edit'].includes(mode))throw Error('Invalid MCP mode.')
  stop()
  if(mode==='off')return
  const id=randomUUID(),token=randomUUID(),sockets=new Set()
  const server=net.createServer(socket=>{
   if(live?.id!==id||sockets.size>=8)return socket.destroy()
   sockets.add(socket)
   socket.on('error',()=>socket.destroy())
   socket.on('close',()=>sockets.delete(socket))
   receive(socket,1050000,msg=>{
    if(msg?.token!==token||live?.id!==id)return socket.destroy()
    if(pending)return socket.end('{"error":"Workshop busy."}\n')
    const key=randomUUID()
    const timer=setTimeout(()=>{
     if(pending?.key===key){
      pending=null
      socket.end('{"error":"Timed out. Inspect current state before retrying."}\n')
     }
    },26000)
    pending={key,socket,timer}
    win.webContents.send('mcp-tool',{key,name:msg.name,args:msg.args,mode})
   })
  })
  live={id,server,sockets}
  const temp=location+'.'+id
  try{
   await new Promise((resolve,reject)=>{
    server.once('error',reject)
    server.listen(address(id),resolve)
   })
   if(live?.id!==id)throw Error('Access revoked.')
   fs.writeFileSync(temp,JSON.stringify({id,mode,token}),{flag:'wx',mode:0o600})
   fs.renameSync(temp,location)
  }catch(e){
   if(live?.id===id)stop()
   try{fs.unlinkSync(temp)}catch{}
   throw e
  }
 })
 win.on('closed',stop)
 win.webContents.on('render-process-gone',stop)
 win.webContents.on('did-start-navigation',(_e,_url,inPlace,main)=>{if(main&&!inPlace)stop()})
}
module.exports={install,client}
