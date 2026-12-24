export const metadata = { title: "Documents · CiteVault" };

export default function DocumentsPage() {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Documents</h1>
      <div className="rounded-lg border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500">
        No documents yet. Upload is not available in this build.
      </div>
    </section>
  );
}
