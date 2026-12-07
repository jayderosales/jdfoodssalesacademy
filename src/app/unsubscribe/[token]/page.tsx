import { UnsubscribeButton } from "./unsubscribe-button";

export const metadata = { title: "Unsubscribe", robots: { index: false } };

/** Linked from every email blast. Public (middleware PUBLIC_PATHS). */
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="flex min-h-dvh items-center justify-center p-6 text-center">
      <div className="max-w-sm space-y-3">
        <h1 className="text-xl font-bold">Stop emails from JD Foods?</h1>
        <p className="text-sm text-muted-foreground">You&apos;ll stop getting our promos and announcements by email. Order updates for shop orders still come through.</p>
        <UnsubscribeButton token={token} />
      </div>
    </main>
  );
}
