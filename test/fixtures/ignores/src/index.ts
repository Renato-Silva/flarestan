let user: string | null = null
let last: Response | undefined

export default {
  async fetch(request: Request): Promise<Response> {
    // flarestan-ignore-next-line request-data-in-global -- only one user can reach this Worker
    user = request.url
    /* flarestan-ignore-next-line request-data-in-global -- block comments work too */
    user = request.url

    // flarestan-ignore-next-line request-data-in-global
    user = request.url
    // flarestan-ignore-next-line -- no rule
    user = request.url
    // flarestan-ignore-next-line request-data -- wrong name
    user = request.url
    // flarestan-ignore-next-line shared-io-object -- another rule
    user = request.url
    // flarestan-ignore-next-line request-data-in-global -- too far away

    user = request.url
    const text = '// flarestan-ignore-next-line request-data-in-global -- not a comment'
    user = request.url
    return last ?? new Response(user + text)
  },
}
