CREATE TABLE IF NOT EXISTS provider_availability_blocks (
  id bigserial PRIMARY KEY,
  clinician_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id uuid REFERENCES providers(id) ON DELETE SET NULL,
  date date NOT NULL,
  all_day boolean NOT NULL DEFAULT false,
  start_time time,
  end_time time,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 250),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT provider_availability_blocks_time_range_check CHECK (
    (all_day AND start_time IS NULL AND end_time IS NULL)
    OR
    (NOT all_day AND start_time IS NOT NULL AND end_time IS NOT NULL AND start_time < end_time)
  )
);

CREATE INDEX IF NOT EXISTS idx_provider_availability_blocks_clinician_date
  ON provider_availability_blocks (clinician_id, date);

CREATE INDEX IF NOT EXISTS idx_provider_availability_blocks_provider_date
  ON provider_availability_blocks (provider_id, date);

CREATE INDEX IF NOT EXISTS idx_appointments_active_clinician_slot
  ON appointments (clinician_id, date, time)
  WHERE status IN ('pending', 'upcoming');

CREATE INDEX IF NOT EXISTS idx_appointments_active_provider_slot
  ON appointments (provider_id, date, time)
  WHERE status IN ('pending', 'upcoming');

ALTER TABLE provider_availability_blocks ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION cervitrack_try_parse_appointment_time(value text)
RETURNS time
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF value IS NULL OR btrim(value) = '' THEN
    RETURN NULL;
  END IF;
  RETURN value::time;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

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
  schedule_owner text;
BEGIN
  IF resolved_clinician_id IS NULL AND p_provider_id IS NOT NULL THEN
    SELECT u.id INTO resolved_clinician_id
    FROM providers p
    JOIN users u ON lower(u.email) = lower(p.email)
    WHERE p.id = p_provider_id
    ORDER BY u.id
    LIMIT 1;
  END IF;

  schedule_owner := COALESCE(resolved_clinician_id::text, p_provider_id::text);
  IF schedule_owner IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext(schedule_owner), hashtext(COALESCE(p_date, '')));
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
  appointment_time_value time;
  blocked_reason text;
BEGIN
  IF NEW.status::text NOT IN ('pending', 'upcoming')
    OR NEW.date IS NULL OR btrim(NEW.date) = ''
    OR NEW.time IS NULL OR btrim(NEW.time) = '' THEN
    RETURN NEW;
  END IF;

  appointment_time_value := cervitrack_try_parse_appointment_time(NEW.time);
  IF appointment_time_value IS NULL THEN
    RAISE EXCEPTION 'Appointment time is invalid.'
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

  IF EXISTS (
    SELECT 1
    FROM appointments existing
    WHERE existing.id IS DISTINCT FROM NEW.id
      AND existing.status::text IN ('pending', 'upcoming')
      AND existing.date = NEW.date
      AND cervitrack_try_parse_appointment_time(existing.time) = appointment_time_value
      AND (
        (schedule_clinician_id IS NOT NULL AND existing.clinician_id = schedule_clinician_id)
        OR (NEW.provider_id IS NOT NULL AND existing.provider_id = NEW.provider_id)
      )
  ) THEN
    RAISE EXCEPTION 'This doctor already has an appointment at that exact time. Choose another time.'
      USING ERRCODE = '23P01';
  END IF;

  SELECT availability_block.reason INTO blocked_reason
  FROM provider_availability_blocks availability_block
  WHERE availability_block.date::text = NEW.date
    AND (
      (schedule_clinician_id IS NOT NULL AND availability_block.clinician_id = schedule_clinician_id)
      OR (NEW.provider_id IS NOT NULL AND availability_block.provider_id = NEW.provider_id)
    )
    AND (
      availability_block.all_day
      OR (appointment_time_value >= availability_block.start_time AND appointment_time_value < availability_block.end_time)
    )
  ORDER BY availability_block.id
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'This doctor is unavailable at the selected time. Choose another time.'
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
      AND (
        (schedule_clinician_id IS NOT NULL AND appointment.clinician_id = schedule_clinician_id)
        OR (NEW.provider_id IS NOT NULL AND appointment.provider_id = NEW.provider_id)
      )
      AND (
        NEW.all_day
        OR (
          cervitrack_try_parse_appointment_time(appointment.time) >= NEW.start_time
          AND cervitrack_try_parse_appointment_time(appointment.time) < NEW.end_time
        )
      )
  ) THEN
    RAISE EXCEPTION 'Cannot block this time because an appointment is already scheduled.'
      USING ERRCODE = '23P01';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_appointments_check_schedule ON appointments;
CREATE TRIGGER trg_appointments_check_schedule
BEFORE INSERT OR UPDATE ON appointments
FOR EACH ROW EXECUTE FUNCTION cervitrack_check_appointment_schedule();

DROP TRIGGER IF EXISTS trg_availability_blocks_check_schedule ON provider_availability_blocks;
CREATE TRIGGER trg_availability_blocks_check_schedule
BEFORE INSERT OR UPDATE ON provider_availability_blocks
FOR EACH ROW EXECUTE FUNCTION cervitrack_check_availability_block();
