import LegalPage from "@/components/legal/LegalPage";

export const metadata = { title: "Teslimat ve İade Şartları" };

export default function DeliveryRefundPage() {
  return (
    <LegalPage
      title="Teslimat ve İade Şartları"
      lastUpdated="3 Kasım 2026"
      intro="Marssoft tarafından sunulan hizmetler bulut tabanlı yazılım abonelikleridir (SaaS). Fiziksel bir ürün satışı veya kargo gönderimi yapılmaz. Bu sayfa, dijital hizmetin teslimine ve iade/iptal koşullarına ilişkin esasları açıklar."
      sections={[
        {
          heading: "Teslimat (Hizmetin Başlatılması)",
          body: [
            "Hizmet elektronik ortamda sunulur; kargo veya fiziksel teslimat söz konusu değildir, bu nedenle teslimat ücreti alınmaz.",
            {
              list: [
                "Ödemenin onaylanmasının ardından abonelik hesabınıza anında tanımlanır ve seçtiğiniz plana ait özellikler kullanıma açılır.",
                "Hesabınızın onaya tabi olduğu durumlarda aktivasyon, en geç 1 iş günü içinde yapılır ve e-posta ile bildirilir.",
                "Hizmete, kayıt sırasında belirlediğiniz e-posta ve şifre ile ilgili alan adı (stok / pet / vet / marine.marssoft.com.tr) üzerinden erişilir.",
              ],
            },
          ],
        },
        {
          heading: "Ücretsiz Deneme",
          body: [
            "Sunulan planlarda belirtilen ücretsiz deneme süresi boyunca ödeme alınmaz. Deneme süresi sonunda ücretli plana geçiş sizin onayınıza bağlıdır; onayınız olmadan ücretlendirme yapılmaz.",
          ],
        },
        {
          heading: "Cayma Hakkı",
          body: [
            "6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği kapsamında tüketici sıfatıyla yapılan alışverişlerde, hizmetin ifasına başlanmadan önce 14 gün içinde herhangi bir gerekçe göstermeksizin cayma hakkınız vardır.",
            "Abonelik ödemesi sonrasında hizmet anında kullanıma açıldığından, ifasına tüketicinin onayıyla başlanan hizmetlerde cayma hakkı Yönetmelik'in 15. maddesi uyarınca sona erer. Siparişi onaylayarak, hizmetin hemen ifasına başlanmasını kabul etmiş olursunuz.",
            "Ticari amaçla (işletme adına) yapılan satın alımlarda tüketici mevzuatındaki cayma hakkı uygulanmaz; iade koşulları aşağıdaki şekilde işler.",
          ],
        },
        {
          heading: "İade Koşulları",
          body: [
            {
              list: [
                "Hizmetin kullanıma açılmasından itibaren 7 gün içinde, hizmetin sözleşmede vaat edilen şekilde sunulamaması (teknik bir arıza nedeniyle kullanılamaması gibi) halinde ücret iadesi talep edebilirsiniz.",
                "Kullanılmış abonelik dönemlerinin ücreti iade edilmez. Dönem içinde yapılan iptallerde hizmet, ödenen dönem sonuna kadar kullanılmaya devam eder.",
                "Mükerrer veya hatalı çekim yapıldığını tespit etmeniz halinde fazla tahsil edilen tutar tamamen iade edilir.",
              ],
            },
          ],
        },
        {
          heading: "İade Süreci",
          body: [
            "İade talepleriniz için pazarlama@marssoft.com.tr adresine, kayıtlı e-posta adresinizden ve ödeme bilgilerinizi (tarih, tutar) belirterek başvurabilirsiniz. Talepler en geç 3 iş günü içinde değerlendirilir.",
            "Onaylanan iadeler, ödemenin yapıldığı karta iyzico aracılığıyla aynı yöntemle yapılır. Tutarın hesabınıza yansıma süresi bankanıza bağlı olarak 2-10 iş günüdür. Banka havalesi/EFT ile yapılan ödemelerde iade, bildireceğiniz IBAN'a gerçekleştirilir.",
          ],
        },
        {
          heading: "Abonelik İptali",
          body: [
            "Aboneliğinizi bir sonraki fatura döneminden önce e-posta ile bildirerek iptal edebilirsiniz. İptal sonrasında verilerinizi yedekleme ve Excel dışa aktarma imkânlarıyla alabilirsiniz; kayıtlarınız Gizlilik Politikası'nda belirtilen süre sonunda silinir.",
          ],
        },
        {
          heading: "İletişim",
          body: [
            "Teslimat ve iade ile ilgili sorularınız için pazarlama@marssoft.com.tr adresinden bizimle iletişime geçebilirsiniz.",
          ],
        },
      ]}
    />
  );
}
