/** Fetch and unpack an asset that was gzipped to keep the page small. */
export async function fetchGzipped(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  const unpacked = response.body!.pipeThrough(new DecompressionStream('gzip'));
  return new Response(unpacked).arrayBuffer();
}
