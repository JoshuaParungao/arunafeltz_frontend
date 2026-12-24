import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  AlertCircle,
  Barcode,
  Calendar,
  Check,
  CheckCircle2,
  CircleAlert,
  Edit3,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  PackageSearch,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Trash2,
  User,
  UserRound,
  Wrench,
  X,
} from "lucide-react"

import {
  createQuotation,
  getQuotationById,
  getQuotations,
  getQuotationServiceStaff,
  updateQuotation,
  updateQuotationStatus,
} from "../../features/quotations/quotations.api"
import { getServiceCatalog } from "../../features/service-jobs/serviceJobs.api"
import { getItems } from "../../features/items/items.api"
import { createCustomer, getCustomers } from "../../features/customers/customers.api"
import { getInstallmentBasisSettings } from "../../features/settings/settings.api"
import { cleanUserRemarks, parseQuotationSettlement, serializeQuotationNotes, stripSettlementTag } from "../../utils/quotationSettlement"
import { exportReportExcel, printReport } from "../../utils/businessDocumentExport"
import ExportExcelButton from "../../components/common/ExportExcelButton"
import { parseItemWarranty } from "../items/ItemsPage"
import QuotationDetailDialog from "../../components/quotations/QuotationDetailDialog"
import QuotationConversionDialog from "../../components/quotations/QuotationConversionDialog"
import {
  CORE_SYSTEM_UNIT_PARTS,
  validateSystemUnitCompleteness,
} from "../../utils/pcBuildValidator"

const PRICING_TERMS = {
  CASH: {
    id: "CASH",
    label: "Cash Discounted Price",
    shortLabel: "Cash Discount",
    divisor: 1.0,
    note: "Cash, GCash, Bank Transfer",
  },
  SRP: {
    id: "SRP",
    label: "Suggested Retail Price",
    shortLabel: "SRP (Cash / 0.96)",
    divisor: 0.96,
    note: "Straight Finance / Card (Cash / 0.96)",
  },
  REGULAR: {
    id: "REGULAR",
    label: "Regular Price",
    shortLabel: "Regular (Cash / 0.875)",
    divisor: 0.875,
    note: "Installment Basis (Cash / 0.875)",
  },
}

const DEFAULT_INSTALLMENT_BASIS = {
  STRAIGHT: 0.96,
  MONTH_3: 0.96,
  MONTH_6: 0.935,
  MONTH_9: 0.905,
  MONTH_12: 0.875,
  MONTH_18: 0.815,
  MONTH_24: 0.755,
}

const INSTALLMENT_TERMS = [
  ["MONTH_3", "3 Months"],
  ["MONTH_6", "6 Months"],
  ["MONTH_9", "9 Months"],
  ["MONTH_12", "12 Months"],
  ["MONTH_18", "18 Months"],
  ["MONTH_24", "24 Months"],
]

function money(value) {
  const amount = Number(value || 0)
  return amount.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function formatDate(value) {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return date.toLocaleDateString("en-PH", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

function getQuotationRows(response) {
  const result = response?.data ?? response ?? {}
  if (Array.isArray(result)) return result
  if (Array.isArray(result.items)) return result.items
  if (Array.isArray(result.data)) return result.data
  if (Array.isArray(result.records)) return result.records
  if (Array.isArray(result.quotations)) return result.quotations
  return []
}

function getCatalogRows(response) {
  const payload = response?.data ?? response ?? {}
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload.items)) return payload.items
  if (Array.isArray(payload.data)) return payload.data
  return []
}

function getItemCount(quotation) {
  if (Number.isFinite(quotation?.itemCount)) return quotation.itemCount
  if (Number.isFinite(quotation?.totalItems)) return quotation.totalItems
  if (Array.isArray(quotation?.items)) return quotation.items.length
  return 0
}

function formatStatusBadge(status) {
  const upper = String(status || "").toUpperCase()
  if (upper === "CONVERTED") {
    return {
      label: "CONVERTED TO SALE",
      className: "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800",
    }
  }
  if (upper === "CANCELLED" || upper === "REJECTED") {
    return {
      label: "CANCELLED",
      className: "bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800",
    }
  }
  return {
    label: "QUOTED",
    className: "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800",
  }
}

function availablePriceTiers(item) {
  if (!item) return [1]
  const tiers = []
  for (let i = 1; i <= 5; i += 1) {
    if (Number(item[`price${i}`] || 0) > 0) {
      tiers.push(i)
    }
  }
  return tiers.length > 0 ? tiers : [1]
}

function defaultPriceTier(item) {
  const tiers = availablePriceTiers(item)
  return tiers[0] || 1
}

function getServiceMarkupAdjustedPrice(baseUnitPrice, markupPercent) {
  const base = Number(baseUnitPrice || 0)
  const markup = Number(markupPercent || 0)
  if (!Number.isFinite(base) || base <= 0) return 0
  if (!Number.isFinite(markup) || markup <= 0) return base
  if (markup >= 100) return base
  return Number((base / (1 - markup / 100)).toFixed(2))
}

function getLineUnitPrice(line, term = "CASH") {
  let basePrice = 0
  if (line.type === "SERVICE") {
    basePrice = getServiceMarkupAdjustedPrice(line.baseUnitPrice, line.markupPercent)
  } else {
    const tier = Number(line.priceTier || 1)
    const rawPrice = Number(line.item?.[`price${tier}`] || 0)
    const markup = Number(line.markupPercent || 0)
    if (!Number.isFinite(markup) || markup <= 0 || markup >= 100) {
      basePrice = rawPrice
    } else {
      basePrice = Number((rawPrice / (1 - markup / 100)).toFixed(2))
    }
  }

  const divisor = PRICING_TERMS[term]?.divisor || 1.0
  if (divisor !== 1.0) {
    return Math.round((basePrice / divisor) * 100) / 100
  }
  return basePrice
}

function getLineGross(line, term = "CASH") {
  const qty = Number(line.quantity || 0)
  const unitPrice = getLineUnitPrice(line, term)
  return qty * unitPrice
}

function getLineTotal(line, term = "CASH") {
  const gross = getLineGross(line, term)
  const discount = Number(line.discountAmount || 0)
  return Math.max(gross - discount, 0)
}

function getRoleLabel(role) {
  if (!role) return ""
  return role.replace(/_/g, " ")
}

function SalesPersonCombobox({
  value,
  onChange,
  staffList = [],
  currentUser = null,
  placeholder = "Search sales person / staff...",
  inputRef = null,
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [search, setSearch] = useState("")
  const containerRef = useRef(null)

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false)
        setSearch("")
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  // Combine staff list and current user, ensuring uniqueness by id
  const combinedStaff = useMemo(() => {
    const list = [...(Array.isArray(staffList) ? staffList : [])]
    if (currentUser?.id && !list.some((s) => s.id === currentUser.id)) {
      list.unshift(currentUser)
    }
    return list
  }, [staffList, currentUser])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return combinedStaff
    return combinedStaff.filter((s) => {
      const name = (s.fullName || s.username || "").toLowerCase()
      const role = (s.role || "").toLowerCase()
      return name.includes(q) || role.includes(q)
    })
  }, [combinedStaff, search])

  const selectedStaff = combinedStaff.find((s) => s.id === value)
  const displayName = selectedStaff ? (selectedStaff.fullName || selectedStaff.username || "") : ""

  return (
    <div className="relative text-xs w-full" ref={containerRef}>
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          className={`w-full rounded-xl border px-2.5 py-1.5 text-xs font-semibold outline-none transition pr-7 ${
            !value
              ? "border-amber-300 bg-amber-50/25 text-slate-800 placeholder:text-amber-800/60 focus:bg-white focus:border-[var(--color-maroon)]"
              : "border-slate-200 bg-slate-50/50 text-slate-800 focus:bg-white focus:border-[var(--color-maroon)]"
          }`}
          placeholder={displayName || placeholder}
          value={isOpen ? search : displayName}
          onChange={(e) => {
            setSearch(e.target.value)
            setIsOpen(true)
          }}
          onFocus={() => {
            setIsOpen(true)
            setSearch("")
          }}
        />
        {value ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onChange("")
              setSearch("")
              setIsOpen(false)
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-red-600 p-0.5 transition cursor-pointer"
            title="Clear sales person"
          >
            <X size={13} />
          </button>
        ) : (
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
            <Search size={12} />
          </div>
        )}
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
          {filtered.length === 0 ? (
            <div className="p-3 text-center text-xs text-slate-400">
              No matching staff found
            </div>
          ) : (
            filtered.map((staff) => {
              const name = staff.fullName || staff.username || "Staff"
              const isSelected = staff.id === value
              return (
                <button
                  key={staff.id}
                  type="button"
                  onClick={() => {
                    onChange(staff.id)
                    setSearch("")
                    setIsOpen(false)
                  }}
                  className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition border-b border-slate-100 last:border-b-0 cursor-pointer ${
                    isSelected ? "bg-rose-50 text-[var(--color-maroon)] font-bold" : "hover:bg-slate-50 text-slate-700"
                  }`}
                >
                  <div>
                    <p className="font-bold">{name}</p>
                    {staff.role && (
                      <p className="text-[10px] text-slate-400 font-normal capitalize">
                        {staff.role.replace(/_/g, " ").toLowerCase()}
                      </p>
                    )}
                  </div>
                  {isSelected && (
                    <span className="text-[10px] font-bold text-[var(--color-maroon)]">Selected</span>
                  )}
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

function ServiceCatalogLookup({
  catalog = [],
  value = "",
  onChange,
  onClear,
  placeholder = "-- Type to search service catalog or pick below --",
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [typedQuery, setTypedQuery] = useState(null)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const containerRef = useRef(null)

  const selectedItem = useMemo(
    () => (catalog || []).find((s) => s.id === value),
    [catalog, value]
  )

  const formatItemLabel = (s) => {
    if (!s) return ""
    const priceStr = `₱${Number(s.basePrice || 0).toLocaleString("en-PH", { minimumFractionDigits: 2 })}`
    const deviceStr = s.deviceType ? ` (${s.deviceType})` : ""
    return `${s.name} — ${priceStr}${deviceStr}`
  }

  const displayValue =
    typedQuery !== null
      ? typedQuery
      : selectedItem
      ? formatItemLabel(selectedItem)
      : ""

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
    if (!q) return (catalog || []).slice(0, 50)
    return (catalog || [])
      .filter((s) => {
        const name = (s.name || "").toLowerCase()
        const desc = (s.description || "").toLowerCase()
        const dev = (s.deviceType || "").toLowerCase()
        const code = (s.code || "").toLowerCase()
        return (
          name.includes(q) ||
          desc.includes(q) ||
          dev.includes(q) ||
          code.includes(q)
        )
      })
      .slice(0, 50)
  }, [catalog, typedQuery])

  const handleSelectItem = (s) => {
    if (!s) {
      onChange("")
      if (onClear) onClear()
    } else {
      onChange(s.id)
    }
    setTypedQuery(null)
    setIsOpen(false)
    setHighlightedIndex(-1)
  }

  const handleClear = () => {
    onChange("")
    if (onClear) onClear()
    setTypedQuery("")
    setIsOpen(false)
    setHighlightedIndex(-1)
  }

  return (
    <div className="relative" ref={containerRef}>
      <div className="relative flex items-center">
        <Search className="absolute left-2.5 text-violet-400 pointer-events-none" size={13} />
        <input
          type="text"
          autoComplete="off"
          className="w-full rounded-lg border border-violet-200 bg-white pl-7 pr-7 py-1.5 text-xs font-semibold text-slate-800 outline-none transition focus:border-violet-500 focus:ring-1 focus:ring-violet-400 placeholder:text-slate-400 placeholder:font-normal"
          placeholder={placeholder}
          value={displayValue}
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
                handleSelectItem(searchResults[highlightedIndex])
              } else if (searchResults.length > 0) {
                handleSelectItem(searchResults[0])
              }
            } else if (e.key === "Escape") {
              setIsOpen(false)
              setTypedQuery(null)
            }
          }}
        />
        {(displayValue || value) && (
          <button
            type="button"
            onClick={handleClear}
            className="absolute right-2 text-slate-400 hover:text-red-500 transition p-0.5 rounded cursor-pointer"
            title="Clear selection"
          >
            <X size={13} />
          </button>
        )}
      </div>

      {isOpen && (
        <div className="absolute z-50 left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded-xl border border-violet-200 bg-white shadow-2xl">
          <div className="sticky top-0 bg-violet-50/95 backdrop-blur-sm px-3 py-1.5 border-b border-violet-100 flex items-center justify-between text-[10px] text-violet-800 font-bold">
            <span>
              {typedQuery
                ? `Filter: "${typedQuery}"`
                : "Type to filter saved services..."}
            </span>
            <span className="font-semibold text-violet-500">
              {searchResults.length} {searchResults.length === 1 ? "match" : "matches"}
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleSelectItem(null)}
            className={`block w-full border-b border-slate-100 px-3 py-1.5 text-left text-xs font-semibold transition hover:bg-slate-50 ${
              !value ? "bg-violet-50 text-violet-700 font-bold" : "text-slate-500"
            }`}
          >
            — None / Custom Manual Service —
          </button>

          {searchResults.length === 0 ? (
            <div className="px-3 py-3 text-center text-xs text-slate-400">
              No services matching "{typedQuery}".
            </div>
          ) : (
            searchResults.map((s, idx) => {
              const isSelected = s.id === value
              const isHighlighted = highlightedIndex === idx
              const price = Number(s.basePrice || 0)

              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleSelectItem(s)}
                  className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition border-b border-slate-50 last:border-b-0 cursor-pointer ${
                    isSelected
                      ? "bg-violet-100/70 text-violet-900 font-bold"
                      : isHighlighted
                      ? "bg-violet-50 text-slate-900"
                      : "hover:bg-slate-50 text-slate-800"
                  }`}
                >
                  <div className="flex flex-col pr-2 min-w-0">
                    <div className="flex items-center gap-1.5">
                      {s.deviceType && (
                        <span className="text-[9px] font-bold text-violet-700 bg-violet-100 border border-violet-200 px-1.5 py-0.2 rounded font-mono uppercase tracking-wider shrink-0">
                          {s.deviceType}
                        </span>
                      )}
                      <span className="font-semibold text-slate-900 truncate">
                        {s.name}
                      </span>
                    </div>
                    {s.description && s.description !== s.name && (
                      <span className="text-[10px] text-slate-500 truncate mt-0.5">
                        {s.description}
                      </span>
                    )}
                  </div>
                  <div className="text-right shrink-0 ml-2">
                    <span className="font-mono font-bold text-xs text-slate-900 block">
                      ₱{price.toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                    </span>
                    {s.markupPercent ? (
                      <span className="text-[9px] text-emerald-600 font-semibold">
                        +{s.markupPercent}% markup
                      </span>
                    ) : null}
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

export default function QuotationsPage({ onNavigate, selectedBranch, user }) {
  const branchName = selectedBranch?.name || user?.branch?.name || "Selected Branch"
  const branchId = selectedBranch?.id || user?.branch?.id || user?.branchId || ""

  // Main Page View Mode: "HISTORY" or "BUILDER"
  const [viewMode, setViewMode] = useState("HISTORY") // "HISTORY" | "BUILDER"

  // Quotation History State
  const [quotations, setQuotations] = useState([])
  const [isLoading, setIsLoading] = useState(false)
  const [message, setMessage] = useState("")
  const [statusFilter, setStatusFilter] = useState("ALL")
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedQuotation, setSelectedQuotation] = useState(null)
  const [isLoadingDetails, setIsLoadingDetails] = useState(false)
  const [isPrintPreviewOpen, setIsPrintPreviewOpen] = useState(false)

  // -------------------------------------------------------------
  // POS-STYLE QUOTATION BUILDER STATE
  // -------------------------------------------------------------
  const [cart, setCart] = useState([])
  const [itemSearch, setItemSearch] = useState("")
  const [itemResults, setItemResults] = useState([])
  const [isLoadingItems, setIsLoadingItems] = useState(false)
  const [itemMessage, setItemMessage] = useState("")
  const itemRequestIdRef = useRef(0)

  const [selectedPriceTier, setSelectedPriceTier] = useState(1)
  const [pricingTerm, setPricingTerm] = useState("CASH") // "CASH" | "SRP" | "REGULAR"
  const [isPcBuild, setIsPcBuild] = useState(false)
  const [remarks, setRemarks] = useState("")
  const [editingQuotation, setEditingQuotation] = useState(null)

  const systemUnitCompleteness = useMemo(() => {
    if (!isPcBuild) return null
    return validateSystemUnitCompleteness(cart)
  }, [isPcBuild, cart])

  // Customer Management
  const [customers, setCustomers] = useState([])
  const [selectedCustomerId, setSelectedCustomerId] = useState("")
  const [customerSearch, setCustomerSearch] = useState("")
  const [customerPhone, setCustomerPhone] = useState("")
  const [customerAddress, setCustomerAddress] = useState("")
  const [customerEmail, setCustomerEmail] = useState("")
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false)
  const customerDropdownRef = useRef(null)
  const customerInputRef = useRef(null)

  // Service Performer / Staff
  const [serviceStaffList, setServiceStaffList] = useState([])
  const [selectedSalesPersonId, setSelectedSalesPersonId] = useState("")
  const [quotationDate, setQuotationDate] = useState(() =>
    new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" })
  )
  const [selectedServiceStaffId, setSelectedServiceStaffId] = useState("")
  const [showServiceForm, setShowServiceForm] = useState(false)
  const [serviceDescription, setServiceDescription] = useState("")
  const [serviceQuantity, setServiceQuantity] = useState("1")
  const [serviceUnitPrice, setServiceUnitPrice] = useState("")
  const [serviceMarkup, setServiceMarkup] = useState("")
  const [serviceDiscount, setServiceDiscount] = useState("0")

  // Service Catalog
  const [serviceCatalog, setServiceCatalog] = useState([])
  const [selectedServiceCatalogId, setSelectedServiceCatalogId] = useState("")

  const handleSelectServiceCatalog = (catalogId) => {
    setSelectedServiceCatalogId(catalogId)
    if (!catalogId) return
    const item = serviceCatalog.find((s) => s.id === catalogId)
    if (item) {
      setServiceDescription(item.name || item.description || "")
      setServiceUnitPrice(item.basePrice !== undefined && item.basePrice !== null ? String(item.basePrice) : "")
      if (item.markupPercent) {
        setServiceMarkup(String(item.markupPercent))
      }
    }
  }

  // Financing / Installment Calculation
  const [installmentRates, setInstallmentRates] = useState(DEFAULT_INSTALLMENT_BASIS)
  const [showFinancingCalc, setShowFinancingCalc] = useState(false)
  const [selectedTerm, setSelectedTerm] = useState("MONTH_3")

  // Quotation to Convert
  const [quotationToConvert, setQuotationToConvert] = useState(null)

  // Builder Execution State
  const [isCreatingQuotation, setIsCreatingQuotation] = useState(false)
  const [builderMessage, setBuilderMessage] = useState("")
  const [noticeMessage, setNoticeMessage] = useState("")
  const [activeQuotationDoc, setActiveQuotationDoc] = useState(null)
  const [isQuotationDocOpen, setIsQuotationDocOpen] = useState(false)
  const [isQuotationPreviewMode, setIsQuotationPreviewMode] = useState(false)
  const [lastSavedCalc, setLastSavedCalc] = useState(null)

  // Load Quotation History
  const loadQuotations = useCallback(async () => {
    setIsLoading(true)
    setMessage("")
    try {
      const params = branchId ? { branchId, limit: 100 } : { limit: 100 }
      const response = await getQuotations(params)
      const rows = getQuotationRows(response)
      setQuotations(rows)
      if (rows.length === 0) {
        setMessage("No quotations recorded yet for this branch.")
      }
    } catch (error) {
      const errorMessage =
        error?.response?.data?.message ||
        error?.response?.data?.error?.message ||
        "Could not load quotations."
      setQuotations([])
      setMessage(errorMessage)
    } finally {
      setIsLoading(false)
    }
  }, [branchId])

  useEffect(() => {
    loadQuotations()
  }, [loadQuotations])

  // Load Installment Rates
  useEffect(() => {
    let isMounted = true
    getInstallmentBasisSettings()
      .then((res) => {
        if (isMounted && res?.data?.termBasis) {
          setInstallmentRates(res.data.termBasis)
        }
      })
      .catch(() => {})
    return () => {
      isMounted = false
    }
  }, [])

  // Load Customers with File Maintenance support
  const loadCustomers = useCallback(async (query = "") => {
    if (!branchId) return
    try {
      const response = await getCustomers({
        branchId,
        status: "ACTIVE",
        search: query.trim() || undefined,
        limit: 100,
      })
      const rows = getCatalogRows(response)
      setCustomers(rows)
    } catch {
      // ignore
    }
  }, [branchId])

  // Debounced search to query backend customer database as user types
  useEffect(() => {
    if (viewMode !== "BUILDER") return
    const timer = setTimeout(() => {
      loadCustomers(customerSearch)
    }, 300)
    return () => clearTimeout(timer)
  }, [customerSearch, loadCustomers, viewMode])

  // Local instant filter for existing customers in memory
  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase()
    if (!q) return customers
    return customers.filter((c) => {
      const name = String(c.fullName || "").toLowerCase()
      const phone = String(c.mobileNumber || "").toLowerCase()
      const code = String(c.customerCode || "").toLowerCase()
      const company = String(c.companyName || "").toLowerCase()
      return name.includes(q) || phone.includes(q) || code.includes(q) || company.includes(q)
    })
  }, [customers, customerSearch])

  // Load Service Staff
  const loadServiceStaff = useCallback(async () => {
    if (!branchId) return
    try {
      const response = await getQuotationServiceStaff({ branchId })
      const rows = Array.isArray(response?.data) ? response.data : []
      setServiceStaffList(rows)
    } catch {
      // ignore
    }
  }, [branchId])

  const loadServiceCatalog = useCallback(async () => {
    try {
      const response = await getServiceCatalog()
      const list = response?.data || response || []
      setServiceCatalog(Array.isArray(list) ? list.filter((s) => s.isActive !== false) : [])
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    if (viewMode === "BUILDER") {
      loadCustomers()
      loadServiceStaff()
      loadServiceCatalog()
    }
  }, [viewMode, loadCustomers, loadServiceStaff, loadServiceCatalog])

  // Load Products for Builder Search
  const loadItems = useCallback(async () => {
    if (!branchId) {
      setItemResults([])
      return
    }

    const requestId = itemRequestIdRef.current + 1
    itemRequestIdRef.current = requestId
    setIsLoadingItems(true)
    setItemMessage("")

    try {
      const trimmedSearch = itemSearch.trim()
      const response = await getItems({
        branchId,
        status: "ACTIVE",
        search: trimmedSearch || undefined,
        page: 1,
        limit: 20,
      })

      if (requestId !== itemRequestIdRef.current) return

      const rows = getCatalogRows(response)
      setItemResults(rows)

      if (rows.length === 0 && trimmedSearch) {
        setItemMessage("No active products match this search.")
      }
    } catch (error) {
      if (requestId !== itemRequestIdRef.current) return
      setItemResults([])
      setItemMessage(error?.response?.data?.message || "Unable to search products right now.")
    } finally {
      if (requestId === itemRequestIdRef.current) setIsLoadingItems(false)
    }
  }, [branchId, itemSearch])

  useEffect(() => {
    if (viewMode === "BUILDER") {
      const timer = window.setTimeout(loadItems, itemSearch.trim() ? 250 : 0)
      return () => {
        window.clearTimeout(timer)
        itemRequestIdRef.current += 1
      }
    }
  }, [loadItems, itemSearch, viewMode])

  // Customer dropdown click outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(event.target)) {
        setIsCustomerDropdownOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
    }
  }, [])

  // Filtered Quotation Records
  const filteredQuotations = useMemo(() => {
    let list = quotations

    if (statusFilter === "QUOTED") {
      list = list.filter((q) => q.status === "DRAFT" || q.status === "APPROVED" || q.status === "QUOTED")
    } else if (statusFilter === "CONVERTED") {
      list = list.filter((q) => q.status === "CONVERTED")
    } else if (statusFilter === "CANCELLED") {
      list = list.filter((q) => q.status === "CANCELLED")
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim()
      list = list.filter((item) => {
        const code = String(item.quotationCode || "").toLowerCase()
        const customer = String(item.customer?.fullName || item.customerName || "").toLowerCase()
        const prepared = String(item.preparedBy?.fullName || item.preparedByName || "").toLowerCase()
        return code.includes(q) || customer.includes(q) || prepared.includes(q)
      })
    }

    return list
  }, [quotations, statusFilter, searchQuery])

  // Summary Metrics
  const metrics = useMemo(() => {
    let totalQuotedAmount = 0
    let quotedCount = 0
    let convertedCount = 0

    quotations.forEach((q) => {
      const amt = Number(q.grandTotal || q.totalAmount || 0)
      if (q.status === "DRAFT" || q.status === "APPROVED" || q.status === "QUOTED") {
        totalQuotedAmount += amt
        quotedCount += 1
      } else if (q.status === "CONVERTED") {
        convertedCount += 1
      }
    })

    return {
      totalCount: quotations.length,
      totalQuotedAmount,
      quotedCount,
      convertedCount,
    }
  }, [quotations])

  const getQuotationExportPayload = () => {
    const exportColumns = [
      ["Quotation No", (row) => row.quoteNumber || row.quotationCode || "—"],
      ["Date", (row) => row.createdAt ? new Date(row.createdAt).toLocaleDateString("en-PH") : "—"],
      ["Customer Name", (row) => row.customer?.fullName || row.customerName || "Walk-in Customer"],
      ["Contact No", (row) => row.customer?.mobileNumber || row.customerPhone || "—"],
      ["Status", (row) => row.status || "QUOTED"],
      ["Type", (row) => row.isPcBuild ? "PC Build" : "Standard"],
      ["Items Count", (row) => (row.items || []).length],
      ["Subtotal", (row) => Number(row.subtotal || 0)],
      ["Total Discount", (row) => Number(row.totalDiscount || 0)],
      ["Grand Total", (row) => Number(row.grandTotal || row.totalAmount || 0)],
      ["Prepared By", (row) => row.preparedBy?.fullName || row.cashier?.fullName || row.preparedByName || "Staff"],
      ["Service Done By", (row) => row.serviceDoneBy?.fullName || "—"],
      ["Remarks", (row) => row.remarks || "—"],
    ]

    return {
      label: "Customer Quotations",
      filename: `Quotations-${new Date().toISOString().slice(0, 10)}`,
      columns: exportColumns,
      records: filteredQuotations,
      branch: selectedBranch || user?.branch || { name: branchName },
      generatedBy: user,
      filters: [
        ["Search Query", searchQuery.trim() || "All"],
        ["Status Filter", statusFilter || "ALL"],
      ],
      totals: [
        ["Total Filtered Quotations", String(filteredQuotations.length)],
        ["Combined Quoted Value", `₱${filteredQuotations.reduce((sum, q) => sum + Number(q.grandTotal || q.totalAmount || 0), 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`],
      ],
    }
  }

  const handleExportExcel = () => {
    exportReportExcel(getQuotationExportPayload())
  }

  const handlePrintPdf = () => {
    printReport(getQuotationExportPayload())
  }

  // Term totals for the 3 standard options: Cash Discounted, SRP (Cash / 0.96), Regular (Cash / 0.875)
  const termTotals = useMemo(() => {
    let cashGross = 0
    let totalDiscount = 0

    for (const line of cart) {
      cashGross += getLineGross(line, "CASH")
      totalDiscount += Number(line.discountAmount || 0)
    }

    const cashGrand = Math.max(cashGross - totalDiscount, 0)
    const srpGrand = Math.round((cashGrand / 0.96) * 100) / 100
    const regularGrand = Math.round((cashGrand / 0.875) * 100) / 100

    return {
      cashGross,
      totalDiscount,
      cashGrand,
      srpGrand,
      regularGrand,
    }
  }, [cart])

  // Quotation Cart Totals based on current selected pricingTerm
  const totals = useMemo(() => {
    let productGross = 0
    let serviceGross = 0
    let totalDiscount = 0

    for (const line of cart) {
      const gross = getLineGross(line, pricingTerm)
      const discount = Number(line.discountAmount || 0)

      if (line.type === "PRODUCT") {
        productGross += gross
      } else {
        serviceGross += gross
      }
      totalDiscount += discount
    }

    const subtotal = productGross + serviceGross
    const grandTotal = Math.max(subtotal - totalDiscount, 0)

    return {
      productGross,
      serviceGross,
      totalDiscount,
      grandTotal,
    }
  }, [cart, pricingTerm])

  // Financing calculation
  const installmentCalculation = useMemo(() => {
    if (!showFinancingCalc || totals.grandTotal <= 0) return null
    const basisRate = Number(installmentRates?.[selectedTerm] ?? DEFAULT_INSTALLMENT_BASIS[selectedTerm] ?? 0.875)
    const months = Number(selectedTerm.replace("MONTH_", "")) || 3
    const financedTotal = basisRate > 0 && basisRate < 1
      ? Math.round((totals.grandTotal / basisRate) * 100) / 100
      : Math.round((totals.grandTotal * basisRate) * 100) / 100
    const interestAmount = Math.max(0, Math.round((financedTotal - totals.grandTotal) * 100) / 100)
    const monthlyDue = Math.round((financedTotal / months) * 100) / 100

    return {
      term: selectedTerm,
      months,
      rate: basisRate,
      regularPriceTotalAmount: financedTotal,
      interestAmount,
      monthlyDueAmount: monthlyDue,
    }
  }, [showFinancingCalc, totals.grandTotal, selectedTerm, installmentRates])

  // Builder Methods
  const addProductToCart = (item) => {
    if (!item) return

    // If item is non-serialized and already in cart, increment quantity
    if (!item.isSerialized) {
      const existingLine = cart.find(
        (line) => line.type === "PRODUCT" && line.itemId === item.id
      )
      if (existingLine) {
        const currentQty = Math.max(1, Math.floor(Number(existingLine.quantity || 1)))
        updateCartLine(existingLine.localId, { quantity: String(currentQty + 1) })
        setItemSearch("")
        setBuilderMessage("")
        return
      }
    }

    const activeCustomer = customers.find((c) => c.id === selectedCustomerId)
    const itemTiers = availablePriceTiers(item)
    const targetTier = (activeCustomer?.priceTier ? Number(activeCustomer.priceTier) : null) || selectedPriceTier
    const chosenTier = targetTier && itemTiers.includes(targetTier) ? targetTier : defaultPriceTier(item)

    setCart((current) => [
      ...current,
      {
        localId: `product-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        type: "PRODUCT",
        item,
        itemId: item.id,
        priceTier: chosenTier,
        quantity: "1",
        markupPercent: "",
        discountAmount: "0",
        warrantyDuration: parseItemWarranty(item),
      },
    ])
    setItemSearch("")
    setBuilderMessage("")
  }

  const handleProductSearchSubmit = (event) => {
    event.preventDefault()
    const query = itemSearch.trim().toLowerCase()
    if (!query) return

    const exact = itemResults.find((item) => {
      return [item.itemCode, item.barcode]
        .filter(Boolean)
        .some((val) => String(val).trim().toLowerCase() === query)
    })

    if (exact) {
      addProductToCart(exact)
      return
    }

    if (itemResults.length === 1) {
      addProductToCart(itemResults[0])
      return
    }

    setItemMessage("Select an item from the list below.")
  }

  const updateCartLine = (localId, patch) => {
    setCart((current) =>
      current.map((line) => {
        if (line.localId !== localId) return line
        const updated = { ...line, ...patch }
        if (updated.type === "SERVICE" && (Object.hasOwn(patch, "baseUnitPrice") || Object.hasOwn(patch, "markupPercent"))) {
          updated.unitPrice = String(getServiceMarkupAdjustedPrice(updated.baseUnitPrice, updated.markupPercent))
        }
        return updated
      })
    )
    setBuilderMessage("")
  }

  const removeCartLine = (localId) => {
    setCart((current) => current.filter((line) => line.localId !== localId))
  }

  const addServiceLine = (event) => {
    event.preventDefault()
    const desc = serviceDescription.trim()
    const qty = Number(serviceQuantity || 0)
    const basePrice = Number(serviceUnitPrice || 0)
    const markup = serviceMarkup === "" ? 0 : Number(serviceMarkup)
    const unitPrice = getServiceMarkupAdjustedPrice(basePrice, markup)
    const discount = Number(serviceDiscount || 0)
    const gross = qty * unitPrice

    if (!desc) {
      setBuilderMessage("Enter service or labor description.")
      return
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setBuilderMessage("Service quantity must be greater than zero.")
      return
    }
    if (!Number.isFinite(basePrice) || basePrice < 0) {
      setBuilderMessage("Service base price cannot be negative.")
      return
    }
    if (!Number.isFinite(markup) || markup < 0 || markup >= 100) {
      setBuilderMessage("Service markup percentage must be from 0 up to less than 100.")
      return
    }
    if (!Number.isFinite(discount) || discount < 0 || discount > gross) {
      setBuilderMessage("Discount cannot exceed service line total.")
      return
    }

    const assignedStaff = serviceStaffList.find((s) => s.id === selectedServiceStaffId)

    setCart((current) => [
      ...current,
      {
        localId: `service-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        type: "SERVICE",
        description: desc,
        quantity: String(qty),
        baseUnitPrice: String(basePrice),
        markupPercent: serviceMarkup,
        unitPrice: String(unitPrice),
        discountAmount: String(discount),
        serviceStaffId: assignedStaff?.id || null,
        serviceStaffName: assignedStaff?.fullName || null,
        serviceStaffRole: assignedStaff?.role ? getRoleLabel(assignedStaff.role) : null,
      },
    ])

    setServiceDescription("")
    setServiceQuantity("1")
    setServiceUnitPrice("")
    setServiceMarkup("")
    setServiceDiscount("0")
    setSelectedServiceCatalogId("")
    setShowServiceForm(false)
    setBuilderMessage("")
  }

  const handleOpenView = async (quotation) => {
    setIsLoadingDetails(true)
    try {
      const response = await getQuotationById(quotation.id)
      const detailed = response?.data || quotation
      setSelectedQuotation(detailed)
      setIsPrintPreviewOpen(true)
    } catch {
      setSelectedQuotation(quotation)
      setIsPrintPreviewOpen(true)
    } finally {
      setIsLoadingDetails(false)
    }
  }

  const handleOpenConvert = async (quotation) => {
    if (!quotation?.id) return
    setIsLoadingDetails(true)
    try {
      let detailed = quotation
      if (!quotation.items || quotation.items.length === 0) {
        const response = await getQuotationById(quotation.id)
        detailed = response?.data || response || quotation
      }

      try {
        sessionStorage.setItem("pos_load_quotation_id", quotation.id)
        sessionStorage.setItem("pos_load_quotation_data", JSON.stringify(detailed))
      } catch {
        // ignore
      }

      if (onNavigate) {
        onNavigate("pos", { loadQuotation: detailed })
      } else {
        window.location.hash = "#pos"
      }
    } catch (err) {
      console.error("Failed to load quotation details for conversion:", err)
      try {
        sessionStorage.setItem("pos_load_quotation_id", quotation.id)
        sessionStorage.setItem("pos_load_quotation_data", JSON.stringify(quotation))
      } catch {
        // ignore
      }
      if (onNavigate) {
        onNavigate("pos", { loadQuotation: quotation })
      }
    } finally {
      setIsLoadingDetails(false)
    }
  }

  const handleDeleteQuotation = async (quotation) => {
    if (!quotation?.id) return
    const ok = window.confirm(
      `Are you sure you want to delete / cancel Quotation ${quotation.quotationCode || ""}? This action cannot be undone.`
    )
    if (!ok) return

    try {
      await updateQuotationStatus(quotation.id, {
        status: "CANCELLED",
        remarks: "Cancelled/Deleted from quotation records archive",
      })
      await loadQuotations()
    } catch (err) {
      alert(err?.response?.data?.message || err?.response?.data?.error?.message || "Failed to delete quotation.")
    }
  }

  const handleCancelEdit = () => {
    setEditingQuotation(null)
    setCart([])
    setSelectedCustomerId("")
    setCustomerSearch("")
    setCustomerPhone("")
    setCustomerAddress("")
    setCustomerEmail("")
    setRemarks("")
    setIsPcBuild(false)
    setNoticeMessage("Editing cancelled. Ready for new quotation.")
  }

  const handleEditQuotation = async (quotation) => {
    if (!quotation?.id) return
    setIsLoadingDetails(true)
    try {
      let detailed = quotation
      if (!quotation.items || quotation.items.length === 0) {
        const response = await getQuotationById(quotation.id)
        detailed = response?.data || response || quotation
      }

      setEditingQuotation(detailed)

      // Customer
      if (detailed.customerId) {
        setSelectedCustomerId(detailed.customerId)
      } else {
        setSelectedCustomerId("")
      }
      setCustomerSearch(detailed.customer?.fullName || detailed.customerName || "")
      setCustomerPhone(detailed.customer?.mobileNumber || "")
      setCustomerAddress(detailed.customer?.address || "")
      setCustomerEmail(detailed.customer?.email || "")

      // Sales person
      const settlement = parseQuotationSettlement(detailed.notes) || {}
      if (settlement?.salesmanId) {
        setSelectedSalesPersonId(settlement.salesmanId)
      } else if (detailed.serviceDoneById) {
        setSelectedSalesPersonId(detailed.serviceDoneById)
      } else if (detailed.salesman) {
        const matchedStaff = serviceStaffList.find(
          (s) => (s.fullName || s.username || "").toLowerCase() === String(detailed.salesman).toLowerCase()
        )
        if (matchedStaff) setSelectedSalesPersonId(matchedStaff.id)
      }

      // Date
      if (detailed.createdAt) {
        setQuotationDate(new Date(detailed.createdAt).toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }))
      }

      // Remarks / Pricing Term / PC Build
      const userRemarks = cleanUserRemarks(detailed.notes || detailed.remarks || "")
      setRemarks(userRemarks)
      if (settlement?.pricingTerm) {
        setPricingTerm(settlement.pricingTerm)
      }
      setIsPcBuild(Boolean(detailed.isPcBuild))

      // Cart Items
      const loadedCart = (detailed.items || []).map((item, idx) => {
        const isService = item.type === "SERVICE" || (!item.itemId && item.description)
        if (isService) {
          const rawDesc = String(item.description || "Service")
          const cleanDesc = rawDesc.replace(/\s*\[Done by:[^\]]*\]/i, "").trim()
          return {
            localId: `service-${Date.now()}-${idx}-${Math.random().toString(36).slice(2)}`,
            type: "SERVICE",
            description: cleanDesc,
            quantity: String(item.quantity || 1),
            baseUnitPrice: String(item.unitPrice || 0),
            markupPercent: item.markupPercent !== undefined && item.markupPercent !== null && item.markupPercent !== 0 ? String(item.markupPercent) : "",
            unitPrice: String(item.unitPrice || 0),
            discountAmount: String(item.discountAmount || 0),
            serviceStaffId: item.serviceDoneById || detailed.serviceDoneById || "",
            serviceStaffName: item.serviceDoneBy?.fullName || "",
          }
        }

        const itemObj = item.item || {
          id: item.itemId,
          itemCode: item.itemCode,
          itemName: item.description || item.itemName,
          price1: item.unitPrice,
          price2: item.unitPrice,
          price3: item.unitPrice,
          price4: item.unitPrice,
          price5: item.unitPrice,
          hasWarranty: Boolean(item.warrantyDuration),
          warrantyDurationMonths: 12,
        }

        return {
          localId: `product-${Date.now()}-${idx}-${Math.random().toString(36).slice(2)}`,
          type: "PRODUCT",
          item: itemObj,
          itemId: itemObj.id,
          priceTier: item.priceTier || 1,
          quantity: String(item.quantity || 1),
          markupPercent: item.markupPercent !== undefined && item.markupPercent !== null && item.markupPercent !== 0 ? String(item.markupPercent) : "",
          discountAmount: String(item.discountAmount || 0),
          warrantyDuration: item.warrantyDuration || parseItemWarranty(itemObj),
        }
      })

      setCart(loadedCart)
      setViewMode("BUILDER")
      setIsPrintPreviewOpen(false)
      setNoticeMessage(`Loaded Quotation #${detailed.quotationCode || detailed.id} for editing.`)
      window.scrollTo({ top: 0, behavior: "smooth" })
    } catch (err) {
      console.error("Failed to load quotation for edit:", err)
      alert("Failed to load quotation for editing.")
    } finally {
      setIsLoadingDetails(false)
    }
  }

  // Submit / Preview Quotation Builder
  const handlePreviewQuotation = () => {
    if (cart.length === 0) {
      setBuilderMessage("Quotation cart is empty. Please add items or service lines first.")
      return
    }

    if (isPcBuild) {
      const pcBuildCheck = validateSystemUnitCompleteness(cart)
      if (!pcBuildCheck.isComplete) {
        setBuilderMessage(pcBuildCheck.summaryMessage)
        return
      }
    }

    if (!selectedCustomerId && !customerSearch.trim()) {
      setBuilderMessage("Customer name is required before generating quotation.")
      customerInputRef.current?.focus()
      return
    }

    if (!selectedSalesPersonId) {
      setBuilderMessage("Please select a sales person before previewing quotation.")
      return
    }

    const activeCustomer = customers.find((c) => c.id === selectedCustomerId)
    const assignedSalesPerson = serviceStaffList.find((s) => s.id === selectedSalesPersonId)
    const effectiveSalesman = assignedSalesPerson || user || { fullName: "Staff" }

    const previewDoc = {
      id: editingQuotation?.id,
      quotationCode: editingQuotation?.quotationCode || "PREVIEW",
      status: editingQuotation?.status || "DRAFT",
      createdAt: quotationDate
        ? new Date(`${quotationDate}T12:00:00+08:00`).toISOString()
        : new Date().toISOString(),
      branch: selectedBranch || user?.branch || { name: branchName },
      customer: activeCustomer || {
        fullName: customerSearch.trim(),
        mobileNumber: customerPhone.trim() || undefined,
        address: customerAddress.trim() || undefined,
        email: customerEmail.trim() || undefined,
      },
      customerName: customerSearch.trim() || activeCustomer?.fullName || "Walk-in Customer",
      preparedBy: user || { fullName: "Staff" },
      salesman: effectiveSalesman.fullName || effectiveSalesman.username || "Staff",
      grandTotal: totals.grandTotal,
      subtotalAmount: totals.productGross + totals.serviceGross,
      totalDiscountAmount: totals.totalDiscount,
      pricingTerm,
      remarks: remarks.trim() || undefined,
      notes: [
        remarks.trim(),
        `[Term: ${PRICING_TERMS[pricingTerm]?.label || pricingTerm}]`,
      ].filter(Boolean).join(" "),
      isPcBuild,
      items: cart.map((line, index) => {
        const unitPrice = getLineUnitPrice(line, pricingTerm)
        const gross = getLineGross(line, pricingTerm)
        const lineTotal = getLineTotal(line, pricingTerm)

        let availableStock = null
        if (line.item?.availableStock !== undefined && line.item?.availableStock !== null) {
          availableStock = Number(line.item.availableStock)
        } else if (line.item?.inventoryBatches && Array.isArray(line.item.inventoryBatches)) {
          availableStock = line.item.inventoryBatches.reduce(
            (sum, b) => sum + Number(b.quantityAvailable || 0),
            0
          )
        } else if (line.item?.quantityAvailable !== undefined && line.item?.quantityAvailable !== null) {
          availableStock = Number(line.item.quantityAvailable)
        }

        return {
          id: `preview-${index}`,
          description: line.item?.itemName || line.description,
          itemCode: line.item?.itemCode,
          quantity: Number(line.quantity),
          unitPrice,
          lineTotal,
          warrantyDuration: line.warrantyDuration,
          serviceStaffName: line.serviceStaffName,
          availableStock,
          rawItem: line,
        }
      }),
    }

    setActiveQuotationDoc(previewDoc)
    setIsQuotationPreviewMode(true)
    setIsQuotationDocOpen(true)
  }

  const handleSaveQuotation = async () => {
    if (cart.length === 0) {
      setBuilderMessage("Quotation cart is empty.")
      return
    }

    if (isPcBuild) {
      const pcBuildCheck = validateSystemUnitCompleteness(cart)
      if (!pcBuildCheck.isComplete) {
        setBuilderMessage(pcBuildCheck.summaryMessage)
        return
      }
    }

    if (!selectedCustomerId && !customerSearch.trim()) {
      setBuilderMessage("Customer name is required.")
      customerInputRef.current?.focus()
      return
    }

    if (!selectedSalesPersonId) {
      setBuilderMessage("Please select a sales person before creating a quotation.")
      return
    }

    setIsCreatingQuotation(true)
    setBuilderMessage("")

    try {
      const normalizeNameKey = (val) =>
        String(val || "").trim().replace(/\s+/g, " ").toLowerCase()
      const normalizePhoneKey = (val) => {
        const digits = String(val || "").replace(/\D/g, "")
        return !digits || /^0+$/.test(digits) ? "" : digits
      }

      const trimmedCustomerName = customerSearch.trim().replace(/\s+/g, " ")
      let effectiveCustomerId = selectedCustomerId || undefined

      if (effectiveCustomerId) {
        const selectedRecord = customers.find((c) => c.id === effectiveCustomerId)
        if (
          selectedRecord &&
          normalizeNameKey(selectedRecord.fullName) !== normalizeNameKey(trimmedCustomerName)
        ) {
          effectiveCustomerId = undefined
        }
      }

      const lookupExactCustomer = async () => {
        const targetName = normalizeNameKey(trimmedCustomerName)
        const targetPhone = normalizePhoneKey(customerPhone)
        if (!targetName || !branchId) return null

        let pool = customers
        try {
          const searchRes = await getCustomers({
            branchId,
            status: "ACTIVE",
            search: trimmedCustomerName,
            page: 1,
            limit: 50,
          })
          const fetched = getCatalogRows(searchRes)
          if (fetched.length > 0) pool = fetched
        } catch {
          // Fallback to loaded list
        }

        const sameName = pool.filter(
          (c) => normalizeNameKey(c.fullName) === targetName
        )
        if (sameName.length === 0) return null
        if (targetPhone) {
          const exactWithPhone = sameName.find(
            (c) => normalizePhoneKey(c.mobileNumber) === targetPhone
          )
          if (exactWithPhone) return exactWithPhone
        }
        return sameName.find((c) => !normalizePhoneKey(c.mobileNumber)) || (sameName.length === 1 && !targetPhone ? sameName[0] : null)
      }

      if (!effectiveCustomerId && trimmedCustomerName) {
        const existingMatch = await lookupExactCustomer()
        if (existingMatch?.id) {
          effectiveCustomerId = existingMatch.id
        }
      }

      // Auto create customer record only when no matching customer exists in this branch
      if (
        !effectiveCustomerId &&
        trimmedCustomerName &&
        trimmedCustomerName.toLowerCase() !== "walk-in" &&
        trimmedCustomerName.toLowerCase() !== "walk-in customer"
      ) {
        try {
          const custRes = await createCustomer({
            branchId,
            fullName: trimmedCustomerName,
            mobileNumber: customerPhone.trim() || undefined,
            address: customerAddress.trim() || undefined,
            email: customerEmail.trim() || undefined,
            priceTier: selectedPriceTier || 1,
          })
          if (custRes?.data?.id) {
            effectiveCustomerId = custRes.data.id
            loadCustomers()
          }
        } catch (custErr) {
          if (custErr?.response?.status === 409) {
            const retryMatch = await lookupExactCustomer()
            if (retryMatch?.id) {
              effectiveCustomerId = retryMatch.id
            }
          }
        }
      }

      const serviceLineWithDoneBy = cart.find((l) => l.type === "SERVICE" && l.serviceStaffId)
      const serviceDoneById = serviceLineWithDoneBy?.serviceStaffId || undefined
      const assignedSalesPerson = serviceStaffList.find((s) => s.id === selectedSalesPersonId)
      const effectiveSalesman = assignedSalesPerson || user || { fullName: "Staff" }

      const userNote = cleanUserRemarks(remarks)
      const formattedRemarks = isPcBuild
        ? (userNote ? `[PC BUILD] | ${userNote}` : "[PC BUILD]")
        : (userNote || undefined)

      const quotationPayload = {
        branchId,
        customerId: effectiveCustomerId,
        serviceDoneById,
        quotationDate: quotationDate || undefined,
        title: isPcBuild ? "PC Build Quotation" : (formattedRemarks || undefined),
        notes: serializeQuotationNotes(formattedRemarks, {
          installmentCalculation: showFinancingCalc ? installmentCalculation : undefined,
          pricingTerm,
          salesmanId: effectiveSalesman.id,
          salesmanName: effectiveSalesman.fullName || effectiveSalesman.username,
        }),
        isPcBuild,
        items: cart.map((line) => {
          const unitPrice = getLineUnitPrice(line, pricingTerm)
          if (line.type === "SERVICE") {
            const rawDesc = line.description.trim()
            const finalDesc = line.serviceStaffName
              ? `${rawDesc} [Done by: ${line.serviceStaffName}]`
              : rawDesc

            return {
              description: finalDesc,
              priceTier: 1,
              quantity: Number(line.quantity),
              unitPrice,
              markupPercent: line.markupPercent === "" ? 0 : Number(line.markupPercent),
              discountAmount: Number(line.discountAmount || 0),
              isPcBuildPart: isPcBuild,
            }
          }

          return {
            itemId: line.itemId,
            priceTier: Number(line.priceTier),
            unitPrice,
            markupPercent: line.markupPercent === "" ? 0 : Number(line.markupPercent),
            quantity: Number(line.quantity),
            discountAmount: Number(line.discountAmount || 0),
            isPcBuildPart: isPcBuild,
            warrantyDuration: line.warrantyDuration || undefined,
          }
        }),
      }

      if (editingQuotation?.id) {
        const response = await updateQuotation(editingQuotation.id, quotationPayload)
        const updatedQuote = response?.data || response

        setNoticeMessage(`Quotation ${updatedQuote.quotationCode || editingQuotation.quotationCode || ""} updated successfully!`)
        setLastSavedCalc(showFinancingCalc ? installmentCalculation : null)
        setActiveQuotationDoc({
          ...updatedQuote,
          salesman: effectiveSalesman.fullName || effectiveSalesman.username,
        })
        setIsQuotationPreviewMode(false)
        setIsQuotationDocOpen(true)
        setEditingQuotation(null)

        // Reset builder cart
        setCart([])
        setRemarks("")
        setSelectedCustomerId("")
        setCustomerSearch("")
        setCustomerPhone("")
        setCustomerAddress("")
        setCustomerEmail("")
        setIsPcBuild(false)
        setQuotationDate(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }))
        loadQuotations()
        return
      }

      const response = await createQuotation(quotationPayload)
      const createdQuote = response?.data || response

      if (!createdQuote?.id) {
        throw new Error("Invalid quotation response")
      }

      setNoticeMessage(`Quotation ${createdQuote.quotationCode || ""} created successfully!`)
      setLastSavedCalc(showFinancingCalc ? installmentCalculation : null)
      setActiveQuotationDoc({
        ...createdQuote,
        salesman: effectiveSalesman.fullName || effectiveSalesman.username,
      })
      setIsQuotationPreviewMode(false)
      setIsQuotationDocOpen(true)

      // Reset builder cart
      setCart([])
      setRemarks("")
      setSelectedCustomerId("")
      setCustomerSearch("")
      setCustomerPhone("")
      setCustomerAddress("")
      setCustomerEmail("")
      setIsPcBuild(false)
      setQuotationDate(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }))
      loadQuotations()
    } catch (err) {
      setBuilderMessage(err?.response?.data?.message || err?.message || "Failed to create quotation.")
    } finally {
      setIsCreatingQuotation(false)
    }
  }

  return (
    <section className="space-y-6">
      {/* Header Banner & Mode Switcher */}
      <div className="relative overflow-hidden rounded-3xl border border-[var(--color-border)] bg-gradient-to-br from-[var(--color-card)] via-[var(--color-soft)]/40 to-[var(--color-card)] p-6 shadow-card">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-xl bg-[var(--color-maroon)]/10 px-3 py-1 text-xs font-black uppercase tracking-wider text-[var(--color-maroon)]">
                Quotations Module
              </span>
              <span className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-1 text-xs font-bold text-[var(--color-text-strong)]">
                {branchName}
              </span>
            </div>
            <h1 className="mt-2.5 text-3xl font-black tracking-tight text-[var(--color-text-strong)]">
              {viewMode === "BUILDER" ? "Quotation Builder (POS Mode)" : "Quotation History & Archive"}
            </h1>
            <p className="mt-1 text-sm text-[var(--color-muted)]">
              {viewMode === "BUILDER"
                ? "Build and itemize customer quotations with live product search, price tiers, and service labor."
                : "Historical archive of official customer quotations. View itemized lines, print official copies, or delete records."}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {viewMode === "HISTORY" ? (
              <button
                className="inline-flex items-center gap-2 rounded-2xl bg-[var(--color-maroon)] px-5 py-3 text-sm font-bold text-white shadow-soft transition hover:bg-[var(--color-maroon-hover)]"
                onClick={() => setViewMode("BUILDER")}
                type="button"
              >
                <Plus size={16} />
                + Create New Quotation
              </button>
            ) : (
              <button
                className="inline-flex items-center gap-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] px-5 py-3 text-sm font-bold text-[var(--color-text-strong)] shadow-sm transition hover:bg-[var(--color-soft)]"
                onClick={() => setViewMode("HISTORY")}
                type="button"
              >
                <FileSpreadsheet size={16} />
                View Quotation Records
              </button>
            )}

            <button
              className="inline-flex items-center gap-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] px-5 py-3 text-sm font-bold text-[var(--color-text-strong)] shadow-sm transition hover:bg-[var(--color-soft)]"
              disabled={isLoading}
              onClick={loadQuotations}
              type="button"
            >
              <RefreshCw className={isLoading ? "animate-spin" : ""} size={16} />
              {isLoading ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>

        {/* Global Notice Alert */}
        {noticeMessage ? (
          <div className="mt-4 flex items-center justify-between rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            <span>{noticeMessage}</span>
            <button
              className="text-emerald-700 hover:text-emerald-900"
              onClick={() => setNoticeMessage("")}
              type="button"
            >
              <X size={14} />
            </button>
          </div>
        ) : null}
      </div>

      {/* VIEW MODE: BUILDER (POS CASHIERING STYLE) */}
      {viewMode === "BUILDER" ? (
        <div className="space-y-4">
          {editingQuotation ? (
            <div className="flex items-center justify-between rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 shadow-xs">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-amber-200 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-amber-900">
                  Editing Mode
                </span>
                <span>
                  Modifying saved <strong>Quotation #{editingQuotation.quotationCode || editingQuotation.id}</strong> ({editingQuotation.status || "DRAFT"})
                </span>
              </div>
              <button
                type="button"
                onClick={handleCancelEdit}
                className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-800 shadow-2xs hover:bg-amber-100 transition cursor-pointer"
              >
                <X size={13} /> Cancel Edit (New Quote)
              </button>
            </div>
          ) : null}
          <div className="grid min-w-0 gap-4 lg:grid-cols-12 items-start">
            {/* Left Column (5 cols): Customer, Products Search, and Service Lines */}
            <div className="lg:col-span-5 min-w-0 space-y-3">
            {/* 1. Customer Selection Card */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="grid size-7 place-items-center rounded-lg bg-blue-50 text-blue-700">
                    <User size={15} />
                  </span>
                  <div>
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-800">
                      Customer Information
                    </h2>
                  </div>
                </div>
                {selectedCustomerId || customerSearch ? (
                  <button
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 hover:underline"
                    onClick={() => {
                      setSelectedCustomerId("")
                      setCustomerSearch("")
                      setCustomerPhone("")
                      setCustomerAddress("")
                      setCustomerEmail("")
                    }}
                    type="button"
                  >
                    <X size={11} /> Clear
                  </button>
                ) : null}
              </div>

              {/* Customer Search Autocomplete */}
              <div className="relative" ref={customerDropdownRef}>
                <input
                  ref={customerInputRef}
                  aria-label="Customer Name"
                  maxLength={300}
                  className={`w-full rounded-xl border bg-slate-50/50 py-2 pl-3 pr-8 text-xs font-medium outline-none transition focus:bg-white ${
                    !selectedCustomerId && !customerSearch.trim() && builderMessage?.includes("Customer")
                      ? "border-red-400 focus:border-red-500"
                      : "border-slate-200 focus:border-[var(--color-maroon)]"
                  }`}
                  onChange={(e) => {
                    const val = e.target.value.slice(0, 300)
                    setCustomerSearch(val)
                    setSelectedCustomerId("")
                    setIsCustomerDropdownOpen(true)
                  }}
                  onFocus={() => setIsCustomerDropdownOpen(true)}
                  placeholder="Type customer name (e.g. Juan Dela Cruz) *required…"
                  value={customerSearch}
                />

                {isCustomerDropdownOpen && customerSearch.trim() && filteredCustomers.length > 0 ? (
                  <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl text-xs">
                    <div className="border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Existing Customers ({filteredCustomers.length})
                    </div>
                    {filteredCustomers.slice(0, 10).map((c) => (
                      <button
                        className="block w-full border-b border-slate-100 px-3 py-2 text-left transition last:border-b-0 hover:bg-blue-50/60"
                        key={c.id}
                        onClick={() => {
                          setSelectedCustomerId(c.id)
                          setCustomerSearch(c.fullName)
                          setCustomerPhone(c.mobileNumber || "")
                          setCustomerAddress(c.address || "")
                          setCustomerEmail(c.email || "")
                          setIsCustomerDropdownOpen(false)
                          if (c.priceTier) setSelectedPriceTier(Number(c.priceTier))
                        }}
                        type="button"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">{c.fullName}</span>
                          {c.priceTier ? (
                            <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.2 text-[10px] font-bold text-blue-800">
                              Tier {c.priceTier}
                            </span>
                          ) : null}
                        </div>
                        {c.mobileNumber || c.address ? (
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {[c.mobileNumber, c.address].filter(Boolean).join(" · ")}
                          </p>
                        ) : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Contact & Address Fields */}
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Contact No.</span>
                  <input
                    className="mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-xs outline-none transition focus:bg-white focus:border-[var(--color-maroon)]"
                    inputMode="numeric"
                    maxLength={11}
                    onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, "").slice(0, 11))}
                    placeholder="0917xxxxxxx"
                    value={customerPhone}
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Address</span>
                  <input
                    className="mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-xs outline-none transition focus:bg-white focus:border-[var(--color-maroon)]"
                    maxLength={300}
                    onChange={(e) => setCustomerAddress(e.target.value.slice(0, 300))}
                    placeholder="City / Municipality"
                    value={customerAddress}
                  />
                </label>
              </div>

              {/* Sales Person & Quotation Date */}
              <div className="pt-2 border-t border-slate-100 grid gap-2 sm:grid-cols-2">
                <div className="block">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1">
                      Sales Person <span className="text-red-500 font-bold">*</span>
                    </span>
                  </div>
                  <SalesPersonCombobox
                    value={selectedSalesPersonId}
                    onChange={(id) => setSelectedSalesPersonId(id)}
                    staffList={serviceStaffList}
                    currentUser={user}
                    placeholder="Search sales person / staff *..."
                  />
                </div>

                <label className="block">
                  <span className="mb-1 text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                    Quotation Date
                  </span>
                  <input
                    type="date"
                    value={quotationDate}
                    onChange={(e) => setQuotationDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none transition focus:bg-white focus:border-[var(--color-maroon)]"
                  />
                </label>
              </div>

              {/* Price Tier Selection */}
              <div className="space-y-1 pt-1 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Default Quotation Price Tier
                  </span>
                  <span className="text-[10px] text-slate-400">Pricing applies to products</span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {[1, 2, 3, 4, 5].map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => {
                        setSelectedPriceTier(tier)
                        setCart((curr) =>
                          curr.map((l) => {
                            if (l.type !== "PRODUCT" || !l.item) return l
                            const av = availablePriceTiers(l.item)
                            return av.includes(tier) ? { ...l, priceTier: tier } : l
                          })
                        )
                      }}
                      className={`rounded-lg py-1 text-center text-xs font-bold transition ${
                        selectedPriceTier === tier
                          ? "bg-[var(--color-maroon)] text-white shadow-2xs"
                          : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      Tier {tier}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* 2. Product Search Card */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="grid size-7 place-items-center rounded-lg bg-rose-50 text-[var(--color-maroon)]">
                    <PackageSearch size={15} />
                  </span>
                  <div>
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-800">
                      Find Products & Parts
                    </h2>
                  </div>
                </div>
                <span className="text-[11px] text-slate-400">Scan barcode or type name</span>
              </div>

              <form className="relative" onSubmit={handleProductSearchSubmit}>
                <Barcode className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input
                  aria-label="Search products"
                  autoComplete="off"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-1.5 pl-9 pr-9 text-xs font-medium text-slate-800 outline-none transition focus:border-[var(--color-maroon)] focus:bg-white"
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder="Scan barcode or search product name, brand, code…"
                  value={itemSearch}
                />
                {isLoadingItems ? <LoaderCircle className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-[var(--color-maroon)]" size={15} /> : null}
              </form>

              {itemMessage ? <p className="text-xs font-semibold text-amber-700">{itemMessage}</p> : null}

              <div className="max-h-[220px] space-y-1.5 overflow-y-auto pr-1">
                {itemResults.map((item) => {
                  const stock = Number(item.quantityAvailable ?? item.totalStock ?? item.stockQuantity ?? 0)
                  const isOutOfStock = stock <= 0
                  const isLowStock = !isOutOfStock && stock <= (Number(item.reorderLevel) || 5)

                  return (
                    <button
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-2.5 text-left transition hover:border-[var(--color-maroon)] hover:bg-rose-50/20 shadow-2xs group"
                      key={item.id}
                      onClick={() => addProductToCart(item)}
                      type="button"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold text-slate-900">{item.itemName}</span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-400 font-mono">
                          <span>{item.itemCode}</span>
                          {item.barcode ? <span>· {item.barcode}</span> : null}
                          {item.isSerialized ? <span className="rounded bg-slate-100 text-slate-600 px-1 py-0.2 font-sans font-bold">Serial</span> : null}
                        </span>
                        <span className="mt-1 flex items-center gap-2">
                          <span className="text-xs font-mono font-bold text-[var(--color-maroon)]">
                            ₱{money(item[`price${defaultPriceTier(item)}`])}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                              isOutOfStock
                                ? "bg-red-50 text-red-700 border border-red-200"
                                : isLowStock
                                ? "bg-amber-50 text-amber-700 border border-amber-200"
                                : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            }`}
                          >
                            <span
                              className={`size-1.5 rounded-full ${
                                isOutOfStock
                                  ? "bg-red-500"
                                  : isLowStock
                                  ? "bg-amber-500"
                                  : "bg-emerald-500"
                              }`}
                            />
                            <span>Stock: <strong className="font-mono font-black">{stock}</strong></span>
                            {isOutOfStock ? <span className="font-normal opacity-80">(Out of stock)</span> : null}
                          </span>
                        </span>
                      </span>
                      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-700 group-hover:bg-[var(--color-maroon)] group-hover:text-white transition">
                        <Plus size={14} />
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>

            {/* 3. Service & Labor Line Card */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="grid size-7 place-items-center rounded-lg bg-violet-50 text-violet-700">
                    <Wrench size={15} />
                  </span>
                  <div>
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-800">
                      Service / Labor Line
                    </h2>
                  </div>
                </div>
                <button
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
                  onClick={() => setShowServiceForm((curr) => !curr)}
                  type="button"
                >
                  {showServiceForm ? "Close" : "+ Add Service"}
                </button>
              </div>

              {showServiceForm ? (
                <form className="grid gap-2.5 sm:grid-cols-2 pt-2 border-t border-slate-100 text-xs" onSubmit={addServiceLine}>
                  {/* Service Performer */}
                  <div className="sm:col-span-2 space-y-1 rounded-xl border border-violet-100 bg-violet-50/40 p-2.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-violet-900 flex items-center gap-1">
                      <UserRound size={12} /> Service Performer (Optional)
                    </span>
                    <select
                      className="w-full rounded-lg border border-violet-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none"
                      onChange={(e) => setSelectedServiceStaffId(e.target.value)}
                      onFocus={loadServiceStaff}
                      value={selectedServiceStaffId}
                    >
                      <option value="">No specific staff assigned</option>
                      {serviceStaffList.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.fullName}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Saved Service Catalog Template Selector */}
                  {serviceCatalog.length > 0 ? (
                    <div className="sm:col-span-2 space-y-1 rounded-xl border border-violet-100 bg-violet-50/40 p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider text-violet-900 flex items-center gap-1">
                          <Sparkles size={12} className="text-violet-600" /> Saved Service Catalog (Optional)
                        </span>
                        {selectedServiceCatalogId ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedServiceCatalogId("")
                              setServiceDescription("")
                              setServiceUnitPrice("")
                              setServiceMarkup("")
                            }}
                            className="text-[10px] font-bold text-violet-700 hover:text-red-700"
                          >
                            Clear Template
                          </button>
                        ) : null}
                      </div>
                      <ServiceCatalogLookup
                        catalog={serviceCatalog}
                        value={selectedServiceCatalogId}
                        onChange={(catalogId) => handleSelectServiceCatalog(catalogId)}
                        onClear={() => {
                          setSelectedServiceCatalogId("")
                          setServiceDescription("")
                          setServiceUnitPrice("")
                          setServiceMarkup("")
                        }}
                      />
                    </div>
                  ) : null}

                  <label className="sm:col-span-2 block">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Service Scope / Description *</span>
                    <input
                      list="quotation-service-catalog-options"
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-xs outline-none focus:bg-white focus:border-[var(--color-maroon)]"
                      onChange={(e) => {
                        const val = e.target.value
                        setServiceDescription(val)
                        const matched = serviceCatalog.find((s) => s.name?.toLowerCase() === val.trim().toLowerCase())
                        if (matched) {
                          handleSelectServiceCatalog(matched.id)
                        }
                      }}
                      placeholder="Labor, setup, diagnostics, delivery…"
                      value={serviceDescription}
                    />
                    <datalist id="quotation-service-catalog-options">
                      {serviceCatalog.map((s) => (
                        <option key={s.id} value={s.name}>
                          ₱{Number(s.basePrice || 0).toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                        </option>
                      ))}
                    </datalist>
                  </label>

                  <label className="block">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Base Price (₱) *</span>
                    <input
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-xs font-mono font-bold outline-none focus:bg-white focus:border-[var(--color-maroon)]"
                      min="0"
                      onChange={(e) => setServiceUnitPrice(e.target.value)}
                      placeholder="500.00"
                      step="0.01"
                      type="number"
                      value={serviceUnitPrice}
                    />
                  </label>

                  <label className="block">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Markup % (Optional)</span>
                    <input
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-xs outline-none focus:bg-white focus:border-[var(--color-maroon)]"
                      max="99.99"
                      min="0"
                      onChange={(e) => setServiceMarkup(e.target.value)}
                      placeholder="0"
                      step="0.01"
                      type="number"
                      value={serviceMarkup}
                    />
                  </label>

                  <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
                    <button
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
                      onClick={() => setShowServiceForm(false)}
                      type="button"
                    >
                      Cancel
                    </button>
                    <button
                      className="rounded-xl bg-violet-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-violet-800 transition"
                      type="submit"
                    >
                      Add Service Line
                    </button>
                  </div>
                </form>
              ) : null}
            </section>
          </div>

          {/* Right Column: Quotation Cart (Roomy, Wide) */}
          <div className="lg:col-span-7 min-w-0 flex flex-col h-full">
            <section className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden flex flex-col h-full">
              {/* Cart Header */}
              <div className="flex items-center justify-between border-b border-slate-100 p-2.5">
                <div className="flex items-center gap-2">
                  <span className="grid size-7 place-items-center rounded-lg bg-rose-50 text-[var(--color-maroon)]">
                    <FileText size={15} />
                  </span>
                  <div>
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-800">
                      Current Cart ({cart.length} {cart.length === 1 ? "Line" : "Lines"})
                    </h2>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isPcBuild}
                      onChange={(e) => setIsPcBuild(e.target.checked)}
                      className="size-3.5 rounded text-[var(--color-maroon)] focus:ring-0"
                    />
                    <span className="text-[11px] font-bold text-slate-700">PC Build</span>
                  </label>

                  {cart.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setCart([])}
                      className="text-[11px] font-bold text-slate-400 hover:text-red-600 transition underline cursor-pointer"
                      title="Clear cart"
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
              </div>

              {/* PC Build Requirements Check */}
              {isPcBuild ? (
                <div className="mx-3 mt-2 rounded-xl border border-rose-200 bg-rose-50/60 p-2 space-y-1.5 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1">
                      🖥️ System Unit Requirements
                    </span>
                    {systemUnitCompleteness?.isComplete ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-300 px-2 py-0.5 text-[9px] font-black text-emerald-800">
                        <CheckCircle2 size={11} /> Complete ({systemUnitCompleteness?.corePartsCount || 0}/6 parts)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 border border-rose-300 px-2 py-0.5 text-[9px] font-black text-rose-800">
                        <AlertCircle size={11} /> Incomplete ({systemUnitCompleteness?.corePartsCount || 0}/3 required)
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
                    {CORE_SYSTEM_UNIT_PARTS.map((part) => {
                      const isPresent = Boolean(
                        systemUnitCompleteness?.hasPackage ||
                        systemUnitCompleteness?.foundComponents[part.key]?.length > 0
                      )
                      const matchedCount = systemUnitCompleteness?.foundComponents[part.key]?.length || 0
                      const matchedItem = systemUnitCompleteness?.foundComponents[part.key]?.[0]
                      const titleText = matchedItem
                        ? `${part.name}: ${matchedItem.item?.itemName || matchedItem.description || "In cart"}`
                        : `Required: ${part.name} (Missing)`

                      return (
                        <div
                          key={part.key}
                          className={`flex items-center justify-between rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
                            isPresent
                              ? "border-emerald-200 bg-emerald-50/80 text-emerald-900"
                              : systemUnitCompleteness?.isComplete
                              ? "border-slate-200 bg-slate-50/50 text-slate-500"
                              : "border-rose-200 bg-white text-rose-700"
                          }`}
                          title={titleText}
                        >
                          <span className="truncate">{part.shortName}</span>
                          {isPresent ? (
                            <span className="flex items-center gap-0.5 shrink-0 text-emerald-600 font-bold ml-1 text-[9px]">
                              {matchedCount > 1 ? `x${matchedCount}` : ""}
                              <Check size={11} />
                            </span>
                          ) : (
                            <span className={`shrink-0 text-[8px] font-black uppercase ml-1 ${
                              systemUnitCompleteness?.isComplete ? "text-slate-400" : "text-rose-600"
                            }`}>
                              {systemUnitCompleteness?.isComplete ? "Opt" : "Need"}
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  <p className="text-[9px] text-slate-500 italic">
                    💡 Peripherals (Monitor, Keyboard, Mouse) are optional. Requires at least 3 of the 6 core system unit parts (CPU, Mobo, RAM, Storage, PSU, Case).
                  </p>
                </div>
              ) : null}

              {/* Cart Line Items */}
              {cart.length === 0 ? (
                <div className="flex-1 min-h-[300px] lg:min-h-0 grid place-content-center p-6 text-center text-slate-400">
                  <ShoppingCart className="mx-auto text-slate-300" size={36} />
                  <p className="mt-2 text-sm font-bold text-slate-600">Cart is empty</p>
                  <p className="mt-0.5 text-xs text-slate-400">Search product or add service line on the left.</p>
                </div>
              ) : (
                <div className="flex-1 min-h-[300px] lg:min-h-0 space-y-2 overflow-y-auto p-2.5 text-xs">
                  {cart.map((line, index) => (
                    <article
                      className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-2.5 space-y-2 shadow-2xs"
                      key={line.localId}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              #{index + 1} · {line.type === "SERVICE" ? "Service" : "Product"}
                            </span>
                            {isPcBuild && line.type === "PRODUCT" ? (
                              <span className="rounded bg-rose-50 border border-rose-200 px-1.5 py-0.2 text-[9px] font-black text-[var(--color-maroon)]">
                                PC Part
                              </span>
                            ) : null}
                          </div>
                          <h3 className="truncate font-bold text-slate-900">{line.item?.itemName || line.description}</h3>
                          {line.item ? (
                            <div className="mt-0.5 flex items-center gap-2 text-[10px] font-mono text-slate-400">
                              <span>{line.item.itemCode}</span>
                              <span className="text-slate-500">· Stock: <strong className="text-slate-700">{Number(line.item.quantityAvailable ?? line.item.totalStock ?? line.item.stockQuantity ?? 0)}</strong></span>
                            </div>
                          ) : null}
                          {line.serviceStaffName ? (
                            <p className="text-[10px] font-semibold text-rose-800">👤 {line.serviceStaffName}</p>
                          ) : null}
                        </div>
                        <button
                          className="rounded-lg p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 transition shrink-0 cursor-pointer"
                          onClick={() => removeCartLine(line.localId)}
                          type="button"
                          title="Remove item"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      {/* Product Line Controls */}
                      {line.type === "PRODUCT" ? (
                        <div className="grid gap-2 grid-cols-4 pt-1.5 border-t border-slate-200/60">
                          <label className="block">
                            <span className="text-[10px] font-bold uppercase text-slate-500 block">Tier</span>
                            <select
                              className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold outline-none focus:border-[var(--color-maroon)]"
                              onChange={(e) => updateCartLine(line.localId, { priceTier: Number(e.target.value) })}
                              value={line.priceTier}
                            >
                              {availablePriceTiers(line.item).map((t) => (
                                <option key={t} value={t}>
                                  T{t} (₱{money(line.item[`price${t}`])})
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="block">
                            <span className="text-[10px] font-bold uppercase text-slate-500 block">Markup %</span>
                            <input
                              className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-[var(--color-maroon)]"
                              max="99.99"
                              min="0"
                              onChange={(e) => updateCartLine(line.localId, { markupPercent: e.target.value })}
                              placeholder="0"
                              step="0.01"
                              type="number"
                              value={line.markupPercent ?? ""}
                            />
                          </label>

                          <label className="block">
                            <span className="text-[10px] font-bold uppercase text-slate-500 block">Qty</span>
                            <input
                              className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold outline-none focus:border-[var(--color-maroon)]"
                              min="1"
                              onChange={(e) => updateCartLine(line.localId, { quantity: e.target.value })}
                              type="number"
                              value={line.quantity}
                            />
                          </label>

                          <label className="block">
                            <span className="text-[10px] font-bold uppercase text-slate-500 block">Discount</span>
                            <input
                              className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-mono outline-none focus:border-[var(--color-maroon)]"
                              min="0"
                              onChange={(e) => updateCartLine(line.localId, { discountAmount: e.target.value })}
                              step="0.01"
                              type="number"
                              value={line.discountAmount}
                            />
                          </label>
                        </div>
                      ) : (
                        <div className="grid gap-2 grid-cols-4 pt-1.5 border-t border-slate-200/60">
                          <label className="block">
                            <span className="text-[10px] font-bold uppercase text-slate-500 block">Qty</span>
                            <input
                              className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold outline-none focus:border-[var(--color-maroon)]"
                              min="1"
                              onChange={(e) => updateCartLine(line.localId, { quantity: e.target.value })}
                              type="number"
                              value={line.quantity}
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-bold uppercase text-slate-500 block">Base Price (₱)</span>
                            <input
                              className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-mono outline-none focus:border-[var(--color-maroon)]"
                              min="0"
                              onChange={(e) => updateCartLine(line.localId, { baseUnitPrice: e.target.value })}
                              step="0.01"
                              type="number"
                              value={line.baseUnitPrice ?? line.unitPrice}
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-bold uppercase text-slate-500 block">Markup %</span>
                            <input
                              className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-[var(--color-maroon)]"
                              max="99.99"
                              min="0"
                              onChange={(e) => updateCartLine(line.localId, { markupPercent: e.target.value })}
                              placeholder="0"
                              step="0.01"
                              type="number"
                              value={line.markupPercent ?? ""}
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-bold uppercase text-slate-500 block">Discount</span>
                            <input
                              className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-mono outline-none focus:border-[var(--color-maroon)]"
                              min="0"
                              onChange={(e) => updateCartLine(line.localId, { discountAmount: e.target.value })}
                              step="0.01"
                              type="number"
                              value={line.discountAmount}
                            />
                          </label>
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[11px] pt-1">
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                          <ShieldCheck size={12} /> {line.warrantyDuration || "1 YEAR WARRANTY"}
                        </span>
                        <span className="font-mono font-black text-slate-900 text-xs">
                          ₱{money(getLineTotal(line, pricingTerm))}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Surcharges, Totals, & Actions (Bottom Section) */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs text-xs space-y-3 mt-4">
          <div className="grid gap-4 lg:grid-cols-12 items-start">
            {/* Left Column (5 cols): Remarks, Pricing Terms, Financing Option, Totals Breakdown */}
            <div className="lg:col-span-5 min-w-0 space-y-3">
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Quotation Remarks / Notes</span>
                <input
                  className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[var(--color-maroon)]"
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Special pricing terms or package notes..."
                  value={remarks}
                />
              </label>

              {/* Standard Pricing Terms Selector (Cash, SRP: /0.96, Regular: /0.875) */}
              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    Pricing Term
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {PRICING_TERMS[pricingTerm]?.note}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPricingTerm("CASH")}
                    className={`rounded-xl py-2 px-1 text-center transition cursor-pointer ${
                      pricingTerm === "CASH"
                        ? "bg-[var(--color-maroon)] text-white shadow-2xs font-bold"
                        : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 font-medium"
                    }`}
                  >
                    <div className="text-[11px] leading-tight">Cash Discount</div>
                    <div className="text-[10px] font-mono mt-0.5 opacity-90">₱{money(termTotals.cashGrand)}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPricingTerm("SRP")}
                    className={`rounded-xl py-2 px-1 text-center transition cursor-pointer ${
                      pricingTerm === "SRP"
                        ? "bg-blue-700 text-white shadow-2xs font-bold"
                        : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 font-medium"
                    }`}
                  >
                    <div className="text-[11px] leading-tight">SRP (/0.96)</div>
                    <div className="text-[10px] font-mono mt-0.5 opacity-90">₱{money(termTotals.srpGrand)}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPricingTerm("REGULAR")}
                    className={`rounded-xl py-2 px-1 text-center transition cursor-pointer ${
                      pricingTerm === "REGULAR"
                        ? "bg-indigo-700 text-white shadow-2xs font-bold"
                        : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 font-medium"
                    }`}
                  >
                    <div className="text-[11px] leading-tight">Regular (/0.875)</div>
                    <div className="text-[10px] font-mono mt-0.5 opacity-90">₱{money(termTotals.regularGrand)}</div>
                  </button>
                </div>
              </div>

              {/* Financing Calculation Option */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-2.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-blue-900 text-xs">Financing / Installment Inquiries</span>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showFinancingCalc}
                      onChange={(e) => setShowFinancingCalc(e.target.checked)}
                      className="size-3.5 rounded text-blue-700"
                    />
                    <span className="text-[10px] font-bold text-blue-800">Include Terms</span>
                  </label>
                </div>

                {showFinancingCalc ? (
                  <div className="space-y-1.5 pt-1 border-t border-blue-200/60">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase text-blue-900">Select Term:</span>
                      <select
                        className="rounded-lg border border-blue-200 bg-white px-2 py-0.5 text-xs font-bold text-blue-950 outline-none"
                        onChange={(e) => setSelectedTerm(e.target.value)}
                        value={selectedTerm}
                      >
                        {INSTALLMENT_TERMS.map(([val, lbl]) => (
                          <option key={val} value={val}>
                            {lbl} (Rate: {installmentRates?.[val] ?? DEFAULT_INSTALLMENT_BASIS[val]})
                          </option>
                        ))}
                      </select>
                    </div>

                    {installmentCalculation ? (
                      <div className="grid grid-cols-2 gap-1.5 text-center">
                        <div className="rounded-lg bg-white p-1.5 border border-blue-100">
                          <span className="text-[10px] text-slate-400 block">Financed Total</span>
                          <span className="font-mono font-bold text-[var(--color-maroon)]">
                            ₱{money(installmentCalculation.regularPriceTotalAmount)}
                          </span>
                        </div>
                        <div className="rounded-lg bg-emerald-50 p-1.5 border border-emerald-200">
                          <span className="text-[10px] text-emerald-800 block">Monthly ({installmentCalculation.months} mos)</span>
                          <span className="font-mono font-bold text-emerald-950">
                            ₱{money(installmentCalculation.monthlyDueAmount)}/mo
                          </span>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* Totals Summary Breakdown */}
              <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-1 text-xs shadow-2xs">
                <div className="flex justify-between text-slate-600">
                  <span>Products Gross</span>
                  <span className="font-mono">₱{money(totals.productGross)}</span>
                </div>
                {totals.serviceGross > 0 ? (
                  <div className="flex justify-between text-slate-600">
                    <span>Service Labor</span>
                    <span className="font-mono">₱{money(totals.serviceGross)}</span>
                  </div>
                ) : null}
                {totals.totalDiscount > 0 ? (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discounts</span>
                    <span className="font-mono">-₱{money(totals.totalDiscount)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between items-center border-t border-slate-200 pt-1.5 text-slate-900 font-bold">
                  <span className="text-xs uppercase tracking-wider">Quotation Total</span>
                  <span className="font-mono text-base font-black text-slate-900">₱{money(totals.grandTotal)}</span>
                </div>
              </div>
            </div>

            {/* Right Column (7 cols): Messages & Action Buttons */}
            <div className="lg:col-span-7 min-w-0 space-y-3">
              {cart.length > 0 && !selectedCustomerId && !customerSearch.trim() ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                  <span>⚠️ Customer name is required to create a quotation.</span>
                  <button
                    type="button"
                    onClick={() => customerInputRef.current?.focus()}
                    className="font-bold text-[var(--color-maroon)] underline shrink-0 cursor-pointer"
                  >
                    Enter Name ↑
                  </button>
                </div>
              ) : null}

              {builderMessage ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-2 text-xs font-bold text-rose-800 flex items-center gap-1.5">
                  <CircleAlert size={14} className="shrink-0" />
                  <span>{builderMessage}</span>
                </div>
              ) : null}

              {/* Action Buttons Toolbar: Preview, Save & Print Quote */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-800 shadow-2xs transition hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  disabled={cart.length === 0}
                  onClick={handlePreviewQuotation}
                  type="button"
                >
                  <Eye size={15} />
                  Preview
                </button>

                <button
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--color-maroon)] px-3 py-2.5 text-xs font-black text-white shadow-soft transition hover:bg-[var(--color-maroon-hover)] disabled:opacity-50 cursor-pointer"
                  disabled={cart.length === 0 || isCreatingQuotation}
                  onClick={handleSaveQuotation}
                  type="button"
                >
                  {isCreatingQuotation ? (
                    <>
                      <LoaderCircle className="animate-spin" size={15} />
                      {editingQuotation ? "Updating Quote…" : "Saving Quote…"}
                    </>
                  ) : (
                    <>
                      <FileText size={15} />
                      {editingQuotation ? "Update & Print Quote" : "Save & Print Quote"}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    ) : null}

      {/* VIEW MODE: HISTORY TABLE */}
      {viewMode === "HISTORY" ? (
        <>
          {/* 3 Summary Cards */}
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-3xl border border-[var(--color-border)] bg-[var(--color-card)] p-5 shadow-card">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-2xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  <FileSpreadsheet size={20} />
                </span>
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-[var(--color-muted)]">
                    Total Quotations
                  </p>
                  <p className="mt-1 font-mono text-2xl font-black text-[var(--color-text-strong)]">
                    {metrics.totalCount}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 via-[var(--color-card)] to-[var(--color-card)] p-5 shadow-card">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-2xl bg-amber-600 text-white">
                  <FileText size={20} />
                </span>
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    Active Quoted Total
                  </p>
                  <p className="mt-1 font-mono text-2xl font-black text-[var(--color-text-strong)]">
                    ₱{money(metrics.totalQuotedAmount)}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-[var(--color-card)] to-[var(--color-card)] p-5 shadow-card">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-2xl bg-emerald-600 text-white">
                  <FileCheck2 size={20} />
                </span>
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Converted to Sales
                  </p>
                  <p className="mt-1 font-mono text-2xl font-black text-emerald-700 dark:text-emerald-400">
                    {metrics.convertedCount} Quotation{metrics.convertedCount === 1 ? "" : "s"}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Main Records Table Container */}
          <div className="overflow-hidden rounded-3xl border border-[var(--color-border)] bg-[var(--color-card)] shadow-card">
            {/* Filters Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] p-4">
              <div className="flex flex-1 flex-wrap items-center gap-3">
                <label className="relative min-w-0 flex-1 sm:min-w-[240px]">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-muted)]" size={16} />
                  <input
                    className="w-full rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] py-3 pl-10 pr-4 text-sm text-[var(--color-text-strong)] outline-none focus:border-[var(--color-maroon)]"
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search quotation number, customer name, encoder..."
                    value={searchQuery}
                  />
                </label>

                <select
                  className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] px-4 py-3 text-sm font-bold text-[var(--color-text-strong)] outline-none focus:border-[var(--color-maroon)]"
                  onChange={(e) => setStatusFilter(e.target.value)}
                  value={statusFilter}
                >
                  <option value="ALL">All Statuses</option>
                  <option value="QUOTED">Quoted</option>
                  <option value="CONVERTED">Converted to Sale</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </div>

              <ExportExcelButton
                filteredCount={filteredQuotations.length}
                label="Export Quotations (.xlsx)"
                onExport={handleExportExcel}
                onPrint={handlePrintPdf}
              />
            </div>

            {message && quotations.length === 0 ? (
              <div className="p-8 text-center text-sm font-semibold text-[var(--color-muted)]">
                {message}
              </div>
            ) : null}

            {isLoading ? (
              <div className="p-8 text-center text-sm font-semibold text-[var(--color-muted)]">
                Loading quotation records...
              </div>
            ) : null}

            {!isLoading && filteredQuotations.length > 0 ? (
              <>
                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full min-w-[850px] text-left text-sm">
                    <thead className="bg-[var(--color-soft)] text-xs font-black uppercase tracking-wider text-[var(--color-muted)]">
                      <tr>
                        <th className="px-5 py-4">Quotation No.</th>
                        <th className="px-5 py-4">Customer</th>
                        <th className="px-5 py-4">Status</th>
                        <th className="px-5 py-4 text-center">Items</th>
                        <th className="px-5 py-4">Prepared By</th>
                        <th className="px-5 py-4 text-right">Grand Total</th>
                        <th className="px-5 py-4">Date Quoted</th>
                        <th className="px-5 py-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border)]">
                      {filteredQuotations.map((quotation) => {
                        const badge = formatStatusBadge(quotation.status)
                        return (
                          <tr
                            className="transition hover:bg-[var(--color-soft)]/50"
                            key={quotation.id}
                          >
                            <td className="px-5 py-4 font-mono font-bold text-sm text-[var(--color-text-strong)]">
                              {quotation.quotationCode || "—"}
                            </td>
                            <td className="px-5 py-4">
                              <p className="font-bold text-sm text-[var(--color-text-strong)]">
                                {quotation.customer?.fullName || quotation.customerName || "Walk-in Customer"}
                              </p>
                              {quotation.customer?.mobileNo ? (
                                <p className="text-xs text-[var(--color-muted)]">{quotation.customer.mobileNo}</p>
                              ) : null}
                            </td>
                            <td className="px-5 py-4">
                              <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-black ${badge.className}`}>
                                {badge.label}
                              </span>
                            </td>
                            <td className="px-5 py-4 text-center font-mono font-bold text-xs text-[var(--color-text-strong)]">
                              {getItemCount(quotation)}
                            </td>
                            <td className="px-5 py-4 text-xs font-medium text-[var(--color-muted)]">
                              <div className="flex items-center gap-1.5">
                                <User size={13} />
                                <span>{quotation.preparedBy?.fullName || quotation.preparedByName || "—"}</span>
                              </div>
                            </td>
                            <td className="px-5 py-4 text-right font-mono font-black text-sm text-[var(--color-text-strong)]">
                              ₱{money(quotation.grandTotal || quotation.totalAmount)}
                            </td>
                            <td className="px-5 py-4 text-xs text-[var(--color-muted)]">
                              <div className="flex items-center gap-1.5">
                                <Calendar size={13} />
                                <span>{formatDate(quotation.createdAt)}</span>
                              </div>
                            </td>
                              <td className="px-5 py-4 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                                {quotation.status !== "CANCELLED" && quotation.status !== "CONVERTED" ? (
                                  <button
                                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
                                    disabled={isLoadingDetails}
                                    onClick={() => handleOpenConvert(quotation)}
                                    title="Convert quotation directly to sale"
                                    type="button"
                                  >
                                    <FileCheck2 size={13} />
                                    <span>Convert</span>
                                  </button>
                                ) : null}

                                {quotation.status !== "CANCELLED" && quotation.status !== "CONVERTED" ? (
                                  <button
                                    className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 shadow-sm transition hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300 cursor-pointer"
                                    disabled={isLoadingDetails}
                                    onClick={() => handleEditQuotation(quotation)}
                                    title="Edit this saved quotation in the builder"
                                    type="button"
                                  >
                                    <Edit3 size={13} />
                                    <span>Edit</span>
                                  </button>
                                ) : null}

                                <button
                                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-1.5 text-xs font-bold text-[var(--color-text-strong)] shadow-sm transition hover:bg-[var(--color-soft)]"
                                  disabled={isLoadingDetails}
                                  onClick={() => handleOpenView(quotation)}
                                  title="View quotation details"
                                  type="button"
                                >
                                  <Eye size={13} />
                                  <span>View / Print</span>
                                </button>

                                {quotation.status !== "CANCELLED" && quotation.status !== "CONVERTED" ? (
                                  <button
                                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 shadow-sm transition hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-400"
                                    onClick={() => handleDeleteQuotation(quotation)}
                                    title="Cancel / Delete quotation"
                                    type="button"
                                  >
                                    <Trash2 size={13} />
                                    <span>Delete</span>
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards View */}
                <div className="grid gap-3 p-3 lg:hidden">
                  {filteredQuotations.map((quotation) => {
                    const badge = formatStatusBadge(quotation.status)
                    return (
                      <article
                        key={quotation.id}
                        className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] p-3.5 shadow-2xs space-y-2.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-mono font-bold text-sm text-[var(--color-maroon)]">
                              {quotation.quotationCode || "—"}
                            </p>
                            <p className="text-[10px] text-[var(--color-muted)]">
                              {formatDate(quotation.createdAt)}
                            </p>
                          </div>
                          <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-black ${badge.className}`}>
                            {badge.label}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <p className="font-bold text-xs text-[var(--color-text-strong)]">
                            {quotation.customer?.fullName || quotation.customerName || "Walk-in Customer"}
                          </p>
                          {quotation.customer?.mobileNo && (
                            <p className="text-[11px] text-[var(--color-muted)]">{quotation.customer.mobileNo}</p>
                          )}
                          <p className="text-[11px] text-[var(--color-muted)]">
                            Encoder: <span className="font-semibold text-[var(--color-text-strong)]">{quotation.preparedBy?.fullName || quotation.preparedByName || "—"}</span>
                          </p>
                        </div>

                        <div className="flex items-center justify-between border-t border-[var(--color-border)] pt-2 text-xs">
                          <div>
                            <p className="text-[10px] uppercase text-[var(--color-muted)]">Total Amount</p>
                            <p className="font-mono font-black text-sm text-[var(--color-maroon)]">
                              ₱{money(quotation.grandTotal || quotation.totalAmount)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {quotation.status !== "CANCELLED" && quotation.status !== "CONVERTED" ? (
                              <button
                                className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-emerald-700"
                                disabled={isLoadingDetails}
                                onClick={() => handleOpenConvert(quotation)}
                                type="button"
                              >
                                Convert
                              </button>
                            ) : null}
                            {quotation.status !== "CANCELLED" && quotation.status !== "CONVERTED" ? (
                              <button
                                className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 shadow-2xs hover:bg-amber-100 cursor-pointer"
                                disabled={isLoadingDetails}
                                onClick={() => handleEditQuotation(quotation)}
                                title="Edit quotation"
                                type="button"
                              >
                                Edit
                              </button>
                            ) : null}
                            <button
                              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-1.5 text-xs font-bold text-[var(--color-text-strong)] shadow-2xs hover:bg-[var(--color-soft)]"
                              disabled={isLoadingDetails}
                              onClick={() => handleOpenView(quotation)}
                              type="button"
                            >
                              View / Print
                            </button>
                            {quotation.status !== "CANCELLED" && quotation.status !== "CONVERTED" ? (
                              <button
                                className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 shadow-2xs hover:bg-rose-100"
                                onClick={() => handleDeleteQuotation(quotation)}
                                type="button"
                              >
                                Delete
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </>
            ) : null}

            {!isLoading && quotations.length > 0 && filteredQuotations.length === 0 ? (
              <div className="p-8 text-center text-sm font-semibold text-[var(--color-muted)]">
                No quotations match the selected status or search filter.
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      {/* VIEW & PRINT MODAL FOR HISTORY RECORD */}
      {isPrintPreviewOpen && selectedQuotation ? (
        <QuotationDetailDialog
          onClose={() => setIsPrintPreviewOpen(false)}
          onConvertToSale={handleOpenConvert}
          onEditQuotation={handleEditQuotation}
          quotation={selectedQuotation}
        />
      ) : null}

      {/* BUILDER PREVIEW / SAVE PRINT DIALOG */}
      {isQuotationDocOpen && activeQuotationDoc ? (
        <QuotationDetailDialog
          installmentCalculation={
            isQuotationPreviewMode
              ? (showFinancingCalc ? installmentCalculation : null)
              : lastSavedCalc
          }
          isPreview={isQuotationPreviewMode}
          isSavingQuotation={isCreatingQuotation}
          onClose={() => {
            setIsQuotationDocOpen(false)
            setActiveQuotationDoc(null)
          }}
          onConvertToSale={handleOpenConvert}
          onSaveQuotation={isQuotationPreviewMode ? handleSaveQuotation : null}
          quotation={activeQuotationDoc}
        />
      ) : null}

      {/* DIRECT CONVERT TO SALE DIALOG */}
      {quotationToConvert ? (
        <QuotationConversionDialog
          branchId={branchId}
          installmentRates={installmentRates}
          onClose={() => setQuotationToConvert(null)}
          onSuccess={(createdSale) => {
            setQuotationToConvert(null)
            setNoticeMessage(`Quotation converted to Sale ${createdSale?.receiptCode || ""} successfully!`)
            loadQuotations()
          }}
          quotation={quotationToConvert}
        />
      ) : null}
    </section>
  )
}
