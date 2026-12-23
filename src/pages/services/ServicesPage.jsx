import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  History,
  Laptop,
  Layers,
  LoaderCircle,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  User,
  UserRoundCheck,
  Wrench,
  X,
  Zap,
} from "lucide-react"

import { getCustomers } from "../../features/customers/customers.api"
import { getSales } from "../../features/sales/sales.api"
import { generateUUID } from "../../utils/uuid"
import { saveFormDraft, getFormDraft, clearFormDraft } from "../../lib/sessionStorage"
import {
  cancelServicePayment,
  createServiceJob,
  createServicePayment,
  getServiceCatalog,
  getServicePartsCatalog,
  getServiceJobById,
  getServiceJobs,
  getServiceTechnicians,
  releaseServiceJob,
  updateServiceJobAssignment,
  updateServiceJobStatus,
} from "../../features/service-jobs/serviceJobs.api"
import JobOrderReceiptPrint from "./JobOrderReceiptPrint"
import DiagnosticIntakePrint from "./DiagnosticIntakePrint"
import MaintenanceIntakePrint from "./MaintenanceIntakePrint"
import { exportReportExcel, printReport } from "../../utils/businessDocumentExport"
import ExportExcelButton from "../../components/common/ExportExcelButton"
import ServicesReportView from "./ServicesReportView"
import {
  ACCESSORIES_OPTIONS,
  BACKJOB_RECORD_HEADER,
  INTAKE_RECORD_HEADER,
  PARTS_WARRANTY_OPTIONS,
  PHYSICAL_CONDITIONS,
  PREVIOUS_REPAIR_ACTIONS,
  REQUESTED_MAINTENANCE_SERVICES,
  SPECIAL_ATTENTION_ITEMS,
  WARRANTY_DURATION_OPTIONS,
  formatWarrantyDuration,
  UNIT_TYPES,
  cleanUserNotes,
  extractBackjobRecord,
  extractIntakeRecord,
  extractJobWarranty,
  normalizeWarrantyDays,
  extractServiceParts,
  extractServiceTasks,
  getEffectiveJobPaymentState,
  getTechnicianPartsRatePercent,
  serializeStructuredNotes,
} from "./serviceJobForms"

const CREATE_ROLES = new Set(["SUPER_OWNER", "BRANCH_OWNER", "ADMIN", "TECHNICIAN", "CASHIER"])
const LIFECYCLE_ROLES = new Set(["SUPER_OWNER", "BRANCH_OWNER", "ADMIN", "CASHIER", "TECHNICIAN"])
const ASSIGNMENT_MANAGER_ROLES = new Set(["SUPER_OWNER", "BRANCH_OWNER", "ADMIN", "CASHIER", "TECHNICIAN"])
const PAYMENT_ROLES = new Set(["SUPER_OWNER", "BRANCH_OWNER", "ADMIN", "CASHIER", "TECHNICIAN"])
const PAYMENT_CANCELLER_ROLES = new Set(["SUPER_OWNER", "BRANCH_OWNER", "ADMIN"])
const IMMEDIATE_PAYMENT_METHODS = ["CASH", "GCASH", "BANK_TRANSFER", "OTHER"]
const RECEIVABLE_PROVIDERS = ["CREDIT_CARD", "DEBIT_CARD", "CHEQUE", "HOMECREDIT", "SALMON", "KYRO", "OTHER_FINANCING", "IN_HOUSE_INSTALLMENT"]
const RECEIVABLE_PROVIDER_VALUES = new Set(RECEIVABLE_PROVIDERS)
const INSTALLMENT_TERMS = ["STRAIGHT", "MONTH_3", "MONTH_6", "MONTH_9", "MONTH_12", "MONTH_18", "MONTH_24"]
const ACTIVE_STATUSES = new Set(["PENDING", "IN_PROGRESS", "READY_FOR_RELEASE"])
const STATUSES = ["PENDING", "IN_PROGRESS", "READY_FOR_RELEASE", "COMPLETED", "CANCELLED"]
const REPAIR_TYPES = [
  { value: "ORDINARY_REPAIR", label: "Standard service / repair" },
  { value: "BOARD_LEVEL_REPAIR", label: "Specialized / Advanced repair" },
]
const FIELD_CLASS =
  "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none transition focus:border-[var(--color-maroon)] focus:ring-1 focus:ring-[var(--color-maroon)] hover:border-slate-300 placeholder:text-slate-400 placeholder:font-normal"

const EMPTY_CREATE = {
  receivedAt: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }),
  customerId: "",
  customerNameSnapshot: "",
  customerContactSnapshot: "",
  customerAddressSnapshot: "",
  assignedTechnicianId: "",
  jobTitle: "",
  deviceDescription: "",
  serialNumber: "",
  problemDescription: "",
  accessoriesReceived: "",
  receivingRemarks: "",
  diagnosis: "",
  serviceNotes: "",
  repairType: "ORDINARY_REPAIR",
  serviceCatalogId: "",
  serviceLines: [{ id: "svc-line-1", serviceCatalogId: "", title: "", rate: "" }],
  partsList: [],
  baseServiceCharge: "",
  markupPercent: "",
  pricingMode: "STANDARD",
  serviceRate: "",
  technicianFee: "",
  partsCost: "",
  partsMarkup: "",
  servicePartId: "",
  partDescription: "",
  isQuickService: false,

  // Warranty Specification Fields
  serviceWarrantyDays: 30,
  serviceWarrantyDuration: "30 Days",

  // Intake Form Specific Fields
  intakeType: "DIAGNOSTIC", // "DIAGNOSTIC" | "MAINTENANCE"
  unitType: "Laptop",
  brandModel: "",
  whenProblemStarted: "",
  checkedByOtherShop: "No",
  numShopsHandled: "",
  otherShopsList: "",
  previousRepairs: [],
  otherPreviousRepairs: "",
  componentsModified: "No",
  receivedAccessories: [],
  otherAccessories: "",
  physicalConditions: [],
  otherConditionNotes: "",
  requestedServices: [],
  otherRequestedService: "",
  firstTimeMaintenance: "Yes (First Maintenance)",
  numTimesMaintained: "",
  lastMaintenanceWhen: "Less than 6 months ago",
  lastMaintenanceWho: "Our Shop",
  upgradedDuringMaintenance: "No",
  upgradedSpecify: "",
  specialAttention: [],
  otherSpecialAttention: "",
  backjobOriginalJobId: "",
  backjobOriginalJobCode: "",
  backjobReason: "",
  backjobWarrantyDays: "0",
  backjobWarrantyExpiresAt: "",
  backjobIsUnderWarranty: false,
  backjobDaysRemaining: 0,
}

function money(value) {
  return `₱${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function moneyOrDash(value) {
  return value === null || value === undefined || value === "" ? "—" : money(value)
}

function percentOrDash(value) {
  return value === null || value === undefined || value === ""
    ? "—"
    : `${Number(value).toLocaleString("en-PH", { maximumFractionDigits: 4 })}%`
}

function roundMoney(value) {
  return Math.round(Number(value) * 100) / 100
}

function normalizedMarkup(value) {
  return value === "" || value === undefined || value === null ? 0 : Number(value)
}

function isValidMarkup(value) {
  const markup = normalizedMarkup(value)
  return Number.isFinite(markup) && markup >= 0 && markup < 100
}

function isValidBaseServiceCharge(value) {
  const base = value === "" || value === undefined || value === null ? 0 : Number(value)
  return Number.isFinite(base) && base >= 0
}

function getMarkupAdjustedPrice(basePrice, markupPercent) {
  const base = Number(basePrice || 0)
  const markup = normalizedMarkup(markupPercent)

  if (!Number.isFinite(base)) return 0
  if (!Number.isFinite(markup) || markup < 0 || markup >= 100) return base

  return roundMoney(base / (1 - markup / 100))
}

function isEligibleForRepairType() {
  return true
}

function technicianLabel(technician) {
  return technician?.fullName || technician?.username || "Staff"
}

function dateTime(value) {
  if (!value) return "—"
  const valueDate = new Date(value)
  return Number.isNaN(valueDate.getTime())
    ? "—"
    : valueDate.toLocaleString("en-PH", { timeZone: "Asia/Manila" })
}

function friendly(value) {
  return value ? String(value).replaceAll("_", " ") : "—"
}

function splitDeviceLabel(value) {
  const text = String(value || "").trim()
  if (!text) {
    return { unitType: "Laptop", brandModel: "" }
  }

  const separatorIndex = text.indexOf(":")
  if (separatorIndex === -1) {
    return { unitType: "Laptop", brandModel: text }
  }

  const unitType = text.slice(0, separatorIndex).trim() || "Laptop"
  const brandModel = text.slice(separatorIndex + 1).trim()
  return { unitType, brandModel }
}

function buildBackjobFormFromJob(job) {
  if (!job) return EMPTY_CREATE

  const intake = extractIntakeRecord(job) || {}
  const warranty = extractJobWarranty(job)
  const backjob = extractBackjobRecord(job)
  const deviceLabel = job.deviceDescription || ""
  const deviceParts = splitDeviceLabel(deviceLabel)
  const customerName = job.customerNameSnapshot || job.customer?.fullName || ""
  const customerContact = job.customerContactSnapshot || job.customer?.mobileNumber || job.customer?.email || ""
  const customerAddress = intake.customerAddress || job.customer?.address || ""
  const technicianId = job.serviceDoneById || job.assignedTechnicianId || job.serviceDoneBy?.id || job.assignedTechnician?.id || ""
  const isUnderWarranty = Boolean(warranty.isUnderWarranty)

  return {
    ...EMPTY_CREATE,
    intakeType: "BACKJOB",
    repairType: job.repairType || "ORDINARY_REPAIR",
    jobTitle: `Backjob / Warranty Return - ${job.jobCode || "Original Job"}`,
    deviceDescription: deviceLabel,
    unitType: deviceParts.unitType,
    brandModel: deviceParts.brandModel,
    serialNumber: job.serialNumber || "",
    problemDescription: `Warranty / backjob return for ${job.jobCode || "original job"}.`,
    customerId: job.customerId || "",
    customerNameSnapshot: customerName,
    customerContactSnapshot: customerContact,
    customerAddressSnapshot: customerAddress,
    assignedTechnicianId: technicianId,
    baseServiceCharge: isUnderWarranty ? "0" : (job.baseServiceCharge ? String(job.baseServiceCharge) : "0"),
    markupPercent: "0",
    estimatedServiceCharge: isUnderWarranty ? "0" : (job.estimatedServiceCharge ? String(job.estimatedServiceCharge) : "0"),
    pricingMode: "STANDARD",
    isQuickService: false,
    backjobOriginalJobId: job.id || "",
    backjobOriginalJobCode: job.jobCode || "",
    backjobReason: backjob.reason || "",
    backjobWarrantyDays: String(normalizeWarrantyDays(warranty.warrantyDays)),
    backjobWarrantyExpiresAt: warranty.warrantyExpiresAt ? new Date(warranty.warrantyExpiresAt).toISOString() : "",
    backjobIsUnderWarranty: isUnderWarranty,
    backjobDaysRemaining: warranty.daysRemaining || 0,
    serviceWarrantyDays: isUnderWarranty ? normalizeWarrantyDays(warranty.warrantyDays) : 15,
    serviceWarrantyDuration: formatWarrantyDuration(isUnderWarranty ? normalizeWarrantyDays(warranty.warrantyDays) : 15),
  }
}

function apiError(error, fallback) {
  return error?.response?.data?.message || error?.response?.data?.error?.message || fallback
}

function statusTone(status) {
  switch (status) {
    case "PENDING":
      return "bg-amber-50 text-amber-700 border border-amber-200"
    case "IN_PROGRESS":
      return "bg-sky-50 text-sky-700 border border-sky-200"
    case "READY_FOR_RELEASE":
      return "bg-purple-50 text-purple-700 border border-purple-200"
    case "COMPLETED":
      return "bg-emerald-50 text-emerald-700 border border-emerald-200"
    case "CANCELLED":
      return "bg-rose-50 text-rose-700 border border-rose-200"
    default:
      return "bg-slate-50 text-slate-700 border border-slate-200"
  }
}

function StatusBadge({ status }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusTone(status)}`}>
      {friendly(status)}
    </span>
  )
}

function ServiceLifecycleTracker({ job }) {
  const isCancelled = job.status === "CANCELLED"
  const isQuick = job.isQuickService

  const steps = [
    {
      id: "PENDING",
      label: "Received",
      subLabel: job.receivedAt ? new Date(job.receivedAt).toLocaleDateString("en-PH", { month: "short", day: "numeric" }) : "Intake",
      icon: Clock3,
    },
    {
      id: "IN_PROGRESS",
      label: isQuick ? "Quick Service" : "In Progress",
      subLabel: job.assignedTechnician ? (job.assignedTechnician.fullName?.split(" ")[0] || job.assignedTechnician.username) : "Diagnosis / Repair",
      icon: Wrench,
    },
    {
      id: "READY_FOR_RELEASE",
      label: "Service Done",
      subLabel: job.finalServiceCharge ? money(job.finalServiceCharge) : "Ready for Release",
      icon: CheckCircle2,
    },
    {
      id: "COMPLETED",
      label: "Released",
      subLabel: job.releaseOutcome ? friendly(job.releaseOutcome) : "Claimed",
      icon: UserRoundCheck,
    },
  ]

  const statusOrder = {
    PENDING: 1,
    IN_PROGRESS: 2,
    READY_FOR_RELEASE: 3,
    COMPLETED: 4,
  }

  const currentStep = isCancelled ? 0 : (statusOrder[job.status] || 1)

  if (isCancelled) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
        <div className="flex items-center gap-2 font-black text-rose-700 text-sm">
          <CircleAlert size={18} />
          <span>Job Order Cancelled</span>
        </div>
        {job.cancellationReason ? (
          <p className="mt-1 text-xs text-rose-600">Reason: {job.cancellationReason}</p>
        ) : null}
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">
            Service Tracking &amp; Progress
          </span>
          {isQuick ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 text-[10px] font-black text-amber-800 dark:text-amber-300">
              <Zap size={11} /> Quick Service
            </span>
          ) : null}
        </div>
        <span className="text-[11px] font-bold text-slate-500 font-mono">
          Stage {currentStep} of 4
        </span>
      </div>

      <div className="relative">
        {/* Horizontal Progress Bar Line behind steps */}
        <div className="absolute top-4 left-6 right-6 h-1 bg-slate-200 -z-0 rounded-full hidden sm:block">
          <div
            className="h-full bg-[var(--color-maroon)] rounded-full transition-all duration-500"
            style={{
              width: `${Math.max(0, ((currentStep - 1) / (steps.length - 1)) * 100)}%`,
            }}
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-2 relative z-10">
          {steps.map((step, idx) => {
            const stepNum = idx + 1
            const isCompleted = currentStep > stepNum || (currentStep === 4 && stepNum === 4)
            const isCurrent = currentStep === stepNum && currentStep !== 4
            const Icon = step.icon

            return (
              <div
                className="flex flex-col items-center text-center"
                key={step.id}
              >
                {/* Step Circle */}
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-all duration-300 font-bold text-xs shadow-xs ${
                    isCompleted
                      ? "bg-[var(--color-maroon)] text-white ring-4 ring-[var(--color-maroon)]/15"
                      : isCurrent
                        ? "bg-white text-[var(--color-maroon)] border-2 border-[var(--color-maroon)] ring-4 ring-[var(--color-maroon)]/20 scale-105"
                        : "bg-white text-slate-300 border border-slate-200"
                  }`}
                >
                  {isCompleted ? (
                    <CheckCircle2 size={16} />
                  ) : (
                    <Icon size={16} />
                  )}
                </div>

                {/* Step Label */}
                <p
                  className={`mt-2 text-xs font-black transition-colors ${
                    isCurrent
                      ? "text-[var(--color-maroon)]"
                      : isCompleted
                        ? "text-slate-900"
                        : "text-slate-400"
                  }`}
                >
                  {step.label}
                </p>

                {/* Step SubLabel */}
                <p className="text-[10px] text-slate-500 truncate max-w-[130px] mt-0.5">
                  {step.subLabel}
                </p>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function ActionHistoryTimeline({ history = [] }) {
  if (history.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400">
        No action log entries recorded yet.
      </div>
    )
  }

  return (
    <div className="relative pl-6 space-y-4 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
      {history.map((entry, index) => {
        const isLatest = index === 0
        const actionLabel = friendly(entry.action)
        const dateStr = dateTime(entry.createdAt)

        return (
          <div className="relative group" key={entry.id || index}>
            {/* Timeline Dot */}
            <div
              className={`absolute -left-6 top-1 w-5 h-5 rounded-full border-2 bg-white flex items-center justify-center transition-transform ${
                isLatest
                  ? "border-[var(--color-maroon)] bg-[var(--color-maroon)] shadow-xs"
                  : "border-slate-300"
              }`}
            >
              <div className={`w-1.5 h-1.5 rounded-full ${isLatest ? "bg-white" : "bg-slate-400"}`} />
            </div>

            {/* Content Card */}
            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-xs hover:border-slate-300 transition">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-900">
                  {actionLabel}
                </span>
                <span className="text-[10px] font-mono text-slate-400 font-semibold">
                  {dateStr}
                </span>
              </div>

              {entry.description ? (
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  {entry.description}
                </p>
              ) : null}

              <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px]">
                <span className="font-semibold text-slate-500">
                  By <strong className="text-slate-700">{entry.actor?.fullName || "System"}</strong>
                </span>
                {entry.metadata?.previousStatus && entry.metadata?.status ? (
                  <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600 font-bold">
                    {friendly(entry.metadata.previousStatus)} ➔ {friendly(entry.metadata.status)}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Modal({ children, onClose, title, width = "max-w-3xl" }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/60 p-3 sm:p-5 backdrop-blur-xs">
      <section
        aria-label={title}
        aria-modal="true"
        className={`my-auto w-full ${width} max-h-[92vh] flex flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white text-slate-800 shadow-2xl`}
        role="dialog"
      >
        <header className="shrink-0 flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-4 py-3 sm:px-5">
          <h2 className="text-base font-bold text-slate-900 leading-tight">{title}</h2>
          <button
            aria-label="Close"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
            onClick={onClose}
            type="button"
          >
            <X size={16} />
          </button>
        </header>
        {children}
      </section>
    </div>
  )
}

function Field({ children, label }) {
  return (
    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
      {label}
      {children}
    </label>
  )
}

function StaffCombobox({
  value,
  onChange,
  options = [],
  placeholder = "Search or select staff / technician...",
  label = "Assigned staff / technician (optional)",
  required = false,
}) {
  const [typedQuery, setTypedQuery] = useState(null)
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef(null)

  const selectedStaff = useMemo(
    () => options.find((opt) => opt.id === value),
    [options, value],
  )

  const selectedLabel = selectedStaff ? technicianLabel(selectedStaff) : ""
  const displayValue = typedQuery !== null ? typedQuery : selectedLabel

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false)
        setTypedQuery(null)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  const filteredOptions = useMemo(() => {
    const q = (typedQuery ?? "").trim().toLowerCase()
    if (!q) return options
    return options.filter((opt) => {
      const labelText = technicianLabel(opt).toLowerCase()
      const username = (opt.username || "").toLowerCase()
      const role = (opt.role || "").toLowerCase()
      return (
        labelText.includes(q) ||
        username.includes(q) ||
        role.includes(q)
      )
    })
  }, [options, typedQuery])

  return (
    <div className="relative" ref={containerRef}>
      <Field label={label}>
        <div className="relative">
          <input
            autoComplete="off"
            className={FIELD_CLASS}
            onChange={(e) => {
              const val = e.target.value
              setTypedQuery(val)
              setIsOpen(true)
              if (value && val !== selectedLabel) {
                onChange("")
              }
            }}
            onFocus={() => {
              setIsOpen(true)
              setTypedQuery("")
            }}
            placeholder={placeholder}
            required={required && !value}
            value={displayValue}
          />
          {value ? (
            <button
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--color-muted)] hover:bg-gray-200 dark:hover:bg-slate-700 hover:text-[var(--color-text-strong)]"
              onClick={() => {
                onChange("")
                setTypedQuery(null)
                setIsOpen(false)
              }}
              title="Clear / Unassign"
              type="button"
            >
              <X size={13} />
            </button>
          ) : null}
        </div>
      </Field>

      {isOpen && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-56 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-white dark:bg-slate-900 shadow-xl">
          {!required ? (
            <button
              className={`block w-full border-b border-[var(--color-border)] px-3.5 py-2 text-left text-xs font-semibold transition hover:bg-slate-100 dark:hover:bg-slate-800 ${
                !value ? "bg-[var(--color-maroon)]/10 text-[var(--color-maroon)] font-black" : "text-[var(--color-muted)]"
              }`}
              onClick={() => {
                onChange("")
                setTypedQuery(null)
                setIsOpen(false)
              }}
              type="button"
            >
              — Unassigned —
            </button>
          ) : null}
          {filteredOptions.map((opt) => {
            const isSelected = opt.id === value
            return (
              <button
                className={`block w-full border-b border-[var(--color-border)] px-3.5 py-2 text-left text-xs transition last:border-b-0 hover:bg-blue-50 dark:hover:bg-slate-800 ${
                  isSelected ? "bg-blue-100/70 dark:bg-blue-950/50 font-bold" : ""
                }`}
                key={opt.id}
                onClick={() => {
                  onChange(opt.id)
                  setTypedQuery(null)
                  setIsOpen(false)
                }}
                type="button"
              >
                <p className="font-bold text-[var(--color-text-strong)]">
                  {technicianLabel(opt)}
                </p>
                {opt.username && opt.username !== opt.fullName ? (
                  <p className="text-[11px] text-[var(--color-muted)]">
                    @{opt.username}
                  </p>
                ) : null}
              </button>
            )
          })}
          {filteredOptions.length === 0 ? (
            <div className="p-3 text-center text-xs text-[var(--color-muted)]">
              No matching staff found
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

function getTechnicianRatePercent(technician, repairType) {
  if (!technician) return 0
  const isBoard = repairType === "BOARD_LEVEL_REPAIR"
  const config = technician.incentiveConfig || technician.incentiveAccountConfigVersions?.[0] || {}

  const enabled = isBoard
    ? (technician.boardRepairEnabled ?? config.boardRepairEnabled ?? true)
    : (technician.ordinaryRepairEnabled ?? config.ordinaryRepairEnabled ?? true)

  const rawRate = isBoard
    ? (technician.boardRepairRatePercent ?? config.boardRepairRatePercent ?? technician.boardIncentivePercent)
    : (technician.ordinaryRepairRatePercent ?? config.ordinaryRepairRatePercent ?? technician.serviceIncentivePercent)

  if (enabled === false) return 0
  if (rawRate !== null && rawRate !== undefined && rawRate !== "") {
    const num = Number(rawRate)
    return !Number.isNaN(num) ? num : 0
  }
  return 0
}

function SearchableServiceCombobox({
  value,
  onChange,
  onTitleChange,
  customTitle = "",
  catalog = [],
  repairType = "ORDINARY_REPAIR",
  placeholder = "Search service name (e.g. bios, cleaning, gpu, format)...",
  label = "Service / Repair Catalog Item",
}) {
  const [typedQuery, setTypedQuery] = useState(null)
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const containerRef = useRef(null)

  const isBoardCategory = repairType === "BOARD_LEVEL_REPAIR"

  // 1. Strictly filter catalog by repair category
  const filteredCategoryCatalog = useMemo(() => {
    if (!catalog || !Array.isArray(catalog)) return []
    return catalog.filter((svc) => {
      if (!svc || svc.isActive === false) return false
      if (isBoardCategory) {
        return svc.repairType === "BOARD_LEVEL_REPAIR"
      }
      return svc.repairType !== "BOARD_LEVEL_REPAIR"
    })
  }, [catalog, isBoardCategory])

  const selectedService = useMemo(
    () => (catalog || []).find((opt) => opt.id === value),
    [catalog, value],
  )

  const displayValue =
    typedQuery !== null
      ? typedQuery
      : selectedService
      ? selectedService.name
      : customTitle || ""

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false)
        setTypedQuery(null)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  // 2. Live search query within category
  const searchResults = useMemo(() => {
    const q = (typedQuery ?? "").trim().toLowerCase()
    if (!q) return filteredCategoryCatalog
    return filteredCategoryCatalog.filter((svc) => {
      const name = (svc.name || "").toLowerCase()
      const desc = (svc.description || "").toLowerCase()
      const dev = (svc.deviceType || "").toLowerCase()
      return name.includes(q) || desc.includes(q) || dev.includes(q)
    })
  }, [filteredCategoryCatalog, typedQuery])

  const handleSelectService = (svc) => {
    if (!svc) {
      onChange("", null)
      if (onTitleChange) onTitleChange("")
    } else {
      onChange(svc.id, svc)
      if (onTitleChange) onTitleChange(svc.name)
    }
    setTypedQuery(null)
    setIsOpen(false)
    setHighlightedIndex(-1)
  }

  return (
    <div className="relative" ref={containerRef}>
      {label && (
        <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
          {label}
        </span>
      )}
      <div className="relative">
        <input
          autoComplete="off"
          className={`${FIELD_CLASS} pr-8 mt-0`}
          onChange={(e) => {
            const val = e.target.value
            setTypedQuery(val)
            setIsOpen(true)
            setHighlightedIndex(-1)
            if (onTitleChange) {
              onTitleChange(val)
            }
            if (value && val !== (selectedService?.name || "")) {
              onChange("", null)
            }
          }}
          onFocus={() => {
            setIsOpen(true)
            setTypedQuery("")
          }}
          onKeyDown={(e) => {
            if (!isOpen || searchResults.length === 0) return
            if (e.key === "ArrowDown") {
              e.preventDefault()
              setHighlightedIndex((prev) =>
                prev < searchResults.length - 1 ? prev + 1 : 0
              )
            } else if (e.key === "ArrowUp") {
              e.preventDefault()
              setHighlightedIndex((prev) =>
                prev > 0 ? prev - 1 : searchResults.length - 1
              )
            } else if (e.key === "Enter" && highlightedIndex >= 0) {
              e.preventDefault()
              handleSelectService(searchResults[highlightedIndex])
            } else if (e.key === "Escape") {
              setIsOpen(false)
            }
          }}
          placeholder={placeholder}
          value={displayValue}
        />
        {value || customTitle ? (
          <button
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
            onClick={() => {
              handleSelectService(null)
            }}
            title="Clear service selection"
            type="button"
          >
            <X size={13} />
          </button>
        ) : null}
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase tracking-wider sticky top-0 z-10">
            <span>
              {isBoardCategory ? "⚡ Specialized / Board-Level Services" : "🛠️ Standard Repair Services"} ({filteredCategoryCatalog.length})
            </span>
            <span className="text-[9.5px] font-normal lowercase text-slate-400">
              {searchResults.length} matching
            </span>
          </div>

          <button
            className={`block w-full border-b border-slate-100 px-3.5 py-2 text-left text-xs font-semibold transition hover:bg-slate-50 ${
              !value && !customTitle ? "bg-[var(--color-maroon)]/10 text-[var(--color-maroon)] font-black" : "text-slate-500"
            }`}
            onClick={() => handleSelectService(null)}
            type="button"
          >
            — Custom / Manual Service Rate —
          </button>

          {searchResults.length === 0 ? (
            <div className="px-3.5 py-3 text-center text-xs text-slate-400">
              No services found matching &quot;{typedQuery}&quot; under {isBoardCategory ? "Specialized / Board-Level" : "Standard"} repairs.
            </div>
          ) : (
            searchResults.map((svc, idx) => {
              const isSelected = svc.id === value
              const isHighlighted = highlightedIndex === idx
              return (
                <button
                  key={svc.id}
                  className={`flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs transition border-b border-slate-50 last:border-b-0 cursor-pointer ${
                    isSelected
                      ? "bg-[var(--color-maroon)]/10 text-[var(--color-maroon)] font-bold"
                      : isHighlighted
                      ? "bg-slate-100 text-slate-900"
                      : "hover:bg-slate-50 text-slate-800"
                  }`}
                  onClick={() => handleSelectService(svc)}
                  type="button"
                >
                  <div className="flex flex-col pr-2 min-w-0">
                    <span className="font-semibold text-slate-900 truncate">
                      {svc.name}
                    </span>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      {svc.deviceType && (
                        <span className="text-[9.5px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded uppercase tracking-wider">
                          {svc.deviceType}
                        </span>
                      )}
                      {svc.description && (
                        <span className="text-[10px] text-slate-400 truncate max-w-xs">
                          {svc.description}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-emerald-700 whitespace-nowrap ml-2 text-xs">
                    {money(svc.basePrice)}
                  </span>
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

function ServicePartsCatalogLookup({
  catalog = [],
  value = "",
  currentPartName = "",
  onChange,
  disabled = false,
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [typedQuery, setTypedQuery] = useState(null)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const containerRef = useRef(null)

  const selectedPart = useMemo(
    () => (catalog || []).find((p) => p.id === value),
    [catalog, value]
  )

  const formatOptionLabel = (p) => {
    if (!p) return ""
    const cat = p.category ? `[${p.category}] ` : ""
    const cost = money(p.costPrice)
    const markup = money(p.markupAmount)
    const type = p.repairType === "BOARD_LEVEL_REPAIR" ? "Board-Level" : "Standard"
    return `${cat}${p.name} (Cost: ${cost} | Markup: ${markup} | Type: ${type})`
  }

  const displayValue =
    typedQuery !== null
      ? typedQuery
      : selectedPart
      ? formatOptionLabel(selectedPart)
      : currentPartName || ""

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false)
        setTypedQuery(null)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  const searchResults = useMemo(() => {
    const q = (typedQuery ?? "").trim().toLowerCase()
    if (!q) return (catalog || []).slice(0, 30)
    return (catalog || [])
      .filter((p) => {
        const name = (p.name || "").toLowerCase()
        const cat = (p.category || "").toLowerCase()
        const desc = (p.description || "").toLowerCase()
        const partNum = (p.partNumber || "").toLowerCase()
        return (
          name.includes(q) ||
          cat.includes(q) ||
          desc.includes(q) ||
          partNum.includes(q)
        )
      })
      .slice(0, 30)
  }, [catalog, typedQuery])

  const handleSelectPart = (p) => {
    if (!p) {
      onChange("", null)
    } else {
      onChange(p.id, p)
    }
    setTypedQuery(null)
    setIsOpen(false)
    setHighlightedIndex(-1)
  }

  const handleClear = () => {
    onChange("", null)
    setTypedQuery("")
    setIsOpen(false)
    setHighlightedIndex(-1)
  }

  return (
    <div className="relative" ref={containerRef}>
      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
        Quick Pick from Service Parts Catalog (Optional auto-fill)
      </label>

      <div className="relative flex items-center">
        <Search className="absolute left-3 text-slate-400 pointer-events-none" size={13} />
        <input
          autoComplete="off"
          className="w-full rounded-xl border border-slate-200 bg-white pl-8 pr-8 py-2 text-xs font-semibold text-slate-800 outline-none transition focus:border-[var(--color-maroon)] focus:ring-1 focus:ring-[var(--color-maroon)] placeholder:text-slate-400 placeholder:font-normal"
          disabled={disabled}
          onChange={(e) => {
            setTypedQuery(e.target.value)
            setIsOpen(true)
            setHighlightedIndex(-1)
          }}
          onFocus={() => {
            setIsOpen(true)
            if (typedQuery === null && !value) {
              setTypedQuery("")
            }
          }}
          onKeyDown={(e) => {
            if (!isOpen) {
              if (e.key === "ArrowDown" || e.key === "Enter") {
                setIsOpen(true)
                e.preventDefault()
              }
              return
            }

            if (e.key === "ArrowDown") {
              e.preventDefault()
              setHighlightedIndex((prev) =>
                prev < searchResults.length - 1 ? prev + 1 : 0
              )
            } else if (e.key === "ArrowUp") {
              e.preventDefault()
              setHighlightedIndex((prev) =>
                prev > 0 ? prev - 1 : searchResults.length - 1
              )
            } else if (e.key === "Enter") {
              e.preventDefault()
              if (highlightedIndex >= 0 && searchResults[highlightedIndex]) {
                handleSelectPart(searchResults[highlightedIndex])
              } else if (searchResults.length > 0) {
                handleSelectPart(searchResults[0])
              }
            } else if (e.key === "Escape") {
              setIsOpen(false)
              setTypedQuery(null)
            }
          }}
          placeholder="Type part name or category to search (e.g. Battery, Screen, Acer)..."
          type="text"
          value={displayValue}
        />

        {displayValue ? (
          <button
            className="absolute right-2.5 text-slate-400 hover:text-slate-600 transition cursor-pointer p-0.5"
            onClick={handleClear}
            title="Clear part selection"
            type="button"
          >
            <X size={13} />
          </button>
        ) : null}
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase tracking-wider sticky top-0 z-10">
            <span>🔧 Service Parts Catalog ({catalog.length})</span>
            <span className="text-[9.5px] font-normal lowercase text-slate-400">
              {searchResults.length} matching
            </span>
          </div>

          <button
            className={`block w-full border-b border-slate-100 px-3.5 py-2 text-left text-xs font-semibold transition hover:bg-slate-50 ${
              !value ? "bg-[var(--color-maroon)]/10 text-[var(--color-maroon)] font-black" : "text-slate-500"
            }`}
            onClick={() => handleSelectPart(null)}
            type="button"
          >
            — Custom / Manual Part Entry —
          </button>

          {searchResults.length === 0 ? (
            <div className="px-3.5 py-4 text-center text-xs text-slate-400">
              No catalog parts matching &quot;{typedQuery}&quot;.
            </div>
          ) : (
            searchResults.map((p, idx) => {
              const isSelected = p.id === value
              const isHighlighted = highlightedIndex === idx
              const cost = Number(p.costPrice || 0)
              const markup = Number(p.markupAmount || 0)
              const srp = cost + markup

              return (
                <button
                  key={p.id}
                  className={`flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs transition border-b border-slate-50 last:border-b-0 cursor-pointer ${
                    isSelected
                      ? "bg-[var(--color-maroon)]/10 text-[var(--color-maroon)] font-bold"
                      : isHighlighted
                      ? "bg-slate-100 text-slate-900"
                      : "hover:bg-slate-50 text-slate-800"
                  }`}
                  onClick={() => handleSelectPart(p)}
                  type="button"
                >
                  <div className="flex flex-col pr-2 min-w-0">
                    <div className="flex items-center gap-1.5">
                      {p.category && (
                        <span className="text-[9.5px] font-bold text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.2 rounded font-mono uppercase tracking-wider shrink-0">
                          {p.category}
                        </span>
                      )}
                      <span className="font-semibold text-slate-900 truncate">
                        {p.name}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 mt-0.5">
                      Cost: {money(cost)} · Markup: +{money(markup)} · Type:{" "}
                      {p.repairType === "BOARD_LEVEL_REPAIR" ? "Board-Level" : "Standard"}
                    </span>
                  </div>
                  <div className="text-right shrink-0 ml-2">
                    <span className="font-mono font-black text-xs text-slate-900 block">
                      {money(srp)}
                    </span>
                    <span className="text-[9.5px] text-slate-400">Customer SRP</span>
                  </div>
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

function ServicePricingFields({
  serviceRate = "",
  technicianFee = "",
  onServiceRateChange,
  onTechnicianFeeChange,
  serviceCatalog = [],
  serviceCatalogId = "",
  onServiceCatalogChange,
  serviceLines = [],
  onServiceLinesChange,
  servicePartsCatalog = [],
  partsList = [],
  onPartsListChange,
  assignedTechnician = null,
  repairType = "ORDINARY_REPAIR",
  onRepairTypeChange,
  onJobTitleChange,
}) {
  const isBoardCategory = repairType === "BOARD_LEVEL_REPAIR"

  const ordinaryLaborRate = useMemo(
    () => getTechnicianRatePercent(assignedTechnician, "ORDINARY_REPAIR"),
    [assignedTechnician]
  )
  const boardLaborRate = useMemo(
    () => getTechnicianRatePercent(assignedTechnician, "BOARD_LEVEL_REPAIR"),
    [assignedTechnician]
  )
  const ordinaryPartsRate = useMemo(
    () => getTechnicianPartsRatePercent(assignedTechnician, "ORDINARY_REPAIR"),
    [assignedTechnician]
  )
  const boardPartsRate = useMemo(
    () => getTechnicianPartsRatePercent(assignedTechnician, "BOARD_LEVEL_REPAIR"),
    [assignedTechnician]
  )

  const activeLaborRatePercent = isBoardCategory ? boardLaborRate : ordinaryLaborRate

  // Multi-service lines state management
  const lines = useMemo(() => {
    if (serviceLines && serviceLines.length > 0) return serviceLines
    return [
      {
        id: "svc-line-1",
        serviceCatalogId: serviceCatalogId || "",
        title: "",
        rate: serviceRate || "",
      },
    ]
  }, [serviceLines, serviceCatalogId, serviceRate])

  const handleCatalogSelect = (idx, id, selectedItem) => {
    const updated = [...lines]
    if (selectedItem) {
      updated[idx] = {
        ...updated[idx],
        serviceCatalogId: id,
        title: selectedItem.name,
        rate: String(selectedItem.basePrice ?? ""),
      }
    } else {
      updated[idx] = {
        ...updated[idx],
        serviceCatalogId: "",
      }
    }
    if (onServiceLinesChange) {
      onServiceLinesChange(updated)
    } else if (onServiceCatalogChange) {
      onServiceCatalogChange(id, selectedItem)
    }
  }

  const handleTitleChange = (idx, title) => {
    const updated = [...lines]
    updated[idx] = { ...updated[idx], title }
    if (onServiceLinesChange) {
      onServiceLinesChange(updated)
    }
  }

  const handleRateChange = (idx, rate) => {
    const updated = [...lines]
    updated[idx] = { ...updated[idx], rate }
    if (onServiceLinesChange) {
      onServiceLinesChange(updated)
    } else if (onServiceRateChange) {
      onServiceRateChange(rate)
    }
  }

  const handleAddLine = () => {
    const newLine = {
      id: `svc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      serviceCatalogId: "",
      title: "",
      rate: "",
    }
    if (onServiceLinesChange) {
      onServiceLinesChange([...lines, newLine])
    }
  }

  const handleRemoveLine = (idx) => {
    if (lines.length <= 1) return
    const updated = lines.filter((_, i) => i !== idx)
    if (onServiceLinesChange) {
      onServiceLinesChange(updated)
    }
  }

  // Labor math
  const serviceRateNum = Number(serviceRate || 0)
  const computedLaborTechFee = useMemo(() => {
    if (activeLaborRatePercent > 0 && serviceRateNum > 0) {
      return Number(((serviceRateNum * activeLaborRatePercent) / 100).toFixed(2))
    }
    return 0
  }, [activeLaborRatePercent, serviceRateNum])

  const shopLaborProfit = Math.max(0, serviceRateNum - computedLaborTechFee)

  // Parts calculations
  const partsSummary = useMemo(() => {
    let totalCost = 0
    let totalMarkup = 0
    let totalSrp = 0
    let totalTechPartCut = 0

    const listWithCalculations = (partsList || []).map((part) => {
      const cost = Number(part.costPrice || 0)
      const markup = Number(part.markupAmount || 0)
      const qty = Number(part.quantity || 1)
      const pType = part.repairType || "ORDINARY_REPAIR"
      const techPartRate = getTechnicianPartsRatePercent(assignedTechnician, pType)
      const techPartCut = Number(((cost * techPartRate / 100) * qty).toFixed(2))
      const unitSrp = cost + markup
      const lineSrp = unitSrp * qty
      const lineCost = cost * qty
      const lineMarkup = markup * qty

      totalCost += lineCost
      totalMarkup += lineMarkup
      totalSrp += lineSrp
      totalTechPartCut += techPartCut

      return {
        ...part,
        techPartRate,
        techPartCut,
        unitSrp,
        lineSrp,
        lineCost,
        lineMarkup,
      }
    })

    return {
      items: listWithCalculations,
      totalCost,
      totalMarkup,
      totalSrp,
      totalTechPartCut,
    }
  }, [partsList, assignedTechnician])

  const totalCustomerPrice = serviceRateNum + partsSummary.totalSrp
  const totalTechEarnings = Number((computedLaborTechFee + partsSummary.totalTechPartCut).toFixed(2))
  const totalShopProfit = shopLaborProfit + partsSummary.totalMarkup

  // Synchronize total technician fee back to parent form state
  useEffect(() => {
    if (onTechnicianFeeChange) {
      const current = Number(technicianFee || 0)
      if (current !== totalTechEarnings) {
        onTechnicianFeeChange(String(totalTechEarnings))
      }
    }
  }, [totalTechEarnings, technicianFee, onTechnicianFeeChange])

  const handleAddPart = () => {
    const newPart = {
      id: `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      partCatalogId: "",
      partName: "",
      costPrice: "",
      markupAmount: "",
      repairType: "ORDINARY_REPAIR",
      quantity: 1,
      warrantyDuration: "REPLACEMENT PART",
    }
    if (onPartsListChange) {
      onPartsListChange([...(partsList || []), newPart])
    }
  }

  const handleUpdatePart = (idx, updates) => {
    if (!onPartsListChange) return
    const updated = [...partsList]
    updated[idx] = { ...updated[idx], ...updates }
    onPartsListChange(updated)
  }

  const handleRemovePart = (idx) => {
    if (!onPartsListChange) return
    const updated = partsList.filter((_, i) => i !== idx)
    onPartsListChange(updated)
  }

  const handleSelectCatalogPart = (idx, catalogPartId) => {
    if (!catalogPartId) {
      handleUpdatePart(idx, {
        partCatalogId: "",
        partName: "",
        costPrice: "",
        markupAmount: "",
        repairType: "ORDINARY_REPAIR",
      })
      return
    }
    const found = servicePartsCatalog.find((p) => p.id === catalogPartId)
    if (found) {
      handleUpdatePart(idx, {
        partCatalogId: found.id,
        partName: found.name,
        costPrice: String(found.costPrice || 0),
        markupAmount: String(found.markupAmount || 0),
        repairType: found.repairType || "ORDINARY_REPAIR",
      })
    }
  }

  return (
    <div className="space-y-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-soft)] p-4">
      {/* 1. Technician Incentive Transparency Card */}
      {assignedTechnician && (
        <div className="rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50/90 via-indigo-50/50 to-blue-50/80 p-3.5 text-xs shadow-2xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200/70 pb-2">
            <div className="flex items-center gap-2">
              <span className="font-bold text-blue-950 flex items-center gap-1.5 text-xs">
                👨‍🔧 Assigned: <strong className="font-black text-blue-900">{assignedTechnician.fullName || assignedTechnician.username}</strong>
              </span>
              <span className="text-[10px] bg-white border border-blue-300 text-blue-800 font-bold px-2 py-0.5 rounded-full shadow-2xs">
                Employee Hub Rules
              </span>
            </div>
            <span className="text-[10.5px] font-bold text-blue-900 font-mono">
              Role: {assignedTechnician.role || "Staff"}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <div className={`p-2 rounded-xl border transition ${!isBoardCategory ? "bg-blue-600 text-white border-blue-700 shadow-xs" : "bg-white text-slate-700 border-slate-200"}`}>
              <p className="text-[9.5px] uppercase font-bold tracking-wider opacity-85">Labor (Standard)</p>
              <p className="font-mono font-black text-sm mt-0.5">{ordinaryLaborRate}%</p>
              <p className="text-[9px] opacity-75">{!isBoardCategory ? "Active Job Rate" : "Ordinary repair"}</p>
            </div>
            <div className={`p-2 rounded-xl border transition ${isBoardCategory ? "bg-indigo-600 text-white border-indigo-700 shadow-xs" : "bg-white text-slate-700 border-slate-200"}`}>
              <p className="text-[9.5px] uppercase font-bold tracking-wider opacity-85">Labor (Board-Level)</p>
              <p className="font-mono font-black text-sm mt-0.5">{boardLaborRate}%</p>
              <p className="text-[9px] opacity-75">{isBoardCategory ? "Active Job Rate" : "Specialized repair"}</p>
            </div>
            <div className="p-2 rounded-xl border bg-white text-slate-700 border-slate-200">
              <p className="text-[9.5px] uppercase font-bold tracking-wider text-slate-500">Parts (Standard)</p>
              <p className="font-mono font-black text-sm text-slate-900 mt-0.5">{ordinaryPartsRate}%</p>
              <p className="text-[9px] text-slate-400">On wholesale cost</p>
            </div>
            <div className="p-2 rounded-xl border bg-white text-slate-700 border-slate-200">
              <p className="text-[9.5px] uppercase font-bold tracking-wider text-slate-500">Parts (Board-Level)</p>
              <p className="font-mono font-black text-sm text-slate-900 mt-0.5">{boardPartsRate}%</p>
              <p className="text-[9px] text-slate-400">On wholesale cost</p>
            </div>
          </div>
        </div>
      )}

      {/* 2. Service / Labor Section */}
      <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <span className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
            🛠️ Labor &amp; Service Charge
          </span>
          <span className="text-[10px] font-bold text-slate-500">
            {isBoardCategory ? "Specialized / Board-Level Services" : "Standard Diagnosis & Work Charge"}
          </span>
        </div>

        {/* Dynamic Multi-Service Lines */}
        <div className="space-y-3">
          {lines.map((line, idx) => (
            <div
              key={line.id || idx}
              className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 text-xs space-y-2.5 shadow-2xs relative"
            >
              <div className="flex items-center justify-between border-b border-slate-200/60 pb-1.5">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-black text-xs text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200">
                    Service #{idx + 1}
                  </span>
                  {line.title && (
                    <span className="font-bold text-slate-900 truncate max-w-[200px] sm:max-w-xs">
                      {line.title}
                    </span>
                  )}
                </div>
                {lines.length > 1 && (
                  <button
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2 py-0.5 rounded transition cursor-pointer"
                    onClick={() => handleRemoveLine(idx)}
                    type="button"
                    title="Remove service line"
                  >
                    <Trash2 size={13} /> Remove
                  </button>
                )}
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <SearchableServiceCombobox
                    catalog={serviceCatalog}
                    customTitle={line.title}
                    label="Select or Search Service Rate (Auto-fills title & rate)"
                    onChange={(id, selectedItem) => handleCatalogSelect(idx, id, selectedItem)}
                    onTitleChange={(title) => handleTitleChange(idx, title)}
                    placeholder="Search service name (e.g. bios, cleaning, gpu, format)..."
                    repairType={repairType}
                    value={line.serviceCatalogId}
                  />
                </div>
                <div>
                  <Field label="Labor Rate (₱)">
                    <input
                      className={`${FIELD_CLASS} font-mono font-bold text-slate-900 text-sm`}
                      min="0"
                      onChange={(e) => handleRateChange(idx, e.target.value)}
                      placeholder="0.00 (Diagnosis)"
                      step="0.01"
                      type="number"
                      value={line.rate}
                    />
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      Line labor fee (₱0 if free)
                    </span>
                  </Field>
                </div>
              </div>
            </div>
          ))}

          <button
            className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-[var(--color-maroon)]/50 bg-[var(--color-maroon)]/5 px-3.5 py-2 text-xs font-bold text-[var(--color-maroon)] hover:bg-[var(--color-maroon)]/10 transition cursor-pointer w-full justify-center"
            onClick={handleAddLine}
            type="button"
          >
            <Plus size={14} /> Add Another Service
          </button>
        </div>

        {/* Labor Summary Box */}
        <div className="grid gap-3 sm:grid-cols-2 pt-1 border-t border-slate-100">
          <Field label="Total Customer Labor (₱)">
            <div className="flex h-[42px] items-center justify-between rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono font-bold text-slate-900 select-none shadow-2xs">
              <span className="text-sm font-black text-slate-900">
                {money(serviceRateNum)}
              </span>
              <span className="rounded bg-slate-200/90 px-1.5 py-0.5 text-[9.5px] font-black tracking-wider uppercase text-slate-700 font-sans">
                {lines.length} {lines.length === 1 ? "Service" : "Services"}
              </span>
            </div>
            <span className="text-[10px] text-slate-400 mt-0.5 block">
              Sum of all labor charges for this job order
            </span>
          </Field>

          <Field
            label={
              <span className="flex items-center justify-between">
                <span>👨‍🔧 Tech Labor Fee (₱)</span>
                <span
                  className={`text-[9.5px] font-black uppercase px-2 py-0.5 rounded ${
                    activeLaborRatePercent > 0
                      ? "text-blue-800 bg-blue-100 border border-blue-200"
                      : "text-slate-600 bg-slate-100 border border-slate-200"
                  }`}
                >
                  {activeLaborRatePercent > 0 ? `⚡ ${activeLaborRatePercent}% Cut` : "0% Rate"}
                </span>
              </span>
            }
          >
            <div className="flex h-[42px] items-center justify-between rounded-xl border border-blue-200/80 bg-blue-50/50 px-3 py-2 font-mono font-bold text-blue-950 select-none shadow-2xs">
              <span className="text-sm font-black text-blue-900">
                {money(computedLaborTechFee)}
              </span>
              <span className="rounded bg-blue-100/90 px-1.5 py-0.5 text-[9.5px] font-black tracking-wider uppercase text-blue-700 font-sans">
                Viewing Only
              </span>
            </div>
            <span className="text-[10px] text-slate-500 mt-0.5 block">
              {assignedTechnician ? (
                activeLaborRatePercent > 0 ? (
                  <>
                    Auto: <strong className="text-blue-700 font-bold">{activeLaborRatePercent}%</strong> of Labor for{" "}
                    <strong className="text-slate-700">{assignedTechnician.fullName || assignedTechnician.username}</strong>
                    {" "}(Shop net: +{money(shopLaborProfit)})
                  </>
                ) : (
                  <>No labor rate configured in Employee Hub for this repair category</>
                )
              ) : (
                "Select assigned technician to auto-compute"
              )}
            </span>
          </Field>
        </div>
      </div>

      {/* 3. Dynamic Replacement Parts Section */}
      <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-2xs">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div>
            <span className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
              📦 Replacement Parts &amp; Materials
            </span>
            <p className="text-[10px] text-slate-500 mt-0.5">
              Add any screens, batteries, keyboards, ICs, or materials installed on this job
            </p>
          </div>
          <button
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--color-maroon)] px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:opacity-95 transition cursor-pointer"
            onClick={handleAddPart}
            type="button"
          >
            <Plus size={14} /> Add Part
          </button>
        </div>

        {partsSummary.items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
            No replacement parts added. (Click <strong>&quot;+ Add Part&quot;</strong> if this repair requires parts or materials).
          </div>
        ) : (
          <div className="space-y-3">
            {partsSummary.items.map((part, idx) => (
              <div
                className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-3 text-xs space-y-2.5 shadow-2xs relative"
                key={part.id || idx}
              >
                <div className="flex items-center justify-between border-b border-slate-200/60 pb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-black text-xs text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200">
                      Part #{idx + 1}
                    </span>
                    {part.partName && (
                      <span className="font-bold text-slate-900 truncate max-w-[200px] sm:max-w-xs">
                        {part.partName}
                      </span>
                    )}
                  </div>
                  <button
                    aria-label="Remove part"
                    className="rounded-lg p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                    onClick={() => handleRemovePart(idx)}
                    type="button"
                  >
                    <X size={15} />
                  </button>
                </div>

                {/* Searchable Service Parts Catalog Lookup */}
                {servicePartsCatalog.length > 0 && (
                  <ServicePartsCatalogLookup
                    catalog={servicePartsCatalog}
                    currentPartName={part.partName || ""}
                    onChange={(catalogPartId) => handleSelectCatalogPart(idx, catalogPartId)}
                    value={part.partCatalogId || ""}
                  />
                )}

                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="sm:col-span-2">
                    <Field label="Part Name / Description *">
                      <input
                        className={FIELD_CLASS}
                        onChange={(e) => handleUpdatePart(idx, { partName: e.target.value })}
                        placeholder="e.g. 15.6 LED Slim Screen 30pin"
                        required
                        type="text"
                        value={part.partName || ""}
                      />
                    </Field>
                  </div>

                  <div>
                    <Field label="Classification / Type">
                      <select
                        className={FIELD_CLASS}
                        onChange={(e) => handleUpdatePart(idx, { repairType: e.target.value })}
                        value={part.repairType || "ORDINARY_REPAIR"}
                      >
                        <option value="ORDINARY_REPAIR">Standard / Ordinary</option>
                        <option value="BOARD_LEVEL_REPAIR">Board-Level / Advanced</option>
                      </select>
                    </Field>
                  </div>

                  <div>
                    <Field label="Wholesale Cost (₱) [Cost Basis]">
                      <input
                        className={`${FIELD_CLASS} font-mono font-bold text-amber-900`}
                        min="0"
                        onChange={(e) => handleUpdatePart(idx, { costPrice: e.target.value })}
                        placeholder="0.00"
                        step="0.01"
                        type="number"
                        value={part.costPrice ?? ""}
                      />
                    </Field>
                  </div>

                  <div>
                    <Field label="Shop Markup (₱) [Margin]">
                      <input
                        className={`${FIELD_CLASS} font-mono font-bold text-emerald-900`}
                        min="0"
                        onChange={(e) => handleUpdatePart(idx, { markupAmount: e.target.value })}
                        placeholder="0.00"
                        step="0.01"
                        type="number"
                        value={part.markupAmount ?? ""}
                      />
                    </Field>
                  </div>
                </div>

                {/* Live Part Line Summary Badges */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/60 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-700">
                      Customer SRP: <strong className="font-mono text-slate-900 font-black">{money(part.lineSrp)}</strong>
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-amber-800 font-bold">
                      Cost: <span className="font-mono">{money(part.lineCost)}</span>
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-emerald-800 font-bold">
                      Markup: <span className="font-mono">+{money(part.lineMarkup)}</span>
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-blue-100 border border-blue-200 px-2 py-0.5 text-blue-900 font-bold font-mono text-[10.5px]">
                      👨‍🔧 Tech Cut: {money(part.techPartCut)} ({part.techPartRate}% of wholesale)
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Unified Live Financial Distribution & Customer Total */}
      <div className="rounded-2xl border border-amber-200/90 bg-amber-50/70 p-3.5 space-y-3 text-xs shadow-2xs">
        <div className="flex items-center justify-between border-b border-amber-200/80 pb-2">
          <span className="font-black uppercase tracking-wider text-amber-900 text-[11px] flex items-center gap-1.5">
            🔒 Financial Distribution &amp; Customer Billing Summary:
          </span>
          <span className="text-[10px] font-bold text-slate-600 bg-white px-2 py-0.5 rounded-md border border-amber-200">
            {partsSummary.items.length} Part{partsSummary.items.length === 1 ? "" : "s"} Installed
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-[11px]">
          <div className="rounded-xl bg-white p-2.5 border border-slate-200 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-maroon)]">Customer Total Price</p>
            <p className="mt-1 font-mono font-black text-base text-[var(--color-maroon)]">{money(totalCustomerPrice)}</p>
            <p className="text-[9.5px] text-slate-400 mt-0.5">Labor + Parts SRP</p>
          </div>

          <div className="rounded-xl bg-white p-2.5 border border-blue-200 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-wider text-blue-800">Tech Total Cut</p>
            <p className="mt-1 font-mono font-black text-base text-blue-950">{money(totalTechEarnings)}</p>
            <p className="text-[9.5px] text-blue-600 mt-0.5">
              Labor {money(computedLaborTechFee)} + Parts {money(partsSummary.totalTechPartCut)}
            </p>
          </div>

          <div className="rounded-xl bg-white p-2.5 border border-emerald-200 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">Shop Net Profit</p>
            <p className="mt-1 font-mono font-black text-base text-emerald-950">+{money(totalShopProfit)}</p>
            <p className="text-[9.5px] text-emerald-600 mt-0.5">
              Labor net {money(shopLaborProfit)} + Markup {money(partsSummary.totalMarkup)}
            </p>
          </div>

          <div className="rounded-xl bg-white p-2.5 border border-amber-200 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">Parts Capital (Wholesale Cost)</p>
            <p className="mt-1 font-mono font-black text-base text-amber-950">{money(partsSummary.totalCost)}</p>
            <p className="text-[9.5px] text-amber-600 mt-0.5">To replenish shop inventory</p>
          </div>
        </div>

        <p className="text-[10px] text-slate-500 italic bg-white/70 p-2 rounded-lg border border-amber-200/60 leading-relaxed">
          ℹ️ <strong>Customer Receipt View:</strong> Displays only the <strong>Service Labor Charge ({money(serviceRateNum)})</strong> and <strong>Replacement Parts ({money(partsSummary.totalSrp)})</strong> for a total of <strong>{money(totalCustomerPrice)}</strong>. The technician cut ({money(totalTechEarnings)}) and wholesale capital ({money(partsSummary.totalCost)}) are strictly private internal records.
        </p>
      </div>
    </div>
  )
}

function FinancialSnapshot({ compact = false, job }) {
  const partsCost = Number(job.unallocatedRepairCostPoolSnapshot || 0)
  const techFee = Number(job.repairFeeSnapshot || 0)
  const shopMarkup = Number(job.companyShareAmountSnapshot || 0)
  const hasPartsBreakdown = partsCost > 0 || (techFee > 0 && shopMarkup > 0)

  const snapshotFields = [
    ["Repair Cost %", percentOrDash(job.repairCostPercentSnapshot)],
    ["Company Share %", percentOrDash(job.companySharePercentSnapshot)],
    ["Repair Cost Pool", moneyOrDash(job.repairCostPoolAmountSnapshot)],
    ["Company Share Amount", moneyOrDash(job.companyShareAmountSnapshot)],
    ["Repair Fee", moneyOrDash(job.repairFeeSnapshot)],
    ["Repair Incentive Rate", percentOrDash(job.repairIncentiveRateSnapshot)],
    ["Repair Incentive Amount", moneyOrDash(job.repairIncentiveAmountSnapshot)],
    ["Remaining/unallocated Repair Cost Pool", moneyOrDash(job.unallocatedRepairCostPoolSnapshot)],
  ]
  const hasSnapshot = Boolean(job.financialSnapshotAt) || snapshotFields.some(([, value]) => value !== "—")

  if (!hasSnapshot) return null

  return (
    <section className={compact ? "mt-3 rounded-xl bg-slate-50 p-3 space-y-2.5" : "rounded-2xl border border-[var(--color-border)] p-4 space-y-3"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={compact ? "text-[11px] font-black uppercase tracking-wide" : "font-black"}>Stored Financial Snapshot</p>
        <p className="text-[10px] font-bold text-[var(--color-muted)]">Captured {dateTime(job.financialSnapshotAt)}</p>
      </div>

      {/* Prominent 3-way Breakdown Card if parts breakdown / cost pool snapshot was captured */}
      {hasPartsBreakdown && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
          <p className="text-[10px] font-black uppercase tracking-wider text-amber-900 mb-2">
            📊 Internal Cost &amp; Profit Breakdown:
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-lg bg-white p-2 border border-amber-200/80">
              <span className="text-[10px] font-bold text-slate-500 block">📦 Part Cost</span>
              <span className="font-mono font-bold text-amber-950">{money(partsCost)}</span>
            </div>
            <div className="rounded-lg bg-white p-2 border border-blue-200/80">
              <span className="text-[10px] font-bold text-slate-500 block">👨‍🔧 Technician Fee</span>
              <span className="font-mono font-bold text-blue-950">{money(techFee)}</span>
            </div>
            <div className="rounded-lg bg-white p-2 border border-emerald-200/80">
              <span className="text-[10px] font-bold text-slate-500 block">🏢 Shop Markup</span>
              <span className="font-mono font-bold text-emerald-950">{money(shopMarkup)}</span>
            </div>
            <div className="rounded-lg bg-white p-2 border border-rose-200/80">
              <span className="text-[10px] font-bold text-slate-500 block">🧾 Client Total</span>
              <span className="font-mono font-black text-[var(--color-maroon)]">{money(job.finalServiceCharge)}</span>
            </div>
          </div>
        </div>
      )}

      <div className={compact ? "mt-2 grid grid-cols-2 gap-2 text-[10px]" : "grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4"}>
        {snapshotFields.map(([label, value]) => (
          <div key={label}>
            <p className="font-bold text-[var(--color-muted)]">{label}</p>
            <p className="mt-0.5 font-black">{value}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

function JobOrderPrintPreview({ defaultDoc = "RECEIPT", isBlank = false, job = {}, onClose }) {
  const [docType, setDocType] = useState(defaultDoc)

  const activeJob = isBlank ? {} : (job || {})
  const subTitle = isBlank
    ? "Blank Physical Paperwork for Clipboard · Print as PDF / A4 Ready"
    : `JO #${job?.jobCode || "—"} · Official Service Receipt (A4 Ready)`

  return createPortal(
    <div aria-label="Printable job order" aria-modal="true" className="job-order-print-overlay" role="dialog">
      <div className="job-order-print-shell">
        <div className="job-order-print-actions">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <p className="font-black text-white">{isBlank ? "Blank Forms Print Center" : "Official Job Order Receipt"}</p>
              <p className="text-xs text-white/70">{subTitle}</p>
            </div>
            {isBlank ? (
              <div className="flex rounded-xl bg-black/40 p-1 border border-white/20">
                <button
                  className={`rounded-lg px-3 py-1.5 text-xs font-black transition ${docType === "DIAGNOSTIC" ? "bg-white text-[var(--color-maroon)] shadow" : "text-white/80 hover:text-white"}`}
                  onClick={() => setDocType("DIAGNOSTIC")}
                  type="button"
                >
                  Blank Diagnostic Form
                </button>
                <button
                  className={`rounded-lg px-3 py-1.5 text-xs font-black transition ${docType === "MAINTENANCE" ? "bg-white text-[var(--color-maroon)] shadow" : "text-white/80 hover:text-white"}`}
                  onClick={() => setDocType("MAINTENANCE")}
                  type="button"
                >
                  Blank Maintenance Form
                </button>
              </div>
            ) : null}
          </div>
          <div className="flex gap-2">
            <button className="rounded-xl border border-white/30 px-4 py-2 text-sm font-bold text-white hover:bg-white/10" onClick={onClose} type="button">
              Close
            </button>
            <button className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-black text-[var(--color-maroon)] shadow-lg hover:bg-slate-50" onClick={() => window.print()} type="button">
              <Printer size={16} /> Print A4 / Save PDF
            </button>
          </div>
        </div>

        <article className="job-order-print-document">
          {isBlank ? (
            docType === "MAINTENANCE" ? (
              <MaintenanceIntakePrint isBlank={true} job={{}} />
            ) : (
              <DiagnosticIntakePrint isBlank={true} job={{}} />
            )
          ) : (
            <JobOrderReceiptPrint isBlank={false} job={activeJob} />
          )}
        </article>
      </div>
    </div>,
    document.body,
  )
}

function TaskTitleAutocomplete({
  value,
  onChange,
  onSelectService,
  serviceCatalog = [],
  repairType = "",
  disabled = false,
  placeholder = "e.g. Board Level Repair - Power IC, Deep Cleaning & Repaste",
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const containerRef = useRef(null)

  const isBoardCategory = repairType === "BOARD_LEVEL_REPAIR"

  const query = (value || "").trim().toLowerCase()
  const matchingServices = useMemo(() => {
    if (!query) return []
    return (Array.isArray(serviceCatalog) ? serviceCatalog : [])
      .filter((service) => {
        if (!service || typeof service !== "object" || service.isActive === false) return false
        if (repairType) {
          if (isBoardCategory && service.repairType !== "BOARD_LEVEL_REPAIR") return false
          if (!isBoardCategory && service.repairType === "BOARD_LEVEL_REPAIR") return false
        }
        const nameMatch = service.name?.toLowerCase().includes(query)
        const deviceMatch = service.deviceType?.toLowerCase().includes(query)
        const descMatch = service.description?.toLowerCase().includes(query)
        return Boolean(nameMatch || deviceMatch || descMatch)
      })
      .slice(0, 10)
  }, [serviceCatalog, query, repairType, isBoardCategory])

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  const handleSelect = (service) => {
    if (!service) return
    const base = Number(service.basePrice || 0)
    const markup = Number(service.markupPercent || 0)
    const computedPrice =
      service.finalPrice != null
        ? Number(service.finalPrice)
        : Math.round((base + base * (markup / 100)) * 100) / 100

    onSelectService({
      title: service.name || "",
      amount: computedPrice,
      serviceId: service.id,
      repairType: service.repairType,
    })
    setIsOpen(false)
  }

  return (
    <div className="relative flex-1 min-w-[200px]" ref={containerRef}>
      <input
        className={FIELD_CLASS}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.value)
          setIsOpen(true)
          setHighlightedIndex(-1)
        }}
        onFocus={() => {
          if (query.length > 0) setIsOpen(true)
        }}
        onKeyDown={(e) => {
          if (!isOpen || matchingServices.length === 0) return
          if (e.key === "ArrowDown") {
            e.preventDefault()
            setHighlightedIndex((prev) =>
              prev < matchingServices.length - 1 ? prev + 1 : 0
            )
          } else if (e.key === "ArrowUp") {
            e.preventDefault()
            setHighlightedIndex((prev) =>
              prev > 0 ? prev - 1 : matchingServices.length - 1
            )
          } else if (e.key === "Enter" && highlightedIndex >= 0) {
            e.preventDefault()
            handleSelect(matchingServices[highlightedIndex])
          } else if (e.key === "Escape") {
            setIsOpen(false)
          }
        }}
        placeholder={placeholder}
        value={value}
      />

      {isOpen && matchingServices.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-xl border border-purple-200 bg-white p-1.5 shadow-2xl">
          <div className="flex items-center justify-between px-2 py-1 text-[10px] font-black uppercase tracking-wider text-purple-700 border-b border-purple-100 mb-1">
            <span>Services &amp; Repair Rates ({matchingServices.length})</span>
            <span className="text-[9px] text-slate-400 font-normal">Click to auto-fill rate</span>
          </div>
          {matchingServices.map((service, i) => {
            const base = Number(service.basePrice || 0)
            const markup = Number(service.markupPercent || 0)
            const price =
              service.finalPrice != null
                ? Number(service.finalPrice)
                : Math.round((base + base * (markup / 100)) * 100) / 100

            const isBoard = service.repairType === "BOARD_LEVEL_REPAIR"

            return (
              <button
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                  highlightedIndex === i
                    ? "bg-purple-100 text-purple-950 font-semibold"
                    : "hover:bg-purple-50 text-slate-800"
                }`}
                key={service.id || i}
                onMouseDown={(e) => {
                  e.preventDefault()
                  handleSelect(service)
                }}
                type="button"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-900 truncate">
                      {service.name}
                    </span>
                    <span
                      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                        isBoard
                          ? "bg-amber-100 text-amber-800"
                          : "bg-blue-100 text-blue-800"
                      }`}
                    >
                      {isBoard ? "Board Level" : "Standard"}
                    </span>
                  </div>
                  {service.deviceType ? (
                    <span className="text-[10px] text-slate-400 font-medium block">
                      {service.deviceType}
                    </span>
                  ) : null}
                </div>
                <div className="text-right shrink-0">
                  <span className="font-mono font-bold text-emerald-700">
                    ₱{price.toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function WorkshopTasksManager({
  job,
  technicians = [],
  serviceCatalog = [],
  servicePartsCatalog = [],
  isSaving = false,
  isSyncingBilling = false,
  onSaveTasks,
  onStatusChange,
  onPayInPos,
  onCompleteRelease,
  onPullOut,
  onSyncPosBilling,
  canManage = false,
}) {
  const initialTasks = useMemo(() => extractServiceTasks(job), [job])
  const initialParts = useMemo(() => extractServiceParts(job), [job])

  const [tasks, setTasks] = useState(initialTasks)
  const [parts, setParts] = useState(initialParts)
  const [isDirty, setIsDirty] = useState(false)

  useEffect(() => {
    setTasks(extractServiceTasks(job))
    setParts(extractServiceParts(job))
    setIsDirty(false)
  }, [job])

  const handleAddTask = () => {
    const defaultTech =
      job.assignedTechnician ||
      job.serviceDoneBy ||
      (technicians.length > 0 ? technicians[0] : null)

    const newTask = {
      id: `task-${Date.now()}`,
      title: "",
      amount: 0,
      technicianId: defaultTech?.id || "",
      technicianName: defaultTech?.fullName || "",
      warrantyDays: 0,
      warrantyDuration: formatWarrantyDuration(0),
    }
    setTasks((prev) => [...prev, newTask])
    setIsDirty(true)
  }
  const handleUpdateTask = (index, updates) => {
    setTasks((prev) => {
      const copy = [...prev]
      copy[index] = { ...copy[index], ...updates }
      return copy
    })
    setIsDirty(true)
  }

  const getTaskWarrantyDays = (task) => {
    if (typeof task?.warrantyDays === "number" && Number.isFinite(task.warrantyDays)) {
      return Math.max(0, Math.floor(task.warrantyDays))
    }
    const match = String(task?.warrantyDuration || "").match(/(\d+)/)
    return match ? Math.max(0, parseInt(match[1], 10)) : 0
  }

  const setTaskWarranty = (index, days) => {
    const warrantyDays = normalizeWarrantyDays(days)
    handleUpdateTask(index, {
      warrantyDays,
      warrantyDuration: formatWarrantyDuration(warrantyDays),
    })
  }

  const setTaskWarrantyMode = (index, value) => {
    if (value === "custom") {
      handleUpdateTask(index, {
        warrantyDuration: "Custom",
      })
      return
    }
    setTaskWarranty(index, value)
  }

  const handleRemoveTask = (index) => {
    setTasks((prev) => prev.filter((_, idx) => idx !== index))
    setIsDirty(true)
  }

  const handleAddPart = () => {
    setParts((prev) => [
      ...prev,
      {
        id: `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        partName: "",
        deviceType: job.deviceType || "LAPTOP",
        category: "OTHER",
        costPrice: 0,
        markupAmount: 0,
        serialNumber: "",
        warrantyDuration: "30 Days (1 Month)",
      },
    ])
    setIsDirty(true)
  }

  const handleUpdatePart = (index, updates) => {
    setParts((prev) => {
      const copy = [...prev]
      copy[index] = { ...copy[index], ...updates }
      return copy
    })
    setIsDirty(true)
  }

  const handleRemovePart = (index) => {
    setParts((prev) => prev.filter((_, idx) => idx !== index))
    setIsDirty(true)
  }

  const laborTotal = tasks.reduce((sum, t) => sum + Number(t.amount || 0), 0)
  const partsTotal = parts.reduce((sum, p) => sum + Number(p.quantity || 1) * Number(p.unitPrice || 0), 0)
  const overallTotal = laborTotal + partsTotal
  const jobPayment = getEffectiveJobPaymentState(job)

  const handleSave = () => {
    if (typeof onSaveTasks === "function") {
      onSaveTasks(tasks, parts, laborTotal)
    }
    setIsDirty(false)
  }

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-xs">
      {/* 1. Approval Gateway Bar */}
      {job.status === "PENDING_APPROVAL" && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="text-amber-700 shrink-0" size={18} />
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-amber-900">
                Stage 2: Quotation &amp; Customer Approval Pending
              </h4>
              <p className="text-xs text-amber-800">
                Diagnostic is ready. Confirm customer approval to proceed with repair, or record pull-out if declined.
              </p>
            </div>
          </div>
          {canManage && (
            <div className="flex items-center gap-2">
              <button
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-2 text-xs font-black shadow-xs transition"
                disabled={isSaving}
                onClick={() => onStatusChange("IN_PROGRESS")}
                type="button"
              >
                <Check size={14} /> Customer Approved (Start Work)
              </button>
              <button
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 px-3 py-2 text-xs font-black shadow-xs transition cursor-pointer"
                disabled={isSaving}
                onClick={onPullOut}
                type="button"
              >
                <X size={14} /> Customer Declined (Pull-Out)
              </button>
            </div>
          )}
        </div>
      )}

      {job.status === "IN_PROGRESS" && (
        <div className="rounded-xl border border-sky-300 bg-sky-50/80 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Wrench className="text-sky-700 shrink-0" size={18} />
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-sky-900">
                Stage 3: Work In Progress in Workshop
              </h4>
              <p className="text-xs text-sky-800">
                Tasks are actively being performed. When all work is completed and verified, mark ready for cashier release.
              </p>
            </div>
          </div>
          {canManage && (
            <button
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--color-maroon)] hover:opacity-90 text-white px-3.5 py-2 text-xs font-black shadow-xs transition cursor-pointer"
              disabled={isSaving}
              onClick={() => onStatusChange("READY_FOR_RELEASE")}
              type="button"
            >
              <CheckCircle2 size={14} /> Mark Ready for Cashier
            </button>
          )}
        </div>
      )}

      {job.status === "READY_FOR_RELEASE" && (
        <div className="rounded-xl border border-purple-200/90 bg-purple-50/40 dark:bg-purple-950/20 p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <CheckCircle2 className="text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" size={17} />
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-black uppercase tracking-wider text-purple-950 dark:text-purple-200">
                  Stage 4: Ready for Release
                </span>
                {jobPayment.isBilledInPos || job.serviceNotes?.includes("[BILLED IN POS") || job.releaseNotes?.includes("Settled and released via POS invoice") || job.status === "COMPLETED" || job.releasedAt ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    <Check size={12} className="text-emerald-600 dark:text-emerald-400" />
                    Billed in POS {jobPayment.posInvoiceCode ? `#${jobPayment.posInvoiceCode}` : ""}
                    {jobPayment.posBilledAmount > 0 ? ` · ${money(jobPayment.posBilledAmount)}` : ""}
                  </span>
                ) : null}
                {jobPayment.remainingBalance > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                    <AlertCircle size={12} className="text-amber-600 dark:text-amber-400" />
                    Balance: {money(jobPayment.remainingBalance)}
                  </span>
                ) : null}
                {typeof onSyncPosBilling === "function" && (
                  <button
                    type="button"
                    onClick={() => onSyncPosBilling(job)}
                    disabled={isSyncingBilling}
                    title="Check / Re-sync POS Invoice"
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-purple-700 hover:text-purple-900 hover:bg-purple-100/60 dark:text-purple-300 dark:hover:bg-purple-900/40 transition cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={11} className={isSyncingBilling ? "animate-spin" : ""} />
                    {!jobPayment.isBilledInPos ? "Check POS" : ""}
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-normal">
                {jobPayment.remainingBalance <= 0
                  ? "Service completed and settled in POS. Ready for customer release."
                  : `Service completed. Settle remaining balance (${money(jobPayment.remainingBalance)}) in POS cashiering.`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
            {jobPayment.remainingBalance <= 0 ? (
              typeof onCompleteRelease === "function" && (
                <button
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-2 text-xs font-bold shadow-2xs transition cursor-pointer"
                  disabled={isSaving}
                  onClick={() => onCompleteRelease(job)}
                  type="button"
                >
                  <CheckCircle2 size={14} /> Complete and Release
                </button>
              )
            ) : (
              <>
                {typeof onPayInPos === "function" && (
                  <button
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-2 text-xs font-bold shadow-2xs transition cursor-pointer"
                    onClick={() => onPayInPos(job)}
                    type="button"
                  >
                    <Banknote size={14} /> Settle in POS
                  </button>
                )}
                {typeof onPullOut === "function" && (
                  <button
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-3 py-2 text-xs font-semibold shadow-2xs transition cursor-pointer"
                    disabled={isSaving}
                    onClick={onPullOut}
                    type="button"
                  >
                    <ArrowRight size={13} /> Pull-Out
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* 2. Workshop Multi-Tasks Section */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers size={16} className="text-[var(--color-maroon)]" />
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
              Workshop Service &amp; Labor Tasks ({tasks.length})
            </h4>
          </div>
          {canManage && (
            <button
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs"
              onClick={handleAddTask}
              type="button"
            >
              <Plus size={13} /> Add Task
            </button>
          )}
        </div>

        {tasks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
            No specific workshop tasks formulated yet. Click "+ Add Task" to add tasks (e.g. Board Repair, Cleaning, Reformat).
          </div>
        ) : (
          <div className="space-y-2">
            {tasks.map((task, idx) => (
              <div
                className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50/60 p-2.5 text-xs transition hover:border-slate-300"
                key={task.id || idx}
              >
                <TaskTitleAutocomplete
                  disabled={!canManage}
                  onChange={(title) => handleUpdateTask(idx, { title })}
                  onSelectService={(selected) => {
                    handleUpdateTask(idx, {
                      title: selected.title,
                      amount: selected.amount,
                    })
                  }}
                  repairType={job?.repairType}
                  serviceCatalog={serviceCatalog}
                  value={task.title}
                />

                <div className="w-28 shrink-0">
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">₱</span>
                    <input
                      className={`${FIELD_CLASS} pl-6 font-mono font-bold text-right`}
                      disabled={!canManage}
                      min="0"
                      onChange={(e) => handleUpdateTask(idx, { amount: Number(e.target.value || 0) })}
                      placeholder="0.00"
                      step="0.01"
                      type="number"
                      value={task.amount}
                    />
                  </div>
                </div>

                <div className="w-44 shrink-0">
                  <select
                    className={FIELD_CLASS}
                    disabled={!canManage}
                    onChange={(e) => handleUpdateTask(idx, { technicianId: e.target.value })}
                    value={task.technicianId || ""}
                  >
                    <option value="">— Unassigned Tech —</option>
                    {technicians.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName || t.username} ({friendly(t.role)})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="w-48 shrink-0">
                  <div className="space-y-1">
                    <select
                      className={FIELD_CLASS}
                      disabled={!canManage}
                      onChange={(e) => setTaskWarrantyMode(idx, e.target.value)}
                      value={
                        task.warrantyDuration === "Custom"
                          ? "custom"
                          : String(getTaskWarrantyDays(task))
                      }
                    >
                      {WARRANTY_DURATION_OPTIONS.map((days) => (
                        <option key={days} value={String(days)}>
                          {formatWarrantyDuration(days)}{days === 0 ? " (No Warranty)" : ""}
                        </option>
                      ))}
                      <option value="custom">Custom Days</option>
                    </select>
                    {task.warrantyDuration === "Custom" ? (
                      <input
                        className={`${FIELD_CLASS} text-xs`}
                        disabled={!canManage}
                        min="0"
                        onChange={(e) => setTaskWarranty(idx, e.target.value)}
                        placeholder="Custom warranty days"
                        step="1"
                        type="number"
                        value={task.warrantyDays ?? ""}
                      />
                    ) : null}
                  </div>
                </div>

                {canManage && (
                  <button
                    className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition shrink-0"
                    onClick={() => handleRemoveTask(idx)}
                    title="Remove task"
                    type="button"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Attached Parts / Materials Section */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wrench size={15} className="text-slate-500" />
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
              Attached Parts &amp; Consumables ({parts.length})
            </h4>
          </div>
          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              {servicePartsCatalog.length > 0 && (
                <select
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 transition outline-none cursor-pointer"
                  defaultValue=""
                  onChange={(e) => {
                    const selected = servicePartsCatalog.find((p) => p.id === e.target.value)
                    if (selected) {
                      const cost = Number(selected.costPrice || 0)
                      const markup = Number(selected.markupAmount || 0)
                      setParts((prev) => [
                        ...prev,
                        {
                          id: `part-${Date.now()}`,
                          partName: selected.name,
                          quantity: 1,
                          unitPrice: cost + markup,
                          catalogPartId: selected.id,
                        },
                      ])
                      setIsDirty(true)
                      e.target.value = ""
                    }
                  }}
                >
                  <option disabled value="">+ From Parts Catalog...</option>
                  {servicePartsCatalog.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.category || "PART"}] {p.name} ({money(Number(p.costPrice || 0) + Number(p.markupAmount || 0))})
                    </option>
                  ))}
                </select>
              )}
              <button
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs cursor-pointer"
                onClick={handleAddPart}
                type="button"
              >
                <Plus size={13} /> Add Custom Part
              </button>
            </div>
          )}
        </div>

        {parts.length > 0 && (
          <div className="space-y-2">
            <div className="hidden sm:flex items-center gap-2 px-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <div className="flex-1 min-w-[180px]">Part Description / Replacement Item</div>
              <div className="w-20 text-center">Qty</div>
              <div className="w-28 text-right pr-2">Unit Price</div>
              <div className="w-36">Parts Warranty</div>
              <div className="w-24 text-right">Subtotal</div>
              {canManage && <div className="w-8"></div>}
            </div>
            {parts.map((part, idx) => (
              <div
                className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50/60 p-2.5 text-xs"
                key={part.id || idx}
              >
                <div className="flex-1 min-w-[180px]">
                  <input
                    className={FIELD_CLASS}
                    disabled={!canManage}
                    onChange={(e) => handleUpdatePart(idx, { partName: e.target.value })}
                    placeholder="Part description / name (e.g. Thermal Grizzly Paste, 512GB NVMe SSD)"
                    value={part.partName}
                  />
                </div>

                <div className="w-20 shrink-0">
                  <input
                    className={`${FIELD_CLASS} text-center font-mono`}
                    disabled={!canManage}
                    min="1"
                    onChange={(e) => handleUpdatePart(idx, { quantity: Number(e.target.value || 1) })}
                    placeholder="Qty"
                    type="number"
                    value={part.quantity}
                  />
                </div>

                <div className="w-28 shrink-0">
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">₱</span>
                    <input
                      className={`${FIELD_CLASS} pl-6 font-mono font-bold text-right`}
                      disabled={!canManage}
                      min="0"
                      onChange={(e) => handleUpdatePart(idx, { unitPrice: Number(e.target.value || 0) })}
                      placeholder="0.00"
                      step="0.01"
                      type="number"
                      value={part.unitPrice}
                    />
                  </div>
                </div>

                <div className="w-36 shrink-0">
                  <select
                    className={`${FIELD_CLASS} text-xs font-semibold`}
                    disabled={!canManage}
                    onChange={(e) => handleUpdatePart(idx, { warrantyDuration: e.target.value })}
                    title="Supplier / Parts Warranty Duration"
                    value={part.warrantyDuration || "None"}
                  >
                    {PARTS_WARRANTY_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        🛡️ {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="w-24 text-right font-mono font-black text-slate-700 shrink-0">
                  {money(Number(part.quantity || 1) * Number(part.unitPrice || 0))}
                </div>

                {canManage && (
                  <button
                    className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition shrink-0"
                    onClick={() => handleRemovePart(idx)}
                    title="Remove part"
                    type="button"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Subtotal & Save Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="text-slate-500">
            Labor ({tasks.length}): <strong className="font-mono text-slate-800">{money(laborTotal)}</strong>
          </span>
          {partsTotal > 0 && (
            <span className="text-slate-500">
              Parts ({parts.length}): <strong className="font-mono text-slate-800">{money(partsTotal)}</strong>
            </span>
          )}
          <span className="font-bold text-slate-700">
            Workshop Quote: <strong className="font-mono text-base font-black text-[var(--color-maroon)]">{money(overallTotal)}</strong>
          </span>
        </div>

        {canManage && (
          <button
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-black shadow-xs transition ${
              isDirty
                ? "bg-[var(--color-maroon)] text-white hover:opacity-90 ring-2 ring-[var(--color-maroon)]/30"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
            disabled={isSaving}
            onClick={handleSave}
            type="button"
          >
            💾 {isDirty ? "Save Tasks & Update Charge *" : "Save Workshop Tasks"}
          </button>
        )}
      </div>
    </div>
  )
}

function lifecycleChoices(job) {
  if (job.status === "PENDING") {
    return job.isQuickService ? ["READY_FOR_RELEASE", "CANCELLED"] : ["IN_PROGRESS", "CANCELLED"]
  }
  if (job.status === "IN_PROGRESS") return ["READY_FOR_RELEASE", "CANCELLED"]
  if (job.status === "READY_FOR_RELEASE") return ["CANCELLED"]
  return []
}

function unwrapList(response) {
  if (Array.isArray(response)) return response
  if (Array.isArray(response?.data)) return response.data
  if (Array.isArray(response?.data?.data)) return response.data.data
  if (Array.isArray(response?.data?.items)) return response.data.items
  if (Array.isArray(response?.items)) return response.items
  return []
}

export default function ServicesPage({ onNavigate, selectedBranch, user }) {
  const branchId = selectedBranch?.id || user?.branchId || user?.branch?.id || ""
  const canCreate = CREATE_ROLES.has(user?.role)
  const canUpdateLifecycle = LIFECYCLE_ROLES.has(user?.role)
  const canManageAssignment = ASSIGNMENT_MANAGER_ROLES.has(user?.role)
  const canCollectPayment = PAYMENT_ROLES.has(user?.role)
  const canCancelPayment = PAYMENT_CANCELLER_ROLES.has(user?.role)

  const sendToPosCashiering = (job) => {
    const targetJob = job || selectedJob
    if (!targetJob) return
    try {
      sessionStorage.setItem("pos_load_jo_id", targetJob.id)
    } catch {
      // Ignore
    }
    if (typeof onNavigate === "function") {
      onNavigate("pos", { loadJobId: targetJob.id, loadJob: targetJob })
    }
  }

  const openBackjobIntake = (job) => {
    const sourceJob = job || selectedJob
    if (!sourceJob) return
    setBackjobSearch(sourceJob.jobCode || "")
    setCreateForm(buildBackjobFormFromJob(sourceJob))
    setShowCreate(true)
  }

  const [servicesViewMode, setServicesViewMode] = useState("WORKSHOP") // "WORKSHOP" | "REPORTS"
  const [jobs, setJobs] = useState([])
  const [meta, setMeta] = useState({})
  const [customers, setCustomers] = useState([])
  const [technicians, setTechnicians] = useState([])
  const [selectedJob, setSelectedJob] = useState(null)
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("")
  const [repairTypeFilter, setRepairTypeFilter] = useState("")
  const [quickOnly, setQuickOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [isLoading, setIsLoading] = useState(true)
  const [isDetailLoading, setIsDetailLoading] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState("")
  const [notice, setNotice] = useState("")
  const [isSyncingBilling, setIsSyncingBilling] = useState(false)

  const [createForm, setCreateForm] = useState(() => {
    const draft = branchId && user?.id ? getFormDraft(`service_create_draft_${user.id}_${branchId}`) : null
    return draft?.createForm || EMPTY_CREATE
  })
  const [showCreate, setShowCreate] = useState(() => {
    const draft = branchId && user?.id ? getFormDraft(`service_create_draft_${user.id}_${branchId}`) : null
    return Boolean(draft?.showCreate)
  })

  useEffect(() => {
    if (!branchId || !user?.id) return
    const draftKey = `service_create_draft_${user.id}_${branchId}`
    const isFormDirty =
      showCreate &&
      (createForm.customerNameSnapshot ||
        createForm.deviceDescription ||
        createForm.serialNumber ||
        createForm.problemDescription ||
        createForm.brandModel ||
        createForm.baseServiceCharge)

    if (isFormDirty) {
      saveFormDraft(draftKey, { showCreate, createForm })
    } else if (!showCreate) {
      clearFormDraft(draftKey)
    }
  }, [branchId, user?.id, showCreate, createForm])

  const handleCloseCreateModal = () => {
    setShowCreate(false)
    setCreateForm(EMPTY_CREATE)
    setBackjobSearch("")
    if (user?.id && branchId) {
      clearFormDraft(`service_create_draft_${user.id}_${branchId}`)
    }
  }

  const [actionStatus, setActionStatus] = useState("")
  const [actionForm, setActionForm] = useState({
    diagnosis: "",
    serviceNotes: "",
    cancellationReason: "",
    repairType: "",
    serviceDoneById: "",
    baseServiceCharge: "",
    markupPercent: "",
  })
  const [showAssignment, setShowAssignment] = useState(false)
  const [assignmentId, setAssignmentId] = useState("")
  const [showPayment, setShowPayment] = useState(false)
  const [paymentForm, setPaymentForm] = useState({
    arrangement: "CASH",
    settlementMethod: "CASH",
    amount: "",
    referenceNo: "",
    remarks: "",
    providerReferenceNo: "",
    term: "MONTH_3",
    dueDay: "",
    firstDueDate: "",
    receivableRemarks: "",
  })
  const paymentRequestRef = useRef({ signature: "", key: "" })
  const [printPreviewState, setPrintPreviewState] = useState({ isOpen: false, defaultDoc: "RECEIPT" })

  const [customerSearch, setCustomerSearch] = useState("")
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false)
  const [backjobSearch, setBackjobSearch] = useState("")
  const [backjobRemoteResults, setBackjobRemoteResults] = useState([])
  const [serviceCatalog, setServiceCatalog] = useState([])
  const [servicePartsCatalog, setServicePartsCatalog] = useState([])
  const customerDropdownRef = useRef(null)
  const customerInputRef = useRef(null)

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        customerDropdownRef.current &&
        !customerDropdownRef.current.contains(event.target)
      ) {
        setIsCustomerDropdownOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  const filteredCustomers = useMemo(() => {
    const q = (createForm.customerNameSnapshot || customerSearch || "").trim().toLowerCase()
    if (!q) return customers.slice(0, 15)
    return customers.filter((c) =>
      c.fullName?.toLowerCase().includes(q) ||
      c.customerCode?.toLowerCase().includes(q) ||
      c.mobileNumber?.toLowerCase().includes(q) ||
      c.address?.toLowerCase().includes(q) ||
      c.companyName?.toLowerCase().includes(q)
    ).slice(0, 15)
  }, [customers, createForm.customerNameSnapshot, customerSearch])

  const completedBackjobJobs = useMemo(() => {
    const q = (backjobSearch || "").trim().toLowerCase()
    const pool = [
      ...(selectedJob && selectedJob.status === "COMPLETED" && !selectedJob.isBackjob ? [selectedJob] : []),
      ...jobs,
      ...backjobRemoteResults,
    ]
    const seen = new Set()
    const deduped = []
    for (const j of pool) {
      if (j && j.id && !seen.has(j.id) && j.status === "COMPLETED" && !j.isBackjob) {
        seen.add(j.id)
        deduped.push(j)
      }
    }
    if (!q) return deduped.slice(0, 25)
    return deduped
      .filter((job) => {
        const haystack = [
          job.jobCode,
          job.jobTitle,
          job.customerNameSnapshot,
          job.customer?.fullName,
          job.deviceDescription,
          job.serialNumber,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
        return haystack.includes(q)
      })
      .slice(0, 25)
  }, [backjobRemoteResults, backjobSearch, jobs, selectedJob])

  useEffect(() => {
    const q = (backjobSearch || "").trim()
    if (!q || q.length < 2) {
      setBackjobRemoteResults([])
      return
    }
    const timer = setTimeout(async () => {
      try {
        const res = await getServiceJobs({
          ...(branchId ? { branchId } : {}),
          status: "COMPLETED",
          search: q,
          limit: 15,
        })
        const items = Array.isArray(res?.data) ? res.data : []
        setBackjobRemoteResults(items.filter((j) => !j.isBackjob))
      } catch {
        // ignore
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [backjobSearch, branchId])

  useEffect(() => {
    const term = (createForm.customerNameSnapshot || customerSearch || "").trim()
    if (!term || term.length < 2) return
    const timer = setTimeout(async () => {
      try {
        const res = await getCustomers({
          ...(branchId ? { branchId } : {}),
          status: "ACTIVE",
          search: term,
          limit: 20,
        })
        const items = unwrapList(res)
        if (items.length > 0) {
          setCustomers((prev) => {
            const existingIds = new Set(prev.map((c) => c.id))
            const newOnes = items.filter((c) => !existingIds.has(c.id))
            return newOnes.length > 0 ? [...prev, ...newOnes] : prev
          })
        }
      } catch {
        // Fallback to local filter
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [branchId, createForm.customerNameSnapshot, customerSearch])

  const loadJobs = useCallback(async () => {
    const response = await getServiceJobs({
      ...(branchId ? { branchId } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(repairTypeFilter ? { repairType: repairTypeFilter } : {}),
      ...(quickOnly ? { isQuickService: true } : {}),
      page,
      limit: 20,
    })
    setJobs(Array.isArray(response?.data) ? response.data : [])
    setMeta(response?.meta || {})
  }, [branchId, page, quickOnly, repairTypeFilter, search, statusFilter])

  const loadReferences = useCallback(async () => {
    if (!canCreate || (user?.role === "SUPER_OWNER" && !branchId)) return
    const params = { ...(branchId ? { branchId } : {}), status: "ACTIVE", limit: 200 }
    const [customerResponse, technicianResponse, catalogResponse, partsCatalogResponse] = await Promise.all([
      getCustomers(params),
      getServiceTechnicians(branchId ? { branchId } : {}),
      getServiceCatalog().catch(() => ({ data: [] })),
      getServicePartsCatalog().catch(() => ({ data: [] })),
    ])
    setCustomers(unwrapList(customerResponse))
    setTechnicians(unwrapList(technicianResponse))
    setServiceCatalog(unwrapList(catalogResponse))
    setServicePartsCatalog(unwrapList(partsCatalogResponse))
  }, [branchId, canCreate, user?.role])

  const refresh = useCallback(async () => {
    setIsLoading(true)
    setErrorMessage("")
    try {
      await Promise.all([loadJobs(), loadReferences()])
    } catch (error) {
      setErrorMessage(apiError(error, "Could not load job orders."))
    } finally {
      setIsLoading(false)
    }
  }, [loadJobs, loadReferences])

  const [isExporting, setIsExporting] = useState(false)

  const handleExportServicesExcel = async () => {
    setIsExporting(true)
    try {
      let allJobs = []
      let currPage = 1
      let totalPages = 1
      do {
        const response = await getServiceJobs({
          ...(branchId ? { branchId } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(repairTypeFilter ? { repairType: repairTypeFilter } : {}),
          ...(quickOnly ? { isQuickService: true } : {}),
          page: currPage,
          limit: 100,
        })
        const data = Array.isArray(response?.data) ? response.data : []
        allJobs = allJobs.concat(data)
        totalPages = Number(response?.meta?.totalPages || response?.meta?.total_pages || 1)
        currPage += 1
      } while (currPage <= totalPages && currPage <= 50)

      const activeFilters = []
      if (search.trim()) activeFilters.push({ label: "Search Keyword", value: search.trim() })
      if (statusFilter) activeFilters.push({ label: "Status", value: friendly(statusFilter) })
      if (repairTypeFilter) {
        const match = REPAIR_TYPES.find((r) => r.value === repairTypeFilter)
        activeFilters.push({ label: "Repair Category", value: match ? match.label : repairTypeFilter })
      }
      if (quickOnly) activeFilters.push({ label: "Quick Service", value: "Yes" })

      const headers = [
        "JO Code",
        "Date Encoded",
        "Status",
        "Customer Name",
        "Contact",
        "Device / Model",
        "Serial Number",
        "Problem / Diagnosis",
        "Repair Type",
        "Quick Service",
        "Assigned Technician",
        "Base Service Fee (₱)",
        "Total Price (₱)",
        "Paid Amount (₱)",
        "Balance (₱)",
        "Warranty Expiry",
      ]

      const rows = allJobs.map((job) => {
        const customerName = job.customerNameSnapshot || job.customer?.fullName || "Walk-in"
        const contact = job.customerContactSnapshot || job.customer?.mobileNumber || "-"
        const techName = job.assignedTechnician ? technicianLabel(job.assignedTechnician) : "Unassigned"
        const baseCharge = Number(job.baseServiceCharge || 0)
        const total = Number(job.totalPrice || 0)
        const paid = Number(job.paidAmount || 0)
        const balance = Math.max(0, total - paid)
        const created = job.createdAt ? new Date(job.createdAt).toLocaleDateString() : "-"
        const warranty = job.warrantyExpiryDate ? new Date(job.warrantyExpiryDate).toLocaleDateString() : "-"

        return [
          job.jobCode || "-",
          created,
          friendly(job.status || "-"),
          customerName,
          contact,
          job.deviceDescription || "-",
          job.serialNumber || "-",
          job.problemDescription || job.diagnosis || "-",
          job.repairType === "BOARD_LEVEL_REPAIR" ? "Specialized / Board-level" : "Standard",
          job.isQuickService ? "Yes" : "No",
          techName,
          baseCharge,
          total,
          paid,
          balance,
          warranty,
        ]
      })

      exportReportExcel({
        title: "SERVICE JOB ORDERS REPORT",
        branchName: selectedBranch?.name || user?.branch?.name || "All Branches",
        generatedBy: user?.fullName || user?.username || "System",
        filenamePrefix: "service_job_orders",
        headers,
        rows,
        activeFilters,
      })
    } catch (error) {
      console.error(error)
      setErrorMessage("Failed to export service jobs: " + (error.message || "Unknown error"))
    } finally {
      setIsExporting(false)
    }
  }

  const handlePrintServicesPdf = async () => {
    try {
      setIsExporting(true)
      let allJobs = []
      let page = 1
      let hasMore = true

      while (hasMore && page <= 5) {
        const query = {
          page,
          limit: 100,
          branchId: selectedBranchId || undefined,
          status: statusFilter || undefined,
          assignedTechnicianId: technicianFilter || undefined,
          search: search.trim() || undefined,
        }
        const res = await getServiceJobs(query)
        const chunk = res.data?.data || res.data?.items || res.data || []
        if (Array.isArray(chunk) && chunk.length > 0) {
          allJobs = allJobs.concat(chunk)
          if (chunk.length < 100) hasMore = false
          else page++
        } else {
          hasMore = false
        }
      }

      if (allJobs.length === 0) {
        allJobs = jobs
      }

      const activeFilters = [
        ["Branch", selectedBranch?.name || user?.branch?.name || "All Branches"],
        ["Status Filter", statusFilter ? friendly(statusFilter) : "All Statuses"],
        ["Technician", technicianFilter ? technicianLabel(technicians.find((t) => t.id === technicianFilter)) : "All Technicians"],
        ["Search Query", search.trim() || "All"],
      ]

      const headers = [
        "Job Code",
        "Created Date",
        "Status",
        "Customer Name",
        "Contact",
        "Device / Model",
        "Serial Number",
        "Problem / Diagnosis",
        "Repair Type",
        "Quick Service",
        "Assigned Technician",
        "Total Price",
        "Paid Amount",
        "Balance",
      ]

      const rows = allJobs.map((job) => {
        const customerName = job.customerNameSnapshot || job.customer?.fullName || "Walk-in"
        const contact = job.customerContactSnapshot || job.customer?.mobileNumber || "-"
        const techName = job.assignedTechnician ? technicianLabel(job.assignedTechnician) : "Unassigned"
        const total = Number(job.totalPrice || 0)
        const paid = Number(job.paidAmount || 0)
        const balance = Math.max(0, total - paid)
        const created = job.createdAt ? new Date(job.createdAt).toLocaleDateString() : "-"

        return [
          job.jobCode || "-",
          created,
          friendly(job.status || "-"),
          customerName,
          contact,
          job.deviceDescription || "-",
          job.serialNumber || "-",
          job.problemDescription || job.diagnosis || "-",
          job.repairType === "BOARD_LEVEL_REPAIR" ? "Specialized" : "Standard",
          job.isQuickService ? "Yes" : "No",
          techName,
          `₱${total.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          `₱${paid.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          `₱${balance.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        ]
      })

      printReport({
        title: "SERVICE JOB ORDERS REPORT",
        branchName: selectedBranch?.name || user?.branch?.name || "All Branches",
        generatedBy: user?.fullName || user?.username || "System",
        filenamePrefix: "service_job_orders",
        headers,
        rows,
        activeFilters,
        totals: [
          ["Total Jobs", String(allJobs.length)],
          ["Total Billed", `₱${allJobs.reduce((s, j) => s + Number(j.totalPrice || 0), 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`],
          ["Total Collected", `₱${allJobs.reduce((s, j) => s + Number(j.paidAmount || 0), 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`],
        ],
      })
    } catch (error) {
      console.error(error)
      setErrorMessage("Failed to print service jobs: " + (error.message || "Unknown error"))
    } finally {
      setIsExporting(false)
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(refresh, 180)
    return () => window.clearTimeout(timer)
  }, [refresh])

  const checkAndSyncPosBilling = async (targetJob, { silent = false } = {}) => {
    if (!targetJob?.id || !targetJob?.jobCode) return
    const currentPayment = getEffectiveJobPaymentState(targetJob)
    if (currentPayment.isBilledInPos && currentPayment.remainingBalance <= 0) {
      if (!silent) {
        setNotice(`Job Order #${targetJob.jobCode} is already fully billed in POS (${currentPayment.posInvoiceCode || "Settled"}).`)
      }
      return
    }

    setIsSyncingBilling(true)
    try {
      const searchTarget = targetJob.jobCode.toUpperCase()
      const branchToQuery = targetJob.branchId || branchId

      const checkSaleMatches = (sale) => {
        if (!sale || sale.status === "CANCELLED") return false
        return (sale.items || []).some((item) => {
          const desc = String(item.description || "").toUpperCase()
          return desc.includes(searchTarget)
        })
      }

      let matchedSales = []

      // 1. Try search query
      const salesRes = await getSales({
        branchId: branchToQuery,
        search: targetJob.jobCode,
        limit: 25,
      }).catch(() => null)

      const salesList = Array.isArray(salesRes?.data)
        ? salesRes.data
        : Array.isArray(salesRes)
          ? salesRes
          : []

      matchedSales = salesList.filter(checkSaleMatches)

      // 2. If no direct search match, scan recent 50 sales for this branch
      if (matchedSales.length === 0) {
        const recentRes = await getSales({
          branchId: branchToQuery,
          limit: 50,
        }).catch(() => null)

        const recentList = Array.isArray(recentRes?.data)
          ? recentRes.data
          : Array.isArray(recentRes)
            ? recentRes
            : []

        matchedSales = recentList.filter(checkSaleMatches)
      }

      if (matchedSales.length === 0) {
        if (!silent) {
          setNotice(`No POS cashiering sales record found matching Job Order #${targetJob.jobCode}.`)
        }
        return
      }

      // Collect all invoices and amounts for this JO from matched sales
      const newInvoiceTags = []
      for (const sale of matchedSales) {
        const matchingLines = (sale.items || []).filter((item) =>
          String(item.description || "").toUpperCase().includes(searchTarget)
        )
        const saleTotalForJo = matchingLines.reduce(
          (sum, line) =>
            sum +
            (line.lineTotal != null
              ? Number(line.lineTotal)
              : Number(line.unitPrice || 0) * Number(line.quantity || 1)),
          0
        )
        const joAmount =
          saleTotalForJo > 0
            ? saleTotalForJo
            : Number(targetJob.finalServiceCharge ?? targetJob.baseServiceCharge ?? targetJob.estimatedServiceCharge ?? 0)

        const tag = `[BILLED IN POS: Invoice ${sale.receiptCode} Amount: ${joAmount}]`
        newInvoiceTags.push({ tag, receiptCode: sale.receiptCode, amount: joAmount })
      }

      // Existing tags in notes
      const existingNotes = targetJob.serviceNotes || ""
      const existingTags = existingNotes.match(/\[BILLED IN POS:\s*Invoice\s*[^\]]+\]/gi) || []

      const tagsToAdd = newInvoiceTags.filter(
        (item) => !existingTags.some((ex) => ex.toLowerCase().includes(item.receiptCode.toLowerCase()))
      )

      if (tagsToAdd.length === 0) {
        if (!silent) {
          setNotice(`Job Order #${targetJob.jobCode} POS invoice billing is already up to date.`)
        }
        return
      }

      const cleanNotes = existingNotes
        .replace(/\[BILLED IN POS:.*?\]/g, "")
        .trim()
      const allTags = [...existingTags, ...tagsToAdd.map((t) => t.tag)]
      const combinedNotes = cleanNotes
        ? `${cleanNotes}\n\n${allTags.join("\n")}`
        : allTags.join("\n")

      await updateServiceJobStatus(targetJob.id, {
        serviceNotes: combinedNotes,
      })

      const invoiceCodes = tagsToAdd.map((t) => t.receiptCode).join(", ")
      setNotice(`Synced POS Invoice #${invoiceCodes} for Job Order #${targetJob.jobCode}!`)
      await Promise.all([reloadSelected(targetJob.id), loadJobs()])
    } catch (err) {
      console.warn("Could not sync POS billing:", err)
      if (!silent) {
        setErrorMessage("Unable to sync POS cashiering records at this moment.")
      }
    } finally {
      setIsSyncingBilling(false)
    }
  }

  const openDetail = async (job) => {
    setSelectedJob(job)
    setIsDetailLoading(true)
    setErrorMessage("")
    try {
      const response = await getServiceJobById(job.id)
      const freshJob = response?.data || job
      setSelectedJob(freshJob)
      if (freshJob && freshJob.status !== "CANCELLED") {
        const payment = getEffectiveJobPaymentState(freshJob)
        const charge = Number(
          freshJob.finalServiceCharge ??
            freshJob.baseServiceCharge ??
            freshJob.estimatedServiceCharge ??
            0
        )
        const needsPosSync =
          !freshJob.releasedAt && freshJob.status !== "COMPLETED"
            ? true
            : charge > 0 && (!payment.isBilledInPos || payment.remainingBalance > 0)
        if (needsPosSync) {
          checkAndSyncPosBilling(freshJob, { silent: true })
        }
      }
    } catch (error) {
      setErrorMessage(apiError(error, "Could not load job order details."))
    } finally {
      setIsDetailLoading(false)
    }
  }

  const reloadSelected = async (jobId = selectedJob?.id) => {
    if (!jobId) return
    const response = await getServiceJobById(jobId)
    setSelectedJob(response?.data || selectedJob)
  }

  const submitCreate = async (event) => {
    event.preventDefault()
    if (isSaving) return
    if (!isValidBaseServiceCharge(createForm.baseServiceCharge)) {
      setErrorMessage("Base service charge must be a valid non-negative amount.")
      return
    }
    if (!createForm.customerId && !createForm.customerNameSnapshot?.trim()) {
      setErrorMessage("Please enter a customer name.")
      return
    }

    const isBackjob = createForm.intakeType === "BACKJOB"
    const backjobSourceJob = isBackjob
      ? jobs.find((job) => job.id === createForm.backjobOriginalJobId) ||
        backjobRemoteResults.find((job) => job.id === createForm.backjobOriginalJobId) ||
        (selectedJob?.id === createForm.backjobOriginalJobId ? selectedJob : null) ||
        (createForm.backjobOriginalJobCode ? { id: createForm.backjobOriginalJobId, jobCode: createForm.backjobOriginalJobCode } : null)
      : null
    if (isBackjob && !backjobSourceJob) {
      setErrorMessage("Select the original completed Job Order for the backjob return.")
      return
    }

    const selectedAssignee = technicians.find(
      (technician) => technician.id === createForm.assignedTechnicianId,
    )
    if (!createForm.assignedTechnicianId || !selectedAssignee) {
      setErrorMessage("Assigned Technician / Staff is required. Please select who is handling this Job Order.")
      return
    }

    const serviceRate = Number(createForm.serviceRate || 0)
    const partsList = Array.isArray(createForm.partsList) ? createForm.partsList : []
    const totalPartsCost = partsList.reduce((acc, p) => acc + Number(p.costPrice || 0) * Number(p.quantity || 1), 0)
    const totalPartsMarkup = partsList.reduce((acc, p) => acc + Number(p.markupAmount || 0) * Number(p.quantity || 1), 0)
    const totalPartsSrp = totalPartsCost + totalPartsMarkup
    const customerTotalCharge = serviceRate + totalPartsSrp
    const baseServiceCharge = serviceRate + totalPartsCost
    const markupPercent = 0
    const finalServiceCharge = customerTotalCharge
    
    const configuredWarrantyDays = Math.max(0, parseInt(createForm.serviceWarrantyDays ?? 30, 10) || 0)
    const configuredWarrantyDuration = createForm.serviceWarrantyDuration || formatWarrantyDuration(configuredWarrantyDays)

    // Build structured intake record
    const intakeRecord = {
      intakeType: createForm.intakeType,
      serviceWarrantyDays: configuredWarrantyDays,
      serviceWarrantyDuration: configuredWarrantyDuration,
      customerAddress: createForm.customerAddressSnapshot.trim(),
      unitType: createForm.unitType,
      brandModel: createForm.brandModel.trim(),
      serialNumber: createForm.serialNumber.trim(),
      problemSymptoms: createForm.problemDescription.trim(),
      whenProblemStarted: createForm.whenProblemStarted.trim(),
      checkedByOtherShop: createForm.checkedByOtherShop,
      numShopsHandled: createForm.numShopsHandled.trim(),
      otherShopsList: createForm.otherShopsList.trim(),
      previousRepairs: createForm.previousRepairs,
      otherPreviousRepairs: createForm.otherPreviousRepairs.trim(),
      componentsModified: createForm.componentsModified,
      receivedAccessories: createForm.receivedAccessories,
      otherAccessories: createForm.otherAccessories.trim(),
      physicalConditions: createForm.physicalConditions,
      otherConditionNotes: createForm.otherConditionNotes.trim(),
      requestedServices: createForm.requestedServices,
      otherRequestedService: createForm.otherRequestedService.trim(),
      firstTimeMaintenance: createForm.firstTimeMaintenance,
      numTimesMaintained: createForm.numTimesMaintained.trim(),
      lastMaintenanceWhen: createForm.lastMaintenanceWhen,
      lastMaintenanceWho: createForm.lastMaintenanceWho,
      upgradedDuringMaintenance: createForm.upgradedDuringMaintenance,
      upgradedSpecify: createForm.upgradedSpecify.trim(),
      specialAttention: createForm.specialAttention,
      otherSpecialAttention: createForm.otherSpecialAttention.trim(),
    }

    const backjobWarranty = backjobSourceJob ? extractJobWarranty(backjobSourceJob) : { warrantyDays: 0, warrantyExpiresAt: null }
    const backjobRecord = isBackjob && backjobSourceJob ? {
      originalJobCode: backjobSourceJob.jobCode,
      originalJobId: backjobSourceJob.id,
      reason: createForm.backjobReason.trim() || "Warranty / service return",
      warrantyDays: normalizeWarrantyDays(backjobWarranty.warrantyDays),
      warrantyExpiresAt: backjobWarranty.warrantyExpiresAt ? new Date(backjobWarranty.warrantyExpiresAt).toISOString() : null,
      newWarrantyDays: configuredWarrantyDays,
    } : null

    // Compose formatted text for standard DB fields
    const deviceDescription = createForm.brandModel
      ? `${createForm.unitType}: ${createForm.brandModel}`
      : createForm.deviceDescription || createForm.unitType

    const accessoriesList = [
      ...createForm.receivedAccessories,
      createForm.otherAccessories ? `Other: ${createForm.otherAccessories}` : "",
    ].filter(Boolean).join(", ")
    const accessoriesReceived = accessoriesList || createForm.accessoriesReceived

    const conditionsList = [
      ...createForm.physicalConditions,
      createForm.otherConditionNotes ? `Other: ${createForm.otherConditionNotes}` : "",
    ].filter(Boolean).join(", ")
    const receivingRemarks = conditionsList || createForm.receivingRemarks

    const problemDescription = createForm.intakeType === "DIAGNOSTIC"
      ? [
          createForm.problemDescription,
          createForm.whenProblemStarted ? `(Started: ${createForm.whenProblemStarted})` : "",
          createForm.checkedByOtherShop === "Yes" ? `[Prev shop check: Yes - ${createForm.otherShopsList || "Unknown"}]` : "",
        ].filter(Boolean).join(" ")
      : createForm.intakeType === "BACKJOB"
        ? [
            createForm.problemDescription || `Backjob / warranty return for ${backjobSourceJob.jobCode}`,
            createForm.backjobReason ? `(Reason: ${createForm.backjobReason})` : "",
          ].filter(Boolean).join(" ")
      : [
          createForm.requestedServices.join(", "),
          createForm.otherRequestedService ? `Custom: ${createForm.otherRequestedService}` : "",
          createForm.problemDescription ? `Notes: ${createForm.problemDescription}` : "",
        ].filter(Boolean).join(" ")

    const partsItems = partsList.map((p, idx) => {
      const pCost = Number(p.costPrice || 0)
      const pMarkup = Number(p.markupAmount || 0)
      const pQty = Number(p.quantity || 1)
      const pType = p.repairType || createForm.repairType || "ORDINARY_REPAIR"
      const pRate = getTechnicianPartsRatePercent(selectedAssignee, pType)
      const pTechFee = Number(((pCost * pRate / 100) * pQty).toFixed(2))

      return {
        id: p.id || `part-${Date.now()}-${idx}`,
        partName: p.partName?.trim() || "Replacement Part",
        unitCost: pCost,
        markupAmount: pMarkup,
        unitPrice: pCost + pMarkup,
        quantity: pQty,
        repairType: pType,
        techRatePercent: pRate,
        partTechFee: pTechFee,
        warrantyDuration: p.warrantyDuration || "REPLACEMENT PART",
      }
    })

    const techPartsFee = partsItems.reduce((acc, p) => acc + p.partTechFee, 0)
    const laborTechRate = getTechnicianRatePercent(selectedAssignee, createForm.repairType)
    const pureLaborTechFee = Number(((serviceRate * laborTechRate) / 100).toFixed(2))
    const totalTechFee = Number((pureLaborTechFee + techPartsFee).toFixed(2))

    const activeLines = (createForm.serviceLines || []).filter(
      (l) => l.title?.trim() || Number(l.rate || 0) > 0 || l.serviceCatalogId
    )
    const taskItems = activeLines.length > 0
      ? activeLines.map((line, idx) => {
          const lineRate = Number(line.rate || 0)
          const lineTechFee = Number(((lineRate * laborTechRate) / 100).toFixed(2))
          return {
            id: `task-${Date.now()}-${idx}`,
            title: line.title?.trim() || createForm.jobTitle.trim() || `Service Labor #${idx + 1}`,
            amount: lineRate,
            technicianId: createForm.assignedTechnicianId,
            technicianName: selectedAssignee?.fullName,
            techFee: lineTechFee,
            warrantyDays: configuredWarrantyDays,
            warrantyDuration: configuredWarrantyDuration,
          }
        })
      : [
          {
            id: `task-${Date.now()}`,
            title: createForm.jobTitle.trim() || "Service Labor",
            amount: serviceRate,
            technicianId: createForm.assignedTechnicianId,
            technicianName: selectedAssignee?.fullName,
            techFee: pureLaborTechFee,
            warrantyDays: configuredWarrantyDays,
            warrantyDuration: configuredWarrantyDuration,
          },
        ]

    // Serialize intake record into serviceNotes with structured header
    const structuredNotes = serializeStructuredNotes({
      intakeRecord,
      backjobRecord,
      tasks: taskItems,
      parts: partsItems,
      freeNotes: createForm.serviceNotes.trim(),
    })

    setIsSaving(true)
    setErrorMessage("")
    try {
      const response = await createServiceJob({
        ...(branchId ? { branchId } : {}),
        receivedAt: createForm.receivedAt || undefined,
        jobTitle: createForm.jobTitle.trim(),
        customerId: createForm.customerId || undefined,
        customerNameSnapshot: !createForm.customerId ? createForm.customerNameSnapshot.trim() || undefined : undefined,
        customerContactSnapshot: !createForm.customerId ? createForm.customerContactSnapshot.trim() || undefined : undefined,
        assignedTechnicianId: createForm.assignedTechnicianId || undefined,
        deviceDescription: deviceDescription.trim() || undefined,
        serialNumber: createForm.serialNumber.trim() || undefined,
        problemDescription: (problemDescription || createForm.problemDescription).trim() || undefined,
        accessoriesReceived: (accessoriesReceived || createForm.accessoriesReceived).trim() || undefined,
        receivingRemarks: (receivingRemarks || createForm.receivingRemarks).trim() || undefined,
        diagnosis: createForm.diagnosis.trim() || undefined,
        serviceNotes: structuredNotes.trim() || undefined,
        repairType: createForm.repairType,
        baseServiceCharge,
        markupPercent,
        estimatedServiceCharge: finalServiceCharge,
        finalServiceCharge: finalServiceCharge,
        serviceRate,
        technicianFee: totalTechFee,
        partsCost: totalPartsCost,
        partsMarkup: totalPartsMarkup,
        isQuickService: createForm.isQuickService,
        warrantyDays: configuredWarrantyDays,
        ...(isBackjob && backjobSourceJob ? {
          isBackjob: true,
          parentJobCode: backjobSourceJob.jobCode,
          parentJobId: backjobSourceJob.id,
          warrantyDays: configuredWarrantyDays,
          originalWarrantyDays: normalizeWarrantyDays(backjobWarranty.warrantyDays),
          warrantyExpiresAt: backjobWarranty.warrantyExpiresAt ? new Date(backjobWarranty.warrantyExpiresAt).toISOString() : undefined,
          backjobReason: createForm.backjobReason.trim() || undefined,
        } : {}),
      })
      const created = response?.data
      setCreateForm(EMPTY_CREATE)
      setBackjobSearch("")
      setShowCreate(false)
      if (user?.id && branchId) {
        clearFormDraft(`service_create_draft_${user.id}_${branchId}`)
      }
      setNotice(`${created?.jobCode || "Job order"} received.`)
      setPage(1)
      await loadJobs()

      // Prompt Print Center directly
      if (created) {
        setSelectedJob(created)
        setPrintPreviewState({
          isOpen: true,
          defaultDoc: "RECEIPT",
          isBlank: false,
          job: created,
        })
      }
    } catch (error) {
      setErrorMessage(apiError(error, "Could not create job order."))
    } finally {
      setIsSaving(false)
    }
  }

  const handleSaveWorkshopTasks = async (updatedTasks, updatedParts, laborTotal) => {
    if (!selectedJob || isSaving) return
    setIsSaving(true)
    setErrorMessage("")
    try {
      const intakeRecord = extractIntakeRecord(selectedJob)
      const existingPosTags = (selectedJob.serviceNotes || "").match(/\[BILLED IN POS:[^\]]*\]/gi) || []
      const billedInPosTag = existingPosTags.join("\n")
      const pullOutMatch = (selectedJob.serviceNotes || "").match(/\[CLIENT PULL-OUT\]:[^\n]*/i)
      const clientPullOutTag = pullOutMatch ? pullOutMatch[0] : ""

      const cleanFreeNotes = (selectedJob.serviceNotes || "")
        .replace(/\[INTAKE_RECORD_V1\]:[\s\S]*?(\n\n|$)/g, "")
        .replace(/\[SERVICE_TASKS_V1\]:[\s\S]*?(\n\n|$)/g, "")
        .replace(/\[SERVICE_PARTS_V1\]:[\s\S]*?(\n\n|$)/g, "")
        .trim()

      const newServiceNotes = serializeStructuredNotes({
        intakeRecord,
        backjobRecord: extractBackjobRecord(selectedJob).isBackjob ? extractBackjobRecord(selectedJob) : null,
        tasks: updatedTasks,
        parts: updatedParts,
        billedInPosTag,
        clientPullOutTag,
        freeNotes: cleanFreeNotes,
      })

      const primaryTechId = updatedTasks.find((t) => t.technicianId)?.technicianId

      await updateServiceJobStatus(selectedJob.id, {
        baseServiceCharge: laborTotal,
        finalServiceCharge: laborTotal,
        serviceNotes: newServiceNotes,
        ...(primaryTechId ? { serviceDoneById: primaryTechId } : {}),
      })

      setNotice(`Workshop tasks and pricing saved for ${selectedJob.jobCode}. Total: ${money(laborTotal)}`)
      await Promise.all([reloadSelected(selectedJob.id), loadJobs()])
    } catch (error) {
      setErrorMessage(apiError(error, "Could not save workshop tasks."))
    } finally {
      setIsSaving(false)
    }
  }

  const handleWorkshopStatusChange = async (nextStatus) => {
    if (!selectedJob || isSaving) return
    setIsSaving(true)
    setErrorMessage("")
    try {
      const currentTasks = extractServiceTasks(selectedJob)
      const primaryTechId = currentTasks.find((t) => t.technicianId)?.technicianId

      const defaultDoneBy =
        selectedJob.serviceDoneById ||
        primaryTechId ||
        selectedJob.assignedTechnicianId ||
        user?.id

      await updateServiceJobStatus(selectedJob.id, {
        status: nextStatus,
        repairType: selectedJob.repairType || "ORDINARY_REPAIR",
        ...(nextStatus === "READY_FOR_RELEASE" ? { serviceDoneById: defaultDoneBy } : {}),
      })

      const statusMessages = {
        IN_PROGRESS: `Job Order ${selectedJob.jobCode} approved by customer. Work is now in progress!`,
        READY_FOR_RELEASE: `Job Order ${selectedJob.jobCode} marked ready for Cashier release at POS!`,
      }
      setNotice(statusMessages[nextStatus] || `Job Order ${selectedJob.jobCode} updated to ${friendly(nextStatus)}.`)
      await Promise.all([reloadSelected(selectedJob.id), loadJobs()])
    } catch (error) {
      setErrorMessage(apiError(error, `Could not change status to ${friendly(nextStatus)}.`))
    } finally {
      setIsSaving(false)
    }
  }

  const beginLifecycleAction = (status) => {
    const existingPerformerId =
      selectedJob?.serviceDoneById || selectedJob?.serviceDoneBy?.id || ""
    const isPullOut = status === "CANCELLED"
    setActionStatus(status)
    setActionForm({
      diagnosis: cleanUserNotes(selectedJob?.diagnosis || ""),
      serviceNotes: cleanUserNotes(selectedJob?.serviceNotes || ""),
      cancellationReason: isPullOut
        ? "Client pull-out / Unit unrepairable (Client opted for pull-out without repair)."
        : "",
      repairType: selectedJob?.repairType || "",
      serviceDoneById:
        user?.role === "TECHNICIAN" && existingPerformerId !== user.id
          ? ""
          : existingPerformerId,
      baseServiceCharge: String(
        selectedJob?.baseServiceCharge ?? selectedJob?.estimatedServiceCharge ?? "",
      ),
      markupPercent: String(selectedJob?.markupPercent ?? ""),
    })
  }

  const submitLifecycleAction = async (event) => {
    event.preventDefault()
    if (!selectedJob || !actionStatus || isSaving) return
    const isReadyAction = actionStatus === "READY_FOR_RELEASE"
    const repairType = selectedJob.repairType || actionForm.repairType
    const selectedPerformer = technicians.find(
      (technician) => technician.id === actionForm.serviceDoneById,
    )

    if (actionStatus !== "CANCELLED" && !repairType) {
      setErrorMessage("Select the repair category before continuing this legacy job order.")
      return
    }

    if (isReadyAction && !actionForm.serviceDoneById) {
      setErrorMessage("Service Done By is required before the job can be marked ready for release.")
      return
    }
    if (
      isReadyAction &&
      (!selectedPerformer ||
        !isEligibleForRepairType(selectedPerformer, repairType))
    ) {
      setErrorMessage("Choose an eligible Service Done By performer for this repair category.")
      return
    }
    if (isReadyAction && !isValidBaseServiceCharge(actionForm.baseServiceCharge)) {
      setErrorMessage("Base service charge must be a valid non-negative amount.")
      return
    }
    if (isReadyAction && !isValidMarkup(actionForm.markupPercent)) {
      setErrorMessage("Markup must be at least 0% and less than 100%.")
      return
    }

    setIsSaving(true)
    setErrorMessage("")
    try {
      const intakeRecord = extractIntakeRecord(selectedJob)
      const tasks = extractServiceTasks(selectedJob)
      const parts = extractServiceParts(selectedJob)
      const posMatches = (selectedJob.serviceNotes || "").match(/\[BILLED IN POS:[^\]]*\]/gi) || []
      const billedInPosTag = posMatches.join("\n")
      const clientPullOutTag = actionStatus === "CANCELLED"
        ? "[CLIENT PULL-OUT]: Unit released unrepaired / pulled out by client."
        : ""

      const finalServiceNotes = serializeStructuredNotes({
        intakeRecord,
        backjobRecord: extractBackjobRecord(selectedJob).isBackjob ? extractBackjobRecord(selectedJob) : null,
        tasks,
        parts,
        billedInPosTag,
        clientPullOutTag,
        freeNotes: actionForm.serviceNotes,
      })

      await updateServiceJobStatus(selectedJob.id, {
        status: actionStatus,
        diagnosis: actionForm.diagnosis.trim() || undefined,
        serviceNotes: finalServiceNotes || undefined,
        ...(actionStatus === "CANCELLED" ? { cancellationReason: actionForm.cancellationReason.trim() } : {}),
        ...(repairType && actionStatus !== "CANCELLED" ? { repairType } : {}),
        ...(isReadyAction
          ? {
              serviceDoneById: actionForm.serviceDoneById,
              baseServiceCharge: Number(actionForm.baseServiceCharge || 0),
              markupPercent: normalizedMarkup(actionForm.markupPercent),
            }
          : {}),
      })
      setActionStatus("")
      setNotice(
        actionStatus === "CANCELLED"
          ? `${selectedJob.jobCode} released as client pull-out / unit unrepairable.`
          : `${selectedJob.jobCode} moved to ${friendly(actionStatus)}.`
      )
      await Promise.all([reloadSelected(selectedJob.id), loadJobs()])
    } catch (error) {
      setErrorMessage(apiError(error, "Could not update the job order status."))
    } finally {
      setIsSaving(false)
    }
  }

  const openAssignment = () => {
    setAssignmentId(selectedJob?.assignedTechnicianId || "")
    setShowAssignment(true)
  }

  const submitAssignment = async (event) => {
    event.preventDefault()
    if (!selectedJob || isSaving) return
    const selectedAssignee = technicians.find(
      (technician) => technician.id === assignmentId,
    )
    if (
      assignmentId &&
      (!selectedAssignee ||
        !isEligibleForRepairType(
          selectedAssignee,
          selectedJob.repairType || "ORDINARY_REPAIR",
        ))
    ) {
      setErrorMessage("Choose an eligible technician for this repair category.")
      return
    }
    setIsSaving(true)
    setErrorMessage("")
    try {
      await updateServiceJobAssignment(selectedJob.id, {
        assignedTechnicianId: assignmentId || null,
      })
      setShowAssignment(false)
      setNotice(`Assignment updated for ${selectedJob.jobCode}.`)
      await Promise.all([reloadSelected(selectedJob.id), loadJobs()])
    } catch (error) {
      setErrorMessage(apiError(error, "Could not update the technician assignment."))
    } finally {
      setIsSaving(false)
    }
  }

  const claimUnassignedJob = async () => {
    if (!selectedJob || isSaving) return
    setIsSaving(true)
    setErrorMessage("")
    try {
      await updateServiceJobAssignment(selectedJob.id, { assignedTechnicianId: user.id })
      setNotice(`${selectedJob.jobCode} assigned to you.`)
      await Promise.all([reloadSelected(selectedJob.id), loadJobs()])
    } catch (error) {
      setErrorMessage(apiError(error, "Could not claim this job order."))
    } finally {
      setIsSaving(false)
    }
  }

  const handleCompleteRelease = async (targetJob) => {
    const job = targetJob || selectedJob
    if (!job || isSaving) return

    // Strict guard: Job orders with remaining balance CANNOT be released as completed (only client pull-out is permitted)
    const { remainingBalance } = getEffectiveJobPaymentState(job)
    if (remainingBalance > 0) {
      setErrorMessage(
        `Cannot release: Job Order #${job.jobCode} still has an unpaid balance of ₱${remainingBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}. Full payment is required before completing release, unless released as Client Pull-Out / Unit Unrepairable.`
      )
      return
    }

    setIsSaving(true)
    setErrorMessage("")
    try {
      const finalPrice = Number(job.finalServiceCharge ?? job.baseServiceCharge ?? 0)
      const tasks = extractServiceTasks(job)
      const parts = extractServiceParts(job)
      const partsCost = parts.reduce((sum, p) => sum + (Number(p.unitCost || 0) * Number(p.quantity || 1)), 0)
      const partsMarkup = parts.reduce((sum, p) => sum + (Number(p.markupAmount || 0) * Number(p.quantity || 1)), 0)
      const partsSum = parts.reduce((sum, p) => sum + (Number(p.unitPrice || 0) * Number(p.quantity || 1)), 0)

      const tasksSum = tasks.reduce((sum, t) => sum + Number(t.amount || 0), 0)
      const serviceRate = tasksSum > 0 ? tasksSum : Math.max(0, finalPrice - partsSum)

      const predefinedTechFee = tasks.reduce((sum, t) => sum + Number(t.techFee || 0), 0)
      let technicianFee = predefinedTechFee
      const taskTech = tasks.find((t) => t.technicianId)
      const primaryTechId =
        job.serviceDoneById ||
        taskTech?.technicianId ||
        job.assignedTechnicianId ||
        technicians.find((t) => t.role === "TECHNICIAN")?.id ||
        technicians[0]?.id ||
        user?.id

      if (technicianFee === 0 && serviceRate > 0) {
        const tech = technicians.find((t) => t.id === primaryTechId) || job.serviceDoneBy || job.assignedTechnician
        const techRate = getTechnicianRatePercent(tech, job.repairType)
        if (techRate > 0) {
          technicianFee = Number(((serviceRate * techRate) / 100).toFixed(2))
        }
      }

      const invoiceMatch = job.serviceNotes?.match(/\[BILLED IN POS:\s*Invoice\s*([^\]]+)\]/)?.[1]
      const releaseNotes = invoiceMatch
        ? `Settled in POS cashiering (Invoice #${invoiceMatch}) & released to customer.`
        : (job.releaseNotes || "Settled in POS cashiering & released to customer.")

      await releaseServiceJob(job.id, {
        releaseOutcome: "SERVICE_COMPLETED",
        repairType: job.repairType || "ORDINARY_REPAIR",
        baseServiceCharge: partsCost + serviceRate > 0 ? partsCost + serviceRate : finalPrice,
        finalServiceCharge: finalPrice,
        markupPercent: 0,
        serviceRate,
        partsCost,
        partsMarkup,
        technicianFee,
        ...(primaryTechId ? { serviceDoneById: primaryTechId } : {}),
        releaseNotes,
      })
      setNotice(`Job Order ${job.jobCode} marked COMPLETED & released to customer.`)
      await Promise.all([reloadSelected(job.id), loadJobs()])
    } catch (err) {
      setErrorMessage(apiError(err, "Could not mark job order as released."))
    } finally {
      setIsSaving(false)
    }
  }

  const handleReleaseToCashier = async (targetJob) => {
    const job = targetJob || selectedJob
    if (!job || isSaving) return

    if (job.status === "READY_FOR_RELEASE") {
      const { remainingBalance, isBilledInPos } = getEffectiveJobPaymentState(job)
      if (isBilledInPos && remainingBalance <= 0) {
        await handleCompleteRelease(job)
        return
      }
      sendToPosCashiering(job)
      return
    }

    await handleWorkshopStatusChange("READY_FOR_RELEASE")
  }

  const openPayment = () => {
    setPaymentForm({
      arrangement: "CASH",
      settlementMethod: "CASH",
      amount: String(selectedJob?.remainingBalance || ""),
      paidAt: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }),
      referenceNo: "",
      remarks: "",
      providerReferenceNo: "",
      term: "MONTH_3",
      dueDay: "",
      firstDueDate: "",
      receivableRemarks: "",
    })
    setShowPayment(true)
  }

  const submitPayment = async (event) => {
    event.preventDefault()
    if (!selectedJob || isSaving) return
    setIsSaving(true)
    setErrorMessage("")
    try {
      const isReceivable = RECEIVABLE_PROVIDER_VALUES.has(
        paymentForm.arrangement,
      )
      const amount = Number(paymentForm.amount || 0)
      const settlementPayload = {
        paymentMethod:
          amount > 0
            ? isReceivable
              ? paymentForm.settlementMethod
              : paymentForm.arrangement
            : undefined,
        amount,
        paidAt: paymentForm.paidAt || undefined,
        referenceNo: paymentForm.referenceNo.trim() || undefined,
        remarks: paymentForm.remarks.trim() || undefined,
        receivable: isReceivable
          ? {
              provider: paymentForm.arrangement,
              providerReferenceNo:
                paymentForm.providerReferenceNo.trim() || undefined,
              ...(["IN_HOUSE_INSTALLMENT", "CREDIT_CARD"].includes(paymentForm.arrangement)
                ? {
                    term: paymentForm.term,
                    dueDay:
                      paymentForm.dueDay === ""
                        ? undefined
                        : Number(paymentForm.dueDay),
                    firstDueDate: paymentForm.firstDueDate
                      ? new Date(
                          `${paymentForm.firstDueDate}T00:00:00+08:00`,
                        ).toISOString()
                      : undefined,
                  }
                : {}),
              remarks: paymentForm.receivableRemarks.trim() || undefined,
            }
          : undefined,
      }
      const requestSignature = JSON.stringify({
        serviceJobId: selectedJob.id,
        ...settlementPayload,
      })

      if (paymentRequestRef.current.signature !== requestSignature) {
        paymentRequestRef.current = {
          signature: requestSignature,
          key: generateUUID(),
        }
      }

      await createServicePayment(selectedJob.id, {
        ...settlementPayload,
        idempotencyKey: paymentRequestRef.current.key,
      })
      setShowPayment(false)
      paymentRequestRef.current = { signature: "", key: "" }
      setNotice(`Settlement posted for ${selectedJob.jobCode}.`)
      await Promise.all([reloadSelected(selectedJob.id), loadJobs()])
    } catch (error) {
      setErrorMessage(apiError(error, "Could not post the service payment."))
    } finally {
      setIsSaving(false)
    }
  }

  const reversePayment = async (payment) => {
    const cancellationReason = window.prompt(
      `Reason for cancelling ${payment.paymentCode}?`,
    )
    if (!cancellationReason?.trim() || isSaving) return

    setIsSaving(true)
    setErrorMessage("")
    try {
      await cancelServicePayment(payment.id, {
        cancellationReason: cancellationReason.trim(),
      })
      setNotice(`${payment.paymentCode} cancelled with its linked cash event where applicable.`)
      await Promise.all([reloadSelected(selectedJob.id), loadJobs()])
    } catch (error) {
      setErrorMessage(apiError(error, "Could not cancel the service payment."))
    } finally {
      setIsSaving(false)
    }
  }

  const totals = useMemo(
    () => ({
      open: jobs.filter((job) => ACTIVE_STATUSES.has(job.status)).length,
      quick: jobs.filter((job) => job.isQuickService).length,
      ready: jobs.filter((job) => job.status === "READY_FOR_RELEASE").length,
      released: jobs.filter((job) => job.releasedAt).length,
    }),
    [jobs],
  )
  const totalPages = Math.max(1, meta.totalPages || 1)
  const selectedIsActive = selectedJob && ACTIVE_STATUSES.has(selectedJob.status)
  const selectedTechnicianId =
    selectedJob?.assignedTechnicianId || selectedJob?.assignedTechnician?.id
  const actionableRepairTypes = REPAIR_TYPES
  const technicianOptionsFor = () => technicians
  const createTechnicianOptions = technicianOptionsFor()
  const selectedRepairType = selectedJob?.repairType || ""
  const actionRepairType = selectedRepairType || actionForm.repairType
  const assignmentTechnicianOptions = technicianOptionsFor()
  const actionPerformerOptions = technicianOptionsFor()
  const technicianCanHandleSelectedRepair = true
  const canActOnSelected = canUpdateLifecycle && selectedIsActive
  const canSelfClaim =
    selectedIsActive && !selectedTechnicianId
  const canOpenAssignment =
    canManageAssignment && selectedIsActive
  const canPaySelected =
    canCollectPayment &&
    !selectedJob?.creditAccount &&
    Number(selectedJob?.remainingBalance || 0) > 0 &&
    (selectedJob?.status === "COMPLETED" || Boolean(selectedJob?.releasedAt))
  const selectedJobWarranty = selectedJob ? extractJobWarranty(selectedJob) : { warrantyDays: 0, warrantyExpiresAt: null, isUnderWarranty: false, daysRemaining: 0 }
  const selectedJobBackjob = selectedJob ? extractBackjobRecord(selectedJob) : { isBackjob: false, originalJobCode: null, originalJobId: null, reason: "", warrantyDays: 0, warrantyExpiresAt: null }
  const selectedJobPayment = selectedJob ? getEffectiveJobPaymentState(selectedJob) : { paymentState: "UNPAID", remainingBalance: 0, collectedAmount: 0, isBilledInPos: false, posInvoiceCode: null, posBilledAmount: 0 }

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-2xs">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                Operations
              </span>
            </div>
            <h1 className="mt-1.5 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Services &amp; Job Orders
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 max-w-2xl">
              Receive repairs, track technician labor, configure warranties, and process clean backjob returns with audit logs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 transition cursor-pointer"
              disabled={isLoading}
              onClick={refresh}
              type="button"
            >
              <RefreshCw className={isLoading ? "animate-spin" : ""} size={14} /> Refresh
            </button>
            <ExportExcelButton
              count={meta?.total || jobs.length}
              isExporting={isExporting}
              onClick={handleExportServicesExcel}
              onPrint={handlePrintServicesPdf}
            />
            <button
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 transition cursor-pointer"
              onClick={() => setPrintPreviewState({ isOpen: true, defaultDoc: "DIAGNOSTIC", isBlank: true, job: null })}
              title="Print blank diagnostic intake form for customer"
              type="button"
            >
              <Printer size={13} /> Print Blank Diagnostic
            </button>
            <button
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 transition cursor-pointer"
              onClick={() => setPrintPreviewState({ isOpen: true, defaultDoc: "MAINTENANCE", isBlank: true, job: null })}
              title="Print blank maintenance & upgrade form for customer"
              type="button"
            >
              <Printer size={13} /> Print Blank Maintenance
            </button>
            {canCreate ? (
              <button
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--color-maroon)] px-3.5 text-xs font-bold text-white shadow-2xs hover:bg-[#6b0810] transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                disabled={user?.role === "SUPER_OWNER" && !branchId}
                onClick={() => setShowCreate(true)}
                type="button"
              >
                <Plus size={15} /> New Job Order
              </button>
            ) : null}
          </div>
        </div>

        {/* Top-Level View Switcher (Workshop vs Reports & Detailed Audit) */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="inline-flex p-1 bg-slate-100/80 rounded-xl border border-slate-200/60">
            <button
              type="button"
              onClick={() => setServicesViewMode("WORKSHOP")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                servicesViewMode === "WORKSHOP"
                  ? "bg-white text-slate-900 shadow-2xs font-bold"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Wrench size={13} />
              Workshop &amp; Workbench
            </button>
            <button
              type="button"
              onClick={() => setServicesViewMode("REPORTS")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                servicesViewMode === "REPORTS"
                  ? "bg-white text-slate-900 shadow-2xs font-bold"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <BarChart3 size={13} />
              Reports &amp; Detailed Audit
            </button>
          </div>
        </div>

        {servicesViewMode === "WORKSHOP" && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["Open on this page", totals.open, Clock3],
              ["Quick services", totals.quick, Zap],
              ["Ready for release", totals.ready, CheckCircle2],
              ["Released", totals.released, UserRoundCheck],
            ].map(([label, value, Icon]) => (
              <div
                className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-2xs flex items-center justify-between gap-3"
                key={label}
              >
                <div>
                  <p className="text-[11px] font-medium text-slate-500">{label}</p>
                  <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900 font-mono">{value}</p>
                </div>
                <div className="size-9 rounded-lg bg-slate-50 border border-slate-100 grid place-items-center text-[var(--color-maroon)] shrink-0">
                  <Icon size={16} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {notice ? (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-50/80 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <span>{notice}</span><button onClick={() => setNotice("")} type="button"><X size={14} /></button>
        </div>
      ) : null}
      {errorMessage ? (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/25 bg-rose-50/80 px-4 py-2.5 text-xs font-medium text-rose-800">
          <CircleAlert className="mt-0.5 shrink-0" size={15} /><span>{errorMessage}</span>
        </div>
      ) : null}

      {servicesViewMode === "REPORTS" ? (
        <ServicesReportView
          branchId={branchId}
          selectedBranch={selectedBranch}
          user={user}
          technicians={technicians}
          serviceCatalog={serviceCatalog}
          servicePartsCatalog={servicePartsCatalog}
          getServiceJobsApi={getServiceJobs}
          onOpenDetail={openDetail}
          onSendToPos={sendToPosCashiering}
          onPrint={(job) => setPrintPreviewState({ isOpen: true, defaultDoc: "RECEIPT", isBlank: false, job })}
        />
      ) : (
        <section className="rounded-xl border border-slate-200/90 bg-white p-3 sm:p-4 shadow-2xs">
          <div className="grid gap-2.5 lg:grid-cols-[minmax(0,1fr)_180px_200px_auto]">
            <label className="relative">
              <Search className="absolute left-3 top-2.5 text-slate-400" size={15} />
              <input
                aria-label="Search job orders"
                className="w-full h-9 rounded-lg border border-slate-200 bg-white text-slate-900 py-1.5 pl-9 pr-3 text-xs outline-none focus:border-[var(--color-maroon)] focus:ring-1 focus:ring-[var(--color-maroon)]/20 transition"
                onChange={(event) => { setSearch(event.target.value); setPage(1) }}
                placeholder="Search JO code, customer, device, serial, or title..."
                value={search}
              />
            </label>
            <select
              aria-label="Filter service status"
              className="h-9 rounded-lg border border-slate-200 bg-white text-slate-800 px-3 text-xs font-medium outline-none focus:border-[var(--color-maroon)] transition"
              onChange={(event) => { setStatusFilter(event.target.value); setPage(1) }}
              value={statusFilter}
            >
              <option value="">All statuses</option>
              {STATUSES.map((status) => <option key={status} value={status}>{friendly(status)}</option>)}
            </select>
            <select
              aria-label="Filter repair category"
              className="h-9 rounded-lg border border-slate-200 bg-white text-slate-800 px-3 text-xs font-medium outline-none focus:border-[var(--color-maroon)] transition"
              onChange={(event) => { setRepairTypeFilter(event.target.value); setPage(1) }}
              value={repairTypeFilter}
            >
              <option value="">All repair categories</option>
              {REPAIR_TYPES.map((repairType) => <option key={repairType.value} value={repairType.value}>{repairType.label}</option>)}
            </select>
            <label className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/50 px-3 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-100/50 transition">
              <input checked={quickOnly} onChange={(event) => { setQuickOnly(event.target.checked); setPage(1) }} type="checkbox" className="rounded text-[var(--color-maroon)]" /> Quick only
            </label>
          </div>

          {isLoading ? (
            <div className="grid min-h-64 place-items-center"><LoaderCircle className="animate-spin text-[var(--color-maroon)]" size={32} /></div>
          ) : jobs.length === 0 ? (
            <div className="grid min-h-64 place-items-center text-center">
              <div><Wrench className="mx-auto text-[var(--color-muted)]" size={38} /><p className="mt-3 font-black text-[var(--color-text-strong)]">No job orders found</p><p className="mt-1 text-sm text-[var(--color-muted)]">Adjust the filters or receive a new service.</p></div>
            </div>
          ) : (
            <div className="mt-4 grid gap-3.5 lg:grid-cols-2">
              {jobs.map((job) => {
                const customerName = job.customerNameSnapshot || job.customer?.fullName || "Walk-in Customer"
                const techName = job.assignedTechnician ? technicianLabel(job.assignedTechnician) : "Unassigned"

                return (
                  <button
                    className="rounded-xl border border-slate-200/90 bg-white p-3.5 sm:p-4 text-left transition hover:border-[var(--color-maroon)]/40 hover:shadow-xs group flex flex-col justify-between gap-3 shadow-2xs cursor-pointer"
                    key={job.id}
                    onClick={() => openDetail(job)}
                    type="button"
                  >
                    <div className="w-full space-y-2.5">
                      {/* Top Row: JO Code, Badges, Status */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-black text-[var(--color-maroon)] bg-[var(--color-maroon)]/10 px-2 py-0.5 rounded-md">
                            {job.jobCode}
                          </span>
                          {job.isQuickService ? (
                            <span className="rounded-md bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 text-[10px] font-black text-amber-800 dark:text-amber-300">
                              ⚡ QUICK
                            </span>
                          ) : null}
                          <span className="rounded-md bg-[var(--color-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--color-text-strong)]">
                            {friendly(job.repairType)}
                          </span>
                        </div>
                        <StatusBadge status={job.status} />
                      </div>

                      {/* Middle: Title & Device Excerpt */}
                      <div>
                        <h3 className="font-black text-sm text-[var(--color-text-strong)] group-hover:text-[var(--color-maroon)] transition-colors truncate">
                          {job.jobTitle}
                        </h3>
                        <p className="mt-1 line-clamp-2 text-xs text-[var(--color-muted)] leading-relaxed">
                          {job.deviceDescription || job.problemDescription || "No device details supplied."}
                        </p>
                      </div>
                    </div>

                    {/* Bottom Row: Customer, Tech, Received Date, Final Price */}
                    <div className="w-full pt-2.5 border-t border-[var(--color-border)]/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-bold text-[var(--color-text-strong)] truncate">
                          {customerName}
                        </p>
                        <p className="text-[11px] text-[var(--color-muted)] truncate">
                          Tech: <strong className="text-slate-700 dark:text-slate-300">{techName}</strong>
                        </p>
                      </div>

                      <div className="text-right space-y-0.5">
                        <p className="font-mono font-black text-sm text-[var(--color-text-strong)]">
                          {money(Number(job.finalServiceCharge || job.baseServiceCharge || 0))}
                        </p>
                        {(() => {
                          const { paymentState: effectivePaymentState, remainingBalance: effectiveBalance, isBilledInPos, posInvoiceCode } = getEffectiveJobPaymentState(job)
                          return (
                            <div className="flex items-center justify-end gap-1.5">
                              {isBilledInPos ? (
                                <span className="inline-flex items-center gap-1 rounded bg-emerald-100 dark:bg-emerald-950/40 px-1.5 py-0.2 text-[10px] font-black text-emerald-800 dark:text-emerald-300">
                                  <CheckCircle2 size={10} /> POS {posInvoiceCode ? `#${posInvoiceCode}` : "BILLED"}
                                </span>
                              ) : effectivePaymentState === "PAID" ? (
                                <span className="rounded bg-emerald-100 dark:bg-emerald-950/40 px-1.5 py-0.2 text-[10px] font-black text-emerald-800 dark:text-emerald-300">
                                  PAID
                                </span>
                              ) : effectiveBalance > 0 ? (
                                <span className="rounded bg-rose-100 dark:bg-rose-950/40 px-1.5 py-0.2 text-[10px] font-black text-rose-800 dark:text-rose-300">
                                  BAL {money(effectiveBalance)}
                                </span>
                              ) : (
                                <span className="text-[10px] text-[var(--color-muted)]">
                                  {friendly(effectivePaymentState)}
                                </span>
                              )}
                            </div>
                          )
                        })()}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}

          <div className="mt-5 flex items-center justify-between border-t border-[var(--color-border)] pt-4">
            <p className="text-xs font-bold text-[var(--color-muted)]">{meta.total || 0} job order{meta.total === 1 ? "" : "s"}</p>
            <div className="flex items-center gap-2">
              <button aria-label="Previous page" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-2 text-[var(--color-text-strong)] disabled:opacity-40" disabled={page <= 1 || isLoading} onClick={() => setPage((value) => value - 1)} type="button"><ChevronLeft size={17} /></button>
              <span className="text-xs font-black text-[var(--color-text-strong)]">{page} / {totalPages}</span>
              <button aria-label="Next page" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-2 text-[var(--color-text-strong)] disabled:opacity-40" disabled={page >= totalPages || isLoading} onClick={() => setPage((value) => value + 1)} type="button"><ChevronRight size={17} /></button>
            </div>
          </div>
        </section>
      )}

      {showCreate ? (
        <Modal onClose={handleCloseCreateModal} title="Receive service / create Job Order" width="max-w-4xl">
          <form onSubmit={submitCreate}>
            <div className="max-h-[76vh] space-y-5 overflow-y-auto p-5 sm:p-6">
              {/* Quick Blank Print Banner for Customer */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-500/30 bg-sky-500/10 p-3.5 text-xs text-sky-900 dark:text-sky-200">
                <div className="flex items-center gap-2">
                  <Printer size={16} className="shrink-0 text-sky-700 dark:text-sky-300" />
                  <span><strong>Customer waiting at counter?</strong> Print a blank A4 sheet for them to fill out with pen on a clipboard first.</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 px-3 py-1.5 text-xs font-bold text-white shadow transition cursor-pointer"
                    onClick={() => setPrintPreviewState({
                      isOpen: true,
                      defaultDoc: "DIAGNOSTIC",
                      isBlank: true,
                      job: null,
                    })}
                    type="button"
                  >
                    <Printer size={13} /> Print Blank Diagnostic
                  </button>
                  <button
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-600 bg-white dark:bg-slate-800 text-sky-900 dark:text-sky-100 hover:bg-sky-50 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-bold shadow-2xs transition cursor-pointer"
                    onClick={() => setPrintPreviewState({
                      isOpen: true,
                      defaultDoc: "MAINTENANCE",
                      isBlank: true,
                      job: null,
                    })}
                    type="button"
                  >
                    <Printer size={13} /> Print Blank Maintenance
                  </button>
                </div>
              </div>

              {/* Intake Mode Switcher */}
              <div className="flex rounded-2xl bg-[var(--color-soft)] p-1.5 border border-[var(--color-border)]">
                <button
                  className={`flex-1 rounded-xl py-2 text-xs font-black transition ${createForm.intakeType === "DIAGNOSTIC" ? "bg-[var(--color-maroon)] text-white shadow-sm" : "text-[var(--color-text-strong)] hover:bg-black/5"}`}
                  onClick={() => setCreateForm((f) => ({ ...f, intakeType: "DIAGNOSTIC", repairType: "BOARD_LEVEL_REPAIR" }))}
                  type="button"
                >
                  Diagnostic & Repair Intake
                </button>
                <button
                  className={`flex-1 rounded-xl py-2 text-xs font-black transition ${createForm.intakeType === "MAINTENANCE" ? "bg-[var(--color-maroon)] text-white shadow-sm" : "text-[var(--color-text-strong)] hover:bg-black/5"}`}
                  onClick={() => setCreateForm((f) => ({ ...f, intakeType: "MAINTENANCE", repairType: "ORDINARY_REPAIR" }))}
                  type="button"
                >
                  Maintenance, Upgrade & Cleaning Intake
                </button>
                <button
                  className={`flex-1 rounded-xl py-2 text-xs font-black transition ${createForm.intakeType === "BACKJOB" ? "bg-[var(--color-maroon)] text-white shadow-sm" : "text-[var(--color-text-strong)] hover:bg-black/5"}`}
                  onClick={() => {
                    if (selectedJob && selectedJob.status === "COMPLETED") {
                      openBackjobIntake(selectedJob)
                      return
                    }
                    setCreateForm((f) => ({ ...f, intakeType: "BACKJOB", repairType: f.repairType || "ORDINARY_REPAIR" }))
                  }}
                  type="button"
                >
                  Backjob / Warranty Return
                </button>
              </div>

              <label className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5">
                <input checked={createForm.isQuickService} className="mt-1" onChange={(event) => setCreateForm((form) => ({ ...form, isQuickService: event.target.checked }))} type="checkbox" />
                <span><strong className="block text-sm text-amber-900 dark:text-amber-200">Quick / same-day service</strong><span className="text-xs text-amber-800 dark:text-amber-300">Skips IN PROGRESS and may move directly from received to service performed.</span></span>
              </label>

              {/* Top Meta: Date Received, Repair Category & Assigned Staff/Technician */}
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Date Received *">
                  <input
                    className={FIELD_CLASS}
                    onChange={(event) =>
                      setCreateForm((form) => ({
                        ...form,
                        receivedAt: event.target.value,
                      }))
                    }
                    required
                    type="date"
                    value={createForm.receivedAt || new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" })}
                  />
                </Field>
                <Field label="Repair category *">
                  <select
                    className={FIELD_CLASS}
                    onChange={(event) => {
                      const repairType = event.target.value
                      setCreateForm((form) => {
                        const selectedTech = technicians.find((t) => t.id === form.assignedTechnicianId)
                        const techRate = getTechnicianRatePercent(selectedTech, repairType)

                        // Clean up any service lines that don't belong to this newly selected repair category
                        const updatedLines = (form.serviceLines || []).map((line) => {
                          if (!line.serviceCatalogId) return line
                          const svc = serviceCatalog.find((s) => s.id === line.serviceCatalogId)
                          if (!svc) return line
                          const isSvcBoard = svc.repairType === "BOARD_LEVEL_REPAIR"
                          const isCategoryBoard = repairType === "BOARD_LEVEL_REPAIR"
                          if (isSvcBoard !== isCategoryBoard) {
                            return { ...line, serviceCatalogId: "", title: "", rate: "" }
                          }
                          return line
                        })

                        const newTotalRate = updatedLines.reduce((acc, l) => acc + Number(l.rate || 0), 0)
                        const newTechFee = techRate > 0 && newTotalRate > 0
                          ? String(Number(((newTotalRate * techRate) / 100).toFixed(2)))
                          : "0"
                        const partsCost = (form.partsList || []).reduce((acc, p) => acc + Number(p.costPrice || 0) * Number(p.quantity || 1), 0)
                        const totalBase = newTotalRate + partsCost

                        return {
                          ...form,
                          repairType,
                          serviceLines: updatedLines,
                          serviceRate: newTotalRate > 0 ? String(newTotalRate) : "",
                          baseServiceCharge: totalBase > 0 ? String(totalBase) : "",
                          technicianFee: newTechFee,
                        }
                      })
                    }}
                    required
                    value={createForm.repairType}
                  >
                    {actionableRepairTypes.map((repairType) => (
                      <option key={repairType.value} value={repairType.value}>
                        {repairType.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <StaffCombobox
                  label="Assigned Technician / Staff *"
                  onChange={(id) =>
                    setCreateForm((form) => {
                      const selectedTech = technicians.find((t) => t.id === id)
                      const techRate = getTechnicianRatePercent(selectedTech, form.repairType)
                      const sRate = Number(form.serviceRate || 0)
                      const newTechFee = techRate > 0 && sRate > 0
                        ? String(Number(((sRate * techRate) / 100).toFixed(2)))
                        : "0"
                      return {
                        ...form,
                        assignedTechnicianId: id,
                        technicianFee: newTechFee,
                      }
                    })
                  }
                  options={createTechnicianOptions}
                  placeholder="Type 1 letter to search technician / staff..."
                  required
                  value={createForm.assignedTechnicianId}
                />
              </div>

              {createForm.intakeType === "BACKJOB" ? (
                <div className="space-y-3.5 rounded-2xl border border-amber-300 dark:border-amber-700/60 bg-amber-50/60 dark:bg-amber-950/20 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 dark:border-amber-800/50 pb-2.5">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-600/10 text-amber-700 dark:text-amber-400">
                        <RotateCcw size={16} />
                      </div>
                      <div>
                        <h4 className="text-xs font-black uppercase tracking-wider text-amber-950 dark:text-amber-200">
                          Backjob &amp; Warranty Verification
                        </h4>
                        <p className="text-[11px] text-amber-800/80 dark:text-amber-400">
                          Select the original completed JO to verify warranty validity and prefill device details
                        </p>
                      </div>
                    </div>
                    {createForm.backjobOriginalJobCode && (
                      <span className="font-mono text-xs font-black px-2.5 py-0.5 rounded-md bg-amber-200/80 dark:bg-amber-900/60 text-amber-950 dark:text-amber-200">
                        {createForm.backjobOriginalJobCode}
                      </span>
                    )}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-[1.2fr_1fr]">
                    <Field label="Search Completed Job Orders">
                      <input
                        className={FIELD_CLASS}
                        onChange={(event) => setBackjobSearch(event.target.value)}
                        placeholder="Search by JO code, customer, device, or serial..."
                        value={backjobSearch}
                      />
                    </Field>
                    <Field label="Select Original Completed Job *">
                      <select
                        className={FIELD_CLASS}
                        onChange={(event) => {
                          const job = completedBackjobJobs.find((item) => item.id === event.target.value)
                          if (job) {
                            setCreateForm(buildBackjobFormFromJob(job))
                            setBackjobSearch(job.jobCode || "")
                          }
                        }}
                        value={createForm.backjobOriginalJobId || ""}
                      >
                        <option value="">— Select completed job —</option>
                        {completedBackjobJobs.map((job) => (
                          <option key={job.id} value={job.id}>
                            {job.jobCode} · {job.customerNameSnapshot || job.customer?.fullName || "Walk-in"} · {job.deviceDescription || job.jobTitle}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>

                  {createForm.backjobOriginalJobCode ? (
                    <div className="space-y-2.5">
                      {createForm.backjobIsUnderWarranty ? (
                        <div className="rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/90 dark:bg-emerald-950/40 p-3 text-xs text-emerald-950 dark:text-emerald-200">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-black text-emerald-800 dark:text-emerald-300">
                              <ShieldCheck size={16} className="text-emerald-600" />
                              ✓ Active Service Warranty Valid ({createForm.backjobDaysRemaining} days remaining)
                            </span>
                            <span className="rounded-md bg-emerald-200/80 dark:bg-emerald-900/60 px-2 py-0.5 font-mono text-[11px] font-black text-emerald-900 dark:text-emerald-200">
                              Free Labor (₱0.00)
                            </span>
                          </div>
                          <p className="mt-1.5 text-[11px] text-emerald-800/90 dark:text-emerald-300">
                            Original job #{createForm.backjobOriginalJobCode} is covered until {createForm.backjobWarrantyExpiresAt ? new Date(createForm.backjobWarrantyExpiresAt).toLocaleDateString("en-PH") : "N/A"}. Labor is complimentary under shop warranty policy.
                          </p>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-white/90 dark:bg-slate-900/90 p-3 text-xs text-amber-950 dark:text-amber-200">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-black text-amber-800 dark:text-amber-300">
                              <AlertCircle size={16} className="text-amber-600" />
                              ⚠️ Warranty Expired / Out-of-Warranty Return
                            </span>
                            <span className="rounded-md bg-amber-100 dark:bg-amber-900/60 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                              Billable or Discretionary Service
                            </span>
                          </div>
                          <p className="mt-1.5 text-[11px] text-amber-800/90 dark:text-amber-300">
                            The original warranty period ({createForm.backjobWarrantyDays ? formatWarrantyDuration(createForm.backjobWarrantyDays) : "0 Days"}) has ended. You may input standard service charge below or adjust based on customer goodwill.
                          </p>
                        </div>
                      )}
                    </div>
                  ) : null}

                  <Field label="Customer Complaint / Backjob Symptom *">
                    <input
                      className={FIELD_CLASS}
                      maxLength="1000"
                      onChange={(event) => setCreateForm((form) => ({ ...form, backjobReason: event.target.value }))}
                      placeholder="e.g. Unit returned: same symptom occurred after 3 days of release (no power / screen flickering)"
                      value={createForm.backjobReason}
                      required
                    />
                  </Field>
                </div>
              ) : null}

              {/* Customer Input & Autocomplete (Same as in POS) */}
              <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-soft)]/50 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-[var(--color-maroon)]">
                    Customer Information
                  </span>
                  {createForm.customerId ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 dark:bg-emerald-900/40 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                      ✓ Linked Existing Customer
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-[var(--color-muted)]">
                      Walk-in / Direct Input
                    </span>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-3 items-start">
                  <div className="relative sm:col-span-1" ref={customerDropdownRef}>
                    <Field label="Customer Name *">
                      <div className="relative">
                        <input
                          ref={customerInputRef}
                          autoComplete="off"
                          className={FIELD_CLASS}
                          maxLength={300}
                          onChange={(e) => {
                            const val = e.target.value.slice(0, 300)
                            setCustomerSearch(val)
                            setIsCustomerDropdownOpen(true)
                            setCreateForm((form) => ({
                              ...form,
                              customerId: "",
                              customerNameSnapshot: val,
                            }))
                          }}
                          onFocus={() => setIsCustomerDropdownOpen(true)}
                          placeholder="e.g. Juan dela Cruz..."
                          value={createForm.customerNameSnapshot}
                        />
                        {createForm.customerNameSnapshot ? (
                          <button
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--color-muted)] hover:bg-gray-200 hover:text-[var(--color-text-strong)]"
                            onClick={() => {
                              setCustomerSearch("")
                              setIsCustomerDropdownOpen(false)
                              setCreateForm((form) => ({
                                ...form,
                                customerId: "",
                                customerNameSnapshot: "",
                                customerContactSnapshot: "",
                                customerAddressSnapshot: "",
                              }))
                            }}
                            title="Clear customer"
                            type="button"
                          >
                            <X size={13} />
                          </button>
                        ) : null}
                      </div>
                    </Field>

                    {/* Floating Autocomplete Dropdown */}
                    {isCustomerDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-white dark:bg-slate-900 shadow-xl">
                        <div className="border-b border-[var(--color-border)] bg-[var(--color-soft)] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--color-muted)] flex items-center justify-between">
                          <span>Matching Existing Customers</span>
                          <span className="font-mono text-[10px]">{filteredCustomers.length} found</span>
                        </div>
                        {filteredCustomers.length > 0 ? (
                          filteredCustomers.map((cust) => (
                            <button
                              className="block w-full border-b border-[var(--color-border)] px-3.5 py-2 text-left text-xs transition last:border-b-0 hover:bg-blue-50 dark:hover:bg-slate-800"
                              key={cust.id}
                              onClick={() => {
                                setCreateForm((form) => ({
                                  ...form,
                                  customerId: cust.id,
                                  customerNameSnapshot: cust.fullName,
                                  customerContactSnapshot: cust.mobileNumber || cust.email || form.customerContactSnapshot,
                                  customerAddressSnapshot: cust.address || form.customerAddressSnapshot,
                                }))
                                setCustomerSearch(cust.fullName)
                                setIsCustomerDropdownOpen(false)
                              }}
                              type="button"
                            >
                              <p className="font-bold text-[var(--color-text-strong)]">{cust.fullName}</p>
                              <p className="text-[11px] text-[var(--color-muted)]">
                                {[cust.companyName, cust.mobileNumber, cust.address].filter(Boolean).join(" · ") || "No additional contact"}
                              </p>
                            </button>
                          ))
                        ) : (
                          <div className="p-3 text-center text-xs text-[var(--color-muted)]">
                            No registered customer found for "{createForm.customerNameSnapshot || customerSearch}".<br/>
                            <span className="text-[11px] font-semibold text-[var(--color-maroon)]">Will proceed as Walk-in / Direct input</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <Field label="Customer Contact">
                    <input
                      className={FIELD_CLASS}
                      inputMode="numeric"
                      maxLength={11}
                      onChange={(event) =>
                        setCreateForm((form) => ({
                          ...form,
                          customerContactSnapshot: event.target.value.replace(/\D/g, "").slice(0, 11),
                        }))
                      }
                      placeholder="0917xxxxxxx"
                      value={createForm.customerContactSnapshot}
                    />
                  </Field>

                  <Field label="Customer Address">
                    <input
                      className={FIELD_CLASS}
                      maxLength={300}
                      onChange={(event) =>
                        setCreateForm((form) => ({
                          ...form,
                          customerAddressSnapshot: event.target.value.slice(0, 300),
                        }))
                      }
                      placeholder="Barangay, City, Province"
                      value={createForm.customerAddressSnapshot}
                    />
                  </Field>
                </div>
              </div>

              {/* Unit Information */}
              <div className="space-y-3 rounded-2xl border border-[var(--color-border)] p-4">
                <p className="text-xs font-black uppercase tracking-wider text-[var(--color-maroon)]">Unit Information (Intake Checklist)</p>
                <div>
                  <p className="text-xs font-bold text-[var(--color-muted)] mb-2">Type of Unit (✓)</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {UNIT_TYPES.map((type) => (
                      <label className="flex items-center gap-2 text-xs font-bold" key={type}>
                        <input
                          checked={createForm.unitType === type}
                          name="intakeUnitType"
                          onChange={() => setCreateForm((f) => ({ ...f, unitType: type }))}
                          type="radio"
                        />
                        <span>{type}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3 pt-2">
                  <Field label="Brand & model *">
                    <input
                      className={FIELD_CLASS}
                      maxLength="180"
                      onChange={(event) => setCreateForm((form) => ({ ...form, brandModel: event.target.value }))}
                      placeholder="e.g. ASUS TUF Gaming F15 FX506"
                      required
                      value={createForm.brandModel}
                    />
                  </Field>
                  <Field label="Serial number (if available)">
                    <input
                      className={FIELD_CLASS}
                      maxLength="180"
                      onChange={(event) => setCreateForm((form) => ({ ...form, serialNumber: event.target.value }))}
                      placeholder="e.g. M4NRCX00192834K"
                      value={createForm.serialNumber}
                    />
                  </Field>
                  <Field label="Job title / service type *">
                    <input
                      className={FIELD_CLASS}
                      maxLength="180"
                      onChange={(event) => setCreateForm((form) => ({ ...form, jobTitle: event.target.value }))}
                      placeholder={createForm.intakeType === "DIAGNOSTIC" ? "e.g. No Power / Motherboard Diagnosis" : "e.g. Preventive Maintenance & Thermal Repaste"}
                      required
                      value={createForm.jobTitle}
                    />
                  </Field>
                </div>
              </div>

              {/* Diagnostic Form Specific Section */}
              {createForm.intakeType === "DIAGNOSTIC" ? (
                <div className="space-y-4 rounded-2xl border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-900/50 dark:bg-blue-950/20">
                  <p className="text-xs font-black uppercase tracking-wider text-blue-900 dark:text-blue-200">Diagnostic Questionnaire</p>
                  
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Reported issue / symptoms *">
                      <textarea
                        className={FIELD_CLASS}
                        maxLength="1200"
                        onChange={(event) => setCreateForm((form) => ({ ...form, problemDescription: event.target.value }))}
                        placeholder="Please describe the issue or symptoms being experienced..."
                        rows="3"
                        value={createForm.problemDescription}
                      />
                    </Field>
                    <Field label="When did the problem start?">
                      <input
                        className={FIELD_CLASS}
                        maxLength="180"
                        onChange={(event) => setCreateForm((form) => ({ ...form, whenProblemStarted: event.target.value }))}
                        placeholder="e.g. 3 days ago, after thunderstorm, suddenly while playing"
                        value={createForm.whenProblemStarted}
                      />
                    </Field>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2 pt-2">
                    <div>
                      <p className="text-xs font-bold text-[var(--color-text-strong)] mb-1.5">1. Checked/repaired by another shop?</p>
                      <div className="flex gap-4">
                        <label className="flex items-center gap-2 text-xs font-bold">
                          <input
                            checked={createForm.checkedByOtherShop === "Yes"}
                            name="checkedByOther"
                            onChange={() => setCreateForm((f) => ({ ...f, checkedByOtherShop: "Yes" }))}
                            type="radio"
                          />
                          <span>Yes</span>
                        </label>
                        <label className="flex items-center gap-2 text-xs font-bold">
                          <input
                            checked={createForm.checkedByOtherShop === "No"}
                            name="checkedByOther"
                            onChange={() => setCreateForm((f) => ({ ...f, checkedByOtherShop: "No" }))}
                            type="radio"
                          />
                          <span>No</span>
                        </label>
                      </div>
                    </div>

                    {createForm.checkedByOtherShop === "Yes" ? (
                      <div>
                        <p className="text-xs font-bold text-[var(--color-text-strong)] mb-1.5">2. How many shops / technicians handled this?</p>
                        <input
                          className={FIELD_CLASS}
                          maxLength="50"
                          onChange={(e) => setCreateForm((f) => ({ ...f, numShopsHandled: e.target.value }))}
                          placeholder="e.g. 1 shop"
                          value={createForm.numShopsHandled}
                        />
                      </div>
                    ) : null}
                  </div>

                  {createForm.checkedByOtherShop === "Yes" ? (
                    <Field label="3. List previous shop(s) or technician(s) if known">
                      <input
                        className={FIELD_CLASS}
                        maxLength="180"
                        onChange={(e) => setCreateForm((f) => ({ ...f, otherShopsList: e.target.value }))}
                        placeholder="e.g. PC Shop in SM"
                        value={createForm.otherShopsList}
                      />
                    </Field>
                  ) : null}

                  <div>
                    <p className="text-xs font-bold text-[var(--color-text-strong)] mb-1.5">4. What repairs/tests were previously performed?</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {PREVIOUS_REPAIR_ACTIONS.map((action) => {
                        const checked = createForm.previousRepairs.includes(action)
                        return (
                          <label className="flex items-center gap-2 text-xs" key={action}>
                            <input
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...createForm.previousRepairs, action]
                                  : createForm.previousRepairs.filter((x) => x !== action)
                                setCreateForm((f) => ({ ...f, previousRepairs: next }))
                              }}
                              type="checkbox"
                            />
                            <span>{action}</span>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Maintenance Form Specific Section */}
              {createForm.intakeType === "MAINTENANCE" ? (
                <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                  <p className="text-xs font-black uppercase tracking-wider text-emerald-900 dark:text-emerald-200">Maintenance & Service Checklist</p>
                  
                  <div>
                    <p className="text-xs font-bold text-[var(--color-text-strong)] mb-2">Requested Service (✓)</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {REQUESTED_MAINTENANCE_SERVICES.map((srv) => {
                        const checked = createForm.requestedServices.includes(srv)
                        return (
                          <label className="flex items-center gap-2 text-xs" key={srv}>
                            <input
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...createForm.requestedServices, srv]
                                  : createForm.requestedServices.filter((x) => x !== srv)
                                setCreateForm((f) => ({ ...f, requestedServices: next }))
                              }}
                              type="checkbox"
                            />
                            <span>{srv}</span>
                          </label>
                        )
                      })}
                    </div>
                  </div>

                  <Field label="Customer specific requests / notes">
                    <textarea
                      className={FIELD_CLASS}
                      maxLength="1000"
                      onChange={(e) => setCreateForm((f) => ({ ...f, problemDescription: e.target.value }))}
                      placeholder="e.g. Deep clean fans, repaste thermal grizzly Kryonaut..."
                      rows="2"
                      value={createForm.problemDescription}
                    />
                  </Field>

                  <div>
                    <p className="text-xs font-bold text-[var(--color-text-strong)] mb-1.5">Special attention items (✓)</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {SPECIAL_ATTENTION_ITEMS.map((item) => {
                        const checked = createForm.specialAttention.includes(item)
                        return (
                          <label className="flex items-center gap-2 text-xs" key={item}>
                            <input
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...createForm.specialAttention, item]
                                  : createForm.specialAttention.filter((x) => x !== item)
                                setCreateForm((f) => ({ ...f, specialAttention: next }))
                              }}
                              type="checkbox"
                            />
                            <span>{item}</span>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Shop Check: Accessories & Initial Physical Condition */}
              <div className="space-y-4 rounded-2xl border border-[var(--color-border)] p-4">
                <p className="text-xs font-black uppercase tracking-wider text-[var(--color-maroon)]">Shop Use: Accessories & Physical Condition</p>

                <div>
                  <p className="text-xs font-bold text-[var(--color-muted)] mb-1.5">Accessories Included (✓)</p>
                  <div className="flex flex-wrap gap-4">
                    {ACCESSORIES_OPTIONS.map((acc) => {
                      const checked = createForm.receivedAccessories.includes(acc)
                      return (
                        <label className="flex items-center gap-2 text-xs font-bold" key={acc}>
                          <input
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...createForm.receivedAccessories, acc]
                                : createForm.receivedAccessories.filter((x) => x !== acc)
                              setCreateForm((f) => ({ ...f, receivedAccessories: next }))
                            }}
                            type="checkbox"
                          />
                          <span>{acc}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-bold text-[var(--color-muted)] mb-1.5">Initial Physical Condition (✓)</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {PHYSICAL_CONDITIONS.map((cond) => {
                      const checked = createForm.physicalConditions.includes(cond)
                      return (
                        <label className="flex items-center gap-2 text-xs" key={cond}>
                          <input
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...createForm.physicalConditions, cond]
                                : createForm.physicalConditions.filter((x) => x !== cond)
                              setCreateForm((f) => ({ ...f, physicalConditions: next }))
                            }}
                            type="checkbox"
                          />
                          <span>{cond}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 pt-1">
                  <Field label="Condition notes / specific marks"><input className={FIELD_CLASS} maxLength="250" onChange={(e) => setCreateForm((f) => ({ ...f, otherConditionNotes: e.target.value }))} placeholder="e.g. Scratches on lid, missing rubber foot" value={createForm.otherConditionNotes} /></Field>
                  <Field label="Initial diagnosis remarks (optional)"><input className={FIELD_CLASS} maxLength="250" onChange={(e) => setCreateForm((f) => ({ ...f, diagnosis: e.target.value }))} placeholder="Initial observations..." value={createForm.diagnosis} /></Field>
                </div>
              </div>

              {/* Service & Labor Warranty Coverage */}
              <div className="space-y-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-soft)]/40 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--color-maroon)]/10 text-[var(--color-maroon)]">
                      <ShieldCheck size={16} />
                    </div>
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-wider text-[var(--color-text-strong)]">
                        Service &amp; Labor Warranty Coverage
                      </h4>
                      <p className="text-[11px] text-[var(--color-muted)]">
                        Guarantees workmanship and repair validity after client release
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-maroon-soft)] px-2.5 py-0.5 text-[11px] font-black text-[var(--color-maroon)]">
                    🛡️ {createForm.serviceWarrantyDuration || formatWarrantyDuration(createForm.serviceWarrantyDays ?? 30)}
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 items-end">
                  <Field label="Warranty Policy Period">
                    <select
                      className={FIELD_CLASS}
                      value={
                        [0, 7, 15, 30, 60, 90].includes(Number(createForm.serviceWarrantyDays))
                          ? String(createForm.serviceWarrantyDays)
                          : "custom"
                      }
                      onChange={(e) => {
                        const val = e.target.value
                        if (val === "custom") {
                          setCreateForm((f) => ({
                            ...f,
                            serviceWarrantyDays: f.serviceWarrantyDays || 30,
                            serviceWarrantyDuration: "Custom",
                          }))
                        } else {
                          const days = Number(val)
                          setCreateForm((f) => ({
                            ...f,
                            serviceWarrantyDays: days,
                            serviceWarrantyDuration: formatWarrantyDuration(days),
                          }))
                        }
                      }}
                    >
                      <option value="30">30 Days (Standard Service Warranty)</option>
                      <option value="15">15 Days (Short Workmanship Guarantee)</option>
                      <option value="7">7 Days (Quick Service / Software / OS Reinstall)</option>
                      <option value="60">60 Days (2 Months Extended Guarantee)</option>
                      <option value="90">90 Days (3 Months Full Repair Warranty)</option>
                      <option value="0">0 Days / None (As-Is / Liquid Damage / High-Risk)</option>
                      <option value="custom">Custom Duration (Specific Number of Days)...</option>
                    </select>
                  </Field>

                  {(![0, 7, 15, 30, 60, 90].includes(Number(createForm.serviceWarrantyDays)) ||
                    createForm.serviceWarrantyDuration === "Custom") ? (
                    <Field label="Custom Warranty Duration (Days)">
                      <div className="relative">
                        <input
                          className={`${FIELD_CLASS} pr-14 font-mono font-bold`}
                          type="number"
                          min="0"
                          max="365"
                          value={createForm.serviceWarrantyDays || ""}
                          onChange={(e) => {
                            const days = Math.max(0, parseInt(e.target.value, 10) || 0)
                            setCreateForm((f) => ({
                              ...f,
                              serviceWarrantyDays: days,
                              serviceWarrantyDuration: `${days} Days`,
                            }))
                          }}
                          placeholder="e.g. 45"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--color-muted)]">
                          Days
                        </span>
                      </div>
                    </Field>
                  ) : (
                    <div className="rounded-xl border border-[var(--color-border)] bg-white dark:bg-slate-900 p-2.5 text-xs text-slate-600 dark:text-slate-300">
                      <p className="font-semibold text-[11px]">
                        {Number(createForm.serviceWarrantyDays) > 0 ? (
                          <>
                            Coverage: <strong className="text-emerald-700 dark:text-emerald-400 font-bold">{createForm.serviceWarrantyDays} calendar days</strong> starting from release date.
                          </>
                        ) : (
                          <>
                            Coverage: <strong className="text-amber-700 dark:text-amber-400 font-bold">No warranty</strong> (unit accepted on as-is terms).
                          </>
                        )}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Pricing & Service Notes */}
              <div className="space-y-4 rounded-2xl border border-[var(--color-border)] p-4">
                <p className="text-xs font-black uppercase tracking-wider text-[var(--color-maroon)]">Pricing & Charges</p>
                <ServicePricingFields
                  assignedTechnician={technicians.find((t) => t.id === createForm.assignedTechnicianId)}
                  onJobTitleChange={(title) => setCreateForm((f) => ({ ...f, jobTitle: title }))}
                  onPartsListChange={(list) => {
                    setCreateForm((f) => {
                      const serviceRate = Number(f.serviceRate || 0)
                      const partsCost = (list || []).reduce((acc, p) => acc + Number(p.costPrice || 0) * Number(p.quantity || 1), 0)
                      const totalBase = serviceRate + partsCost
                      return {
                        ...f,
                        partsList: list,
                        baseServiceCharge: totalBase > 0 ? String(totalBase) : "",
                      }
                    })
                  }}
                  onRepairTypeChange={(type) => setCreateForm((f) => ({ ...f, repairType: type }))}
                  serviceLines={createForm.serviceLines || []}
                  onServiceLinesChange={(newLines) => {
                    setCreateForm((f) => {
                      const totalServiceRate = newLines.reduce((acc, l) => acc + Number(l.rate || 0), 0)
                      const combinedTitles = newLines
                        .map((l) => l.title?.trim())
                        .filter(Boolean)
                        .join(" + ")
                      const partsCost = (f.partsList || []).reduce((acc, p) => acc + Number(p.costPrice || 0) * Number(p.quantity || 1), 0)
                      const totalBase = totalServiceRate + partsCost
                      const selectedTech = technicians.find((t) => t.id === f.assignedTechnicianId)
                      const techRate = getTechnicianRatePercent(selectedTech, f.repairType)
                      const techLaborFee = techRate > 0 && totalServiceRate > 0
                        ? String(Number(((totalServiceRate * techRate) / 100).toFixed(2)))
                        : "0"

                      const prevAutoTitles = (f.serviceLines || []).map((l) => l.title?.trim()).filter(Boolean).join(" + ")
                      const shouldUpdateTitle = !f.jobTitle || f.jobTitle === prevAutoTitles || serviceCatalog.some((s) => s.name === f.jobTitle)

                      return {
                        ...f,
                        serviceLines: newLines,
                        serviceCatalogId: newLines[0]?.serviceCatalogId || "",
                        serviceRate: totalServiceRate > 0 ? String(totalServiceRate) : (newLines.length > 0 && newLines.some(l => l.rate === "0" || l.rate === 0) ? "0" : ""),
                        jobTitle: shouldUpdateTitle && combinedTitles ? combinedTitles : f.jobTitle,
                        baseServiceCharge: totalBase > 0 ? String(totalBase) : "",
                        technicianFee: techLaborFee,
                      }
                    })
                  }}
                  onServiceCatalogChange={(id, selectedItem) => {
                    setCreateForm((f) => {
                      const next = { ...f, serviceCatalogId: id }
                      if (selectedItem) {
                        next.serviceRate = String(selectedItem.basePrice ?? "")
                        if (!f.jobTitle || serviceCatalog.some((s) => s.name === f.jobTitle)) {
                          next.jobTitle = selectedItem.name
                        }
                        const partsCost = (f.partsList || []).reduce((acc, p) => acc + Number(p.costPrice || 0) * Number(p.quantity || 1), 0)
                        const totalBase = Number(selectedItem.basePrice || 0) + partsCost
                        next.baseServiceCharge = totalBase > 0 ? String(totalBase) : ""
                      }
                      return next
                    })
                  }}
                  onServiceRateChange={(value) => {
                    setCreateForm((f) => {
                      const sRate = Number(value || 0)
                      const partsCost = (f.partsList || []).reduce((acc, p) => acc + Number(p.costPrice || 0) * Number(p.quantity || 1), 0)
                      const totalBase = sRate + partsCost
                      return {
                        ...f,
                        serviceRate: value,
                        baseServiceCharge: totalBase > 0 ? String(totalBase) : "",
                      }
                    })
                  }}
                  onTechnicianFeeChange={(value) => {
                    setCreateForm((f) => ({ ...f, technicianFee: value }))
                  }}
                  partsList={createForm.partsList || []}
                  repairType={createForm.repairType}
                  serviceCatalog={serviceCatalog}
                  serviceCatalogId={createForm.serviceCatalogId}
                  servicePartsCatalog={servicePartsCatalog}
                  serviceRate={createForm.serviceRate}
                  technicianFee={createForm.technicianFee}
                />
                <Field label="Additional internal service notes"><textarea className={FIELD_CLASS} maxLength="2000" onChange={(event) => setCreateForm((form) => ({ ...form, serviceNotes: event.target.value }))} placeholder="Internal remarks not printed on customer receipt..." rows="2" value={createForm.serviceNotes} /></Field>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[var(--color-border)] p-4 sm:px-6">
              <button className="rounded-xl border border-[var(--color-border)] px-4 py-2.5 text-sm font-bold" onClick={() => setShowCreate(false)} type="button">Cancel</button>
              <button className="rounded-xl bg-[var(--color-maroon)] px-4 py-2.5 text-sm font-bold text-white shadow hover:opacity-95 disabled:opacity-50" disabled={isSaving} type="submit">
                {isSaving ? "Receiving…" : createForm.intakeType === "BACKJOB" ? "Create Backjob / Warranty Return" : "Receive & Create Job Order"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {selectedJob ? (
        <Modal
          onClose={() => {
            setSelectedJob(null)
            setActionStatus("")
            setShowPayment(false)
            setShowAssignment(false)
            setPrintPreviewState({ isOpen: false, defaultDoc: "RECEIPT" })
          }}
          title={
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-sm font-black text-[var(--color-maroon)] bg-[var(--color-maroon)]/10 px-2.5 py-1 rounded-lg">
                {selectedJob.jobCode}
              </span>
              <span className="text-sm font-black text-slate-900 truncate">
                {selectedJob.jobTitle}
              </span>
            </div>
          }
          width="max-w-4xl"
        >
          <div className="max-h-[80vh] overflow-y-auto p-5 sm:p-6 space-y-5">
            {isDetailLoading ? (
              <div className="grid min-h-48 place-items-center">
                <LoaderCircle className="animate-spin text-[var(--color-maroon)]" size={32} />
              </div>
            ) : (
              <div className="space-y-5">
                {/* 1. Header Meta Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={selectedJob.status} />
                    <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      {friendly(selectedJob.repairType)}
                    </span>
                    {selectedJob.isQuickService ? (
                      <span className="rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 px-2.5 py-0.5 text-xs font-black">
                        ⚡ Quick Service
                      </span>
                    ) : null}
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-black border ${
                      selectedJobWarranty.isUnderWarranty
                        ? "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                        : selectedJobWarranty.warrantyDays > 0
                          ? "bg-rose-100 dark:bg-rose-900/40 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                    }`}>
                      {selectedJobWarranty.warrantyDays > 0 ? (
                        selectedJobWarranty.isUnderWarranty ? (
                          <>
                            <ShieldCheck size={12} className="shrink-0" />
                            Active Warranty{selectedJobWarranty.daysRemaining > 0 ? ` · ${selectedJobWarranty.daysRemaining}d left` : ""}
                          </>
                        ) : (
                          <>
                            <AlertCircle size={12} className="shrink-0" />
                            Expired Warranty
                          </>
                        )
                      ) : (
                        "No Warranty"
                      )}
                    </span>
                    {selectedJobBackjob.isBackjob ? (
                      <span className="rounded-full bg-amber-100 text-amber-800 px-2.5 py-0.5 text-xs font-black">
                        Backjob{selectedJobBackjob.originalJobCode ? ` · ${selectedJobBackjob.originalJobCode}` : ""}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-maroon)] px-3.5 py-2 text-xs font-black text-white shadow-xs hover:opacity-90 transition cursor-pointer"
                      onClick={() => setPrintPreviewState({ isOpen: true, defaultDoc: "RECEIPT", isBlank: false, job: selectedJob })}
                      type="button"
                    >
                      <Printer size={15} /> Print Job Order Receipt (A4)
                    </button>
                  </div>
                </div>

                {/* 2. Primary Tracking & Progress Stepper */}
                <ServiceLifecycleTracker job={selectedJob} />

                {/* 3. Three Minimalist Structured Cards */}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {/* Card A: Customer & Staffing */}
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-3">
                    <div className="flex items-center gap-1.5 border-b border-slate-200/80 pb-2">
                      <User size={15} className="text-[var(--color-maroon)]" />
                      <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                        Customer &amp; Handlers
                      </span>
                    </div>
                    <div className="space-y-2 text-xs">
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">Customer</p>
                        <p className="font-bold text-slate-900 mt-0.5">
                          {selectedJob.customerNameSnapshot || selectedJob.customer?.fullName || "Walk-in Customer"}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {selectedJob.customerContactSnapshot || "No contact info"}
                        </p>
                        {selectedJob.customerAddressSnapshot ? (
                          <p className="text-[10px] text-slate-400 truncate">
                            {selectedJob.customerAddressSnapshot}
                          </p>
                        ) : null}
                      </div>
                      <div className="pt-1 border-t border-slate-200/60">
                        <p className="text-[10px] font-bold uppercase text-slate-400">Assigned Technician</p>
                        <p className="font-bold text-slate-900 mt-0.5">
                          {selectedJob.assignedTechnician ? technicianLabel(selectedJob.assignedTechnician) : "— Unassigned —"}
                        </p>
                      </div>
                      {selectedJob.serviceDoneBy ? (
                        <div className="pt-1 border-t border-slate-200/60">
                          <p className="text-[10px] font-bold uppercase text-slate-400">Service Done By</p>
                          <p className="font-bold text-[#002060] mt-0.5">
                            {technicianLabel(selectedJob.serviceDoneBy)}
                          </p>
                        </div>
                      ) : null}
                      <div className="pt-1 border-t border-slate-200/60 text-[11px] text-slate-500 space-y-0.5">
                        <p>Received: <strong>{selectedJob.receivedBy?.fullName || "—"}</strong></p>
                        {selectedJob.releasedBy ? (
                          <p>Released: <strong>{selectedJob.releasedBy?.fullName}</strong> ({dateTime(selectedJob.releasedAt)})</p>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* Card B: Device & Diagnosis */}
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-3">
                    <div className="flex items-center gap-1.5 border-b border-slate-200/80 pb-2">
                      <Laptop size={15} className="text-[var(--color-maroon)]" />
                      <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                        Device &amp; Diagnosis
                      </span>
                    </div>
                    <div className="space-y-2 text-xs">
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">Unit / Device</p>
                        <p className="font-bold text-slate-900 mt-0.5">
                          {selectedJob.deviceDescription || "No device details"}
                        </p>
                        {selectedJob.serialNumber ? (
                          <p className="text-[11px] font-mono text-slate-600 font-semibold">
                            S/N: {selectedJob.serialNumber}
                          </p>
                        ) : null}
                      </div>
                      <div className="pt-1 border-t border-slate-200/60">
                        <p className="text-[10px] font-bold uppercase text-slate-400">Reported Problem</p>
                        <p className="text-slate-700 mt-0.5 whitespace-pre-wrap leading-relaxed line-clamp-3">
                          {selectedJob.problemDescription || "—"}
                        </p>
                      </div>
                      {selectedJob.diagnosis ? (
                        <div className="pt-1 border-t border-slate-200/60">
                          <p className="text-[10px] font-bold uppercase text-slate-400">Diagnosis</p>
                          <p className="text-slate-800 font-medium mt-0.5 whitespace-pre-wrap leading-relaxed">
                            {selectedJob.diagnosis}
                          </p>
                        </div>
                      ) : null}
                      {selectedJob.accessoriesReceived || selectedJob.receivingRemarks ? (
                        <div className="pt-1 border-t border-slate-200/60 text-[11px] text-slate-500 space-y-0.5">
                          {selectedJob.accessoriesReceived ? (
                            <p>Accessories: {selectedJob.accessoriesReceived}</p>
                          ) : null}
                          {selectedJob.receivingRemarks ? (
                            <p>Condition: {selectedJob.receivingRemarks}</p>
                          ) : null}
                        </div>
                      ) : null}
                      <div className="pt-1.5 border-t border-slate-200/60">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase text-slate-400">Service Warranty</span>
                          <span className="font-bold text-slate-800 dark:text-slate-200">
                            {selectedJobWarranty.warrantyDays > 0
                              ? formatWarrantyDuration(selectedJobWarranty.warrantyDays)
                              : "None / As-Is"}
                          </span>
                        </div>
                        {selectedJobWarranty.warrantyExpiresAt ? (
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            Valid until {new Date(selectedJobWarranty.warrantyExpiresAt).toLocaleDateString("en-PH")}
                            {selectedJobWarranty.isUnderWarranty ? ` (${selectedJobWarranty.daysRemaining}d left)` : " (Expired)"}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* Card C: Pricing & Settlement Summary */}
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-3 sm:col-span-2 lg:col-span-1">
                    <div className="flex items-center gap-1.5 border-b border-slate-200/80 pb-2">
                      <Banknote size={15} className="text-[var(--color-maroon)]" />
                      <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                        Pricing &amp; Settlement
                      </span>
                    </div>
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Base Service Charge</span>
                        <span className="font-mono font-bold text-slate-800">{moneyOrDash(selectedJob.baseServiceCharge)}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Markup Rate</span>
                        <span className="font-mono font-bold text-slate-800">{percentOrDash(selectedJob.markupPercent)}</span>
                      </div>
                      <div className="flex justify-between items-center border-t border-slate-200/80 pt-1.5">
                        <span className="font-black text-slate-900 text-xs">Final Charge</span>
                        <span className="font-mono font-black text-[var(--color-maroon)] text-sm">{moneyOrDash(selectedJob.finalServiceCharge)}</span>
                      </div>
                      {(() => {
                        const { paymentState: effectivePaymentState, remainingBalance: effectiveBalance, isBilledInPos, posInvoiceCode } = getEffectiveJobPaymentState(selectedJob)
                        return (
                          <>
                            <div className="flex justify-between items-center border-t border-slate-200/80 pt-1.5">
                              <span className="font-bold text-slate-600">Payment Status</span>
                              <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-black ${
                                effectivePaymentState === "PAID"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : effectivePaymentState === "PARTIALLY_PAID"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-slate-200 text-slate-800"
                              }`}>
                                {friendly(effectivePaymentState)}
                              </span>
                            </div>
                            {isBilledInPos ? (
                              <div className="flex justify-between items-center text-emerald-700 font-bold text-[11px] pt-1 border-t border-slate-100">
                                <span className="flex items-center gap-1"><CheckCircle2 size={13} /> Settle in POS</span>
                                <span className="font-mono font-black">{posInvoiceCode ? `Invoice #${posInvoiceCode}` : "Billed in POS"} (Paid)</span>
                              </div>
                            ) : null}
                            {effectiveBalance > 0 ? (
                              <div className="flex justify-between items-center text-rose-700 font-bold">
                                <span>Balance Due</span>
                                <span className="font-mono">{money(effectiveBalance)}</span>
                              </div>
                            ) : null}
                            {selectedJob.status !== "CANCELLED" &&
                              Number(selectedJob.finalServiceCharge ?? selectedJob.baseServiceCharge ?? 0) > 0 &&
                              (!isBilledInPos || effectiveBalance > 0) ? (
                              <div className="pt-1.5 border-t border-slate-100 flex justify-end">
                                <button
                                  type="button"
                                  disabled={isSyncingBilling}
                                  onClick={() => checkAndSyncPosBilling(selectedJob)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
                                >
                                  <RefreshCw size={11} className={isSyncingBilling ? "animate-spin" : ""} />
                                  {isSyncingBilling ? "Syncing POS..." : "Sync POS Invoice"}
                                </button>
                              </div>
                            ) : null}
                          </>
                        )
                      })()}
                    </div>
                  </div>
                </div>

                {/* Stage 3: Workshop Multi-Tasks Manager & Approval Gateway */}
                <WorkshopTasksManager
                  canManage={canUpdateLifecycle}
                  isSaving={isSaving}
                  isSyncingBilling={isSyncingBilling}
                  job={selectedJob}
                  onCompleteRelease={handleCompleteRelease}
                  onPullOut={() => beginLifecycleAction("CANCELLED")}
                  onPayInPos={sendToPosCashiering}
                  onSaveTasks={handleSaveWorkshopTasks}
                  onStatusChange={handleWorkshopStatusChange}
                  onSyncPosBilling={checkAndSyncPosBilling}
                  serviceCatalog={serviceCatalog}
                  servicePartsCatalog={servicePartsCatalog}
                  technicians={technicians}
                />

                {/* Service Notes & Release Notes (if present) */}
                {selectedJob.serviceNotes || selectedJob.releaseNotes ? (
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-2">
                    <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                      Work Performed &amp; Notes
                    </p>
                    <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {cleanUserNotes(selectedJob.serviceNotes) || "—"}
                    </p>
                    {selectedJob.releaseNotes ? (
                      <p className="text-xs text-slate-600 italic pt-2 border-t border-slate-100">
                        <strong>Release notes:</strong> {selectedJob.releaseNotes}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {/* Financial Snapshot (if configured) */}
                <FinancialSnapshot job={selectedJob} />

                {/* Cancellation Banner */}
                {selectedJob.cancellationReason && !selectedJob.releaseOutcome ? (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4 text-xs text-rose-700">
                    <strong className="font-black">Cancellation Reason:</strong> {selectedJob.cancellationReason}
                  </div>
                ) : null}

                {/* Settlements / AR List */}
                {(selectedJob.payments || []).length > 0 || selectedJob.creditAccount ? (
                  <div className="space-y-2.5 rounded-2xl border border-emerald-200/80 bg-emerald-50/50 p-4">
                    <div className="flex items-center gap-2 font-black text-emerald-900 text-xs">
                      <Banknote size={16} /> Settlement Records
                    </div>
                    {(selectedJob.payments || []).map((payment) => (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200/60 bg-white p-3 text-xs shadow-2xs" key={payment.id}>
                        <div>
                          <p className="font-black text-slate-900">
                            {payment.paymentCode} · <span className="text-emerald-700">{friendly(payment.paymentMethod)}</span> · {money(payment.amount)}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            Collected {dateTime(payment.paidAt)} by {payment.collectedBy?.fullName || "—"} · <span className="font-bold">{friendly(payment.status)}</span>
                          </p>
                        </div>
                        {canCancelPayment && payment.status === "POSTED" && !selectedJob.creditAccount ? (
                          <button
                            className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 transition"
                            disabled={isSaving}
                            onClick={() => reversePayment(payment)}
                            type="button"
                          >
                            Cancel payment
                          </button>
                        ) : null}
                      </div>
                    ))}
                    {selectedJob.creditAccount ? (
                      <div className="rounded-xl border border-blue-200/80 bg-white p-3 text-xs text-blue-900 shadow-2xs">
                        <p className="font-black">AR {selectedJob.creditAccount.creditCode} · {friendly(selectedJob.creditAccount.provider)}</p>
                        <p className="mt-0.5 text-slate-600">
                          Remaining: <strong>{money(selectedJob.creditAccount.remainingBalance)}</strong> · Collected: <strong>{money(selectedJob.creditAccount.totalCollected)}</strong>
                        </p>
                        <p className="mt-1 text-[10px] text-slate-400">
                          Further settlements are posted through Accounts Receivable collections.
                        </p>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* 4. Action Buttons Toolbar */}
                <div className="flex flex-wrap items-center gap-2.5 rounded-2xl bg-slate-100/70 dark:bg-slate-800/70 p-3.5">
                  {canOpenAssignment ? (
                    <button
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 shadow-2xs hover:bg-slate-50 transition"
                      onClick={openAssignment}
                      type="button"
                    >
                      <UserRoundCheck size={15} /> Change assignment
                    </button>
                  ) : null}
                  {canSelfClaim ? (
                    <button
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 shadow-2xs hover:bg-slate-50 transition"
                      disabled={isSaving}
                      onClick={claimUnassignedJob}
                      type="button"
                    >
                      <UserRoundCheck size={15} /> Assign to me
                    </button>
                  ) : null}
                  {selectedJob?.status === "COMPLETED" && !selectedJobBackjob.isBackjob ? (
                    <button
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-black text-white shadow-2xs transition cursor-pointer ${
                        selectedJobWarranty.isUnderWarranty
                          ? "bg-amber-600 hover:bg-amber-700"
                          : "bg-slate-700 hover:bg-slate-800"
                      }`}
                      onClick={() => openBackjobIntake(selectedJob)}
                      type="button"
                    >
                      <RotateCcw size={15} />{" "}
                      {selectedJobWarranty.isUnderWarranty
                        ? "Accept Backjob (Under Warranty)"
                        : "Accept Backjob (Out of Warranty)"}
                    </button>
                  ) : null}
                  {canActOnSelected
                    ? lifecycleChoices(selectedJob).map((status) => (
                        <button
                          className={
                            status === "CANCELLED"
                              ? "inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2 text-xs font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 transition shadow-2xs cursor-pointer"
                              : "inline-flex items-center gap-1.5 rounded-xl bg-[var(--color-maroon)] px-4 py-2 text-xs font-black text-white shadow-2xs hover:opacity-90 transition cursor-pointer"
                          }
                          key={status}
                          onClick={() => beginLifecycleAction(status)}
                          type="button"
                        >
                          {status === "IN_PROGRESS" ? (
                            <>
                              <Wrench size={14} /> Start work
                            </>
                          ) : status === "READY_FOR_RELEASE" ? (
                            <>
                              <CheckCircle2 size={14} /> Mark service performed
                            </>
                          ) : (
                            <>
                              <ArrowRight size={14} /> Released – Client Pull-Out / Unit Unrepairable
                            </>
                          )}
                        </button>
                      ))
                    : null}
                  {selectedJobPayment.isBilledInPos || selectedJob?.serviceNotes?.includes("[BILLED IN POS") || selectedJob?.releaseNotes?.includes("Settled and released via POS invoice") || selectedJob?.status === "COMPLETED" || selectedJob?.releasedAt ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 size={13} className="text-emerald-600 dark:text-emerald-400" />
                      Billed in POS {selectedJobPayment.posInvoiceCode ? `#${selectedJobPayment.posInvoiceCode}` : ""}
                    </span>
                  ) : null}
                  {canActOnSelected && selectedIsActive ? (
                    selectedJob?.status === "READY_FOR_RELEASE" ? (
                      selectedJobPayment.remainingBalance <= 0 ? (
                        <button
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition cursor-pointer"
                          disabled={isSaving}
                          onClick={() => handleCompleteRelease(selectedJob)}
                          type="button"
                        >
                          <CheckCircle2 size={14} /> Complete and Release
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          {selectedJobPayment.remainingBalance > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2.5 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                              <AlertCircle size={13} className="text-amber-600 dark:text-amber-400" />
                              Balance: {money(selectedJobPayment.remainingBalance)}
                            </span>
                          ) : null}
                          <button
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition cursor-pointer"
                            onClick={() => sendToPosCashiering(selectedJob)}
                            type="button"
                          >
                            <Banknote size={14} /> Settle in POS
                          </button>
                        </div>
                      )
                    ) : (
                      <button
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-maroon)] hover:opacity-90 px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition cursor-pointer"
                        disabled={isSaving}
                        onClick={() => handleReleaseToCashier(selectedJob)}
                        type="button"
                      >
                        <CheckCircle2 size={14} /> Ready for Cashier Release
                      </button>
                    )
                  ) : null}
                  {canPaySelected ? (
                    <button
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--color-gold)] px-4 py-2 text-xs font-black text-slate-900 shadow-2xs hover:opacity-90 transition"
                      onClick={openPayment}
                      type="button"
                    >
                      <Banknote size={15} /> Post payment / AR
                    </button>
                  ) : null}
                </div>

                {/* 5. Minimalist Action History Timeline */}
                <section className="pt-2">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <History size={16} className="text-[var(--color-maroon)]" />
                      <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                        Action &amp; Audit Trail
                      </h4>
                    </div>
                    <span className="text-[11px] font-bold text-slate-400 font-mono">
                      {(selectedJob.actionHistory || []).length} event{(selectedJob.actionHistory || []).length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <ActionHistoryTimeline history={selectedJob.actionHistory || []} />
                </section>
              </div>
            )}
          </div>
        </Modal>
      ) : null}

      {actionStatus ? (
        <Modal onClose={() => setActionStatus("")} title={actionStatus === "CANCELLED" ? "Released – Client Pull-Out / Unit Unrepairable" : "Update Job Order status"}>
          <form onSubmit={submitLifecycleAction}>
            <div className="space-y-4 p-5 sm:p-6">
              {actionStatus === "CANCELLED" ? (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs font-semibold text-amber-900 leading-relaxed shadow-2xs">
                  <strong>Unit Pull-Out / Unrepairable Release:</strong> Release the device back to the customer without completing repair (e.g. client is in a rush and opted to pull out instead of waiting in the diagnostics queue, or unit is deemed unrepairable). Default notes and reasons are pre-filled automatically below.
                </div>
              ) : null}
              {actionStatus !== "CANCELLED" ? (
                <Field label="Repair category *">
                  <select
                    className={FIELD_CLASS}
                    disabled={Boolean(selectedJob?.repairType)}
                    onChange={(event) => setActionForm((form) => ({ ...form, repairType: event.target.value, serviceDoneById: "" }))}
                    required
                    value={actionForm.repairType}
                  >
                    <option value="">Select the verified category</option>
                    {actionableRepairTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                  </select>
                  {!selectedJob?.repairType ? <p className="mt-2 text-xs font-semibold text-amber-800">This legacy job has no saved category. Choose it explicitly; it will not be guessed or backfilled silently.</p> : null}
                </Field>
              ) : null}
              {actionStatus === "READY_FOR_RELEASE" ? (
                <>
                  <div className="rounded-2xl bg-sky-50 p-4 text-sm text-sky-800">
                    <p><strong>Repair category:</strong> {friendly(actionRepairType)}</p>
                    <p className="mt-1 text-xs">Service Done By is the actual performer and remains separate from the assigned technician and the user recording this action.</p>
                  </div>
                  <StaffCombobox
                    label="Service Done By *"
                    onChange={(id) => setActionForm((form) => ({ ...form, serviceDoneById: id }))}
                    options={actionPerformerOptions}
                    placeholder="Search or type performer name..."
                    required
                    value={actionForm.serviceDoneById}
                  />
                  {actionRepairType === "BOARD_LEVEL_REPAIR" ? <p className="text-xs font-bold text-sky-800">Only Senior Technicians / Specialists are available for specialized work. Backend eligibility checks remain authoritative.</p> : null}
                  <ServicePricingFields
                    assignedTechnician={technicians.find((t) => t.id === actionForm.serviceDoneById)}
                    repairType={actionRepairType}
                    baseServiceCharge={actionForm.baseServiceCharge}
                    markupPercent={actionForm.markupPercent}
                    onBaseChange={(value) => setActionForm((form) => ({ ...form, baseServiceCharge: value }))}
                    onMarkupChange={(value) => setActionForm((form) => ({ ...form, markupPercent: value }))}
                  />
                </>
              ) : null}
              <Field label="Diagnosis"><textarea className={FIELD_CLASS} maxLength="2000" onChange={(event) => setActionForm((form) => ({ ...form, diagnosis: event.target.value }))} rows="3" value={actionForm.diagnosis} /></Field>
              <Field label="Service performed / notes"><textarea className={FIELD_CLASS} maxLength="3000" onChange={(event) => setActionForm((form) => ({ ...form, serviceNotes: event.target.value }))} rows="3" value={actionForm.serviceNotes} /></Field>
              {actionStatus === "CANCELLED" ? <Field label="Pull-Out / Unrepairable Reason *"><textarea className={FIELD_CLASS} maxLength="2000" onChange={(event) => setActionForm((form) => ({ ...form, cancellationReason: event.target.value }))} required rows="3" value={actionForm.cancellationReason} /></Field> : null}
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--color-border)] p-4 sm:px-6">
              <button className="rounded-xl border px-4 py-2.5 text-sm font-bold" onClick={() => setActionStatus("")} type="button">Back</button>
              <button className={actionStatus === "CANCELLED" ? "rounded-xl bg-amber-700 hover:bg-amber-800 px-4 py-2.5 text-sm font-bold text-white shadow-2xs transition cursor-pointer" : "rounded-xl bg-[var(--color-maroon)] px-4 py-2.5 text-sm font-bold text-white"} disabled={isSaving} type="submit">
                {isSaving ? "Saving…" : actionStatus === "CANCELLED" ? "Confirm Pull-Out & Release" : "Save status"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {showAssignment ? (
        <Modal onClose={() => setShowAssignment(false)} title="Assign service technician">
          <form onSubmit={submitAssignment}>
            <div className="space-y-4 p-5 sm:p-6">
              <p className="text-sm text-[var(--color-muted)]">Assignment is for workflow ownership only. The actual performer and incentive beneficiary are captured separately as Service Done By when work is marked ready.</p>
              <p className="rounded-2xl bg-slate-50 p-3 text-xs font-bold text-slate-700">Repair category: {friendly(selectedRepairType)}</p>
              <StaffCombobox
                label="Assigned technician"
                onChange={(id) => setAssignmentId(id)}
                options={assignmentTechnicianOptions}
                placeholder="Search or type staff / technician..."
                value={assignmentId}
              />
              {selectedRepairType === "BOARD_LEVEL_REPAIR" ? <p className="text-xs font-bold text-sky-800">Only Senior Technicians / Specialists may be assigned to specialized repairs. Backend validation remains authoritative.</p> : null}
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--color-border)] p-4 sm:px-6"><button className="rounded-xl border px-4 py-2.5 text-sm font-bold" onClick={() => setShowAssignment(false)} type="button">Cancel</button><button className="rounded-xl bg-[var(--color-maroon)] px-4 py-2.5 text-sm font-bold text-white" disabled={isSaving} type="submit">{isSaving ? "Saving…" : "Save assignment"}</button></div>
          </form>
        </Modal>
      ) : null}

      {showPayment ? (
        <Modal onClose={() => setShowPayment(false)} title="Post service settlement">
          <form onSubmit={submitPayment}>
            <div className="space-y-4 p-5 sm:p-6">
              <div className="rounded-2xl bg-slate-50 p-4"><p className="text-sm font-bold text-[var(--color-muted)]">Outstanding service amount</p><p className="mt-1 text-2xl font-black">{money(selectedJob?.remainingBalance)}</p></div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Payment Date">
                  <input
                    className={FIELD_CLASS}
                    onChange={(event) => setPaymentForm((form) => ({ ...form, paidAt: event.target.value }))}
                    type="date"
                    value={paymentForm.paidAt || ""}
                  />
                </Field>
                <Field label="Settlement arrangement *"><select className={FIELD_CLASS} onChange={(event) => { const arrangement = event.target.value; setPaymentForm((form) => ({ ...form, arrangement, amount: RECEIVABLE_PROVIDER_VALUES.has(arrangement) ? "0" : String(selectedJob?.remainingBalance || "") })) }} value={paymentForm.arrangement}><optgroup label="Immediate settlement">{IMMEDIATE_PAYMENT_METHODS.map((method) => <option key={method} value={method}>{friendly(method)}</option>)}</optgroup><optgroup label="Accounts receivable">{RECEIVABLE_PROVIDERS.map((provider) => <option key={provider} value={provider}>{friendly(provider)}</option>)}</optgroup></select></Field>
                <Field label={RECEIVABLE_PROVIDER_VALUES.has(paymentForm.arrangement) ? "Immediate settlement / downpayment" : "Payment amount *"}><input className={FIELD_CLASS} max={Number(selectedJob?.remainingBalance || 0)} min="0" onChange={(event) => setPaymentForm((form) => ({ ...form, amount: event.target.value }))} required step="0.01" type="number" value={paymentForm.amount} /></Field>
              </div>
              {RECEIVABLE_PROVIDER_VALUES.has(paymentForm.arrangement) ? <div className="space-y-4 rounded-2xl border border-blue-200 bg-blue-50 p-4"><p className="text-sm font-black text-blue-900">Open AR · {friendly(paymentForm.arrangement)}</p><div className="grid gap-4 sm:grid-cols-2"><Field label="Immediate settlement method"><select className={FIELD_CLASS} onChange={(event) => setPaymentForm((form) => ({ ...form, settlementMethod: event.target.value }))} value={paymentForm.settlementMethod}>{IMMEDIATE_PAYMENT_METHODS.map((method) => <option key={method} value={method}>{friendly(method)}</option>)}</select></Field><Field label="Provider reference"><input className={FIELD_CLASS} maxLength="180" onChange={(event) => setPaymentForm((form) => ({ ...form, providerReferenceNo: event.target.value }))} value={paymentForm.providerReferenceNo} /></Field></div>{["IN_HOUSE_INSTALLMENT", "CREDIT_CARD"].includes(paymentForm.arrangement) ? <div className="grid gap-4 sm:grid-cols-3"><Field label="Term *"><select className={FIELD_CLASS} onChange={(event) => setPaymentForm((form) => ({ ...form, term: event.target.value }))} value={paymentForm.term}>{INSTALLMENT_TERMS.map((term) => <option key={term} value={term}>{friendly(term)}</option>)}</select></Field><Field label="Due day"><input className={FIELD_CLASS} max="31" min="1" onChange={(event) => setPaymentForm((form) => ({ ...form, dueDay: event.target.value }))} step="1" type="number" value={paymentForm.dueDay} /></Field><Field label="First due date"><input className={FIELD_CLASS} onChange={(event) => setPaymentForm((form) => ({ ...form, firstDueDate: event.target.value }))} type="date" value={paymentForm.firstDueDate} /></Field></div> : null}<Field label="AR remarks"><textarea className={FIELD_CLASS} maxLength="1000" onChange={(event) => setPaymentForm((form) => ({ ...form, receivableRemarks: event.target.value }))} rows="2" value={paymentForm.receivableRemarks} /></Field><p className="text-xs text-blue-800">In-house installment and Credit Card installment use configured term basis calculations. Other financing providers keep principal AR balance.</p></div> : null}
              <Field label="Reference number"><input className={FIELD_CLASS} maxLength="180" onChange={(event) => setPaymentForm((form) => ({ ...form, referenceNo: event.target.value }))} value={paymentForm.referenceNo} /></Field>
              <Field label="Remarks"><textarea className={FIELD_CLASS} maxLength="1000" onChange={(event) => setPaymentForm((form) => ({ ...form, remarks: event.target.value }))} rows="2" value={paymentForm.remarks} /></Field>
              <p className="text-xs text-[var(--color-muted)]">Partial immediate payments are supported. A receivable covers the remaining source amount atomically; subsequent payments are posted from Accounts Receivable.</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--color-border)] p-4 sm:px-6"><button className="rounded-xl border px-4 py-2.5 text-sm font-bold" onClick={() => setShowPayment(false)} type="button">Cancel</button><button className="rounded-xl bg-[var(--color-maroon)] px-4 py-2.5 text-sm font-bold text-white" disabled={isSaving} type="submit">{isSaving ? "Posting…" : "Post settlement"}</button></div>
          </form>
        </Modal>
      ) : null}

      {printPreviewState.isOpen && (printPreviewState.job || selectedJob || printPreviewState.isBlank) ? (
        <JobOrderPrintPreview
          defaultDoc={printPreviewState.defaultDoc}
          isBlank={Boolean(printPreviewState.isBlank)}
          job={printPreviewState.isBlank ? {} : (printPreviewState.job || selectedJob || {})}
          onClose={() => setPrintPreviewState({ isOpen: false, defaultDoc: "RECEIPT", isBlank: false, job: null })}
        />
      ) : null}
    </div>
  )
}
