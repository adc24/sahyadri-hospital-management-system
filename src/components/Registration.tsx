import { useState } from "react";
import type { FormEvent } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Download,
  HeartHandshake,
  Info,
  Loader2,
  MapPin,
  Pencil,
  Printer,
  ShieldCheck,
  Stethoscope,
  UserRound,
  X,
} from "lucide-react";
import type {
  AppointmentSummary,
  Booking,
  Doctor,
  NewAppointment,
  Notification,
  Page,
  PatientSummary,
  RegistrationInput,
} from "../data";
import {
  addDays,
  calculateAge,
  currency,
  dateISO,
  displayDate,
  displayTime,
  dobFromAge,
  normalizeMobile,
} from "../data";
import {
  api,
  apiUrl,
  downloadFile,
  errorMessage,
  useApi,
  wakeService,
} from "../api";
import {
  Avatar,
  EmptyState,
  Eyebrow,
  LoadStatus,
  Modal,
  Pager,
  Stepper,
} from "./UI";

type RegistrationProps = {
  doctors: Doctor[];
  search: string;
  navigate: (path: string) => void;
  onBook: (booking: Booking) => void;
};

export default function Registration({
  doctors,
  search,
  navigate,
  onBook,
}: RegistrationProps) {
  const params = new URLSearchParams(search);
  const initialDoctor = doctors.find((d) => d.id === params.get("doctor"));
  const requestedDate = params.get("date") || addDays(1);
  const initialDate =
    requestedDate >= dateISO() && requestedDate <= addDays(90)
      ? requestedDate
      : addDays(1);
  const initialTime = initialDoctor?.slots.includes(params.get("time") || "")
    ? params.get("time") || ""
    : "";
  const returning = params.get("returning") === "1";
  const patient = useApi<PatientSummary>(returning ? "/patients/access" : null);
  const [step, setStep] = useState(returning ? 1 : 0);
  const [birthMode, setBirthMode] = useState<"dob" | "age">("dob");
  const [dobEstimated, setDobEstimated] = useState(false);
  const [form, setForm] = useState({
    name: "",
    dob: "",
    age: "",
    gender: "",
    bloodGroup: "",
    address: "",
    mobile: "",
    email: "",
    doctorId: initialDoctor?.id || "",
    date: initialDate,
    time: initialTime,
    reason: "",
  });
  const [error, setError] = useState("");
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const availability = useApi<Doctor[]>(
    step > 0 && form.doctorId && form.date
      ? `/doctors?date=${encodeURIComponent(form.date)}`
      : null,
  );
  const availableDoctor = availability.data?.find(
    (d) => d.id === form.doctorId,
  );
  const doctor = availableDoctor ?? doctors.find((d) => d.id === form.doctorId);
  const slots = availableDoctor?.slots ?? [];

  const update = (field: keyof typeof form, value: string) => {
    setForm((previous) => ({ ...previous, [field]: value }));
    setError("");
  };

  const changeStep = (next: number) => {
    setStep(next);
    setError("");
    document
      .getElementById("registration-content")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");

    if (step === 0) {
      if (form.name.trim().length < 2) {
        setError("Please enter the patient's full name.");
        return;
      }

      if (form.age === "" || Number(form.age) < 0 || Number(form.age) > 120) {
        setError(
          "Please enter a valid date of birth or age between 0 and 120.",
        );
        return;
      }

      changeStep(1);
    } else if (step === 1) {
      if (!doctor) {
        setError("Please choose a specialist to continue.");
        return;
      }

      if (!form.time || !slots.includes(form.time)) {
        setError("Please choose an available appointment time.");
        return;
      }

      changeStep(2);
    } else {
      if (!doctor || !slots.includes(form.time)) {
        changeStep(1);
        setError(
          "That time is no longer available. Please choose another appointment.",
        );
        return;
      }

      if (!consent || submitting) return;

      const appointment: NewAppointment = {
        doctorId: doctor.id,
        date: form.date,
        time: form.time,
        reason: form.reason,
        quotedFee: doctor.fee,
      };

      const registration: RegistrationInput = {
        name: form.name,
        email: form.email,
        mobile: form.mobile,
        gender: form.gender,
        address: form.address,
        bloodGroup: form.bloodGroup,
        consent,
        appointment,
        ...(birthMode === "dob" && !dobEstimated
          ? { dob: form.dob }
          : { age: Number(form.age) }),
      };

      setSubmitting(true);

      try {
        await wakeService();

        const booking = await api<Booking>(
          returning ? "/patients/access/appointments" : "/patients/register",
          { body: returning ? appointment : registration },
        );

        onBook(booking);
      } catch (error) {
        setError(errorMessage(error));
        availability.refresh();
      } finally {
        setSubmitting(false);
      }
    }
  };

  if (returning && !patient.data)
    return (
      <main className="not-found-page">
        {patient.error?.status === 401 ? (
          <EmptyState
            title="Returning patients"
            message="Sign in with your patient ID and registered email verification code to book another visit."
            action={
              <button
                className="button button-primary"
                onClick={() => navigate("/my-appointments")}
              >
                Open my bookings
              </button>
            }
          />
        ) : (
          <LoadStatus
            loading={patient.loading}
            error={patient.error?.message}
            retry={patient.refresh}
          />
        )}
      </main>
    );

  return (
    <main className="registration-page page-background">
      <div className="container registration-container">
        <div className="breadcrumbs">
          <button onClick={() => navigate("/")}>Home</button>
          <ChevronRight size={14} />
          <span>Patient registration</span>
        </div>

        <div className="page-heading">
          <Eyebrow>YOUR NEXT STEP TO BETTER HEALTH</Eyebrow>
          <h1>Let's take care of you.</h1>
          <p>
            A few details, the right specialist, and a time that works for you.
          </p>
        </div>

        <div className="registration-layout" id="registration-content">
          <div className="registration-main">
            <Stepper step={step} />

            <form className="registration-form" onSubmit={submit}>
              <motion.div
                key={step}
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.28 }}
              >
                {step === 0 && (
                  <>
                    <div className="form-section-title">
                      <span className="form-title-icon">
                        <UserRound size={21} />
                      </span>
                      <div>
                        <h2>First, a little about you.</h2>
                        <p>Mobile number and email address are required.</p>
                      </div>
                    </div>

                    <div className="form-fields">
                      <label className="field full-width">
                        Full name <span className="required">*</span>
                        <input
                          required
                          minLength={2}
                          maxLength={100}
                          autoComplete="name"
                          placeholder="Enter the patient's full name"
                          value={form.name}
                          onChange={(e) => update("name", e.target.value)}
                        />
                      </label>

                      <div className="birth-mode-row full-width">
                        <span>
                          Date of birth or age{" "}
                          <span className="required">*</span>
                        </span>
                        <div className="segmented-control">
                          <button
                            type="button"
                            className={birthMode === "dob" ? "selected" : ""}
                            aria-pressed={birthMode === "dob"}
                            onClick={() => setBirthMode("dob")}
                          >
                            <CalendarDays size={15} />
                            Date of birth
                          </button>
                          <button
                            type="button"
                            className={birthMode === "age" ? "selected" : ""}
                            aria-pressed={birthMode === "age"}
                            onClick={() => setBirthMode("age")}
                          >
                            Age in years
                          </button>
                        </div>
                      </div>

                      {birthMode === "dob" ? (
                        <>
                          <label className="field">
                            Date of birth <span className="required">*</span>
                            <input
                              type="date"
                              required
                              max={dateISO()}
                              min={`${new Date().getFullYear() - 120}-01-01`}
                              value={form.dob}
                              onChange={(e) => {
                                setForm((f) => ({
                                  ...f,
                                  dob: e.target.value,
                                  age: calculateAge(e.target.value),
                                }));
                                setDobEstimated(false);
                                setError("");
                              }}
                            />
                          </label>

                          <label className="field">
                            Calculated age
                            <input
                              readOnly
                              value={form.age !== "" ? `${form.age} years` : ""}
                              placeholder="Calculated automatically"
                            />
                            <span className="field-hint">
                              {dobEstimated
                                ? "Estimated from age; enter your exact date if known"
                                : "Based on your date of birth"}
                            </span>
                          </label>
                        </>
                      ) : (
                        <>
                          <label className="field">
                            Age in years <span className="required">*</span>
                            <input
                              type="number"
                              required
                              min={0}
                              max={120}
                              step={1}
                              value={form.age}
                              placeholder="e.g. 32"
                              onChange={(e) => {
                                setForm((f) => ({
                                  ...f,
                                  age: e.target.value,
                                  dob: dobFromAge(e.target.value),
                                }));
                                setDobEstimated(true);
                                setError("");
                              }}
                            />
                          </label>

                          <label className="field">
                            Estimated date of birth
                            <input
                              readOnly
                              value={form.dob ? displayDate(form.dob) : ""}
                              placeholder="Estimated automatically"
                            />
                            <span className="field-hint">
                              An approximate date based on your age
                            </span>
                          </label>
                        </>
                      )}

                      <label className="field">
                        Gender <span className="required">*</span>
                        <select
                          required
                          value={form.gender}
                          onChange={(e) => update("gender", e.target.value)}
                        >
                          <option value="">Select gender</option>
                          {[
                            "Female",
                            "Male",
                            "Non-binary",
                            "Prefer not to say",
                          ].map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      </label>

                      <label className="field">
                        Blood group <span className="optional">(optional)</span>
                        <select
                          value={form.bloodGroup}
                          onChange={(e) => update("bloodGroup", e.target.value)}
                        >
                          <option value="">Select blood group</option>
                          {[
                            "A+",
                            "A-",
                            "B+",
                            "B-",
                            "O+",
                            "O-",
                            "AB+",
                            "AB-",
                            "Not sure",
                          ].map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="form-divider" />

                    <div className="form-subheading">
                      <h3>How can we reach you?</h3>
                      <p>
                        Your contact details stay in this browser. No messages
                        are sent.
                      </p>
                    </div>

                    <div className="form-fields">
                      <label className="field">
                        Mobile number <span className="required">*</span>
                        <span className="phone-input">
                          <span>+91</span>
                          <input
                            type="tel"
                            required
                            pattern="[6-9][0-9]{9}"
                            title="Enter a valid 10-digit Indian mobile number"
                            maxLength={16}
                            inputMode="numeric"
                            autoComplete="tel-national"
                            value={form.mobile}
                            onChange={(e) =>
                              update("mobile", normalizeMobile(e.target.value))
                            }
                            placeholder="10-digit mobile number"
                          />
                        </span>
                      </label>

                      <label className="field">
                        Email address <span className="required">*</span>
                        <input
                          type="email"
                          required
                          maxLength={150}
                          autoComplete="email"
                          value={form.email}
                          onChange={(e) => update("email", e.target.value)}
                          placeholder="you@example.com"
                        />
                      </label>

                      <label className="field full-width">
                        Address <span className="required">*</span>
                        <textarea
                          required
                          minLength={5}
                          maxLength={500}
                          rows={2}
                          autoComplete="street-address"
                          placeholder="Street, city, state and postal code"
                          value={form.address}
                          onChange={(e) => update("address", e.target.value)}
                        />
                      </label>

                      <button
                        type="button"
                        className="text-link full-width"
                        onClick={() => navigate("/my-appointments")}
                      >
                        Already registered? Open my bookings
                        <ArrowRight size={16} />
                      </button>
                    </div>
                  </>
                )}

                {step === 1 && (
                  <>
                    <div className="form-section-title">
                      <span className="form-title-icon">
                        <Stethoscope size={21} />
                      </span>
                      <div>
                        <h2>The right care, at the right time.</h2>
                        <p>
                          Choose your specialist and a convenient appointment.
                        </p>
                      </div>
                    </div>

                    <div className="form-fields">
                      <label className="field full-width">
                        Choose a specialist <span className="required">*</span>
                        <select
                          required
                          value={form.doctorId}
                          onChange={(e) => {
                            setForm((f) => ({
                              ...f,
                              doctorId: e.target.value,
                              time: "",
                            }));
                            setError("");
                          }}
                        >
                          <option value="">Select your doctor</option>
                          {doctors.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name} - {d.specialty} ({currency(d.fee)})
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {doctor && (
                      <div className="selected-doctor">
                        <Avatar doctor={doctor} />
                        <div>
                          <h3>{doctor.name}</h3>
                          <p>
                            {doctor.specialty} <span className="inline-dot" />{" "}
                            {doctor.experience} years of experience
                          </p>
                        </div>
                        <BadgeCheck size={21} />
                      </div>
                    )}

                    <div className="date-selection-title">
                      <h3>Choose a date</h3>
                      <label>
                        <span className="sr-only">Choose another date</span>
                        <input
                          type="date"
                          min={dateISO()}
                          max={addDays(90)}
                          value={form.date}
                          onChange={(e) => {
                            setForm((f) => ({
                              ...f,
                              date: e.target.value,
                              time: "",
                            }));
                            setError("");
                          }}
                          required
                        />
                      </label>
                    </div>

                    <div className="date-options">
                      {Array.from({ length: 7 }, (_, index) =>
                        addDays(index),
                      ).map((date) => (
                        <button
                          type="button"
                          key={date}
                          className={form.date === date ? "selected" : ""}
                          aria-pressed={form.date === date}
                          onClick={() => {
                            setForm((f) => ({ ...f, date, time: "" }));
                            setError("");
                          }}
                        >
                          <span>
                            {new Date(`${date}T12:00:00`).toLocaleDateString(
                              "en-IN",
                              { weekday: "short" },
                            )}
                          </span>
                          <strong>
                            {new Date(`${date}T12:00:00`).getDate()}
                          </strong>
                          <span>
                            {new Date(`${date}T12:00:00`).toLocaleDateString(
                              "en-IN",
                              { month: "short" },
                            )}
                          </span>
                        </button>
                      ))}
                    </div>

                    {doctor ? (
                      <div className="time-selection">
                        <h3>
                          <Clock3 size={16} />
                          Available times{" "}
                          <span>{displayDate(form.date, true)}</span>
                        </h3>

                        <LoadStatus
                          loading={availability.loading}
                          error={availability.error?.message}
                          retry={availability.refresh}
                          label="Checking available times"
                        />

                        <div className="time-options">
                          {slots.map((time) => (
                            <button
                              type="button"
                              key={time}
                              className={form.time === time ? "selected" : ""}
                              aria-pressed={form.time === time}
                              onClick={() => update("time", time)}
                            >
                              {displayTime(time)}
                              {form.time === time && <Check size={14} />}
                            </button>
                          ))}
                        </div>

                        {availability.data && !slots.length && (
                          <p className="inline-notice">
                            There are no available times on this date. Please
                            choose another day.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="inline-notice">
                        <Info size={17} />
                        Choose a specialist to see their available times.
                      </div>
                    )}

                    <label className="field reason-field">
                      Reason for your visit{" "}
                      <span className="optional">(optional)</span>
                      <textarea
                        rows={3}
                        maxLength={1000}
                        value={form.reason}
                        onChange={(e) => update("reason", e.target.value)}
                        placeholder="Tell your doctor a little about your visit..."
                      />
                    </label>
                  </>
                )}

                {step === 2 && doctor && (
                  <>
                    <div className="form-section-title">
                      <span className="form-title-icon">
                        <CheckCircle2 size={21} />
                      </span>
                      <div>
                        <h2>One last look. Then you're all set.</h2>
                        <p>Please check your details before confirming.</p>
                      </div>
                    </div>

                    {patient.data ? (
                      <p className="inline-notice">
                        Patient: {patient.data.name} ({patient.data.id})
                      </p>
                    ) : (
                      <div className="review-section">
                        <div className="review-title">
                          <h3>
                            <UserRound size={17} />
                            Your details
                          </h3>
                          <button
                            type="button"
                            className="subtle-button"
                            onClick={() => changeStep(0)}
                          >
                            <Pencil size={14} />
                            Edit
                          </button>
                        </div>

                        <dl className="review-grid">
                          <div>
                            <dt>Patient name</dt>
                            <dd>{form.name}</dd>
                          </div>
                          <div>
                            <dt>Age & gender</dt>
                            <dd>
                              {form.age} years, {form.gender}
                            </dd>
                          </div>
                          <div>
                            <dt>Mobile number</dt>
                            <dd>+91 {form.mobile}</dd>
                          </div>
                          <div>
                            <dt>Email address</dt>
                            <dd>{form.email}</dd>
                          </div>
                          <div className="full-width">
                            <dt>Address</dt>
                            <dd>{form.address}</dd>
                          </div>
                        </dl>
                      </div>
                    )}

                    <div className="review-section">
                      <div className="review-title">
                        <h3>
                          <CalendarDays size={17} />
                          Your appointment
                        </h3>
                        <button
                          type="button"
                          className="subtle-button"
                          onClick={() => changeStep(1)}
                        >
                          <Pencil size={14} />
                          Edit
                        </button>
                      </div>

                      <dl className="review-grid">
                        <div>
                          <dt>Specialist</dt>
                          <dd>{doctor.name}</dd>
                        </div>
                        <div>
                          <dt>Department</dt>
                          <dd>{doctor.specialty}</dd>
                        </div>
                        <div>
                          <dt>Date</dt>
                          <dd>{displayDate(form.date)}</dd>
                        </div>
                        <div>
                          <dt>Time</dt>
                          <dd>{displayTime(form.time)}</dd>
                        </div>
                        {form.reason && (
                          <div className="full-width">
                            <dt>Reason for visit</dt>
                            <dd>{form.reason}</dd>
                          </div>
                        )}
                      </dl>
                    </div>

                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        required
                        checked={consent}
                        onChange={(e) => setConsent(e.target.checked)}
                      />
                      <span>
                        I confirm these details are correct and agree to receive
                        appointment updates on my registered mobile number and
                        email address.
                      </span>
                    </label>
                  </>
                )}
              </motion.div>

              {error && (
                <div className="form-error" role="alert">
                  <Info size={17} />
                  {error}
                </div>
              )}

              <div className="form-actions">
                <button
                  type="button"
                  className="subtle-button"
                  onClick={() =>
                    step > (returning ? 1 : 0)
                      ? changeStep(step - 1)
                      : navigate(returning ? "/my-appointments" : "/")
                  }
                >
                  <ArrowLeft size={16} />
                  {returning && step === 1
                    ? "My bookings"
                    : step > 0
                      ? "Back"
                      : "Back to home"}
                </button>

                <button
                  className="button button-primary"
                  type="submit"
                  disabled={submitting}
                >
                  {submitting ? (
                    <>
                      <Loader2 size={17} className="spin" />
                      Confirming...
                    </>
                  ) : (
                    <>
                      {step === 0
                        ? "Choose your appointment"
                        : step === 1
                          ? "Review appointment"
                          : "Confirm appointment"}
                      <ArrowRight size={17} />
                    </>
                  )}
                </button>
              </div>
            </form>

            <div className="demo-notice">
              <Info size={15} />
              <span>
                Your details are stored securely and shared only with your
                treating doctor.
              </span>
            </div>
          </div>

          <aside className="booking-sidebar">
            <div className="booking-summary">
              <div className="summary-heading">
                <CalendarDays size={19} />
                <h3>Your appointment</h3>
              </div>

              {doctor ? (
                <>
                  <div className="summary-doctor">
                    <Avatar doctor={doctor} size="large" />
                    <h3>{doctor.name}</h3>
                    <p>{doctor.specialty}</p>
                    <span>{doctor.qualifications}</span>
                  </div>

                  <div className="summary-details">
                    <div>
                      <CalendarDays size={17} />
                      <span>{displayDate(form.date)}</span>
                    </div>
                    <div>
                      <Clock3 size={17} />
                      <span>
                        {form.time
                          ? displayTime(form.time)
                          : "Choose a time in the next step"}
                      </span>
                    </div>
                    <div>
                      <MapPin size={17} />
                      <span>Sahyadri Hospital, Pune</span>
                    </div>
                  </div>

                  <div className="summary-total">
                    <span>Consultation fee</span>
                    <strong>{currency(doctor.fee)}</strong>
                  </div>

                  <p className="summary-note">
                    <Check size={14} />
                    No online payment required
                  </p>
                </>
              ) : (
                <div className="summary-placeholder">
                  <HeartHandshake size={44} strokeWidth={1.3} />
                  <h3>Good care starts here.</h3>
                  <p>
                    Your chosen specialist and appointment details will appear
                    here.
                  </p>
                  <span>{doctors.length} specialists. One connected team.</span>
                </div>
              )}
            </div>

            <div className="sidebar-reassurance">
              <ShieldCheck size={21} />
              <span>
                <strong>A simpler start to better health</strong>
                <p>
                  No account needed. Your patient ID and appointment slip are
                  ready as soon as you confirm.
                </p>
              </span>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}

export function RescheduleDialog({
  appointment,
  doctor,
  onClose,
  onSave,
  scheduling = false,
}: {
  appointment: Pick<AppointmentSummary, "name" | "date" | "time">;
  doctor: Doctor;
  onClose: () => void;
  onSave: (date: string, time: string) => Promise<void>;
  scheduling?: boolean;
}) {
  const [date, setDate] = useState(
    appointment.date >= dateISO() ? appointment.date : addDays(1),
  );
  const [time, setTime] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const availability = useApi<Doctor[]>(
    date ? `/doctors?date=${encodeURIComponent(date)}` : null,
  );

  const slots =
    availability.data?.find((d) => d.id === doctor.id)?.slots ?? [];

  const submit = async (event: FormEvent) => {
    event.preventDefault();

    if (!slots.includes(time) || busy) return;

    setBusy(true);
    setError("");

    try {
      await onSave(date, time);
    } catch (error) {
      setError(errorMessage(error));
      availability.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={scheduling ? "Schedule a follow-up" : "Find a better time"}
      onClose={onClose}
    >
      <p className="modal-intro">
        {scheduling ? "Book" : "Reschedule"} {appointment.name}'s visit with{" "}
        {doctor.name}. All times are in IST.
      </p>

      <form onSubmit={submit}>
        <label className="field">
          Appointment date
          <input
            type="date"
            required
            min={dateISO()}
            max={addDays(90)}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setTime("");
              setError("");
            }}
          />
        </label>

        <div className="time-selection">
          <h3>Available appointments</h3>

          <LoadStatus
            loading={availability.loading}
            error={availability.error?.message}
            retry={availability.refresh}
            label="Checking available times"
          />

          <div className="time-options">
            {slots.map((slot) => (
              <button
                type="button"
                key={slot}
                className={time === slot ? "selected" : ""}
                aria-pressed={time === slot}
                onClick={() => {
                  setTime(slot);
                  setError("");
                }}
              >
                {displayTime(slot)}
              </button>
            ))}
          </div>

          {availability.data && !slots.length && (
            <p className="inline-notice">No available times on this date.</p>
          )}
        </div>

        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="button button-outline"
            onClick={onClose}
          >
            {scheduling ? "Cancel" : "Keep current time"}
          </button>

          <button
            className="button button-primary"
            type="submit"
            disabled={busy || !slots.includes(time)}
          >
            {scheduling ? "Book follow-up" : "Save new time"}
            {busy ? (
              <Loader2 size={16} className="spin" />
            ) : (
              <Check size={16} />
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function Confirmation({
  booking,
  accessKey,
  navigate,
  onUpdate,
  onRefresh,
  notify,
}: {
  booking: Booking;
  accessKey?: string;
  navigate: (path: string) => void;
  onUpdate: (booking: Booking) => void;
  onRefresh: () => void;
  notify: (message: string) => void;
}) {
  const { appointment, doctor, notifications } = booking;
  const [dialog, setDialog] = useState<"reschedule" | "cancel" | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const cancelled = appointment.status === "Cancelled";
  const endpoint = `/appointments/public/${appointment.id}`;

  const download = async () => {
    setDownloading(true);

    try {
      await downloadFile(`${endpoint}/pdf`);
      notify("Your appointment slip has been downloaded.");
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      setDownloading(false);
    }
  };

  const cancel = async () => {
    if (busy) return;

    setBusy(true);
    setError("");

    try {
      onUpdate(await api<Booking>(`${endpoint}/cancel`, { method: "POST" }));
      setDialog(null);
      notify("Your appointment has been cancelled.");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="confirmation-page page-background">
      <div className="confirmation-container">
        <motion.div
          className={`confirmation-icon ${cancelled ? "cancelled" : ""}`}
          initial={{ scale: 0.65, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 170, damping: 14 }}
        >
          {cancelled ? <X size={34} /> : <Check size={34} />}
        </motion.div>

        <Eyebrow>
          {cancelled
            ? "PLANS CHANGE. WE UNDERSTAND."
            : "YOUR NEXT STEP IS TAKEN"}
        </Eyebrow>

        <h1>
          {cancelled
            ? "Your appointment is cancelled."
            : "You're all booked in."}
        </h1>

        <p className="confirmation-intro">
          {cancelled
            ? "You can book a new visit whenever you are ready."
            : `We're looking forward to caring for you, ${appointment.name.split(" ")[0]}.`}
        </p>

        <div className="confirmation-slip">
          <div className="slip-heading">
            <span>
              <strong>Sahyadri</strong>
              <span>MULTISPECIALITY HOSPITAL, PUNE</span>
            </span>

            <span
              className={`status-badge ${appointment.status.toLowerCase()}`}
            >
              <span className="status-dot" />
              {appointment.status}
            </span>
          </div>

          <div className="slip-patient">
            <div>
              <span className="detail-label">PATIENT</span>
              <h2>{appointment.name}</h2>
              <p>
                {appointment.age} years <span className="inline-dot" />{" "}
                {appointment.gender}
              </p>
            </div>

            <div>
              <span className="detail-label">YOUR PATIENT ID</span>
              <strong className="patient-id">{appointment.patientId}</strong>
              <span className="detail-label appointment-code-label">
                APPOINTMENT ID
              </span>
              <strong className="patient-id">{appointment.id}</strong>
            </div>
          </div>

          <div className="slip-doctor">
            <Avatar doctor={doctor} />
            <div>
              <h3>{doctor.name}</h3>
              <p>{doctor.specialty}</p>
            </div>
            <BadgeCheck size={20} />
          </div>

          <div className="slip-details">
            <div>
              <CalendarDays size={19} />
              <span>
                <span>Date</span>
                <strong>{displayDate(appointment.date, true)}</strong>
              </span>
            </div>

            <div>
              <Clock3 size={19} />
              <span>
                <span>Time</span>
                <strong>{displayTime(appointment.time)}</strong>
              </span>
            </div>

            <div>
              <Stethoscope size={19} />
              <span>
                <span>Consultation</span>
                <strong>{currency(appointment.fee ?? doctor.fee)}</strong>
              </span>
            </div>
          </div>

          {!cancelled && (
            <div className="slip-reminder">
              <Info size={17} />
              <p>
                Please arrive 15 minutes early with your photo ID and any
                previous medical reports.
              </p>
            </div>
          )}
        </div>

        <div className="confirmation-actions">
          <button
            className="button button-primary"
            onClick={download}
            disabled={downloading}
          >
            {downloading ? (
              <Loader2 size={17} className="spin" />
            ) : (
              <Download size={17} />
            )}
            Download appointment slip
          </button>

          <a
            className="button button-outline"
            href={apiUrl(`${endpoint}/pdf?inline=true`)}
            target="_blank"
            rel="noreferrer"
          >
            <Printer size={17} />
            Print
          </a>
        </div>

        {appointment.status === "Scheduled" && (
          <div className="appointment-management">
            <button onClick={() => setDialog("reschedule")}>
              Change appointment time
            </button>
            <span />{" "}
            <button onClick={() => setDialog("cancel")}>
              Cancel appointment
            </button>
          </div>
        )}

        {accessKey && (
          <div className="private-key-panel">
            <h2>Save your booking access code</h2>
            <p>
              Keep this code and your patient ID safe. It is shown only once and
              lets you view, change, or cancel your bookings from any device.
            </p>

            <label className="field">
              Booking access code
              <input
                readOnly
                value={accessKey}
                spellCheck={false}
                onFocus={(e) => e.target.select()}
              />
            </label>
          </div>
        )}

        <NotificationList
          notifications={notifications}
          onRefresh={onRefresh}
        />

        <button
          className="subtle-button back-home"
          onClick={() => navigate("/my-appointments")}
        >
          Manage my bookings
          <ArrowRight size={16} />
        </button>

        <button
          className="subtle-button back-home"
          onClick={() => navigate("/")}
        >
          <ArrowLeft size={16} />
          Back to home
        </button>

        {dialog === "reschedule" && (
          <RescheduleDialog
            appointment={appointment}
            doctor={doctor}
            onClose={() => setDialog(null)}
            onSave={async (date, time) => {
              onUpdate(
                await api<Booking>(`${endpoint}/reschedule`, {
                  method: "PUT",
                  body: { date, time },
                }),
              );

              setDialog(null);
              notify("Your appointment has been rescheduled.");
            }}
          />
        )}

        {dialog === "cancel" && (
          <Modal
            title="Cancel this appointment?"
            onClose={() => setDialog(null)}
          >
            <p className="modal-intro">
              Your appointment with {doctor.name} on{" "}
              {displayDate(appointment.date)} at {displayTime(appointment.time)}{" "}
              will be cancelled. You can book another visit at any time.
            </p>

            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}

            <div className="modal-actions">
              <button
                className="button button-outline"
                onClick={() => setDialog(null)}
              >
                Keep appointment
              </button>

              <button
                className="button button-danger"
                onClick={cancel}
                disabled={busy}
              >
                {busy ? "Cancelling..." : "Yes, cancel appointment"}
              </button>
            </div>
          </Modal>
        )}
      </div>
    </main>
  );
}

const eventLabel: Record<string, string> = {
  registered: "Registration confirmation",
  booked: "Appointment confirmation",
  rescheduled: "Reschedule confirmation",
  cancelled: "Cancellation confirmation",
};

export const notificationLabel: Record<string, string> = {
  pending: "Sending",
  processing: "Sending",
  accepted: "Sent",
  delivered: "Delivered",
  delivery_failed: "Not delivered",
  failed: "Not sent",
  unknown: "Not confirmed",
};

const visibleStatuses = new Set([
  "pending",
  "processing",
  "accepted",
  "delivered",
]);

function NotificationList({
  notifications,
  onRefresh,
}: {
  notifications: Notification[];
  onRefresh: () => void;
}) {
  // Only show messages that are actually on their way; switched-off channels stay hidden.
  const shown = notifications.filter((item) =>
    visibleStatuses.has(item.status),
  );

  if (!shown.length) return null;

  return (
    <section className="notification-list" aria-label="Confirmation messages">
      <div className="review-title">
        <h2>Confirmation messages</h2>
        <button className="subtle-button" onClick={onRefresh}>
          Refresh
        </button>
      </div>

      <ul>
        {shown.map((item) => (
          <li key={item.id}>
            <span>
              {eventLabel[item.event] ?? "Update"} ·{" "}
              {item.channel === "sms" ? "SMS" : "Email"}
            </span>
            <strong>{notificationLabel[item.status]}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PatientAppointments({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  const session = useApi<PatientSummary | null>("/patients/access");
  const [page, setPage] = useState(1);
  const [patientId, setPatientId] = useState("");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const bookings = useApi<Page<Booking>>(
    session.data ? `/patients/access/appointments?page=${page}` : null,
  );

  const requestCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");

    try {
      await wakeService();

      await api("/patients/access/request-otp", {
        body: {
          patientId: patientId.trim(),
          email: email.trim(),
        },
      });

      setOtpSent(true);
      setOtp("");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");

    try {
      await wakeService();

      session.replace(
        await api<PatientSummary>("/patients/access/verify-otp", {
          body: {
            patientId: patientId.trim(),
            code: otp.trim(),
          },
        }),
      );

      setOtp("");
      setEmail("");
      setOtpSent(false);
      setPage(1);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    setError("");

    try {
      await api("/patients/access/logout", { method: "POST" });
      session.replace(null);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="registration-page page-background">
      <div className="container registration-container">
        <div className="page-heading">
          <Eyebrow>PATIENT SERVICES</Eyebrow>
          <h1>My bookings</h1>
          <p>Review your visits, make a change, or book a follow-up.</p>
        </div>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        {session.loading || (session.error && session.error.status !== 401) ? (
          <LoadStatus
            loading={session.loading}
            error={session.error?.message}
            retry={session.refresh}
          />
        ) : session.data ? (
          <>
            <div className="workspace-section-heading">
              <div>
                <h2>{session.data.name}</h2>
                <p>Patient ID: {session.data.id}</p>
              </div>

              <div className="row-actions">
                <button
                  className="button button-outline"
                  disabled={busy}
                  onClick={signOut}
                >
                  Sign out
                </button>

                <button
                  className="button button-primary"
                  onClick={() => navigate("/register?returning=1")}
                >
                  <CalendarDays size={16} />
                  Book another visit
                </button>
              </div>
            </div>

            <LoadStatus
              loading={bookings.loading}
              error={bookings.error?.message}
              retry={bookings.refresh}
            />

            {bookings.data &&
              (bookings.data.items.length ? (
                <div className="workspace-table-wrap">
                  <div className="table-scroll">
                    <table className="appointments-table">
                      <thead>
                        <tr>
                          <th>Specialist</th>
                          <th>Date and time (IST)</th>
                          <th>Status</th>
                          <th>Booking</th>
                        </tr>
                      </thead>

                      <tbody>
                        {bookings.data.items.map(
                          ({ appointment: a, doctor: d }) => (
                            <tr key={a.id}>
                              <td>
                                <strong>{d.name}</strong>
                                <span className="table-secondary">
                                  {d.specialty}
                                </span>
                              </td>

                              <td>
                                {displayDate(a.date)}
                                <span className="table-secondary">
                                  {displayTime(a.time)}
                                </span>
                              </td>

                              <td>
                                <span
                                  className={`status-badge ${a.status.toLowerCase()}`}
                                >
                                  {a.status}
                                </span>
                              </td>

                              <td>
                                <button
                                  className="text-link"
                                  onClick={() =>
                                    navigate(`/confirmation/${a.id}`)
                                  }
                                >
                                  View booking
                                  <ArrowRight size={16} />
                                </button>
                              </td>
                            </tr>
                          ),
                        )}
                      </tbody>
                    </table>
                  </div>

                  <Pager {...bookings.data} onChange={setPage} />
                </div>
              ) : (
                <EmptyState
                  title="No bookings yet"
                  message="Appointments will appear here after they are confirmed."
                />
              ))}
          </>
        ) : (
          <form
            className="workspace-form-panel patient-access-form"
            onSubmit={otpSent ? verifyCode : requestCode}
          >
            <div className="form-section-title">
              <span className="form-title-icon">
                <ShieldCheck size={21} />
              </span>

              <div>
                <h2>
                  {otpSent ? "Verify your email" : "Open your appointments"}
                </h2>

                <p>
                  {otpSent
                    ? "Enter the 6-digit verification code sent to your registered email address."
                    : "Enter your patient ID and registered email. We'll send you a secure login code."}
                </p>
              </div>
            </div>

            <div className="form-fields">
              <label className="field full-width">
                Patient ID
                <input
                  required
                  maxLength={40}
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  autoComplete="username"
                  readOnly={otpSent}
                />
              </label>

              {!otpSent ? (
                <label className="field full-width">
                  Registered email address
                  <input
                    type="email"
                    required
                    maxLength={150}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    placeholder="Enter your registered email"
                  />
                </label>
              ) : (
                <label className="field full-width">
                  6-digit verification code
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    minLength={6}
                    maxLength={6}
                    value={otp}
                    onChange={(e) =>
                      setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    autoComplete="one-time-code"
                    placeholder="Enter OTP"
                    autoFocus
                  />
                </label>
              )}
            </div>

            {otpSent && (
              <p className="table-secondary">
                If the details match, a verification code has been sent. The
                code expires in 5 minutes.
              </p>
            )}

            <div className="form-actions">
              <button
                type="button"
                className="subtle-button"
                disabled={busy}
                onClick={() => {
                  if (otpSent) {
                    setOtpSent(false);
                    setOtp("");
                    setError("");
                  } else {
                    navigate("/register");
                  }
                }}
              >
                {otpSent ? "Change details" : "Register a new patient"}
              </button>

              <button
                type="submit"
                className="button button-primary"
                disabled={
                  busy ||
                  !patientId.trim() ||
                  (!otpSent && !email.trim()) ||
                  (otpSent && otp.length !== 6)
                }
              >
                {busy
                  ? otpSent
                    ? "Verifying..."
                    : "Sending code..."
                  : otpSent
                    ? "Verify and open bookings"
                    : "Send verification code"}
                <ArrowRight size={16} />
              </button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}