import LegalPage from "@/components/legal/LegalPage";

export const metadata = { title: "Hakkımızda" };

export default function AboutPage() {
  return (
    <LegalPage
      title="Hakkımızda"
      lastUpdated="3 Kasım 2026"
      intro="Marssoft, Türkiye'deki küçük ve orta ölçekli işletmeler için bulut tabanlı yönetim yazılımları geliştirir. Amacımız; stok, cari, satış ve günlük operasyon işlerini karmaşık kurulumlar olmadan, tarayıcıdan ve mobil cihazdan yönetilebilir hale getirmektir."
      sections={[
        {
          heading: "Ürünlerimiz",
          body: [
            "Her sektörün ihtiyacı farklıdır; bu nedenle ortak bir altyapı üzerinde sektöre özel paneller sunuyoruz:",
            {
              list: [
                "StokPanel (stok.marssoft.com.tr): Stok, cari, alış/satış ve raporlama yönetimi",
                "PetPanel (pet.marssoft.com.tr): Petshoplar için stok, SKT takibi ve pet kartları",
                "VetPanel (vet.marssoft.com.tr): Veteriner klinikleri için hasta, aşı ve muayene takibi",
                "MarinePanel (marine.marssoft.com.tr): Marina ve tekne servisleri için tekne kartı, bakım ve yedek parça yönetimi",
              ],
            },
          ],
        },
        {
          heading: "Yaklaşımımız",
          body: [
            "Verilerinizin güvenliği ve sürekliliği önceliğimizdir. Tüm bağlantılar SSL/TLS ile şifrelenir, kart bilgileriniz sistemlerimizde saklanmaz; ödemeler lisanslı ödeme kuruluşu iyzico altyapısı üzerinden gerçekleştirilir. Google Drive yedekleme ve Excel dışa aktarma özellikleriyle verileriniz her zaman sizin kontrolünüzde kalır.",
          ],
        },
        {
          heading: "Şirket Bilgileri",
          body: [
            {
              list: [
                "Unvan: Mars Yazılım ve Bilişim Sistemleri",
                "Mersis No: 3476249195000011",
                "Ticaret Sicil No: 18968-5",
                "Adres: Küçükbakkalköy Mah. Selvili Sk. No: 4 İç Kapı No: 20 Ataşehir/İstanbul",
                "E-posta: pazarlama@marssoft.com.tr",
                "Telefon / WhatsApp: +90 544 722 19 35",
              ],
            },
          ],
        },
        {
          heading: "İletişim",
          body: [
            "Soru, öneri ve destek talepleriniz için pazarlama@marssoft.com.tr adresine e-posta gönderebilir veya WhatsApp üzerinden bize ulaşabilirsiniz. Satış sonrası destek talepleri en geç 1 iş günü içinde yanıtlanır.",
          ],
        },
      ]}
    />
  );
}
