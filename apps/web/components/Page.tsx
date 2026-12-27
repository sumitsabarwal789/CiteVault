interface PageProps {
  title?: string;
  description?: string;
  /** For sign-in forms. */
  narrow?: boolean;
  /** For dashboards. */
  wide?: boolean;
  children: React.ReactNode;
}

/** The container and heading shared by every page except the home page. */
export function Page({ title, description, narrow = false, wide = false, children }: PageProps) {
  return (
    <main className={`mx-auto px-6 pt-10 pb-20 sm:pt-14 ${narrow ? "max-w-sm" : wide ? "max-w-7xl" : "max-w-5xl"}`}>
      {title && (
        <div className={`mb-8 ${narrow ? "text-center" : ""}`}>
          <h1 className={`font-bold tracking-[-0.035em] text-balance ${narrow ? "text-3xl" : "text-4xl sm:text-5xl"}`}>{title}</h1>
          {description && <p className={`mt-3 text-muted-foreground ${narrow ? "" : "text-lg"}`}>{description}</p>}
        </div>
      )}
      {children}
    </main>
  );
}
