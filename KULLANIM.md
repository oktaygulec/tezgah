# Tezgah Kullanım Kılavuzu

Tezgah, dükkan için küçük bir satış ve etiket programıdır. İnternet gerekmez.

## Programı başlatma

1. `Tezgah.exe` dosyasını bir klasöre koyun. Örnek: `C:\Tezgah`.
2. `Tezgah.exe` dosyasına çift tıklayın.
3. Birkaç saniye bekleyin. Program her açılışta kendi dosyalarını hazırlar.
4. Tezgah kendi penceresinde açılır. Tarayıcı gerekmez.

Programı kapatmak için Tezgah penceresini kapatın.

Program zaten açıksa, yeniden çift tıklamak açık pencereyi öne getirir.

Klavye: **F5** sayfayı yeniler. **Ctrl +** ve **Ctrl -** yazıları büyütür ve küçültür. **Ctrl 0** eski boyuta döndürür.

Ekranın üstünde kırmızı "Tezgah programı kapandı" yazısı çıkarsa: pencereyi kapatın ve `Tezgah.exe` dosyasına yeniden çift tıklayın.

Program açılmazsa bir hata kutusu çıkar. Programın mesajları `data\tezgah.log` dosyasına yazılır.

Veriler `Tezgah.exe` ile aynı klasördeki `data` klasöründe durur.

## Windows uyarısı (SmartScreen)

İlk açılışta Windows mavi bir uyarı gösterebilir: "Windows bilgisayarınızı korudu".

1. **Ek bilgi** yazısına tıklayın.
2. **Yine de çalıştır** düğmesine tıklayın.

Bu uyarı bir kez çıkar.

## Sekmeler

Üstte 7 sekme vardır: **Satış**, **Ürün Sorgula**, **Satışlar**, **Stok Girişi**, **Azalan Stok**, **Yönetim** ve **Ayarlar**.

**Yönetim** sekmesi ikinci bir satır açar: **Ürünler**, **Toplu Fiyat**, **Kategoriler**, **Etiket** ve **Raporlar**.

## Barkod okutma

Barkod okuyucu, barkodu yazar ve Enter tuşuna basar.

- **Satış** ve **Ürün Sorgula** ekranlarında okutma kutusu her zaman hazırdır. Önce tıklamanız gerekmez.
- Ürün formunda barkod kutusuna okutursanız barkod kutuya yazılır.

## Satış

1. **Satış** sekmesini açın.
2. Ürünleri okutun. Aynı ürünü tekrar okutursanız adet 1 artar.
   Barkodu okutmadan eklemek için **Ürün seç** düğmesine basın. Favori ürünler kategorilere göre listelenir. Ürüne tıklayın.
3. Adedi **−** ve **+** düğmeleriyle değiştirin. Çok adet için adet kutusuna tıklayın, sayıyı yazın ve **Enter**'a basın. **Esc** yazdığınızı geri alır. Satırı silmek için **Kaldır** düğmesine basın.
4. Müşterinin ödeme türüne göre düğmeye basın:
   - **Nakit** (yeşil): müşteri nakit öder.
   - **Kredi Kartı** (mavi): müşteri kartla öder.
   - **IBAN** (mor): müşteri banka hesabına havale veya EFT ile öder.

   Sipariş kaydedilir. Sipariş numarası ve ödeme türü ekranda görünür.

Siparişi silmek için **Siparişi İptal Et** düğmesine basın ve onaylayın.

### Not

Siparişe bir not yazabilirsiniz. Örnek: "Kapora alındı, yarın teslim".

1. Ürünleri okutun.
2. **Not** düğmesine basın.
3. Notu yazın. En fazla 500 karakter yazılabilir.
4. **Kaydet** düğmesine veya **Enter**'a basın.

Notlu siparişte düğmede **Not ✓** yazar. Notu değiştirmek veya silmek için düğmeye tekrar basın. Not, ödeme düğmesine basınca siparişle kaydedilir. Not penceresi açıkken barkod okutmayın: program okunan barkodu nota eklemez ve uyarır. Sepet boşalınca not silinir.

### Balon satışı (boş / helyumlu)

Balon kategorisindeki bir ürünün satırında **Helyumlu** kutusu vardır.

1. Balonu okutun. Satır boş balon fiyatıyla eklenir.
2. Balon helyumla satılıyorsa satırdaki **Helyumlu** kutusunu işaretleyin. Fiyat helyumlu fiyata geçer.

**Ürün seç** penceresinde balonun iki düğmesi vardır: **Boş** ve **Helyumlu**. İstediğinize tıklayın.

### İndirim

İki tür indirim vardır. İkisi de yüzde (%) veya tutar (₺) olabilir.

- **Satır indirimi:** tek bir satırın tutarından düşülür. Tutar = birim fiyat × adet.
- **Sepet indirimi:** tüm sepetten düşülür. Satır indirimlerinden sonraki ara toplama uygulanır.

Satıra indirim yapmak için:

1. Satırdaki **İndirim** düğmesine basın.
2. **Yüzde (%)** veya **Tutar (₺)** seçin.
3. Değeri yazın. Örnek: `10` veya `7,5` (yüzde), `5` veya `2,50` (tutar).
4. **Ödenecek** tutarı kontrol edin. **Enter**'a veya **Uygula** düğmesine basın.

Hızlı yüzde düğmeleri (**%5**, **%10**, **%20** ve diğerleri) indirimi hemen uygular.

Sepete indirim yapmak için alttaki **Sepet indirimi** düğmesine basın. Pencere aynıdır.

İndirimi kaldırmak için aynı düğmeye basın. Sonra **İndirimi kaldır** düğmesine basın.

Ekranın altında **Ara toplam**, **Satır indirimleri**, **Sepet indirimi** ve **TOPLAM** görünür. **Nakit**, **Kredi Kartı** ve **IBAN** düğmeleri TOPLAM tutarını kaydeder.

Kurallar:

- Yüzde 0 ile 100 arasında olmalıdır. %100 ürünü bedava yapar.
- Tutar indirimi satır tutarından veya ara toplamdan büyük olamaz. Toplam hiçbir zaman eksiye düşmez.
- Yüzde indirimi adet değişince yeniden hesaplanır. Tutar indirimi aynı kalır.
- Adedi azaltınca tutar indirimi satır tutarından büyük olursa düğme kırmızı olur. Program siparişi kaydetmez. İndirimi düzeltin.
- Yüzde indirimi kuruşa yuvarlanır. Yarım kuruş müşteri lehine yukarı yuvarlanır.
- Aynı ürünü tekrar okutursanız satır indirimi kalır.
- Balonun **Helyumlu** kutusunu değiştirince satır indirimi kalır. İki satır birleşirse toplam indirim tutarı korunur. İki satırda aynı yüzde varsa yüzde kalır. Başka her durumda iki indirimin tutarı toplanır ve tutar indirimi olur.
- Sepet boşalınca veya sipariş kaydedilince sepet indirimi silinir.

### Bahşiş

Bahşiş, indirimlerden sonraki toplamın üstüne eklenir. Bahşiş ciroya ve kâra dahildir.

1. Alttaki **Bahşiş** düğmesine basın. Düğme **Sepet indirimi** düğmesinin yanındadır.
2. Bir yöntem seçin:
   - **Toplamı değiştir:** müşteriden alınacak yeni toplamı yazın. Örnek: toplam 95 ₺ ise `100` yazın. Bahşiş 5 ₺ olur.
   - **Tutar ekle:** bahşişi yazın. Örnek: `5`.
3. **Tahsil edilecek** tutarı kontrol edin. **Enter**'a veya **Uygula** düğmesine basın.

Hızlı düğmeler bahşişi hemen uygular. **Toplamı değiştir** yönteminde düğmeler toplamı yukarı yuvarlar (5 ₺, 10 ₺, 50 ₺, 100 ₺). **Tutar ekle** yönteminde düğmeler sabit bahşiş ekler.

Bahşiş varsa ekranın altında **Sipariş toplamı** ve **Bahşiş** görünür. **TOPLAM** müşteriden alınacak tutarı gösterir.

Kurallar:

- **Toplamı değiştir** yönteminde sepet değişirse bahşiş yeniden hesaplanır. Yeni toplam aynı kalır.
- Sipariş toplamı yeni toplamdan büyük olursa düğme kırmızı olur. Program siparişi kaydetmez. Bahşişi düzeltin veya kaldırın.
- Bahşişi kaldırmak için **Bahşiş** düğmesine basın. Sonra **Bahşişi kaldır** düğmesine basın.
- Sepet boşalınca veya sipariş kaydedilince bahşiş silinir.

Ürün kayıtlı değilse kısa bir uyarı sesi çıkar. Ekranda "Ürün bulunamadı" yazar. **Ürün Ekle** ile ürünü hemen kaydedebilirsiniz.

Sayfa yenilenirse yarım kalan sipariş kaybolmaz.

## Ürün Sorgula

Ürünü okutun. Ürünün fotoğrafı, adı, fiyatı ve stoğu büyük yazıyla görünür. Balonda boş ve helyumlu fiyat yan yana görünür. Bu ekran siparişe bir şey eklemez.

## Ürünler

**Yönetim → Ürünler** ekranını açın.

- **Yeni Ürün**: barkod, ad ve satış fiyatı girin. Fiyatı `12,50` veya `12.50` olarak yazabilirsiniz.
- **Kategori** seçin. **Balon** kategorisi seçilirse form iki fiyat sorar: **Boş satış fiyatı** ve **Helyumlu satış fiyatı**.
- **Alış fiyatı** isteğe bağlıdır. Girerseniz form adet başı kârı gösterir. Raporlar kârı bu fiyatla hesaplar. Alış fiyatı etikette ve Ürün Sorgula ekranında görünmez.
- **Fotoğraf** isteğe bağlıdır. **Fotoğraf seç** ile bilgisayardan bir resim seçin. Program resmi küçültüp kaydeder.
- **Favori** kutusunu işaretlerseniz ürün Satış ekranındaki **Ürün seç** listesinde görünür. Listedeki **☆** işaretine tıklayarak da favori ekleyip çıkarabilirsiniz.
- Listeyi sıralamak için **Sırala** kutusunu kullanın: **Ada göre (A-Z)**, **Fiyat: düşükten yükseğe** veya **Fiyat: yüksekten düşüğe**. Fiyat sıralaması satış fiyatını kullanır.
- Listeyi kategoriye göre süzmek için kategori kutusunu kullanın. Sadece favorileri görmek için **Favoriler** kutusunu işaretleyin.
- Ürünün barkodu yoksa **Barkod oluştur** düğmesine basın. Program dükkana özel bir barkod verir. Barkodun biçimi **Ayarlar → Barkod sistemi** seçimine bağlıdır (bkz. **Kategori bazlı barkod**).
- **Kategori bazlı** sistemde önce kategoriyi seçin, sonra **Barkod oluştur** düğmesine basın. Bu sistemde Kategori kutusu formun en üstündedir.
- Barkod başka bir üründe kayıtlıysa form hemen uyarır ve o ürünün adını gösterir. Bu durumda ürün kaydedilmez. **Mevcut ürünü düzenle** düğmesi kayıtlı ürünü açar.
- Hatalı bir alan kırmızı olur. Alanın altında ne yapmanız gerektiği yazar.
- **Düzenle** ve **Sil** düğmeleri her satırdadır. Siparişte kullanılmış bir ürün silinemez.
- **CSV İçe Aktar** ve **CSV Dışa Aktar** düğmeleri şimdilik gizlidir.

## Toplu Fiyat

**Yönetim → Toplu Fiyat** ekranı birçok ürünün fiyatını bir kerede değiştirir. Örnek: zam geldiğinde tüm balonlara %10 ekleyin.

1. **Değişiklik** kutusundan birini seçin:
   - **Yüzde artır** veya **Yüzde indir**: oranı yazın, örneğin `10` veya `7,5`.
   - **Tutar ekle** veya **Tutar düş**: tutarı yazın, örneğin `2,50`.
   - **Yeni fiyat ver**: seçili ürünlerin hepsine aynı fiyatı verir.
2. İsterseniz yuvarlamayı seçin. Örnek: **1 TL'ye yukarı** seçilirse 16,13 ₺ fiyatı 17,00 ₺ olur.
3. Hangi fiyatların değişeceğini işaretleyin: **Satış fiyatı**, **Helyumlu fiyat**, **Alış fiyatı**.
4. Ürünleri seçin. Arama, kategori ve **Favoriler** kutusu listeyi süzer. Değişmeyecek ürünün işaretini kaldırın.
5. Listede eski ve yeni fiyatı kontrol edin. Eski fiyatın üstü çizilidir, yeni fiyat mavidir.
6. **Fiyatları Güncelle** düğmesine basın. Program önce sorar.

- Bir fiyat eksiye düşecekse program uyarır ve kaydetmez. Değişikliği düzeltin veya o ürünün işaretini kaldırın.
- Kaydettikten sonra **Etiketleri Yazdır** düğmesi fiyatı değişen ürünleri Etiket ekranında seçer. Raflardaki etiketleri yenileyin.
- Yanlış bir değişikliği **Geri Al** düğmesi geri alır. Düğme ekranın üstündeki **Son toplu değişiklik** satırındadır. Toplu değişiklikten sonra elle değiştirdiğiniz fiyatlar olduğu gibi kalır.
- Satış ekranında açık bir sepet varsa, sepette eski fiyat kalır. **Nakit** veya **Kredi Kartı** düğmesine basınca program siparişi kaydetmez. Program sepetteki fiyatları yeniler. Toplamı kontrol edip tekrar basın.

## Kategoriler

**Yönetim → Kategoriler** ekranı kategorileri listeler. İlk açılışta iki kategori vardır: **Balon** ve **Diğer**.

- **Yeni Kategori** ile ana kategori ekleyin.
- **Alt kategori ekle** ile bir ana kategorinin altına alt kategori ekleyin. Örnek: Takı altında Küpe ve Kolye. Alt kategorinin altına kategori eklenemez.
- **Barkod numarası** kategori bazlı barkod için kullanılır. Program boştaki ilk numarayı yazar. Numarayı değiştirebilirsiniz. Aynı ana kategorideki iki alt kategori aynı numarayı alamaz. İki ana kategori de aynı numarayı alamaz.
- **Barkod no** sütunu barkodun kategori kısmını gösterir. Örnek: Takı / Küpe için `0101`.
- **Boş ve helyumlu olarak iki satış fiyatı var** kutusu açık olan kategorinin ürünleri iki fiyatlıdır. Balon kategorisinde bu kutu açıktır.
- Bu kutuyu kapatırsanız o kategorideki ürünlerin helyumlu fiyatı silinir. Program önce sorar.
- İçinde ürün veya alt kategori olan kategori silinemez.
- Ürün listesinde bir ana kategori seçerseniz alt kategorilerinin ürünleri de görünür.

### Kategori bazlı barkod

**Ayarlar → Genel → Barkod sistemi** iki seçenek sunar:

- **Standart**: 2 ile başlayan 13 haneli barkod (EAN-13). Bu seçenek varsayılandır.
- **Kategori bazlı**: barkod = ana kategori no + alt kategori no + sıfırlar + ürün no.

Kategori bazlı sistemde üç ayar vardır: **Ana kategori hanesi**, **Alt kategori hanesi** (1-3, varsayılan 2) ve **Barkod uzunluğu** (en çok 12, varsayılan 12). 2 hane ile en çok 99 ana kategori ve her birinde 99 alt kategori olur.

Örnek (2 + 2 hane, 12 hane toplam): Takı 1, Küpe 1, Kolye 2, Çanta 2.

| Ürün | Barkod |
|---|---|
| Altın küpe (Takı / Küpe) | `010100000001` |
| Gümüş küpe (Takı / Küpe) | `010100000002` |
| Gümüş kolye (Takı / Kolye) | `010200000001` |
| Dior çanta (Çanta, alt kategori yok) | `020000000001` |

- Haneleri ilk üründen önce seçin. Sonra değiştirirseniz kayıtlı barkodlar eski düzende kalır. Program aynı barkodu iki kez vermez.
- Bir numaranın sığmayacağı kadar haneyi küçültemezsiniz. Program hangi kategorinin engel olduğunu yazar.
- Numarası olmayan kategori için barkod oluşturulamaz. Önce Kategoriler ekranında numara verin.

## Stok

Her ürünün stoğu adet olarak tutulur. Stok **Ürünler** listesinde **Stok** sütununda görünür. Stoğu 0 veya daha az olan ürün kırmızı görünür. **Ürün Sorgula** ekranı da stoğu gösterir.

- Satış tamamlanınca satılan adetler stoktan düşer.
- Satış stok yetersiz olsa da yapılır. Bu durumda stok eksiye düşer. Sayım ile düzeltin.
- Sipariş iptal edilince satılan adetler stoğa geri eklenir.
- Yeni ürün eklerken **Başlangıç stoğu** yazabilirsiniz.
- Sadece stoğu biten ürünleri görmek için **Ürünler** ekranında **Stoğu bitenler** kutusunu işaretleyin.

### Azalan stok

**Azalan Stok** sekmesi stoğu 5 veya daha az olan ürünleri gösterir. En az stoklu ürün en üsttedir. **Son 30 günde satılan** sütunu ne kadar sipariş vermeniz gerektiğini tahmin etmenize yardım eder.

- **Sipariş listesi indir (CSV)** düğmesi listeyi tedarikçiye göndermek için bir dosyaya kaydeder.
- Sınırı (5) **Ayarlar → Genel → Azalan stok sınırı** ile değiştirebilirsiniz.
- Bu ekran alış fiyatını göstermez.

### Mal girişi (okutarak)

1. **Stok Girişi** sekmesini açın.
2. Gelen ürünleri okutun. Aynı ürünü tekrar okutmak adedi 1 artırır.
3. Gerekirse **Gelen adet** kutusuna adedi yazın. Örnek: 24.
4. İsterseniz **Not** kutusuna tedarikçi veya fatura numarasını yazın.
5. **Stoğa Ekle** düğmesine basın.

Liste, **Stoğa Ekle** düğmesine basılana kadar stoğu değiştirmez. Sayfa yenilense de liste kaybolmaz.

### Tek ürünün stoğunu değiştirme

1. **Ürünler** ekranında ürünün satırındaki **Stok** düğmesine basın.
2. İşlemi seçin:
   - **Ekle**: gelen malı ekler.
   - **Çıkar**: bozuk veya kayıp malı düşer.
   - **Sayım sonucu**: saydığınız adedi stok olarak yazar.
3. Adedi ve isterseniz bir not yazın. **Yeni stok** değerini kontrol edin.
4. **Kaydet** düğmesine basın.

Aynı pencerede **Stok geçmişi** görünür: her satış, iptal, giriş ve sayım tarih ve notuyla listelenir.

### CSV ile stok

CSV düğmeleri şimdilik gizlidir. Stoğu **Stok Girişi** ekranından veya ürünün **Stok** düğmesinden değiştirin.

## Etiket tipleri

Dükkanda birden çok etiket rulosu olabilir. Örnek: barkodlu ürün etiketi ve küçük takı etiketi. Her rulo için **Ayarlar → Etiket tipleri** bölümünde bir etiket tipi kaydedin.

İlk açılışta iki tip vardır:

- **Standart 40×30**: ürün adı, fiyat ve barkod. Eski sürümdeki etiket ayarlarınız bu tipe taşınır. Tipin adında sizin etiket ölçünüz yazar.
- **Takı 45×10 (katlanır)**: kuyruklu takı etiketi. Basılan kısım iki yarımdır. Fiyat her iki yarıma büyük ve kalın basılır. Etiket ürünün etrafında katlanınca fiyat iki yüzde de görünür.

Bir etiket tipini değiştirmek için:

1. **Ayarlar** sekmesini açın.
2. **Etiket tipleri** bölümündeki listeden tipi seçin.
3. Ölçüleri ve seçenekleri değiştirin. Önizleme hemen değişir.
4. **Kaydet** düğmesine basın.

Yeni bir tip eklemek için **Yeni tip** düğmesine basın. Program açık tipin bir kopyasını ekler. Adını ve ölçülerini değiştirip **Kaydet** düğmesine basın. **Sil** düğmesi açık tipi siler. Son kalan tip silinemez.

Etiket tipinin kutuları:

- **Düzen**: **Standart** (ad, fiyat, barkod), **Katlanır (iki yarım aynı)**, **Katlanır (bir yarım barkod, bir yarım fiyat)** veya **Katlanır (iki yarımda barkod ve fiyat)**. İki yarımı aynı olan katlanır etikette barkod yoktur. Bir yarımı barkod olan etikette sol yarımda barkod ve rakamları, sağ yarımda fiyat vardır. İki yarımda barkod ve fiyat olan etikette her yarımda barkod ve fiyat vardır. **Yön** kutusu bu ikisinin yerini seçer: **Yatay** (barkod solda, fiyat sağda), **Dikey (fiyat üstte, barkod altta)** veya **Dikey (barkod üstte, fiyat altta)**. Dikey yönde barkod çizgilerinin boyunu **Barkod yüksekliği** belirler. Fiyat kalan yere yazılır. Uzun etiketlerde dikey yönü seçin. **Ürün adını göster** işaretliyse ürün adı fiyatın üstüne küçük yazılır.
- Barkodlu katlanır etiketlerde 13 haneli barkod yarım etikete yalnızca çok ince çizgilerle sığar. Bu tipleri ilk kez kullanmadan önce bir deneme etiketi yazdırın. Barkodu okuyucu ile okutun.
- **Etiket genişliği** ve **Etiket yüksekliği**: basılan kısmın ölçüsü. Katlanır etikette genişlik iki yarımın toplamıdır. Örnek: 45 ve 10.
- **Rulo genişliği**: arka kağıdın tüm genişliği. Kuyruklu etikette kuyruk da dahildir. Normal etikette etiket genişliği ile aynıdır.
- **Etiketin soldan uzaklığı**: rulonun sol kenarından basılan kısmın sol kenarına olan uzaklık. Basılan kısım en soldaysa 0 yazın.
- **Etiketler arası boşluk**: iki etiket arasındaki boşluk (çoğu ruloda 2 veya 3).

Kuyruklu takı etiketi için rulonun genişliğini cetvelle ölçün. Bu değeri **Rulo genişliği** kutusuna yazın. Yazıcı etiketi rulonun ortasına göre yerleştirir. Rulo genişliği yanlışsa fiyat kuyruğa kayar.

Önizlemede kuyruk çizgili gri görünür. Kırmızı kesik çizgi katlama yeridir. Bu işaretler yazdırılmaz.

## Yazıcıyı ayarlama (bir kez yapılır)

Tezgah etiketleri yazıcıya doğrudan gönderir. Yazdırma penceresi açılmaz. Kağıt boyutu ve yön ayarı gerekmez.

1. **Ayarlar** sekmesini açın.
2. **Etiket tipleri** bölümünde rulonuzun tipini seçin. Ölçülerini kontrol edin.
3. **Etiket yazıcısı** listesinden yazıcıyı seçin. Örnek: **Xprinter XP-470B**.
4. **Yazıcı dili** kutusundan yazıcının dilini seçin:
   - **TSPL**: Xprinter, TSC ve benzerleri.
   - **PPLA**: Argox yazıcılar. Örnek: Argox OS-214EX.
5. **Kaydet ve deneme etiketi yazdır** düğmesine basın. Program açık etiket tipinden bir deneme etiketi yazdırır.
6. Çıkan etiketi kontrol edin:
   - Baskı ters ise **Etiketi 180° çevir** kutusunu işaretleyin.
   - Baskı kaymış ise **Sağa kaydır** veya **Aşağı kaydır** değerini değiştirin. Eksi değer sola veya yukarı kaydırır.
   - Baskı soluk ise **Baskı koyuluğu** değerini artırın (en çok 15).
   - Etiketin yarısına basıyorsa veya etiket atlıyorsa etiket tipindeki **Etiketler arası boşluk** değerini değiştirin.
7. Etiket düzgün çıkana kadar 5. ve 6. adımları tekrarlayın.

Yazıcı listede yoksa yazıcıyı açın, USB kablosunu kontrol edin ve **Yenile** düğmesine basın.

Yazıcı TSPL veya PPLA dilini anlamıyorsa listeden **Yazıcı yok** seçeneğini seçin. Bu durumda Tezgah tarayıcının yazdırma penceresini kullanır.

### Argox yazıcı (PPLA) hiçbir şey basmıyorsa

Argox OS-214EX üç dil bilir: PPLA, PPLB ve PPLZ. Tezgah PPLA gönderir.

1. **Ayarlar → Yazıcı dili** kutusunda **PPLA (Argox)** seçili olsun.
2. Windows'ta yazıcıyı Argox sitesindeki Argox (Seagull) sürücüsüyle kurun. Sürücüde **PPLA** modelini seçin. Örnek: **Argox OS-214EX PPLA**. Tezgah veriyi sürücüye "RAW" (ham) olarak gönderir. Bu nedenle sürücünün kağıt ve yön ayarları etiketi değiştirmez. Ama yazıcı adı ve bağlantı noktası (USB) doğru olmalıdır.
3. Yazıcı PPLB veya PPLZ modundaysa PPLA'ya geçirin. Yazıcının modunu Argox Printer Utility programı veya yazıcının ayar sayfası gösterir. Ayar sayfası için kalibrasyon adımlarına bakın.
4. Etiket boşluğu sensörünü kalibre edin. Rulo her değiştiğinde bunu yapın:
   1. Yazıcıyı kapatın.
   2. **FEED** düğmesine basılı tutun ve yazıcıyı açın.
   3. Motor çalışınca düğmeyi bırakın.
   4. Yazıcı birkaç etiket çeker, boşluğu ölçer ve bir ayar sayfası basar. Ayar sayfasında yazıcının dili de yazar.
   5. PPLB modunda yazıcı sonra "dump" (döküm) moduna geçer. Bu moddan çıkmak için **FEED** düğmesine bir kez basın.
5. Kuyruklu takı etiketinde sensör basılan kısmın altında olmalıdır, kuyruğun altında değil. OS-214EX'in sensörü kaydırılabilir.
6. **Kaydet ve deneme etiketi yazdır** düğmesine basın.

Baskı çıkıyor ama yeri yanlışsa:

- Baskı sola veya sağa çok kaymışsa **Rulo yazıcıda ortada duruyor (Argox)** kutusunu değiştirin. PPLA'da etiket genişliği komutu yoktur. Kutu işaretliyse Tezgah görüntüyü baskı kafasının ortasına kaydırır. **Baskı kafası genişliği** OS-214EX için 108 mm'dir.
- Küçük kaymalar için **Sağa kaydır** ve **Aşağı kaydır** değerlerini kullanın.
- Baskı baş aşağı ise **Etiketi 180° çevir** kutusunu işaretleyin.
- Etiket tamamen siyah çıkarsa bu sorunu bildirin. Bu durumda yazıcı görüntüyü ters renkte okuyor demektir.

Bu yazıcıda **Etiketler arası boşluk** değeri kullanılmaz. Yazıcı boşluğu kalibrasyonla kendisi bulur.

## Raporlar

1. **Yönetim → Raporlar** ekranını açın.
2. Dönemi seçin: **Gün**, **Hafta**, **Ay** veya **Yıl**.
3. Tarihi seçin. **◀** ve **▶** düğmeleri önceki ve sonraki döneme geçer.
4. İsterseniz **Ödeme** kutusundan **Nakit**, **Kredi Kartı** veya **IBAN** seçin. **Tümü** bütün siparişleri gösterir.

Ödeme türü seçilirse rapor sadece o türle ödenen siparişleri sayar. Başlıkta **Nakit satışlar**, **Kredi kartı satışları** veya **IBAN satışları** yazar. Ciro, kâr, dağılım ve en çok satan ürünler bu siparişlerden hesaplanır. Ödeme türü belirtilmemiş eski siparişler dahil değildir. **Ödeme Türü** bölümü, stok değeri ve hiç satılmayan ürünler filtreden etkilenmez. **Ödeme Türü** bölümünde seçili tür vurgulanır. Dönemi veya tarihi değiştirince seçim kalır.

Rapor şunları gösterir:

- **Ciro, brüt kâr, kâr marjı, alış maliyeti, sipariş sayısı, satılan adet, ortalama sepet, iptal edilen siparişler.** Her değerin altında önceki döneme göre değişim yazar.
- **Verilen indirim:** dönemdeki satır ve sepet indirimlerinin toplamı. Ciro indirimden sonraki, müşterinin ödediği tutardır. Sepet indirimi kâr ve ürün cirosu için satırlara, satır tutarlarına göre paylaştırılır.
- **Bahşiş:** dönemdeki iptal edilmeyen siparişlerin bahşiş toplamı. Bahşiş ciroya ve kâra dahildir. Bahşişin maliyeti yoktur. Bahşiş ürünlerin cirosuna eklenmez. Bu kart sadece bahşiş varsa görünür.
- **Ödeme Türü:** nakit, kredi kartı ve IBAN satışlarının sipariş sayısı, cirosu ve kârı. **Ciro payı** sütunu cironun yüzde kaçının bu ödeme türüyle geldiğini gösterir. Her değerin altında önceki döneme göre değişim yazar. Eski sürümde alınan siparişlerin ödeme türü yoktur. Bu siparişler **Belirtilmemiş** satırında görünür.
- **Dağılım:** günlük raporda saatler, haftalık ve aylık raporda günler, yıllık raporda aylar.
- **En çok satan ürünler:** adede, ciroya veya kâra göre sıralanır. Ayın en çok satan ürünü için **Ay** seçin.
- **Stok değeri:** stoktaki malın alış ve satış fiyatıyla değeri.
- **Hiç satılmayan stoklu ürünler:** dönem içinde hiç satılmayan, stokta bekleyen ürünler.

İptal edilen siparişler satış toplamlarına dahil değildir.

Kâr, satış anındaki alış fiyatıyla hesaplanır. Alış fiyatı girilmemiş ürünlerin satışı kâra dahil edilmez; rapor bu tutarı sarı bir notla ayrıca gösterir. Alış fiyatını sonradan girmek eski satışları değiştirmez.

## Etiket yazdırma

1. **Yönetim → Etiket** ekranını açın. Ya da **Ürünler** ekranında ürünün **Barkod yazdır** düğmesine basın.
2. Sağdaki **Etiket tipi** kutusundan yazıcıdaki rulonun tipini seçin. Örnek: **Takı 45×10 (katlanır)**. Program son seçimi hatırlar.
3. Etiketlenecek ürünlerin kutusunu işaretleyin.
4. Her ürün için kaç etiket istediğinizi yazın.
5. **Yazdır** düğmesine basın.

Etiketler hemen yazıcıdan çıkar. Önizleme, yazıcıdan çıkacak etiketin aynısıdır.

**Toplu Fiyat** ekranındaki **Etiketleri Yazdır** düğmesi de bu ekranı açar. Yazdırmadan önce etiket tipini kontrol edin.

Balon etiketinde fiyatın altında küçük bir satır daha vardır: **Helyumlu** fiyat.

**Tarayıcı ile yazdır** düğmesi tarayıcının yazdırma penceresini açar. Bu düğmeyi yalnızca doğrudan yazdırma çalışmazsa kullanın. Pencerede kağıt boyutunu etiket ölçüsüne ayarlayın. Kenar boşluklarını **Yok**, ölçeği **100** yapın.

## Satışlar

**Satışlar** ekranı seçilen günün siparişlerini gösterir. Bu ekranın eski adı **Siparişler** idi. En yeni sipariş en üsttedir. Satırları görmek için siparişe tıklayın.

**Ödeme** sütunu siparişin ödeme türünü gösterir: **Nakit**, **Kredi Kartı** veya **IBAN**. Eski sürümde alınan siparişlerde **Belirtilmemiş** yazar.

Notlu siparişte not, sipariş numarasının altında görünür. Uzun not kısaltılır. Tam not için siparişe tıklayın.

**Toplam** sütunu müşterinin ödediği tutarı gösterir. İndirimli siparişte altında **İndirim** tutarı yazar. Siparişe tıklayınca satır indirimleri, sepet indirimi ve ara toplam görünür. Eski sürümde alınan siparişlerde indirim yoktur.

Bahşişli siparişte **Toplam** sütunu bahşişi içerir. Altında **Bahşiş** tutarı yazar. Siparişe tıklayınca sipariş toplamı, **Bahşiş** ve **Tahsil edilen** tutar görünür. Üstteki toplam da bahşişi içerir.

Sadece bir ödeme türünü görmek için **Ödeme** kutusundan **Nakit**, **Kredi Kartı** veya **IBAN** seçin. **Tümü** bütün siparişleri gösterir. Üstteki toplam, listedeki siparişlerin toplamıdır.

### Ödeme türünü değiştirme

Yanlış düğmeye basıldıysa ödeme türünü sonradan düzeltebilirsiniz.

1. Siparişe tıklayın.
2. **Ödeme** satırında doğru türün düğmesine basın: **Nakit**, **Kredi Kartı** veya **IBAN**. Şu anki tür mavi görünür.
3. Onaylayın.

Liste ve raporlar yeni türü gösterir. İptal edilmiş siparişlerde ve eski siparişlerde de ödeme türü değiştirilebilir. Eski siparişlerde önce **Belirtilmemiş** yazar.

### Notu değiştirme

1. Siparişe tıklayın.
2. Not satırında **Not ekle** veya **Notu değiştir** düğmesine basın.
3. Notu yazın ve **Kaydet** düğmesine basın. Notu silmek için **Notu sil** düğmesine basın.

İptal edilmiş siparişlerde de not değiştirilebilir. Not, toplamı ve stoğu değiştirmez.

### Siparişi iptal etme

1. Siparişe tıklayın.
2. **Siparişi İptal Et** düğmesine basın ve onaylayın.

İptal edilen sipariş listede **İPTAL** olarak kalır. Günün toplamına eklenmez.

Helyumla satılan balonun satırında **Helyumlu** yazar.

### Siparişi silme

Yalnızca iptal edilmiş bir sipariş silinebilir.

1. İptal edilmiş siparişe tıklayın.
2. **Siparişi Sil** düğmesine basın ve onaylayın.

Silinen sipariş geri gelmez. Sipariş numarası başka bir siparişe verilmez.

## Güncelleme

İnternet bağlantısı gerekir.

1. **Ayarlar** sekmesini açın.
2. **Güncelleme** bölümünde **Güncellemeleri denetle** düğmesine basın.
3. Yeni sürüm varsa **Güncelle ve yeniden başlat** düğmesine basın ve onaylayın.
4. Bekleyin. Tezgah penceresi kapanır. Birkaç saniye sonra yeni sürüm kendiliğinden açılır.

Ürünler, siparişler ve yarım kalan sipariş korunur.

Güncelleme sırasında Tezgah penceresini kapatmayın.

## Yedekleme

Program her açılışta `data\backups` klasörüne bir yedek alır. Son 30 yedek saklanır. Ürün fotoğrafları veritabanının içindedir; yedeğe dahildir.

Kendi yedeğinizi almak için:

1. Programı kapatın (Tezgah penceresini kapatın).
2. `data` klasörünü kopyalayın. Örnek: bir USB belleğe.

**Ayarlar** ekranındaki **Veritabanı yedeği indir** düğmesi de bir yedek dosyası indirir.

### Yedeği geri yükleme

Dikkat: geri yükleme şu anki tüm verileri siler. Ürünler, satışlar, kategoriler ve ayarlar yedekteki hâline döner.

1. **Ayarlar** ekranını açın.
2. **Yedek ve güncelleme** bölümünde **Yedekten geri yükle** düğmesine basın.
3. Yedek dosyasını seçin. Örnek: `data\backups\tezgah-20261203-093000.db` veya USB bellekteki bir yedek.
4. Soruyu okuyun. **Geri yükle** düğmesine basın.
5. Sonuç penceresinde **Tamam** düğmesine basın. Sayfa yenilenir.

Program, geri yüklemeden önce şu anki verilerin bir yedeğini `data\backups` klasörüne kaydeder. Sonuç penceresi bu dosyanın adını gösterir. Yanlış yedeği yüklediyseniz bu dosyayı aynı yolla geri yükleyin.

Eski bir sürümün yedeği de yüklenebilir. Daha yeni bir sürümün yedeği yüklenmez: önce Tezgah'ı güncelleyin.

Başka bir Tezgah penceresi açıksa geri yüklemeden sonra onu kapatıp yeniden açın.
