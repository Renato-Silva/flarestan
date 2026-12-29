// Like the file that `cf workers types` generates.
type __Config = import('cf/config').UnwrapConfig<typeof import('../../cloudflare.config').default>
type __WorkerConfig = import('cf/config').UnwrapConfig<__Config['worker']>
type __Env = import('cf/config').InferEnv<__WorkerConfig>

declare namespace Cloudflare {
  interface Env extends __Env {}
}
interface Env extends Cloudflare.Env {}
