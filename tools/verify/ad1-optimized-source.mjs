// SPDX-License-Identifier: GPL-3.0-only
// AD-1.2a: targeted port of AD-0 batch children, type/geometry and local parent.
// Input is the pinned stock resident pilot source, never arbitrary C#.
const helpers="\n    // Pilot optimization. Lifetime strictly one computer_state, never an action lease.\n    sealed class PilotReferenceComparer:IEqualityComparer<AutomationElement>{\n        public bool Equals(AutomationElement a,AutomationElement b){return Object.ReferenceEquals(a,b);}\n        public int GetHashCode(AutomationElement a){return System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(a);}\n    }\n    static Dictionary<AutomationElement,AutomationElement> pilotParents;\n    static bool pilotReadFailed;\n    static void PilotCheck(bool condition){\n        if(!condition){pilotReadFailed=true;throw new InvalidOperationException(\"Pilot observation incomplete\");}\n    }\n    static AutomationElementCollection PilotChildren(AutomationElement parent){\n        try{\n            var request=new CacheRequest{TreeScope=TreeScope.Element|TreeScope.Children,\n                TreeFilter=Automation.ControlViewCondition,AutomationElementMode=AutomationElementMode.Full};\n            request.Add(AutomationElement.ControlTypeProperty);\n            request.Add(AutomationElement.BoundingRectangleProperty);\n            return parent.GetUpdatedCache(request).CachedChildren;\n        }catch{pilotReadFailed=true;throw;}\n    }\n    static IEnumerable<AutomationElement> PilotObservedWalk(AutomationElement root,int limit,int timeoutMs){\n        PilotCheck(root!=null);\n        PilotCheck(root.Current.ProcessId==(int)pilotPid);\n        var timer=Stopwatch.StartNew();\n        var queue=new Queue<AutomationElement>();queue.Enqueue(root);int count=0;\n        while(queue.Count>0){\n            PilotCheck(timer.ElapsedMilliseconds<timeoutMs);\n            var parent=queue.Dequeue();var children=PilotChildren(parent);\n            PilotCheck(children!=null&&children.Count<=limit-count&&timer.ElapsedMilliseconds<timeoutMs);\n            foreach(AutomationElement child in children){\n                PilotCheck(timer.ElapsedMilliseconds<timeoutMs);\n                PilotCheck(!pilotParents.ContainsKey(child));pilotParents.Add(child,parent);\n                count++;yield return child;queue.Enqueue(child);\n            }\n        }\n        PilotCheck(timer.ElapsedMilliseconds<timeoutMs);\n    }\n    static AutomationElement PilotLocalParent(AutomationElement child){\n        AutomationElement parent;\n        if(pilotParents!=null&&pilotParents.TryGetValue(child,out parent))return parent;\n        try{return TreeWalker.ControlViewWalker.GetParent(child);}\n        catch{pilotReadFailed=true;throw;}\n    }\n    static ControlType PilotType(AutomationElement item){\n        try{return pilotParents.ContainsKey(item)?item.Cached.ControlType:item.Current.ControlType;}\n        catch{pilotReadFailed=true;throw;}\n    }\n    static System.Windows.Rect PilotRectangle(AutomationElement item){\n        try{return pilotParents.ContainsKey(item)?item.Cached.BoundingRectangle:item.Current.BoundingRectangle;}\n        catch{pilotReadFailed=true;throw;}\n    }\n    static object PilotOptimizedRead(){\n        pilotReadFailed=false;\n        pilotParents=new Dictionary<AutomationElement,AutomationElement>(new PilotReferenceComparer());\n        try{\n            var result=Computer(new Dictionary<string,object>{{\"action\",\"computer_state\"},{\"ignoreProcessId\",pilotHost.ToString()}},\"computer_state\");\n            PilotCheck(!pilotReadFailed);\n            return result;\n        }finally{pilotParents=null;}\n    }\n";
function one(s,a,b){if(s.split(a).length!==2)throw Error('optimized-anchor: '+a.slice(0,80));return s.replace(a,b);}
export function optimizedPilotSource(source){
  const walkStart=source.indexOf('static IEnumerable<AutomationElement> ObservedElements(');
  const walkEnd=source.indexOf('static bool CommonDialogFilename(',walkStart);
  if(walkStart<0||walkEnd<=walkStart)throw Error('optimized-walk-boundary');
  const walk=one(source.slice(walkStart,walkEnd),'BoundedControls(AutomationElement.FromHandle(window),800,2000)','PilotObservedWalk(AutomationElement.FromHandle(window),800,2000)');
  source=source.slice(0,walkStart)+walk+source.slice(walkEnd);
  const parentStart=source.indexOf('static bool InWebDocument(AutomationElement element,Dictionary<string,bool> cache){');
  const parentEnd=source.indexOf('static bool WebSearchField(',parentStart);
  if(parentStart<0||parentEnd<=parentStart)throw Error('optimized-parent-boundary');
  const original=source.slice(parentStart,parentEnd);
  const local=one(one(original,'static bool InWebDocument(','static bool PilotInWebDocument('),
    'current=TreeWalker.ControlViewWalker.GetParent(current)','current=PilotLocalParent(current)');
  source=source.slice(0,parentEnd)+local+source.slice(parentEnd);
  const start=source.indexOf('if(action=="computer_state") {');
  const end=source.indexOf('var list=q.ContainsKey("keys")',start);
  if(start<0||end<=start)throw Error('optimized-observe-boundary');
  let body=source.slice(start,end);
  body=one(body,'var current=item.Current;var box=current.BoundingRectangle;','var current=item.Current;var box=PilotRectangle(item);');
  const filter='if(current.IsPassword||current.IsOffscreen||!current.IsEnabled||box.IsEmpty||box.Width<=0||box.Height<=0)continue;';
  const a=body.indexOf(filter);
  if(a<0)throw Error('optimized-filter-anchor');
  const i=a+filter.length,rest=body.slice(i);
  if(rest.split('current.ControlType').length!==21)throw Error('optimized-type-sites');
  body=body.slice(0,i)+' var pilotType=PilotType(item);'+rest.replaceAll('current.ControlType','pilotType');
  body=one(body,'InWebDocument(item,pageCache)','PilotInWebDocument(item,pageCache)');
  body=one(body,'} catch(ElementNotAvailableException){} }','} catch(ElementNotAvailableException){pilotReadFailed=true;} }');
  body=one(body,'} catch(InvalidOperationException){} catch(ElementNotAvailableException){}','} catch(InvalidOperationException){pilotReadFailed=true;} catch(ElementNotAvailableException){pilotReadFailed=true;}');
  source=source.slice(0,start)+body+source.slice(end);
  source=one(source,'    static IntPtr pilotHwnd;',helpers+'    static IntPtr pilotHwnd;');
  const entry='    [STAThread] static void Main(string[] args){';
  const at=source.indexOf(entry);
  if(at<0)throw Error('optimized-main-boundary');
  const main=one(source.slice(at),'var result=Computer(new Dictionary<string,object>{{"action","computer_state"},{"ignoreProcessId",pilotHost.ToString()}},"computer_state");','var result=PilotOptimizedRead();');
  return source.slice(0,at)+main;
}
