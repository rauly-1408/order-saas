import { publicStorefrontUrl } from "@/app/lib/publicStorefrontUrl";
import QRCode from "qrcode";
import SettingsSection from "../SettingsSection";
import ConfiguracionClient from "../ConfiguracionClient";
import RepartoExterno from "../RepartoExterno";
import Repartidores from "../Repartidores";

// Envío y entrega: canales, precios, repartidores propios y reparto externo.
export default async function EntregaPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const cartaUrl = publicStorefrontUrl(tenant, true);
  const qr = await QRCode.toDataURL(cartaUrl, { width: 720, margin: 4, errorCorrectionLevel: "M" });
  return (
    <SettingsSection slug="entrega">
      <div className="space-y-7">
        <section className="rounded-2xl border border-[var(--p-line)] bg-[var(--p-bg)] p-5">
          <h2 className="text-base font-semibold">Carta en el local (QR)</h2>
          <p className="mt-1 text-sm text-[var(--p-muted)]">Los clientes ven productos, precios y descripciones y piden al personal. La carta QR no acepta pedidos, aunque actives la venta online.</p>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm font-semibold">
            <a href={cartaUrl} target="_blank" rel="noopener noreferrer" className="rounded-full border border-[var(--p-line)] px-4 py-2">Ver carta en el local</a>
            <a href={qr} download={`carta-${tenant}-qr.png`} className="rounded-full border border-[var(--p-line)] px-4 py-2">Descargar QR</a>
          </div>
        </section>
        <ConfiguracionClient tenant={tenant} />
        <Repartidores tenant={tenant} />
        <RepartoExterno tenant={tenant} />
      </div>
    </SettingsSection>
  );
}
