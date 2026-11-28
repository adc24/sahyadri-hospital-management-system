import { useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowRight,
  CalendarDays,
  ChevronRight,
  Download,
  FileText,
  Printer,
  Search,
  ShieldCheck,
} from "lucide-react";
import { api, apiUrl, downloadFile, errorMessage, useApi } from "../api";
import type {
  ClinicalNote,
  Doctor,
  DoctorProfile,
  Notification,
  Page,
  Patient,
  PatientHistory,
  ReportPage,
  ReportRow,
} from "../data";
import { addDays, currency, displayDate, displayTime } from "../data";
import { notificationLabel } from "./Registration";
import { EmptyState, LoadStatus, Modal, Pager } from "./UI";

export function PatientDirectory({ onOpen }: { onOpen: (id: string) => void }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const patients = useApi<Page<Patient>>("/patients/search", { search, page });
  return (
    <div role="tabpanel">
      <div className="workspace-section-heading">
        <div>
          <h2>Patient directory</h2>
          <p>
            Find an authorized patient and view their profile, visits, and
            medical history.
          </p>
        </div>
      </div>
      <div className="workspace-table-wrap">
        <div className="workspace-filters">
          <label className="search-field">
            <Search size={17} />
            <input
              aria-label="Search patients"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by name, patient ID, or mobile"
            />
          </label>
        </div>
        <LoadStatus
          loading={patients.loading}
          error={patients.error?.message}
          retry={patients.refresh}
        />
        {patients.data &&
          (patients.data.items.length ? (
            <div className="table-scroll">
              <table className="appointments-table">
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Contact</th>
                    <th>Registered</th>
                    <th>Patient profile</th>
                  </tr>
                </thead>
                <tbody>
                  {patients.data.items.map((patient) => (
                    <tr key={patient.id}>
                      <td>
                        <strong>{patient.name}</strong>
                        <span className="table-secondary">{patient.id}</span>
                      </td>
                      <td>
                        +91 {patient.mobile}
                        <span className="table-secondary">{patient.email}</span>
                      </td>
                      <td>{displayDate(patient.createdAt.slice(0, 10))}</td>
                      <td>
                        <button
                          className="text-link"
                          onClick={() => onOpen(patient.id)}
                        >
                          Open patient profile
                          <ChevronRight size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="No patients found"
              message="Try a different name, patient ID, or mobile number."
            />
          ))}
        {patients.data && <Pager {...patients.data} onChange={setPage} />}
      </div>
    </div>
  );
}

export function ClinicalDetails({ note }: { note: ClinicalNote }) {
  return (
    <dl className="clinical-details">
      <dt>Consultation date</dt>
      <dd>{displayDate(note.consultationDate)}</dd>
      <dt>Symptoms</dt>
      <dd>{note.symptoms || "Not recorded"}</dd>
      <dt>Examination</dt>
      <dd>{note.examination || "Not recorded"}</dd>
      <dt>Diagnosis</dt>
      <dd>{note.diagnosis || "Not recorded"}</dd>
      <dt>Treatment recommendations</dt>
      <dd>{note.treatment || "Not recorded"}</dd>
      <dt>Consultation notes</dt>
      <dd>{note.notes || "Not recorded"}</dd>
      <dt>Additional advice</dt>
      <dd>{note.advice || "Not recorded"}</dd>
      <dt>Follow-up date</dt>
      <dd>{note.followUp ? displayDate(note.followUp) : "Not recorded"}</dd>
      <dt>Medicines</dt>
      <dd>
        {note.medicines.length ? (
          <ul>
            {note.medicines.map((m) => (
              <li key={m.id}>
                <strong>{m.name}</strong> | {m.dosage} | {m.frequency} |{" "}
                {m.duration}
                {m.instructions ? ` | ${m.instructions}` : ""}
              </li>
            ))}
          </ul>
        ) : (
          "None recorded"
        )}
      </dd>
    </dl>
  );
}

export function PatientProfile({
  patientId,
  onClose,
  onRecord,
  onSchedule,
  notify,
}: {
  patientId: string;
  onClose: () => void;
  onRecord: (appointmentId: string) => void;
  onSchedule?: (patient: Patient) => void;
  notify: (message: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const history = useApi<PatientHistory>(
    `/patients/${encodeURIComponent(patientId)}?page=${page}`,
  );
  const pdf = `/reports/patients/${encodeURIComponent(patientId)}/pdf`;
  const download = async () => {
    setBusy(true);
    try {
      await downloadFile(pdf);
      notify("Patient medical history downloaded.");
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Patient profile & medical history" wide onClose={onClose}>
      <LoadStatus
        loading={history.loading}
        error={history.error?.message}
        retry={history.refresh}
      />
      {history.data && (
        <>
          <div className="record-patient-header">
            <span className="patient-avatar large">
              <FileText size={24} />
            </span>
            <div>
              <h3>{history.data.patient.name}</h3>
              <p>
                {history.data.patient.id} · Registered{" "}
                {displayDate(history.data.patient.createdAt.slice(0, 10))}
              </p>
            </div>
          </div>
          <div className="review-section">
            <dl className="review-grid">
              <div>
                <dt>Mobile number</dt>
                <dd>+91 {history.data.patient.mobile}</dd>
              </div>
              <div>
                <dt>Email address</dt>
                <dd>{history.data.patient.email}</dd>
              </div>
              <div>
                <dt>Age & gender</dt>
                <dd>
                  {history.data.patient.age} years
                  {history.data.patient.dob ? "" : " (at registration)"},{" "}
                  {history.data.patient.gender}
                </dd>
              </div>
              <div>
                <dt>Date of birth</dt>
                <dd>
                  {history.data.patient.dob
                    ? displayDate(history.data.patient.dob)
                    : "Not recorded"}
                </dd>
              </div>
              <div>
                <dt>Blood group</dt>
                <dd>{history.data.patient.bloodGroup || "Not recorded"}</dd>
              </div>
              <div>
                <dt>Address</dt>
                <dd>{history.data.patient.address}</dd>
              </div>
            </dl>
          </div>
          <div className="row-actions record-tools">
            <button
              className="button button-outline"
              onClick={download}
              disabled={busy}
            >
              <Download size={16} />
              Download history PDF
            </button>
            <a
              className="button button-outline"
              href={apiUrl(`${pdf}?inline=true`)}
              target="_blank"
              rel="noreferrer"
            >
              <Printer size={16} />
              Print report
            </a>
            {onSchedule && (
              <button
                className="button button-primary"
                onClick={() => onSchedule(history.data!.patient)}
              >
                <CalendarDays size={16} />
                Book follow-up
              </button>
            )}
          </div>
          <h3 className="report-subheading">
            Appointment, consultation & treatment history
          </h3>
          {history.data.appointments.map((a) => (
            <details className="medical-visit" key={a.id}>
              <summary>
                <span>
                  <strong>
                    {displayDate(a.date)} · {displayTime(a.time)} IST
                  </strong>
                  <span>
                    {a.doctorName} · {a.specialty}
                  </span>
                </span>
                <span className={`status-badge ${a.status.toLowerCase()}`}>
                  {a.status}
                </span>
              </summary>
              <div className="medical-visit-body">
                <p>
                  <strong>Appointment ID:</strong> {a.id}
                </p>
                <p>
                  <strong>Reason:</strong> {a.reason || "Not recorded"}
                </p>
                {a.changes.length > 0 && (
                  <p>
                    <strong>Appointment changes:</strong>{" "}
                    {a.changes
                      .map(
                        (change) =>
                          `${change.event} (${displayDate(change.snapshot.date, true)} ${displayTime(change.snapshot.time)})`,
                      )
                      .join("; ")}
                  </p>
                )}
                {a.clinical ? (
                  <>
                    <ClinicalDetails note={a.clinical} />
                    {a.clinical.prescriptionId && (
                      <a
                        className="text-link"
                        href={apiUrl(`/prescriptions/${a.id}/pdf?inline=true`)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open current prescription
                        <Printer size={15} />
                      </a>
                    )}
                    {a.history.map((version) => (
                      <details className="history-entry" key={version.version}>
                        <summary>
                          Previous consultation version {version.version}
                          <ChevronRight size={14} />
                        </summary>
                        <ClinicalDetails note={version} />
                        {version.prescriptionId && (
                          <a
                            className="text-link"
                            href={apiUrl(
                              `/prescriptions/${a.id}/pdf?inline=true&revision=${version.version}`,
                            )}
                            target="_blank"
                            rel="noreferrer"
                          >
                            View prescription revision
                            <Printer size={14} />
                          </a>
                        )}
                      </details>
                    ))}
                  </>
                ) : (
                  <p>No consultation recorded for this appointment.</p>
                )}
                <button className="text-link" onClick={() => onRecord(a.id)}>
                  Open consultation record
                  <ArrowRight size={16} />
                </button>
              </div>
            </details>
          ))}
          <Pager {...history.data} onChange={setPage} />
        </>
      )}
    </Modal>
  );
}

type Group = "patient" | "treatment" | "medicine";
export function MedicalReports({
  doctor,
  doctors,
  view,
  onPatient,
  notify,
}: {
  doctor: DoctorProfile;
  doctors: Doctor[];
  view: Group;
  onPatient: (id: string) => void;
  notify: (message: string) => void;
}) {
  const [filters, setFilters] = useState({
    search: "",
    doctorId: "",
    treatment: "",
    medicine: "",
    fromDate: addDays(-30),
    toDate: addDays(90),
    groupBy: view,
  });
  const [query, setQuery] = useState(filters);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState("");
  const body = {
    ...query,
    page,
    fromDate: query.fromDate || null,
    toDate: query.toDate || null,
    doctorId: query.doctorId || null,
  };
  const report = useApi<ReportPage>("/reports/search", body);
  const grouped = new Map<string, ReportRow[]>();
  for (const appointment of report.data?.items ?? []) {
    const names =
      query.groupBy === "patient"
        ? [`${appointment.name} (${appointment.patientId})`]
        : appointment.groups;
    for (const name of names)
      grouped.set(name, [...(grouped.get(name) ?? []), appointment]);
  }
  const field = (key: keyof typeof filters, value: string) =>
    setFilters((old) => ({ ...old, [key]: value }));
  const download = async (type: "pdf" | "csv") => {
    setBusy(type);
    try {
      await downloadFile(`/reports/export/${type}`, { body });
      notify(`${type.toUpperCase()} report downloaded.`);
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="reports-panel" role="tabpanel">
      <div className="workspace-section-heading">
        <div>
          <h2>
            {view === "medicine"
              ? "Medicine reports"
              : view === "treatment"
                ? "Treatment history"
                : "All authorized patient reports"}
          </h2>
          <p>
            Filter patient records and export the exact matching results, not
            just the current page.
          </p>
        </div>
        <div className="row-actions">
          <button
            className="button button-outline"
            disabled={Boolean(busy) || !report.data?.total}
            onClick={() => download("pdf")}
          >
            <Download size={16} />
            {busy === "pdf" ? "Preparing..." : "Download PDF"}
          </button>
          <button
            className="button button-primary"
            disabled={Boolean(busy) || !report.data?.total}
            onClick={() => download("csv")}
          >
            <Download size={16} />
            {busy === "csv" ? "Preparing..." : "Export for Excel (.csv)"}
          </button>
        </div>
      </div>
      <form
        className="workspace-form-panel report-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setQuery(filters);
        }}
      >
        <div className="form-fields report-filter-fields">
          <label className="field">
            Search by patient
            <input
              maxLength={100}
              value={filters.search}
              onChange={(e) => field("search", e.target.value)}
              placeholder="Name, ID, or mobile number"
            />
          </label>
          <label className="field">
            Filter by doctor
            <select
              value={filters.doctorId}
              onChange={(e) => field("doctorId", e.target.value)}
            >
              <option value="">
                {doctor.role === "admin"
                  ? "All authorized specialists"
                  : "My assigned patients"}
              </option>
              {(doctor.role === "admin" ? doctors : [doctor]).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Filter by treatment
            <input
              maxLength={150}
              value={filters.treatment}
              onChange={(e) => field("treatment", e.target.value)}
              placeholder="Treatment recommendation"
            />
          </label>
          <label className="field">
            Filter by medicine
            <input
              maxLength={150}
              value={filters.medicine}
              onChange={(e) => field("medicine", e.target.value)}
              placeholder="Medicine name"
            />
          </label>
          <label className="field">
            From date
            <input
              type="date"
              max={filters.toDate || undefined}
              value={filters.fromDate}
              onChange={(e) => field("fromDate", e.target.value)}
            />
          </label>
          <label className="field">
            To date
            <input
              type="date"
              min={filters.fromDate || undefined}
              value={filters.toDate}
              onChange={(e) => field("toDate", e.target.value)}
            />
          </label>
          <label className="field">
            Report grouping
            <select
              value={filters.groupBy}
              onChange={(e) => field("groupBy", e.target.value)}
            >
              <option value="patient">Patient-wise</option>
              <option value="treatment">Treatment-wise</option>
              <option value="medicine">Medicine-wise</option>
            </select>
          </label>
        </div>
        <div className="report-filter-actions">
          <button className="button button-primary" type="submit">
            <Search size={16} />
            Apply filters
          </button>
        </div>
      </form>
      <LoadStatus
        loading={report.loading}
        error={report.error?.message}
        retry={report.refresh}
      />
      {report.data && (
        <>
          <div className="workspace-metrics report-metrics">
            <div>
              <span>Matching appointments</span>
              <strong>{report.data.total}</strong>
            </div>
            <div>
              <span>Completed consultations</span>
              <strong>{report.data.completed}</strong>
            </div>
            <div>
              <span>Completed consultation fees</span>
              <strong>{currency(report.data.completedFees)}</strong>
            </div>
          </div>
          <div className="workspace-table-wrap">
            {report.data.items.length ? (
              <div className="table-scroll">
                <table className="appointments-table clinical-report-table">
                  <thead>
                    <tr>
                      <th>Patient & contact</th>
                      <th>Assigned doctor</th>
                      <th>Appointment / consultation</th>
                      <th>Diagnosis & treatment</th>
                      <th>Medicines</th>
                      <th>Patient report</th>
                    </tr>
                  </thead>
                  {[...grouped.entries()]
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([group, appointments]) => (
                      <tbody key={group}>
                        <tr className="report-group">
                          <th scope="rowgroup" colSpan={6}>
                            {group}
                          </th>
                        </tr>
                        {appointments.map((a) => (
                          <tr key={a.id} data-report-row>
                            <td>
                              <strong>{a.name}</strong>
                              <span className="table-secondary">
                                {a.patientId}
                              </span>
                              <span className="table-secondary">
                                {a.mobile} · {a.email}
                              </span>
                            </td>
                            <td>
                              {a.doctorName}
                              <span className="table-secondary">
                                {a.specialty}
                              </span>
                            </td>
                            <td>
                              {displayDate(a.date, true)} ·{" "}
                              {displayTime(a.time)}
                              <span className="table-secondary">
                                {a.status} · {a.id}
                              </span>
                              <span className="table-secondary">
                                Consultation:{" "}
                                {a.clinical
                                  ? displayDate(
                                      a.clinical.consultationDate,
                                      true,
                                    )
                                  : "None"}
                              </span>
                              <span className="table-secondary">
                                Last:{" "}
                                {a.lastConsultationDate
                                  ? displayDate(a.lastConsultationDate, true)
                                  : "None"}
                              </span>
                            </td>
                            <td>
                              {a.clinical?.diagnosis || "Not recorded"}
                              <span className="table-secondary">
                                {a.clinical?.treatment}
                              </span>
                            </td>
                            <td>
                              {(query.groupBy === "medicine"
                                ? a.groups.join(", ")
                                : a.clinical?.medicines
                                    .map((m) => m.name)
                                    .join(", ")) || "None recorded"}
                            </td>
                            <td>
                              <button
                                className="text-link"
                                onClick={() => onPatient(a.patientId)}
                              >
                                View patient report
                                <ChevronRight size={15} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    ))}
                </table>
              </div>
            ) : (
              <EmptyState
                title="No matching visits"
                message="Try clearing some filters or expanding the date range."
              />
            )}
            <Pager {...report.data} onChange={setPage} />
          </div>
        </>
      )}
    </div>
  );
}

export function DoctorSettings({
  doctor,
  onProfile,
  onPasswordChange,
  notify,
}: {
  doctor: DoctorProfile;
  onProfile: (doctor: DoctorProfile) => void;
  onPasswordChange: () => void;
  notify: (message: string) => void;
}) {
  const [form, setForm] = useState({
    name: doctor.name,
    email: doctor.email ?? "",
    qualifications: doctor.qualifications,
    experience: doctor.experience,
  });
  const [password, setPassword] = useState({
    currentPassword: "",
    newPassword: "",
  });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const log = useApi<Page<Notification>>(
    doctor.role === "admin" ? `/notifications?page=${page}` : null,
  );
  const save = async (event: FormEvent, changingPassword = false) => {
    event.preventDefault();
    setError("");
    setBusy(changingPassword ? "password" : "profile");
    try {
      if (changingPassword) {
        await api("/auth/password", { method: "PUT", body: password });
        onPasswordChange();
      } else {
        onProfile(
          await api<DoctorProfile>("/doctors/me/profile", {
            method: "PUT",
            body: { ...form, email: form.email || null },
          }),
        );
        notify("Profile settings saved.");
      }
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy("");
    }
  };
  return (
    <div role="tabpanel" className="settings-panel">
      <div className="workspace-section-heading">
        <div>
          <h2>Profile settings</h2>
          <p>Manage your public profile and secure sign-in details.</p>
        </div>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="settings-grid">
        <form className="workspace-form-panel" onSubmit={save}>
          <h3>Profile information</h3>
          <div className="form-fields">
            <label className="field">
              Full name
              <input
                required
                maxLength={100}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label className="field">
              Registered mobile
              <input readOnly value={`+91 ${doctor.mobile}`} />
            </label>
            <label className="field">
              Contact email
              <input
                type="email"
                maxLength={254}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </label>
            <label className="field">
              Years of experience
              <input
                type="number"
                required
                min={0}
                max={80}
                value={form.experience}
                onChange={(e) =>
                  setForm({ ...form, experience: Number(e.target.value) })
                }
              />
            </label>
            <label className="field full-width">
              Qualifications
              <input
                required
                maxLength={200}
                value={form.qualifications}
                onChange={(e) =>
                  setForm({ ...form, qualifications: e.target.value })
                }
              />
            </label>
          </div>
          <div className="form-actions">
            <span className="muted-text">
              {doctor.specialty} · {doctor.registration}
            </span>
            <button className="button button-primary" disabled={Boolean(busy)}>
              {busy === "profile" ? "Saving..." : "Save profile"}
            </button>
          </div>
        </form>
        <form
          className="workspace-form-panel"
          onSubmit={(event) => save(event, true)}
        >
          <h3>
            <ShieldCheck size={17} /> Change password
          </h3>
          <p className="muted-text">
            Changing your password signs out all active sessions.
          </p>
          <div className="record-form">
            <label className="field">
              Current password
              <input
                type="password"
                required
                maxLength={128}
                autoComplete="current-password"
                value={password.currentPassword}
                onChange={(e) =>
                  setPassword({ ...password, currentPassword: e.target.value })
                }
              />
            </label>
            <label className="field">
              New password
              <input
                type="password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                value={password.newPassword}
                onChange={(e) =>
                  setPassword({ ...password, newPassword: e.target.value })
                }
              />
              <span className="field-hint">At least 12 characters.</span>
            </label>
          </div>
          <div className="form-actions">
            <button className="button button-primary" disabled={Boolean(busy)}>
              {busy === "password" ? "Updating..." : "Update password"}
            </button>
          </div>
        </form>
      </div>
      {doctor.role === "admin" && (
        <section className="workspace-form-panel notification-settings">
          <h3>Patient message activity</h3>
          <p className="muted-text">
            Confirmation emails and SMS sent to patients.
          </p>
          <LoadStatus
            loading={log.loading}
            error={log.error?.message}
            retry={log.refresh}
          />
          {log.data && (
            <>
              <ul className="notification-admin-list">
                {log.data.items.map((item) => (
                  <li key={item.id}>
                    <span>
                      #{item.id} · {item.event} · {item.channel.toUpperCase()}
                    </span>
                    <strong>
                      {notificationLabel[item.status] ?? item.status}
                    </strong>
                  </li>
                ))}
              </ul>
              {!log.data.items.length && (
                <p className="muted-text">No messages have been sent yet.</p>
              )}
              <Pager {...log.data} onChange={setPage} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
