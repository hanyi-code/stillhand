#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>

static NSMutableDictionary *tokens;
static NSUInteger snapshot;
static id pendingBackgroundRoot;
static void Refuse(NSString *code, NSString *message) { @throw [NSException exceptionWithName:code reason:message userInfo:@{@"refused":@YES}]; }
static void Unknown(NSString *message) { @throw [NSException exceptionWithName:@"NATIVE_RESULT_UNKNOWN" reason:message userInfo:nil]; }
static id Attr(AXUIElementRef element, CFStringRef name) { CFTypeRef value=NULL; if(AXUIElementCopyAttributeValue(element,name,&value)!=kAXErrorSuccess)return nil;return CFBridgingRelease(value); }
static NSDictionary *Attrs(AXUIElementRef element,NSArray *names) {
 CFArrayRef raw=NULL;NSMutableDictionary *result=[NSMutableDictionary dictionary];
 if(AXUIElementCopyMultipleAttributeValues(element,(__bridge CFArrayRef)names,0,&raw)==kAXErrorSuccess&&raw){
  NSArray *values=CFBridgingRelease(raw);for(NSUInteger i=0;i<MIN(names.count,values.count);i++){id value=values[i];if(value==NSNull.null)continue;if(CFGetTypeID((__bridge CFTypeRef)value)==AXValueGetTypeID()&&AXValueGetType((__bridge AXValueRef)value)==kAXValueAXErrorType)continue;result[names[i]]=value;}
 }else{if(raw)CFRelease(raw);for(NSString *name in names){id value=Attr(element,(__bridge CFStringRef)name);if(value)result[name]=value;}}
 return result;
}
static BOOL Settable(AXUIElementRef element,CFStringRef name) { Boolean yes=false;return AXUIElementIsAttributeSettable(element,name,&yes)==kAXErrorSuccess&&yes; }
static NSString *String(id value) { return [value isKindOfClass:NSString.class]?value:(value?[value description]:@""); }
static NSArray *Children(AXUIElementRef element) { id children=Attr(element,kAXChildrenAttribute);return [children isKindOfClass:NSArray.class]?children:@[]; }
static NSArray *SnapshotChildren(AXUIElementRef element,BOOL *incomplete) {CFTypeRef raw=NULL;AXError error=AXUIElementCopyAttributeValue(element,kAXChildrenAttribute,&raw);if(error!=kAXErrorSuccess){if(raw)CFRelease(raw);if(error!=kAXErrorAttributeUnsupported&&error!=kAXErrorNoValue)*incomplete=YES;return @[];}id children=CFBridgingRelease(raw);if(![children isKindOfClass:NSArray.class]){*incomplete=YES;return @[];}return children;}
static BOOL ReadAxPoint(id value,CGPoint *point) { return value&&CFGetTypeID((__bridge CFTypeRef)value)==AXValueGetTypeID()&&AXValueGetValue((__bridge AXValueRef)value,kAXValueCGPointType,point); }
static BOOL ReadAxSize(id value,CGSize *size) { return value&&CFGetTypeID((__bridge CFTypeRef)value)==AXValueGetTypeID()&&AXValueGetValue((__bridge AXValueRef)value,kAXValueCGSizeType,size); }
static NSArray *WindowList(void) { return CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionAll,kCGNullWindowID))?:@[]; }
static NSString *Started(NSDictionary *args);
static NSDictionary *WindowInfo(NSDictionary *args) {
 if(args[@"expected_started"]&&![args[@"expected_started"] isEqual:Started(args)])Refuse(@"TARGET_CHANGED",@"Approved process identity changed.");
 for(NSDictionary *window in WindowList())if([window[(id)kCGWindowNumber] isEqual:args[@"window_id"]]&&[window[(id)kCGWindowOwnerPID] isEqual:args[@"pid"]])return window;
 Refuse(@"TARGET_MISMATCH",@"The selected native window no longer belongs to this process.");return nil;
}
static NSRunningApplication *Application(NSDictionary *args) {
 NSRunningApplication *app=[NSRunningApplication runningApplicationWithProcessIdentifier:[args[@"pid"] intValue]];
 if(!app||app.terminated||!app.executableURL.path||!app.launchDate)Refuse(@"TARGET_CHANGED",@"The application identity is unavailable.");return app;
}
static NSString *Started(NSDictionary *args) { return [NSString stringWithFormat:@"%.6f",Application(args).launchDate.timeIntervalSince1970]; }
static id Target(NSDictionary *args) {
 NSDictionary *info=WindowInfo(args);CGRect bounds; if(!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)info[(id)kCGWindowBounds],&bounds))Refuse(@"TARGET_MISMATCH",@"Native bounds unavailable.");
 id appObject=CFBridgingRelease(AXUIElementCreateApplication([args[@"pid"] intValue]));AXUIElementRef app=(__bridge AXUIElementRef)appObject;AXUIElementSetMessagingTimeout(app,1.0);
 NSArray *windows=Attr(app,kAXWindowsAttribute);NSMutableArray *matches=[NSMutableArray array];NSString *title=info[(id)kCGWindowName];
 for(id item in windows){AXUIElementRef window=(__bridge AXUIElementRef)item;CGPoint point;CGSize size;
  NSDictionary *values=Attrs(window,@[(__bridge NSString*)kAXPositionAttribute,(__bridge NSString*)kAXSizeAttribute,(__bridge NSString*)kAXTitleAttribute]);
  if(!ReadAxPoint(values[(__bridge NSString*)kAXPositionAttribute],&point)||!ReadAxSize(values[(__bridge NSString*)kAXSizeAttribute],&size))continue;
  NSString *axTitle=String(values[(__bridge NSString*)kAXTitleAttribute]);
  if(fabs(point.x-bounds.origin.x)<=1&&fabs(point.y-bounds.origin.y)<=1&&fabs(size.width-bounds.size.width)<=1&&fabs(size.height-bounds.size.height)<=1&&(!title.length||!axTitle.length||[title isEqual:axTitle]))[matches addObject:item];
 }
 if(matches.count!=1)Refuse(@"TARGET_NOT_UNIQUE",@"Native window could not be uniquely correlated with an AX window.");return matches[0];
}
static BOOL Active(NSDictionary *args,id root) {
 if(NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier!=[args[@"pid"] intValue])return NO;
 id app=CFBridgingRelease(AXUIElementCreateApplication([args[@"pid"] intValue]));id focus=Attr((__bridge AXUIElementRef)app,kAXFocusedWindowAttribute);
 if(!focus)Refuse(@"TARGET_FOCUS_UNKNOWN",@"Application focused window is unknown.");return CFEqual((__bridge CFTypeRef)focus,(__bridge CFTypeRef)root);
}
static NSArray *Actions(AXUIElementRef element) {CFArrayRef actions=NULL;if(AXUIElementCopyActionNames(element,&actions)!=kAXErrorSuccess)return @[];return CFBridgingRelease(actions);}
static NSDictionary *Windows(void) {
 NSMutableArray *result=[NSMutableArray array];for(NSDictionary *w in WindowList()){
  if([w[(id)kCGWindowLayer] intValue]!=0||[w[(id)kCGWindowOwnerPID] intValue]<=0)continue;
  CGRect b;if(!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)w[(id)kCGWindowBounds],&b)||b.size.width<1||b.size.height<1)continue;
  NSRunningApplication *app=[NSRunningApplication runningApplicationWithProcessIdentifier:[w[(id)kCGWindowOwnerPID] intValue]];if(!app.launchDate)continue;
  [result addObject:@{@"pid":w[(id)kCGWindowOwnerPID],@"window_id":w[(id)kCGWindowNumber],@"started":[NSString stringWithFormat:@"%.6f",app.launchDate.timeIntervalSince1970],@"title":w[(id)kCGWindowName]?:@"",@"app_name":w[(id)kCGWindowOwnerName]?:@"",@"minimized":@(![w[(id)kCGWindowIsOnscreen] boolValue]),@"bounds":@{@"x":@(b.origin.x),@"y":@(b.origin.y),@"width":@(b.size.width),@"height":@(b.size.height)}}];
 }return @{@"windows":result};
}
static NSDictionary *Describe(NSDictionary *args) {WindowInfo(args);NSRunningApplication *app=Application(args);return @{@"pid":args[@"pid"],@"started":Started(args),@"name":app.localizedName?:@"Application",@"path":app.executableURL.path};}
static NSDictionary *WindowStatus(NSDictionary *args) {
 CFArrayRef raw=CGWindowListCopyWindowInfo(kCGWindowListOptionAll,kCGNullWindowID);NSMutableDictionary *state=[@{@"pid":args[@"pid"],@"window_id":args[@"window_id"],@"exists":raw?@NO:NSNull.null} mutableCopy];if(!raw)return state;
 NSArray *windows=CFBridgingRelease(raw);for(NSDictionary *w in windows)if([w[(id)kCGWindowNumber] isEqual:args[@"window_id"]]){
  if(![w[(id)kCGWindowOwnerPID] isEqual:args[@"pid"]])Refuse(@"TARGET_CHANGED",@"Window owner changed.");
  NSString *started=Started(args);if(args[@"expected_started"]&&![args[@"expected_started"] isEqual:started])Refuse(@"TARGET_CHANGED",@"Window process changed.");
  [state addEntriesFromDictionary:@{@"exists":@YES,@"started":started,@"title":w[(id)kCGWindowName]?:@"",@"onscreen":w[(id)kCGWindowIsOnscreen]?:@NO}];break;
 }return state;
}
static NSDictionary *CloseWindow(NSDictionary *args) {
 if(!args[@"expected_started"]||!args[@"expected_title"])Refuse(@"TARGET_REQUIRED",@"A fresh discovered window identity is required.");
 NSDictionary *info=WindowInfo(args);if(![String(info[(id)kCGWindowName]) isEqual:args[@"expected_title"]])Refuse(@"TARGET_CHANGED",@"Window title changed before close.");
 id root=Target(args);AXUIElementRef window=(__bridge AXUIElementRef)root;AXUIElementSetMessagingTimeout(window,1.0);id button=Attr(window,kAXCloseButtonAttribute);
 if(!button)Refuse(@"CLOSE_UNAVAILABLE",@"The window exposes no accessible close button.");
 WindowInfo(args);[tokens removeAllObjects];AXUIElementRef close=(__bridge AXUIElementRef)button;AXUIElementSetMessagingTimeout(close,1.0);AXError error=AXUIElementPerformAction(close,kAXPressAction);
 if(error!=kAXErrorSuccess)Unknown(@"The close action result is unknown; inspect windows without replay.");
 return @{@"close_requested":@YES,@"route":@"ax_close_button"};
}
static NSString *Role(NSString *role) {
 NSDictionary *roles=@{@"AXButton":@"Button",@"AXLink":@"Hyperlink",@"AXTextField":@"Edit",@"AXTextArea":@"Edit",@"AXStaticText":@"Text",@"AXWebArea":@"Document",@"AXScrollArea":@"Pane",@"AXScrollBar":@"ScrollBar",@"AXList":@"List",@"AXTable":@"DataGrid",@"AXRow":@"DataItem",@"AXCheckBox":@"CheckBox",@"AXRadioButton":@"RadioButton",@"AXComboBox":@"ComboBox",@"AXPopUpButton":@"Button",@"AXTabGroup":@"Tab"};return roles[role]?:@"Group";
}
static id ScrollBar(AXUIElementRef element,BOOL vertical) {NSString *role=String(Attr(element,kAXRoleAttribute));if([role isEqual:@"AXScrollBar"])return (__bridge id)element;return Attr(element,vertical?CFSTR("AXVerticalScrollBar"):CFSTR("AXHorizontalScrollBar"));}
static NSMutableDictionary *SnapshotRow(id object,NSUInteger index,NSString *token,NSDictionary *values) {
 AXUIElementRef element=(__bridge AXUIElementRef)object;
 if(!values)values=Attrs(element,@[(__bridge NSString*)kAXRoleAttribute,(__bridge NSString*)kAXTitleAttribute,(__bridge NSString*)kAXDescriptionAttribute,(__bridge NSString*)kAXSubroleAttribute,(__bridge NSString*)kAXEnabledAttribute,(__bridge NSString*)kAXValueAttribute,(__bridge NSString*)kAXSelectedAttribute,(__bridge NSString*)kAXPositionAttribute,(__bridge NSString*)kAXSizeAttribute]);
 NSString *axRole=String(values[(__bridge NSString*)kAXRoleAttribute]);if(!axRole.length)return nil;NSString *role=Role(axRole),*label=String(values[(__bridge NSString*)kAXTitleAttribute]);if(!label.length)label=String(values[(__bridge NSString*)kAXDescriptionAttribute]);
 NSMutableArray *actions=[NSMutableArray array];if([Actions(element) containsObject:(__bridge NSString*)kAXPressAction])[actions addObject:@"invoke"];
 BOOL protected=[String(values[(__bridge NSString*)kAXSubroleAttribute]) isEqual:@"AXSecureTextField"];
 if(Settable(element,kAXValueAttribute)&&([role isEqual:@"Edit"]||[role isEqual:@"ComboBox"]))[actions addObject:@"set_value"];
 if(ScrollBar(element,YES)||ScrollBar(element,NO))[actions addObject:@"scroll"];
 NSMutableDictionary *row=[@{@"element_index":@(index),@"element_token":token,@"role":role,@"label":label,@"enabled":values[(__bridge NSString*)kAXEnabledAttribute]?:@YES,@"actions":actions} mutableCopy];
 id value=values[(__bridge NSString*)kAXValueAttribute];if(!protected&&([value isKindOfClass:NSString.class]||[value isKindOfClass:NSNumber.class]))row[@"value"]=String(value);
 id selected=values[(__bridge NSString*)kAXSelectedAttribute];if([selected isKindOfClass:NSNumber.class])row[@"selected"]=@([selected boolValue]);
 CGPoint point;CGSize size;if(ReadAxPoint(values[(__bridge NSString*)kAXPositionAttribute],&point)&&ReadAxSize(values[(__bridge NSString*)kAXSizeAttribute],&size))row[@"frame"]=@{@"x":@(point.x),@"y":@(point.y),@"w":@(size.width),@"h":@(size.height)};
 return row;
}
static void CheckPendingFocus(NSDictionary *args,id root) {if(pendingBackgroundRoot&&CFEqual((__bridge CFTypeRef)pendingBackgroundRoot,(__bridge CFTypeRef)root)){pendingBackgroundRoot=nil;if(Active(args,root))Unknown(@"The background target acquired focus; inspect state.");}}
static NSDictionary *Capture(NSDictionary *args,NSDictionary *selector) {
 if([args[@"include_screenshot"] boolValue])Refuse(@"SCREENSHOT_UNAVAILABLE",@"This native adapter provides structured AX observations.");
 id root=Target(args);BOOL incomplete=NO;BOOL minimized=Application(args).hidden||[Attr((__bridge AXUIElementRef)root,kAXMinimizedAttribute) boolValue];NSMutableArray *queue=minimized?[NSMutableArray array]:[SnapshotChildren((__bridge AXUIElementRef)root,&incomplete) mutableCopy],*rows=[NSMutableArray array];[tokens removeAllObjects];NSString *sid=[NSString stringWithFormat:@"ax-%lu",(unsigned long)++snapshot],*started=Started(args);NSUInteger maximum=MIN(500,MAX(1,[args[@"max_elements"] unsignedIntegerValue]?:500)),cursor=0;
 while(cursor<queue.count&&rows.count<maximum&&cursor<2000){id object=queue[cursor++];AXUIElementRef element=(__bridge AXUIElementRef)object;
  NSArray *children=SnapshotChildren(element,&incomplete);if(children.count>500)incomplete=YES;[queue addObjectsFromArray:children.count>500?[children subarrayWithRange:NSMakeRange(0,500)]:children];
  if(selector){NSDictionary *identity=Attrs(element,@[(__bridge NSString*)kAXRoleAttribute,(__bridge NSString*)kAXTitleAttribute,(__bridge NSString*)kAXDescriptionAttribute]);NSString *axRole=String(identity[(__bridge NSString*)kAXRoleAttribute]),*label=String(identity[(__bridge NSString*)kAXTitleAttribute]);if(!label.length)label=String(identity[(__bridge NSString*)kAXDescriptionAttribute]);if(!axRole.length){incomplete=YES;continue;}
  if(![Role(axRole) isEqual:selector[@"role"]]||![label isEqual:selector[@"label"]])continue;}
  NSUInteger index=rows.count;NSString *token=[NSString stringWithFormat:@"%@:%lu",sid,(unsigned long)index];NSMutableDictionary *row=SnapshotRow(object,index,token,nil);if(!row){incomplete=YES;continue;}
  if(selector&&(![row[@"role"] isEqual:selector[@"role"]]||![row[@"label"] isEqual:selector[@"label"]])){incomplete=YES;continue;}
  tokens[token]=@{@"element":object,@"root":root,@"pid":args[@"pid"],@"window_id":args[@"window_id"],@"started":started};[rows addObject:row];
 }
 WindowInfo(@{@"pid":args[@"pid"],@"window_id":args[@"window_id"],@"expected_started":started});CheckPendingFocus(args,root);BOOL clipped=cursor<queue.count||incomplete;
 return @{@"pid":args[@"pid"],@"window_id":args[@"window_id"],@"snapshot_id":sid,@"scope":selector?@"selector":@"window",@"selector_scope":selector?:NSNull.null,@"elements":rows,@"elements_complete":@(!clipped&&!minimized),@"truncated":@(clipped),@"minimized":@(minimized)};
}
static NSDictionary *Observe(NSDictionary *args) {return Capture(args,nil);}
static id Element(NSDictionary *args,id root) {
 NSDictionary *saved=tokens[args[@"element_token"]?:@""];if(!saved||![saved[@"pid"] isEqual:args[@"pid"]]||![saved[@"window_id"] isEqual:args[@"window_id"]]||![saved[@"started"] isEqual:Started(args)]||!CFEqual((__bridge CFTypeRef)saved[@"root"],(__bridge CFTypeRef)root))Refuse(@"STALE_OBSERVATION",@"Observe this window again.");
 id object=saved[@"element"],current=object;for(int i=0;i<64&&current;i++){if(CFEqual((__bridge CFTypeRef)current,(__bridge CFTypeRef)root))return object;current=Attr((__bridge AXUIElementRef)current,kAXParentAttribute);}Refuse(@"TARGET_CHANGED",@"The control no longer belongs to the selected AX window.");return nil;
}
static NSDictionary *ReadControl(NSDictionary *args) {
 id root=Target(args),object=nil;@try{object=Element(args,root);}@catch(NSException *error){if([error.name isEqual:@"TARGET_CHANGED"])return Observe(args);@throw;}
 if(Application(args).hidden||[Attr((__bridge AXUIElementRef)root,kAXMinimizedAttribute) boolValue])return Observe(args);
 NSString *started=Started(args),*sid=[NSString stringWithFormat:@"ax-%lu",(unsigned long)++snapshot],*token=[sid stringByAppendingString:@":0"];
 NSMutableDictionary *row=SnapshotRow(object,0,token,nil);WindowInfo(@{@"pid":args[@"pid"],@"window_id":args[@"window_id"],@"expected_started":started});CheckPendingFocus(args,root);
 if(!row||![row[@"role"] length]||([row[@"role"] isEqual:@"Group"]&&![row[@"label"] length]))return Observe(args);
 [tokens removeAllObjects];tokens[token]=@{@"element":object,@"root":root,@"pid":args[@"pid"],@"window_id":args[@"window_id"],@"started":started};
 return @{@"pid":args[@"pid"],@"window_id":args[@"window_id"],@"snapshot_id":sid,@"scope":@"control",@"source_element_token":args[@"element_token"],@"elements":@[row],@"elements_complete":@NO,@"truncated":@NO};
}
static NSDictionary *Act(NSString *name,NSDictionary *args) {
 NSString *bundle=Application(args).bundleIdentifier?:@"";if([bundle hasPrefix:@"com.google.Chrome"]||[bundle hasPrefix:@"com.microsoft.edgemac"]||[bundle hasPrefix:@"org.mozilla.firefox"])Refuse(@"BROWSER_CHANNEL_REQUIRED",@"Use browser_tabs, browser_observe and browser_action for browser pages; no native page input sent.");
 id root=Target(args),object=Element(args,root);AXUIElementRef element=(__bridge AXUIElementRef)object;if(Application(args).hidden||[Attr((__bridge AXUIElementRef)root,kAXMinimizedAttribute) boolValue])Refuse(@"WINDOW_MINIMIZED",@"Silent actions do not restore minimized windows.");id enabled=Attr(element,kAXEnabledAttribute);if([enabled isKindOfClass:NSNumber.class]&&![enabled boolValue])Refuse(@"ELEMENT_UNAVAILABLE",@"The selected control is disabled.");BOOL wasActive=Active(args,root);AXError result;NSNumber *beforePosition=nil;id scrollTarget=nil;
 if([name isEqual:@"set_value"]){if(!Settable(element,kAXValueAttribute))Refuse(@"FILL_UNSUPPORTED",@"This field is not writable.");result=AXUIElementSetAttributeValue(element,kAXValueAttribute,(__bridge CFTypeRef)args[@"value"]);}
 else if([name isEqual:@"scroll"]){BOOL vertical=[@[@"up",@"down"] containsObject:args[@"direction"]];id bar=ScrollBar(element,vertical);if(!bar||!Settable((__bridge AXUIElementRef)bar,kAXValueAttribute))Refuse(@"SCROLL_UNSUPPORTED",@"No writable scrollbar is exposed for this direction.");
  AXUIElementRef target=(__bridge AXUIElementRef)bar;id initial=Attr(target,kAXValueAttribute);if(![initial isKindOfClass:NSNumber.class])Refuse(@"SCROLL_UNSUPPORTED",@"The scrollbar position is unknown.");double old=[initial doubleValue];beforePosition=@(old);scrollTarget=bar;id min=Attr(target,CFSTR("AXMinValue")),max=Attr(target,CFSTR("AXMaxValue"));double low=min?[min doubleValue]:0,high=max?[max doubleValue]:1;
  double step=(high-low)*([args[@"by"] isEqual:@"page"]?.8:.05)*MAX(1,[args[@"amount"] intValue]);BOOL down=[@[@"down",@"right"] containsObject:args[@"direction"]];NSNumber *value=@(MIN(high,MAX(low,old+(down?step:-step))));result=AXUIElementSetAttributeValue(target,kAXValueAttribute,(__bridge CFTypeRef)value);
 }else{if(![Actions(element) containsObject:(__bridge NSString*)kAXPressAction])Refuse(@"CLICK_UNSUPPORTED",@"The control has no press action.");result=AXUIElementPerformAction(element,kAXPressAction);}
 if(result!=kAXErrorSuccess)Unknown(@"AX operation was not confirmed; do not repeat automatically.");if(!wasActive&&Active(args,root))Unknown(@"The background target acquired focus; inspect state.");pendingBackgroundRoot=wasActive?nil:root;NSMutableDictionary *feedback=[@{@"route":[@"native-ax-" stringByAppendingString:name],@"effect":@"unverifiable",@"delivery":@{@"mode":@"not_applicable"}} mutableCopy];if(beforePosition){id actual=Attr((__bridge AXUIElementRef)scrollTarget,kAXValueAttribute);BOOL known=[actual isKindOfClass:NSNumber.class];feedback[@"nativeProof"]=@{@"before":beforePosition,@"after":known?actual:NSNull.null,@"moved":@(known&&[actual doubleValue]!=beforePosition.doubleValue),@"targetRemainedBackground":@(!wasActive&&!Active(args,root))};}return feedback;
}
static NSNumber *Key(NSString *name) {
 NSDictionary *keys=@{@"A":@0,@"S":@1,@"D":@2,@"F":@3,@"H":@4,@"G":@5,@"Z":@6,@"X":@7,@"C":@8,@"V":@9,@"B":@11,@"Q":@12,@"W":@13,@"E":@14,@"R":@15,@"Y":@16,@"T":@17,@"1":@18,@"2":@19,@"3":@20,@"4":@21,@"6":@22,@"5":@23,@"9":@25,@"7":@26,@"8":@28,@"0":@29,@"O":@31,@"U":@32,@"I":@34,@"P":@35,@"RETURN":@36,@"ENTER":@36,@"L":@37,@"J":@38,@"K":@40,@"N":@45,@"M":@46,@"TAB":@48,@"SPACE":@49,@"BACKSPACE":@51,@"ESC":@53,@"ESCAPE":@53,@"CMD":@55,@"COMMAND":@55,@"META":@55,@"SUPER":@55,@"SHIFT":@56,@"ALT":@58,@"OPTION":@58,@"CTRL":@59,@"CONTROL":@59,@"F1":@122,@"F2":@120,@"F3":@99,@"F4":@118,@"F5":@96,@"F6":@97,@"F7":@98,@"F8":@100,@"F9":@101,@"F10":@109,@"F11":@103,@"F12":@111,@"HOME":@115,@"PAGEUP":@116,@"DELETE":@117,@"END":@119,@"PAGEDOWN":@121,@"LEFT":@123,@"RIGHT":@124,@"DOWN":@125,@"UP":@126};
 NSNumber *key=keys[[[name uppercaseString] stringByReplacingOccurrencesOfString:@"_" withString:@""]];if(!key)Refuse(@"KEY_UNSUPPORTED",@"Unsupported ANSI physical key name.");return key;
}
static NSDictionary *Keyboard(NSString *name,NSDictionary *args) {
 id root=Target(args),object=args[@"element_token"]?Element(args,root):nil;pid_t pid=[args[@"pid"] intValue];BOOL foreground=[args[@"delivery_mode"] isEqual:@"foreground"];
 if(foreground&&![args[@"allow_foreground"] isEqual:@YES])Refuse(@"FOREGROUND_APPROVAL_REQUIRED",@"This operation has no foreground consent.");
 id appObject=CFBridgingRelease(AXUIElementCreateApplication(pid));AXUIElementRef app=(__bridge AXUIElementRef)appObject;
 NSArray *names=[name isEqual:@"hotkey"]?args[@"keys"]:([name isEqual:@"press_key"]?@[args[@"key"]]:@[]);NSMutableArray *keycodes=[NSMutableArray array];CGEventFlags flags=0;
 for(NSString *key in names){[keycodes addObject:Key(key)];NSString *n=key.uppercaseString;if([@[@"CMD",@"COMMAND",@"META",@"SUPER"] containsObject:n])flags|=kCGEventFlagMaskCommand;else if([@[@"CTRL",@"CONTROL"] containsObject:n])flags|=kCGEventFlagMaskControl;else if([@[@"ALT",@"OPTION"] containsObject:n])flags|=kCGEventFlagMaskAlternate;else if([n isEqual:@"SHIFT"])flags|=kCGEventFlagMaskShift;}
 if(!CGPreflightPostEventAccess())Refuse(@"OS_PERMISSION_REQUIRED",@"macOS has not allowed event posting for this native helper.");
 if(!foreground){if(Application(args).hidden||[Attr((__bridge AXUIElementRef)root,kAXMinimizedAttribute) boolValue])Refuse(@"WINDOW_MINIMIZED",@"Silent input does not restore or show windows.");id window=Attr(app,kAXFocusedWindowAttribute);if(!window||!CFEqual((__bridge CFTypeRef)window,(__bridge CFTypeRef)root))Refuse(@"background_unavailable",@"The exact target is not the application's internal focused window.");
  if(object){id focused=Attr(app,kAXFocusedUIElementAttribute);if(!focused||!CFEqual((__bridge CFTypeRef)focused,(__bridge CFTypeRef)object))Refuse(@"background_unavailable",@"The selected control is not the application's current input control.");}
 }else{
  CGEventFlags held=CGEventSourceFlagsState(kCGEventSourceStateCombinedSessionState);if(held&(kCGEventFlagMaskCommand|kCGEventFlagMaskControl|kCGEventFlagMaskAlternate|kCGEventFlagMaskShift))Refuse(@"USER_MODIFIER_ACTIVE",@"A physical modifier is held; no input was sent.");
  NSRunningApplication *running=Application(args);if(![running activateWithOptions:0])Refuse(@"foreground_unavailable",@"macOS refused application activation.");
  AXError raised=AXUIElementPerformAction((__bridge AXUIElementRef)root,kAXRaiseAction);if(raised!=kAXErrorSuccess)Refuse(@"foreground_unavailable",@"The exact target window could not be raised.");
  if(object&&AXUIElementSetAttributeValue((__bridge AXUIElementRef)object,kAXFocusedAttribute,kCFBooleanTrue)!=kAXErrorSuccess)Refuse(@"foreground_unavailable",@"The selected control could not be focused.");
  for(int i=0;i<20&&!Active(args,root);i++)[NSThread sleepForTimeInterval:.01];if(!Active(args,root))Refuse(@"foreground_unavailable",@"The selected window did not receive focus.");
 }
 NSUInteger delivered=0;BOOL wasActive=Active(args,root);
 if([name isEqual:@"type_text"]){NSString *text=args[@"text"]?:@"";if(text.length>4096)Refuse(@"TEXT_TOO_LONG",@"Raw insertion exceeds the limit.");UniChar buffer[4096];[text getCharacters:buffer range:NSMakeRange(0,text.length)];
  for(int down=1;down>=0;down--){CGEventRef event=CGEventCreateKeyboardEvent(NULL,0,down);if(!event)Unknown(@"Keyboard event allocation failed.");CGEventKeyboardSetUnicodeString(event,text.length,buffer);if(foreground)CGEventPost(kCGHIDEventTap,event);else CGEventPostToPid(pid,event);CFRelease(event);delivered++;}
 }else{for(int down=1;down>=0;down--){NSArray *sequence=down?keycodes:[[keycodes reverseObjectEnumerator] allObjects];for(NSNumber *key in sequence){if(foreground&&!Active(args,root))Unknown(@"Target focus changed during keyboard delivery.");CGEventRef event=CGEventCreateKeyboardEvent(NULL,key.unsignedShortValue,down);if(!event)Unknown(@"Keyboard event allocation failed.");CGEventSetFlags(event,down?flags:0);if(foreground)CGEventPost(kCGHIDEventTap,event);else CGEventPostToPid(pid,event);CFRelease(event);delivered++;}}}
 if(!foreground&&!wasActive&&Active(args,root))Unknown(@"The background application activated itself; inspect before further input.");return @{@"route":foreground?@"native-cgevent-foreground":@"native-cgevent-to-pid",@"effect":@"unverifiable",@"delivery":@{@"mode":foreground?@"foreground":@"background",@"delivered_count":@(delivered)}};
}
static NSDictionary *Dispatch(NSString *name,NSDictionary *args) {
 if([name isEqual:@"health_report"]){BOOL ax=AXIsProcessTrusted(),active=NSWorkspace.sharedWorkspace.frontmostApplication!=nil;NSArray *checks=@[@{@"name":@"platform_supported",@"status":@"pass"},@{@"name":@"session_active",@"status":active?@"pass":@"fail"},@{@"name":@"ax_capability",@"status":ax?@"pass":@"fail"}];BOOL ok=active;for(NSDictionary *check in checks)if([args[@"include"] containsObject:check[@"name"]]&&![check[@"status"] isEqual:@"pass"])ok=NO;return @{@"platform":@"darwin",@"engine":@"stillhand-native",@"overall":ok?@"ok":@"failed",@"checks":checks,@"detail":ax?@"AX available":@"Allow Accessibility for the compiled Stillhand helper in macOS System Settings."};}
 if([name isEqual:@"list_windows"])return Windows();if([name isEqual:@"get_window_status"])return WindowStatus(args);if([name isEqual:@"describe_window"])return Describe(args);
 if(!AXIsProcessTrusted())Refuse(@"OS_PERMISSION_REQUIRED",@"Accessibility access is not authorized by macOS.");
 if([name isEqual:@"close_window"])return CloseWindow(args);
 if([name isEqual:@"get_control_state"])return ReadControl(args);if([name isEqual:@"get_target_state"])return Capture(args,args[@"selector_scope"]);if([name isEqual:@"get_window_state"])return Observe(args);if([@[@"click",@"set_value",@"scroll"] containsObject:name])return Act(name,args);if([@[@"press_key",@"hotkey",@"type_text"] containsObject:name])return Keyboard(name,args);
 Refuse(@"CAPABILITY_UNAVAILABLE",@"Unknown native command.");return nil;
}
int main(void) { @autoreleasepool { tokens=[NSMutableDictionary dictionary];char *line=NULL;size_t capacity=0;ssize_t length;while((length=getline(&line,&capacity,stdin))>=0){@autoreleasepool{id identifier=NSNull.null;NSDictionary *response;@try{if(length>4*1024*1024)Refuse(@"REQUEST_TOO_LARGE",@"Native request exceeds limit.");NSError *error=nil;NSDictionary *request=[NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:line length:length] options:0 error:&error];if(![request isKindOfClass:NSDictionary.class]||error)Refuse(@"INVALID_REQUEST",@"Expected a JSON request.");identifier=request[@"id"]?:NSNull.null;response=@{@"id":identifier,@"result":Dispatch(request[@"name"],request[@"args"]?:@{})};}@catch(NSException *exception){response=@{@"id":identifier,@"error":exception.reason?:@"Native operation failed",@"code":exception.name?:@"NATIVE_RESULT_UNKNOWN",@"refused":exception.userInfo[@"refused"]?:@NO};}NSData *data=[NSJSONSerialization dataWithJSONObject:response options:0 error:nil];if(!data)break;fwrite(data.bytes,1,data.length,stdout);fputc('\n',stdout);fflush(stdout);}}free(line);}return 0; }
