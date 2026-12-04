import { useState } from "react";
import { AlertCircle, ArrowUp, Braces, Sparkles } from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import { ApiEmptyState, ApiLoadingState } from "../components/common/ApiStates";
import { useApi } from "../hooks/useApi";
import { createInferenceJob } from "../services/jobs";
import { getAccessToken } from "../services/tokenStorage";

export default function Inference() {
  const [prompt, setPrompt] = useState("");
  const [validationMessage, setValidationMessage] = useState("");
  const jobRequest = useApi((signal, payload) =>
    createInferenceJob(payload, { token: getAccessToken(), signal }),
  );

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) {
      setValidationMessage("Enter a prompt before creating an inference job.");
      return;
    }

    setValidationMessage("");
    await jobRequest.execute({ prompt: trimmedPrompt });
  }

  return (
    <>
      <PageHeader
        eyebrow="Generation"
        title="Inference"
        description="Submit a prompt to store an inference job. The backend does not execute jobs or stream generated output yet."
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.8fr)]">
        <section className="dmg-card overflow-hidden rounded-2xl">
          <div className="flex items-center gap-3 border-b border-dmg-line/15 px-5 py-4">
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-dmg-accent/25 bg-dmg-accent-soft text-dmg-accent">
              <Sparkles size={18} />
            </span>
            <div>
              <h2 className="font-display text-base font-semibold text-dmg-text">
                Inference console
              </h2>
              <p className="mt-0.5 text-sm text-dmg-muted">Prompt workspace</p>
            </div>
          </div>

          <div
            aria-live="polite"
            className="m-5 flex min-h-64 items-center justify-center rounded-xl border border-dmg-line/15 bg-dmg-surface-alt/65 px-6 py-8 text-center backdrop-blur"
          >
            {jobRequest.isLoading ? (
              <ApiLoadingState label="Submitting the job request..." />
            ) : jobRequest.isError ? (
              <div
                role="alert"
                className="dmg-card w-full rounded-2xl border-rose-500/30 px-5 py-5 text-left"
              >
                <h3 className="font-display text-sm font-semibold text-dmg-text">
                  Job request failed
                </h3>
                <p className="mt-1.5 text-sm leading-6 text-dmg-muted">
                  {jobRequest.error.message}
                </p>
              </div>
            ) : jobRequest.data ? (
              <div className="w-full max-w-lg text-left">
                <div className="flex items-center gap-2 text-dmg-accent">
                  <Braces size={22} aria-hidden="true" />
                  <h3 className="font-display text-base font-semibold text-dmg-text">
                    Job record created
                  </h3>
                </div>
                <dl className="mt-4 divide-y divide-dmg-line/15 rounded-xl border border-dmg-line/15 bg-dmg-surface/65 px-4">
                  <div className="flex flex-col gap-1 py-3 sm:flex-row sm:justify-between">
                    <dt className="text-sm text-dmg-muted">Job ID</dt>
                    <dd className="break-all font-mono text-sm font-medium text-dmg-text">
                      {jobRequest.data.job_id}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-3">
                    <dt className="text-sm text-dmg-muted">Backend status</dt>
                    <dd className="font-mono text-sm font-semibold text-dmg-accent">
                      {jobRequest.data.status}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-3">
                    <dt className="text-sm text-dmg-muted">Model</dt>
                    <dd className="font-mono text-sm font-medium text-dmg-text">
                      {jobRequest.data.model_id}
                    </dd>
                  </div>
                </dl>
                <p className="mt-4 text-sm leading-6 text-dmg-muted">
                  The API stored this queued job record. Model execution and genuine
                  generated output are not available yet.
                </p>
              </div>
            ) : (
              <ApiEmptyState
                title="No job submitted"
                description="Submitting a prompt creates a queued job record only. It does not run a model or generate a response."
              />
            )}
          </div>

          <form onSubmit={handleSubmit} className="px-5 pb-5">
            <label htmlFor="inference-prompt" className="mb-2 block text-sm font-semibold text-dmg-text">
              Prompt
            </label>
            <div className="flex flex-col gap-3 rounded-xl border border-dmg-line/25 bg-dmg-surface p-3 transition-all focus-within:border-dmg-accent focus-within:ring-2 focus-within:ring-dmg-accent/20 sm:flex-row sm:items-end">
              <textarea
                id="inference-prompt"
                value={prompt}
                onChange={(event) => {
                  setPrompt(event.target.value);
                  setValidationMessage("");
                  if (jobRequest.status !== "idle") {
                    jobRequest.reset();
                  }
                }}
                disabled={jobRequest.isLoading}
                rows={3}
                placeholder="Write a prompt to create a queued job record..."
                className="min-h-28 flex-1 resize-y bg-transparent px-1 py-1 text-base leading-7 text-dmg-text outline-none placeholder:text-dmg-subtle"
              />
              <button
                type="submit"
                disabled={jobRequest.isLoading}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-dmg-accent px-5 py-3 text-sm font-semibold text-dmg-accent-text shadow-md shadow-dmg-glow/20 transition-colors hover:bg-dmg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dmg-accent focus-visible:ring-offset-2 focus-visible:ring-offset-dmg-surface disabled:cursor-not-allowed disabled:opacity-60"
              >
                <ArrowUp size={16} />
                {jobRequest.isLoading ? "Submitting..." : "Create queued job"}
              </button>
            </div>
            {validationMessage && (
              <p
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl border border-dmg-accent/25 bg-dmg-accent-soft/60 px-3.5 py-2.5 text-sm font-medium leading-6 text-dmg-accent"
              >
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
                {validationMessage}
              </p>
            )}
          </form>
        </section>

        <aside className="dmg-card h-fit rounded-2xl p-5 sm:p-6">
          <h2 className="font-display text-base font-semibold text-dmg-text">Request details</h2>
          <p className="mt-2 text-sm leading-6 text-dmg-muted">
            The API uses its documented defaults; no model catalog is available yet.
          </p>
          <dl className="mt-6 divide-y divide-dmg-line/15">
            <div className="flex items-center justify-between py-3">
              <dt className="text-sm text-dmg-muted">Model</dt>
              <dd className="font-mono text-sm font-medium text-dmg-text">
                {jobRequest.data?.model_id ?? "Backend default"}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-sm text-dmg-muted">Execution</dt>
              <dd className="text-sm font-semibold text-dmg-accent">Queued record only</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-sm text-dmg-muted">API response</dt>
              <dd className="text-sm font-medium text-dmg-text">
                {jobRequest.data ? "Job stored" : "Not submitted"}
              </dd>
            </div>
          </dl>
          <p className="mt-4 rounded-r-xl border-l-2 border-dmg-accent/60 bg-dmg-accent-soft/60 p-4 text-sm leading-6 text-dmg-muted">
            The prompt is sent only when you submit. No model output or progress is simulated.
          </p>
        </aside>
      </div>
    </>
  );
}
