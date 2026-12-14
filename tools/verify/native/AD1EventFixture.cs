// SPDX-License-Identifier: GPL-3.0-only
// Only the disposable Sandbox test fixture may activate its own second window.
// No injected keyboard/mouse input, no arbitrary window enumeration.
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Reflection;
class AD1EventFixture {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr OpenProcess(uint access,bool inherit,uint pid);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool DuplicateHandle(IntPtr sourceProcess,IntPtr source,IntPtr targetProcess,out IntPtr target,uint access,bool inherit,uint options);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    static Form a,b;
    static IntPtr ha,hb;
    static volatile bool armed,lost,stopping;
    static readonly object gate=new object();
    static readonly JavaScriptSerializer json=new JavaScriptSerializer(){MaxJsonLength=65536,RecursionLimit=12};
    static string pid,born;
    static string Which(){
        var h=GetForegroundWindow();
        return h!=IntPtr.Zero&&h==ha?"A":h!=IntPtr.Zero&&h==hb?"B":"outside";
    }
    static void Send(object value){lock(gate){Console.WriteLine(json.Serialize(value));Console.Out.Flush();}}
    static void State(){
        string which=Which();
        if(armed&&which=="outside")lost=true;
        Send(new{kind="state",armed=armed,lost=lost,which=which,hwnd=(which=="A"?ha:which=="B"?hb:IntPtr.Zero).ToInt64().ToString(),pid=pid,born=born});
    }
    static void Commands(){
        try{
            string line;while((line=Console.ReadLine())!=null){
                if(line=="stop")break;
                if(line=="check"){State();continue;}
                if((line=="switch"||line=="back")&&armed&&!lost){
                    bool forward=line=="switch";
                    string from=forward?"A":"B";
                    a.Invoke(new Action(()=>{
                        if(lost||Which()!=from){Send(new{kind="denied"});return;}
                        if(forward){b.Show();b.Activate();}
                        else a.Activate();
                        Send(new{kind="switch-ack"});
                    }));
                }else{Send(new{kind="denied"});break;}
            }
        }finally{stopping=true;try{a.BeginInvoke(new Action(()=>a.Close()));}catch{}}
    }
    static Form Window(string which){
        var f=new Form{Text="AD1 metadata fixture "+which,Width=480,Height=260,ShowInTaskbar=true,StartPosition=FormStartPosition.CenterScreen};
        f.Controls.Add(new Button{Left=20,Top=80,Width=300,Height=36,Text="Fixture metadata "+which});
        f.Controls.Add(new TextBox{Left=20,Top=130,Width=300,Text="synthetic-"+which,AccessibleName="Fixture edit "+which});
        return f;
    }
    static int Gui(){
        using(var self=Process.GetCurrentProcess()){pid=self.Id.ToString();born=self.StartTime.ToUniversalTime().Ticks.ToString();}
        Application.EnableVisualStyles();a=Window("A");b=Window("B");
        var start=new Button{Left=20,Top=15,Width=360,Height=42,Text="START EVENT SAFETY (Escape cancels)"};
        a.Controls.Add(start);
        start.Click+=(s,e)=>{if(Which()=="A"&&!armed){armed=true;start.Text="RUNNING - keep Sandbox focused";}};
        var expiry=new System.Windows.Forms.Timer{Interval=240000};expiry.Tick+=(s,e)=>a.Close();
        a.Shown+=(s,e)=>{
            ha=a.Handle;hb=b.Handle;
            expiry.Start();
            new Thread(Commands){IsBackground=true}.Start();
            new Thread(()=>{while(!stopping){if(armed&&Which()=="outside")lost=true;Thread.Sleep(10);}}){IsBackground=true}.Start();
            Send(new{kind="hello",a=ha.ToInt64().ToString(),b=hb.ToInt64().ToString(),pid=pid,born=born});
        };
        a.FormClosed+=(s,e)=>{stopping=true;expiry.Stop();b.Dispose();};
        Application.Run(a);return 0;
    }
    static string Quote(string s){if(s.Contains("\""))throw new Exception("Invalid argument");return "\""+s+"\"";}
    static Process Launch(string exe,string args,bool input){
        var info=new ProcessStartInfo(exe,args);
        info.UseShellExecute=false;info.CreateNoWindow=true;info.RedirectStandardOutput=true;
        info.RedirectStandardInput=input;info.RedirectStandardError=true;
        return Process.Start(info);
    }
    static string Line(Process p){
        var task=p.StandardOutput.ReadLineAsync();
        if(!task.Wait(5000)||task.Result==null)throw new Exception("Handshake failed");
        return task.Result;
    }
    static void Kill(Process p){
        if(p==null)return;
        try{if(!p.HasExited)p.Kill();p.WaitForExit(3000);}catch{}
        p.Dispose();
    }
    static int Parent(string[] args){
        using(var self=Process.GetCurrentProcess())
        using(var worker=Launch(args[1],"--metadata-event "+self.Id,true)){
            // Controller duplicates the pipe write handle before killing us.
            // That prevents ordinary stdin EOF from winning the parent guard race.
            var stream=(FileStream)worker.StandardInput.BaseStream;
            Console.WriteLine(worker.Id+" "+stream.SafeFileHandle.DangerousGetHandle().ToInt64());Console.Out.Flush();
            worker.StandardInput.Write("1\n");worker.StandardInput.Flush();
            string line=Line(worker);
            if(!line.StartsWith("1 ",StringComparison.Ordinal))return 2;
            var proof=json.Deserialize<Dictionary<string,object>>(line.Substring(2));
            if(proof.Count!=11||!Object.Equals(proof["monitorReady"],true)||
                !System.Text.RegularExpressions.Regex.IsMatch(Convert.ToString(proof["monitorGeneration"]),"^[a-f0-9]{32}$")||
                !System.Text.RegularExpressions.Regex.IsMatch(Convert.ToString(proof["foregroundEpoch"]),"^(0|[1-9][0-9]{0,18})$")||!Object.Equals(proof["ok"],true)||!Object.Equals(proof["kind"],"foreground-proof")||
                !Object.Equals(proof["windowId"],args[2])||!Object.Equals(proof["processId"],args[3])||
                !Object.Equals(proof["startedAtTicks"],args[4])||
                !Object.Equals(proof["hostStartedAtTicks"],self.StartTime.ToUniversalTime().Ticks.ToString())||
                !(proof["untrustedControls"] is System.Collections.IList)||((System.Collections.IList)proof["untrustedControls"]).Count!=0)return 3;
            Console.WriteLine("armed");Console.Out.Flush();
            Thread.Sleep(20000);return 4;
        }
    }
    static int ParentTest(string[] args){
        Process parent=null,worker=null;
        IntPtr pipe=IntPtr.Zero,source=IntPtr.Zero;
        try{
            string cmd="parent "+Quote(args[1])+" "+args[2]+" "+args[3]+" "+args[4];
            parent=Launch(Assembly.GetExecutingAssembly().Location,cmd,false);
            var hello=Line(parent).Split(' ');
            if(hello.Length!=2)throw new Exception("Invalid parent handshake");
            worker=Process.GetProcessById(Int32.Parse(hello[0],CultureInfo.InvariantCulture));
            var handle=worker.Handle; // exact process handle retained before death
            source=OpenProcess(0x0040,false,(uint)parent.Id); // PROCESS_DUP_HANDLE
            if(source==IntPtr.Zero||!DuplicateHandle(source,new IntPtr(Int64.Parse(hello[1],CultureInfo.InvariantCulture)),
                GetCurrentProcess(),out pipe,0,false,2)||pipe==IntPtr.Zero)throw new Exception("Pipe ownership unavailable");
            if(Line(parent)!="armed"||worker.HasExited)throw new Exception("Metadata guard not armed");
            parent.Kill();
            if(!parent.WaitForExit(5000)||!worker.WaitForExit(5000)||worker.ExitCode!=91)
                throw new Exception("Metadata parent death not confirmed");
            Console.WriteLine("metadata-parent-death-pass");return 0;
        }catch{return 1;}finally{
            Kill(parent);Kill(worker);
            if(pipe!=IntPtr.Zero)CloseHandle(pipe);
            if(source!=IntPtr.Zero)CloseHandle(source);
        }
    }
    [STAThread] static int Main(string[] args){
        try{
            Console.InputEncoding=new System.Text.UTF8Encoding(false);Console.OutputEncoding=new System.Text.UTF8Encoding(false);
            if(args.Length==0)return Gui();
            if(args.Length==5&&args[0]=="parent")return Parent(args);
            if(args.Length==5&&args[0]=="parent-test")return ParentTest(args);
            return 2;
        }catch{return 1;}
    }
}
