export async function upstream(
  url: string,
  accept: string,
  agent = "OPC-Radar/1.0",
  acceptsRedirect?: (url: string) => boolean,
) {
  const signal = AbortSignal.timeout(9_000);
  const init = {
    redirect: acceptsRedirect ? "manual" as const : "error" as const,
    signal,
    headers: { Accept: accept, "Accept-Encoding": "gzip, br", "User-Agent": agent },
  };
  let response = await fetch(url, init);
  for (let hops = 0; acceptsRedirect && [301, 302, 303, 307, 308].includes(response.status) && hops < 2; hops++) {
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location) throw new Error("Missing publisher redirect");
    url = new URL(location, url).href;
    if (!acceptsRedirect(url)) throw new Error("Unexpected publisher redirect");
    response = await fetch(url, init);
  }
  const reader = response.body?.getReader();
  if (!reader || !response.ok) {
    await reader?.cancel();
    throw new Error("Unexpected upstream response");
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.length;
    if (bytes > 1_500_000) {
      await reader.cancel();
      throw new Error("Upstream response exceeds size limit");
    }
    chunks.push(chunk.value);
  }
  const body = Buffer.concat(chunks);
  const declared = (response.headers.get("content-type") ?? "") + "\n" + body.subarray(0, 4096).toString("ascii");
  return /(?:charset|encoding)\s*=\s*["']?gb(?:k|2312|18030)\b/i.test(declared)
    ? new TextDecoder("gb18030").decode(body)
    : body.toString("utf8");
}
