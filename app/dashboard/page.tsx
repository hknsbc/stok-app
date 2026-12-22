import { getMode } from "@/lib/getMode";
import { redirect } from "next/navigation";
import PetDashboard from "@/components/dashboard/PetDashboard";
import VetDashboard from "@/components/dashboard/VetDashboard";
import MarineDashboard from "@/components/dashboard/MarineDashboard";

export default async function DashboardPage() {
  const mode = await getMode();

  if (mode === "pet") return <PetDashboard />;
  if (mode === "vet") return <VetDashboard />;
  if (mode === "marine") return <MarineDashboard />;
  // Stok panelinin giriş sonrası ana ekranı "/" sayfasındadır.
  redirect("/");
}
