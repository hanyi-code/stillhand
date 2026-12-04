import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';

export class McpClient {
  constructor({command, args = [], env = {}, cwd, onRequest, timeoutMs = 60_000, closeTimeoutMs = 3000}) {
    this.options = {command, args, env, cwd};
    this.onRequest = onRequest;
    this.timeoutMs = timeoutMs;
    this.closeTimeoutMs = closeTimeoutMs;
    this.pending = new Map();
    this.nextId = 0;
  }
  async connect() {
    if (this.connection) return this.connection;
    this.connection = (async () => {
      const {command, args, env, cwd} = this.options;
      this.child = spawn(command, args, {shell: false, windowsHide: true, cwd, env: {...process.env, ...env}, stdio: ['pipe', 'pipe', 'pipe']});
      this.child.stderr.on('data', () => {});
      this.child.stdin.on('error', error => this.rejectAll(error));
      this.child.on('error', error => this.rejectAll(error));
      this.child.on('exit', (code, signal) => this.rejectAll(Error(`MCP backend disconnected (${code ?? signal}); reobserve before any further input.`)));
      const lines = createInterface({input: this.child.stdout});
      lines.on('line', line => { this.receive(line).catch(error => this.rejectAll(error)); });
      const initialized = await this.request('initialize', {protocolVersion: '2025-06-18', capabilities: {elicitation: {form: {}}}, clientInfo: {name: 'stillhand', version: '0.1.0'}});
      this.notify('notifications/initialized');
      this.serverInfo = initialized.serverInfo;
      this.catalog = (await this.request('tools/list', {})).tools;
      return this;
    })();
    return this.connection;
  }
  send(message) {
    if (!this.child?.stdin.writable) throw Error('MCP backend is not writable.');
    this.child.stdin.write(JSON.stringify({jsonrpc: '2.0', ...message}) + '\n');
  }
  notify(method, params) { this.send({method, ...(params === undefined ? {} : {params})}); }
  request(method, params, {timeoutMs=this.timeoutMs}={}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        try { this.notify('notifications/cancelled', {requestId: id, reason: 'Stillhand deadline'}); } catch {}
        reject(Error(`RESULT_UNKNOWN_AFTER_TIMEOUT: ${method}; do not retry input automatically.`));
      }, timeoutMs);
      this.pending.set(id, {resolve, reject, timer});
      try { this.send({id, method, params}); }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }
  async receive(line) {
    if (Buffer.byteLength(line) > 32 * 1024 * 1024) throw Error('MCP response exceeds the 32 MiB limit.');
    let message;
    try { message = JSON.parse(line); } catch { throw Error('MCP backend emitted invalid JSON.'); }
    if (message.method && message.id !== undefined) {
      try {
        const result = message.method === 'ping' ? {} : message.method === 'elicitation/create' && this.onRequest
          ? await this.onRequest(message.method, message.params) : {action: 'cancel'};
        this.send({id: message.id, result});
      } catch { this.send({id: message.id, error: {code: -32603, message: 'Host approval request failed.'}}); }
      return;
    }
    const pending = this.pending.get(message.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(message.id);
    if (message.error) pending.reject(Error(message.error.message));
    else pending.resolve(message.result);
  }
  rejectAll(error) {
    for (const entry of this.pending.values()) { clearTimeout(entry.timer); entry.reject(error); }
    this.pending.clear();
  }
  async call(name, args = {}, options) {
    await this.connect();
    const result = await this.request('tools/call', {name, arguments: args}, options);
    if (result.isError) {
      const error = Error(result.content?.filter(c => c.type === 'text').map(c => c.text).join('\n') || 'Driver refused the operation.');
      error.code = result.structuredContent?.code ?? result.structuredContent?.error?.code ?? 'BACKEND_REFUSED';
      error.result = result;
      throw error;
    }
    return result;
  }
  async close() {
    if (!this.child) return;
    const child = this.child;
    child.stdin.end();
    if (child.exitCode === null && child.signalCode === null) await new Promise(resolve => {
      const timer = setTimeout(() => { child.kill(); resolve(); }, this.closeTimeoutMs);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
    this.rejectAll(Error('MCP client closed.'));
  }
}
