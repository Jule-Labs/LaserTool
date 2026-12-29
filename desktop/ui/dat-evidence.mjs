// Session-only comparison. Never promote a matching name to verified calibration.
export function evidence(result, optics, xml) {
  const {laser,lens,kFactor}=result.configuration;
  const rows=[];
  const add=(field,value,origin)=>rows.push([field,String(value??'Unavailable'),value==null?'Unknown':origin]);
  add('Application',result.versions[2],'Controller');
  add('Laser driver',laser,'Controller');
  add('Lens',lens,'Controller');
  add('KFactor',kFactor,'Controller');
  add('Local table',optics?.table,'Imported');
  add('Table KFactor',optics?.factor,'Imported');
  add('DAT units/mm',optics?.scale,optics?.fieldUnits?'Experimental':'Assumed');
  add('Driver XML',xml?.name,'Local file');
  add('LsrPowerMap',xml?.map,'Local file');
  add('LsrTiming',xml?.timing,'Local file');
  add('Orientation',null);
  add('Physical scale',null);
  const warnings=[];
  const base=name=>name.split(/[\\/]/).at(-1).toLowerCase();
  if (optics?.factor && kFactor && optics.factor!==kFactor)
    warnings.push('Table KFactor differs from controller.');
  if (lens && optics?.table && base(lens).endsWith('.ctb') && base(lens)!==base(optics.table))
    warnings.push('Lens table filenames differ.');
  if (optics?.scale && kFactor && optics.scale!==kFactor)
    warnings.push('Export units/mm differ from controller KFactor. Check scale against a known job.');
  if (xml && laser && base(xml.name)!==base(laser)) warnings.push('Driver XML filename differs.');
  return {rows,warnings};
}
