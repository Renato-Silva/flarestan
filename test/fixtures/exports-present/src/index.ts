export { Room } from './room'
export class Signup {}

const worker = {
  fetch: () => new Response('ok'),
  scheduled() {},
  queue() {},
}

export default worker
