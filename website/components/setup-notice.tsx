export function SetupNotice({ what, detail }: { what: string; detail?: string }) {
  return (
    <div className="mx-auto max-w-lg px-4 py-24 text-center">
      <p className="chip chip-warm">Almost ready</p>
      <h1 className="mt-4 text-2xl font-semibold">{what} is being set up</h1>
      <p className="mt-3 text-muted">{detail ?? "Check back soon."}</p>
    </div>
  );
}
