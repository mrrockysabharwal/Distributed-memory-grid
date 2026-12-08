"""Persistence operations for inference jobs."""

from datetime import datetime, timezone

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from backend.models.inference_job import InferenceJob
from backend.models.outbox import InferenceOutbox
from backend.models.user import User


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def create_job(
    db: Session,
    *,
    job_id: str,
    model_id: str,
    prompt: str,
    max_new_tokens: int,
    temperature: float,
    user: User,
) -> InferenceJob:
    if user.id is None:
        raise ValueError("Inference job owner must be a persisted user")

    job = InferenceJob(
        job_id=job_id,
        model_id=model_id,
        prompt=prompt,
        max_new_tokens=max_new_tokens,
        temperature=temperature,
        user_id=user.id,
        status="queued",
    )
    outbox_entry = InferenceOutbox(
        job_id=job_id,
        event_type="inference.dispatch",
        payload={
            "job_id": job_id,
            "model_id": model_id,
            "prompt": prompt,
            "max_new_tokens": max_new_tokens,
            "temperature": temperature,
        },
        status="pending",
        attempts=0,
        next_attempt_at=_utc_now(),
    )
    db.add_all([job, outbox_entry])
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise
    db.refresh(job)
    return job


def get_job(
    db: Session,
    job_id: str,
    owner_user_id: int,
) -> InferenceJob | None:
    return (
        db.query(InferenceJob)
        .filter(
            InferenceJob.job_id == job_id,
            InferenceJob.user_id == owner_user_id,
        )
        .first()
    )
