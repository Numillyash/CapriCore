// SPDX-License-Identifier: GPL-3.0-only
// Disposable, manually armed fixture. Only mutates its own controls/windows.
// Separate inspector reads only this fixture's foreground root and owned HWNDs.
using System;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Windows.Automation;

class AD1L2EditFixture {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsChild(IntPtr parent,IntPtr hwnd);
    static Form a,b;
    static Control target,original,duplicate;
    static Panel panel;
    static IntPtr ha,hb,originalHandle;
    static volatile bool armed,lost,stopping;
    static readonly object gate=new object();
    static readonly JavaScriptSerializer json=new JavaScriptSerializer(){MaxJsonLength=16384,RecursionLimit=10};
    static string pid,born;
    static string Which(){var h=GetForegroundWindow();return h==ha&&ha!=IntPtr.Zero?"A":h==hb&&hb!=IntPtr.Zero?"B":"outside";}
    static void Send(object value){lock(gate){Console.WriteLine(json.Serialize(value));Console.Out.Flush();}}
    static Control Make(string name,string label,int left,bool button=false){
        if(button)return new Button{Name=name,AccessibleName=label,Text=label,Left=left,Top=90,Width=150,Height=34};
        return new TextBox{Name=name,AccessibleName=label,Text="synthetic fixture only",Left=left,Top=90,Width=150};
    }
    static void Reset(string mode="reset"){
        if(duplicate!=null){duplicate.Dispose();duplicate=null;}
        if(target!=null){target.Dispose();target=null;}
        if(panel!=null){panel.Dispose();panel=null;}
        target=Make("DynamicEdit","L2 fixture target",20,mode=="reset-button");
        if(mode=="reset-password")((TextBox)target).UseSystemPasswordChar=true;
        if(mode=="reset-readonly")((TextBox)target).ReadOnly=true;
        if(mode=="reset-nested"){
            panel=new Panel{Name="NestedPanel",AccessibleName="L2 nested group",AccessibleRole=AccessibleRole.Grouping,Left=15,Top=145,Width=380,Height=70};
            a.Controls.Add(panel);panel.Controls.Add(target);target.SetBounds(5,5,150,26);
        }else a.Controls.Add(target);
        original=target;originalHandle=target.Handle;
    }
    static void State(){
        string which=Which();if(armed&&which=="outside")lost=true;
        bool present=target!=null&&!target.IsDisposed;
        Send(new{kind="state",armed=armed,lost=lost,which=which,hwnd=(which=="A"?ha:which=="B"?hb:IntPtr.Zero).ToInt64().ToString(),
            pid=pid,born=born,present=present,sameInstance=present&&Object.ReferenceEquals(target,original),
            sameHandle=present&&target.IsHandleCreated&&target.Handle==originalHandle,
            direct=present&&target.Parent==a,visible=present&&target.Visible,enabled=present&&target.Enabled,
            readOnly=present&&target is TextBox&&((TextBox)target).ReadOnly,
            password=present&&target is TextBox&&((TextBox)target).UseSystemPasswordChar,
            moved=present&&target.Left==55,renamed=present&&target.AccessibleName=="L2 renamed",
            changedName=present&&target.Name=="ChangedEdit",
            target=present&&target.IsHandleCreated?target.Handle.ToInt64().ToString():"0",
            duplicate=duplicate!=null&&!duplicate.IsDisposed?duplicate.Handle.ToInt64().ToString():"0"});
    }
    static void Change(string cmd){
        switch(cmd){
            case "reset":case "reset-button":case "reset-password":case "reset-readonly":case "reset-nested":Reset(cmd);break;
            case "prompt-escape":a.Controls["StartFixture"].Text="PRESS ESCAPE NOW (keep this window focused)";break;
            case "prompt-recovery":a.Controls["StartFixture"].Text="RECOVERY - keep Sandbox focused";break;
            case "readonly":((TextBox)target).ReadOnly=true;break;
            case "writable":((TextBox)target).ReadOnly=false;break;
            case "move":target.Left=55;break;
            case "rename":target.AccessibleName=target.Text="L2 renamed";break;
            case "duplicate-name":case "duplicate-id":
                duplicate=Make(cmd=="duplicate-id"?"DynamicEdit":"OtherEdit","L2 fixture target",240);
                a.Controls.Add(duplicate);var duplicateHandle=duplicate.Handle;break;
            case "change-id":target.Name="ChangedEdit";break;
            case "hidden":target.Hide();break;
            case "disabled":target.Enabled=false;break;
            case "reparent":
                panel=new Panel{Name="NestedPanel",AccessibleName="L2 nested group",AccessibleRole=AccessibleRole.Grouping,Left=15,Top=145,Width=380,Height=70};
                a.Controls.Add(panel);panel.Controls.Add(target);target.SetBounds(5,5,150,34);break;
            case "recreated":
                // Allocate replacement while original HWND is still alive.
                var old=target;target=Make("DynamicEdit","L2 fixture target",20);
                a.Controls.Add(target);var handle=target.Handle;
                if(handle==old.Handle)throw new InvalidOperationException();
                old.Dispose();break;
            case "removed":target.Dispose();target=null;break;
            default:throw new InvalidOperationException();
        }
    }
    static void Commands(){
        try{
            string line;while((line=Console.ReadLine())!=null){
                if(line=="stop")break;
                string cmd=line;
                a.Invoke(new Action(()=>{
                    if(cmd=="check"){State();return;}
                    if(!armed||lost){Send(new{kind="denied"});return;}
                    if(cmd=="switch"&&Which()=="A"){b.Show();b.Activate();Send(new{kind="ack"});return;}
                    if(cmd=="back"&&Which()=="B"){a.Activate();Send(new{kind="ack"});return;}
                    if(Which()!="A"){Send(new{kind="denied"});return;}
                    try{Change(cmd);State();}catch{Send(new{kind="denied"});}
                }));
            }
        }finally{stopping=true;try{a.BeginInvoke(new Action(()=>a.Close()));}catch{}}
    }
    static int Gui(){
        using(var self=Process.GetCurrentProcess()){pid=self.Id.ToString();born=self.StartTime.ToUniversalTime().Ticks.ToString();}
        Application.EnableVisualStyles();
        a=new Form{Text="AD1 L2 Edit fixture A",Width=500,Height=320,StartPosition=FormStartPosition.CenterScreen};
        b=new Form{Text="AD1 L2 fixture B",Width=360,Height=220,StartPosition=FormStartPosition.CenterScreen};
        b.Controls.Add(new Label{Text="Owned foreground switch",Left=20,Top=40,Width=260});
        var start=new Button{Name="StartFixture",Text="START L2 EDIT (Escape cancels)",Left=20,Top=15,Width=400,Height=42};
        a.Controls.Add(start);
        start.Click+=(s,e)=>{if(Which()=="A"&&!armed){armed=true;start.Text="RUNNING - keep Sandbox focused";}};
        var expiry=new System.Windows.Forms.Timer{Interval=300000};expiry.Tick+=(s,e)=>a.Close();
        a.Shown+=(s,e)=>{
            ha=a.Handle;hb=b.Handle;Reset();expiry.Start();
            new Thread(Commands){IsBackground=true}.Start();
            new Thread(()=>{while(!stopping){if(armed&&Which()=="outside")lost=true;Thread.Sleep(10);}}){IsBackground=true}.Start();
            Send(new{kind="hello",a=ha.ToInt64().ToString(),b=hb.ToInt64().ToString(),pid=pid,born=born});
        };
        a.FormClosed+=(s,e)=>{stopping=true;expiry.Stop();b.Dispose();};
        Application.Run(a);return 0;
    }
    static string Runtime(AutomationElement e){
        if(e==null)return null;var id=e.GetRuntimeId();
        return id==null?null:String.Join(".",id.Select(n=>n.ToString(CultureInfo.InvariantCulture)).ToArray());
    }
    static IntPtr ParseHandle(string value){long n;if(!Int64.TryParse(value,out n)||n<0)throw new InvalidOperationException();return new IntPtr(n);}
    static void Owned(IntPtr h,uint p){uint actual;if(!IsWindow(h)||GetWindowThreadProcessId(h,out actual)==0||actual!=p)throw new InvalidOperationException();}
    static int Inspect(string[] args){
        // No general desktop inspection: exact process image, birth, foreground
        // and child handles from fixture state. Only called in Sandbox.
        var root=ParseHandle(args[1]);uint p=UInt32.Parse(args[2]);
        using(var owner=Process.GetProcessById((int)p)){
            if(owner.StartTime.ToUniversalTime().Ticks.ToString()!=args[3]||
               !String.Equals(owner.MainModule.FileName,System.Reflection.Assembly.GetExecutingAssembly().Location,StringComparison.OrdinalIgnoreCase))return 2;
        }
        Owned(root,p);if(GetForegroundWindow()!=root)return 2;
        var targetHandle=ParseHandle(args[4]);var other=ParseHandle(args[5]);
        var r=AutomationElement.FromHandle(root);
        var children=r.FindAll(TreeScope.Children,Automation.ControlViewCondition);
        if(children.Count>128)return 2;
        if(targetHandle==IntPtr.Zero){Send(new{kind="inspect",present=false});return 0;}
        Owned(targetHandle,p);if(!IsChild(root,targetHandle))return 2;
        if(other!=IntPtr.Zero){Owned(other,p);if(!IsChild(root,other))return 2;}
        var e=AutomationElement.FromHandle(targetHandle);var c=e.Current;
        if(c.ProcessId!=(int)p)return 2;
        var runtime=Runtime(e);var automation=c.AutomationId;var rootRuntime=Runtime(r);
        int sameId=0,sameRuntime=0;
        foreach(AutomationElement x in children){
            if(x.Current.AutomationId==automation)sameId++;
            if(Runtime(x)==runtime)sameRuntime++;
        }
        object pattern;bool supported=e.TryGetCurrentPattern(InvokePattern.Pattern,out pattern);
        bool hasValue=false;bool? valueIsReadOnly=null;
        if(!c.IsPassword&&c.ControlType==ControlType.Edit){
            hasValue=e.TryGetCurrentPattern(ValuePattern.Pattern,out pattern);
            if(hasValue)valueIsReadOnly=((ValuePattern)pattern).Current.IsReadOnly;
        }
        bool duplicateId=false,duplicateRuntime=false;
        if(other!=IntPtr.Zero){
            var d=AutomationElement.FromHandle(other);
            duplicateId=d.Current.AutomationId==automation;
            duplicateRuntime=Runtime(d)==runtime;
        }
        if(GetForegroundWindow()!=root)return 2;
        Send(new{kind="inspect",present=true,runtime=runtime,automation=automation,rootRuntime=rootRuntime,
            direct=Runtime(TreeWalker.ControlViewWalker.GetParent(e))==rootRuntime&&sameRuntime==1,
            sameId=sameId,duplicateId=duplicateId,duplicateRuntime=duplicateRuntime,
            button=c.ControlType==ControlType.Button,invoke=supported,edit=c.ControlType==ControlType.Edit,
            hasValue=hasValue,valueIsReadOnly=valueIsReadOnly,enabled=c.IsEnabled,offscreen=c.IsOffscreen,password=c.IsPassword,
            rootWindow=r.Current.ControlType==ControlType.Window,nativeHandle=c.NativeWindowHandle!=0,
            renamed=c.Name=="L2 renamed",x=c.BoundingRectangle.X,y=c.BoundingRectangle.Y});
        return 0;
    }
    [STAThread] static int Main(string[] args){
        try{
            Console.InputEncoding=new System.Text.UTF8Encoding(false);Console.OutputEncoding=new System.Text.UTF8Encoding(false);
            if(args.Length==0)return Gui();
            if(args.Length==6&&args[0]=="inspect")return Inspect(args);
            return 2;
        }catch{return 1;}
    }
}
