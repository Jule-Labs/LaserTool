export const formats={
 dat:{label:'Miyachi LEC-1',ext:'dat'},
 grbl:{label:'GRBL',ext:'nc'},
 json:{label:'Workshop plan',ext:'json'}
};
export function defaultField(kind){
 return kind==='dat'?{width:98.9,height:98.9}:{width:400,height:415};
}
export function defaults(){
  return {active:'lec',profiles:[
    {id:'lec',name:'Miyachi ML-7320D',kind:'dat',planned:false,stem:'Miyachi',extension:'dat',field:defaultField('dat')},
    {id:'grbl',name:'GRBL',kind:'grbl',planned:true,stem:'LaserTool',extension:'nc',field:defaultField('grbl')},
    {id:'json',name:'Workshop plan',kind:'json',planned:true,stem:'Plan',extension:'json',field:defaultField('json')}
  ]};
}
export function normalize(input){
  if(!Array.isArray(input?.profiles)||input.profiles.length<1||input.profiles.length>32)throw Error('Use 1–32 post processors.');
  const ids=new Set(),names=new Set();
  const profiles=input.profiles.map(({id,name,kind,planned,stem,extension,field=defaultField(kind)})=>{
    if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(id)||ids.has(id))throw Error('Invalid profile identifier');
    if(typeof name!=='string'||!name.trim()||name.length>48||names.has(name.trim().toLowerCase()))throw Error('Give each profile a unique name.');
    if(typeof stem!=='string'||!/^[A-Za-z0-9_][A-Za-z0-9 _-]{0,47}$/.test(stem))throw Error('Use a filename with letters, digits, spaces, underscores or hyphens.');
    if(!Object.hasOwn(formats,kind)||typeof planned!=='boolean'||!(kind==='grbl'?['nc','gcode','tap']:[formats[kind].ext]).includes(extension))throw Error('Invalid output format');
    if(!Number.isFinite(field?.width)||!Number.isFinite(field?.height)||field.width<1||field.height<1||field.width>400||field.height>415)
      throw Error('Enter a field of 1–400 mm wide and 1–415 mm high.');
    ids.add(id);names.add(name.trim().toLowerCase());
    return {id,name:name.trim(),kind,planned:kind!=='dat'||planned,stem,extension,field:{width:field.width,height:field.height}};
  });
  if(!ids.has(input.active))throw Error('Select a post processor');
  return {active:input.active,profiles};
}
