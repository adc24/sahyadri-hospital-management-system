import csv
from io import BytesIO, StringIO
from xml.sax.saxutils import escape

from fastapi import Response
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    LongTable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    TableStyle,
)


NAVY = colors.HexColor("#173748")
TEAL = colors.HexColor("#147e70")
PALE = colors.HexColor("#f0f5f3")
GRAY = colors.HexColor("#526670")
BODY = ParagraphStyle(
    "Body",
    fontName="Helvetica",
    fontSize=9,
    leading=13,
    textColor=NAVY,
    alignment=TA_LEFT,
    splitLongWords=True,
)
SECTION = ParagraphStyle(
    "Section",
    parent=BODY,
    fontName="Helvetica-Bold",
    fontSize=12,
    leading=16,
    textColor=TEAL,
    spaceBefore=13,
    spaceAfter=6,
    keepWithNext=True,
)


def markup(value):
    return escape(
        str(value) if value is not None and value != "" else "Not recorded"
    ).replace("\n", "<br/>")


class Document:
    def __init__(self, settings, title):
        self.settings = settings
        self.title = title
        self.story = []

    def section(self, heading):
        self.story.append(Paragraph(markup(heading), SECTION))

    def line(self, label, value):
        self.story.extend(
            [
                Paragraph(f"<b>{markup(label)}:</b> {markup(value)}", BODY),
                Spacer(1, 2 * mm),
            ]
        )

    def table(self, header, rows, widths):
        cells = [[Paragraph(f"<b>{markup(c)}</b>", BODY) for c in header]]
        cells += [[Paragraph(markup(c), BODY) for c in row] for row in rows]
        table = LongTable(
            cells, colWidths=[w * mm for w in widths], repeatRows=1, splitInRow=1
        )
        table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), PALE),
                    ("LINEBELOW", (0, 0), (-1, 0), 0.6, TEAL),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), (colors.white, PALE)),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ]
            )
        )
        self.story.append(table)

    def draw_frame(self, canvas, document):
        width, height = A4
        canvas.setFillColor(NAVY)
        canvas.rect(0, height - 36 * mm, width, 36 * mm, fill=1, stroke=0)
        canvas.setFillColor(TEAL)
        canvas.rect(0, height - 36 * mm, width, 2 * mm, fill=1, stroke=0)
        canvas.setFillColor(colors.white)
        canvas.setFont("Helvetica-Bold", 17)
        canvas.drawString(16 * mm, height - 14 * mm, self.settings.hospital_name[:68])
        canvas.setFont("Helvetica", 9)
        canvas.drawString(
            16 * mm, height - 20 * mm, self.settings.hospital_location[:85]
        )
        canvas.setFont("Helvetica-Bold", 11)
        canvas.drawString(16 * mm, height - 29 * mm, self.title)
        canvas.setFillColor(GRAY)
        canvas.setFont("Helvetica", 8)
        canvas.drawString(16 * mm, 12 * mm, "Confidential medical document")
        canvas.drawRightString(width - 16 * mm, 12 * mm, f"Page {document.page}")

    def response(self, name, inline=False):
        buffer = BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=A4,
            title=self.title,
            leftMargin=16 * mm,
            rightMargin=16 * mm,
            topMargin=42 * mm,
            bottomMargin=20 * mm,
        )
        doc.build(self.story, onFirstPage=self.draw_frame, onLaterPages=self.draw_frame)
        return Response(
            buffer.getvalue(),
            media_type="application/pdf",
            headers={
                "Content-Disposition": f'{"inline" if inline else "attachment"}; filename="{name}.pdf"',
            },
        )


def appointment_pdf(settings, visit, inline=False):
    report = Document(settings, "Patient registration & appointment")
    report.section("Appointment confirmation")
    for label, value in [
        ("Patient", visit.patient.name),
        ("Patient ID", visit.patient_id),
        ("Appointment ID", visit.id),
        ("Specialist", visit.doctor.name),
        ("Specialization", visit.doctor.specialty),
        ("Date", visit.date),
        ("Time (IST)", visit.time),
        ("Status", visit.status),
        ("Consultation fee", f"INR {visit.fee}"),
    ]:
        report.line(label, value)
    report.line(
        "Before your visit",
        "Bring your appointment slip, photo ID, and relevant previous records.",
    )
    return report.response(f"appointment-{visit.patient_id}", inline)


def clinical_lines(report, note, with_medicines=True):
    for label, value in [
        ("Symptoms", note.symptoms),
        ("Examination", note.examination),
        ("Diagnosis", note.diagnosis),
        ("Treatment recommendations", note.treatment),
        ("Consultation notes", note.notes),
        ("Additional advice", note.advice),
        ("Follow-up", note.follow_up),
    ]:
        report.line(label, value)
    if with_medicines and note.medicines:
        report.table(
            ["Medicine", "Dosage", "Frequency", "Duration", "Instructions"],
            [
                (m.name, m.dosage, m.frequency, m.duration, m.instructions)
                for m in note.medicines
            ],
            [34, 28, 30, 27, 53],
        )


def prescription_pdf(settings, visit, note, inline=False):
    report = Document(
        settings,
        "Prescription & consultation summary"
        if note.prescription_id
        else "Consultation summary",
    )
    report.section(
        f"Prescription {note.prescription_id} | version {note.version}"
        if note.prescription_id
        else f"Consultation | version {note.version}"
    )
    report.line(
        "Patient", f"{visit.patient.name} | {visit.patient_id} | {visit.patient.gender}"
    )
    report.line(
        "Doctor",
        f"{visit.doctor.name} | {visit.doctor.specialty} | {visit.doctor.registration}",
    )
    report.line("Consultation", f"{note.consultation_date} | {visit.id}")
    clinical_lines(report, note)
    name = (
        f"prescription-{note.prescription_id}"
        if note.prescription_id
        else f"consultation-{visit.id}"
    )
    return report.response(f"{name}-v{note.version}", inline)


def patient_pdf(settings, patient, visits, inline=False):
    report = Document(settings, "Individual patient medical history")
    report.section(f"{patient.name} | {patient.id}")
    for label, value in [
        ("Registered", patient.created_at.date()),
        ("Age", patient.age),
        ("Exact date of birth", patient.dob),
        ("Gender", patient.gender),
        ("Blood group", patient.blood_group),
        ("Mobile", patient.mobile),
        ("Email", patient.email),
        ("Address", patient.address),
    ]:
        report.line(label, value)
    report.section("Appointment and consultation history")
    for a in visits:
        report.section(f"{a.date} at {a.time} IST | {a.status} | {a.id}")
        report.line(
            "Assigned doctor", f"{a.doctor_name} | {a.specialty} | {a.registration}"
        )
        report.line("Reason", a.reason)
        for ch in a.changes:
            report.line(
                ch.event.title(),
                f"{ch.snapshot.get('date', '')} {ch.snapshot.get('time', '')} | {ch.created_at:%Y-%m-%d %H:%M} UTC",
            )
        if a.clinical:
            report.line("Consultation date", a.clinical.consultation_date)
            report.line("Current consultation version", a.clinical.version)
            report.line("Prescription ID", a.clinical.prescription_id)
            clinical_lines(report, a.clinical)
        for revision in a.history:
            report.section(
                f"Previous clinical and prescription version {revision.version}"
            )
            clinical_lines(report, revision)
    return report.response(f"medical-history-{patient.id}", inline)


def grouped_rows(rows, group_by):
    groups = {}
    for row in rows:
        labels = (
            [f"{row.name} ({row.patient_id})"] if group_by == "patient" else row.groups
        )
        for label in labels:
            groups.setdefault(label, []).append(row)
    return sorted(groups.items(), key=lambda item: item[0].casefold())


def report_csv(rows, group_by):
    buffer = StringIO()
    writer = csv.writer(buffer, quoting=csv.QUOTE_ALL)
    writer.writerow(
        [
            "Group",
            "Patient ID",
            "Patient",
            "Mobile",
            "Email",
            "Doctor",
            "Specialty",
            "Appointment ID",
            "Date",
            "Time (IST)",
            "Status",
            "Fee (INR)",
            "Consultation date",
            "Diagnosis",
            "Treatment",
            "Medicines",
            "Last consultation date",
        ]
    )

    def safe(value):
        text = str(value) if value is not None else ""
        if text.startswith(("\t", "\r", "\n")) or text.lstrip().startswith(
            ("=", "+", "-", "@", "\uff1d", "\uff0b", "\uff0d", "\uff20")
        ):
            return "'" + text
        return text

    for label, items in grouped_rows(rows, group_by):
        for a in items:
            note = a.clinical
            writer.writerow(
                [
                    safe(v)
                    for v in (
                        label,
                        a.patient_id,
                        a.name,
                        a.mobile,
                        a.email,
                        a.doctor_name,
                        a.specialty,
                        a.id,
                        a.date,
                        a.time,
                        a.status,
                        a.fee,
                        note.consultation_date if note else "",
                        note.diagnosis if note else "",
                        note.treatment if note else "",
                        "; ".join(m.name for m in note.medicines) if note else "",
                        a.last_consultation_date,
                    )
                ]
            )
    return Response(
        buffer.getvalue().encode("utf-8-sig"),
        media_type="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="sahyadri-{group_by}-report.csv"',
        },
    )


def report_pdf(settings, rows, group_by, inline=False):
    report = Document(settings, f"Authorized patient report | {group_by.title()} view")
    report.line("Matching appointments", len(rows))
    for label, items in grouped_rows(rows, group_by):
        report.section(label)
        for a in items:
            report.line(
                "Patient", f"{a.name} | {a.patient_id} | {a.mobile} | {a.email}"
            )
            report.line(
                "Appointment",
                f"{a.id} | {a.date} {a.time} IST | {a.status} | INR {a.fee}",
            )
            report.line("Assigned doctor", f"{a.doctor_name} | {a.specialty}")
            report.line("Last consultation date", a.last_consultation_date)
            if a.clinical:
                report.line("Consultation date", a.clinical.consultation_date)
                report.line("Diagnosis", a.clinical.diagnosis)
                report.line("Treatment", a.clinical.treatment)
                report.line(
                    "Medicines", "; ".join(m.name for m in a.clinical.medicines)
                )
    return report.response(f"sahyadri-{group_by}-report", inline)
