import { useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Download,
  Eye,
  EyeOff,
  FileBarChart2,
  FileText,
  History,
  HeartPulse,
  Loader2,
  LockKeyhole,
  LogOut,
  Printer,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UserRound,
  Users,
} from "lucide-react";
import type {
  Appointment,
  ClinicalNote,
  Doctor,
  DoctorProfile,
  Medicine,
  Overview,
  Page,
  Patient,
} from "../data";
import {
  addDays,
  baseSlots,
  dateISO,
  displayDate,
  displayTime,
  emptyNote,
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
  ClinicalDetails,
  DoctorSettings,
  MedicalReports,
  PatientDirectory,
  PatientProfile,
} from "./ClinicalViews";
import { Avatar, EmptyState, Eyebrow, LoadStatus, Modal, Pager } from "./UI";
import { RescheduleDialog } from "./Registration";

export function DoctorLogin({
  onLogin,
  navigate,
}: {
  onLogin: (doctor: DoctorProfile) => void;
  navigate: (path: string) => void;
}) {
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      onLogin(
        await wakeService().then(() =>
          api<DoctorProfile>("/auth/login", { body: { mobile, password } }),
        ),
      );
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="login-page">
      <div className="container login-grid">
        <div className="login-story">
          <Eyebrow>THE SAHYADRI CLINICAL WORKSPACE</Eyebrow>
          <h1>
            Care starts
            <br /> with you.
          </h1>
          <p>
            A little less admin. A little more time for the people who count on
            you.
          </p>
          <img
            src="/images/specialist-team.jpg"
            alt="Sahyadri's specialist medical team"
          />
          <div className="login-story-foot">
            <ShieldCheck size={21} />
            <span>Thoughtfully designed for connected patient care.</span>
          </div>
        </div>
        <div className="login-form-wrap">
          <div className="login-icon">
            <Stethoscope size={27} />
          </div>
          <h2>Welcome back, doctor.</h2>
          <p>Your patients. Your practice. All in one place.</p>
          <form className="login-form" onSubmit={submit}>
            <label className="field">
              Registered mobile number
              <span className="phone-input">
                <span>+91</span>
                <input
                  type="tel"
                  required
                  maxLength={16}
                  pattern="[6-9][0-9]{9}"
                  inputMode="numeric"
                  autoComplete="username"
                  placeholder="10-digit mobile number"
                  value={mobile}
                  onChange={(e) => {
                    setMobile(normalizeMobile(e.target.value));
                    setError("");
                  }}
                />
              </span>
            </label>
            <label className="field">
              Password
              <span className="password-input">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  maxLength={128}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError("");
                  }}
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </span>
            </label>
            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
            <button
              type="submit"
              className="button button-primary full-button"
              disabled={busy}
            >
              {busy ? (
                <Loader2 size={17} className="spin" />
              ) : (
                <LockKeyhole size={17} />
              )}
              {busy ? "Signing in..." : "Log in to your workspace"}
              <ArrowRight size={17} />
            </button>
          </form>
          <div className="login-demo-details">
            <ShieldCheck size={17} />
            <div>
              <strong>For authorized clinicians and administrators.</strong>
              <p>
                Contact your hospital operator if you need an account or
                password reset.
              </p>
            </div>
          </div>
          <p className="patient-login-link">
            Here for an appointment?{" "}
            <button onClick={() => navigate("/register")}>
              Register as a patient
              <ArrowRight size={13} />
            </button>
          </p>
        </div>
      </div>
    </main>
  );
}

type WorkspaceProps = {
  doctor: DoctorProfile;
  doctors: Doctor[];
  onProfile: (doctor: DoctorProfile | null) => void;
  onLogout: () => Promise<void>;
  navigate: (path: string) => void;
  notify: (message: string) => void;
};

const workspaceTabs = [
  { id: "overview", label: "Overview", icon: Stethoscope },
  { id: "patients", label: "My patients", icon: Users },
  { id: "appointments", label: "Appointments", icon: CalendarDays },
  { id: "notes", label: "Consultation notes", icon: FileText },
  { id: "prescriptions", label: "Prescriptions", icon: HeartPulse },
  { id: "treatments", label: "Treatment history", icon: History },
  { id: "medicines", label: "Medicine reports", icon: FileBarChart2 },
  { id: "reports", label: "Reports", icon: FileBarChart2 },
  { id: "availability", label: "Availability & fees", icon: Clock3 },
  { id: "profile", label: "Profile settings", icon: Settings2 },
] as const;
type Tab = (typeof workspaceTabs)[number]["id"];

export default function DoctorWorkspace({
  doctor,
  doctors,
  onProfile,
  onLogout,
  navigate,
  notify,
}: WorkspaceProps) {
  const [tab, setTab] = useState<Tab>("overview");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const [page, setPage] = useState(1);
  const [recordId, setRecordId] = useState<string | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [reschedule, setReschedule] = useState<Appointment | null>(null);
  const [cancelVisit, setCancelVisit] = useState<Appointment | null>(null);
  const [followUp, setFollowUp] = useState<Patient | null>(null);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const isVisits =
    tab === "appointments" || tab === "notes" || tab === "prescriptions";
  const overview = useApi<Overview>("/appointments/overview");
  const visits = useApi<Page<Appointment>>(
    isVisits ? "/appointments/search" : null,
    {
      search,
      page,
      status: status === "all" ? undefined : status,
      visitDate: dateFilter || undefined,
      recordType: tab === "notes" || tab === "prescriptions" ? tab : undefined,
    },
  );
  const record = useApi<Appointment>(recordId ? `/notes/${recordId}` : null);
  const filtered = visits.data?.items ?? [];
  const changeTab = (tab: Tab) => {
    setTab(tab);
    setPage(1);
    setSearch("");
    setStatus("all");
    setDateFilter("");
  };
  const refresh = () => {
    visits.refresh();
    overview.refresh();
  };
  const cancel = async () => {
    if (!cancelVisit || busy) return;
    setBusy(true);
    try {
      await api(`/appointments/${cancelVisit.id}/cancel`, { method: "POST" });
      setCancelVisit(null);
      refresh();
      notify("Appointment cancelled.");
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="workspace-page page-background">
      <div className="container workspace-container">
        <div className="workspace-top">
          <div>
            <Eyebrow>YOUR CLINICAL WORKSPACE</Eyebrow>
            <h1>
              {doctor.role === "admin"
                ? "Hospital reporting workspace"
                : `Welcome back, Dr. ${doctor.name.replace(/^Dr\.\s*/i, "").split(" ")[0]}.`}
            </h1>
            <p>A clearer view of your day. More time for your patients.</p>
          </div>
          <div className="workspace-account">
            <Avatar doctor={doctor} />
            <div>
              <strong>{doctor.name}</strong>
              <span>{doctor.specialty}</span>
            </div>
            <button
              className="icon-button"
              onClick={onLogout}
              aria-label="Log out of doctor workspace"
            >
              <LogOut size={19} />
            </button>
          </div>
        </div>
        {(overview.error?.status === 401 || visits.error?.status === 401) && (
          <div className="inline-notice" role="alert">
            Your sign-in has expired.{" "}
            <button
              className="button button-outline button-sm"
              onClick={onLogout}
            >
              Return to login
            </button>
          </div>
        )}
        <div className="workspace-navigation">
          <div
            className="workspace-tabs"
            role="tablist"
            aria-label="Workspace sections"
          >
            {workspaceTabs
              .filter(
                (item) =>
                  item.id !== "availability" || doctor.role === "doctor",
              )
              .map((item) => (
                <button
                  key={item.id}
                  role="tab"
                  aria-selected={tab === item.id}
                  className={tab === item.id ? "active" : ""}
                  onClick={() => changeTab(item.id)}
                >
                  <item.icon size={17} />
                  {item.label}
                </button>
              ))}
          </div>
          <span className="workspace-current-date">
            <CalendarDays size={15} />
            {displayDate(dateISO())}
          </span>
        </div>
        {tab === "overview" && (
          <div role="tabpanel">
            <LoadStatus
              loading={overview.loading}
              error={overview.error?.message}
              retry={overview.refresh}
            />
            {overview.data && (
              <div className="workspace-metrics">
                <div>
                  <span>
                    <CalendarDays size={19} />
                    Today's appointments
                  </span>
                  <strong>{overview.data.today}</strong>
                  <p>Visits on your schedule today</p>
                </div>
                <div>
                  <span>
                    <Clock3 size={19} />
                    Scheduled visits
                  </span>
                  <strong>{overview.data.scheduled}</strong>
                  <p>Confirmed visits</p>
                </div>
                <div>
                  <span>
                    <CheckCircle2 size={19} />
                    Completed consultations
                  </span>
                  <strong>{overview.data.completed}</strong>
                  <p>{overview.data.patients} authorized patient profiles</p>
                </div>
              </div>
            )}
            <div className="workspace-section-heading">
              <div>
                <h2>Pick up where you left off.</h2>
                <p>
                  Open the appointment schedule or find a patient by name, ID,
                  or mobile number.
                </p>
              </div>
            </div>
            <div className="row-actions">
              <button
                className="button button-primary"
                onClick={() => changeTab("appointments")}
              >
                Open appointments
                <ArrowRight size={16} />
              </button>
              <button
                className="button button-outline"
                onClick={() => changeTab("patients")}
              >
                Find a patient
              </button>
            </div>
          </div>
        )}
        {isVisits && (
          <div role="tabpanel">
            <div className="workspace-section-heading">
              <div>
                <h2>
                  {tab === "notes"
                    ? "Consultation notes"
                    : tab === "prescriptions"
                      ? "Saved prescriptions"
                      : "Your appointments"}
                </h2>
                <p>
                  Search by patient name, ID, or mobile number. Open an
                  appointment to view its record.
                </p>
              </div>
              {doctor.role === "doctor" && (
                <button
                  className="button button-primary"
                  onClick={() => navigate(`/register?doctor=${doctor.id}`)}
                >
                  <Plus size={17} />
                  Register a patient
                </button>
              )}
            </div>
            <div className="workspace-table-wrap">
              <div className="workspace-filters">
                <label className="search-field">
                  <Search size={17} />
                  <input
                    aria-label="Search patients"
                    placeholder="Search patients or patient IDs"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                  />
                </label>
                <input
                  type="date"
                  aria-label="Filter appointments by date"
                  value={dateFilter}
                  onChange={(e) => {
                    setDateFilter(e.target.value);
                    setPage(1);
                  }}
                />
                <select
                  aria-label="Filter appointments by status"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">All statuses</option>
                  <option>Scheduled</option>
                  <option>Completed</option>
                  <option>Cancelled</option>
                </select>
              </div>
              <LoadStatus
                loading={visits.loading}
                error={visits.error?.message}
                retry={visits.refresh}
                label="Loading appointments"
              />
              {visits.data &&
                (filtered.length ? (
                  <div className="table-scroll">
                    <table className="appointments-table">
                      <thead>
                        <tr>
                          <th>Patient</th>
                          <th>Appointment</th>
                          <th>Reason for visit</th>
                          <th>Status</th>
                          <th>
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.map((a) => (
                          <tr key={a.id}>
                            <td>
                              <div className="patient-cell">
                                <span className="patient-avatar">
                                  {a.name
                                    .split(" ")
                                    .slice(0, 2)
                                    .map((n) => n[0])
                                    .join("")}
                                </span>
                                <span>
                                  <strong>{a.name}</strong>
                                  <span>{a.patientId}</span>
                                </span>
                              </div>
                            </td>
                            <td>
                              <strong className="table-date">
                                {displayDate(a.date, true)}
                              </strong>
                              <span className="table-secondary">
                                {displayTime(a.time)}
                              </span>
                            </td>
                            <td>
                              <span className="reason-cell">
                                {a.reason || "General consultation"}
                              </span>
                            </td>
                            <td>
                              <span
                                className={`status-badge ${a.status.toLowerCase()}`}
                              >
                                <span className="status-dot" />
                                {a.status}
                              </span>
                            </td>
                            <td>
                              <div className="table-actions">
                                {a.status === "Scheduled" &&
                                  doctor.role === "doctor" && (
                                    <button
                                      className="icon-button"
                                      aria-label={`Reschedule ${a.name}`}
                                      onClick={() => setReschedule(a)}
                                    >
                                      <CalendarDays size={17} />
                                    </button>
                                  )}
                                <button
                                  className="text-link"
                                  onClick={() => setRecordId(a.id)}
                                >
                                  Open record
                                  <ChevronRight size={15} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState
                    title="A little breathing room"
                    message={
                      search || status !== "all" || dateFilter
                        ? "No appointments match these filters."
                        : "No records in this view yet."
                    }
                    action={
                      search || status !== "all" || dateFilter ? (
                        <button
                          className="button button-outline"
                          onClick={() => {
                            setSearch("");
                            setStatus("all");
                            setDateFilter("");
                            setPage(1);
                          }}
                        >
                          Clear filters
                        </button>
                      ) : undefined
                    }
                  />
                ))}
              <div className="table-footer">
                Showing {filtered.length} appointment
                {filtered.length === 1 ? "" : "s"}
                <span>
                  <ShieldCheck size={14} />
                  Scope enforced by the clinical API
                </span>
              </div>
              {visits.data && <Pager {...visits.data} onChange={setPage} />}
            </div>
          </div>
        )}
        {tab === "patients" && <PatientDirectory onOpen={setPatientId} />}
        {tab === "availability" && (
          <Availability
            doctor={doctor}
            onSave={async (value) => {
              const profile = await api<DoctorProfile>(
                "/doctors/me/availability",
                { method: "PUT", body: { fee: value.fee, slots: value.slots } },
              );
              onProfile(profile);
              notify(
                "Your consultation fee and availability have been updated.",
              );
            }}
          />
        )}
        {tab === "profile" && (
          <DoctorSettings
            doctor={doctor}
            onProfile={onProfile}
            onPasswordChange={() => {
              onProfile(null);
              navigate("/doctor");
              notify("Password updated. Sign in again.");
            }}
            notify={notify}
          />
        )}
        {(tab === "reports" || tab === "treatments" || tab === "medicines") && (
          <MedicalReports
            key={tab}
            doctor={doctor}
            doctors={doctors}
            view={
              tab === "treatments"
                ? "treatment"
                : tab === "medicines"
                  ? "medicine"
                  : "patient"
            }
            onPatient={setPatientId}
            notify={notify}
          />
        )}
        {patientId && (
          <PatientProfile
            key={patientId}
            patientId={patientId}
            onClose={() => setPatientId(null)}
            onRecord={(id) => {
              setPatientId(null);
              setRecordId(id);
            }}
            onSchedule={
              doctor.role === "doctor"
                ? (patient) => {
                    setPatientId(null);
                    setFollowUp(patient);
                  }
                : undefined
            }
            notify={notify}
          />
        )}
        {recordId &&
          (record.data ? (
            <PatientRecord
              key={recordId}
              appointment={record.data}
              readOnly={
                doctor.role === "admin" || record.data.status === "Cancelled"
              }
              onClose={() => setRecordId(null)}
              onSaved={(value) => {
                record.replace(value);
                refresh();
              }}
              notify={notify}
            />
          ) : (
            <Modal
              title="Patient consultation"
              onClose={() => setRecordId(null)}
            >
              <LoadStatus
                loading={record.loading}
                error={record.error?.message}
                retry={record.refresh}
              />
            </Modal>
          ))}
        {reschedule && (
          <RescheduleDialog
            appointment={reschedule}
            doctor={doctor}
            onClose={() => setReschedule(null)}
            onSave={async (date, time) => {
              await api(`/appointments/${reschedule.id}/reschedule`, {
                method: "PUT",
                body: { date, time },
              });
              setReschedule(null);
              refresh();
              notify("Appointment rescheduled.");
            }}
          />
        )}
        {followUp && (
          <RescheduleDialog
            scheduling
            appointment={{ name: followUp.name, date: addDays(1), time: "" }}
            doctor={doctor}
            onClose={() => setFollowUp(null)}
            onSave={async (date, time) => {
              await api(`/patients/${followUp.id}/appointments`, {
                body: {
                  doctorId: doctor.id,
                  date,
                  time,
                  reason: "Follow-up consultation",
                },
              });
              setFollowUp(null);
              refresh();
              setPatientId(followUp.id);
              notify("Follow-up appointment confirmed.");
            }}
          />
        )}
        {cancelVisit && (
          <Modal
            title="Cancel this appointment?"
            onClose={() => setCancelVisit(null)}
          >
            <p className="modal-intro">
              Cancel {cancelVisit.name}'s appointment on{" "}
              {displayDate(cancelVisit.date)}?
            </p>
            {actionError && (
              <p className="form-error" role="alert">
                {actionError}
              </p>
            )}
            <div className="modal-actions">
              <button
                className="button button-outline"
                onClick={() => setCancelVisit(null)}
              >
                Keep appointment
              </button>
              <button
                className="button button-danger"
                disabled={busy}
                onClick={cancel}
              >
                {busy ? "Cancelling..." : "Cancel appointment"}
              </button>
            </div>
          </Modal>
        )}
      </div>
    </main>
  );
}

function Availability({
  doctor,
  onSave,
}: {
  doctor: Doctor;
  onSave: (doctor: Doctor) => Promise<void>;
}) {
  const [fee, setFee] = useState(String(doctor.fee));
  const [slots, setSlots] = useState(doctor.slots);
  const [newTime, setNewTime] = useState("");
  const [extraSlots, setExtraSlots] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const options = [
    ...new Set([...baseSlots, ...doctor.slots, ...extraSlots]),
  ].sort();
  const toggle = (time: string) => {
    setSlots((s) =>
      s.includes(time) ? s.filter((t) => t !== time) : [...s, time],
    );
    setSaved(false);
    setError("");
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onSave({ ...doctor, fee: Number(fee), slots: [...slots].sort() });
      setSaved(true);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="availability-layout" role="tabpanel">
      <form className="workspace-form-panel" onSubmit={submit}>
        <div className="workspace-section-heading">
          <div>
            <h2>Your schedule, your way.</h2>
            <p>Make it easier for patients to find a time with you.</p>
          </div>
          <Settings2 size={23} />
        </div>
        <label className="field fee-field">
          Consultation fee (INR)
          <input
            type="number"
            required
            min={0}
            max={100000}
            step={1}
            value={fee}
            onChange={(e) => {
              setFee(e.target.value);
              setSaved(false);
            }}
          />
          <span className="field-hint">
            This fee is shown to patients before they book.
          </span>
        </label>
        <div className="form-divider" />
        <h3 className="availability-title">Daily appointment times</h3>
        <p className="muted-text">
          Select the slots you want to make available for booking.
        </p>
        <div className="availability-slots">
          {options.map((time) => (
            <button
              type="button"
              className={slots.includes(time) ? "selected" : ""}
              aria-pressed={slots.includes(time)}
              key={time}
              onClick={() => toggle(time)}
            >
              {slots.includes(time) ? <Check size={15} /> : <Plus size={15} />}
              {displayTime(time)}
            </button>
          ))}
        </div>
        <div className="add-time-row">
          <label className="field">
            Add another time
            <input
              type="time"
              step={1800}
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              aria-label="New appointment time"
            />
          </label>
          <button
            className="button button-outline"
            type="button"
            disabled={!newTime}
            onClick={() => {
              setExtraSlots((s) => [...new Set([...s, newTime])]);
              setSlots((s) => [...new Set([...s, newTime])]);
              setNewTime("");
              setSaved(false);
              setError("");
            }}
          >
            <Plus size={16} />
            Add time
          </button>
        </div>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="form-actions">
          <span className="saved-indicator">
            {saved && (
              <>
                <CheckCircle2 size={16} />
                Changes saved
              </>
            )}
          </span>
          <button
            className="button button-primary"
            type="submit"
            disabled={busy}
          >
            {busy ? "Saving..." : "Save availability"}
            <Check size={17} />
          </button>
        </div>
      </form>
      <aside className="availability-help">
        <CalendarDays size={29} strokeWidth={1.4} />
        <h3>
          A little planning.
          <br />A smoother day.
        </h3>
        <p>
          Your selected time slots repeat daily and are immediately visible in
          the specialist directory.
        </p>
        <p>
          Existing bookings are preserved when you change your fee or
          availability.
        </p>
        <p>
          All times are in IST. Remove all times if you are temporarily not
          taking bookings.
        </p>
      </aside>
    </div>
  );
}

function PatientRecord({
  appointment,
  readOnly,
  onClose,
  onSaved,
  notify,
}: {
  appointment: Appointment;
  readOnly: boolean;
  onClose: () => void;
  onSaved: (appointment: Appointment) => void;
  notify: (message: string) => void;
}) {
  const [tab, setTab] = useState<"notes" | "prescription" | "history">("notes");
  const [note, setNote] = useState<ClinicalNote>(() =>
    appointment.clinical
      ? {
          ...appointment.clinical,
          medicines: appointment.clinical.medicines.map((m) => ({ ...m })),
        }
      : emptyNote(),
  );
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const update = <K extends keyof ClinicalNote>(
    field: K,
    value: ClinicalNote[K],
  ) => setNote((n) => ({ ...n, [field]: value }));
  const setField = (
    field:
      | "symptoms"
      | "examination"
      | "diagnosis"
      | "treatment"
      | "notes"
      | "advice"
      | "followUp",
    value: string,
  ) => update(field, field === "followUp" && !value ? null : value);
  const save = async (complete = false) => {
    if (busy || readOnly) return;
    if (complete && !note.diagnosis.trim()) {
      setTab("notes");
      setError("Please add a diagnosis before completing the consultation.");
      return;
    }
    if (
      note.medicines.some(
        (m) =>
          !m.name.trim() ||
          !m.dosage.trim() ||
          !m.frequency.trim() ||
          !m.duration.trim(),
      )
    ) {
      setTab("prescription");
      setError(
        "Complete the name, dosage, frequency, and duration for every medicine.",
      );
      return;
    }
    setError("");
    setBusy("save");
    try {
      const {
        version,
        symptoms,
        examination,
        diagnosis,
        treatment,
        notes,
        advice,
        followUp,
        medicines,
      } = note;
      const saved = await api<Appointment>(`/notes/${appointment.id}`, {
        method: "PUT",
        body: {
          version,
          symptoms,
          examination,
          diagnosis,
          treatment,
          notes,
          advice,
          followUp,
          complete,
          medicines: medicines.map(
            ({ name, dosage, frequency, duration, instructions }) => ({
              name,
              dosage,
              frequency,
              duration,
              instructions,
            }),
          ),
        },
      });
      setNote(saved.clinical ?? emptyNote());
      onSaved(saved);
      notify(
        complete
          ? "Consultation saved and marked complete."
          : "Patient record saved.",
      );
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy("");
    }
  };
  const updateMedicine = (id: string, field: keyof Medicine, value: string) =>
    setNote((n) => ({
      ...n,
      medicines: n.medicines.map((m) =>
        m.id === id ? { ...m, [field]: value } : m,
      ),
    }));
  const pdf = appointment.clinical?.prescriptionId
    ? `/prescriptions/${appointment.id}/pdf`
    : `/notes/${appointment.id}/pdf`;
  const download = async () => {
    setBusy("pdf");
    try {
      await downloadFile(pdf);
      notify("The saved clinical PDF has been downloaded.");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy("");
    }
  };
  return (
    <Modal title="Patient consultation" wide onClose={onClose}>
      <div className="record-patient-header">
        <span className="patient-avatar large">
          <UserRound size={27} />
        </span>
        <div>
          <h3>{appointment.name}</h3>
          <p>
            {appointment.patientId} <span className="inline-dot" />{" "}
            {appointment.age} years <span className="inline-dot" />{" "}
            {appointment.gender}
          </p>
        </div>
        <span className={`status-badge ${appointment.status.toLowerCase()}`}>
          {appointment.status}
        </span>
      </div>
      <div className="record-visit-info">
        <span>
          <CalendarDays size={15} />
          {displayDate(appointment.date, true)}, {displayTime(appointment.time)}
        </span>
        <span>{appointment.reason || "General consultation"}</span>
      </div>
      <div
        className="record-tabs"
        role="tablist"
        aria-label="Patient record sections"
      >
        <button
          role="tab"
          aria-selected={tab === "notes"}
          className={tab === "notes" ? "active" : ""}
          onClick={() => setTab("notes")}
        >
          <FileText size={16} />
          Consultation notes
        </button>
        <button
          role="tab"
          aria-selected={tab === "prescription"}
          className={tab === "prescription" ? "active" : ""}
          onClick={() => setTab("prescription")}
        >
          <Stethoscope size={16} />
          Prescription
        </button>
        <button
          role="tab"
          aria-selected={tab === "history"}
          className={tab === "history" ? "active" : ""}
          onClick={() => setTab("history")}
        >
          <History size={16} />
          Revision history
        </button>
      </div>
      {tab === "notes" && (
        <fieldset
          className="record-form"
          role="tabpanel"
          disabled={readOnly || busy === "save"}
        >
          <label className="field">
            Symptoms & examination
            <textarea
              rows={2}
              maxLength={3000}
              value={note.symptoms}
              onChange={(e) => setField("symptoms", e.target.value)}
              placeholder="Presenting symptoms and patient concerns"
            />
          </label>
          <label className="field">
            Examination findings
            <textarea
              rows={2}
              maxLength={3000}
              value={note.examination}
              onChange={(e) => setField("examination", e.target.value)}
            />
          </label>
          <label className="field">
            Diagnosis
            <textarea
              rows={2}
              maxLength={2000}
              value={note.diagnosis}
              onChange={(e) => setField("diagnosis", e.target.value)}
              placeholder="Record your clinical diagnosis"
            />
          </label>
          <label className="field">
            Treatment recommendations
            <input
              maxLength={500}
              value={note.treatment}
              onChange={(e) => setField("treatment", e.target.value)}
              placeholder="Treatment plan used for the treatment report"
            />
          </label>
          <label className="field">
            Treatment & clinical notes
            <textarea
              rows={3}
              maxLength={5000}
              value={note.notes}
              onChange={(e) => setField("notes", e.target.value)}
              placeholder="Treatment plan, advice, and any additional observations"
            />
          </label>
          <label className="field">
            Additional medical advice
            <textarea
              rows={2}
              maxLength={2000}
              value={note.advice}
              onChange={(e) => setField("advice", e.target.value)}
            />
          </label>
          <label className="field follow-up-field">
            Follow-up date <span className="optional">(optional)</span>
            <input
              type="date"
              value={note.followUp ?? ""}
              onChange={(e) => setField("followUp", e.target.value)}
            />
          </label>
        </fieldset>
      )}
      {tab === "prescription" && (
        <fieldset
          className="prescription-panel"
          role="tabpanel"
          disabled={readOnly || busy === "save"}
        >
          <div className="review-title">
            <div>
              <h3>Medicines & instructions</h3>
              <p className="muted-text">
                Add each medicine with its dosage, frequency and duration.
              </p>
            </div>
            <button
              className="button button-outline button-sm"
              disabled={note.medicines.length >= 25}
              onClick={() =>
                setNote((n) => ({
                  ...n,
                  medicines: [
                    ...n.medicines,
                    {
                      id: crypto.randomUUID(),
                      name: "",
                      dosage: "",
                      frequency: "",
                      duration: "",
                      instructions: "",
                    },
                  ],
                }))
              }
            >
              <Plus size={16} />
              Add medicine
            </button>
          </div>
          {!note.medicines.length && (
            <EmptyState
              title="No medicines added"
              message="Add a medicine to include it in the consultation record."
            />
          )}
          {note.medicines.map((medicine, index) => (
            <div className="medicine-row" key={medicine.id}>
              <div className="medicine-row-heading">
                <strong>Medicine {index + 1}</strong>
                <button
                  className="icon-button danger-text"
                  onClick={() =>
                    setNote((n) => ({
                      ...n,
                      medicines: n.medicines.filter(
                        (m) => m.id !== medicine.id,
                      ),
                    }))
                  }
                  aria-label={`Remove medicine ${index + 1}`}
                >
                  <Trash2 size={16} />
                </button>
              </div>
              <div className="form-fields">
                <label className="field">
                  Medicine name
                  <input
                    required
                    maxLength={150}
                    value={medicine.name}
                    onChange={(e) =>
                      updateMedicine(medicine.id, "name", e.target.value)
                    }
                    placeholder="Medicine name"
                  />
                </label>
                <label className="field">
                  Dosage
                  <input
                    required
                    maxLength={100}
                    value={medicine.dosage}
                    onChange={(e) =>
                      updateMedicine(medicine.id, "dosage", e.target.value)
                    }
                    placeholder="Dosage as prescribed"
                  />
                </label>
                <label className="field">
                  Frequency
                  <input
                    required
                    maxLength={100}
                    value={medicine.frequency}
                    onChange={(e) =>
                      updateMedicine(medicine.id, "frequency", e.target.value)
                    }
                    placeholder="Frequency as prescribed"
                  />
                </label>
                <label className="field">
                  Duration
                  <input
                    required
                    maxLength={100}
                    value={medicine.duration}
                    onChange={(e) =>
                      updateMedicine(medicine.id, "duration", e.target.value)
                    }
                    placeholder="Duration as prescribed"
                  />
                </label>
                <label className="field full-width">
                  Instructions <span className="optional">(optional)</span>
                  <input
                    maxLength={500}
                    value={medicine.instructions}
                    onChange={(e) =>
                      updateMedicine(
                        medicine.id,
                        "instructions",
                        e.target.value,
                      )
                    }
                    placeholder="Any additional instructions"
                  />
                </label>
              </div>
            </div>
          ))}
        </fieldset>
      )}
      {tab === "history" && (
        <div role="tabpanel" className="history-panel">
          {appointment.clinical && (
            <details className="history-entry">
              <summary>
                Current saved version {appointment.clinical.version}
                <ChevronRight size={15} />
              </summary>
              <ClinicalDetails note={appointment.clinical} />
            </details>
          )}
          {[...appointment.history].reverse().map((version) => (
            <details className="history-entry" key={version.version}>
              <summary>
                <span>
                  <strong>Previous version {version.version}</strong>
                  <span>
                    {new Date(version.updatedAt).toLocaleString("en-IN")}
                  </span>
                </span>
                <ChevronRight size={15} />
              </summary>
              <ClinicalDetails note={version} />
              {version.prescriptionId && (
                <a
                  className="text-link"
                  href={apiUrl(
                    `/prescriptions/${appointment.id}/pdf?inline=true&revision=${version.version}`,
                  )}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Printer size={15} />
                  View or print this prescription revision
                </a>
              )}
            </details>
          ))}
          {!appointment.clinical && (
            <EmptyState
              title="No saved records yet"
              message="Revisions are kept when a saved consultation or prescription is edited."
            />
          )}
        </div>
      )}
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <div className="record-footer">
        <div>
          {appointment.clinical && (
            <>
              <button
                className="subtle-button"
                onClick={download}
                disabled={Boolean(busy)}
              >
                {busy === "pdf" ? (
                  <Loader2 size={16} className="spin" />
                ) : (
                  <Download size={16} />
                )}
                Saved PDF
              </button>
              <a
                className="subtle-button"
                href={apiUrl(`${pdf}?inline=true`)}
                target="_blank"
                rel="noreferrer"
              >
                <Printer size={16} />
                Print
              </a>
            </>
          )}
        </div>
        {!readOnly && (
          <div>
            <button
              className="button button-outline"
              disabled={Boolean(busy)}
              onClick={() => save()}
            >
              {busy === "save"
                ? "Saving..."
                : tab === "prescription"
                  ? "Save prescription"
                  : "Save notes"}
            </button>
            {appointment.status === "Scheduled" && (
              <button
                className="button button-primary"
                disabled={Boolean(busy)}
                onClick={() => save(true)}
              >
                Save & complete visit
                <Check size={16} />
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
