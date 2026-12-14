// SPDX-License-Identifier: GPL-3.0-only
// Synthetic read-only fixture; no injected input.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;
class AD1ObservationFixture {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr handle);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr handle);
    static readonly object gate=new object();
    static readonly Stopwatch clock=Stopwatch.StartNew();
    static readonly JavaScriptSerializer json=new JavaScriptSerializer();
    static Form form;static Panel content;static IntPtr hwnd;
    static volatile bool armed=false,lost=false,stopping=false;
    static int pid;static string born;static double previous;
    static readonly List<double> heartbeat=new List<double>();
    static void Send(object v){lock(gate){Console.WriteLine(json.Serialize(v));Console.Out.Flush();}}
    static bool Visible(){return hwnd!=IntPtr.Zero&&IsWindowVisible(hwnd)&&!IsIconic(hwnd);}
    static bool Foreground(){return Visible()&&GetForegroundWindow()==hwnd;}
    static void Layout(string size){
        content.SuspendLayout();
        var old=content.Controls.Cast<Control>().ToArray();content.Controls.Clear();foreach(var c in old)c.Dispose();
        int n=size=="small"?4:20;
        for(int i=0;i<n;i++){
            int x=12+(i%4)*156,y=12+(i/4)*63;
            if(i%3==0)content.Controls.Add(new TextBox{Left=x,Top=y,Width=142,Text="fixture-value-"+i,AccessibleName="Fixture edit "+i});
            else content.Controls.Add(new Button{Left=x,Top=y,Width=142,Height=36,Text="Fixture button "+i});
        }
        content.ResumeLayout(true);
    }
    static void Reset(){lock(gate){heartbeat.Clear();previous=clock.Elapsed.TotalMilliseconds;}}
    static object Stats(){
        lock(gate){
            var v=heartbeat.OrderBy(x=>x).ToArray();
            using(var p=Process.GetCurrentProcess())return new{kind="stats",count=v.Length,
                p50=v.Length==0?0:v[(int)Math.Ceiling(v.Length*.5)-1],
                p95=v.Length==0?0:v[(int)Math.Ceiling(v.Length*.95)-1],
                max=v.Length==0?0:v[v.Length-1],saturated=v.Length>=10000,
                cpuMs=p.TotalProcessorTime.TotalMilliseconds,privateBytes=p.PrivateMemorySize64,
                workingSet=p.WorkingSet64,handles=p.HandleCount,threads=p.Threads.Count};
        }
    }
    static void Commands(){
        try{
            string line;while((line=Console.ReadLine())!=null){
                if(line=="stop")break;
                if(line=="check"){
                    bool current=Foreground();if(armed&&!current)lost=true;
                    Send(new{kind="state",armed=armed,lost=lost,visible=Visible(),foreground=current,hwnd=hwnd.ToInt64().ToString(),pid=pid.ToString(),born=born});
                }else if(line=="small"||line=="medium"||line=="reset"||line=="stats"){
                    if(!armed||lost||!Foreground()){lost=true;Send(new{kind="denied"});continue;}
                    string cmd=line;
                    form.Invoke(new Action(()=>{
                        if(lost||!Foreground()){lost=true;Send(new{kind="denied"});return;}
                        if(cmd=="stats")Send(Stats());
                        else{if(cmd!="reset")Layout(cmd);Reset();Send(new{kind="ack",command=cmd});}
                    }));
                }else{Send(new{kind="denied"});break;}
            }
        }catch{}finally{stopping=true;try{form.BeginInvoke(new Action(()=>form.Close()));}catch{}}
    }
    static string startupStage="main-entered";
    static void Startup(string stage,Exception error=null){
        startupStage=stage;
        try{
            File.WriteAllText(@"C:\AD1Output\fixture-startup.json",json.Serialize(new{
                stage=stage,failed=error!=null,errorType=error==null?null:error.GetType().FullName,
                hresult=error==null?(int?)null:error.HResult}),new System.Text.UTF8Encoding(false));
        }catch{}
    }
    [STAThread] static void Main(){
        Startup("main-entered");
        try{Run();}
        catch(Exception error){Startup(startupStage,error);Environment.ExitCode=1;}
    }
    static void Run(){
        Console.InputEncoding=new System.Text.UTF8Encoding(false);Console.OutputEncoding=new System.Text.UTF8Encoding(false);
        Startup("console-ready");
        using(var p=Process.GetCurrentProcess()){pid=p.Id;born=p.StartTime.ToUniversalTime().Ticks.ToString();}
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
        Application.EnableVisualStyles();
        form=new Form{Text="AD1 isolated observation fixture",Width=680,Height=440,ShowInTaskbar=true,WindowState=FormWindowState.Normal,StartPosition=FormStartPosition.CenterScreen};
        var start=new Button{Left=12,Top=12,Width=620,Height=38,Text="START READ-ONLY BASELINE (Escape cancels)"};
        content=new Panel{Left=12,Top=62,Width=640,Height=340};form.Controls.Add(start);form.Controls.Add(content);Layout("small");Startup("form-created");
        var timer=new System.Windows.Forms.Timer{Interval=16};
        timer.Tick+=(s,e)=>{lock(gate){double now=clock.Elapsed.TotalMilliseconds;if(previous>0&&heartbeat.Count<10000)heartbeat.Add(now-previous);previous=now;}};
        var expiry=new System.Windows.Forms.Timer{Interval=420000};expiry.Tick+=(s,e)=>form.Close();
        form.Shown+=(s,e)=>{
            hwnd=form.Handle;Startup("shown");timer.Start();expiry.Start();
            new Thread(Commands){IsBackground=true}.Start();
            new Thread(()=>{while(!stopping){if(armed&&!Foreground())lost=true;Thread.Sleep(10);}}){IsBackground=true}.Start();
            Send(new{kind="hello",hwnd=hwnd.ToInt64().ToString(),pid=pid.ToString(),born=born});Startup("hello-sent");
        };
        start.Click+=(s,e)=>{if(armed||!Foreground())return;start.Text="RUNNING - keep this window focused; Escape cancels";Reset();armed=true;Startup("armed");};
        form.FormClosed+=(s,e)=>{stopping=true;timer.Stop();expiry.Stop();};Application.Run(form);
    }
}
