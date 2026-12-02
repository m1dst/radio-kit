/** A tiny Worker the kit's workers tests run against (the auth/http modules under test supply the routes). */
export default {
  async fetch(): Promise<Response> {
    return new Response('radio-kit test worker', { status: 404 });
  },
};
