// SPDX-License-Identifier: GPL-3.0-only
// Foreground events only. No UIA, text, input or window activation.
// All callback state and proof work run on the installing thread.
using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Globalization;
internal sealed class ObservationForegroundMonitor : IDisposable {
    delegate void Callback(IntPtr hook,uint ev,IntPtr hwnd,int obj,int child,uint tid,uint time);
    [StructLayout(LayoutKind.Sequential)] struct Message {
        public IntPtr hwnd;public uint message;public UIntPtr wParam;public IntPtr lParam;
        public uint time;public int x,y;public uint reserved;
    }
    [DllImport("user32.dll",SetLastError=true)] static extern IntPtr SetWinEventHook(uint min,uint max,IntPtr module,Callback callback,uint pid,uint tid,uint flags);
    [DllImport("user32.dll",SetLastError=true)] static extern bool UnhookWinEvent(IntPtr hook);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll",SetLastError=true)] static extern int GetMessage(out Message msg,IntPtr hwnd,uint min,uint max);
    [DllImport("user32.dll")] static extern bool PeekMessage(out Message msg,IntPtr hwnd,uint min,uint max,uint remove);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref Message msg);
    [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref Message msg);
    [DllImport("user32.dll",SetLastError=true)] static extern bool PostThreadMessage(uint tid,uint msg,UIntPtr w,IntPtr l);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("kernel32.dll")] static extern ulong GetTickCount64();
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process,uint code);
    const uint Work=0x8001,Stop=0x8002;
    readonly AutoResetEvent ready=new AutoResetEvent(false),done=new AutoResetEvent(false);
    readonly object gate=new object();
    readonly Thread thread;
    readonly string generation=Guid.NewGuid().ToString("N");
    uint tid,maxLag;
    long epoch;
    IntPtr last;
    Action pending;
    Exception failure;
    bool stopped,disposed;
    volatile bool stopRequested;
    static void Fatal(){TerminateProcess(GetCurrentProcess(),92);Environment.FailFast("Foreground monitor failed");}
    internal ObservationForegroundMonitor(){
        thread=new Thread(Pump);thread.IsBackground=true;thread.SetApartmentState(ApartmentState.STA);thread.Start();
        if(!ready.WaitOne(2000)||!thread.IsAlive)Fatal();
    }
    void Pump(){
        IntPtr hook=IntPtr.Zero;
        Callback callback=delegate(IntPtr h,uint ev,IntPtr hwnd,int obj,int child,uint eventThread,uint at){
            try{
                if(ev!=3||epoch==Int64.MaxValue)Fatal();
                uint lag=unchecked((uint)GetTickCount64()-at);
                // AD-0 used a 60s invalid timestamp bound, not a delivery guarantee.
                if(lag>60000)Fatal();
                maxLag=Math.Max(maxLag,lag);last=hwnd;epoch++;
            }catch{Fatal();}
        };
        try{
            tid=GetCurrentThreadId();Message msg;
            PeekMessage(out msg,IntPtr.Zero,0,0,0); // create thread queue
            hook=SetWinEventHook(3,3,IntPtr.Zero,callback,0,0,0); // OUTOFCONTEXT
            if(hook==IntPtr.Zero)Fatal();
            last=GetForegroundWindow();ready.Set();
            for(;;){
                int result=GetMessage(out msg,IntPtr.Zero,0,0);
                if(result<=0)Fatal();
                if(msg.hwnd==IntPtr.Zero&&msg.message==Stop){if(!stopRequested)Fatal();stopped=true;break;}
                if(msg.hwnd==IntPtr.Zero&&msg.message==Work){
                    Action action;
                    lock(gate){action=pending;pending=null;}
                    if(action==null)Fatal();
                    try{action();}catch(Exception e){failure=e;}
                    done.Set();
                }else{TranslateMessage(ref msg);DispatchMessage(ref msg);}
            }
        }catch{Fatal();}
        finally{
            if(hook!=IntPtr.Zero&&!UnhookWinEvent(hook))Fatal();
            GC.KeepAlive(callback);
            if(!stopped)Fatal();
        }
    }
    // One outstanding request. Posting to the pump is a rendezvous, NOT a
    // WinEvent delivery fence. Two rendezvous per proof catch delivered drift.
    internal void Invoke(Action action){
        if(disposed||!thread.IsAlive||action==null)Fatal();
        lock(gate){if(pending!=null)Fatal();failure=null;pending=action;}
        if(!PostThreadMessage(tid,Work,UIntPtr.Zero,IntPtr.Zero)||!done.WaitOne(2000)||!thread.IsAlive)Fatal();
        if(failure!=null)throw new InvalidOperationException("Foreground sample failed",failure);
    }
    internal long Check(IntPtr hwnd){
        if(GetCurrentThreadId()!=tid||hwnd==IntPtr.Zero||last!=hwnd||GetForegroundWindow()!=hwnd)
            throw new InvalidOperationException("Foreground event state inconsistent");
        return epoch;
    }
    internal string Generation {get{return generation;}}
    internal uint MaxCallbackLag {get{return maxLag;}}
    public void Dispose(){
        if(disposed)return;disposed=true;stopRequested=true;
        if(!PostThreadMessage(tid,Stop,UIntPtr.Zero,IntPtr.Zero)||!thread.Join(2000)||!stopped)Fatal();
        ready.Dispose();done.Dispose();
    }
}
