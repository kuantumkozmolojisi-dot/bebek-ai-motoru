const modules = [
  {
    number: "01",
    title: "Veri Avcısı",
    description: "Açık kaynaklardan bilgiyi toplama, temizleme, parçalara ayırma ve kendi bilgi havuzumuza kaydetme modülü.",
    status: "İleriki aşama",
  },
  {
    number: "02",
    title: "Bebek AI",
    description: "Kaydedilmiş bilgiler arasından matematiksel benzerlikle ilgili parçaları bulup cevap oluşturan sohbet motoru.",
    status: "İleriki aşama",
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-5 py-16 sm:px-8">
      <div className="mb-16 inline-flex w-fit items-center gap-2 rounded-full border border-blue-400/20 bg-blue-400/10 px-3 py-1.5 text-xs text-blue-200">
        <span className="h-2 w-2 rounded-full bg-blue-400" />
        Kişisel yapay zekâ araştırma projesi
      </div>
      <section className="max-w-3xl">
        <p className="mb-4 text-sm font-semibold uppercase tracking-[.24em] text-violet-300">Sıfırdan, kendi motorumuz</p>
        <h1 className="text-5xl font-bold tracking-tight sm:text-7xl">
          Bebek <span className="bg-gradient-to-r from-blue-300 to-violet-300 bg-clip-text text-transparent">AI</span>
        </h1>
        <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-300">
          Hazır bir üretken yapay zekâ API’sine bağlı kalmadan; kendi bilgi havuzunu,
          arama yöntemlerini ve metin üretim algoritmalarını geliştirmeyi hedefleyen
          deneysel bir proje.
        </p>
      </section>
      <section className="mt-16 grid gap-4 sm:grid-cols-2">
        {modules.map((module) => (
          <article key={module.number} className="rounded-3xl border border-white/10 bg-white/[.04] p-6 shadow-2xl shadow-black/10">
            <div className="flex items-center justify-between">
              <span className="text-sm text-slate-500">{module.number}</span>
              <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-slate-400">{module.status}</span>
            </div>
            <h2 className="mt-8 text-2xl font-semibold">{module.title}</h2>
            <p className="mt-3 leading-7 text-slate-400">{module.description}</p>
          </article>
        ))}
      </section>
      <section className="mt-12 rounded-2xl border border-blue-400/15 bg-blue-400/[.06] p-5">
        <h2 className="font-semibold text-blue-100">Temel ilke</h2>
        <p className="mt-2 text-sm leading-6 text-slate-300">
          Harici OpenAI, Anthropic veya Gemini üretim API’si kullanılmayacak.
          Bilgi toplama ve cevap üretme adımları kendi kodumuzla, denetlenebilir
          algoritmalar üzerinden geliştirilecek.
        </p>
      </section>
      <footer className="mt-auto pt-20 text-xs text-slate-600">Bebek AI Motoru · Erken geliştirme aşaması</footer>
    </main>
  );
}
