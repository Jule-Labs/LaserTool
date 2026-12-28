// Passwords stay in the main process on subsequent visits. Match only a
// successful inventory for this exact address and OS, never a version range.
function accounts(store,vault,platform=process.platform){
  let current=null;
  const file='controller-accounts.json';
  async function entries(){
    try{return await store.read(file,65536)}
    catch(e){if(e.code==='ENOENT')return {};throw e}
  }
  function key(host){
    if(!current||current.host!==host)throw Error('Check firmware & jobs again for this address.');
    return JSON.stringify([host,current.os]);
  }
  function available(){
    return platform==='darwin'&&vault.isEncryptionAvailable();
  }
  return {
    reset(){current=null},
    async checked(host,os){
      current={host,os};
      return !!(await entries())[key(host)];
    },
    async save({host,user,password}){
      const id=key(host);
      if(!available())throw Error('Mac secure storage unavailable. Use manual login.');
      const data=await entries();
      data[id]=vault.encryptString(JSON.stringify({id,user,password})).toString('base64');
      await store.write(file,data,65536);
    },
    async forget(host){
      const id=key(host),data=await entries();
      delete data[id];await store.write(file,data,65536);
    },
    async resolve(options){
      if(!options.saved)return options;
      const id=key(options.host),entry=(await entries())[id];
      if(!entry||!available())throw Error('Saved account unavailable. Enter a manual login.');
      const info=JSON.parse(vault.decryptString(Buffer.from(entry,'base64')));
      if(info.id!==id)throw Error('Saved controller mismatch.');
      return {...options,user:info.user,password:info.password};
    }
  };
}
module.exports={accounts};
