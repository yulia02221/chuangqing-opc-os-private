(() => {
  const encode = (bytes) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const decode = (value) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
  const key = (value, usage) => crypto.subtle.importKey("raw", decode(value), "AES-GCM", false, [usage]);
  const algorithm = (nonce, id) => ({
    name: "AES-GCM",
    iv: nonce,
    additionalData: new TextEncoder().encode(id),
  });

  async function json(url, options) {
    const response = await fetch(url, { ...options, cache: "no-store" });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error || "导入服务暂时不可用，请稍后重试。");
    return data;
  }

  window.OpcChatTransfer = {
    json,
    makeKey: () => encode(crypto.getRandomValues(new Uint8Array(32))),
    async encrypt(payload, secret, id) {
      const nonce = crypto.getRandomValues(new Uint8Array(12));
      const bytes = new TextEncoder().encode(JSON.stringify(payload));
      if (bytes.length > 260_000) throw new Error("记录太长，请减少内容后重试。");
      const cipher = await crypto.subtle.encrypt(algorithm(nonce, id), await key(secret, "encrypt"), bytes);
      return { nonce: encode(nonce), ciphertext: encode(new Uint8Array(cipher)) };
    },
    async decrypt(packet, secret, id) {
      const plaintext = await crypto.subtle.decrypt(
        algorithm(decode(packet.nonce), id), await key(secret, "decrypt"), decode(packet.ciphertext),
      );
      return JSON.parse(new TextDecoder().decode(plaintext));
    },
  };
})();
