// Vercel Function. O navegador recebe somente a resposta normalizada.
module.exports = async function charge(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  const env = process.env;
  if (!env.PUBLIC_ORIGIN || req.headers.origin !== env.PUBLIC_ORIGIN)
    return res.status(403).end();
  if (!/^application\/json\b/i.test(req.headers["content-type"] || ""))
    return res.status(415).end();
  const key = req.headers["idempotency-key"];
  const amount = req.body?.amount;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      key || "",
    ) ||
    typeof amount !== "string" ||
    !/^\d{1,7}([.,]\d{1,2})?$/.test(amount)
  )
    return res.status(400).json({ error: "Valor ou identificador inválido." });
  try {
    const url = new URL(env.TUNNEL_ORIGIN);
    if (
      url.protocol !== "https:" ||
      url.origin !== env.TUNNEL_ORIGIN ||
      !env.CF_ACCESS_CLIENT_ID ||
      !env.CF_ACCESS_CLIENT_SECRET ||
      !env.PIX_BRIDGE_SECRET
    )
      throw Error();
    const upstream = await fetch(new URL("/charge", url), {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": key,
        Authorization: "Bearer " + env.PIX_BRIDGE_SECRET,
        "CF-Access-Client-Id": env.CF_ACCESS_CLIENT_ID,
        "CF-Access-Client-Secret": env.CF_ACCESS_CLIENT_SECRET,
      },
      body: JSON.stringify({ amount }),
    });
    const data = await upstream.json();
    if (!upstream.ok)
      return res
        .status(upstream.status)
        .json({ error: data.error || "Emissão indisponível." });
    if (data.simulated !== false) throw Error();
    const {
      id,
      amount: value,
      recipient,
      qrCode,
      pixCode,
      expiresAt,
      status,
    } = data;
    return res
      .status(200)
      .json({
        id,
        amount: value,
        recipient,
        qrCode,
        pixCode,
        expiresAt,
        status,
      });
  } catch {
    return res
      .status(503)
      .json({
        error: "Serviço indisponível. Guarde o identificador para consulta.",
      });
  }
};
