// SPDX-License-Identifier: GPL-3.0-only
// Strict payload equivalence, with fixed category names only in output.
// Array order and all values (including IDs, focus and hover) are significant.
function equal(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a),other=Object.keys(b);
  return keys.length===other.length&&keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
}
function split(v){
  if(!v||v.ok!==true||!Array.isArray(v.untrustedControls)||!Array.isArray(v.desktopSurfaces))throw Error('parity-envelope');
  const {untrustedControls,desktopSurfaces,...header}=v;
  const window=untrustedControls.filter(c=>c.surface!=='taskbar');
  const taskbar=untrustedControls.filter(c=>c.surface==='taskbar');
  return {header,window,taskbar,desktopSurfaces,untrustedControls};
}
const known=['id','untrustedName','untrustedValue','type','automationId','x','y','bounds','editable','focused','hovered','selected','browserAddress','browserDocumentAddress','browserSearch','pageContent','imageCandidate','clickKind','captionControlId','captionControlType','captionBounds','surface','surfaceWindowId','surfaceProcessId','surfaceStartedAtTicks','notificationArea'];
function controlDiff(a,b){
  const count=Object.fromEntries([...known,'other'].map(k=>[k,0]));
  for(let i=0;i<Math.min(a.length,b.length);i++){
    for(const k of new Set([...Object.keys(a[i]),...Object.keys(b[i])])){
      if(!Object.hasOwn(a[i],k)||!Object.hasOwn(b[i],k)||!equal(a[i][k],b[i][k]))
        count[known.includes(k)?k:'other']++;
    }
  }
  return {legacyCount:a.length,residentCount:b.length,orderedExact:equal(a,b),
    orderedIdExact:equal(a.map(c=>c.id),b.map(c=>c.id)),
    differingFields:Object.fromEntries(Object.entries(count).filter(([,n])=>n>0))};
}
export function compareNativePayload(legacy,resident){
  const a=split(legacy),b=split(resident);
  const window=controlDiff(a.window,b.window),taskbar=controlDiff(a.taskbar,b.taskbar);
  const headerExact=equal(a.header,b.header),surfacesExact=equal(a.desktopSurfaces,b.desktopSurfaces);
  return {exact:equal(legacy,resident),headerExact,surfacesExact,window,taskbar,
    totalOrderExact:equal(a.untrustedControls,b.untrustedControls)};
}
export function summarizeParity(pairs){
  return {pairs:pairs.length,exact:pairs.filter(p=>p.comparison.exact).length,
    headerExact:pairs.filter(p=>p.comparison.headerExact).length,
    surfacesExact:pairs.filter(p=>p.comparison.surfacesExact).length,
    windowExact:pairs.filter(p=>p.comparison.window.orderedExact).length,
    taskbarExact:pairs.filter(p=>p.comparison.taskbar.orderedExact).length,
    legacyFirst:pairs.filter(p=>p.order==='legacy-first').length,
    residentFirst:pairs.filter(p=>p.order==='resident-first').length};
}
