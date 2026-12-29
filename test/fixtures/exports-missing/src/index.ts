class Room {}

export default {
  fetch: () => new Response(new Room().constructor.name),
}
