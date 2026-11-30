import { createFileRoute, Link } from "@tanstack/react-router";
import { Plane, Upload, Timer, BarChart3, CloudCog, ScanLine, Bookmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import helicopterBackground from "@/assets/ame-mock-test-helicopter-background.jpeg.asset.json";

const SITE_URL = "https://skyexambyvicky.lovable.app";
const HOME_IMAGE = SITE_URL + helicopterBackground.url;
const HOME_TITLE = "SkyExam by Vicky — DGCA CAR-66 / EASA Part-66 Exam Practice";
const HOME_DESC =
  "Cloud-based DGCA CAR-66 / EASA Part-66 mock exam platform for aircraft maintenance engineers. Upload question banks, run timed tests, OCR import, auto-save, and analytics.";

export const Route = createFileRoute("/")({
  component: Landing,
  head: () => ({
    meta: [
      { title: HOME_TITLE },
      { name: "description", content: HOME_DESC },
      { property: "og:title", content: HOME_TITLE },
      { property: "og:description", content: HOME_DESC },
      { property: "og:url", content: SITE_URL + "/" },
      { property: "og:type", content: "website" },
      { name: "twitter:title", content: HOME_TITLE },
      { name: "twitter:description", content: HOME_DESC },
      {
        property: "og:image",
        content: HOME_IMAGE,
      },
      {
        name: "twitter:image",
        content: HOME_IMAGE,
      },
    ],
    links: [{ rel: "canonical", href: SITE_URL + "/" }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "WebSite",
              name: "SkyExam by Vicky",
              url: SITE_URL,
              description: HOME_DESC,
            },
            {
              "@type": "Organization",
              name: "SkyExam by Vicky",
              url: SITE_URL,
            },
            {
              "@type": "Service",
              name: "DGCA CAR-66 / EASA Part-66 Exam Practice",
              serviceType: "Online exam preparation",
              provider: { "@type": "Organization", name: "SkyExam by Vicky" },
              areaServed: "IN",
              audience: {
                "@type": "Audience",
                audienceType: "Aircraft Maintenance Engineers",
              },
            },
          ],
        }),
      },
    ],
  }),
});

const FEATURES = [
  { icon: ScanLine, title: "OCR Question Import", desc: "Upload TXT, DOCX, PDF, scanned PDFs and images — questions are parsed automatically." },
  { icon: Timer, title: "Realistic Mock Exams", desc: "Timed or untimed tests with negative marking, shuffling and custom passing scores." },
  { icon: CloudCog, title: "Cloud Sync & Auto-Save", desc: "Every answer is saved instantly. Log in anywhere and resume exactly where you left off." },
  { icon: BarChart3, title: "Detailed Analytics", desc: "Track accuracy, scores, topic performance and progress over time." },
  { icon: Bookmark, title: "Bookmarks & Review", desc: "Bookmark tricky questions and retake incorrect, skipped or marked ones." },
  { icon: Upload, title: "Unlimited Banks", desc: "Manage large personal question banks — built to scale to thousands of questions." },
];

function Landing() {
  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Plane className="h-5 w-5" />
          </div>
          <span className="text-lg font-bold">AME MOCK TEST</span>
        </div>
        <Button asChild>
          <Link to="/auth">Get Started</Link>
        </Button>
      </header>
      <main>

      <section className="relative isolate overflow-hidden">
        <img
          src={helicopterBackground.url}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-foreground/55" />
        <div className="relative mx-auto max-w-5xl px-6 py-24 text-center text-primary-foreground">
          <span className="inline-block rounded-full bg-white/15 px-4 py-1.5 text-sm font-medium backdrop-blur">
            DGCA CAR-66 · EASA Part-66 Preparation
          </span>
          <h1 className="mt-6 text-4xl font-extrabold leading-tight sm:text-6xl">
            Master your CAR-66 exams with confidence
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-primary-foreground/90">
            A cloud-based examination platform for aircraft maintenance engineers. Import your own
            question banks, run realistic mock exams, and track your progress across every device.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Button asChild size="lg" variant="secondary">
              <Link to="/auth">Create your account</Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="border-primary-foreground/50 bg-transparent text-primary-foreground hover:bg-primary-foreground/10">
              <Link to="/auth">Sign in</Link>
            </Button>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="text-center text-3xl font-bold">Everything you need to pass</h2>
        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-xl border bg-card p-6 shadow-card">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <f.icon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-lg font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>
      </main>

      <footer className="border-t py-8 text-center text-sm text-muted-foreground">
        SkyExam by Vicky — built for DGCA CAR-66 aspirants.
      </footer>
    </div>
  );
}
