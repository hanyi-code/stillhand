using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

class StillhandDesktop {
 [StructLayout(LayoutKind.Sequential)] struct RECT {public int left,top,right,bottom;}
 [StructLayout(LayoutKind.Sequential)] struct POINT {public int x,y;}
 [StructLayout(LayoutKind.Sequential)] struct GUI {public int size,flags;public IntPtr active,focus,capture,menu,move,caret;public RECT rect;}
 [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT {public ushort key,scan;public uint flags,time;public IntPtr extra;}
 [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT {public int x,y;public uint data,flags,time;public IntPtr extra;}
 [StructLayout(LayoutKind.Explicit)] struct UNION {[FieldOffset(0)]public KEYBDINPUT keyboard;[FieldOffset(0)]public MOUSEINPUT mouse;}
 [StructLayout(LayoutKind.Sequential)] struct INPUT {public uint type;public UNION data;}
 delegate bool EnumWindow(IntPtr h,IntPtr p);
 [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindow callback,IntPtr p);
 [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent,EnumWindow callback,IntPtr p);
 [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr h,ref POINT point);
 [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out RECT rect);
 [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out RECT rect);
 [DllImport("user32.dll",EntryPoint="GetWindowLongW")] static extern int GetWindowStyle(IntPtr h,int index);
 [DllImport("user32.dll",EntryPoint="SendMessageTimeoutW",SetLastError=true)] static extern IntPtr SendNativeMessage(IntPtr h,uint message,IntPtr w,IntPtr l,uint flags,uint timeout,out IntPtr result);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder text,int length);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder text,int length);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,uint flags);
 [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);
 [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
 [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread,ref GUI info);
 [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int command);
 [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
 [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint count,INPUT[] input,int size);
 [DllImport("user32.dll",SetLastError=true)] static extern bool PostMessage(IntPtr h,uint message,IntPtr w,IntPtr l);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr SendMessageTimeout(IntPtr h,uint message,IntPtr w,string text,uint flags,uint timeout,out IntPtr result);
 class Refusal:Exception {public string code;public Refusal(string c,string message):base(message){code=c;}}
 class Saved {public AutomationElement element;public IntPtr root;public int pid;public string started;}
 static readonly JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=8*1024*1024};
 static readonly Dictionary<string,Saved> handles=new Dictionary<string,Saved>();
 static long snapshot;
 static IntPtr pendingBackgroundRoot;
 static string Text(Dictionary<string,object> p,string name,string fallback=""){object v;return p.TryGetValue(name,out v)?Convert.ToString(v):fallback;}
 static int Number(Dictionary<string,object> p,string name,int fallback=0){object v;return p.TryGetValue(name,out v)?Convert.ToInt32(v):fallback;}
 static Dictionary<string,object> Map(object value){return (Dictionary<string,object>)value;}
 static void Refuse(string code,string message){throw new Refusal(code,message);}
 static IntPtr Root(IntPtr h){return GetAncestor(h,2);}
 static IntPtr Window(Dictionary<string,object> p){
  object raw;if(!p.TryGetValue("window_id",out raw))throw new Refusal("TARGET_REQUIRED","Exact native window required");
  var h=new IntPtr(Convert.ToInt64(raw));uint pid;GetWindowThreadProcessId(h,out pid);
  if(!IsWindow(h)||pid!=Number(p,"pid")||Root(h)!=h)Refuse("TARGET_MISMATCH","Window identity changed");if(p.ContainsKey("expected_started")&&Text(p,"expected_started")!=Started((int)pid))Refuse("TARGET_CHANGED","Approved process identity changed");return h;
 }
 static string Started(int pid){return Process.GetProcessById(pid).StartTime.ToUniversalTime().Ticks.ToString();}
 static object Describe(Dictionary<string,object> p){var h=Window(p);var process=Process.GetProcessById(Number(p,"pid"));return new{pid=process.Id,window_id=h.ToInt64(),started=Started(process.Id),name=process.ProcessName,path=process.MainModule.FileName};}
 static string Title(IntPtr h){var text=new StringBuilder(2048);GetWindowText(h,text,text.Capacity);return text.ToString();}
 static object WindowStatus(Dictionary<string,object> p){
  var h=new IntPtr(Convert.ToInt64(p["window_id"]));int pid=Number(p,"pid");
  if(!IsWindow(h))return new{pid=pid,window_id=h.ToInt64(),exists=false};
  Window(p);return new{pid=pid,window_id=h.ToInt64(),exists=true,started=Started(pid),title=Title(h),minimized=IsIconic(h),visible=IsWindowVisible(h)};
 }
 static object CloseWindow(Dictionary<string,object> p){
  var h=Window(p);if(!p.ContainsKey("expected_started")||!p.ContainsKey("expected_title"))Refuse("TARGET_REQUIRED","A fresh discovered window identity is required");
  if(Text(p,"expected_title")!=Title(h))Refuse("TARGET_CHANGED","Window title changed before close");
  handles.Clear();if(!PostMessage(h,0x0010,IntPtr.Zero,IntPtr.Zero))Refuse("CLOSE_UNAVAILABLE","The system refused the window close request");
  return new{close_requested=true,route="wm_close"};
 }
 static object Windows(){
  var windows=new List<object>();EnumWindows((h,p)=>{try{if(!IsWindowVisible(h))return true;var title=new StringBuilder(2048);GetWindowText(h,title,title.Capacity);if(title.Length==0)return true;uint pid;GetWindowThreadProcessId(h,out pid);RECT r;GetWindowRect(h,out r);windows.Add(new{pid=pid,window_id=h.ToInt64(),started=Started((int)pid),title=title.ToString(),minimized=IsIconic(h),app_name=Process.GetProcessById((int)pid).ProcessName,bounds=new{x=r.left,y=r.top,width=r.right-r.left,height=r.bottom-r.top}});}catch{}return true;},IntPtr.Zero);return new{windows=windows};
 }
 static object Cached(AutomationElement e,AutomationProperty property,object fallback){var value=e.GetCachedPropertyValue(property,true);return value==AutomationElement.NotSupported?fallback:value;}
 static bool Flag(AutomationElement e,AutomationProperty property){return (bool)Cached(e,property,false);}
 static string Role(AutomationElement e){return ((ControlType)Cached(e,AutomationElement.ControlTypeProperty,ControlType.Custom)).ProgrammaticName.Replace("ControlType.","");}
 static CacheRequest SnapshotCache(){var cache=new CacheRequest();cache.TreeScope=TreeScope.Element;
  foreach(var property in new[]{AutomationElement.NameProperty,AutomationElement.ControlTypeProperty,AutomationElement.BoundingRectangleProperty,AutomationElement.IsEnabledProperty,AutomationElement.IsOffscreenProperty,AutomationElement.IsPasswordProperty,AutomationElement.HasKeyboardFocusProperty,AutomationElement.IsValuePatternAvailableProperty,AutomationElement.IsInvokePatternAvailableProperty,AutomationElement.IsSelectionItemPatternAvailableProperty,AutomationElement.IsScrollPatternAvailableProperty,AutomationElement.IsTogglePatternAvailableProperty,AutomationElement.IsExpandCollapsePatternAvailableProperty,ValuePattern.ValueProperty,SelectionItemPattern.IsSelectedProperty})cache.Add(property);
  return cache;
 }
 static Dictionary<string,object> SnapshotRow(AutomationElement e,int i,string token){
    string role=Role(e);var actions=new List<string>();
    if(Flag(e,AutomationElement.IsInvokePatternAvailableProperty))actions.Add("invoke");
    if(Flag(e,AutomationElement.IsSelectionItemPatternAvailableProperty)||Flag(e,AutomationElement.IsTogglePatternAvailableProperty)||Flag(e,AutomationElement.IsExpandCollapsePatternAvailableProperty))actions.Add("press");
    if(Flag(e,AutomationElement.IsValuePatternAvailableProperty))actions.Add("set_value");
    if(Flag(e,AutomationElement.IsScrollPatternAvailableProperty))actions.Add("scroll");
    if(role=="Edit"||role=="Text"||role=="Document")actions.Add("text");
    var item=new Dictionary<string,object>{{"element_index",i},{"element_token",token},{"role",role},{"label",Cached(e,AutomationElement.NameProperty,"")},{"enabled",Flag(e,AutomationElement.IsEnabledProperty)},{"offscreen",Flag(e,AutomationElement.IsOffscreenProperty)},{"focused",Flag(e,AutomationElement.HasKeyboardFocusProperty)},{"actions",actions}};
    var frame=(System.Windows.Rect)Cached(e,AutomationElement.BoundingRectangleProperty,System.Windows.Rect.Empty);if(!frame.IsEmpty)item["frame"]=new{x=frame.X,y=frame.Y,w=frame.Width,h=frame.Height};
    if(Flag(e,AutomationElement.IsValuePatternAvailableProperty)&&!Flag(e,AutomationElement.IsPasswordProperty))item["value"]=Cached(e,ValuePattern.ValueProperty,"");
    if(Flag(e,AutomationElement.IsSelectionItemPatternAvailableProperty))item["selected"]=Cached(e,SelectionItemPattern.IsSelectedProperty,false);
    return item;
 }
 static object Observe(Dictionary<string,object> p,bool targeted=false){
  var clock=Stopwatch.StartNew();var hwnd=Window(p);int pid=Number(p,"pid");
  if(IsIconic(hwnd)){handles.Clear();return new{pid=pid,window_id=hwnd.ToInt64(),snapshot_id="native-"+(++snapshot),scope="window",elements=new object[0],elements_complete=false,truncated=false,minimized=true};}
  object screenshot;if(p.TryGetValue("include_screenshot",out screenshot)&&(bool)screenshot)Refuse("SCREENSHOT_UNAVAILABLE","This native adapter currently provides structured accessibility observations");
  var root=AutomationElement.FromHandle(hwnd);var cache=SnapshotCache();
  Dictionary<string,object> selector=null;Condition condition=Automation.ControlViewCondition;
  if(targeted){
   object value;if(!p.TryGetValue("selector_scope",out value)||(selector=value as Dictionary<string,object>)==null)Refuse("SELECTOR_ARGUMENTS","Exact selector scope is required");
   var field=typeof(ControlType).GetField(Text(selector,"role"));var control=field==null?null:field.GetValue(null) as ControlType;if(control==null)Refuse("SELECTOR_ARGUMENTS","Unknown control role");
   condition=new AndCondition(condition,new PropertyCondition(AutomationElement.NameProperty,Text(selector,"label")),new PropertyCondition(AutomationElement.ControlTypeProperty,control));
  }
  AutomationElementCollection all;using(cache.Activate())all=root.FindAll(TreeScope.Descendants,condition);
  handles.Clear();string sid="native-"+(++snapshot).ToString();string started=Started(pid);int maximum=Math.Min(500,Math.Max(1,Number(p,"max_elements",500)));var elements=new List<Dictionary<string,object>>();
  for(int i=0;i<all.Count&&i<maximum;i++){
   var e=all[i];try{
    string token=sid+":"+i;var item=SnapshotRow(e,i,token);
    elements.Add(item);handles[token]=new Saved{element=e,root=hwnd,pid=pid,started=started};
   }catch(ElementNotAvailableException){}
  }
  if(pendingBackgroundRoot==hwnd){pendingBackgroundRoot=IntPtr.Zero;BackgroundFocusCheck(hwnd,true);}
  return new{pid=pid,window_id=hwnd.ToInt64(),snapshot_id=sid,scope=targeted?"selector":"window",elements=elements,selector_scope=selector,elements_complete=all.Count<=maximum,truncated=all.Count>maximum,timing=new{read_ms=clock.ElapsedMilliseconds,scanned=all.Count,returned=elements.Count}};
 }
 static object ReadControl(Dictionary<string,object> p){
  var clock=Stopwatch.StartNew();var root=Window(p);int pid=Number(p,"pid");string source=Text(p,"element_token");Saved saved;
  if(!handles.TryGetValue(source,out saved)||saved.root!=root||saved.pid!=pid||saved.started!=Started(pid))Refuse("STALE_OBSERVATION","Observe the exact window again");
  if(IsIconic(root))return Observe(p);
  try{
   var cache=SnapshotCache();cache.Add(AutomationElement.NativeWindowHandleProperty);var element=saved.element.GetUpdatedCache(cache);
   var child=new IntPtr((int)Cached(element,AutomationElement.NativeWindowHandleProperty,0));bool belongs=child!=IntPtr.Zero&&Root(child)==root;
   if(!belongs){var expected=AutomationElement.FromHandle(root);var current=element;for(int i=0;i<64&&current!=null;i++){if(current.Equals(expected)){belongs=true;break;}current=TreeWalker.RawViewWalker.GetParent(current);}}
   if(!belongs)return Observe(p);Window(p);
   string sid="native-"+(++snapshot).ToString(),token=sid+":0";var item=SnapshotRow(element,0,token);
   handles.Clear();handles[token]=new Saved{element=element,root=root,pid=pid,started=saved.started};
   if(pendingBackgroundRoot==root){pendingBackgroundRoot=IntPtr.Zero;BackgroundFocusCheck(root,true);}
   return new{pid=pid,window_id=root.ToInt64(),snapshot_id=sid,scope="control",source_element_token=source,elements=new[]{item},elements_complete=false,truncated=false,timing=new{read_ms=clock.ElapsedMilliseconds,scanned=1,returned=1}};
  }catch(ElementNotAvailableException){return Observe(p);}
 }
 static AutomationElement Element(Dictionary<string,object> p,IntPtr root){
  Saved saved;if(!handles.TryGetValue(Text(p,"element_token"),out saved)||saved.root!=root||saved.pid!=Number(p,"pid")||saved.started!=Started(saved.pid))throw new Refusal("STALE_OBSERVATION","Observe the exact window again");
  var cache=new CacheRequest();cache.TreeScope=TreeScope.Element;
  foreach(var property in new[]{AutomationElement.IsEnabledProperty,AutomationElement.IsOffscreenProperty,AutomationElement.NativeWindowHandleProperty,AutomationElement.ControlTypeProperty,AutomationElement.BoundingRectangleProperty,AutomationElement.NameProperty})cache.Add(property);
  var element=saved.element.GetUpdatedCache(cache);
  if(!Flag(element,AutomationElement.IsEnabledProperty))Refuse("ELEMENT_UNAVAILABLE","Control is disabled");
  if(Flag(element,AutomationElement.IsOffscreenProperty))Refuse("ELEMENT_OFFSCREEN","Control is outside the current viewport; scroll or select its tab first");
  var child=new IntPtr((int)Cached(element,AutomationElement.NativeWindowHandleProperty,0));if(child!=IntPtr.Zero&&Root(child)==root)return element;
  var rootElement=AutomationElement.FromHandle(root);var current=element;for(int i=0;i<64&&current!=null;i++){if(current.Equals(rootElement))return element;current=TreeWalker.RawViewWalker.GetParent(current);}throw new Refusal("TARGET_CHANGED","Control is no longer inside the selected window");
 }
 static void BackgroundFocusCheck(IntPtr root,bool wasBackground){if(wasBackground&&Root(GetForegroundWindow())==root)throw new Exception("INPUT_RESULT_UNKNOWN: background target acquired foreground; inspect before further input");}
 static string ClassName(IntPtr h){var text=new StringBuilder(256);GetClassName(h,text,text.Capacity);return text.ToString();}
 static void ChromeClick(IntPtr root,AutomationElement element){
  var bounds=(System.Windows.Rect)Cached(element,AutomationElement.BoundingRectangleProperty,System.Windows.Rect.Empty);if(bounds.IsEmpty||bounds.Width<=0||bounds.Height<=0)Refuse("CLICK_UNSUPPORTED","The control has no click bounds");
  var point=new POINT{x=(int)(bounds.Left+bounds.Width/2),y=(int)(bounds.Top+bounds.Height/2)};var candidates=new List<IntPtr>();
  EnumChildWindows(root,(h,p)=>{RECT rect;if(IsWindowVisible(h)&&ClassName(h)=="Chrome_RenderWidgetHostHWND"&&GetWindowRect(h,out rect)&&point.x>=rect.left&&point.x<rect.right&&point.y>=rect.top&&point.y<rect.bottom)candidates.Add(h);return true;},IntPtr.Zero);
  if(candidates.Count!=1)Refuse("CLICK_UNSUPPORTED","No unique Chrome rendering HWND owns this control; use an authorized keyboard action");
  var target=candidates[0];if(!ScreenToClient(target,ref point))Refuse("CLICK_UNSUPPORTED","Client coordinates unavailable");
  IntPtr position=new IntPtr((point.y<<16)|(point.x&0xffff));
  if(!PostMessage(target,0x200,IntPtr.Zero,position)||!PostMessage(target,0x201,new IntPtr(1),position)||!PostMessage(target,0x202,IntPtr.Zero,position))throw new Exception("INPUT_RESULT_UNKNOWN: Chrome mouse message delivery was partial");
 }
 static object Act(string name,Dictionary<string,object> p){
  IntPtr root=Window(p);if(IsIconic(root)||!IsWindowVisible(root))Refuse("WINDOW_MINIMIZED","Silent actions do not restore or show windows");var e=Element(p,root);bool background=Root(GetForegroundWindow())!=root;object pattern;
  if(name=="set_value"){
   if(!e.TryGetCurrentPattern(ValuePattern.Pattern,out pattern)||((ValuePattern)pattern).Current.IsReadOnly)Refuse("FILL_UNSUPPORTED","Control has no writable value");
   string value=Text(p,"value");if(value.Length>65536)Refuse("VALUE_TOO_LONG","Field value exceeds limit");
   var edit=new IntPtr((int)Cached(e,AutomationElement.NativeWindowHandleProperty,0));var editClass=new StringBuilder(256);if(edit!=IntPtr.Zero)GetClassName(edit,editClass,editClass.Capacity);
   if(edit!=IntPtr.Zero&&Root(edit)==root&&editClass.ToString().IndexOf("EDIT",StringComparison.OrdinalIgnoreCase)>=0){IntPtr result;if(SendMessageTimeout(edit,0xC,IntPtr.Zero,value,2,1000,out result)==IntPtr.Zero)throw new Exception("INPUT_RESULT_UNKNOWN: native text replacement did not finish");}
   else if(!background)((ValuePattern)pattern).SetValue(value);
   else Refuse("SILENT_ROUTE_UNAVAILABLE","This value provider has no admitted silent background route");
  }else{
   var child=new IntPtr((int)Cached(e,AutomationElement.NativeWindowHandleProperty,0));var cls=new StringBuilder(256);if(child!=IntPtr.Zero)GetClassName(child,cls,cls.Capacity);
   // WinForms' Invoke provider activates the form before firing Click; a button command does not focus it.
   if(ClassName(root).StartsWith("Chrome_",StringComparison.Ordinal))ChromeClick(root,e);
   else if((ControlType)Cached(e,AutomationElement.ControlTypeProperty,ControlType.Custom)==ControlType.Button&&child!=IntPtr.Zero&&Root(child)==root&&cls.ToString().IndexOf("BUTTON",StringComparison.OrdinalIgnoreCase)>=0){if(!PostMessage(GetParent(child),0x111,new IntPtr(GetDlgCtrlID(child)&0xffff),child))throw new Exception("INPUT_RESULT_UNKNOWN: button command was not queued");}
   else if(background)Refuse("SILENT_ROUTE_UNAVAILABLE","This control has no admitted silent background click route");
   else if(e.TryGetCurrentPattern(InvokePattern.Pattern,out pattern))((InvokePattern)pattern).Invoke();
   else if(e.TryGetCurrentPattern(SelectionItemPattern.Pattern,out pattern))((SelectionItemPattern)pattern).Select();
   else if(e.TryGetCurrentPattern(TogglePattern.Pattern,out pattern))((TogglePattern)pattern).Toggle();
   else if(e.TryGetCurrentPattern(ExpandCollapsePattern.Pattern,out pattern)){var exp=(ExpandCollapsePattern)pattern;if(exp.Current.ExpandCollapseState==ExpandCollapseState.Expanded)exp.Collapse();else exp.Expand();}
   else Refuse("CLICK_UNSUPPORTED","Control exposes no semantic action");
  }
  BackgroundFocusCheck(root,background);pendingBackgroundRoot=background?root:IntPtr.Zero;return new{route=name=="set_value"?"native-value-pattern":"native-semantic-action",delivery=new{mode="not_applicable"},effect="unverifiable"};
 }
 static long Message(IntPtr h,uint message,int argument,bool input=false){
  IntPtr result;if(SendNativeMessage(h,message,new IntPtr(argument),IntPtr.Zero,2,1000,out result)==IntPtr.Zero){if(input)throw new Exception("INPUT_RESULT_UNKNOWN: native message timed out; do not replay input");Refuse("ELEMENT_UNAVAILABLE","Native control state could not be read");}return result.ToInt64();
 }
 static bool HasTargetFocus(IntPtr root){var focus=new GUI{size=Marshal.SizeOf(typeof(GUI))};if(!GetGUIThreadInfo(0,ref focus))Refuse("TARGET_FOCUS_UNKNOWN","Current keyboard focus could not be established");return Root(GetForegroundWindow())==root||Root(focus.focus)==root;}
 static object Scroll(Dictionary<string,object> p){
  var root=Window(p);if(IsIconic(root)||!IsWindowVisible(root))Refuse("WINDOW_MINIMIZED","Silent scrolling does not restore or show windows");
  var element=Element(p,root);var target=new IntPtr((int)Cached(element,AutomationElement.NativeWindowHandleProperty,0));uint pid;GetWindowThreadProcessId(target,out pid);
  if(target==IntPtr.Zero||pid!=Number(p,"pid")||Root(target)!=root)Refuse("TARGET_MISMATCH","Exact native scroll control is unavailable");
  string direction=Text(p,"direction"),by=Text(p,"by","line"),cls=ClassName(target),route,unit;int count=Number(p,"amount",1);bool vertical=direction=="down"||direction=="up",down=direction=="down"||direction=="right";double before,after;
  if(count<1||count>10||(!vertical&&direction!="left"&&direction!="right")||(by!="line"&&by!="page"))Refuse("SCROLL_ARGUMENTS","Invalid scroll direction or granularity");
  if(HasTargetFocus(root))Refuse("TARGET_IN_USE","The user currently owns this target; no scroll was sent");

  if(cls.IndexOf("LISTBOX",StringComparison.OrdinalIgnoreCase)>=0){
   int style=GetWindowStyle(target,-16);if(!vertical||(style&0x200)!=0)Refuse("SCROLL_UNSUPPORTED","This route requires a single-column vertical list");
   before=Message(target,0x18e,0);long items=Message(target,0x18b,0);int step=1;
   if(by=="page"){if((style&0x20)!=0)Refuse("SCROLL_UNSUPPORTED","Variable-height page scrolling is not admitted");RECT rect;if(!GetClientRect(target,out rect))Refuse("SCROLL_UNSUPPORTED","List viewport is unknown");long height=Message(target,0x1a1,0);if(height<=0)Refuse("SCROLL_UNSUPPORTED","List item height is unknown");step=Math.Max(1,(rect.bottom-rect.top)/(int)height);}
   if(before<0||items<1)Refuse("SCROLL_UNSUPPORTED","List position is unavailable");
   int wanted=(int)Math.Max(0,Math.Min(items-1,before+(down?1:-1)*step*count));
   // WM_VSCROLL can focus a native list box. Set its viewport index without selecting or focusing an item.
   if(Message(target,0x197,wanted,true)<0)throw new Exception("INPUT_RESULT_UNKNOWN: list viewport replacement was not confirmed");
   after=Message(target,0x18e,0);route="listbox-top-index-message";unit="item";
  }else if(cls=="UIItemsView"){
   if(by!="line")Refuse("EXPLORER_PAGE_SCROLL_UNSUPPORTED","Explorer background scrolling accepts native wheel notches");object raw;if(!element.TryGetCurrentPattern(ScrollPattern.Pattern,out raw))Refuse("SCROLL_UNSUPPORTED","No scroll position is exposed");var pattern=(ScrollPattern)raw;before=vertical?pattern.Current.VerticalScrollPercent:pattern.Current.HorizontalScrollPercent;if(before<0)Refuse("SCROLL_UNSUPPORTED","This direction is unavailable");
   var bounds=(System.Windows.Rect)Cached(element,AutomationElement.BoundingRectangleProperty,System.Windows.Rect.Empty);int x=(int)(bounds.Left+bounds.Width/2),y=(int)(bounds.Top+bounds.Height/2),delta=(vertical?(down?-120:120):(down?120:-120))*count;
   if(!PostMessage(target,vertical?0x20Au:0x20Eu,new IntPtr(delta<<16),new IntPtr((y<<16)|(x&0xffff))))throw new Exception("INPUT_RESULT_UNKNOWN: wheel message delivery failed");
   after=before;for(int i=0;i<20&&after==before;i++){Thread.Sleep(25);after=vertical?pattern.Current.VerticalScrollPercent:pattern.Current.HorizontalScrollPercent;}route="explorer-wheel-message";unit="wheel-notch";
  }else{Refuse("SILENT_ROUTE_UNAVAILABLE","No admitted silent scroll route exists for this control");return null;}
  if(HasTargetFocus(root))throw new Exception("INPUT_RESULT_UNKNOWN: scroll target acquired focus; inspect before further input");pendingBackgroundRoot=root;
  return new{route=route,nativeProof=new{route=route,unit=unit,before=before,after=after,moved=before!=after,targetRemainedBackground=true},delivery=new{mode="background"},effect="unverifiable"};
 }
 static ushort Key(string name){
  string key=name.ToUpperInvariant().Replace("_","").Replace("-","");
  if(key.Length==1&&((key[0]>='A'&&key[0]<='Z')||(key[0]>='0'&&key[0]<='9')))return (ushort)key[0];
  int n;if(key.StartsWith("F")&&Int32.TryParse(key.Substring(1),out n)&&n>=1&&n<=24)return (ushort)(111+n);
  switch(key){case"CTRL":case"CONTROL":return 0x11;case"SHIFT":return 0x10;case"ALT":return 0x12;case"WIN":case"SUPER":case"META":return 0x5B;case"ENTER":case"RETURN":return 0x0D;case"TAB":return 9;case"ESC":case"ESCAPE":return 0x1B;case"SPACE":return 0x20;case"BACKSPACE":return 8;case"DELETE":return 0x2E;case"HOME":return 0x24;case"END":return 0x23;case"PAGEUP":return 0x21;case"PAGEDOWN":return 0x22;case"LEFT":return 0x25;case"UP":return 0x26;case"RIGHT":return 0x27;case"DOWN":return 0x28;default:throw new Refusal("KEY_UNSUPPORTED","Unsupported key name");}
 }
 static INPUT Input(ushort key,ushort scan,uint flags){return new INPUT{type=1,data=new UNION{keyboard=new KEYBDINPUT{key=key,scan=scan,flags=flags}}};}
 static object Keyboard(string name,Dictionary<string,object> p){
  IntPtr root=Window(p);
  AutomationElement e=null;if(p.ContainsKey("element_token"))e=Element(p,root);
  bool foreground=Text(p,"delivery_mode")=="foreground";if(foreground&&(!p.ContainsKey("allow_foreground")||!(p["allow_foreground"] is bool)||!(bool)p["allow_foreground"]))Refuse("FOREGROUND_APPROVAL_REQUIRED","This operation has no foreground consent");var keys=new List<ushort>();var inputs=new List<INPUT>();string text=Text(p,"text");
  if(name=="type_text"){
   if(text.Length>4096)Refuse("TEXT_TOO_LONG","Raw insertion is limited to 4096 UTF-16 units");
   foreach(char ch in text){inputs.Add(Input(0,ch,4));inputs.Add(Input(0,ch,6));}
  }else{
   if(name=="hotkey"){foreach(object key in (IEnumerable)p["keys"])keys.Add(Key(Convert.ToString(key)));}else keys.Add(Key(Text(p,"key")));
   if(keys.Count<1||keys.Count>5)Refuse("KEY_ARGUMENTS","Use one to five keys");
   foreach(ushort key in keys)inputs.Add(Input(key,0,0));for(int i=keys.Count-1;i>=0;i--)inputs.Add(Input(keys[i],0,2));
  }
  if(!foreground){
   if(IsIconic(root)||!IsWindowVisible(root))Refuse("WINDOW_MINIMIZED","Silent input does not restore or show windows");
   if(name=="hotkey"&&keys.Count>1)Refuse("background_unavailable","Modifier shortcuts require authorized foreground delivery");
   var cls=new StringBuilder(256);GetClassName(root,cls,cls.Capacity);
   if(cls.ToString().StartsWith("Chrome_",StringComparison.Ordinal))Refuse("background_unavailable","Chrome raw keyboard delivery requires authorized foreground input");
   IntPtr destination=e==null?root:new IntPtr((int)Cached(e,AutomationElement.NativeWindowHandleProperty,0));uint actualPid;GetWindowThreadProcessId(destination,out actualPid);
   if(destination==IntPtr.Zero||actualPid!=Number(p,"pid")||Root(destination)!=root)Refuse("background_unavailable","No exact native child input target is available");
   if(name=="type_text"){var childClass=new StringBuilder(256);GetClassName(destination,childClass,childClass.Capacity);if(childClass.ToString().IndexOf("EDIT",StringComparison.OrdinalIgnoreCase)<0)Refuse("background_unavailable","Raw background text requires an exact native edit control");foreach(char ch in text)if(!PostMessage(destination,0x102,new IntPtr(ch),IntPtr.Zero))throw new Exception("INPUT_RESULT_UNKNOWN: text message failed");}
   else{foreach(ushort key in keys)if(!PostMessage(destination,0x100,new IntPtr(key),IntPtr.Zero))throw new Exception("INPUT_RESULT_UNKNOWN: key message failed");for(int i=keys.Count-1;i>=0;i--)if(!PostMessage(destination,0x101,new IntPtr(keys[i]),new IntPtr(unchecked((int)0xC0000001))))throw new Exception("INPUT_RESULT_UNKNOWN: key release message failed");}
   return new{route="native-window-message",effect="unverifiable",delivery=new{mode="background",delivered_count=inputs.Count}};
  }
  foreach(int modifier in new[]{0x10,0x11,0x12,0x5B,0x5C})if((GetAsyncKeyState(modifier)&0x8000)!=0)Refuse("USER_MODIFIER_ACTIVE","A physical modifier is held; no keyboard input sent");
  if(IsIconic(root))ShowWindow(root,9);
  if(Root(GetForegroundWindow())!=root){SetForegroundWindow(root);for(int i=0;i<20&&Root(GetForegroundWindow())!=root;i++)Thread.Sleep(10);if(Root(GetForegroundWindow())!=root)Refuse("foreground_unavailable","OS refused activation; no keyboard input sent");}
  if(e!=null)e.SetFocus();
  if(Root(GetForegroundWindow())!=root)Refuse("TARGET_CHANGED","Target lost foreground before input");
  uint sent=SendInput((uint)inputs.Count,inputs.ToArray(),Marshal.SizeOf(typeof(INPUT)));
  if(sent!=inputs.Count){var releases=new List<INPUT>();for(int i=keys.Count-1;i>=0;i--)releases.Add(Input(keys[i],0,2));if(releases.Count>0)SendInput((uint)releases.Count,releases.ToArray(),Marshal.SizeOf(typeof(INPUT)));throw new Exception("INPUT_RESULT_UNKNOWN: keyboard delivery was partial; do not repeat");}
  // Do not restore a previously focused UI element: Chrome can switch back to its old tab.
  return new{route="native-send-input",effect="unverifiable",delivery=new{mode="foreground",delivered_count=sent}};
 }
 static object Verify(Dictionary<string,object> p){
  var state=json.Deserialize<Dictionary<string,object>>(json.Serialize(Observe(p)));var rows=(IEnumerable)state["elements"];bool unknown=false;
  foreach(object raw in (IEnumerable)p["expect"]){var predicate=Map(raw);
   if(predicate.ContainsKey("element")){var wanted=Map(predicate["element"]);var selector=Map(wanted["selector"]);var matches=new List<Dictionary<string,object>>();foreach(object row in rows){var item=Map(row);if((!selector.ContainsKey("role")||Text(item,"role")==Text(selector,"role"))&&(!selector.ContainsKey("label_contains")||Text(item,"label").Contains(Text(selector,"label_contains"))))matches.Add(item);}
    if(matches.Count!=1){unknown=true;continue;}var found=matches[0];foreach(var pair in new[]{new[]{"value_equals","value"},new[]{"enabled","enabled"},new[]{"selected","selected"}})if(wanted.ContainsKey(pair[0])&&wanted[pair[0]]!=null){if(!found.ContainsKey(pair[1]))unknown=true;else if(!Object.Equals(wanted[pair[0]],found[pair[1]]))return new{status="unsatisfied"};}
   }else if(predicate.ContainsKey("window")){var wanted=Map(predicate["window"]);if(wanted.ContainsKey("exists")&&!(bool)wanted["exists"])return new{status="unsatisfied"};if(wanted.ContainsKey("bounds")){RECT r;GetWindowRect(Window(p),out r);var bounds=Map(wanted["bounds"]);double tolerance=bounds.ContainsKey("tolerance_px")?Convert.ToDouble(bounds["tolerance_px"]):0;foreach(var pair in new[]{new object[]{"x",r.left},new object[]{"y",r.top},new object[]{"width",r.right-r.left},new object[]{"height",r.bottom-r.top}})if(Math.Abs(Convert.ToDouble(bounds[(string)pair[0]])-Convert.ToDouble(pair[1]))>tolerance)return new{status="unsatisfied"};}}
  }
  return new{status=unknown?"unknown":"satisfied"};
 }
 static object Health(){bool interactive=Process.GetCurrentProcess().SessionId!=0&&GetForegroundWindow()!=IntPtr.Zero;bool accessibility;try{accessibility=AutomationElement.RootElement.Current.ProcessId>=0;}catch{accessibility=false;}return new{platform="win32",engine="stillhand-native",overall=interactive&&accessibility?"ok":"failed",checks=new[]{new{name="platform_supported",status="pass"},new{name="session_active",status=interactive?"pass":"fail"},new{name="ax_capability",status=accessibility?"pass":"fail"}}};}
 static object Dispatch(string name,Dictionary<string,object> p){switch(name){case"health_report":return Health();case"get_window_status":return WindowStatus(p);case"close_window":return CloseWindow(p);case"describe_window":return Describe(p);case"list_windows":return Windows();case"get_window_state":return Observe(p);case"get_target_state":return Observe(p,true);case"get_control_state":return ReadControl(p);case"scroll":return Scroll(p);case"set_value":case"click":return Act(name,p);case"press_key":case"hotkey":case"type_text":return Keyboard(name,p);case"verify_state":return Verify(p);default:throw new Refusal("CAPABILITY_UNAVAILABLE","Unknown native command");}}
 [MTAThread] static void Main(){
  SetProcessDpiAwarenessContext(new IntPtr(-4));
  Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);string line;
  while((line=Console.ReadLine())!=null){object id=null;try{if(line.Length>4*1024*1024)throw new Exception("Native request exceeds limit");var request=json.Deserialize<Dictionary<string,object>>(line);id=request["id"];Console.WriteLine(json.Serialize(new{id=id,result=Dispatch(Text(request,"name"),Map(request["args"]))}));}catch(Exception error){var refusal=error as Refusal;Console.WriteLine(json.Serialize(new{id=id,code=refusal==null?"NATIVE_RESULT_UNKNOWN":refusal.code,error=error.Message,refused=refusal!=null}));}}
 }
}
