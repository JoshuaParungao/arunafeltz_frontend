import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { AlertCircle, Download, EyeOff, LoaderCircle, Printer, X } from "lucide-react"
import { excludeTestSale, getSaleById } from "../../features/sales/sales.api"
import { getUser } from "../../lib/sessionStorage"
import { exportWarrantyReceiptPdf, groupReceiptItems, printWarrantyReceipt } from "../../utils/businessDocumentExport"
import { getBranchAddress, getBranchContact } from "../../constants/branchDefaults"

function formatMoney(value) {
  const amount = Number(value || 0)
  return `₱${amount.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function formatDate(value, withTime = false) {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return date.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "long",
    day: "numeric",
    ...(withTime
      ? {
          hour: "2-digit",
          minute: "2-digit",
        }
      : {}),
  }).toUpperCase()
}

function formatStatus(value) {
  if (!value) return "—"
  return String(value)
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

const INSTALLMENT_TERM_MONTHS = {
  STRAIGHT: 1,
  MONTH_3: 3,
  MONTH_6: 6,
  MONTH_9: 9,
  MONTH_12: 12,
  MONTH_18: 18,
  MONTH_24: 24,
}

const DEFAULT_TERM_RATES = {
  CASH_PROMO: 1.0,
  STRAIGHT: 0.96,
  MONTH_3: 0.95,
  MONTH_6: 0.92,
  MONTH_9: 0.9,
  MONTH_12: 0.875,
  MONTH_18: 0.82,
  MONTH_24: 0.78,
  TERM_3M: 0.95,
  TERM_6M: 0.92,
  TERM_9M: 0.9,
  TERM_12M: 0.875,
  TERM_18M: 0.82,
  TERM_24M: 0.78,
}

export default function SaleReceiptModal({ sale: initialSale, saleId, onClose, onExcluded }) {
  const [sale, setSale] = useState(initialSale || null)
  const [isLoading, setIsLoading] = useState(!initialSale && Boolean(saleId))
  const [errorMessage, setErrorMessage] = useState("")
  const [showExcludeConfirm, setShowExcludeConfirm] = useState(false)
  const [excludeReason, setExcludeReason] = useState("Test / sample entry")
  const [isExcluding, setIsExcluding] = useState(false)
  const currentUser = getUser()
  const canExcludeTest = currentUser?.role === "SUPER_OWNER" && sale?.status === "CANCELLED"

  const handleExcludeTest = async () => {
    if (!sale?.id || isExcluding) return
    setIsExcluding(true)
    setErrorMessage("")
    try {
      const res = await excludeTestSale(sale.id, {
        reason: excludeReason.trim() || "Test / sample entry",
      })
      onExcluded?.(res?.data || res)
      onClose()
    } catch (err) {
      setErrorMessage(
        err?.response?.data?.message ||
          err?.message ||
          "Failed to hide cancelled test entry."
      )
    } finally {
      setIsExcluding(false)
    }
  }

  const targetSaleId = saleId || initialSale?.id

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onClose])

  useEffect(() => {
    const saleId = targetSaleId || initialSale?.id
    if (!initialSale?.items || initialSale.items.length === 0 || (!initialSale?.customer?.address && saleId)) {
      if (saleId) {
        let active = true
        setIsLoading(true)
        getSaleById(saleId)
          .then((res) => {
            if (active) {
              setSale(res?.data || initialSale)
            }
          })
          .catch((err) => {
            if (active) {
              setErrorMessage(err?.response?.data?.message || err?.message || "Failed to load full sale receipt.")
            }
          })
          .finally(() => {
            if (active) setIsLoading(false)
          })
        return () => {
          active = false
        }
      }
    } else {
      setSale(initialSale)
    }
  }, [initialSale, targetSaleId])

  const branchAddress = getBranchAddress(sale?.branch)
  const branchContact = getBranchContact(sale?.branch)

  const isCredit = Boolean(sale?.creditAccount || sale?.receivable || (sale?.items || []).some((item) => item.baseUnitPriceSnapshot != null))

  const paymentType = useMemo(() => {
    if (sale?.creditAccount) {
      const provider = sale.creditAccount.provider || sale.paymentMethod || "CREDIT_CARD"
      const providerName = formatStatus(provider)
      if ((sale?.payments || []).length > 0) {
        const dpMethods = sale.payments
          .map((p) => {
            const m = formatStatus(p.paymentMethod)
            return p.referenceNo ? `${m} (#${p.referenceNo})` : m
          })
          .join(", ")
        return `${providerName} (DP: ${dpMethods})`
      }
      return `${providerName} Receivable`
    }
    if ((sale?.payments || []).length > 0) {
      return sale.payments
        .map((p) => {
          const m = formatStatus(p.paymentMethod)
          return p.referenceNo ? `${m} (#${p.referenceNo})` : m
        })
        .join(", ")
    }
    return "CASH"
  }, [sale])

  const termsText = useMemo(() => {
    const term = sale?.creditAccount?.term || sale?.receivable?.term || sale?.creditTerm
    if (term === "CASH_PROMO") {
      return "Cash Promo (0% Interest)"
    }
    if (term === "STRAIGHT") {
      return "Straight"
    }
    if (term) {
      return formatStatus(term)
    }
    return "FULL / OUTRIGHT"
  }, [sale])

  const technicianName = useMemo(() => {
    let name =
      sale?.technician?.fullName ||
      sale?.quotation?.serviceDoneBy?.fullName ||
      ""

    if (!name) {
      const itemWithDoneBy = (sale?.items || []).find((item) =>
        typeof item.description === "string" && item.description.includes("[Done by:")
      )
      if (itemWithDoneBy) {
        const match = itemWithDoneBy.description.match(/\[Done by:\s*([^\]]+)\]/)
        if (match && match[1]) {
          name = match[1].trim()
        }
      }
    }
    return name || "—"
  }, [sale])

  const paidAmount = useMemo(() => {
    return Number(
      sale?.amountPaid ??
        sale?.creditAccount?.downpaymentAmount ??
        sale?.creditAccount?.initialPaymentAmount ??
        sale?.installmentCalculation?.downpayment ??
        0
    )
  }, [sale])

  const isCreditCardWithDp = useMemo(() => {
    return (
      (sale?.creditAccount?.provider === "CREDIT_CARD" ||
        sale?.installmentCalculation?.isCreditCardWithDp ||
        sale?.paymentMethod === "CREDIT_CARD") &&
      paidAmount > 0
    )
  }, [sale, paidAmount])

  const cashPromoTotal = useMemo(() => {
    return Number(
      sale?.creditAccount?.cashPromoTotalAmount ??
        sale?.creditAccount?.sourceTotalAmountSnapshot ??
        sale?.installmentCalculation?.cashPromoTotal ??
        sale?.grandTotal ??
        sale?.subtotal ??
        0
    )
  }, [sale])

  const termBasis = useMemo(() => {
    const rawBasis = Number(
      sale?.creditAccount?.termBasis ||
        sale?.installmentCalculation?.termBasis ||
        0
    )
    if (rawBasis > 0 && rawBasis < 1) return rawBasis
    const termKey = sale?.creditAccount?.term || sale?.receivable?.term || sale?.creditTerm
    if (termKey && DEFAULT_TERM_RATES[termKey]) {
      return DEFAULT_TERM_RATES[termKey]
    }
    return 1
  }, [sale])

  const ccSwipeAmount = useMemo(() => {
    if (isCreditCardWithDp && termBasis < 1 && cashPromoTotal > 0) {
      return (
        Math.round((Math.max(cashPromoTotal - paidAmount, 0) / termBasis) * 100) /
        100
      )
    }
    return null
  }, [isCreditCardWithDp, termBasis, cashPromoTotal, paidAmount])

  const totalAmount = useMemo(() => {
    if (ccSwipeAmount != null) {
      return Math.round((paidAmount + ccSwipeAmount) * 100) / 100
    }
    const savedRegular = Number(
      sale?.creditAccount?.regularPriceTotalAmount ||
        sale?.creditAccount?.principalAmount ||
        sale?.installmentCalculation?.regularPriceTotalAmount ||
        0
    )
    if (termBasis < 1 && termBasis > 0 && cashPromoTotal > 0) {
      if (savedRegular > cashPromoTotal) {
        return savedRegular
      }
      return Math.round((cashPromoTotal / termBasis) * 100) / 100
    }
    if (isCredit && savedRegular > 0) {
      return savedRegular
    }
    return Number(sale?.grandTotal || sale?.subtotal || 0)
  }, [ccSwipeAmount, paidAmount, isCredit, sale, termBasis, cashPromoTotal])

  const balanceToPay = useMemo(() => {
    if (ccSwipeAmount != null) {
      return ccSwipeAmount
    }
    return Math.max(0, Math.round((totalAmount - paidAmount) * 100) / 100)
  }, [ccSwipeAmount, totalAmount, paidAmount])

  const groupedItems = useMemo(() => {
    return groupReceiptItems(sale?.items || [], {
      termBasis,
      isCreditCardWithDp,
    })
  }, [sale?.items, termBasis, isCreditCardWithDp])

  return createPortal(
    <div
      aria-labelledby="sale-receipt-title"
      aria-modal="true"
      className="sale-receipt-print-overlay fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 p-2 sm:p-6 backdrop-blur-xs flex items-center justify-center"
      role="dialog"
    >
      <div className="sale-receipt-print-shell mx-auto w-full max-w-4xl max-h-[92vh] flex flex-col rounded-3xl overflow-hidden bg-white shadow-2xl border border-slate-300">
        <header className="sale-receipt-print-actions flex items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-4 shrink-0">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-[var(--color-maroon)]">
              Official Sales Document
            </span>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-black text-slate-900 leading-tight" id="sale-receipt-title">
                Warranty Receipt #{sale?.receiptCode || "—"}
              </h2>
              {sale?.status === "CANCELLED" ? (
                <span className="rounded-md border border-rose-200 bg-rose-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-rose-700">
                  Cancelled
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sale ? (
              <>
                {canExcludeTest ? (
                  <button
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 shadow-xs transition hover:bg-rose-100"
                    onClick={() => setShowExcludeConfirm((prev) => !prev)}
                    title="Hide this cancelled test entry and its isolated inventory logs from all app views"
                    type="button"
                  >
                    <EyeOff size={14} /> Hide Test Entry
                  </button>
                ) : null}
                <button
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-xs transition hover:bg-slate-100"
                  onClick={() => exportWarrantyReceiptPdf(sale)}
                  title="Export as PDF file"
                  type="button"
                >
                  <Download size={15} /> Export PDF
                </button>
                <button
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--color-maroon)] px-3.5 py-2 text-xs font-bold text-white shadow-soft transition hover:bg-[var(--color-maroon-hover)]"
                  onClick={() => printWarrantyReceipt(sale)}
                  title="Print receipt"
                  type="button"
                >
                  <Printer size={15} /> Print Receipt
                </button>
              </>
            ) : null}
            <button
              aria-label="Close sale receipt"
              className="rounded-xl border border-slate-300 p-2 text-slate-500 transition hover:bg-slate-100"
              onClick={onClose}
              type="button"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        {canExcludeTest && showExcludeConfirm ? (
          <div className="sale-receipt-print-actions border-b border-rose-200 bg-rose-50/90 px-6 py-3 flex flex-col sm:flex-row sm:items-center gap-2.5 text-xs">
            <div className="flex-1 min-w-0 space-y-1">
              <p className="font-bold text-rose-900">
                Hide cancelled test receipt #{sale.receiptCode} from all app views?
              </p>
              <p className="text-[11px] text-rose-700">
                Also hides its linked cancelled quotation and isolated zero-stock test batches, serials, and movements. Data remains safely preserved in the database.
              </p>
              <input
                className="mt-1 w-full rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-rose-400"
                disabled={isExcluding}
                onChange={(e) => setExcludeReason(e.target.value)}
                placeholder="Reason (e.g., Test / sample entry)"
                type="text"
                value={excludeReason}
              />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                disabled={isExcluding}
                onClick={() => setShowExcludeConfirm(false)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                disabled={isExcluding}
                onClick={handleExcludeTest}
                type="button"
              >
                {isExcluding ? <LoaderCircle className="animate-spin" size={13} /> : <EyeOff size={13} />}
                {isExcluding ? "Hiding…" : "Confirm Hide"}
              </button>
            </div>
          </div>
        ) : null}

        <div className="overflow-y-auto p-6 sm:p-8 flex-1">
          {isLoading ? (
            <div className="flex items-center justify-center gap-3 p-12 text-sm font-semibold text-slate-500">
              <LoaderCircle className="animate-spin" size={20} />
              Loading complete warranty receipt details…
            </div>
          ) : errorMessage ? (
            <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
              <AlertCircle className="mt-0.5 shrink-0" size={18} />
              <span>{errorMessage}</span>
            </div>
          ) : sale ? (
            <div className="border border-slate-300 p-6 rounded-2xl bg-white shadow-xs font-sans text-xs text-slate-900 space-y-4">
              {/* Header Grid: Left = Store info, Right = Customer & Sale meta */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pb-4 border-b border-slate-200">
                {/* Left Store Info */}
                <div className="md:col-span-6 space-y-1">
                  <h1 className="text-sm font-black tracking-tight text-slate-950 uppercase leading-snug">
                    ARUNAFELTZ COMPUTER PARTS AND ACCESSORIES SHOP
                  </h1>
                  <p className="text-[11px] text-slate-700 leading-normal">
                    {branchAddress}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-800">
                    {branchContact}
                  </p>
                </div>

                {/* Right Customer / Sales Meta */}
                <div className="md:col-span-6 grid grid-cols-3 gap-y-1 text-[11px]">
                  <span className="font-bold text-slate-600">Date:</span>
                  <span className="col-span-2 font-bold uppercase">{formatDate(sale.saleDate)}</span>

                  <span className="font-bold text-slate-600">Customer:</span>
                  <span className="col-span-2 font-bold uppercase">
                    {sale.customer?.fullName || "WALK-IN CUSTOMER"}
                    {sale.customer?.companyName ? (
                      <span className="ml-1.5 text-slate-500 font-semibold normal-case">
                        ({sale.customer.companyName})
                      </span>
                    ) : null}
                  </span>

                  <span className="font-bold text-slate-600">Address:</span>
                  <span className="col-span-2">
                    {sale.customer?.address || sale.customerAddressSnapshot || sale.customerAddress || sale.quotation?.customer?.address || "—"}
                  </span>

                  <span className="font-bold text-slate-600">Contact No.:</span>
                  <span className="col-span-2">
                    {sale.customer?.mobileNumber || sale.customer?.email || sale.customer?.contactNo || sale.customerPhone || sale.customerContactSnapshot || sale.quotation?.customer?.mobileNumber || "—"}
                  </span>

                  <span className="font-bold text-slate-600">Salesman:</span>
                  <span className="col-span-2 font-bold uppercase">{sale.cashier?.fullName || sale.cashier?.username || "—"}</span>

                  <span className="font-bold text-slate-600">Payment:</span>
                  <span className="col-span-2">{paymentType}</span>

                  <span className="font-bold text-slate-600">TERMS:</span>
                  <span className="col-span-2">{termsText}</span>

                  <span className="font-bold text-slate-600">TECHNICIAN:</span>
                  <span className="col-span-2 font-bold uppercase">{technicianName}</span>
                </div>
              </div>

              {/* Banner: WARRANTY RECEIPT & Receipt No */}
              <div className="py-2.5 my-1 flex items-center justify-between">
                <div className="flex-1 text-center pl-12">
                  <h2 className="text-base font-bold italic tracking-wide text-[#002060] uppercase leading-none">
                    WARRANTY RECEIPT
                  </h2>
                </div>
                <div className="flex items-center gap-1.5 text-right text-xs">
                  <span className="font-bold italic text-[#002060]">No.</span>
                  <span className="font-mono font-bold text-[#002060] text-sm border-b border-[#002060] pb-0.5">
                    {sale.receiptCode}
                  </span>
                </div>
              </div>

              {/* Items Table */}
              <div className="overflow-x-auto my-2">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-t-2 border-b-2 border-slate-900 text-slate-900 font-bold uppercase text-[11px]">
                      <th className="py-2 px-2 w-[15%]">ITEM CODE</th>
                      <th className="py-2 px-2 w-[40%]">ITEM DESCRIPTION</th>
                      <th className="py-2 px-1 text-center w-[8%]">QTY.</th>
                      <th className="py-2 px-1 text-center w-[11%] print:hidden text-[#002060]">
                        AVAIL. STOCK
                      </th>
                      <th className="py-2 px-2 text-right w-[13%]">UNIT PRICE</th>
                      <th className="py-2 px-2 text-right w-[13%]">AMOUNT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-sans">
                    {groupedItems.map((item) => (
                      <tr className="hover:bg-slate-50/50" key={item.id}>
                        <td className="py-2 px-2 font-mono font-semibold text-slate-700 align-top">
                          {item.itemCode}
                        </td>
                        <td className="py-2 px-2 align-top space-y-0.5">
                          <p className="font-medium text-slate-900">
                            {item.description}
                            {item.warrantyBadge ? ` | ${item.warrantyBadge}` : ""}
                          </p>
                          {item.serialNumbers?.length > 0 ? (
                            <p className="text-[11px] font-mono text-slate-600">
                              S/N: <strong className="text-slate-800">{item.serialNumbers.join(", ")}</strong>
                            </p>
                          ) : null}
                          {Number(item.returnedQuantity || 0) > 0 ? (
                            <p className="text-[10px] font-bold text-orange-700">
                              Returned: {Number(item.returnedQuantity)}
                            </p>
                          ) : null}
                        </td>
                        <td className="py-2 px-1 text-center font-bold align-top">
                          {item.quantity}
                        </td>
                        <td className="py-2 px-1 text-center align-top print:hidden">
                          {item.availableStock !== null && item.availableStock !== undefined ? (
                            item.availableStock >= Number(item.quantity || 1) ? (
                              <span className="inline-flex items-center justify-center rounded px-1.5 py-0.5 text-[10.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {item.availableStock}
                              </span>
                            ) : item.availableStock > 0 ? (
                              <span
                                className="inline-flex items-center justify-center rounded px-1.5 py-0.5 text-[10.5px] font-bold bg-amber-50 text-amber-800 border border-amber-300"
                                title={`Remaining stock: ${item.availableStock}`}
                              >
                                {item.availableStock} (Low)
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center justify-center rounded px-1.5 py-0.5 text-[10.5px] font-bold bg-rose-50 text-rose-700 border border-rose-200"
                                title="0 Available in branch"
                              >
                                0 (Out)
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400 font-normal">—</span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right align-top font-mono">
                          {formatMoney(item.unitPrice)}
                        </td>
                        <td className="py-2 px-2 text-right font-bold align-top font-mono">
                          {formatMoney(item.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Remarks / Notes */}
              {sale.remarks ? (
                <div className="mt-2 mb-1 px-1 text-xs text-slate-700">
                  <span className="font-bold text-slate-900">Remarks: </span>
                  <span className="font-medium text-slate-800">{sale.remarks}</span>
                </div>
              ) : null}

              {/* Double Border Separator */}
              <div className="border-t-2 border-b border-slate-900 my-1 pt-0.5" />

              {/* Totals & Non-BIR Notice */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 py-3 items-start">
                <div className="sm:col-span-6 space-y-2">
                  <p className="italic text-xs font-semibold text-slate-600">
                    This receipt is not valid for input tax.
                  </p>
                </div>

                <div className="sm:col-span-6 space-y-1.5 text-xs text-right">
                  {isCredit || isCreditCardWithDp || Boolean(sale?.creditAccount) ? (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>ORIGINAL CASH PRICE</span>
                        <span>{formatMoney(cashPromoTotal > 0 ? cashPromoTotal : totalAmount)}</span>
                      </div>
                      <div className="flex justify-between text-slate-700">
                        <span>CASH DOWNPAYMENT</span>
                        <span>{formatMoney(paidAmount)}</span>
                      </div>
                      <div className="flex justify-between font-bold text-slate-900 border-t border-slate-200 pt-1.5">
                        <span>Balance to pay</span>
                        <span>{formatMoney(balanceToPay)}</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between font-bold text-slate-900 text-sm">
                        <span>TOTAL AMOUNT</span>
                        <span>{formatMoney(totalAmount)}</span>
                      </div>
                      {paidAmount > 0 ? (
                        <div className="flex justify-between text-slate-700">
                          <span>AMOUNT PAID</span>
                          <span>{formatMoney(paidAmount)}</span>
                        </div>
                      ) : null}
                      <div className="flex justify-between font-bold text-slate-900 border-t border-slate-200 pt-1.5">
                        <span>BALANCE TO PAY</span>
                        <span>{formatMoney(balanceToPay)}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Warranty Disclaimers */}
              <div className="border-t border-slate-200 pt-3 text-center space-y-1">
                <p className="font-bold text-[11px] text-slate-900 uppercase">
                  NO WARRANTY ON SOFTWARE/S (O.S. - WINDOWS and MS OFFICE), IF ANY
                </p>
                <p className="text-[10px] text-slate-600">
                  Pls. read all WARRANTY GUIDELINES &amp; PROCEDURES at the back of this page. (BRING–IN WARRANTY)
                </p>
                <p className="font-bold text-[10px] text-red-700 uppercase">
                  ALL PRICES ARE SUBJECT TO CHANGE WITHOUT PRIOR NOTICE
                </p>
              </div>

              {/* Signatures Section */}
              <div className="mt-8 pt-4 border-t border-slate-200">
                <p className="text-right text-[10px] italic text-slate-600 mb-6">
                  Received Items in good order and Condition
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 text-center text-xs">
                  <div className="space-y-6">
                    <p className="text-left font-bold text-slate-600 text-[11px]">Prepared by:</p>
                    <div className="border-b border-slate-400 pt-2 font-semibold text-[11px] uppercase min-h-[1.5rem]">
                      {sale.cashier?.fullName || sale.cashier?.username || "\u00A0"}
                    </div>
                  </div>

                  <div className="space-y-6">
                    <p className="text-left font-bold text-slate-600 text-[11px]">Warehouse:</p>
                    <div className="border-b border-slate-400 pt-2 font-semibold text-[11px] text-slate-400 min-h-[1.5rem]">
                      &nbsp;
                    </div>
                  </div>

                  <div className="space-y-6">
                    <p className="text-left font-bold text-slate-600 text-[11px]">Releasing:</p>
                    <div className="border-b border-slate-400 pt-2 font-semibold text-[11px] text-slate-400 min-h-[1.5rem]">
                      &nbsp;
                    </div>
                  </div>

                  <div className="space-y-6">
                    <p className="text-left font-bold text-slate-600 text-[11px]">Received by:</p>
                    <div className="border-b border-slate-400 pt-2 text-[10px] text-slate-500">
                      Signature over Printed Name
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  )
}
