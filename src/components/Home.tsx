import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CalendarDays,
  ChevronDown,
  Clock3,
  FileText,
  HeartHandshake,
  Plus,
  Search,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from "lucide-react";
import type { Doctor } from "../data";
import { useApi } from "../api";
import { addDays, currency, dateISO, displayTime } from "../data";
import {
  Avatar,
  EmptyState,
  Eyebrow,
  LoadStatus,
  Reveal,
  TextLink,
} from "./UI";

type Props = {
  navigate: (path: string) => void;
  openSupport: () => void;
};

const questions = [
  {
    question: "Do I need an account to book an appointment?",
    answer:
      "No account is needed. Enter your personal and contact details, choose a specialist, and select an available time. You will receive a patient ID and a downloadable appointment slip. Keep your patient ID and booking access code to manage your bookings later.",
  },
  {
    question: "Can I see the consultation fee before booking?",
    answer:
      "Yes. Every specialist has a clearly displayed consultation fee. Your appointment summary shows the fee again before you confirm. No online payment is collected.",
  },
  {
    question: "What should I bring to my appointment?",
    answer:
      "For a real hospital visit, bring a photo ID, your appointment slip, any previous medical reports, and a list of medicines you currently take. It is a good idea to arrive about 15 minutes early.",
  },
  {
    question: "Can I change or cancel my appointment?",
    answer:
      "Yes. Use the reschedule or cancel option on your appointment confirmation page. Available slots are updated after the server confirms changes. The doctor workspace can also reschedule a patient visit.",
  },
];

export default function Home({ navigate, openSupport }: Props) {
  const [query, setQuery] = useState("");
  const [specialty, setSpecialty] = useState("all");
  const [date, setDate] = useState(addDays(1));
  const directory = useApi<Doctor[]>(
    `/doctors?date=${encodeURIComponent(date)}`,
  );
  const doctors = directory.data ?? [];
  const [showAll, setShowAll] = useState(false);
  const [openQuestion, setOpenQuestion] = useState<number | null>(0);
  const filtered = useMemo(
    () =>
      doctors.filter(
        (doctor) =>
          (specialty === "all" || doctor.specialty === specialty) &&
          `${doctor.name} ${doctor.specialty}`
            .toLowerCase()
            .includes(query.toLowerCase().trim()),
      ),
    [doctors, query, specialty],
  );
  const visibleDoctors =
    showAll || query || specialty !== "all" ? filtered : filtered.slice(0, 6);
  const scrollTo = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  const book = (doctor?: Doctor, time?: string) => {
    const params = new URLSearchParams({ date });
    if (doctor) params.set("doctor", doctor.id);
    if (time) params.set("time", time);
    navigate(`/register?${params.toString()}`);
  };

  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <motion.img
          className="hero-photo"
          src="/images/hero-consultation.jpg"
          alt="A Sahyadri specialist listening to a patient in a welcoming consultation room"
          fetchPriority="high"
          initial={{ scale: 1.035 }}
          animate={{ scale: 1 }}
          transition={{ duration: 1.6, ease: "easeOut" }}
        />
        <div className="hero-wash" />
        <div className="container hero-content">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.08 }}
          >
            <Eyebrow>CONNECTED CARE. CLOSE TO YOU.</Eyebrow>
          </motion.div>
          <motion.h1
            id="hero-title"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.18 }}
          >
            Expert care.
            <br />
            The <span>Sahyadri</span> way.
          </motion.h1>
          <motion.p
            className="hero-description"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.28 }}
          >
            The right specialist. A time that works for you.
            <br className="desktop-break" /> A simpler journey to better health,
            all in one place.
          </motion.p>
          <motion.div
            className="hero-actions"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.38 }}
          >
            <button
              className="button button-primary button-lg"
              onClick={() => book()}
            >
              <CalendarDays size={18} />
              Book an appointment
              <ArrowRight size={18} />
            </button>
            <button
              className="hero-secondary"
              onClick={() => scrollTo("specialists")}
            >
              Meet our specialists
              <ArrowUpRight size={18} />
            </button>
          </motion.div>
        </div>
        <button
          className="hero-scroll"
          onClick={() => scrollTo("how-it-works")}
          aria-label="Discover how your care journey works"
        >
          <ArrowDown size={18} />
        </button>
      </section>

      <section className="journey-section section-space" id="how-it-works">
        <div className="container">
          <Reveal className="section-heading">
            <Eyebrow>YOUR CARE JOURNEY</Eyebrow>
            <h2>Better care. Fewer steps.</h2>
            <p>
              From your first visit to your follow-up, we keep it simple and
              connected.
            </p>
          </Reveal>
          <div className="journey-grid">
            <Reveal className="journey-item" delay={0.04}>
              <button
                className="journey-image-link"
                onClick={() => book()}
                aria-label="Start patient registration"
              >
                <img
                  src="/images/patient-registration.jpg"
                  alt="A friendly receptionist helping a patient register"
                  loading="lazy"
                />
                <span className="image-link-arrow">
                  <ArrowUpRight size={22} />
                </span>
              </button>
              <div className="journey-content">
                <span className="journey-step">
                  01 <span /> A WARM WELCOME
                </span>
                <h3>A few details. A fresh start.</h3>
                <p>
                  Register in minutes, with no account needed. Your patient ID
                  is ready when you are.
                </p>
                <TextLink onClick={() => book()}>
                  Register as a patient
                </TextLink>
              </div>
            </Reveal>
            <Reveal className="journey-item" delay={0.12}>
              <button
                className="journey-image-link"
                onClick={() => scrollTo("specialists")}
                aria-label="Browse our specialist doctors"
              >
                <img
                  src="/images/specialist-team.jpg"
                  alt="A team of experienced Sahyadri specialist doctors"
                  loading="lazy"
                />
                <span className="image-link-arrow">
                  <ArrowUpRight size={22} />
                </span>
              </button>
              <div className="journey-content">
                <span className="journey-step">
                  02 <span /> THE RIGHT EXPERTISE
                </span>
                <h3>Your specialist. Your time.</h3>
                <p>
                  Find the right doctor, see consultation fees upfront, and
                  choose a convenient time.
                </p>
                <TextLink onClick={() => scrollTo("specialists")}>
                  Find your specialist
                </TextLink>
              </div>
            </Reveal>
            <Reveal className="journey-item" delay={0.2}>
              <button
                className="journey-image-link"
                onClick={() => navigate("/doctor")}
                aria-label="Explore connected care in the doctor workspace"
              >
                <img
                  className="consultation-crop"
                  src="/images/hero-consultation.jpg"
                  alt="A doctor providing attentive, personalised care"
                  loading="lazy"
                />
                <span className="image-link-arrow">
                  <ArrowUpRight size={22} />
                </span>
              </button>
              <div className="journey-content">
                <span className="journey-step">
                  03 <span /> CARE THAT CONTINUES
                </span>
                <h3>Connected beyond your visit.</h3>
                <p>
                  Consultation notes, prescriptions, and follow-ups,
                  thoughtfully brought together.
                </p>
                <TextLink onClick={() => navigate("/doctor")}>
                  Explore connected care
                </TextLink>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      <section className="specialists-section section-space" id="specialists">
        <div className="container">
          <Reveal className="section-heading specialist-heading">
            <div>
              <Eyebrow>PEOPLE YOU CAN COUNT ON</Eyebrow>
              <h2>Expert hands. Personal care.</h2>
              <p>
                Find your specialist, with clear fees and a time that suits you.
              </p>
            </div>
            <div className="specialist-count">
              <Stethoscope size={21} />
              <span>
                <strong>
                  {directory.data
                    ? `${doctors.length} specialists`
                    : "Specialist directory"}
                </strong>
                <span>One connected care team</span>
              </span>
            </div>
          </Reveal>
          <Reveal>
            <div className="directory-toolbar">
              <label className="search-field">
                <Search size={18} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by doctor or specialty"
                  aria-label="Search doctors"
                />
                {query && (
                  <button
                    onClick={() => setQuery("")}
                    aria-label="Clear doctor search"
                  >
                    <Plus size={17} className="rotate-45" />
                  </button>
                )}
              </label>
              <div className="select-wrap">
                <Stethoscope size={17} />
                <select
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  aria-label="Filter by specialty"
                >
                  <option value="all">All specialties</option>
                  {[...new Set(doctors.map((doctor) => doctor.specialty))].map(
                    (specialty) => (
                      <option key={specialty} value={specialty}>
                        {specialty}
                      </option>
                    ),
                  )}
                </select>
                <ChevronDown size={15} />
              </div>
              <label className="directory-date">
                <span>Appointments for</span>
                <input
                  type="date"
                  min={dateISO()}
                  max={addDays(90)}
                  value={date}
                  onChange={(e) => {
                    if (e.target.value) setDate(e.target.value);
                  }}
                  aria-label="Appointment date"
                />
              </label>
            </div>
            <div className="directory-meta">
              <span>
                Showing {visibleDoctors.length} of {filtered.length} specialists
              </span>
              <span>
                <span className="status-dot" />
                Fees shown upfront. No surprises.
              </span>
            </div>
          </Reveal>
          {!directory.data && (
            <LoadStatus
              loading={directory.loading}
              error={directory.error?.message}
              retry={directory.refresh}
              label="Loading specialist availability"
            />
          )}
          <div className="doctor-grid">
            {visibleDoctors.map((doctor, index) => (
              <DoctorCard
                key={doctor.id}
                doctor={doctor}
                index={index}
                book={(time) => book(doctor, time)}
              />
            ))}
          </div>
          {directory.data && filtered.length === 0 && (
            <EmptyState
              title="Let's find the right specialist"
              message="No doctors match your search. Try a different name or specialty."
              action={
                <button
                  className="button button-outline"
                  onClick={() => {
                    setQuery("");
                    setSpecialty("all");
                  }}
                >
                  Clear filters
                </button>
              }
            />
          )}
          {doctors.length > 6 && !showAll && !query && specialty === "all" && (
            <div className="all-specialists">
              <button
                className="button button-outline"
                onClick={() => setShowAll(true)}
              >
                View all {doctors.length} specialists
                <ArrowDown size={17} />
              </button>
            </div>
          )}
          {doctors.length > 6 && showAll && !query && specialty === "all" && (
            <div className="all-specialists">
              <button
                className="button button-outline"
                onClick={() => {
                  setShowAll(false);
                  scrollTo("specialists");
                }}
              >
                Show fewer specialists
                <ChevronDown size={17} className="rotate-180" />
              </button>
            </div>
          )}
        </div>
      </section>

      <section className="care-promise section-space">
        <div className="container care-promise-grid">
          <Reveal>
            <Eyebrow>THOUGHTFUL AT EVERY STEP</Eyebrow>
            <h2>
              More care.
              <br />
              Less to worry about.
            </h2>
            <p>
              Your health journey should feel reassuring, not overwhelming. We
              take care of the details, so you can focus on feeling better.
            </p>
            <button className="button button-primary" onClick={() => book()}>
              Let's get you started
              <ArrowRight size={17} />
            </button>
          </Reveal>
          <Reveal className="promise-list" delay={0.12}>
            <div>
              <span className="promise-icon">
                <UserRound size={24} strokeWidth={1.6} />
              </span>
              <span>
                <h3>No accounts. No extra steps.</h3>
                <p>A simple registration is all you need to book your visit.</p>
              </span>
            </div>
            <div>
              <span className="promise-icon">
                <BadgeCheck size={24} strokeWidth={1.6} />
              </span>
              <span>
                <h3>Clarity before your consultation.</h3>
                <p>Know your specialist, your time, and your fee in advance.</p>
              </span>
            </div>
            <div>
              <span className="promise-icon">
                <FileText size={24} strokeWidth={1.6} />
              </span>
              <span>
                <h3>Your visit, neatly in one place.</h3>
                <p>Download your patient ID and appointment slip instantly.</p>
              </span>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="doctor-banner">
        <div className="container doctor-banner-content">
          <Reveal>
            <Eyebrow light>FOR OUR DOCTORS</Eyebrow>
            <h2>
              More time for patients.
              <br />
              Less time on paperwork.
            </h2>
            <p>
              Your appointments, clinical notes, and prescriptions.
              <br className="desktop-break" /> One thoughtfully connected
              workspace.
            </p>
            <button
              className="button button-white"
              onClick={() => navigate("/doctor")}
            >
              <Stethoscope size={18} />
              Open doctor workspace
              <ArrowRight size={18} />
            </button>
          </Reveal>
          <Reveal className="doctor-banner-details" delay={0.12}>
            <div>
              <CalendarDays size={22} />
              <span>
                <h3>A schedule that works for you</h3>
                <p>Manage availability, fees, and patient appointments.</p>
              </span>
            </div>
            <div>
              <HeartHandshake size={23} />
              <span>
                <h3>A fuller picture of every patient</h3>
                <p>
                  Keep consultation notes and prescription history together.
                </p>
              </span>
            </div>
            <div>
              <ShieldCheck size={22} />
              <span>
                <h3>Records, ready when you need them</h3>
                <p>
                  Download consultation PDFs and export appointment reports.
                </p>
              </span>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="faq-section section-space" id="questions">
        <div className="container faq-grid">
          <Reveal>
            <Eyebrow>A LITTLE CLARITY</Eyebrow>
            <h2>Before your visit.</h2>
            <p>A few things you might be wondering.</p>
            <TextLink onClick={openSupport}>We're here to help</TextLink>
          </Reveal>
          <Reveal className="faq-list" delay={0.1}>
            {questions.map((item, index) => (
              <div
                className={`faq-item ${openQuestion === index ? "open" : ""}`}
                key={item.question}
              >
                <button
                  aria-expanded={openQuestion === index}
                  aria-controls={`faq-answer-${index}`}
                  onClick={() =>
                    setOpenQuestion(openQuestion === index ? null : index)
                  }
                >
                  {item.question}
                  <Plus size={18} />
                </button>
                <div
                  className="faq-answer"
                  id={`faq-answer-${index}`}
                  hidden={openQuestion !== index}
                >
                  <p>{item.answer}</p>
                </div>
              </div>
            ))}
          </Reveal>
        </div>
      </section>
    </>
  );
}

function DoctorCard({
  doctor,
  index,
  book,
}: {
  doctor: Doctor;
  index: number;
  book: (time?: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const available = doctor.slots;
  return (
    <Reveal className="doctor-card" delay={(index % 3) * 0.06}>
      <div className="doctor-card-top">
        <Avatar doctor={doctor} />
        <div>
          <h3>{doctor.name}</h3>
          <p>{doctor.specialty}</p>
        </div>
        <BadgeCheck className="verified-icon" size={19} />
      </div>
      <div className="doctor-credentials">
        <p>{doctor.qualifications}</p>
        <span>{doctor.experience} years of experience</span>
      </div>
      <div className="doctor-slots">
        <span className="slot-label">
          <Clock3 size={14} />
          {available.length
            ? "Available appointments"
            : "No slots available on this date"}
        </span>
        <div className="mini-slots">
          {available.slice(0, expanded ? undefined : 3).map((time) => (
            <button
              key={time}
              onClick={() => book(time)}
              aria-label={`Book ${doctor.name} at ${displayTime(time)}`}
            >
              {displayTime(time)}
            </button>
          ))}
          {available.length > 3 && (
            <button
              className="more-slots"
              onClick={() => setExpanded(!expanded)}
              aria-label={`${expanded ? "Show fewer" : "Show all"} slots for ${doctor.name}`}
            >
              {expanded ? "Less" : `+${available.length - 3}`}
            </button>
          )}
          {!available.length && (
            <p className="no-slots">Please choose another appointment date.</p>
          )}
        </div>
      </div>
      <div className="doctor-card-footer">
        <span className="doctor-fee">
          <strong>{currency(doctor.fee)}</strong>
          <span>per consultation</span>
        </span>
        <button
          className="button button-primary button-sm"
          onClick={() => book()}
          disabled={!available.length}
        >
          Book a visit
          <ArrowRight size={15} />
        </button>
      </div>
    </Reveal>
  );
}
