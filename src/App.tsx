import { useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardPlus,
  Info,
  MapPin,
  Menu,
  Stethoscope,
  X,
} from "lucide-react";
import type { Booking, Doctor, DoctorProfile } from "./data";
import { api, errorMessage, useApi } from "./api";
import { useHashRoute } from "./lib";
import Home from "./components/Home";
import Registration, {
  Confirmation,
  PatientAppointments,
} from "./components/Registration";
import DoctorWorkspace, { DoctorLogin } from "./components/DoctorWorkspace";
import { Brand, EmptyState, LoadStatus, Modal } from "./components/UI";

export default function App() {
  const { route, navigate } = useHashRoute();
  const [mobileMenu, setMobileMenu] = useState(false);
  const [modal, setModal] = useState<"support" | "privacy" | null>(null);
  const [toast, setToast] = useState("");
  const [session, setSession] = useState<DoctorProfile | null | undefined>();
  const [receipt, setReceipt] = useState<Booking | null>(null);
  const pendingSection = useRef<string | null>(null);
  const [path, search = ""] = route.split("?");
  const auth = useApi<DoctorProfile>("/auth/me");
  const signedInDoctor = session === undefined ? auth.data : session;
  const confirmationId = path.match(/^\/confirmation\/(APT-[A-F0-9]+)$/)?.[1];
  const directory = useApi<Doctor[]>(
    path === "/register"
      ? "/doctors"
      : signedInDoctor?.role === "admin" &&
          (path === "/workspace" || path === "/doctor")
        ? "/doctors/report-scope"
        : null,
  );
  const confirmation = useApi<Booking>(
    confirmationId ? `/appointments/public/${confirmationId}` : null,
  );
  const justBooked =
    receipt?.appointment.id === confirmationId ? receipt : null;
  const booking = confirmation.data ?? justBooked;
  const hasPending = confirmation.data?.notifications.some(
    (n) => n.status === "pending" || n.status === "processing",
  );
  useEffect(() => {
    if (!confirmationId || !hasPending) return;
    const timer = window.setInterval(confirmation.refresh, 2500);
    return () => window.clearInterval(timer);
  }, [confirmationId, hasPending]);
  useEffect(() => {
    if (!signedInDoctor || (path !== "/workspace" && path !== "/doctor"))
      return;
    const controller = new AbortController();
    const check = () => {
      api<DoctorProfile>("/auth/me", { signal: controller.signal }).catch(
        (error) => {
          if (!controller.signal.aborted && error?.status === 401) {
            setSession(null);
            setToast("Your sign-in has expired. Sign in again to continue.");
          }
        },
      );
    };
    const timer = window.setInterval(check, 60000);
    window.addEventListener("focus", check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [signedInDoctor, path]);
  useEffect(() => {
    setMobileMenu(false);
    if (path === "/" && pendingSection.current) {
      const id = pendingSection.current;
      pendingSection.current = null;
      const timer = setTimeout(
        () =>
          document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }),
        90,
      );
      return () => clearTimeout(timer);
    }
  }, [path]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const title =
      path === "/"
        ? "Expert care. The Sahyadri way."
        : path === "/register"
          ? "Patient registration"
          : path.startsWith("/confirmation")
            ? "Your appointment"
            : "Doctor workspace";
    document.title = `${title} | Sahyadri Hospital`;
  }, [path]);

  const go = (destination: string) => {
    if (!destination.startsWith("/confirmation/")) setReceipt(null);
    setMobileMenu(false);
    navigate(destination);
  };
  const section = (id: string) => {
    setMobileMenu(false);
    if (path === "/")
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
    else {
      setReceipt(null);
      pendingSection.current = id;
      navigate("/");
    }
  };
  const login = (doctor: DoctorProfile) => {
    setSession(doctor);
    go("/workspace");
  };
  const logout = async () => {
    try {
      await api("/auth/logout", { method: "POST" });
      setSession(null);
      go("/doctor");
      setToast("You have been signed out.");
    } catch (error) {
      setToast(errorMessage(error));
    }
  };
  const bookAppointment = (booking: Booking) => {
    setReceipt(booking);
    go(`/confirmation/${booking.appointment.id}`);
  };
  const doctorPath = signedInDoctor ? "/workspace" : "/doctor";

  return (
    <MotionConfig reducedMotion="user">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
      >
        Skip to content
      </a>
      <header className="site-header">
        <div className="container header-inner">
          <Brand onClick={() => go("/")} />
          <nav className="desktop-nav" aria-label="Main navigation">
            <button onClick={() => section("specialists")}>
              Doctors & fees
            </button>
            <button onClick={() => section("how-it-works")}>
              How it works
            </button>
            <button onClick={() => go("/my-appointments")}>My bookings</button>
            <span className="nav-divider" />
            <button
              className="button button-outline nav-doctor"
              onClick={() => go(doctorPath)}
            >
              <Stethoscope size={16} />
              {signedInDoctor ? "Doctor workspace" : "Doctor login"}
            </button>
            <button
              className="button button-primary"
              onClick={() => go("/register")}
            >
              <ClipboardPlus size={16} />
              Patient registration
            </button>
          </nav>
          <button
            className="mobile-menu-button icon-button"
            onClick={() => setMobileMenu(!mobileMenu)}
            aria-label={mobileMenu ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileMenu}
            aria-controls="mobile-navigation"
          >
            {mobileMenu ? <X size={24} /> : <Menu size={24} />}
          </button>
        </div>
        <AnimatePresence>
          {mobileMenu && (
            <motion.nav
              id="mobile-navigation"
              className="mobile-nav"
              aria-label="Mobile navigation"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
            >
              <button onClick={() => section("specialists")}>
                Doctors & fees
                <ArrowRight size={17} />
              </button>
              <button onClick={() => section("how-it-works")}>
                How it works
                <ArrowRight size={17} />
              </button>
              <button onClick={() => go("/my-appointments")}>
                My bookings
                <ArrowRight size={17} />
              </button>
              <button onClick={() => go(doctorPath)}>
                <span>
                  <Stethoscope size={17} />
                  {signedInDoctor ? "Doctor workspace" : "Doctor login"}
                </span>
                <ArrowRight size={17} />
              </button>
              <button
                className="button button-primary"
                onClick={() => go("/register")}
              >
                <ClipboardPlus size={17} />
                Patient registration
              </button>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>
      <div id="main-content" tabIndex={-1} style={{ outline: "none" }}>
        {path === "/" ? (
          <main>
            <Home navigate={go} openSupport={() => setModal("support")} />
          </main>
        ) : path === "/register" ? (
          directory.data ? (
            <Registration
              key={route}
              doctors={directory.data}
              search={search}
              navigate={go}
              onBook={bookAppointment}
            />
          ) : (
            <main className="not-found-page">
              <LoadStatus
                loading={directory.loading}
                error={directory.error?.message}
                retry={directory.refresh}
                label="Loading specialists"
              />
            </main>
          )
        ) : path === "/my-appointments" ? (
          <PatientAppointments navigate={go} />
        ) : path === "/doctor" || path === "/workspace" ? (
          signedInDoctor ? (
            <DoctorWorkspace
              key={signedInDoctor.id}
              doctor={signedInDoctor}
              doctors={directory.data ?? []}
              onProfile={setSession}
              onLogout={logout}
              navigate={go}
              notify={setToast}
            />
          ) : auth.loading && session === undefined ? (
            <main className="not-found-page">
              <LoadStatus loading label="Checking your session" />
            </main>
          ) : (
            <DoctorLogin navigate={go} onLogin={login} />
          )
        ) : confirmationId ? (
          booking ? (
            <Confirmation
              key={confirmationId}
              booking={booking}
              accessKey={justBooked?.accessKey ?? undefined}
              navigate={go}
              onUpdate={confirmation.replace}
              onRefresh={confirmation.refresh}
              notify={setToast}
            />
          ) : (
            <main className="not-found-page">
              {confirmation.error?.status === 401 ? (
                <EmptyState
                  title="Open your booking privately"
                  message="Sign in with your patient ID and booking access code to see your appointment."
                  action={
                    <button
                      className="button button-primary"
                      onClick={() => go("/my-appointments")}
                    >
                      Open my bookings
                    </button>
                  }
                />
              ) : (
                <LoadStatus
                  loading={confirmation.loading}
                  error={confirmation.error?.message}
                  retry={confirmation.refresh}
                  label="Loading appointment"
                />
              )}
            </main>
          )
        ) : (
          <main className="not-found-page">
            <EmptyState
              title="Let's get you back to care."
              message="This page could not be found. Return home to browse specialists and patient services."
              action={
                <button
                  className="button button-primary"
                  onClick={() => go("/")}
                >
                  <ArrowLeft size={17} />
                  Back to home
                </button>
              }
            />
          </main>
        )}
      </div>
      <footer className="site-footer">
        <div className="container">
          <div className="footer-top">
            <div>
              <Brand onClick={() => go("/")} />
              <p>Connected care. Closer to you.</p>
            </div>
            <nav className="footer-nav" aria-label="Footer navigation">
              <button onClick={() => section("specialists")}>
                Our specialists
              </button>
              <button onClick={() => section("how-it-works")}>
                Your care journey
              </button>
              <button onClick={() => setModal("support")}>
                Patient support
              </button>
              <button onClick={() => go(doctorPath)}>
                For doctors
                <ArrowRight size={14} />
              </button>
            </nav>
          </div>
          <div className="footer-bottom">
            <span>
              <MapPin size={13} />
              Pune, Maharashtra
              <span className="footer-bottom-divider" />
              &copy; {new Date().getFullYear()} Sahyadri
            </span>
            <span className="footer-disclaimer">
              Your health information is kept confidential.
            </span>
            <button onClick={() => setModal("privacy")}>
              Privacy information
            </button>
          </div>
        </div>
      </footer>
      <AnimatePresence>
        {toast && (
          <motion.div
            className="toast"
            role="status"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
          >
            <CheckCircle2 size={19} />
            <span>{toast}</span>
            <button
              onClick={() => setToast("")}
              aria-label="Dismiss notification"
            >
              <X size={16} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      {modal === "support" && (
        <Modal
          title="A little help with your next step."
          onClose={() => setModal(null)}
        >
          <p className="modal-intro">
            Book a new appointment or manage one you have already made.
          </p>
          <ol className="support-steps">
            <li>
              <span>01</span>
              <div>
                <h3>Find your specialist</h3>
                <p>
                  Browse doctors by name or department and see consultation fees
                  before you book.
                </p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <h3>Tell us a little about you</h3>
                <p>
                  Enter your details with a mobile number and email address
                  where we can reach you.
                </p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <h3>Choose a time and save your slip</h3>
                <p>
                  Confirm your appointment and download your patient ID slip.
                  Use My bookings to reschedule or cancel.
                </p>
              </div>
            </li>
          </ol>
          <div className="inline-notice">
            <Info size={18} />
            In a medical emergency, call 108 or go to the nearest emergency
            department instead of booking online.
          </div>
          <button
            className="button button-primary full-button"
            onClick={() => {
              setModal(null);
              go("/register");
            }}
          >
            Start patient registration
            <ArrowRight size={17} />
          </button>
        </Modal>
      )}
      {modal === "privacy" && (
        <Modal
          title="Your information, thoughtfully handled."
          onClose={() => setModal(null)}
        >
          <div className="privacy-content">
            <h3>What we collect</h3>
            <p>
              We collect the details needed to register you and arrange your
              visit: name, date of birth or age, gender, address, mobile number,
              and email address.
            </p>
            <h3>Where records are kept</h3>
            <p>
              Bookings and clinical records are stored on the server. Authorized
              clinicians access records in their scope. This browser uses
              private session cookies, not a local medical database.
            </p>
            <h3>Private access and notifications</h3>
            <p>
              Keep your patient ID and booking access code private. Appointment
              updates are sent to your registered contact details. Clinical
              notes are never included in these messages.
            </p>
          </div>
        </Modal>
      )}
    </MotionConfig>
  );
}
