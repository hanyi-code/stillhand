#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#include <assert.h>

static NSUInteger batches;
static BOOL failBatch,failChildren;
static NSDictionary *Object(AXUIElementRef element){return (__bridge NSDictionary*)element;}
static AXError CopyAttribute(AXUIElementRef element,CFStringRef name,CFTypeRef *value){
 if(failChildren&&CFEqual(name,kAXChildrenAttribute))return kAXErrorCannotComplete;
 id found=Object(element)[@"attributes"][(__bridge NSString*)name];if(!found)return kAXErrorAttributeUnsupported;*value=CFRetain((__bridge CFTypeRef)found);return kAXErrorSuccess;
}
static AXError CopyAttributes(AXUIElementRef element,CFArrayRef names,AXCopyMultipleAttributeOptions options,CFArrayRef *values){
 batches++;if(failBatch)return kAXErrorCannotComplete;NSMutableArray *output=[NSMutableArray array];for(NSString *name in (__bridge NSArray*)names)[output addObject:Object(element)[@"attributes"][name]?:NSNull.null];*values=(CFArrayRef)CFBridgingRetain(output);return kAXErrorSuccess;
}
static AXError IsSettable(AXUIElementRef element,CFStringRef name,Boolean *yes){*yes=[Object(element)[@"settable"] containsObject:(__bridge NSString*)name];return kAXErrorSuccess;}
static AXError CopyActions(AXUIElementRef element,CFArrayRef *actions){*actions=(CFArrayRef)CFBridgingRetain(Object(element)[@"actions"]?:@[]);return kAXErrorSuccess;}
#define AXUIElementCopyAttributeValue CopyAttribute
#define AXUIElementCopyMultipleAttributeValues CopyAttributes
#define AXUIElementIsAttributeSettable IsSettable
#define AXUIElementCopyActionNames CopyActions
#define main StillhandNativeMain
#include "../native/macos/Desktop.m"
#undef main

int main(void){@autoreleasepool{
 NSDictionary *attrs=@{@"AXRole":@"AXTextField",@"AXTitle":@"Input",@"AXValue":@"中文",@"AXEnabled":@YES,@"AXSelected":@NO};
 NSDictionary *field=@{@"attributes":attrs,@"settable":@[@"AXValue"]};AXUIElementRef element=(__bridge AXUIElementRef)field;
 NSDictionary *batch=SnapshotRow(field,0,@"test:0",nil);assert(batches==1);assert([batch[@"value"] isEqual:@"中文"]);assert([batch[@"actions"] containsObject:@"set_value"]);
 failBatch=YES;NSDictionary *fallback=SnapshotRow(field,0,@"test:0",nil);assert([batch isEqual:fallback]);failBatch=NO;
 NSMutableDictionary *protectedAttrs=[attrs mutableCopy];protectedAttrs[@"AXSubrole"]=@"AXSecureTextField";NSDictionary *secure=@{@"attributes":protectedAttrs,@"settable":@[@"AXValue"]};assert(!SnapshotRow(secure,0,@"test:1",nil)[@"value"]);
 BOOL incomplete=NO;assert(SnapshotChildren(element,&incomplete).count==0&&!incomplete);failChildren=YES;assert(SnapshotChildren(element,&incomplete).count==0&&incomplete);failChildren=NO;
 assert(SnapshotRow(@{@"attributes":@{}},0,@"test:2",nil)==nil);
 puts("macOS snapshot checks passed");
 }return 0;}
