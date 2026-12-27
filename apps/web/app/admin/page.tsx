import waves from "@/components/home/art/waves.svg";
import { Page } from "@/components/Page";
import { AdminClient } from "./AdminClient";

export const metadata = { title: "Admin · CiteVault" };

export default function AdminPage() {
  return (
    <div className="relative">
      {/* The home page's banner. The first row of cards overlaps its edge. */}
      <div aria-hidden="true" className="absolute inset-x-0 top-0 -z-10 h-76 overflow-hidden bg-hero sm:h-66 dark:bg-[#35687a]">
        <div className="absolute inset-0 bg-top bg-repeat-x opacity-25 dark:opacity-15" style={{ backgroundImage: `url("${waves.src}")` }} />
      </div>
      <Page title="Admin" wide>
        <AdminClient />
      </Page>
    </div>
  );
}
