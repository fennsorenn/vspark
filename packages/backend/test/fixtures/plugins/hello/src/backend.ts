// Fixture: a plugin's backend module. Node classes use the injected SDK's
// decorators, defined inside the factory.
export default function backend(sdk: any) {
  const { Node, SignalNode, eventIn, eventOut, valueIn, valueOut } = sdk.signal;
  let ctx: any;

  @SignalNode({ label: 'Hello: Greet', tags: ['hello'], color: '#3a7a5a' })
  class HelloGreet extends Node {
    static readonly kind = 'hello_greet';
    @valueIn('name', 'String') name!: () => string | undefined;
    @eventOut('done', 'Trigger') done!: { emit(v: unknown): void };
    @valueOut('text', 'String') text = (): string => `Hello, ${this.name() ?? (this as any).config.name ?? ''}!`;
    @eventIn('fire', 'Trigger')
    onFire(): void {
      const projectId = (this as any).config._projectId;
      if (projectId) ctx.data.publish(projectId, { helloGreeting: this.text() });
      ctx.storage.set('greetings', (ctx.storage.get('greetings') ?? 0) + 1);
      this.done.emit(undefined);
    }
  }

  return {
    activate(c: any) {
      ctx = c;
      c.nodes.register(HelloGreet);
      c.http.router().get('/ping', (_req: any, res: any) => res.json({ pong: true, config: c.config }));
      c.accounts.defineProvider({
        id: 'svc',
        label: 'account.provider',
        auth: { kind: 'oauth_pkce', authorizeUrl: 'https://example.test/authorize', tokenUrl: 'https://example.test/token', scopes: ['a'], appFields: [{ path: 'clientId', control: 'text', label: 'account.clientId' }] },
        fetchIdentity: async (t: any) => ({ label: `user-${t.accessToken}`, identity: { token: t.accessToken } }),
      });
      // SDK 0.2.2: an account made of typed-in values.
      c.accounts.defineProvider({
        id: 'key',
        label: 'account.keyProvider',
        auth: {
          kind: 'api_key',
          fields: [
            { path: 'baseUrl', control: 'text', label: 'account.baseUrl', required: true },
            { path: 'apiKey', control: 'text', label: 'account.apiKey', secret: true },
          ],
        },
      });
      // SDK 0.2.3: a status circle that "downloads" when clicked, and a
      // button that speaks (a tiny wav) or fails (name "fail").
      const runs: Record<string, unknown>[] = [];
      c.status.set('name', { state: 'missing', action: 'hello_fetch' });
      c.commands.handle('hello_fetch', () => {
        c.status.set('name', { state: 'ready' });
        runs.push({ command: 'hello_fetch' });
      });
      c.commands.handle('hello_echo', (values: any, cmd: any) => {
        runs.push({ command: 'hello_echo', values, projectId: cmd.projectId });
        if (values.name === 'fail') return { error: 'error.echo' };
        const wav = new Uint8Array(44 + 8);
        wav.set([0x52, 0x49, 0x46, 0x46], 0);
        return { audio: { data: wav, mime: 'audio/wav', volume: 0.5 } };
      });
      c.http.router().get('/runs', (_req: any, res: any) => res.json(runs));
      (globalThis as any).__helloActivations = ((globalThis as any).__helloActivations ?? 0) + 1;
      c.onDispose(() => {
        (globalThis as any).__helloDisposed = true;
      });
    },
  };
}
