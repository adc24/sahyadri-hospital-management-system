export type Doctor = {
  id: string;
  name: string;
  initials: string;
  specialty: string;
  qualifications: string;
  experience: number;
  fee: number;
  registration: string;
  slots: string[];
  color: string;
};
export type DoctorProfile = Doctor & {
  mobile: string;
  email: string | null;
  role: "doctor" | "admin";
};
export type Medicine = {
  id: string;
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
};
export type ClinicalNote = {
  symptoms: string;
  examination: string;
  diagnosis: string;
  treatment: string;
  notes: string;
  advice: string;
  followUp: string | null;
  medicines: Medicine[];
  updatedAt: string;
  consultationDate: string;
  version: number;
  authorId: string;
  prescriptionId: string | null;
};
export type AppointmentSummary = {
  id: string;
  patientId: string;
  doctorId: string;
  name: string;
  age: number;
  gender: string;
  date: string;
  time: string;
  fee: number;
  status: "Scheduled" | "Completed" | "Cancelled";
  createdAt: string;
};
export type Appointment = AppointmentSummary & {
  mobile: string;
  email: string;
  reason: string;
  doctorName: string;
  specialty: string;
  registration: string;
  clinical: ClinicalNote | null;
  history: ClinicalNote[];
  changes: {
    event: string;
    snapshot: { date: string; time: string; status: string };
    createdAt: string;
  }[];
};
export type PatientSummary = { id: string; name: string };
export type Patient = PatientSummary & {
  dob: string | null;
  age: number;
  ageAtRegistration: number;
  gender: string;
  bloodGroup: string;
  address: string;
  mobile: string;
  email: string;
  createdAt: string;
};
export type Notification = {
  id: number;
  channel: string;
  event: string;
  status: string;
  updatedAt: string;
};
export type Booking = {
  appointment: AppointmentSummary;
  doctor: Doctor;
  notifications: Notification[];
  accessKey: string | null;
};
export type NewAppointment = {
  doctorId: string;
  date: string;
  time: string;
  reason: string;
  quotedFee: number;
};
export type RegistrationInput = {
  name: string;
  mobile: string;
  email: string;
  dob?: string;
  age?: number;
  gender: string;
  bloodGroup: string;
  address: string;
  consent: boolean;
  appointment: NewAppointment;
};
export type Page<T> = {
  items: T[];
  page: number;
  limit: number;
  total: number;
};
export type PatientHistory = {
  patient: Patient;
  appointments: Appointment[];
  total: number;
  page: number;
  limit: number;
};
export type ReportRow = Appointment & {
  lastConsultationDate: string | null;
  groups: string[];
};
export type ReportPage = Page<ReportRow> & {
  completed: number;
  completedFees: number;
};
export type Overview = {
  today: number;
  scheduled: number;
  completed: number;
  patients: number;
};

export const emptyNote = (): ClinicalNote => ({
  symptoms: "",
  examination: "",
  diagnosis: "",
  treatment: "",
  notes: "",
  advice: "",
  followUp: null,
  medicines: [],
  updatedAt: "",
  consultationDate: "",
  version: 0,
  authorId: "",
  prescriptionId: null,
});

export const baseSlots = [
  "09:00",
  "09:30",
  "10:00",
  "10:30",
  "11:30",
  "14:00",
  "14:30",
  "15:00",
  "16:00",
  "16:30",
];

export function dateISO(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const find = (type: string) =>
    parts.find((part) => part.type === type)?.value;
  return `${find("year")}-${find("month")}-${find("day")}`;
}

export function addDays(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return dateISO(date);
}

export function displayDate(value: string, short = false): string {
  if (!value || Number.isNaN(new Date(`${value}T12:00:00`).getTime()))
    return "Choose a date";
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: short ? "short" : "long",
    ...(short ? {} : { year: "numeric" }),
  });
}

export function displayTime(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours >= 12 ? "PM" : "AM"}`;
}

export function currency(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

export function calculateAge(dob: string): string {
  if (!dob) return "";
  const today = dateISO();
  let years = Number(today.slice(0, 4)) - Number(dob.slice(0, 4));
  if (today.slice(5) < dob.slice(5)) years--;
  return years >= 0 ? String(years) : "";
}

export function dobFromAge(age: string): string {
  const years = Number(age);
  if (!age || !Number.isInteger(years) || years < 0 || years > 120) return "";
  const [year, month, day] = dateISO().split("-").map(Number);
  const birthYear = year - years;
  const lastDay = new Date(Date.UTC(birthYear, month, 0)).getUTCDate();
  return new Date(Date.UTC(birthYear, month - 1, Math.min(day, lastDay)))
    .toISOString()
    .slice(0, 10);
}

/** Accepts "+91 98765 43210", "098765 43210" etc. and returns the 10-digit number. */
export function normalizeMobile(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.length > 10) digits = digits.replace(/^(?:91|0)/, "");
  return digits.slice(0, 10);
}
