// SPDX-License-Identifier: GPL-3.0-only
// Narrow read-only direct-child WinForms proof. No names, values, actions or retained COM objects.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Automation;

internal static class ObservationL2 {
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd,StringBuilder name,int max);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
    internal static bool Enabled;
    static readonly Dictionary<string,string> evidence=new Dictionary<string,string>(StringComparer.Ordinal);
    static bool failed;
    const int MaxEvidence=16,MaxChildren=128,MaxMs=1000;
    sealed class Capture {
        internal string Runtime,Automation,Digest;
        internal Rect Bounds;
        internal bool? ValueIsReadOnly;
    }
    static string Runtime(AutomationElement e){
        if(e==null)return null;
        int[] id=e.GetRuntimeId();
        if(id==null||id.Length==0||id.Length>32)return null;
        return String.Join(".",id.Select(n=>n.ToString(CultureInfo.InvariantCulture)).ToArray());
    }
    internal static bool ValidRuntime(string id){
        return id!=null&&id.Length<=352&&Regex.IsMatch(id,@"^-?(0|[1-9][0-9]{0,9})(\.-?(0|[1-9][0-9]{0,9})){0,31}$");
    }
    internal static bool ValidDigest(string id){
        return id!=null&&id.Length==64&&Regex.IsMatch(id,@"^[a-f0-9]{64}$");
    }
    static bool Finite(double x){return !Double.IsNaN(x)&&!Double.IsInfinity(x);}
    static bool ValidBox(Rect r){
        return !r.IsEmpty&&Finite(r.X)&&Finite(r.Y)&&Finite(r.Width)&&Finite(r.Height)&&r.Width>0&&r.Height>0;
    }
    static bool Root(AutomationElement root,IntPtr hwnd,uint pid){
        var name=new StringBuilder(128);
        if(GetClassName(hwnd,name,name.Capacity)==0||!name.ToString().StartsWith("WindowsForms10.",StringComparison.Ordinal))return false;
        if(root==null)return false;
        var c=root.Current;
        return c.ProcessId==(int)pid&&c.NativeWindowHandle==unchecked((int)hwnd.ToInt64())&&c.ControlType==ControlType.Window&&
            !c.IsOffscreen&&c.IsEnabled&&ValidBox(c.BoundingRectangle)&&ValidRuntime(Runtime(root));
    }
    static Capture ReadIdentity(AutomationElement e,AutomationElement root,uint pid,bool edit){
        var c=e.Current;
        var runtime=Runtime(e);var rootId=Runtime(root);
        var parent=TreeWalker.ControlViewWalker.GetParent(e);
        if(c.ProcessId!=(int)pid||c.ControlType!=(edit?ControlType.Edit:ControlType.Button)||!ValidRuntime(runtime)||
            !ValidRuntime(rootId)||Runtime(parent)!=rootId||c.NativeWindowHandle==0||
            String.IsNullOrEmpty(c.AutomationId)||c.AutomationId.Length>256)return null;
        var handle=new IntPtr(c.NativeWindowHandle);uint handlePid;
        if(!IsWindow(handle)||GetWindowThreadProcessId(handle,out handlePid)==0||handlePid!=pid)return null;
        var box=c.BoundingRectangle;
        if(c.IsPassword||c.IsOffscreen||!c.IsEnabled||!ValidBox(box)||!root.Current.BoundingRectangle.Contains(box))return null;
        object pattern;bool? valueIsReadOnly=null;
        if(edit){
            if(!e.TryGetCurrentPattern(ValuePattern.Pattern,out pattern))return null;
            // Do not access Current.Value or invoke any pattern method.
            valueIsReadOnly=((ValuePattern)pattern).Current.IsReadOnly;
        }else if(!e.TryGetCurrentPattern(InvokePattern.Pattern,out pattern))return null;
        // Length-prefixed UTF-16 code units (no normalization, no lossy text encoding).
        // Digest is an internal identity comparison, not a capability or secret.
        var automation=c.AutomationId;
        string digest;
        using(var bytes=new MemoryStream()){
            using(var writer=new BinaryWriter(bytes,Encoding.UTF8,true)){
                foreach(var field in new[]{runtime,rootId,automation,c.ControlType.Id.ToString(CultureInfo.InvariantCulture),
                    c.ProcessId.ToString(CultureInfo.InvariantCulture),c.NativeWindowHandle.ToString(CultureInfo.InvariantCulture),edit?"value":"invoke"}){
                    writer.Write(field.Length);foreach(char ch in field)writer.Write((ushort)ch);
                }
            }
            using(var sha=SHA256.Create())digest=BitConverter.ToString(sha.ComputeHash(bytes.ToArray())).Replace("-","").ToLowerInvariant();
        }
        return new Capture{Runtime=runtime,Automation=automation,Digest=digest,Bounds=box,ValueIsReadOnly=valueIsReadOnly};
    }
    internal static void Reset(){evidence.Clear();failed=false;}
    internal static void Record(AutomationElement e,AutomationElement root,Dictionary<string,object> control,IntPtr hwnd,uint pid){
        if(!Enabled||failed||evidence.Count>=MaxEvidence)return;
        try{
            bool edit=Object.Equals(control["type"],"ControlType.Edit");
            if((!edit&&!Object.Equals(control["type"],"ControlType.Button"))||control.ContainsKey("surface")||!Root(root,hwnd,pid))return;
            var target=ReadIdentity(e,root,pid,edit);
            if(target==null||!Object.Equals(control["id"],target.Runtime))return;
            // Only already-selected L3 controls are eligible. Require the
            // fresh state to agree with the L3 editable projection.
            if(edit&&(!target.ValueIsReadOnly.HasValue||
                !Object.Equals(control["editable"],!target.ValueIsReadOnly.Value)))return;
            object rawBounds;
            if(!control.TryGetValue("bounds",out rawBounds))return;
            var b=rawBounds as Dictionary<string,object>;
            if(b==null||target.Bounds.X!=Convert.ToDouble(b["x"])||target.Bounds.Y!=Convert.ToDouble(b["y"])||
                target.Bounds.Width!=Convert.ToDouble(b["width"])||target.Bounds.Height!=Convert.ToDouble(b["height"]))return;
            if(evidence.ContainsKey(target.Runtime)){failed=true;evidence.Clear();return;}
            evidence.Add(target.Runtime,target.Digest);
        }catch{failed=true;evidence.Clear();}
    }
    internal static object Attach(object raw){
        var result=(Dictionary<string,object>)raw;
        var controls=(Dictionary<string,object>[])result["untrustedControls"];
        var list=new List<Dictionary<string,object>>();
        if(!failed&&Object.Equals(result["controlsTruncated"],false)){
            foreach(var pair in evidence){
                if(controls.Count(c=>Object.Equals(c["id"],pair.Key))!=1)continue;
                list.Add(new Dictionary<string,object>{{"runtimeId",pair.Key},{"digest",pair.Value}});
            }
        }
        result.Add("l2Evidence",list.ToArray());return result;
    }
    static void Check(Stopwatch timer){if(timer.ElapsedMilliseconds>=MaxMs)throw new TimeoutException();}
    static string Find(IntPtr hwnd,uint pid,string runtime,string digest,bool edit,out bool? valueIsReadOnly){
        valueIsReadOnly=null;
        var timer=Stopwatch.StartNew();
        var root=AutomationElement.FromHandle(hwnd);
        if(!Root(root,hwnd,pid))return "unsupported";
        var walker=TreeWalker.ControlViewWalker;
        var children=new List<AutomationElement>();AutomationElement match=null;
        for(var e=walker.GetFirstChild(root);e!=null;e=walker.GetNextSibling(e)){
            Check(timer);
            if(children.Count>=MaxChildren)return "unsupported";
            children.Add(e);
            if(Runtime(e)==runtime){if(match!=null)return "ambiguous";match=e;}
        }
        Check(timer);
        if(match==null)return "missing";
        var first=ReadIdentity(match,root,pid,edit);
        if(first==null)return "unavailable";
        if(first.Digest!=digest)return "identity-mismatch";
        // Uniqueness is scoped to the current direct ControlView children,
        // including unavailable or different-type siblings. Never use Name.
        int count=0;
        foreach(var e in children){Check(timer);if(e.Current.AutomationId==first.Automation)count++;}
        if(count!=1)return count==0?"missing":"ambiguous";
        var second=ReadIdentity(match,root,pid,edit);
        Check(timer);
        if(second==null||second.Digest!=digest)return "identity-mismatch";
        if(edit){
            if(!first.ValueIsReadOnly.HasValue||!second.ValueIsReadOnly.HasValue)return "unavailable";
            if(first.ValueIsReadOnly!=second.ValueIsReadOnly)return "state-changed";
            valueIsReadOnly=second.ValueIsReadOnly;
        }
        return "matched";
    }
    internal static object Read(IntPtr hwnd,uint pid,long born,string runtime,string digest,bool edit){
        string status;bool? valueIsReadOnly=null;
        try{status=Find(hwnd,pid,runtime,digest,edit,out valueIsReadOnly);}
        catch(ElementNotAvailableException){status="unavailable";}
        catch(COMException){status="provider-error";}
        catch(TimeoutException){status="budget";}
        catch(InvalidOperationException){status="provider-error";}
        var result=new Dictionary<string,object>{{"ok",true},{"kind",edit?"l2-edit":"l2-button"},{"windowId",hwnd.ToInt64().ToString()},
            {"processId",pid.ToString()},{"startedAtTicks",born.ToString()},{"untrustedControls",new object[0]},
            {"status",status}};
        if(edit&&status=="matched"){
            if(!valueIsReadOnly.HasValue)throw new InvalidOperationException();
            result.Add("valueIsReadOnly",valueIsReadOnly.Value);
        }
        return result;
    }
}
