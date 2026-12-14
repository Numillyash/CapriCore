// SPDX-License-Identifier: GPL-3.0-only
// No GUI/UIA/input. Actual parent exit while the worker's main thread is blocked.
using System;
using System.Diagnostics;
using System.Reflection;
using System.Threading;
class ObservationGuardTest {
    static Process Launch(string args){
        var info=new ProcessStartInfo(Assembly.GetExecutingAssembly().Location,args);
        info.UseShellExecute=false;info.CreateNoWindow=true;info.RedirectStandardOutput=true;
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
    static int Main(string[] args){
        if(args.Length==3&&args[0]=="worker"){
            try{ObservationParentGuard.Arm(UInt32.Parse(args[1]),Int64.Parse(args[2]));}
            catch{return 2;}
            Console.WriteLine("armed");Console.Out.Flush();
            // Finite independent safety deadline; still noncooperative during test.
            Thread.Sleep(20000);return 3;
        }
        if(args.Length==1&&args[0]=="parent"){
            using(var self=Process.GetCurrentProcess())
            using(var child=Launch("worker "+self.Id+" "+self.StartTime.ToUniversalTime().Ticks)){
                Console.WriteLine(child.Id);Console.Out.Flush();
                Console.WriteLine(Line(child));Console.Out.Flush();
                Thread.Sleep(20000);
            }
            return 4;
        }
        if(args.Length!=1||args[0]!="selftest")return 5;
        Process parent=null,worker=null,wrong=null;
        try{
            using(var self=Process.GetCurrentProcess()){
                wrong=Launch("worker "+self.Id+" "+(self.StartTime.ToUniversalTime().Ticks+1));
                if(!wrong.WaitForExit(5000)||wrong.ExitCode!=2)throw new Exception("Wrong creation time accepted");
            }
            parent=Launch("parent");
            worker=Process.GetProcessById(Int32.Parse(Line(parent)));
            var handle=worker.Handle; // retain exact process handle before parent death
            if(Line(parent)!="armed"||worker.HasExited)throw new Exception("Guard not armed");
            parent.Kill();
            if(!parent.WaitForExit(5000))throw new Exception("Parent did not exit");
            if(!worker.WaitForExit(5000)||worker.ExitCode!=91)throw new Exception("Worker death unconfirmed");
            Console.WriteLine("parent-guard-selftest-pass");
            return 0;
        }catch(Exception e){Console.Error.WriteLine(e.GetType().Name+": "+e.Message);return 1;}
        finally{Kill(parent);Kill(worker);Kill(wrong);}
    }
}
