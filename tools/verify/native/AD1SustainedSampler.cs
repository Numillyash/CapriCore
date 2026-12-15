// SPDX-License-Identifier: GPL-3.0-only
// Test-only, private Sandbox sampler. Only explicit owned PIDs supplied by host.
// Retain handles across child exit to retrieve final cumulative CPU time.
// Memory peaks are sampled, except Windows lifetime peak working set.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;

class AD1ProcessSampler {
    [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr OpenProcess(uint access,bool inherit,uint pid);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetProcessTimes(IntPtr handle,out long creation,out long exit,out long kernel,out long user);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle,uint milliseconds);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [StructLayout(LayoutKind.Sequential)] struct MemoryCounters {
        public uint cb,pageFaultCount;
        public UIntPtr peakWorkingSet,workingSet,quotaPeakPagedPool,quotaPagedPool,quotaPeakNonPagedPool,quotaNonPagedPool,pagefile,peakPagefile,privateUsage;
    }
    [DllImport("psapi.dll",SetLastError=true)] static extern bool GetProcessMemoryInfo(IntPtr handle,out MemoryCounters counters,uint size);
    sealed class Sample {
        public int id;
        public IntPtr handle;
        public double? firstCpu,lastCpu;
        public int cpuSamples,memorySamples;
        public bool exited;
        public ulong? firstPrivate,lastPrivate,peakPrivate,firstWorking,lastWorking,peakWorking,lifetimePeakWorking;
        public void Take(){
            if(handle==IntPtr.Zero||exited)return;
            long created,ended,kernel,user;
            if(GetProcessTimes(handle,out created,out ended,out kernel,out user)){
                double cpu=(kernel+user)/10000.0;
                if(!firstCpu.HasValue)firstCpu=cpu;
                lastCpu=cpu;cpuSamples++;
            }
            if(WaitForSingleObject(handle,0)==0){
                // Read final CPU again after confirmed kernel exit.
                if(GetProcessTimes(handle,out created,out ended,out kernel,out user)){
                    double cpu=(kernel+user)/10000.0;
                    if(!firstCpu.HasValue)firstCpu=cpu;
                    lastCpu=cpu;cpuSamples++;
                }
                exited=true;return;
            }
            MemoryCounters m;
            if(!GetProcessMemoryInfo(handle,out m,(uint)Marshal.SizeOf(typeof(MemoryCounters))))return;
            ulong p=m.privateUsage.ToUInt64(),w=m.workingSet.ToUInt64(),peak=m.peakWorkingSet.ToUInt64();
            if(!firstPrivate.HasValue){firstPrivate=p;firstWorking=w;}
            lastPrivate=p;lastWorking=w;
            peakPrivate=Math.Max(peakPrivate??0,p);peakWorking=Math.Max(peakWorking??0,w);
            lifetimePeakWorking=Math.Max(lifetimePeakWorking??0,peak);
            memorySamples++;
        }
        public object Result(){
            return new {id=id,opened=handle!=IntPtr.Zero,exited=exited,firstCpuMs=firstCpu,lastCpuMs=lastCpu,
                cpuSamples=cpuSamples,memorySamples=memorySamples,firstPrivateBytes=firstPrivate,lastPrivateBytes=lastPrivate,
                sampledPeakPrivateBytes=peakPrivate,firstWorkingSetBytes=firstWorking,lastWorkingSetBytes=lastWorking,
                sampledPeakWorkingSetBytes=peakWorking,lifetimePeakWorkingSetBytes=lifetimePeakWorking};
        }
        public void Close(){if(handle!=IntPtr.Zero){CloseHandle(handle);handle=IntPtr.Zero;}}
    }
    static readonly object gate=new object();
    static readonly List<Sample> samples=new List<Sample>();
    static volatile bool stopping;
    static readonly JavaScriptSerializer json=new JavaScriptSerializer(){MaxJsonLength=262144,RecursionLimit=12};
    static void Send(object v){Console.WriteLine(json.Serialize(v));Console.Out.Flush();}
    static void Poll(){while(!stopping){lock(gate){foreach(var s in samples)s.Take();}Thread.Sleep(50);}}
    static int Main(){
        try{
            Console.InputEncoding=new System.Text.UTF8Encoding(false);Console.OutputEncoding=new System.Text.UTF8Encoding(false);
            new Thread(Poll){IsBackground=true}.Start();Send(new{kind="ready",intervalMs=50});
            string line;
            while((line=Console.ReadLine())!=null){
                if(line=="stop")break;
                if(line=="flush"||line=="snapshot"){
                    lock(gate){
                        var result=new List<object>();
                        foreach(var s in samples){s.Take();result.Add(s.Result());if(line=="flush")s.Close();}
                        if(line=="flush")samples.Clear();Send(new{kind="samples",rows=result});
                    }
                    continue;
                }
                var parts=line.Split(' ');int id;uint pid;
                if(line.Length>80||parts.Length!=3||parts[0]!="add"||
                    !Int32.TryParse(parts[1],out id)||id<=0||!UInt32.TryParse(parts[2],out pid)||pid==0)return 2;
                lock(gate){
                    if(samples.Count>=96||samples.Exists(existing=>existing.id==id))return 2;
                    var entry=new Sample{id=id,handle=OpenProcess(0x00100410,false,pid)};
                    samples.Add(entry);entry.Take();
                }
            }
            return 0;
        }catch{return 1;}finally{
            stopping=true;lock(gate){foreach(var s in samples)s.Close();samples.Clear();}
        }
    }
}
