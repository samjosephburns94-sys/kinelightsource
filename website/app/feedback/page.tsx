import { requireUser } from "@/lib/auth";
import { FeedbackForm } from "@/components/feedback-form";

export const metadata = { title: "Request a feature" };

export default async function Page() {
  await requireUser();
  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <p className="label">Feedback</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Request a feature or report a problem</h1>
      <p className="mt-2 text-muted">It goes straight to the person who builds Kinelight.</p>
      <div className="card mt-8 p-8"><FeedbackForm /></div>
    </div>
  );
}
