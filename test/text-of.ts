/** The body of a response as text, piece by piece as it arrives. */
export function textOf({ body }: Response): ReadableStream<string> {
  if (!body) throw new Error("the response has no body");
  return body.pipeThrough(new TextDecoderStream());
}
