const el = (id) => document.getElementById(id);
// Uma intenção sem confirmação mantém sua referência, inclusive depois de recarregar.
const storageKey = "pix-pending-amounts";
const intents = JSON.parse(sessionStorage.getItem(storageKey) || "{}");
const previous = JSON.parse(sessionStorage.getItem("pix-order") || "null");
if (previous && typeof previous.amount === "string" && previous.id) {
  const amount = Number(previous.amount.replace(",", ".")).toFixed(2);
  intents[amount] = previous.id;
  sessionStorage.setItem(storageKey, JSON.stringify(intents));
  sessionStorage.removeItem("pix-order");
}
el("amount").oninput = () => {
  el("result").hidden = true;
  el("message").textContent = "";
  el("ref").textContent = "";
};
document.querySelector("form").onsubmit = async (event) => {
  event.preventDefault();
  if (el("generate").disabled) return;
  const amount = el("amount").value.trim();
  if (
    !/^\d{1,7}([.,]\d{1,2})?$/.test(amount) ||
    Number(amount.replace(",", ".")) <= 0 ||
    Number(amount.replace(",", ".")) > 100000
  ) {
    el("message").textContent =
      "Informe um valor entre R$ 0,01 e R$ 100.000,00.";
    return;
  }
  const normalized = Number(amount.replace(",", ".")).toFixed(2);
  const key = intents[normalized] || crypto.randomUUID();
  intents[normalized] = key;
  sessionStorage.setItem(storageKey, JSON.stringify(intents));
  el("ref").textContent = "Referência: " + key.replaceAll("-", "");
  el("amount").readOnly = true;
  el("generate").disabled = true;
  el("result").hidden = true;
  el("message").textContent = "Solicitando cobrança…";
  try {
    const response = await fetch("/api/charge", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify({ amount: normalized }),
    });
    const r = await response.json().catch(() => null);
    if (!r) throw Error("O servidor não retornou os dados da cobrança. Consulte novamente com a mesma referência.");
    if (!response.ok) {
      if (r.closed === true) { delete intents[normalized]; sessionStorage.setItem(storageKey, JSON.stringify(intents)); }
      throw Error(r.error);
    }
    el("qr").src = r.qrCode;
    el("payload").value = r.pixCode;
    el("recipient").textContent =
      r.recipient + " · R$ " + r.amount.replace(".", ",");
    el("expires").textContent =
      r.expiresAt ? "Expira em " + new Date(r.expiresAt).toLocaleString("pt-BR") : "Validade não informada pelo provedor.";
    el("result").hidden = false;
    el("payment").hidden = !r.paymentUrl;
    if (r.paymentUrl) el("payment-link").href = r.paymentUrl;
    else el("payment-link").removeAttribute("href");
    delete intents[normalized];
    sessionStorage.setItem(storageKey, JSON.stringify(intents));
    el("message").textContent = r.status;
  } catch (e) {
    el("message").textContent = e.message || "Serviço indisponível.";
  } finally {
    el("generate").disabled = false;
    el("amount").readOnly = false;
  }
};
el("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(el("payload").value);
    el("message").textContent = "Código copiado.";
  } catch {
    el("payload").select();
    el("message").textContent = "Código selecionado. Use a opção Copiar do navegador.";
  }
};
