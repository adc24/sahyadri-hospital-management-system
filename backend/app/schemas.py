
from datetime import date, datetime, timedelta
from typing import Annotated, Generic, Literal, TypeVar
from zoneinfo import ZoneInfo

import re

from pydantic import (
    BeforeValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)
from pydantic.alias_generators import to_camel


IST = ZoneInfo("Asia/Kolkata")


def _normalize_mobile(value):
    # Accept "+91 98765 43210" / "098765 43210" style input.
    if isinstance(value, str):
        digits = re.sub(r"\D", "", value)
        if len(digits) > 10 and digits.startswith(("91", "0")):
            digits = digits[2:] if digits.startswith("91") else digits[1:]
        return digits
    return value


Mobile = Annotated[
    str,
    BeforeValidator(_normalize_mobile),
    StringConstraints(pattern=r"^[6-9][0-9]{9}$"),
]
Slot = Annotated[str, StringConstraints(pattern=r"^(?:[01][0-9]|2[0-3]):(?:00|30)$")]
Name = Annotated[str, StringConstraints(min_length=2, max_length=100)]
Fee = Annotated[int, Field(ge=0, le=100000, strict=True)]
Password = Annotated[
    str, StringConstraints(min_length=12, max_length=128, strip_whitespace=False)
]
Status = Literal["Scheduled", "Completed", "Cancelled"]


def today():
    return datetime.now(IST).date()


def age_on(dob: date, on: date):
    return on.year - dob.year - ((on.month, on.day) < (dob.month, dob.day))


class Schema(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
        str_strip_whitespace=True,
    )


class DoctorOut(Schema):
    id: str
    name: str
    initials: str
    specialty: str
    qualifications: str
    experience: int
    registration: str
    color: str
    fee: int
    slots: list[str]


class DoctorProfile(DoctorOut):
    mobile: str
    email: str | None
    role: Literal["doctor", "admin"]


class Login(Schema):
    mobile: Mobile
    password: str = Field(min_length=1, max_length=128)

    model_config = ConfigDict(str_strip_whitespace=False)


class DoctorAccount(Schema):
    name: Name
    mobile: Mobile
    email: EmailStr | None = None
    password: Password
    specialty: str = Field(min_length=2, max_length=120)
    qualifications: str = Field(min_length=2, max_length=200)
    experience: int = Field(default=0, ge=0, le=80)
    registration: str = Field(min_length=2, max_length=64)
    fee: Fee = 0
    role: Literal["doctor", "admin"] = "doctor"
    slots: list[Slot] = Field(default_factory=list, max_length=48)


class ProfileUpdate(Schema):
    name: Name
    email: EmailStr | None = None
    qualifications: str = Field(min_length=2, max_length=200)
    experience: int = Field(ge=0, le=80)


class PasswordUpdate(Schema):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: Password

    model_config = ConfigDict(str_strip_whitespace=False)


class AvailabilityUpdate(Schema):
    fee: Fee
    slots: list[Slot] = Field(max_length=48)

    @field_validator("slots")
    @classmethod
    def unique_slots(cls, values):
        if len(set(values)) != len(values):
            raise ValueError("Duplicate appointment times are not allowed.")
        return sorted(values)


class MoveSlot(Schema):
    date: date
    time: Slot

    @field_validator("date")
    @classmethod
    def date_range(cls, value):
        if not today() <= value <= today() + timedelta(days=90):
            raise ValueError("Choose a date in the next 90 days.")
        return value


class NewAppointment(MoveSlot):
    doctor_id: str = Field(min_length=1, max_length=36)
    reason: str = Field(default="", max_length=1000)
    quoted_fee: Fee | None = None


class Registration(Schema):
    name: Name
    mobile: Mobile
    email: EmailStr
    dob: date | None = None
    age: int | None = Field(default=None, ge=0, le=120, strict=True)
    gender: Literal["Female", "Male", "Non-binary", "Prefer not to say"]
    blood_group: Literal[
        "", "A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-", "Not sure"
    ] = ""
    address: str = Field(min_length=5, max_length=500)
    consent: Literal[True]
    appointment: NewAppointment

    @model_validator(mode="after")
    def check_birth(self):
        if (self.dob is None) == (self.age is None):
            raise ValueError("Provide either an exact date of birth or an age.")
        if self.dob and (
            self.dob > today() or not 0 <= age_on(self.dob, today()) <= 120
        ):
            raise ValueError(
                "Enter a valid date of birth for an age between 0 and 120."
            )
        return self


class PatientAccess(Schema):
    patient_id: str = Field(min_length=6, max_length=40)
    email: EmailStr


class PatientOTPVerify(Schema):
    patient_id: str = Field(min_length=6, max_length=40)
    code: str = Field(pattern=r"^\d{6}$")


class PatientSummary(Schema):
    id: str
    name: str


class PatientOut(PatientSummary):
    dob: date | None
    age: int
    age_at_registration: int
    gender: str
    blood_group: str
    address: str
    mobile: str
    email: str
    created_at: datetime


class AppointmentSummary(Schema):
    id: str
    patient_id: str
    doctor_id: str
    name: str
    age: int
    gender: str
    date: date
    time: str
    status: str
    fee: int
    created_at: datetime


class MedicineInput(Schema):
    name: str = Field(min_length=1, max_length=150)
    dosage: str = Field(min_length=1, max_length=100)
    frequency: str = Field(min_length=1, max_length=100)
    duration: str = Field(min_length=1, max_length=100)
    instructions: str = Field(default="", max_length=500)


class MedicineOut(MedicineInput):
    id: str


class ClinicalFields(Schema):
    symptoms: str = Field(default="", max_length=3000)
    examination: str = Field(default="", max_length=3000)
    diagnosis: str = Field(default="", max_length=2000)
    treatment: str = Field(default="", max_length=500)
    notes: str = Field(default="", max_length=5000)
    advice: str = Field(default="", max_length=2000)
    follow_up: date | None = None


class ClinicalWrite(ClinicalFields):
    version: int = Field(ge=0)
    medicines: list[MedicineInput] = Field(default_factory=list, max_length=25)
    complete: bool = False

    @model_validator(mode="after")
    def content(self):
        if not any(
            (
                self.symptoms,
                self.examination,
                self.diagnosis,
                self.treatment,
                self.notes,
                self.advice,
                self.follow_up,
                self.medicines,
            )
        ):
            raise ValueError("Add consultation details or at least one medicine.")
        if self.complete and not self.diagnosis:
            raise ValueError("A diagnosis is required to complete the consultation.")
        return self


class ClinicalOut(ClinicalFields):
    version: int
    author_id: str
    prescription_id: str | None
    medicines: list[MedicineOut]
    consultation_date: date
    updated_at: datetime


class AppointmentChangeOut(Schema):
    event: str
    snapshot: dict
    created_at: datetime


class AppointmentOut(AppointmentSummary):
    email: str
    mobile: str
    reason: str
    doctor_name: str
    specialty: str
    registration: str
    clinical: ClinicalOut | None
    history: list[ClinicalOut] = Field(default_factory=list)
    changes: list[AppointmentChangeOut] = Field(default_factory=list)


class NotificationOut(Schema):
    id: int
    channel: str
    event: str
    status: str
    updated_at: datetime


class NotificationSettings(Schema):
    email: str
    sms: str
    email_delivery_reports: bool
    sms_delivery_reports: bool


class BookingOut(Schema):
    appointment: AppointmentSummary
    doctor: DoctorOut
    notifications: list[NotificationOut] = Field(default_factory=list)
    access_key: str | None = None


class PageRequest(Schema):
    page: int = Field(default=1, ge=1, le=10000)
    limit: int = Field(default=25, ge=1, le=100)


class PatientSearch(PageRequest):
    search: str = Field(default="", max_length=100)


class VisitSearch(PatientSearch):
    status: Status | None = None
    visit_date: date | None = None
    doctor_id: str | None = Field(default=None, max_length=36)
    record_type: Literal["notes", "prescriptions"] | None = None


class ReportFilter(PatientSearch):
    doctor_id: str | None = Field(default=None, max_length=36)
    treatment: str = Field(default="", max_length=150)
    medicine: str = Field(default="", max_length=150)
    from_date: date | None = None
    to_date: date | None = None
    group_by: Literal["patient", "treatment", "medicine"] = "patient"

    @model_validator(mode="after")
    def valid_range(self):
        if self.from_date and self.to_date and self.from_date > self.to_date:
            raise ValueError("Start date must not be later than the end date.")
        return self


T = TypeVar("T")


class Page(Schema, Generic[T]):
    items: list[T]
    total: int
    page: int
    limit: int


class PatientHistory(Schema):
    patient: PatientOut
    appointments: list[AppointmentOut]
    total: int
    page: int
    limit: int


class ReportRow(AppointmentOut):
    last_consultation_date: date | None
    groups: list[str]


class ReportPage(Page[ReportRow]):
    completed: int
    completed_fees: int


class Overview(Schema):
    today: int
    scheduled: int
    completed: int
    patients: int
