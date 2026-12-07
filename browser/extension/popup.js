const api=globalThis.chrome;
async function refresh(){const state=await api.runtime.sendMessage({method:'status'});document.getElementById('connect').hidden=state.connected;document.getElementById('status').textContent=state.connected?'Connected to the local browser host.':state.error??'Install the Stillhand browser host, then connect.';}
document.getElementById('connect').addEventListener('click',async()=>{await api.runtime.sendMessage({method:'connect'});await refresh();});refresh();
