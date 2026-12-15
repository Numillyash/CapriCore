// SPDX-License-Identifier: GPL-3.0-only
// Disposable guest only. Own suspended process + job; no input or arbitrary app selection.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
internal static class AD1ProviderGuard {
    [StructLayout(LayoutKind.Sequential)] struct STARTUPINFO {
        public int cb; public IntPtr reserved,desktop,title; public int x,y,xSize,ySize,xChars,yChars,fill,flags;
        public short show,reserved2; public IntPtr reservedPtr,input,output,error;
    }
    [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION {public IntPtr process,thread; public uint pid,tid;}
    [StructLayout(LayoutKind.Sequential)] struct BasicLimits {
        public long perProcess,perJob; public uint flags; public UIntPtr min,max; public uint active;
        public UIntPtr affinity; public uint priority,scheduling;
    }
    [StructLayout(LayoutKind.Sequential)] struct IoCounters {public ulong a,b,c,d,e,f;}
    [StructLayout(LayoutKind.Sequential)] struct ExtendedLimits {
        public BasicLimits basic; public IoCounters io; public UIntPtr processMemory,jobMemory,peakProcess,peakJob;
    }
    [StructLayout(LayoutKind.Sequential)] struct Accounting {
        public long user,kernel,periodUser,periodKernel;public uint faults,total,active,terminated;
    }
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr a,string n);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr j,int c,ref ExtendedLimits v,uint n);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr j,int c,out Accounting v,uint n,IntPtr returned);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr j,IntPtr p);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool IsProcessInJob(IntPtr p,IntPtr j,out bool result);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateJobObject(IntPtr j,uint code);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateProcess(IntPtr p,uint code);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr h);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder cmd,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref STARTUPINFO si,out PROCESS_INFORMATION pi);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder name,int n);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder title,int n);
    static readonly object writeLock=new object();
    static readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=524288};
    static IntPtr job,hwnd;
    static uint pid; static long born;
    static string appRoot,appExe,subExe,marker;
    static volatile bool armed,lost,stopping;
    static void Send(object v){lock(writeLock){Console.WriteLine(json.Serialize(v));Console.Out.Flush();}}
    static void Need(bool b){if(!b)throw new InvalidOperationException();}
    static bool Identity(IntPtr h,out uint p,out long ticks){
        p=0;ticks=0;
        if(h==IntPtr.Zero||GetWindowThreadProcessId(h,out p)==0)return false;
        try{
            using(var owner=Process.GetProcessById((int)p)){
                bool member;
                if(!IsProcessInJob(owner.Handle,job,out member)||!member)return false;
                string image=Path.GetFullPath(owner.MainModule.FileName);
                if(!String.Equals(image,appExe,StringComparison.OrdinalIgnoreCase)&&!String.Equals(image,subExe,StringComparison.OrdinalIgnoreCase))return false;
                ticks=owner.StartTime.ToUniversalTime().Ticks;return true;
            }
        }catch{return false;}
    }
    // Only read the title after ownership is proven; never retain its contents.
    static bool FixtureTitle(IntPtr h){
        var title=new StringBuilder(512);
        return GetWindowText(h,title,title.Capacity)>0&&title.ToString().IndexOf(marker,StringComparison.Ordinal)>=0;
    }
    static bool Current(){
        uint p;long t;
        return armed&&!lost&&GetForegroundWindow()==hwnd&&Identity(hwnd,out p,out t)&&p==pid&&t==born&&FixtureTitle(hwnd);
    }
    static string Runtime(AutomationElement e){
        if(e==null)return null;var ids=e.GetRuntimeId();
        return ids==null||ids.Length==0||ids.Length>32?null:String.Join(".",ids.Select(n=>n.ToString(System.Globalization.CultureInfo.InvariantCulture)).ToArray());
    }
    static string inspectStage="start";
    sealed class LiveWalk {
        public readonly Stopwatch timer=Stopwatch.StartNew();
        public readonly List<object> items=new List<object>();
        public int visited,staleElements,staleBranches;
        public bool study,dynamicStudy;
        public readonly List<string> runtimes=new List<string>();
        public bool bounded;
        public bool CanVisit(){
            Need(Current());
            if(timer.ElapsedMilliseconds>=(study?6000:3000)||visited>=512){bounded=true;return false;}
            return true;
        }
        // Depth-first: inspect a discovered element before descending into it.
        // Never keep a breadth-first queue of live provider references.
        public void Walk(AutomationElement e,int depth,string ancestry){
            if(!CanVisit())return;
            visited++;
            string localRuntime=null,chain=ancestry;
            if(study){
                inspectStage="element-runtime";
                try{
                    localRuntime=Runtime(e);
                    if(String.IsNullOrEmpty(localRuntime)){staleElements++;return;}
                    runtimes.Add(localRuntime);
                    // Traversal ancestry, not independently verified GetParent.
                    chain=ancestry+"/"+localRuntime;
                }catch(ElementNotAvailableException){if(depth==0)throw;staleElements++;return;}
            }
            if(depth>0){
                try{
                    inspectStage="element-properties";
                    var x=e.Current;bool button=x.ControlType==ControlType.Button,edit=x.ControlType==ControlType.Edit;
                    if(button||edit){
                        inspectStage="element-pattern";object pattern;
                        bool has=!x.IsPassword&&e.TryGetCurrentPattern(button?InvokePattern.Pattern:ValuePattern.Pattern,out pattern);
                        inspectStage="element-runtime";
                        var runtime=Runtime(e);
                        if(study&&runtime!=localRuntime){staleElements++;return;}
                        string fixture=null,name=null,automationId=null;double left=0,top=0,width=0,height=0;bool geometryValid=false;
                        if(dynamicStudy&&button){
                            name=x.Name;automationId=x.AutomationId;
                            if(name!=null&&name.Length>512)name=null;
                            if(automationId!=null&&automationId.Length>256)automationId=null;
                            if(name=="AD1 Virtual Target")fixture="target";
                            else if(name=="AD1 Virtual Renamed")fixture="renamed";
                            var rect=x.BoundingRectangle;
                            geometryValid=!rect.IsEmpty&&rect.Width>0&&rect.Height>0&&
                                new[]{rect.Left,rect.Top,rect.Width,rect.Height}.All(v=>!Double.IsNaN(v)&&!Double.IsInfinity(v));
                            if(geometryValid){left=rect.Left;top=rect.Top;width=rect.Width;height=rect.Height;}
                        }
                        var sample=new{runtime=runtime,chain=study?chain:null,fixture=fixture,name=name,automationId=automationId,left=left,top=top,width=width,height=height,geometryValid=geometryValid,type=button?"ControlType.Button":"ControlType.Edit",depth=depth,
                            samePid=x.ProcessId==(int)pid,nativeHandle=x.NativeWindowHandle!=0,automationIdPresent=!String.IsNullOrEmpty(x.AutomationId),
                            supported=has,password=x.IsPassword,enabled=x.IsEnabled,offscreen=x.IsOffscreen};
                        if(!String.IsNullOrEmpty(runtime))items.Add(sample);
                        else {staleElements++;return;}
                    }
                }catch(ElementNotAvailableException){staleElements++;return;}
            }
            if(depth>=32){bounded=true;return;}
            if(!CanVisit())return;
            var walker=TreeWalker.ControlViewWalker;AutomationElement child;
            inspectStage="control-view-walk";
            try{child=walker.GetFirstChild(e);}
            catch(ElementNotAvailableException){if(depth==0)throw;staleBranches++;return;}
            while(child!=null&&CanVisit()){
                // Retain at most one sibling per stack level; if sibling lookup
                // fails, count lost branch coverage and never claim completeness.
                AutomationElement next=null;
                inspectStage="control-view-walk";
                try{next=walker.GetNextSibling(child);}
                catch(ElementNotAvailableException){staleBranches++;}
                Walk(child,depth+1,chain);
                child=next;
            }
        }
    }
    static object Inspect(bool study,bool dynamicStudy=false){
        inspectStage="foreground-before";Need(Current());
        var walk=new LiveWalk{study=study,dynamicStudy=dynamicStudy};
        inspectStage="root-from-handle";var r=AutomationElement.FromHandle(hwnd);
        inspectStage="root-runtime";var rootId=Runtime(r);var c=r.Current;
        inspectStage="root-pid";Need(c.ProcessId==(int)pid);
        inspectStage="root-hwnd";Need(c.NativeWindowHandle==unchecked((int)hwnd.ToInt64()));
        inspectStage="root-runtime-id";Need(!String.IsNullOrEmpty(rootId));
        bool rootWindow=c.ControlType==ControlType.Window;
        var cls=new StringBuilder(128);GetClassName(hwnd,cls,cls.Capacity);
        walk.Walk(r,0,"");
        // Reacquire root, rather than relying on the original provider reference.
        inspectStage="foreground-after";Need(Current());
        inspectStage="root-from-handle";var after=AutomationElement.FromHandle(hwnd);var ac=after.Current;
        inspectStage="root-pid";Need(ac.ProcessId==(int)pid);
        inspectStage="root-hwnd";Need(ac.NativeWindowHandle==unchecked((int)hwnd.ToInt64()));
        inspectStage="root-runtime-id";Need(Runtime(after)==rootId&&ac.ControlType==ControlType.Window&&rootWindow);
        inspectStage="foreground-after";Need(Current());
        return new{kind="inspect",rootClass=cls.ToString().StartsWith("Chrome_WidgetWin_",StringComparison.Ordinal)?"chromium":cls.ToString().StartsWith("WindowsForms10.",StringComparison.Ordinal)?"winforms":"other",
            rootWindow=rootWindow,visited=walk.visited,bounded=walk.bounded,elapsedMs=walk.timer.ElapsedMilliseconds,
            staleElements=walk.staleElements,staleBranches=walk.staleBranches,traversalComplete=!walk.bounded&&walk.staleElements==0&&walk.staleBranches==0,items=walk.items,
            rootRuntime=study?rootId:null,runtimes=walk.runtimes};
    }
    static void Start(string app,string suffix,int fixturePort){
        appRoot=@"C:\AD1\apps\"+app;
        marker=app=="edge"?"AD1 Synthetic Provider":"AD1-Synthetic-Workspace";
        string sub=app=="edge"?"159.0.4402.55":"c1c08d4bc3";
        string name=app=="edge"?"msedge.exe":"Code.exe";
        appExe=Path.Combine(appRoot,name);subExe=Path.Combine(appRoot,sub,name);
        Need(File.Exists(appExe));
        string args=app=="edge"?
            @" --user-data-dir=C:\AD1\edge-profile --no-first-run --no-default-browser-check --disable-sync --disable-background-networking --force-renderer-accessibility --new-window "+(fixturePort==0?"file:///C:/AD1/fixture/index.html":"http://127.0.0.1:"+fixturePort.ToString(System.Globalization.CultureInfo.InvariantCulture)+"/fixture") :
            @" --user-data-dir C:\AD1\code-profile"+suffix+@" --extensions-dir C:\AD1\code-extensions"+suffix+@" --disable-extensions --disable-workspace-trust --skip-welcome --skip-release-notes --force-renderer-accessibility --new-window C:\AD1\fixture\AD1-Synthetic-Workspace";
        job=CreateJobObject(IntPtr.Zero,null);Need(job!=IntPtr.Zero);
        var limits=new ExtendedLimits();limits.basic.flags=0x2000; // KILL_ON_JOB_CLOSE, no breakaway
        Need(SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(ExtendedLimits))));
        var si=new STARTUPINFO();si.cb=Marshal.SizeOf(typeof(STARTUPINFO));
        PROCESS_INFORMATION pi;
        Need(CreateProcess(appExe,new StringBuilder("\""+appExe+"\""+args),IntPtr.Zero,IntPtr.Zero,false,4,IntPtr.Zero,appRoot,ref si,out pi));
        bool assigned=false;
        try{assigned=AssignProcessToJobObject(job,pi.process);Need(assigned);Need(ResumeThread(pi.thread)!=UInt32.MaxValue);}
        finally{if(!assigned)TerminateProcess(pi.process,1);CloseHandle(pi.thread);CloseHandle(pi.process);}
    }
    static bool Stop(){
        stopping=true;if(job==IntPtr.Zero)return true;
        bool terminated=TerminateJobObject(job,0);var timer=Stopwatch.StartNew();Accounting a;
        while(timer.ElapsedMilliseconds<5000){
            if(QueryInformationJobObject(job,1,out a,(uint)Marshal.SizeOf(typeof(Accounting)),IntPtr.Zero)&&a.active==0)return true;
            Thread.Sleep(20);
        }
        return false;
    }
    [STAThread] static int Main(string[] args){
        try{
            Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
            if((args.Length!=2&&args.Length!=3)||(args[0]!="edge"&&args[0]!="code"))return 2;
            string suffix="";int fixturePort=0;
            if(args.Length==3){
                if(args[0]=="edge"){
                    if(!Int32.TryParse(args[2],out fixturePort)||fixturePort<1024||fixturePort>65535)return 2;
                }else{
                    if(args[2].Length!=1||args[2][0]<'1'||args[2][0]>'4')return 2;
                    suffix="-"+args[2];
                }
            }
            int host=Int32.Parse(args[1]);var parent=Process.GetProcessById(host);
            var parentThread=new Thread(()=>{try{parent.WaitForExit();}finally{Environment.Exit(91);}});parentThread.IsBackground=true;parentThread.Start();
            Start(args[0],suffix,fixturePort);Send(new{kind="ready"});
            var watch=new Thread(()=>{while(!stopping){if(armed&&!lost&&!Current()){lost=true;Send(new{kind="lost"});}Thread.Sleep(10);}});
            watch.IsBackground=true;watch.Start();
            string cmd;
            while((cmd=Console.ReadLine())!=null){
                if(cmd=="arm"&&!armed){
                    var h=GetForegroundWindow();uint p;long t;
                    if(!Identity(h,out p,out t)){Send(new{kind="waiting",owned=false,fixtureTitle=false});continue;}
                    if(!FixtureTitle(h)){Send(new{kind="waiting",owned=true,fixtureTitle=false});continue;}
                    hwnd=h;pid=p;born=t;armed=true;
                    Need(Current());Send(new{kind="armed",fixtureTitle=true,windowId=hwnd.ToInt64().ToString(),processId=pid.ToString(),startedAtTicks=born.ToString()});
                }else if(cmd=="check"){Send(new{kind="check",ok=Current()});}
                else if(cmd=="inspect"||cmd=="inspect-identity"||(cmd=="inspect-dynamic"&&fixturePort!=0)){
                    try{Send(Inspect(cmd!="inspect",cmd=="inspect-dynamic"));}
                    catch(Exception e){
                        string kind=e is ElementNotAvailableException?"element-not-available":
                            e is COMException?"com-error":e is InvalidOperationException?"invalid-operation":
                            e is UnauthorizedAccessException?"access-denied":"other";
                        Send(new{kind="inspect-error",stage=inspectStage,error=kind});
                    }
                }
                else if(cmd=="stop"){bool closed=Stop();Send(new{kind="stopped",jobEmpty=closed});return closed?0:3;}
                else return 2;
            }
            return 2;
        }catch{try{Send(new{kind="error"});}catch{}return 1;}
        finally{stopping=true;if(job!=IntPtr.Zero)CloseHandle(job);}
    }
}
