const el = (id) => document.getElementById(id);
let pending = JSON.parse(sessionStorage.getItem("pix-order") || "null");
function restore() {
  if (!pending) return;
  el("amount").value = pending.amount;
  el("amount").readOnly = true;
  el("ref").textContent = "Referência: " + pending.id.replaceAll("-", "");
  el("generate").textContent = "Consultar solicitação";
}
restore();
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
  pending ||= { id: crypto.randomUUID(), amount };
  sessionStorage.setItem("pix-order", JSON.stringify(pending));
  restore();
  el("generate").disabled = true;
  el("result").hidden = true;
  el("another").hidden = true;
  el("message").textContent = "Solicitando cobrança…";
  try {
    const response = await fetch("/api/charge", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": pending.id,
      },
      body: JSON.stringify({ amount: pending.amount }),
    });
    const r = await response.json().catch(() => null);
    if (!r) throw Error("O servidor não retornou os dados da cobrança. Consulte novamente com a mesma referência.");
    if (!response.ok) {
      if (response.status === 409) el("another").hidden = false;
      throw Error(r.error);
    }
    el("qr").src = r.qrCode;
    el("payload").value = r.pixCode;
    el("recipient").textContent =
      r.recipient + " · R$ " + r.amount.replace(".", ",");
    el("expires").textContent =
      r.expiresAt ? "Expira em " + new Date(r.expiresAt).toLocaleString("pt-BR") : "Validade não informada pelo provedor.";
    el("result").hidden = false;
    el("another").hidden = false;
    el("message").textContent = r.status;
  } catch (e) {
    el("message").textContent = e.message || "Serviço indisponível.";
  } finally {
    el("generate").disabled = false;
  }
};
el("another").onclick = () => {
  sessionStorage.removeItem("pix-order");
  location.reload();
};
el("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(el("payload").value);
    el("message").textContent = "Código copiado.";
  } catch {
    el("payload").select();
  }
};
