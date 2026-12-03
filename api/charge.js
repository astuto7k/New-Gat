// Vercel Function. O navegador recebe somente a resposta normalizada.
module.exports = async function charge(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({error:"Use POST para solicitar uma cobrança."});
  const env = process.env;
  if (!["https://newgat.vercel.app", env.PUBLIC_ORIGIN].filter(Boolean).includes(req.headers.origin))
    return res.status(403).json({error:"Origem não autorizada."});
  if (!/^application\/json\b/i.test(req.headers["content-type"] || ""))
    return res.status(415).json({error:"Envie os dados como JSON."});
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
  const [whole, fraction = ""] = amount.replace(",", ".").split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (cents < 1 || cents > 10000000)
    return res.status(400).json({ error: "Valor fora do intervalo de emissão." });
  const requested = (cents / 100).toFixed(2);
  try {
    if (!env.TUNNEL_ORIGIN || !env.CF_ACCESS_CLIENT_ID || !env.CF_ACCESS_CLIENT_SECRET || !env.PIX_BRIDGE_SECRET) return res.status(503).json({error:"Emissão indisponível. A conexão com o servidor de cobranças ainda não foi configurada."});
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
      body: JSON.stringify({ amount: requested }),
    });
    const data = await upstream.json();
    if (!upstream.ok)
      return res
        .status(upstream.status)
        .json({ error: data.error || "Emissão indisponível." });
    if (data.simulated !== false) throw Error();
    // A Efí valida valor.original e txid no adaptador. O adaptador de portal
    // sinaliza explicitamente se encontrou o valor no próprio BR Code.
    const verified = data.amountInCode === true ||
      (data.amountInCode === undefined && data.id === key.replaceAll("-", "").toLowerCase()
        && Date.parse(data.expiresAt) > Date.now());
    if (!verified || data.amount !== requested || !data.pixCode || !data.qrCode)
      return res.status(502).json({ error: "O provedor não confirmou um Pix para R$ " + requested.replace(".", ",") + ". Guarde a referência para consulta." });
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
        paymentUrl: safePaymentUrl(data.paymentUrl),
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

function safePaymentUrl(value) {
  if (typeof value !== "string" || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
}
