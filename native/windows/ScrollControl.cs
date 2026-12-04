using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

class ScrollControl {
  [StructLayout(LayoutKind.Sequential)] struct RECT {public int l,t,r,b;}
  [StructLayout(LayoutKind.Sequential)] struct GUI {public int size,flags;public IntPtr active,focus,capture,menu,move,caret;public RECT rect;}
  [StructLayout(LayoutKind.Sequential)] struct POINT {public int x,y;}
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flags);
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread,ref GUI info);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll",SetLastError=true)] static extern bool PostMessage(IntPtr hwnd,uint message,IntPtr wParam,IntPtr lParam);
  static GUI Focus(){GUI g=new GUI();g.size=Marshal.SizeOf(g);GetGUIThreadInfo(0,ref g);return g;}
  static bool BelongsToWindow(IntPtr candidate,IntPtr window){return candidate!=IntPtr.Zero&&(candidate==window||GetAncestor(candidate,2)==window);}
  static ControlType Role(string role){switch(role){case"List":return ControlType.List;case"Pane":return ControlType.Pane;case"Tree":return ControlType.Tree;case"Document":return ControlType.Document;case"DataGrid":return ControlType.DataGrid;default:throw new Exception("Unsupported native scroll role");}}
  [MTAThread] static int Main(string[] args){
    var json=new JavaScriptSerializer();
    try{
      var p=json.Deserialize<Dictionary<string,object>>(args[0]);
      long window=Convert.ToInt64(p["window_id"]);uint wantedPid=Convert.ToUInt32(p["pid"]),pid;
      string role=(string)p["role"],label=(string)p["label"],direction=(string)p["direction"],by=(string)p["by"];
      int count=Convert.ToInt32(p["amount"]);
      if(count<1||count>10||(by!="line"&&by!="page"))throw new Exception("Invalid scroll amount/granularity");
      bool vertical=direction=="down"||direction=="up";
      if(!vertical&&direction!="left"&&direction!="right")throw new Exception("Invalid direction");
      IntPtr hwnd=new IntPtr(window);GetWindowThreadProcessId(hwnd,out pid);
      if(pid!=wantedPid)throw new Exception("Window process mismatch");
      if(p.ContainsKey("started")&&System.Diagnostics.Process.GetProcessById((int)pid).StartTime.ToUniversalTime().Ticks.ToString()!=(string)p["started"])throw new Exception("Window process identity changed");
      if(IsIconic(hwnd))throw new Exception("WINDOW_MINIMIZED: Native scrolling is not admitted for minimized windows");
      var root=AutomationElement.FromHandle(hwnd);
      var condition=new AndCondition(new PropertyCondition(AutomationElement.NameProperty,label),new PropertyCondition(AutomationElement.ControlTypeProperty,Role(role)));
      var matches=root.FindAll(TreeScope.Descendants,condition);
      if(matches.Count!=1)throw new Exception("The selected scroll control is not unique in the current window");
      var target=matches[0];
      if(target.Current.ProcessId!=wantedPid)throw new Exception("Control process mismatch");
      var foreground=GetForegroundWindow();var focus=Focus();POINT cursor;GetCursorPos(out cursor);
      if(BelongsToWindow(foreground,hwnd)||BelongsToWindow(focus.focus,hwnd))throw new Exception("TARGET_IN_USE: the user currently owns the target window; no scroll was sent");
      bool down=direction=="down"||direction=="right";double before,after;string route,unit="uia-increment";
      object raw;
      if(target.TryGetCurrentPattern(ScrollPattern.Pattern,out raw)){
        var pattern=(ScrollPattern)raw;before=vertical?pattern.Current.VerticalScrollPercent:pattern.Current.HorizontalScrollPercent;
        if(before<0)throw new Exception("Selected control is not scrollable in this direction");
        var amount=by=="page"?(down?ScrollAmount.LargeIncrement:ScrollAmount.LargeDecrement):(down?ScrollAmount.SmallIncrement:ScrollAmount.SmallDecrement);
        // Explorer UIItemsView's ScrollPattern.Scroll activates its window; route only this exact HWND through its scroll message.
        if(target.Current.ClassName=="UIItemsView"){
          IntPtr control=new IntPtr(target.Current.NativeWindowHandle);uint controlPid;GetWindowThreadProcessId(control,out controlPid);
          if(control==IntPtr.Zero||controlPid!=wantedPid)throw new Exception("Native scroll target identity is unproven");
          if(by!="line")throw new Exception("EXPLORER_PAGE_SCROLL_UNSUPPORTED: use line units; Explorer background scrolling uses native wheel notches");
          var bounds=target.Current.BoundingRectangle;
          int x=(int)(bounds.Left+bounds.Width/2),y=(int)(bounds.Top+bounds.Height/2);
          int delta=(vertical?(down?-120:120):(down?120:-120))*count;
          route="explorer-wheel-message";unit="wheel-notch";
          if(!PostMessage(control,vertical?0x20Au:0x20Eu,new IntPtr(delta<<16),new IntPtr((y<<16)|(x&0xffff))))throw new Exception("SCROLL_RESULT_UNKNOWN: could not queue a native wheel message");
          after=before;
          for(int i=0;i<20&&after==before;i++){Thread.Sleep(25);after=vertical?pattern.Current.VerticalScrollPercent:pattern.Current.HorizontalScrollPercent;}
        }else if(target.Current.ClassName.IndexOf("LISTBOX",StringComparison.OrdinalIgnoreCase)>=0){
          IntPtr control=new IntPtr(target.Current.NativeWindowHandle);uint controlPid;GetWindowThreadProcessId(control,out controlPid);
          if(control==IntPtr.Zero||controlPid!=wantedPid)throw new Exception("Native scroll target identity is unproven");
          int step=by=="page"?(down?3:2):(down?1:0);route="listbox-scroll-message";unit="scroll-command";
          for(int i=0;i<count;i++)if(!PostMessage(control,vertical?0x115u:0x114u,new IntPtr(step),IntPtr.Zero))throw new Exception("SCROLL_RESULT_UNKNOWN: could not queue a native scroll message");
          after=before;for(int i=0;i<20&&after==before;i++){Thread.Sleep(25);after=vertical?pattern.Current.VerticalScrollPercent:pattern.Current.HorizontalScrollPercent;}
        }else{
          throw new Exception("SILENT_ROUTE_UNAVAILABLE: this provider has no admitted silent background scroll route");
        }
      }else{
        throw new Exception("No native scroll position or ScrollPattern is available");
      }
      var nextFocus=Focus();POINT nextCursor;GetCursorPos(out nextCursor);
      // User focus/cursor changes elsewhere are allowed; the background target must not acquire them.
      bool preserved=!BelongsToWindow(GetForegroundWindow(),hwnd)&&!BelongsToWindow(nextFocus.focus,hwnd);
      Console.WriteLine(json.Serialize(new{route=route,unit=unit,before=before,after=after,moved=before!=after,targetRemainedBackground=preserved,foregroundUnchanged=foreground==GetForegroundWindow(),focusUnchanged=focus.focus==nextFocus.focus,cursorUnchanged=cursor.x==nextCursor.x&&cursor.y==nextCursor.y,error=preserved?null:"RESULT_UNKNOWN_TARGET_ACQUIRED_FOCUS"}));
      return preserved?0:1;
    }catch(Exception e){Console.WriteLine(json.Serialize(new{error=e.Message}));return 1;}
  }
}
