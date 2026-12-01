// The shell's screens, one per path, split from AppShell.tsx for the 300-line limit. A parameterised path is matched with one expression;
// the second such route is the moment a routing library is a question for the founder (AppShell's own note), not settled here.
import { AppointmentBookPage } from "../appointments/AppointmentBookPage.tsx";
import { TimesheetPage } from "../attendance/TimesheetPage.tsx";
import { AuditLogPage } from "../audit/AuditLogPage.tsx";
import { useSession } from "../auth/session.tsx";
import { DeskPage } from "../billing/DeskPage.tsx";
import { PaymentsPage } from "../billing/PaymentsPage.tsx";
import { AccountingPage } from "../billing/AccountingPage.tsx";
import { DayViewPage } from "../day-view/DayViewPage.tsx";
import { DoctorsPage } from "../doctors/DoctorsPage.tsx";
import { InventoryPage } from "../inventory/InventoryPage.tsx";
import { DashboardPage } from "../home/DashboardPage.tsx";
import { HomePage } from "../home/HomePage.tsx";
import { OperatorInboxPage } from "../operator-messages/OperatorInboxPage.tsx";
import { PatientDetailPage } from "../patients/PatientDetailPage.tsx";
import { PatientsPage } from "../patients/PatientsPage.tsx";
import { QueuePage } from "../queue/QueuePage.tsx";
import { SchedulesPage } from "../schedules/SchedulesPage.tsx";
import { SectionTemplatesPage } from "../section-templates/SectionTemplatesPage.tsx";
import { ServicesPage } from "../services/ServicesPage.tsx";
import { ClinicSettingsPage } from "../settings/ClinicSettingsPage.tsx";
import { MyDetailsPage } from "../settings/MyDetailsPage.tsx";
import { StaffPage } from "../staff/StaffPage.tsx";
import { ConsultationsPage } from "../visits/ConsultationsPage.tsx";
import { MyPatientRecord } from "../visits/MyPatientRecord.tsx";
import { VisitDraftScreen } from "../visits/VisitDraftScreen.tsx";
import { HelpPage } from "./HelpPage.tsx";
import { canOpen } from "./navigation.ts";

const idIn = (pattern: RegExp, path: string): string | null => pattern.exec(path)?.[1] ?? null;

export function ShellRoutes({ path, navigate, onMessagesRead }: { path: string; navigate: (path: string) => void; onMessagesRead: () => void }) {
  const { me, authFetch, reload } = useSession();
  const patientId = idIn(/^\/patients\/([0-9a-fA-F-]{36})$/, path);
  const visitAppointmentId = idIn(/^\/visits\/([0-9a-fA-F-]{36})$/, path);
  const deskChargeId = idIn(/^\/charges\/([0-9a-fA-F-]{36})$/, path);
  const openDoctorId = idIn(/^\/doctors\/([0-9a-fA-F-]{36})$/, path);
  const myPatientId = idIn(/^\/visits\/patients\/([0-9a-fA-F-]{36})$/, path);

  return path === "/appointments" ? (
    <AppointmentBookPage />
  ) : path === "/day" ? (
    <DayViewPage />
  ) : path === "/queue" ? (
    <QueuePage onOpenMonth={() => navigate("/appointments")} />
  ) : path === "/schedules" ? (
    <SchedulesPage />
  ) : path === "/services" ? (
    <ServicesPage />
  ) : path === "/doctors" ? (
    <DoctorsPage />
  ) : openDoctorId !== null ? (
    <DoctorsPage openDoctorId={openDoctorId} />
  ) : path === "/help" ? (
    <HelpPage />
  ) : path === "/me" ? (
    <MyDetailsPage authFetch={authFetch} membershipId={me.membershipId} onOpenSectionTemplates={() => navigate("/me/section-templates")} />
  ) : path === "/me/section-templates" ? (
    <SectionTemplatesPage authFetch={authFetch} />
  ) : path === "/messages" ? (
    <OperatorInboxPage authFetch={authFetch} onChanged={onMessagesRead} />
  ) : path === "/audit-log" ? (
    <AuditLogPage authFetch={authFetch} />
  ) : path === "/dashboard" ? (
    <DashboardPage onNavigate={navigate} />
  ) : path === "/expenses" ? (
    <AccountingPage authFetch={authFetch} currency={me.currency} permissions={me.permissions} initialTab="expenses" />
  ) : path === "/inventory" ? (
    <InventoryPage authFetch={authFetch} currency={me.currency} canRead={(me.permissions["inventory.read"] ?? "none") !== "none"}
      canManage={me.permissions["inventory.manage"] === "full"} canPurchase={me.permissions["inventory.purchase"] === "full"} />
  ) : path === "/timesheet" ? (
    <TimesheetPage authFetch={authFetch} currency={me.currency} canPay={me.permissions["salaries.pay"] === "full"} isOwner={me.role === "OWNER"} readOnly={me.branchReadOnly === true} />
  ) : path === "/reports" ? (
    <AccountingPage authFetch={authFetch} currency={me.currency} permissions={me.permissions} />
  ) : path === "/settings" ? (
    <ClinicSettingsPage authFetch={authFetch} onBecameMultiBranch={() => void reload()} />
  ) : path === "/patients" ? (
    <PatientsPage onOpen={(id) => navigate(`/patients/${id}`)} />
  ) : path === "/users" ? (
    <StaffPage />
  ) : path === "/payments" ? (
    <PaymentsPage authFetch={authFetch} currency={me.currency} onOpenCharge={(chargeId) => navigate(`/charges/${chargeId}`)} />
  ) : deskChargeId !== null ? (
    <DeskPage authFetch={authFetch} chargeId={deskChargeId} currency={me.currency} readOnly={me.branchReadOnly === true} />
  ) : myPatientId !== null ? (
    <MyPatientRecord authFetch={authFetch} patientId={myPatientId} onBack={() => navigate("/visits/patients")} />
  ) : path === "/visits" || path === "/visits/patients" ? (
    <ConsultationsPage
      authFetch={authFetch}
      onGoToQueue={() => navigate("/queue")}
      tab={path === "/visits/patients" ? "MINE" : "OPEN"}
      onSelectTab={(next) => navigate(next === "MINE" ? "/visits/patients" : "/visits")}
      onOpenPatient={(id) => navigate(`/visits/patients/${id}`)}
      canImport={me.permissions["patients.write"] !== "none"}
    />
  ) : visitAppointmentId !== null ? (
    <VisitDraftScreen authFetch={authFetch} appointmentId={visitAppointmentId} currency={me.currency} onOpenVisits={() => navigate("/visits")}
      onOpenPatient={canOpen(`/patients/${visitAppointmentId}`, me.permissions) ? (id) => navigate(`/patients/${id}`) : undefined} />
  ) : patientId !== null ? (
    <PatientDetailPage patientId={patientId} onBack={() => navigate("/patients")} />
  ) : (
    <HomePage onNavigate={navigate} />
  );
}
