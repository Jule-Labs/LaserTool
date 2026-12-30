// Read-only property shapes. Never execute strings or use them as paths.
// These supplemental types are deliberately separate from the export schema.
function types(schema) {
  const result = Object.create(null);
  for (const [type, keys] of Object.entries(schema)) {
    for (const key of keys.split(' ')) result[key] = type;
  }
  return result;
}
const shift = types({
  utf16le:'ShiftName StringValue', bool:'Enabled', int32:'StartHour StartMin StopHour StopMin'
});
const layer = types({
  bool:'Visible Markable Locked',
  utf16le:'LayerName LockedCol OutlColUnsel OutlColUnselDis OutlColSelDis OutlColSel OutlSegColUnsel OutlSegColSel OutlJumpColSelDis OutlJumpColSel JumpSegColUnsel JumpSegColSel FillColUnsel FillColSel FillJumpColSel TransfCol'
});
const string = types({
  utf16le:'StringValue SerializeResetLimit SerializeResetTo MergeFileName CustomFormatSpecifier LinkedObjName',
  int32:'NextStringSource StringJustify SerializeBatch SerializeIncrement SerializeReset SerializeResetPort AutoDateFormat MemBufferIndex TextMergeSource MergeStartLine MergeGroupCount',
  bool:'UpdateWhenSkipped'
});
const extra = {
  LECBarcode: {...string,...types({int32:'CodeType WidthReduction NarrowToWide QuietZone Preferences',bool:'AddCheckCharacter MarkRectangles'})},
  LECFont: {...string,...types({
    int32:'FontHeight StringRadius CurveOptimization CharKerning LineLeading WidthConstraint HeightConstraint ArcConstraint TextOrientation RadialJustify ParagraphStyle WidthGrowth FontStyles',
    utf16le:'FontName', bool:'TrueType ReverseString', float64:'RadialStartAngle'
  })},
  LECDrill:types({int32:'NumColumns NumRows NumPoints'}),
  LECRect:types({int32:'RadiusPercent SegmentCount'}),
  LECSpiral:types({float64:'NumRotations',int32:'SegmentsPerRev'}),
  LECBitmap:types({float32:'VerticalPitch HorizontalPitch',float64:'BitmapPartRadius',
    int32:'RasterScanMode PixelMode PixelDepth CornerColor Threshold IndexerSpeed IndexerDelay IndexerHome',bool:'InvertPixels ResetIndexer'}),
  LECGraphic:types({utf16le:'SourceFileName MergeFileName',int32:'NextImageSource ImageJustify WidthConstraint HeightConstraint'}),
  LECAlignment:types({utf16le:'FileName',int32:'MemBufferIndex AlignMode XOffset YOffset ZOffset XAngleCenter YAngleCenter',float64:'AngleRotation'}),
  LECWaitPort:types({int32:'PortNum StartTriggerMode DebounceTime',utf16le:'GUIMessage',uint32:'WaitTimeout',bool:'EnableWaitingOutput'}),
  LECSetPort:types({int32:'LECPortAction PortNum PulseDuration DataWord'}),
  LECLaserControl:types({float64:'Power Frequency',int32:'PulseWidth Duration EightBitWord',bool:'TurnOn'}),
  LECLoopControl:types({int32:'NumLoopCycles GoToIndex'}),
  LECTimeDelay:types({int32:'TimeDelay'}),
  LECSerialComm:types({utf16le:'TransmitString ResponseString ScriptFileName',bool:'UseScriptFile WaitForResponse AppendLineFeed AppendCarriageReturn',int32:'WaitTimeout'}),
  LECWinCEShell:types({utf16le:'DefaultPath ExecutablePath CommandSwitch',bool:'ReturnBlocking',int32:'ReturnDelay'})
};
export function inspectionType(record,group,key){
  const name=record.split('.').at(-1);
  if(group==='Layer')return layer[key];
  if(['TimeShifts','SerializeResetTime'].includes(group))return shift[key];
  if(!group && Object.hasOwn(extra,name) && Object.hasOwn(extra[name],key))return extra[name][key];
}
