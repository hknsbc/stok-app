import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import type { Ekstre, EkstreSatir } from "@/lib/ekstre";

type Ham = {
  sira: number | string; tarih: string; islem_turu: string; belge_no: string | null; aciklama: string | null;
  borc: number | string; alacak: number | string; bakiye: number | string;
};

// cari_ekstre(): başlangıçtan önceki bakiye "Devir" satırı olarak en üstte gelir.
export async function ekstreGetir(cariId: string, bas: string, bit: string): Promise<{ ekstre: Ekstre | null; hata: string | null }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ekstre: null, hata: "Oturum bulunamadı." };

  const [satirRes, cariRes, profRes] = await Promise.all([
    fetchAllRows<Ham>((f, t) => supabase.rpc("cari_ekstre", { p_cari: cariId, p_bas: bas, p_bit: bit }).range(f, t)),
    supabase.from("customers").select("*").eq("id", cariId).single(),
    supabase.from("profiles").select("company_name").eq("id", user.id).single(),
  ]);
  if (satirRes.error) return { ekstre: null, hata: satirRes.error.message };
  if (cariRes.error || !cariRes.data) return { ekstre: null, hata: "Cari hesap bulunamadı." };

  const satirlar: EkstreSatir[] = (satirRes.data ?? []).map((s) => ({
    sira: Number(s.sira), tarih: s.tarih, islem_turu: s.islem_turu, belge_no: s.belge_no, aciklama: s.aciklama,
    borc: Number(s.borc), alacak: Number(s.alacak), bakiye: Number(s.bakiye),
  }));

  return {
    hata: null,
    ekstre: {
      firma: (profRes.data?.company_name as string | null) ?? user.email ?? "",
      cari: {
        ad: cariRes.data.name, tip: cariRes.data.type ?? "musteri",
        telefon: cariRes.data.phone, email: cariRes.data.email, adres: cariRes.data.address,
        firmaAdi: cariRes.data.company_name, vergiDairesi: cariRes.data.tax_office,
        vergiNo: cariRes.data.tax_number, faturaAdresi: cariRes.data.billing_address,
      },
      bas, bit, satirlar,
    },
  };
}
