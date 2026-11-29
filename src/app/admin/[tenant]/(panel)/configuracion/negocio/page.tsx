import SettingsSection from "../SettingsSection";
import NegocioClient from "./NegocioClient";
import ReiniciarNegocio from "./ReiniciarNegocio";

export default async function NegocioPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  return (
    <SettingsSection slug="negocio">
      <NegocioClient tenant={tenant} />
      <ReiniciarNegocio tenant={tenant} />
    </SettingsSection>
  );
}
