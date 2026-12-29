export interface Binding {
  get(): string
}

// A type alias on purpose: the other fixtures use an interface.
export type Env = {
  DOT: Binding
  BRACKETS: Binding
  CHAINED: Binding
  DESTRUCTURED: Binding
  RENAMED: Binding
  THIS: Binding
}

// The part of the environment one module needs.
interface MapEnv {
  SLICE: Binding
  SHARED?: string
}

interface OtherEnv {
  SHARED: Binding
}

// The first use is fine by its type. It must not hide the second one.
export const first = (env: MapEnv) => [env.SLICE, env.SHARED]
export const second = (env: OtherEnv) => env.SHARED

export class Room {
  env: Env

  constructor(env: Env) {
    this.env = env
  }

  read() {
    return this.env.THIS
  }
}
