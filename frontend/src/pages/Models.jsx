import { Boxes } from "lucide-react";
import PageHeader from "../components/common/PageHeader";

export default function Models() {
  return (
    <>
      <PageHeader
        eyebrow="Inference resources"
        title="Models"
        description="Review the model catalog configured for your inference cluster."
      />
      <section className="dmg-card grid min-h-72 place-items-center rounded-2xl border-dashed px-6 py-12 text-center">
        <div className="max-w-sm">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-dmg-accent/25 bg-dmg-accent-soft text-dmg-accent shadow-sm shadow-dmg-glow/15">
            <Boxes size={24} strokeWidth={1.8} />
          </span>
          <h2 className="mt-6 font-display text-lg font-semibold text-dmg-text">
            Model catalog not connected
          </h2>
          <p className="mt-3 text-base leading-7 text-dmg-muted">
            Model names, availability, and configuration will be shown after backend integration.
            No model data is being displayed yet.
          </p>
        </div>
      </section>
    </>
  );
}
