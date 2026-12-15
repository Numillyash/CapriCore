// SPDX-License-Identifier: GPL-3.0-only
// Pinned transformation for the separate candidate executable.
const pilotMain="\n    static IntPtr pilotHwnd;\n    static uint pilotPid,pilotHost;\n    static long pilotBorn;\n    static IntPtr PilotWindow(){\n        uint pid;\n        if(GetForegroundWindow()!=pilotHwnd||!IsWindowVisible(pilotHwnd)||IsIconic(pilotHwnd))\n            throw new InvalidOperationException(\"Pilot foreground unavailable.\");\n        GetWindowThreadProcessId(pilotHwnd,out pid);\n        if(pid!=pilotPid||!ComputerProcessAllowed(pid,pilotHost))\n            throw new InvalidOperationException(\"Pilot process unavailable.\");\n        using(var p=Process.GetProcessById((int)pid))\n            if(p.StartTime.ToUniversalTime().Ticks!=pilotBorn)\n                throw new InvalidOperationException(\"Pilot process changed.\");\n        return pilotHwnd;\n    }\n    [STAThread] static void Main(string[] args){\n        Console.InputEncoding=new UTF8Encoding(false);\n        Console.OutputEncoding=new UTF8Encoding(false);\n        var json=new JavaScriptSerializer(){MaxJsonLength=65536,RecursionLimit=12};\n        long hwnd;\n        if(args.Length!=4||!Int64.TryParse(args[0],out hwnd)||hwnd<=0||\n            !UInt32.TryParse(args[1],out pilotPid)||pilotPid==0||\n            !Int64.TryParse(args[2],out pilotBorn)||pilotBorn<=0||\n            !UInt32.TryParse(args[3],out pilotHost)||pilotHost==0||pilotHost==pilotPid){\n            Environment.ExitCode=2;return;\n        }\n        pilotHwnd=new IntPtr(hwnd);\n        long seq=0;\n        try{\n            PilotWindow();\n            string line;\n            while((line=Console.ReadLine())!=null){\n                long next;\n                if(line.Length>10||!Int64.TryParse(line,out next)||next!=seq+1||\n                    line!=next.ToString(System.Globalization.CultureInfo.InvariantCulture)){\n                    Environment.ExitCode=2;return;\n                }\n                seq=next;\n                PilotWindow();\n                var result=Computer(new Dictionary<string,object>{{\"action\",\"computer_state\"},{\"ignoreProcessId\",pilotHost.ToString()}},\"computer_state\");\n                PilotWindow();\n                Console.WriteLine(seq.ToString(System.Globalization.CultureInfo.InvariantCulture)+\" \"+json.Serialize(result));\n                Console.Out.Flush();\n            }\n        }catch{Environment.ExitCode=1;}\n    }\n}\n";
function residentPilotSource(source){
  const old='var window=ComputerObservationWindow(q);';
  if(source.split(old).length!==2)throw Error('resident-selector-anchor');
  source=source.replace(old,'var window=PilotWindow();');
  const entry='    [STAThread] static void Main(){';
  const i=source.indexOf(entry);
  if(i<0||source.indexOf(entry,i+entry.length)>=0)throw Error('resident-main-anchor');
  return source.slice(0,i)+pilotMain;
}
const helpers="\n    // Pilot optimization. Lifetime strictly one computer_state, never an action lease.\n    sealed class PilotReferenceComparer:IEqualityComparer<AutomationElement>{\n        public bool Equals(AutomationElement a,AutomationElement b){return Object.ReferenceEquals(a,b);}\n        public int GetHashCode(AutomationElement a){return System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(a);}\n    }\n    static Dictionary<AutomationElement,AutomationElement> pilotParents;\n    static bool pilotReadFailed;\n    static void PilotCheck(bool condition){\n        if(!condition){pilotReadFailed=true;throw new InvalidOperationException(\"Pilot observation incomplete\");}\n    }\n    static AutomationElementCollection PilotChildren(AutomationElement parent){\n        try{\n            var request=new CacheRequest{TreeScope=TreeScope.Element|TreeScope.Children,\n                TreeFilter=Automation.ControlViewCondition,AutomationElementMode=AutomationElementMode.Full};\n            request.Add(AutomationElement.ControlTypeProperty);\n            request.Add(AutomationElement.BoundingRectangleProperty);\n            return parent.GetUpdatedCache(request).CachedChildren;\n        }catch{pilotReadFailed=true;throw;}\n    }\n    static IEnumerable<AutomationElement> PilotObservedWalk(AutomationElement root,int limit,int timeoutMs){\n        PilotCheck(root!=null);\n        PilotCheck(root.Current.ProcessId==(int)pilotPid);\n        var timer=Stopwatch.StartNew();\n        var queue=new Queue<AutomationElement>();queue.Enqueue(root);int count=0;\n        while(queue.Count>0){\n            PilotCheck(timer.ElapsedMilliseconds<timeoutMs);\n            var parent=queue.Dequeue();var children=PilotChildren(parent);\n            PilotCheck(children!=null&&children.Count<=limit-count&&timer.ElapsedMilliseconds<timeoutMs);\n            foreach(AutomationElement child in children){\n                PilotCheck(timer.ElapsedMilliseconds<timeoutMs);\n                PilotCheck(!pilotParents.ContainsKey(child));pilotParents.Add(child,parent);\n                count++;yield return child;queue.Enqueue(child);\n            }\n        }\n        PilotCheck(timer.ElapsedMilliseconds<timeoutMs);\n    }\n    static AutomationElement PilotLocalParent(AutomationElement child){\n        AutomationElement parent;\n        if(pilotParents!=null&&pilotParents.TryGetValue(child,out parent))return parent;\n        try{return TreeWalker.ControlViewWalker.GetParent(child);}\n        catch{pilotReadFailed=true;throw;}\n    }\n    static ControlType PilotType(AutomationElement item){\n        try{return pilotParents.ContainsKey(item)?item.Cached.ControlType:item.Current.ControlType;}\n        catch{pilotReadFailed=true;throw;}\n    }\n    static System.Windows.Rect PilotRectangle(AutomationElement item){\n        try{return pilotParents.ContainsKey(item)?item.Cached.BoundingRectangle:item.Current.BoundingRectangle;}\n        catch{pilotReadFailed=true;throw;}\n    }\n    static object PilotOptimizedRead(){\n        pilotReadFailed=false;\n        pilotParents=new Dictionary<AutomationElement,AutomationElement>(new PilotReferenceComparer());\n        try{\n            var result=Computer(new Dictionary<string,object>{{\"action\",\"computer_state\"},{\"ignoreProcessId\",pilotHost.ToString()}},\"computer_state\");\n            PilotCheck(!pilotReadFailed);\n            return result;\n        }finally{pilotParents=null;}\n    }\n";
function one(s,a,b){if(s.split(a).length!==2)throw Error('optimized-anchor: '+a.slice(0,80));return s.replace(a,b);}
function optimizedPilotSource(source){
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

export function residentObservationSource(stock){
  let s=optimizedPilotSource(residentPilotSource(stock));
  s=one(s,'long hwnd;\n        if(args.Length!=4','long hwnd,hostBorn;\n        if(args.Length!=5');
  s=one(s,'pilotHost==pilotPid){','pilotHost==pilotPid||!Int64.TryParse(args[4],out hostBorn)||hostBorn<=0){');
  s=one(s,'        try{\n            PilotWindow();\n            string line;\n            while((line=Console.ReadLine())!=null){',
    '        try{\n            ObservationParentGuard.Arm(pilotHost,hostBorn);\n            PilotWindow();\n            string line;\n            while((line=ObservationReadSequence())!=null){');
  s=one(s,'    [STAThread] static void Main(string[] args){',
    '    static string ObservationReadSequence(){\n'+
    '        var line=new StringBuilder(10);\n'+
    '        while(true){\n'+
    '            int c=Console.Read();\n'+
    '            if(c<0){if(line.Length==0)return null;throw new InvalidOperationException("Incomplete request");}\n'+
    '            if(c==10)return line.ToString();\n'+
    '            if(c<48||c>57||line.Length>=10)throw new InvalidOperationException("Invalid request");\n'+
    '            line.Append((char)c);\n'+
    '        }\n'+
    '    }\n    [STAThread] static void Main(string[] args){');
  s=one(s,'    [STAThread] static void Main(string[] args){',"\n    // Metadata-only proof; no UIA, no focus change, no title or control text.\n    static void ObservationProbe(string host){\n        uint pid;\n        if(!UInt32.TryParse(host,out pilotHost)||pilotHost==0||\n            pilotHost==(uint)Process.GetCurrentProcess().Id){Environment.ExitCode=2;return;}\n        try{\n            long hostBorn;\n            using(var owner=Process.GetProcessById((int)pilotHost))\n                hostBorn=owner.StartTime.ToUniversalTime().Ticks;\n            ObservationParentGuard.Arm(pilotHost,hostBorn);\n            if(ObservationReadSequence()!=\"1\")throw new InvalidOperationException(\"Invalid proof request\");\n            pilotHwnd=GetForegroundWindow();\n            if(pilotHwnd==IntPtr.Zero)throw new InvalidOperationException(\"No foreground\");\n            GetWindowThreadProcessId(pilotHwnd,out pid);pilotPid=pid;\n            if(!ComputerProcessAllowed(pid,pilotHost))throw new InvalidOperationException(\"Foreground unavailable\");\n            using(var target=Process.GetProcessById((int)pid))\n                pilotBorn=target.StartTime.ToUniversalTime().Ticks;\n            PilotWindow();\n            var json=new JavaScriptSerializer(){MaxJsonLength=65536,RecursionLimit=12};\n            var proof=D(\"ok\",true,\"kind\",\"foreground-proof\",\"windowId\",pilotHwnd.ToInt64().ToString(),\n                \"processId\",pilotPid.ToString(),\"startedAtTicks\",pilotBorn.ToString(),\n                \"hostStartedAtTicks\",hostBorn.ToString(),\"untrustedControls\",new object[0]);\n            PilotWindow();\n            Console.WriteLine(\"1 \"+json.Serialize(proof));Console.Out.Flush();\n            if(ObservationReadSequence()!=null)throw new InvalidOperationException(\"Unexpected proof request\");\n        }catch{Environment.ExitCode=1;}\n    }\n    [STAThread] static void Main(string[] args){");
  s=one(s,'        Console.OutputEncoding=new UTF8Encoding(false);',
    '        Console.OutputEncoding=new UTF8Encoding(false);\n        if(args.Length==2&&args[0]=="--probe"){ObservationProbe(args[1]);return;}');
  // Preserve the historical one-shot path, add a separate metadata process
  // with the identical proof body and bounded sequence protocol.
  s=one(s,'static void ObservationProbe(string host){','static void ObservationProbe(string host,bool resident=false){');
  s=one(s,'            if(ObservationReadSequence()!="1")throw new InvalidOperationException("Invalid proof request");',
    '            long seq=0;string line;\n'+
    '            while((line=ObservationReadSequence())!=null){\n'+
    '            long next;\n'+
    '            if(!Int64.TryParse(line,out next)||next!=seq+1||line!=next.ToString(System.Globalization.CultureInfo.InvariantCulture))throw new InvalidOperationException("Invalid proof request");\n'+
    '            seq=next;');
  s=one(s,'Console.WriteLine("1 "+json.Serialize(proof));Console.Out.Flush();',
    'Console.WriteLine(seq.ToString(System.Globalization.CultureInfo.InvariantCulture)+" "+json.Serialize(proof));Console.Out.Flush();');
  s=one(s,'            if(ObservationReadSequence()!=null)throw new InvalidOperationException("Unexpected proof request");',
    '            if(!resident){if(ObservationReadSequence()!=null)throw new InvalidOperationException("Unexpected proof request");return;}\n'+
    '            }\n'+
    '            if(!resident)throw new InvalidOperationException("Missing proof request");');
  s=one(s,'if(args.Length==2&&args[0]=="--probe"){ObservationProbe(args[1]);return;}',
    'if(args.Length==2&&args[0]=="--probe"){ObservationProbe(args[1]);return;}\n'+
    '        if(args.Length==2&&args[0]=="--metadata"){ObservationProbe(args[1],true);return;}');
  // New event-guarded lane; the historical --probe and --metadata modes
  // keep their exact proof body and wire format.
  s=one(s,'    [STAThread] static void Main(string[] args){',eventMetadata+'    [STAThread] static void Main(string[] args){');
  s=one(s,'if(args.Length==2&&args[0]=="--metadata"){ObservationProbe(args[1],true);return;}',
    'if(args.Length==2&&args[0]=="--metadata"){ObservationProbe(args[1],true);return;}\n        if(args.Length==2&&args[0]=="--metadata-event"){ObservationEventProof(args[1]);return;}');
  // Trusted opt-in L3 evidence and separate one-shot L2 entry. Existing L3
  // numeric request format remains unchanged.
  s=one(s,'                                controls.Add(control);',
    '                                if(ObservationL2.Enabled&&!discord&&!inPage&&!address)ObservationL2.Record(item,tree,control,window,pid);\n                                controls.Add(control);');
  s=one(s,'        long hwnd,hostBorn;','        bool l2Resident=args.Length==8&&(args[0]=="--l2-resident"||args[0]=="--l2-edit-resident");\n        bool edit=args.Length==8&&(args[0]=="--l2-edit"||args[0]=="--l2-edit-resident");\n        bool l2=l2Resident||edit||(args.Length==8&&args[0]=="--l2");\n'+
    '        bool evidence=args.Length==6&&args[0]=="--l3-evidence";\n'+
    '        string runtime=null,digest=null;\n'+
    '        if(l2){runtime=args[6];digest=args[7];if(!ObservationL2.ValidRuntime(runtime)||!ObservationL2.ValidDigest(digest)){Environment.ExitCode=2;return;}args=args.Skip(1).Take(5).ToArray();}\n'+
    '        if(evidence)args=args.Skip(1).ToArray();\n        long hwnd,hostBorn;');
  s=one(s,'            ObservationParentGuard.Arm(pilotHost,hostBorn);\n            PilotWindow();\n            string line;',
    '            ObservationParentGuard.Arm(pilotHost,hostBorn);\n'+
    '            if(l2){\n'+
    '                long l2Seq=0;string request;\n'+
    '                while((request=ObservationReadSequence())!=null){\n'+
    '                    long next;\n'+
    '                    if(!Int64.TryParse(request,out next)||next!=l2Seq+1||request!=next.ToString(System.Globalization.CultureInfo.InvariantCulture)||next>(l2Resident?32:1))throw new InvalidOperationException("Invalid L2 request");\n'+
    '                    l2Seq=next;PilotWindow();object result;var previous=DpiContext(new IntPtr(-4));\n'+
    '                    try{result=ObservationL2.Read(pilotHwnd,pilotPid,pilotBorn,runtime,digest,edit);}finally{if(previous!=IntPtr.Zero)DpiContext(previous);}\n'+
    '                    PilotWindow();Console.WriteLine(l2Seq.ToString(System.Globalization.CultureInfo.InvariantCulture)+" "+json.Serialize(result));Console.Out.Flush();\n'+
    '                }\n'+
    '                if(l2Seq==0)throw new InvalidOperationException("Missing L2 request");return;\n'+
    '            }\n'+
    '            ObservationL2.Enabled=evidence;\n            PilotWindow();\n            string line;');
  s=one(s,'var result=PilotOptimizedRead();','ObservationL2.Reset();\n                var result=PilotOptimizedRead();\n                if(evidence)result=ObservationL2.Attach(result);\n                ObservationL2.Reset();');
  return s;
}

const eventMetadata=String.raw`
    static void ObservationEventProof(string host){
        if(!UInt32.TryParse(host,out pilotHost)||pilotHost==0||
            pilotHost==(uint)Process.GetCurrentProcess().Id){Environment.ExitCode=2;return;}
        try{
            long hostBorn;
            using(var owner=Process.GetProcessById((int)pilotHost))
                hostBorn=owner.StartTime.ToUniversalTime().Ticks;
            ObservationParentGuard.Arm(pilotHost,hostBorn);
            long seq=0;string line;
            // Do not install a hook for malformed startup input.
            line=ObservationReadSequence();
            if(line==null||line!="1")throw new InvalidOperationException("Invalid proof request");
            using(var monitor=new ObservationForegroundMonitor()){
                var json=new JavaScriptSerializer(){MaxJsonLength=65536,RecursionLimit=12};
                do{
                    long next;
                    if(!Int64.TryParse(line,out next)||next!=seq+1||line!=next.ToString(System.Globalization.CultureInfo.InvariantCulture))
                        throw new InvalidOperationException("Invalid proof request");
                    seq=next;long epoch=-1;uint lag=0;
                    monitor.Invoke(delegate(){
                        pilotHwnd=GetForegroundWindow();
                        epoch=monitor.Check(pilotHwnd);
                        GetWindowThreadProcessId(pilotHwnd,out pilotPid);
                        if(!ComputerProcessAllowed(pilotPid,pilotHost))throw new InvalidOperationException("Foreground unavailable");
                        using(var target=Process.GetProcessById((int)pilotPid))
                            pilotBorn=target.StartTime.ToUniversalTime().Ticks;
                        PilotWindow();
                        if(monitor.Check(pilotHwnd)!=epoch)throw new InvalidOperationException("Foreground changed");
                    });
                    monitor.Invoke(delegate(){
                        PilotWindow();
                        if(monitor.Check(pilotHwnd)!=epoch)throw new InvalidOperationException("Foreground changed");
                        lag=monitor.MaxCallbackLag;
                    });
                    var proof=D("ok",true,"kind","foreground-proof","windowId",pilotHwnd.ToInt64().ToString(),
                        "processId",pilotPid.ToString(),"startedAtTicks",pilotBorn.ToString(),
                        "hostStartedAtTicks",hostBorn.ToString(),"untrustedControls",new object[0],
                        "monitorReady",true,"monitorGeneration",monitor.Generation,
                        "foregroundEpoch",epoch.ToString(System.Globalization.CultureInfo.InvariantCulture),"callbackLagMs",lag);
                    Console.WriteLine(seq.ToString(System.Globalization.CultureInfo.InvariantCulture)+" "+json.Serialize(proof));Console.Out.Flush();
                }while((line=ObservationReadSequence())!=null);
            }
        }catch{Environment.ExitCode=1;}
    }
`;
