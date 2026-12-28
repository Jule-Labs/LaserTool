import { nestOnStock } from './nesting.mjs';
self.onmessage=({data})=>{
  try{
    const {doc,groups,stock,options,allowances}=data;
    const iterator=nestOnStock(doc,groups,stock,{...options,padding:g=>allowances[g.id]});
    let result;
    do{result=iterator.next();if(!result.done)self.postMessage({progress:result.value});}while(!result.done);
    self.postMessage({result:result.value});
  }catch(error){self.postMessage({error:error.message||String(error)});}
};
