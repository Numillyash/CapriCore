// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {compareNativePayload,summarizeParity} from '../tools/verify/ad1-payload-parity.mjs';
const a={ok:true,windowId:'private-id',desktopSurfaces:[{kind:'taskbar',x:0}],untrustedControls:[
{id:'private-1',untrustedName:'private-label',focused:true,bounds:{x:1,y:2}},
{id:'private-2',surface:'taskbar',untrustedName:'private-bar'}]};
const copy=()=>JSON.parse(JSON.stringify(a));
test('exact comparison ignores object key order, not ordered controls',()=>{
  const b={...copy(),ok:true};
  assert(compareNativePayload(a,b).exact);
  b.untrustedControls.reverse();
  const c=compareNativePayload(a,b);
  assert(!c.exact&&!c.totalOrderExact&&c.window.orderedExact&&c.taskbar.orderedExact);
});
test('runtime IDs, geometry, focus and values all matter; no raw output',()=>{
  const b=copy();Object.assign(b.untrustedControls[0],{id:'secret-new',focused:false,untrustedValue:'secret-value',bounds:{x:2,y:2},secretKey:'secret'});
  const c=compareNativePayload(a,b);
  assert(!c.exact&&!c.window.orderedIdExact);
  assert.deepEqual(c.window.differingFields,{id:1,untrustedValue:1,bounds:1,focused:1,other:1});
  assert(!/private|secret/.test(JSON.stringify(c)));
});
test('taskbar changes and header differences remain explicit',()=>{
  const b=copy();b.windowId='different';b.desktopSurfaces[0].x=4;b.untrustedControls[1].untrustedName='changed';
  const c=compareNativePayload(a,b);
  assert(!c.headerExact&&!c.surfacesExact&&!c.taskbar.orderedExact&&c.window.orderedExact);
});
test('summary counts differences and orders without treating partial parity as exact',()=>{
  const b=copy();b.untrustedControls.pop();
  const p=[{order:'legacy-first',comparison:compareNativePayload(a,a)},{order:'resident-first',comparison:compareNativePayload(a,b)}];
  assert.deepEqual(summarizeParity(p),{pairs:2,exact:1,headerExact:2,surfacesExact:2,windowExact:2,taskbarExact:1,legacyFirst:1,residentFirst:1});
  assert.throws(()=>compareNativePayload({},a));
});
