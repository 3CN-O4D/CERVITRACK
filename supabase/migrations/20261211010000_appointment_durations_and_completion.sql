ALTER TABLE users
  ADD COLUMN IF NOT EXISTS appointment_duration_minutes integer NOT NULL DEFAULT 30
  CHECK (appointment_duration_minutes BETWEEN 1 AND 720);

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS end_time time;

DROP TRIGGER IF EXISTS trg_appointments_check_schedule ON appointments;

CREATE OR REPLACE FUNCTION cervitrack_try_parse_appointment_date(value text)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF value IS NULL OR btrim(value) = '' THEN
    RETURN NULL;
  END IF;
  RETURN value::date;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

UPDATE appointments appointment
SET end_time = (
  (DATE '2000-01-01' + cervitrack_try_parse_appointment_time(appointment.time))
  + make_interval(mins => COALESCE(
    (SELECT clinician.appointment_duration_minutes
     FROM users clinician
     WHERE clinician.id = appointment.clinician_id),
    (SELECT linked_clinician.appointment_duration_minutes
     FROM providers provider
     JOIN users linked_clinician ON lower(linked_clinician.email) = lower(provider.email)
     WHERE provider.id = appointment.provider_id
     ORDER BY linked_clinician.id
     LIMIT 1),
    30
  ))
)::time
WHERE appointment.end_time IS NULL
  AND cervitrack_try_parse_appointment_time(appointment.time) IS NOT NULL
  AND (
    (DATE '2000-01-01' + cervitrack_try_parse_appointment_time(appointment.time))
    + make_interval(mins => COALESCE(
      (SELECT clinician.appointment_duration_minutes
       FROM users clinician
       WHERE clinician.id = appointment.clinician_id),
      (SELECT linked_clinician.appointment_duration_minutes
       FROM providers provider
       JOIN users linked_clinician ON lower(linked_clinician.email) = lower(provider.email)
       WHERE provider.id = appointment.provider_id
       ORDER BY linked_clinician.id
       LIMIT 1),
      30
    ))
  ) < TIMESTAMP '2000-01-02 00:00:00';

CREATE INDEX IF NOT EXISTS idx_appointments_active_clinician_interval
  ON appointments (clinician_id, date, time, end_time)
  WHERE status IN ('pending', 'upcoming');

CREATE INDEX IF NOT EXISTS idx_appointments_active_provider_interval
  ON appointments (provider_id, date, time, end_time)
  WHERE status IN ('pending', 'upcoming');

CREATE INDEX IF NOT EXISTS idx_appointments_upcoming_end_time
  ON appointments (date, end_time)
  WHERE status = 'upcoming' AND end_time IS NOT NULL;

CREATE OR REPLACE FUNCTION cervitrack_lock_doctor_schedule(
  p_clinician_id uuid,
  p_provider_id uuid,
  p_date text
)
RETURNS uuid
LANGUAGE plpgsql
AS $$
DECLARE
  resolved_clinician_id uuid := p_clinician_id;
BEGIN
  IF resolved_clinician_id IS NULL AND p_provider_id IS NOT NULL THEN
    SELECT clinician.id INTO resolved_clinician_id
    FROM providers provider
    JOIN users clinician ON lower(clinician.email) = lower(provider.email)
    WHERE provider.id = p_provider_id
    ORDER BY clinician.id
    LIMIT 1;
  END IF;

  IF resolved_clinician_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext(resolved_clinician_id::text), hashtext(COALESCE(p_date, '')));
  END IF;

  IF p_provider_id IS NOT NULL
    AND p_provider_id::text IS DISTINCT FROM resolved_clinician_id::text THEN
    PERFORM pg_advisory_xact_lock(hashtext(p_provider_id::text), hashtext(COALESCE(p_date, '')));
  END IF;

  RETURN resolved_clinician_id;
END;
$$;

CREATE OR REPLACE FUNCTION cervitrack_check_appointment_schedule()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  schedule_clinician_id uuid;
  appointment_date_value date;
  appointment_start time;
  appointment_end_time time;
  appointment_end_timestamp timestamp;
  session_length integer;
  recalculate_end_time boolean := false;
BEGIN
  IF NEW.status::text NOT IN ('pending', 'upcoming') THEN
    RETURN NEW;
  END IF;

  IF NEW.date IS NULL OR btrim(NEW.date) = ''
    OR NEW.time IS NULL OR btrim(NEW.time) = '' THEN
    IF NEW.clinician_id IS NOT NULL OR NEW.provider_id IS NOT NULL THEN
      RAISE EXCEPTION 'A scheduled appointment needs a date and start time.'
        USING ERRCODE = '22007';
    END IF;
    RETURN NEW;
  END IF;

  appointment_date_value := cervitrack_try_parse_appointment_date(NEW.date);
  appointment_start := cervitrack_try_parse_appointment_time(NEW.time);
  IF appointment_date_value IS NULL
    OR appointment_date_value::text <> NEW.date
    OR appointment_start IS NULL THEN
    RAISE EXCEPTION 'Appointment date or start time is invalid.'
      USING ERRCODE = '22007';
  END IF;

  schedule_clinician_id := cervitrack_lock_doctor_schedule(
    NEW.clinician_id,
    NEW.provider_id,
    NEW.date
  );
  IF schedule_clinician_id IS NULL AND NEW.provider_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    recalculate_end_time := true;
  ELSIF NEW.date IS DISTINCT FROM OLD.date
    OR NEW.time IS DISTINCT FROM OLD.time
    OR NEW.end_time IS DISTINCT FROM OLD.end_time
    OR NEW.end_time IS NULL THEN
    recalculate_end_time := true;
  END IF;

  IF recalculate_end_time THEN
    SELECT clinician.appointment_duration_minutes
    INTO session_length
    FROM users clinician
    WHERE clinician.id = schedule_clinician_id;

    session_length := COALESCE(session_length, 30);
    appointment_end_timestamp :=
      (DATE '2000-01-01' + appointment_start)
      + make_interval(mins => session_length);

    IF appointment_end_timestamp >= TIMESTAMP '2000-01-02 00:00:00' THEN
      RAISE EXCEPTION 'The appointment session cannot continue past midnight.'
        USING ERRCODE = '22007';
    END IF;

    NEW.end_time := appointment_end_timestamp::time;
  END IF;

  appointment_end_time := NEW.end_time;
  IF appointment_end_time IS NULL OR appointment_end_time <= appointment_start THEN
    RAISE EXCEPTION 'Appointment end time must be after its start time.'
      USING ERRCODE = '22007';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM appointments existing
    WHERE existing.id IS DISTINCT FROM NEW.id
      AND existing.status::text IN ('pending', 'upcoming')
      AND existing.date = NEW.date
      AND existing.end_time IS NOT NULL
      AND cervitrack_try_parse_appointment_time(existing.time) < appointment_end_time
      AND existing.end_time > appointment_start
      AND (
        (schedule_clinician_id IS NOT NULL AND existing.clinician_id = schedule_clinician_id)
        OR (NEW.provider_id IS NOT NULL AND existing.provider_id = NEW.provider_id)
      )
  ) THEN
    RAISE EXCEPTION 'This doctor has another appointment during that time. Choose a different time.'
      USING ERRCODE = '23P01';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM provider_availability_blocks availability_block
    WHERE availability_block.date::text = NEW.date
      AND (
        (schedule_clinician_id IS NOT NULL AND availability_block.clinician_id = schedule_clinician_id)
        OR (NEW.provider_id IS NOT NULL AND availability_block.provider_id = NEW.provider_id)
      )
      AND (
        availability_block.all_day
        OR (
          appointment_start < availability_block.end_time
          AND appointment_end_time > availability_block.start_time
        )
      )
  ) THEN
    RAISE EXCEPTION 'This doctor is unavailable during the selected appointment time.'
      USING ERRCODE = '23P01';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION cervitrack_check_availability_block()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  schedule_clinician_id uuid;
BEGIN
  schedule_clinician_id := cervitrack_lock_doctor_schedule(
    NEW.clinician_id,
    NEW.provider_id,
    NEW.date::text
  );

  IF EXISTS (
    SELECT 1
    FROM appointments appointment
    WHERE appointment.status::text IN ('pending', 'upcoming')
      AND appointment.date = NEW.date::text
      AND appointment.end_time IS NOT NULL
      AND (
        (schedule_clinician_id IS NOT NULL AND appointment.clinician_id = schedule_clinician_id)
        OR (NEW.provider_id IS NOT NULL AND appointment.provider_id = NEW.provider_id)
      )
      AND (
        NEW.all_day
        OR (
          cervitrack_try_parse_appointment_time(appointment.time) < NEW.end_time
          AND appointment.end_time > NEW.start_time
        )
      )
  ) THEN
    RAISE EXCEPTION 'Cannot block this time because an appointment overlaps it.'
      USING ERRCODE = '23P01';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_appointments_check_schedule
BEFORE INSERT OR UPDATE ON appointments
FOR EACH ROW EXECUTE FUNCTION cervitrack_check_appointment_schedule();

CREATE OR REPLACE FUNCTION cervitrack_complete_expired_appointments()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  completed_count integer;
BEGIN
  UPDATE appointments
  SET status = 'completed'
  WHERE status::text = 'upcoming'
    AND end_time IS NOT NULL
    AND cervitrack_try_parse_appointment_date(date) + end_time
      <= (now() AT TIME ZONE 'Africa/Nairobi');

  GET DIAGNOSTICS completed_count = ROW_COUNT;
  RETURN completed_count;
END;
$$;

REVOKE ALL ON FUNCTION cervitrack_complete_expired_appointments() FROM PUBLIC, anon, authenticated;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

DO $$
DECLARE
  existing_job record;
BEGIN
  FOR existing_job IN
    SELECT jobid
    FROM cron.job
    WHERE jobname = 'cervitrack-complete-expired-appointments'
  LOOP
    PERFORM cron.unschedule(existing_job.jobid);
  END LOOP;

  PERFORM cron.schedule(
    'cervitrack-complete-expired-appointments',
    '* * * * *',
    'SELECT public.cervitrack_complete_expired_appointments();'
  );
END;
$$;
