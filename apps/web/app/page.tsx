import Link from "next/link";

export default function HomePage() {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">CiteVault</h1>
      <p className="text-zinc-600">Upload a document, then ask questions about it. Answers cite the passages they come from.</p>
      <Link href="/documents" className="inline-block rounded-md bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700">
        Go to documents
      </Link>
    </section>
  );
}
