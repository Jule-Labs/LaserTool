export function comparison(before,after){
 if(before.inventoryStatus!=='available'||after.inventoryStatus!=='available')
   return 'Serial inventory unavailable. Refresh both samples.';
 const added=after.ports.filter(p=>!before.ports.some(q=>q.path===p.path));
 const a=before.appleUSB,b=after.appleUSB;
 const devices=a?.locations&&b?.locations?b.locations.filter(k=>!a.locations.includes(k)):null;
 const held=added.filter(p=>b?.held?.includes(p.path));
 const counts=devices?'New USB locations '+devices.length+' · ':'USB registry unavailable · ';
 if(added.length){
   const state=held.length?'Open handles observed on '+held.map(p=>p.path).join(', ')+'.':
     b?.held?'No open handles observed.':'Open-handle status unknown.';
   return counts+'New serial entries '+added.map(p=>p.path).join(', ')+'. '+state+' Device identity and GRBL response are unverified.';
 }
 if(!devices)return counts+'No new serial entries. USB enumeration cannot be determined.';
 if(!devices.length)return 'No new USB location or serial entry detected. Compare a disconnected baseline with one connection at a time.';
 return counts+'No new serial entry. A hub can also account for a new location. Check the adapter and driver.';
}
