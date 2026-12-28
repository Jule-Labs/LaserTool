// Fixed-scope Windows CE active FTP. No host-control API or motion commands.
import net from 'node:net';
import {randomBytes,createHash} from 'node:crypto';
import {once} from 'node:events';

export const folders={flash:'/Disk/LEC/Jobs',usb:'/USBFlash/LEC/Jobs'};
export const maxJob=10*1024*1024;
const hash=b=>createHash('sha256').update(b).digest('hex');
function ensure(ok,message){if(!ok)throw Error(message)}
export function jobName(name){
  ensure(typeof name==='string' && /^[a-z0-9_][a-z0-9_. ()-]{0,110}\.dat$/i.test(name)
    && !name.includes('..') && !/^(con|prn|aux|nul|com\d|lpt\d)\./i.test(name),'Use a plain DAT filename starting with a letter, digit or underscore.');
  return name;
}
export function endpoint({host,folder,user,password}){
  ensure(typeof host==='string' && net.isIPv4(host) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|127\.0\.0\.1$)/.test(host),'Enter the controller’s private IPv4 address.');
  ensure(Object.hasOwn(folders,folder),'Unknown job storage');
  ensure(typeof user==='string' && /^[ -~]{1,100}$/.test(user) && typeof password==='string' && /^[ -~]{0,200}$/.test(password),'Enter FTP credentials using printable ASCII.');
  return folders[folder];
}
export function parseList(list){
  const files=[];
  for(const row of list.split(/\r?\n/)){
    if(!row.trim())continue;
    const match=row.match(/^\s*\d+[./-]\d+[./-]\d+\s+\d+:\d+(?::\d+)?\s*(?:am|pm)?\s+(<DIR>|\d+)\s+(.+)$/i)
      ||row.match(/^[-d][^ ]*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\d+\s+\S+\s+(.+)$/);
    ensure(match,'Unrecognized FTP listing. File copy stopped.');
    if(!/^d/.test(row)&&/^\d+$/.test(match[1])&&/\.dat$/i.test(match[2])){
      const name=match[2];let supported=true;
      try{jobName(name)}catch{supported=false}
      files.push({name,size:Number(match[1]),supported});
    }
    ensure(files.length<=4096,'Too many jobs in directory');
  }
  return files;
}
async function* replies(socket){
  let pending='',multi='',size=0;
  for await(const bytes of socket){
    pending+=bytes.toString('latin1');size+=bytes.length;
    ensure(size<=65536,'FTP response too long');
    while(pending.includes('\n')){
      const i=pending.indexOf('\n'),line=pending.slice(0,i).trimEnd();pending=pending.slice(i+1);
      if(multi&&!line.startsWith(multi+' '))continue;
      if(/^\d{3}-/.test(line)){multi=line.slice(0,3);continue}
      ensure(/^\d{3}( |$)/.test(line),'Invalid FTP response');
      multi='';size=0;yield Number(line.slice(0,3));
    }
  }
  throw Error('FTP connection closed');
}
async function session(options,operation,port){
  const folder=endpoint(options),{host,user,password}=options;
  ensure(port===21||host==='127.0.0.1','Only the emulator can use a test port');
  const control=net.createConnection({host,port,family:4});
  const commands=replies(control);
  const timeout=setTimeout(()=>control.destroy(Error('FTP operation timed out')),60000);
  control.on('error',()=>{});
  control.setTimeout(15000,()=>control.destroy(Error('FTP timed out. Check the address and active FTP firewall settings.')));
  async function send(command,...expected){
    if(command)control.write(command+'\r\n','latin1');
    const {value}=await commands.next();
    ensure(expected.includes(value),value===530?'FTP login refused. Check the controller account.':
      'FTP '+(command.split(' ')[0]||'response')+' failed ('+value+').');
    return value;
  }
  async function exchange(command,body){
    const ip=control.localAddress;
    ensure(ip,'FTP connection closed');
    let channel,server,watch;
    const payload=new Promise((resolve,reject)=>{
      server=net.createServer(socket=>{
        if(channel||socket.remoteAddress!==host){socket.destroy();return}
        channel=socket;server.close();
        const chunks=[];let size=0;
        socket.on('error',reject);
        socket.on('data',chunk=>{
          size+=chunk.length;
          if(size>(command==='LIST'?512*1024:maxJob)){socket.destroy(Error('FTP data too large'));return}
          chunks.push(chunk);
        });
        socket.on('end',()=>resolve(Buffer.concat(chunks)));
        if(body)socket.end(body);
      });
      server.on('error',reject);
      watch=setTimeout(()=>reject(Error('No active FTP data connection. Check the Mac firewall and LAN.')),14000);
    });
    payload.catch(()=>{});
    try{
      server.listen(0,ip);
      await once(server,'listening');
      const p=server.address().port;
      await send('PORT '+ip.replaceAll('.',',')+','+(p>>8)+','+(p&255),200);
      await send(command,125,150);
      const [data]=await Promise.all([payload,send('',226,250)]);
      return data;
    }finally{
      clearTimeout(watch);if(server.listening)server.close();channel?.destroy();
    }
  }
  try{
    await send('',220);
    if(await send('USER '+user,230,331)===331)await send('PASS '+password,230);
    await send('TYPE I',200);
    await send('CWD '+folder,250);
    const list=async()=>{
      await send('TYPE A',200);
      const rows=await exchange('LIST');
      await send('TYPE I',200);
      return parseList(rows.toString('latin1'));
    };
    const result=await operation({list,exchange,send});
    control.end('QUIT\r\n');
    return result;
  }finally{clearTimeout(timeout);control.destroy()}
}
export async function transfer(options,action,name,bytes,port=21){
  if(action!=='list')jobName(name);
  if(action==='upload')ensure(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=maxJob,'Invalid DAT size');
  return session(options,async({list,exchange,send})=>{
    const files=await list();
    if(action==='list')return files;
    const exists=items=>items.some(f=>f.name.toLowerCase()===name.toLowerCase());
    if(action==='download'){
      const entry=files.find(f=>f.name===name);
      ensure(entry&&entry.size>0&&entry.size<=maxJob,'Missing, empty or oversized job');
      const data=await exchange('RETR '+name);
      ensure(data.length===entry.size,'Download size differs from the directory listing');
      const second=await exchange('RETR '+name);
      ensure(second.equals(data),'The two reads differ. No file was saved.');
      return {data,hash:hash(data)};
    }
    ensure(action==='upload','Unsupported transfer');
    ensure(!exists(files),'Job already exists. Choose a new filename.');
    const staging='LT'+randomBytes(8).toString('hex')+'.tmp';
    try{
      await exchange('STOR '+staging,bytes);
      ensure(bytes.equals(await exchange('RETR '+staging)),'Read-back verification failed');
      ensure(!exists(await list()),'Job name was taken during transfer');
      await send('RNFR '+staging,350);
      await send('RNTO '+name,250);
      return {name,size:bytes.length,hash:hash(bytes)};
    }catch(error){throw Error(error.message+' Check the directory for '+staging+' before retrying.')}
  },port);
}

export {inventory} from './lec-inspect.mjs';
