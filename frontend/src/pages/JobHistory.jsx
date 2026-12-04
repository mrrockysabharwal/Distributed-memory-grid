import { useState } from "react";
import { Clock3 } from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import {
  ApiEmptyState,
  ApiErrorState,
  ApiLoadingState,
} from "../components/common/ApiStates";
import { useApi } from "../hooks/useApi";
import { getInferenceJob } from "../services/jobs";
import { getAccessToken } from "../services/tokenStorage";

export default function JobHistory() {
  const [jobId, setJobId] = useState("");
  const [validationMessage, setValidationMessage] = useState("");
  const jobLookup = useApi((signal, requestedJobId) =>
    getInferenceJob(requestedJobId, {
      token: getAccessToken(),
      signal,
    }),
  );

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmedJobId = jobId.trim();
    if (!trimmedJobId) {
      setValidationMessage("Enter a job ID to retrieve its details.");
      return;
    }

    setValidationMessage("");
    await jobLookup.execute(trimmedJobId);
  }

  const job = jobLookup.data;

  return (
    <>
      <PageHeader
        eyebrow="Activity"
        title="Job history"
        description="Retrieve an inference job by its ID. The backend does not provide a job-list endpoint."
      />

      <section className="dmg-card rounded-2xl p-5 sm:p-7">
        <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label
              htmlFor="job-id"
              className="mb-2 block text-sm font-semibold text-dmg-text"
            >
              Job ID
            </label>
            <input
              id="job-id"
              type="text"
              value={jobId}
              onChange={(event) => {
                setJobId(event.target.value);
                setValidationMessage("");
                if (jobLookup.status !== "idle") {
                  jobLookup.reset();
                }
              }}
              disabled={jobLookup.isLoading}
              placeholder="Paste the job ID returned after submission"
              autoComplete="off"
              className="w-full rounded-xl border border-dmg-line/25 bg-dmg-surface px-3.5 py-3 font-mono text-sm text-dmg-text outline-none transition-all placeholder:font-sans placeholder:text-dmg-subtle focus:border-dmg-accent focus:ring-2 focus:ring-dmg-accent/20 disabled:opacity-60"
            />
          </div>
          <button
            type="submit"
            disabled={jobLookup.isLoading}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-dmg-accent px-5 py-3 text-sm font-semibold text-dmg-accent-text shadow-md shadow-dmg-glow/20 transition-colors hover:bg-dmg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dmg-accent focus-visible:ring-offset-2 focus-visible:ring-offset-dmg-surface disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Clock3 size={16} aria-hidden="true" />
            {jobLookup.isLoading ? "Looking up..." : "Look up job"}
          </button>
        </form>

        {validationMessage && (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-dmg-accent/25 bg-dmg-accent-soft/60 px-3.5 py-2.5 text-sm font-medium leading-6 text-dmg-accent"
          >
            {validationMessage}
          </p>
        )}

        <div className="mt-6">
          {jobLookup.isLoading ? (
            <ApiLoadingState label="Retrieving job details..." />
          ) : jobLookup.isError ? (
            <ApiErrorState
              message={jobLookup.error.message}
              onRetry={() => void jobLookup.retry()}
            />
          ) : job ? (
            <section
              aria-labelledby="job-details-heading"
              className="rounded-2xl border border-dmg-line/15 bg-dmg-surface-alt/55 p-5"
            >
              <h2
                id="job-details-heading"
                className="font-display text-base font-semibold text-dmg-text"
              >
                Job details
              </h2>
              <dl className="mt-4 grid gap-x-6 divide-y divide-dmg-line/15 sm:grid-cols-2 sm:divide-y-0">
                <div className="border-b border-dmg-line/15 py-3 sm:col-span-2">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-dmg-muted">
                    Job ID
                  </dt>
                  <dd className="mt-1 break-all font-mono text-sm text-dmg-text">
                    {job.job_id}
                  </dd>
                </div>
                <div className="border-b border-dmg-line/15 py-3">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-dmg-muted">
                    Backend status
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-semibold text-dmg-accent">
                    {job.status}
                  </dd>
                </div>
                <div className="border-b border-dmg-line/15 py-3">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-dmg-muted">
                    Model
                  </dt>
                  <dd className="mt-1 font-mono text-sm text-dmg-text">{job.model_id}</dd>
                </div>
                <div className="border-b border-dmg-line/15 py-3">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-dmg-muted">
                    Maximum new tokens
                  </dt>
                  <dd className="mt-1 text-sm text-dmg-text">{job.max_new_tokens}</dd>
                </div>
                <div className="border-b border-dmg-line/15 py-3">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-dmg-muted">
                    Temperature
                  </dt>
                  <dd className="mt-1 text-sm text-dmg-text">{job.temperature}</dd>
                </div>
                <div className="border-b border-dmg-line/15 py-3">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-dmg-muted">
                    Created
                  </dt>
                  <dd className="mt-1 break-all text-sm text-dmg-text">{job.created_at}</dd>
                </div>
                <div className="border-b border-dmg-line/15 py-3">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-dmg-muted">
                    Updated
                  </dt>
                  <dd className="mt-1 break-all text-sm text-dmg-text">{job.updated_at}</dd>
                </div>
              </dl>
              {typeof job.output === "string" && job.output.length > 0 ? (
                <div className="mt-4 rounded-xl border border-dmg-line/15 bg-dmg-surface p-4">
                  <h3 className="text-sm font-semibold text-dmg-text">Output returned by API</h3>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-dmg-muted">
                    {job.output}
                  </p>
                </div>
              ) : (
                <p
                  role="status"
                  className="mt-4 rounded-xl border border-dmg-accent/25 bg-dmg-accent-soft/60 px-4 py-3 text-sm leading-6 text-dmg-muted"
                >
                  No output is recorded. The current backend stores queued jobs but does not execute inference.
                </p>
              )}
            </section>
          ) : (
            <ApiEmptyState
              title="Look up a job"
              description="Enter a job ID returned by the inference request. Only the owning user can retrieve a job; there is no list endpoint."
            />
          )}
        </div>
      </section>
    </>
  );
}
