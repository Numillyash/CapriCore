// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

// Independent of the STA/UIA thread. Retain the exact host handle until exit.
internal static class ObservationParentGuard {
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern IntPtr OpenProcess(uint access,bool inherit,uint pid);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetProcessTimes(IntPtr handle,out System.Runtime.InteropServices.ComTypes.FILETIME creation,
        out System.Runtime.InteropServices.ComTypes.FILETIME exit,out System.Runtime.InteropServices.ComTypes.FILETIME kernel,
        out System.Runtime.InteropServices.ComTypes.FILETIME user);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern uint WaitForSingleObject(IntPtr handle,uint milliseconds);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool TerminateProcess(IntPtr process,uint code);
    static int armed;
    internal static void Arm(uint pid,long born){
        if(pid==0||pid==(uint)Process.GetCurrentProcess().Id||born<=0||
            Interlocked.CompareExchange(ref armed,1,0)!=0)
            throw new InvalidOperationException("Parent guard unavailable");
        IntPtr handle=OpenProcess(0x00101000,false,pid);
        if(handle==IntPtr.Zero)throw new InvalidOperationException("Parent guard unavailable");
        try{
            System.Runtime.InteropServices.ComTypes.FILETIME creation,exit,kernel,user;
            if(!GetProcessTimes(handle,out creation,out exit,out kernel,out user))
                throw new InvalidOperationException("Parent guard unavailable");
            long filetime=((long)(uint)creation.dwHighDateTime<<32)|(uint)creation.dwLowDateTime;
            if(DateTime.FromFileTimeUtc(filetime).Ticks!=born||WaitForSingleObject(handle,0)!=258)
                throw new InvalidOperationException("Parent identity unavailable");
            IntPtr owned=handle;
            var watcher=new Thread(delegate(){
                WaitForSingleObject(owned,0xffffffff);
                // Failed waits are fatal too. Do not wait for CLR/STA teardown.
                TerminateProcess(GetCurrentProcess(),91);
                Environment.FailFast("Observation parent guard failed to terminate");
            });
            watcher.IsBackground=true;
            watcher.Start();
            handle=IntPtr.Zero;
        }finally{if(handle!=IntPtr.Zero)CloseHandle(handle);}
    }
}
