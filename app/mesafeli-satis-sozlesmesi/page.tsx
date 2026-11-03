import LegalPage from "@/components/legal/LegalPage";

export const metadata = { title: "Mesafeli Satış Sözleşmesi" };

export default function DistanceSalesPage() {
  return (
    <LegalPage
      title="Mesafeli Satış Sözleşmesi"
      lastUpdated="3 Kasım 2026"
      intro="İşbu Mesafeli Satış Sözleşmesi, 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği hükümlerine uygun olarak, aşağıda bilgileri yer alan Satıcı ile Alıcı arasında elektronik ortamda kurulmuştur. Alıcı, ödeme öncesinde sözleşmeyi okuyup onaylamakla bağlayıcı olduğunu kabul eder."
      sections={[
        {
          heading: "Taraflar",
          body: [
            "SATICI:",
            {
              list: [
                "Unvan: Mars Yazılım ve Bilişim Sistemleri",
                "Mersis No: 3476249195000011",
                "Ticaret Sicil No: 18968-5",
                "Adres: Küçükbakkalköy Mah. Selvili Sk. No: 4 İç Kapı No: 20 Ataşehir/İstanbul",
                "E-posta: pazarlama@marssoft.com.tr",
              ],
            },
            "ALICI: Sipariş sırasında ad-soyad/unvan, e-posta, telefon ve fatura bilgilerini bildiren ve hizmeti satın alan gerçek veya tüzel kişidir. Alıcı'nın bilgileri sipariş kaydında yer alır.",
          ],
        },
        {
          heading: "Sözleşmenin Konusu",
          body: [
            "Sözleşmenin konusu; Alıcı'nın Satıcı'ya ait stok.marssoft.com.tr, pet.marssoft.com.tr, vet.marssoft.com.tr veya marine.marssoft.com.tr alan adlarında sunulan bulut tabanlı yönetim yazılımı aboneliğini satın almasına ilişkin tarafların hak ve yükümlülükleridir.",
          ],
        },
        {
          heading: "Hizmetin Nitelikleri ve Bedeli",
          body: [
            "Hizmetin türü, kapsamı, abonelik süresi ve KDV hariç bedeli, sipariş öncesinde Abonelik sayfasında ve ödeme ekranında Alıcı'ya gösterilir. Belirtilen bedel, Alıcı'nın onayladığı sipariş özetindeki tutardır. Fiyatlar Türk Lirası cinsindendir ve yürürlükteki KDV oranı uygulanır.",
          ],
        },
        {
          heading: "Ödeme",
          body: [
            "Ödeme; Visa, Mastercard ve Troy markalı kredi/banka kartlarıyla, lisanslı ödeme kuruluşu iyzico altyapısı üzerinden 3D Secure doğrulamasıyla alınır. Kart bilgileri Satıcı tarafından saklanmaz. Anlaşma sağlanması halinde banka havalesi/EFT ile de ödeme yapılabilir.",
          ],
        },
        {
          heading: "Teslimat (İfa)",
          body: [
            "Hizmet dijital ortamda sunulduğundan fiziksel teslimat yapılmaz. Ödemenin onaylanmasından sonra abonelik Alıcı hesabına anında tanımlanır; onaya tabi hesaplarda en geç 1 iş günü içinde etkinleştirilir. Teslimat ücreti alınmaz. Ayrıntılar için Teslimat ve İade Şartları sayfasına bakınız.",
          ],
        },
        {
          heading: "Cayma Hakkı",
          body: [
            "Tüketici sıfatıyla alışveriş yapan Alıcı, hizmetin ifasına başlanmadan önce 14 gün içinde cayma hakkına sahiptir. Ancak Yönetmeliğin 15. maddesi uyarınca, Alıcı'nın onayıyla ifasına başlanan hizmetlerde cayma hakkı sona erer. Alıcı, ödemeyi tamamlamakla abonelik hizmetinin hemen ifasına başlanmasını onaylamış sayılır.",
            "Ticari amaçla yapılan satın alımlarda tüketici cayma hakkı uygulanmaz.",
          ],
        },
        {
          heading: "Alıcı'nın Yükümlülükleri",
          body: [
            "Alıcı, sipariş sırasında verdiği bilgilerin doğruluğunu, hesap bilgilerinin gizliliğini ve hizmeti Kullanım Şartları'na uygun kullanmayı kabul eder. Alıcı'nın kendi hatasından kaynaklanan erişim sorunlarından Satıcı sorumlu değildir.",
          ],
        },
        {
          heading: "Satıcı'nın Yükümlülükleri",
          body: [
            "Satıcı, hizmeti sözleşmede belirtilen nitelikte sunmayı taahhüt eder. Planlı bakım ve mücbir sebepler (doğal afet, altyapı sağlayıcı kesintileri, siber saldırılar vb.) nedeniyle oluşabilecek geçici erişim kesintilerinden dolayı sorumluluk, yürürlükteki mevzuatın izin verdiği ölçüde sınırlıdır.",
          ],
        },
        {
          heading: "Kişisel Veriler",
          body: [
            "Sipariş kapsamında paylaşılan kişisel veriler, 6698 sayılı KVKK ve Gizlilik Politikası / Aydınlatma Metni'nde belirtilen amaçlarla, sözleşmenin ifası ve yasal yükümlülükler için işlenir.",
          ],
        },
        {
          heading: "Uyuşmazlıkların Çözümü",
          body: [
            "İşbu sözleşmeden doğan uyuşmazlıklarda, ilan edilen değerler dâhilinde Alıcı'nın yerleşim yerindeki veya Satıcı'nın bulunduğu yerdeki Tüketici Hakem Heyetleri ile Tüketici Mahkemeleri yetkilidir. Ticari alımlarda İstanbul Mahkemeleri ve İcra Daireleri yetkilidir.",
          ],
        },
        {
          heading: "Yürürlük",
          body: [
            "Alıcı, sipariş sürecinde bu sözleşmenin tüm koşullarını okuyup kabul ettiğini elektronik ortamda onaylar. Sözleşme, onay anında yürürlüğe girer.",
          ],
        },
      ]}
    />
  );
}
