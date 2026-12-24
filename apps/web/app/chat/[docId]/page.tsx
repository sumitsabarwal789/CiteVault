import { notFound } from "next/navigation";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function ChatPage({ params }: { params: Promise<{ docId: string }> }) {
  const { docId } = await params;
  if (!UUID_RE.test(docId)) notFound();

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Chat</h1>
      <p className="text-sm text-zinc-500">
        Document <code className="rounded bg-zinc-100 px-1.5 py-0.5">{docId}</code>
      </p>
      <div className="rounded-lg border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500">
        Chat is not available in this build.
      </div>
    </section>
  );
}
