import { Clock3 } from "lucide-react";
import PageHeader from "../components/common/PageHeader";

export default function JobHistory() {
  return (
    <>
      <PageHeader
        eyebrow="Activity"
        title="Job history"
        description="Review inference requests and their execution status."
      />
      <section className="dmg-card grid min-h-72 place-items-center rounded-2xl border-dashed px-6 py-12 text-center">
        <div className="max-w-sm">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-dmg-accent/25 bg-dmg-accent-soft text-dmg-accent shadow-sm shadow-dmg-glow/15">
            <Clock3 size={24} strokeWidth={1.8} />
          </span>
          <h2 className="mt-6 font-display text-lg font-semibold text-dmg-text">
            No jobs to show
          </h2>
          <p className="mt-3 text-base leading-7 text-dmg-muted">
            Job history will appear here after inference is connected. There are no recorded jobs
            in this frontend yet.
          </p>
        </div>
      </section>
    </>
  );
}
