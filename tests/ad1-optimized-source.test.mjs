// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {residentPilotSource} from '../tools/verify/ad1-resident-source.mjs';
import {optimizedPilotSource} from '../tools/verify/ad1-optimized-source.mjs';
const stock=readFileSync(new URL('../integrations/desktop-actions/native/DesktopActions.cs',import.meta.url),'utf8');
const resident=residentPilotSource(stock);
const optimized=optimizedPilotSource(resident);
const section=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
test('optimized pilot keeps stock taskbar, menus and original action branch',()=>{
  const keys=['static List<Dictionary<string,object>> Taskbars(','static int MotionDuration('];
  assert.equal(section(resident,...keys),section(optimized,...keys));
  for(const anchor of ['var surfaces=Taskbars(window);foreach(var surface in surfaces)try{controls.AddRange(TaskbarControls(surface).Take(32));}catch(InvalidOperationException){}',
    'foreach(var menu in menus.Take(4))foreach(var item in BoundedControls(AutomationElement.FromHandle(menu),80,300))yield return item;'])
    assert(optimized.includes(anchor)&&resident.includes(anchor));
  const start='var list=q.ContainsKey("keys")',end='static bool InWebDocument(';
  assert.equal(section(resident,start,end),section(optimized,start,end));
});
test('optimized geometry/type cache and parent links are confined to each observation',()=>{
  assert(optimized.includes('TreeScope=TreeScope.Element|TreeScope.Children'));
  assert(optimized.includes('pilotParents=null;'));
  assert(optimized.includes('pilotParents.ContainsKey(item)?item.Cached.BoundingRectangle:item.Current.BoundingRectangle'));
  assert(optimized.includes('pilotParents.ContainsKey(item)?item.Cached.ControlType:item.Current.ControlType'));
  assert(optimized.includes('if(current.IsPassword||current.IsOffscreen||!current.IsEnabled||box.IsEmpty||box.Width<=0||box.Height<=0)continue; var pilotType=PilotType(item);'));
  assert(optimized.includes('PilotInWebDocument(item,pageCache)'));
  assert(optimized.includes('PilotCheck(!pilotReadFailed)'));
});
test('source drift fails closed and resident selector and request protocol survive',()=>{
  const i=resident.indexOf('static IEnumerable<AutomationElement> ObservedElements(');
  const j=resident.indexOf('if(action=="computer_state") {');
  assert(i>=0&&j>=0);
  assert.throws(()=>optimizedPilotSource(resident.slice(0,i)+resident.slice(i).replace('BoundedControls(AutomationElement.FromHandle(window),800,2000)','broken')));
  assert.throws(()=>optimizedPilotSource(resident.slice(0,j)+resident.slice(j).replace('current.ControlType==ControlType.Group','false')));
  assert(optimized.includes('var window=PilotWindow();'));
  assert(optimized.includes('seq=next;\n                PilotWindow();\n                var result=PilotOptimizedRead();\n                PilotWindow();'));
});
