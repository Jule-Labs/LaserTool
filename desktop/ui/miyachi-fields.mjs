// WinLase LAN 5.1.11.14 scalar wire types, grouped by serializer. No device defaults.
export const fields = {
  "Object": {
    "Notes": "utf16le",
    "Rotation": "float64",
    "MarkImageType": "int32",
    "MarkFillFirst": "bool",
    "MarkFillPath": "int32",
    "MarkFillNumPasses": "int32",
    "MarkFillStyle": "int32",
    "MarkFillSpacing": "int32",
    "FillLineGrowth": "int32",
    "FillGapTolerance": "int32",
    "MarkFillSlope1": "int32",
    "MarkFillSlope2": "int32",
    "SpacingGrowth": "int32",
    "CurveParam1": "int32",
    "CurveParam2": "int32",
    "PixelSpacing": "float32",
    "DotSpacing": "int32",
    "PixelScreenSize": "int32",
    "OutlineElementType": "int32",
    "PixelPulseCount": "int32",
    "DotPulseCount": "int32",
    "GroupMembership": "int32",
    "EnableMOTF": "bool",
    "MOTFObjectReset": "bool",
    "MOTFCharReset": "bool",
    "MOTFResetJumpDelay": "int32",
    "MOTFCharResetJumpDelay": "int32",
    "LeadinXJump": "int32",
    "LeadinYJump": "int32",
    "LeadinZJump": "int32",
    "EnableBeginReset": "bool",
    "BeginResetX": "int32",
    "BeginResetY": "int32",
    "BeginResetZ": "int32",
    "EnableEndReset": "bool",
    "EndResetX": "int32",
    "EndResetY": "int32",
    "EndResetZ": "int32",
    "MOTFWaitForCount": "int32",
    "MOTFCharWaitForCount": "int32",
    "NumPasses": "int32",
    "MarkPassMode": "int32"
  },
  "MotorSettingsProfile": {
    "AssignedAxis": "utf16le",
    "MoveSequence": "int32",
    "AxisType": "int32",
    "MovingMethod": "int32",
    "MotionResetMethod": "int32",
    "MoveToX": "int32",
    "MoveToY": "int32",
    "InitialVelocity": "int32",
    "SlewVelocity": "int32",
    "AccelerationSteps": "int32",
    "DecelerationSteps": "int32",
    "MoveDelay": "int32",
    "ResetToX": "int32",
    "ResetToY": "int32",
    "CycleBatch": "int32",
    "CycleReset": "int32",
    "InvertDirection": "bool",
    "PartRadius": "float64"
  },
  "Profiles": {
    "MarkSpeed": "float64",
    "JumpSpeed": "float64",
    "JumpDelay": "int32",
    "MarkDelay": "int32",
    "PolyDelay": "int32",
    "LaserPower": "float32",
    "PowerRampStartVal": "float32",
    "PowerRampEndVal": "float32",
    "PowerRampStartRate": "float64",
    "PowerRampEndRate": "float64",
    "PowerRampEndTime": "int32",
    "LaserOff": "int32",
    "LaserOn": "int32",
    "TAxisPosition": "int32",
    "ThreeDAxisPosition": "int32",
    "T1Frequency": "float64",
    "T2PulseWidth": "float64",
    "EightBitWord": "int32",
    "VariJumpDelay": "int32",
    "VariJumpLength": "int32",
    "WobbleAmplitude": "int32",
    "WobbleFrequency": "float64",
    "PowerReset": "bool",
    "VariablePolydelay": "int32",
    "UseVariablePolydelay": "bool"
  },
  "Job": {
    "PortNum": "int32",
    "GUIMessage": "utf16le",
    "StartTriggerMode": "int32",
    "ConfigMode": "int32",
    "WaitTimeout": "uint32",
    "DebounceTime": "int32",
    "EnableWaitingOutput": "bool",
    "MOTFEnabled": "bool",
    "BackgroundColor": "utf16le",
    "CanvasColor": "utf16le",
    "RulerColor": "utf16le",
    "SaveJobEveryCycle": "bool",
    "OriginX": "int32",
    "OriginY": "int32",
    "MousePointerMode": "int32",
    "SplitViewPercent": "int32",
    "ZoomFactor": "float64"
  },
  "Lens": {
    "CorrTablePath": "utf16le",
    "CalibrateFlag": "bool",
    "FocalLength": "float64",
    "KFactor": "float64",
    "FocusShiftAFactor": "float64",
    "ZKFactor": "float64",
    "FocusShiftCFactor": "float64",
    "FocusShiftXScalePlus": "float64",
    "FocusShiftYScalePlus": "float64",
    "FocusShiftXScaleMinus": "float64",
    "FocusShiftYScaleMinus": "float64",
    "ZMax": "float64",
    "ZMin": "float64",
    "Aperture": "float64",
    "ZMode": "int32",
    "DeflectionType": "int32",
    "PolygonLensMaxAngle": "float64",
    "PolygonLensScanLength": "float64",
    "FacetCount": "int32",
    "PixelPitchMax": "float64",
    "PixelPitchMin": "float64",
    "ScanRateMax": "float64",
    "ScanRateMin": "float64",
    "LeftMargin": "float64",
    "TopMargin": "float64",
    "RightMargin": "float64",
    "BottomMargin": "float64",
    "XYMirrorSeparation": "float64",
    "YMirrorToTargetDistance": "float64",
    "ObjectiveToXMirrorDistance": "float64",
    "ObjectiveFocalLength": "float64",
    "TranslatorShiftMin": "float64",
    "TranslatorShiftMax": "float64",
    "XMirrorMinAngle": "float64",
    "XMirrorMaxAngle": "float64",
    "YMirrorMinAngle": "float64",
    "YMirrorMaxAngle": "float64",
    "Table1XOffset": "int32",
    "Table1YOffset": "int32",
    "Table2XOffset": "int32",
    "Table2YOffset": "int32",
    "Table3XOffset": "int32",
    "Table3YOffset": "int32",
    "Table4XOffset": "int32",
    "Table4YOffset": "int32",
    "Table1XGain": "float64",
    "Table1YGain": "float64",
    "Table2XGain": "float64",
    "Table2YGain": "float64",
    "Table3XGain": "float64",
    "Table3YGain": "float64",
    "Table4XGain": "float64",
    "Table4YGain": "float64",
    "Table1Rotation": "float64",
    "Table2Rotation": "float64",
    "Table3Rotation": "float64",
    "Table4Rotation": "float64"
  },
  "Laser": {
    "LaserType": "int32",
    "InitType": "int32",
    "InitLaser": "bool",
    "LaserTiming": "int32",
    "LaserPowerMap": "int32",
    "Analog2": "int32",
    "FpsWidth": "int32",
    "FpsPosition": "int32",
    "TickleWidth": "int32",
    "TickleWidth2": "int32",
    "TickleFrequency": "float32",
    "TickleFrequency2": "float32",
    "ExtPwrCtrl": "bool",
    "UseExtPwrCtrl": "bool",
    "VisiblePointer": "bool",
    "LaserPowerDelay": "int32",
    "LaserModDelay": "int32",
    "EnableDelay": "int32",
    "EnableTimeout": "int32",
    "LaserEnableHigh": "bool",
    "LaserOnHigh": "bool",
    "LaserOn2High": "bool",
    "EightBitHigh": "bool",
    "PowerLatchHigh": "bool",
    "LaserFPKHigh": "bool",
    "LaserMOD1High": "bool",
    "LaserMOD2High": "bool",
    "SyncPowerAndGate": "bool",
    "LaserOn2Cfg": "int32",
    "LaserOn1Raster": "int32",
    "LaserMod1Raster": "int32",
    "LaserMod2Raster": "int32",
    "TOUT1Raster": "int32",
    "TOUT2Raster": "int32",
    "LaserPowerMode": "bool",
    "MinWatts": "float32",
    "MaxWatts": "float32",
    "MinBits": "int32",
    "MaxBits": "int32",
    "InitBits": "int32",
    "MinVolts": "float32",
    "MaxVolts": "float32",
    "MinFrequency": "float32",
    "MaxFrequency": "float32",
    "MinPulseWidth": "float32",
    "MaxPulseWidth": "float32",
    "MinDutyCycle": "int32",
    "MaxDutyCycle": "int32",
    "FixedPower": "bool",
    "FixedFreq": "bool",
    "FixedPW": "bool",
    "FixedWatts": "bool",
    "WattsFlag": "bool",
    "EightBitName": "utf16le"
  }
};

export function fieldType(key, global) {
  const [section,name,slot,...rest]=key.split('.');
  if (rest.length || !Object.hasOwn(fields,section) || !Object.hasOwn(fields[section],name)
      || (section==='Profiles' ? !/^[0-7]$/.test(slot) : slot!==undefined)
      || global!==['Laser','Lens','Job'].includes(section)) throw Error('Unknown Miyachi field '+key);
  return fields[section][name];
}
export function settings(input, global) {
  if (input===undefined) return {};
  if (!input || typeof input!=='object' || Array.isArray(input) || Object.keys(input).length>300) throw Error('Invalid Miyachi settings');
  const result={};
  for (const [k,v] of Object.entries(input)) {
    const t=fieldType(k,global);
    let ok=Number.isFinite(v);
    if(t==='bool') ok=typeof v==='boolean';
    if(t==='utf16le') ok=typeof v==='string' && v.length<=2048;
    if(t==='int32') ok=Number.isInteger(v)&&v>=-2147483648&&v<=2147483647;
    if(t==='uint32') ok=Number.isInteger(v)&&v>=0&&v<=4294967295;
    if(t==='float32') ok=ok&&Number.isFinite(Math.fround(v));
    if(!ok) throw Error(k+' requires '+t);
    result[k]=v;
  }
  return {miyachi:result};
}

// Exchange complete slots, including absent values. Never merge partial recipes.
export function exchangePen(input,slot) {
  if(!Number.isInteger(slot)||slot<1||slot>7)throw Error('Choose a pen from 1 to 7.');
  const result=settings(input,false).miyachi??{};
  for(const name of Object.keys(fields.Profiles)){
    const a='Profiles.'+name+'.0',b='Profiles.'+name+'.'+slot;
    const x=result[a],y=result[b];
    if(y===undefined)delete result[a];else result[a]=y;
    if(x===undefined)delete result[b];else result[b]=x;
  }
  return result;
}
