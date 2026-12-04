function fail(code,message,result){const error=Error(message);error.code=code;error.result=result;throw error;}
// Default input never escalates to foreground. Native foreground consent is per operation.
export async function sendKeyboard(device,method,args,{focusPolicy='auto',signal,onDispatch=()=>{}}={}){
  const tool=device.client.catalog.find(t=>t.name===method);
  const modes=tool?.inputSchema?.properties?.delivery_mode?.enum??[];
  if(!tool)fail('CAPABILITY_UNAVAILABLE',`The driver does not advertise ${method}.`);
  let requested=focusPolicy==='foreground'?'foreground':'background';
  if(!modes.includes(requested))fail('KEYBOARD_MODE_UNAVAILABLE',`The driver does not advertise ${requested} keyboard delivery.`);
  async function send(mode){
    if(signal?.aborted)fail('REQUEST_CANCELLED','Keyboard request cancelled.');
    onDispatch();
    const timeoutMs=method==='type_text'?Math.max(60000,5000+(args.text?.length??0)*50):60000;
    const result=await device.client.call(method,{...args,delivery_mode:mode},{timeoutMs});
    const proof=result.structuredContent??{};
    if(proof.effect==='refused')fail(proof.error?.code??proof.code??'BACKEND_REFUSED','The driver refused keyboard input.',result);
    if(proof.delivery?.mode&&!['not_applicable',mode].includes(proof.delivery.mode))fail('KEYBOARD_RESULT_UNKNOWN','Driver delivery differs from the requested mode; inspect state before further input.',result);
    return {result,requested_mode:mode,actual_mode:proof.delivery?.mode??'unknown'};
  }
  return {...await send(requested),focus_policy:focusPolicy};
}
