import {check,geometry} from './draw-geometry.mjs';

// A flat CSV with one physical line per part. Preserve leading zeroes and spaces.
function parseRow(line){
  const values=[];
  let i=0;
  while(i<=line.length){
    let value='';
    if(line[i]==='"'){
      i++;
      while(true){
        check(i<line.length,'Unclosed CSV quote. Use one line per part.');
        if(line[i++]!=='"')value+=line[i-1];
        else if(line[i]==='"'){value+='"';i++;}
        else break;
      }
      check(i===line.length||line[i]===',','Unexpected text after CSV quote.');
    }else{
      while(i<line.length&&line[i]!==','){
        check(line[i]!=='"','Quote the entire CSV field.');
        value+=line[i++];
      }
    }
    values.push(value);
    i++;
  }
  return values;
}

export function markingBatch(v,bed){
  const {kind,text,records,start,digits,count,columns,pitchX,pitchY,x,y,size,date}=v;
  check(['Text','QR','Data Matrix','Barcode'].includes(kind),'Unknown marking type.');
  check([count,columns,digits,start].every(Number.isSafeInteger)&&count>=1&&count<=100&&
    columns>=1&&columns<=100&&digits>=1&&digits<=12&&start>=0&&start<=999999999999-count+1,
    'Choose 1–100 parts and columns, 1–12 digits and a nonnegative start of up to 12 digits.');
  check([pitchX,pitchY,size].every(n=>Number.isFinite(n)&&n>0)&&x>=0&&y>=0&&
    x+Math.min(columns,count)*pitchX<=bed.width&&y+Math.ceil(count/columns)*pitchY<=bed.height,
    'Keep every fixture cell inside the machine field.');
  check(text.length<=256 && records.length<=32768,'Limit template to 256 and CSV to 32,768 characters.');
  if(text.includes('{date}'))check(/^\d{4}-\d\d-\d\d$/.test(date)&&
    Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date),'Enter a valid YYYY-MM-DD date.');
  const rows=records.trim()?records.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map(parseRow):[];
  const header=rows.shift()||[];
  if(header.length){
    check(header.every(k=>/^[a-zA-Z_]\w*$/.test(k)&&!['n','date'].includes(k))&&new Set(header).size===header.length,
      'Use unique CSV headers such as part,lot. The tokens n and date are reserved.');
    check(rows.length===count&&rows.every(r=>r.length===header.length),'CSV must have one matching data row per part.');
  }
  const paths=[],parts=[],seen=new Set();
  let points=0;
  for(let i=0;i<count;i++){
    const serial=String(start+i).padStart(digits,'0');
    const content=text.replace(/\{([^{}]*)\}/g,(_,key)=>{
      if(key==='n')return serial;
      if(key==='date')return date;
      const col=header.indexOf(key);
      check(col>=0&&rows[i]?.[col]?.trim(),'Missing value for {'+key+'} on part '+(i+1));
      return rows[i][col];
    });
    check(content.trim()&&content.length<=256&&!/[{}\r\n]/.test(content),'Check label syntax and length on part '+(i+1));
    check(!seen.has(content),'Duplicate marking on part '+(i+1)+'. Add {n} or a unique CSV column.');
    seen.add(content);
    const cx=x+(i%columns+.5)*pitchX,cy=y+(Math.floor(i/columns)+.5)*pitchY;
    const shape={kind,text:content,x:0,y:0,font:'inter',tracking:0,spacing:1.2,align:'Left',
      height:kind==='Barcode'?size/3:size,width:size,margin:kind==='Barcode'?10:4};
    const contours=geometry(shape);
    let l=Infinity,b=Infinity,r=-Infinity,t=-Infinity;
    for(const line of contours)for(const p of line.points){
      l=Math.min(l,p.x);r=Math.max(r,p.x);b=Math.min(b,p.y);t=Math.max(t,p.y);
    }
    if(kind!=='Text'){l=b=0;r=size;t=shape.height;}
    check(r-l<pitchX&&t-b<pitchY,'Part '+(i+1)+' exceeds its cell. Increase pitch or reduce size.');
    for(const line of contours){
      points+=line.points.length;
      check(points<=200000&&paths.length<10000,'Batch too detailed. Reduce the part count.');
      line.points=line.points.map(p=>({x:p.x+cx-(l+r)/2,y:p.y+cy-(b+t)/2}));
      paths.push(line);
    }
    parts.push({serial,content,centerMM:[cx,cy]});
  }
  return {paths,manifest:{format:'LaserTool fixture 1',kind,coordinates:'Artwork mm before placement and DAT centering',parts}};
}
